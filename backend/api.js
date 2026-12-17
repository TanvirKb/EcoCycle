import { after, NextResponse } from "next/server";
import { z } from "zod";
import {
  cookieOptions, currentUser, issueSession, login, loginSchema, logout, profileSchema,
  publicUser, register, registrationSchema, sessionCookie,
} from "./features/accounts/auth.js";
import { dashboard } from "./dashboard.js";
import { database, databaseErrorMessage } from "../database/mongo.js";
import { HttpError, readBody, requireCondition, requireRole } from "./shared/http.js";
import { emailConfigured, identifyWaste, reversePickupAddress } from "./integrations/index.js";
import { dispatchEmails, validCronAuthorization } from "./features/notifications/notifications.js";
import {
  actionSchema, createPickup, getPickupImage, getPickupRoute, imageSchema,
  pickupSchema, routeSchema, updatePickup,
} from "./features/pickups/pickups.js";
import { campaignSchema, categorySchema, categoryUpdateSchema, rewardSchema, saveProgram } from "./features/catalog/programs.js";
import { complaintResponseSchema, complaintSchema, createComplaint, listComplaints, respondToComplaint } from "./features/complaints/complaints.js";
import { createReview, reviewSchema } from "./features/reviews/reviews.js";
import { redeemReward, redemptionSchema } from "./features/rewards/redemption.js";
import { availabilitySchema, verifyCollector, verifySchema } from "./features/collectors/collectors.js";
import { report } from "./features/reports/reports.js";
import { coordinates, id } from "./shared/scheduling.js";

const json = (data, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const programSchemas = { categories: categorySchema, campaigns: campaignSchema, rewards: rewardSchema };

function checkedId(value) {
  requireCondition(id.safeParse(value).success, 404, "Item not found.");
  return value;
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = new URL(origin).host;
  requireCondition(host === request.headers.get("host") || host === request.nextUrl.host, 403, "Cross-site requests are unavailable.");
}

// Check the origin and session here before handing the request to a feature.
export async function handle(request, context) {
  try {
    const { path } = await context.params;
    const [section, item, subroute] = path;
    const method = request.method;
    if (method !== "GET") sameOrigin(request);
    if (section === "cron" && item === "emails" && path.length === 2 && ["GET", "POST"].includes(method)) {
      requireCondition(validCronAuthorization(request.headers.get("authorization")), 401, "Invalid scheduler credentials.");
      const { db } = await database();
      return json(await dispatchEmails(db));
    }
    const token = request.cookies.get(sessionCookie)?.value;
    if (method === "GET" && section === "session" && path.length === 1 && !token) return json({ user: null });
    const connection = await database();
    const { db } = connection;
    if (path.length === 1 && method === "POST" && ["register", "login"].includes(section)) {
      const user = section === "register"
        ? await register(db, await readBody(request, registrationSchema))
        : await login(db, await readBody(request, loginSchema));
      if (token) await logout(db, token);
      const session = await issueSession(db, user);
      const response = json({ user: publicUser(user) }, section === "register" ? 201 : 200);
      response.cookies.set(sessionCookie, session.token, { ...cookieOptions, maxAge: session.maxAge });
      return response;
    }
    if (section === "logout" && path.length === 1 && method === "POST") {
      await logout(db, token);
      const response = json({ ok: true });
      response.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
      return response;
    }
    const user = await currentUser(db, token);
    if (section === "session" && path.length === 1 && method === "GET") return json({ user: user ? publicUser(user) : null });
    requireCondition(user, 401, "Sign in to continue.");

    let response;
    if (path.length === 1) {
      response = await handleTopLevelRequest(request, connection, user, section);
    } else if (path.length === 2 && method === "PATCH") {
      response = await updateResource(request, connection, user, section, item);
    } else if (path.length === 3) {
      response = await handleResourceAction(request, connection, user, section, item, subroute);
    }
    return response ?? json({ error: "Endpoint not found." }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    if (error.code === 11000 && error.keyPattern?.nameKey) {
      return json({ error: "A waste category with this name already exists." }, 409);
    }
    if (error.code === 11000) return json({
      error: error.keyPattern?.collectorId ? "The collector already has a pickup at that time." : "This email or name is already in use.",
    }, 409);
    const databaseError = databaseErrorMessage(error);
    if (databaseError) return json({ error: databaseError }, 503);
    console.error("EcoCycle request failed", { name: error.name, code: error.code });
    return json({ error: "Request failed. Please try again." }, 500);
  }
}

// Routes with one path segment serve dashboard data and create feature records.
async function handleTopLevelRequest(request, connection, user, section) {
  const { db } = connection;
  const { method } = request;
  if (section === "dashboard" && method === "GET") return json(await dashboard(db, user));
  if (section === "complaints" && method === "GET") return json({ complaints: await listComplaints(db, user) });
  if (section === "report" && method === "GET") return json(await report(db, user, request.nextUrl.searchParams));
  if (section === "profile" && method === "PATCH") {
    requireRole(user, "customer", "collector");
    const data = await readBody(request, profileSchema[user.role]);
    await db.collection("users").updateOne({ _id: user._id }, { $set: data });
    return json({ ok: true });
  }
  if (section === "availability" && method === "PATCH") {
    requireRole(user, "collector");
    const data = await readBody(request, availabilitySchema);
    await db.collection("users").updateOne({ _id: user._id }, { $set: data });
    return json({ ok: true });
  }
  if (method !== "POST") return;

  if (section === "pickup-address") {
    requireRole(user, "customer");
    const point = await readBody(request, coordinates);
    return json(await reversePickupAddress(point));
  }
  if (section === "pickups") {
    const data = await readBody(request, pickupSchema);
    const result = await createPickup(connection, user, data);
    scheduleEmailDelivery(db, result._id);
    return json(result, 201);
  }
  if (section === "complaints") {
    const data = await readBody(request, complaintSchema);
    return json(await createComplaint(db, user, data), 201);
  }
  if (section === "reviews") {
    const data = await readBody(request, reviewSchema);
    return json(await createReview(db, user, data), 201);
  }
  if (section === "waste-suggestion" || section === "vision") {
    requireRole(user, "customer");
    const { image } = await readBody(request, z.object({ image: imageSchema }));
    const categories = await db.collection("categories").find({ active: true }, { projection: { name: 1 } }).toArray();
    return json(await identifyWaste(image, categories));
  }
  if (Object.hasOwn(programSchemas, section)) {
    const data = await readBody(request, programSchemas[section]);
    return json(await saveProgram(db, user, section, data), 201);
  }
}

// PATCH routes work on an existing record identified by its UUID.
async function updateResource(request, connection, user, section, item) {
  const { db } = connection;
  const itemId = checkedId(item);
  if (section === "pickups") {
    const result = await updatePickup(connection, user, itemId, await readBody(request, actionSchema));
    scheduleEmailDelivery(db, itemId);
    return json(result);
  }
  if (section === "collectors") {
    const { status } = await readBody(request, verifySchema);
    return json(await verifyCollector(db, user, itemId, status));
  }
  if (section === "complaints") {
    return json(await respondToComplaint(db, user, itemId, await readBody(request, complaintResponseSchema)));
  }
  if (Object.hasOwn(programSchemas, section)) {
    const schema = section === "categories" ? categoryUpdateSchema : programSchemas[section];
    return json(await saveProgram(db, user, section, await readBody(request, schema), itemId));
  }
}

// Nested routes handle actions on an existing pickup or reward.
async function handleResourceAction(request, connection, user, section, item, subroute) {
  const { db } = connection;
  const { method } = request;
  if (section === "pickups") {
    if (subroute === "image" && method === "GET") return await getPickupImage(db, user, checkedId(item));
    if (subroute === "route" && method === "POST") {
      const { origin } = await readBody(request, routeSchema);
      return json(await getPickupRoute(db, user, checkedId(item), origin));
    }
  }
  if (section === "rewards" && subroute === "redeem" && method === "POST") {
    return json(await redeemReward(connection, user, checkedId(item), await readBody(request, redemptionSchema)));
  }
}

// Pickup writes queue emails in MongoDB. This starts delivery after the response.
function scheduleEmailDelivery(db, pickupId) {
  if (emailConfigured()) {
    after(() => dispatchEmails(db, 3, { pickupId }).catch(() => console.error("EcoCycle email dispatch failed")));
  }
}

