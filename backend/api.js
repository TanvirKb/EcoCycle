import { after, NextResponse } from "next/server";
import { z } from "zod";
import {
  cookieOptions, currentUser, issueSession, login, loginSchema, logout, profileSchema,
  publicUser, register, registrationSchema, sessionCookie,
} from "./features/accounts/auth.js";
import { dashboard } from "./dashboard.js";
import { database, databaseErrorMessage } from "../database/mongo.js";
import { HttpError, readBody, requireCondition, requireRole } from "./shared/http.js";
import { imageSchema } from "./shared/images.js";
import { emailConfigured, identifyWaste, reversePickupAddress } from "./integrations/index.js";
import { dispatchEmails, validCronAuthorization } from "./features/notifications/notifications.js";
import {
  actionSchema, createPickup, getPickupImage, getPickupRoute,
  pickupSchema, routeSchema, updatePickup,
} from "./features/pickups/pickups.js";
import { campaignSchema, categorySchema, categoryUpdateSchema, rewardSchema, saveProgram } from "./features/catalog/programs.js";
import { getCampaignImage, listCampaignImages, uploadCampaignImage } from "./features/catalog/campaign-images.js";
import { complaintResponseSchema, complaintSchema, createComplaint, listComplaints, respondToComplaint } from "./features/complaints/complaints.js";
import { createReview, reviewSchema } from "./features/reviews/reviews.js";
import { redeemReward, redemptionSchema } from "./features/rewards/redemption.js";
import { availabilitySchema, verifyCollector, verifySchema } from "./features/collectors/collectors.js";
import { report } from "./features/reports/reports.js";
import { coordinates, id } from "./shared/scheduling.js";

// Send a JSON response without sharing private account data through a cache.
function json(data, status = 200) {
  return NextResponse.json(data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}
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

// Check the request origin and session before calling a feature.
export async function handle(request, context) {
  try {
    const { path } = await context.params;
    const [section, item, subroute] = path;
    const method = request.method;
    if (method !== "GET") sameOrigin(request);
    // Member 3 (Module 2) - SendGrid emails and reminders
    if (section === "cron" && item === "emails" && path.length === 2 && ["GET", "POST"].includes(method)) {
      requireCondition(validCronAuthorization(request.headers.get("authorization")), 401, "Invalid scheduler credentials.");
      const { db } = await database();
      return json(await dispatchEmails(db));
    }
    // Shared - Login, registration and logout
    const token = request.cookies.get(sessionCookie)?.value;
    if (method === "GET" && section === "session" && path.length === 1 && !token) return json({ user: null });
    const connection = await database();
    const { db } = connection;
    if (path.length === 1 && method === "POST" && ["register", "login"].includes(section)) {
      let user;
      let status = 200;
      if (section === "register") {
        const registration = await readBody(request, registrationSchema);
        user = await register(db, registration);
        status = 201;
      } else {
        const credentials = await readBody(request, loginSchema);
        user = await login(db, credentials);
      }
      // Each browser gets its own session cookie.
      if (token) await logout(db, token);
      const session = await issueSession(db, user);
      const response = json({ user: publicUser(user) }, status);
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
    if (section === "session" && path.length === 1 && method === "GET") {
      if (user) return json({ user: publicUser(user) });
      return json({ user: null });
    }
    requireCondition(user, 401, "Sign in to continue.");

    // /api/section, /api/section/id and /api/section/id/action use the same entry point.
    let response;
    if (path.length === 1) {
      response = await handleTopLevelRequest(request, connection, user, section);
    } else if (path.length === 2 && section === "campaign-images" && method === "GET") {
      response = await getCampaignImage(db, user, checkedId(item));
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
    if (error.code === 11000) {
      let message = "This email or name is already in use.";
      if (error.keyPattern?.collectorId) message = "The collector already has a pickup at that time.";
      return json({ error: message }, 409);
    }
    const databaseError = databaseErrorMessage(error);
    if (databaseError) return json({ error: databaseError }, 503);
    console.error("EcoCycle request failed", { name: error.name, code: error.code });
    return json({ error: "Request failed. Please try again." }, 500);
  }
}

// Handle the main API routes.
async function handleTopLevelRequest(request, connection, user, section) {
  const { db } = connection;
  const { method } = request;
  // Shared - Dashboard data
  if (section === "dashboard" && method === "GET") return json(await dashboard(db, user));
  // Member 4 (Module 1) - Campaign image library
  if (section === "campaign-images" && method === "GET") return json(await listCampaignImages(db, user));
  // Member 1 (Module 3) - Complaints
  if (section === "complaints" && method === "GET") return json({ complaints: await listComplaints(db, user) });
  // Shared by Members 2 and 4 - Reports
  if (section === "report" && method === "GET") return json(await report(db, user, request.nextUrl.searchParams));
  // Shared - Profile management
  if (section === "profile" && method === "PATCH") {
    requireRole(user, "customer", "collector");
    const data = await readBody(request, profileSchema[user.role]);
    await db.collection("users").updateOne({ _id: user._id }, { $set: data });
    return json({ ok: true });
  }
  // Member 2 (Module 1) - Availability and job acceptance
  if (section === "availability" && method === "PATCH") {
    requireRole(user, "collector");
    const data = await readBody(request, availabilitySchema);
    await db.collection("users").updateOne({ _id: user._id }, { $set: data });
    return json({ ok: true });
  }
  if (method !== "POST") return;

  // Member 4 (Module 1) - Upload an image to the campaign library
  if (section === "campaign-images") {
    requireRole(user, "admin");
    const data = await readBody(request, z.object({ name: z.string().trim().min(1).max(120), image: imageSchema }));
    return json(await uploadCampaignImage(db, user, data), 201);
  }
  // Member 1 (Module 2) - Pickup location using Leaflet
  if (section === "pickup-address") {
    requireRole(user, "customer");
    const point = await readBody(request, coordinates);
    return json(await reversePickupAddress(point));
  }
  // Member 1 (Module 1) - Pickup requests
  if (section === "pickups") {
    const data = await readBody(request, pickupSchema);
    const result = await createPickup(connection, user, data);
    scheduleEmailDelivery(db, result._id);
    return json(result, 201);
  }
  // Member 1 (Module 3) - Complaints
  if (section === "complaints") {
    const data = await readBody(request, complaintSchema);
    return json(await createComplaint(db, user, data), 201);
  }
  // Member 3 (Module 3) - Reviews and ratings
  if (section === "reviews") {
    const data = await readBody(request, reviewSchema);
    return json(await createReview(db, user, data), 201);
  }
  // Member 4 (Module 2) - Gemini waste image scan
  if (section === "waste-suggestion" || section === "vision") {
    requireRole(user, "customer");
    const { image } = await readBody(request, z.object({ image: imageSchema }));
    const categories = await db.collection("categories").find({ active: true }, { projection: { name: 1 } }).toArray();
    return json(await identifyWaste(image, categories));
  }
  // Shared by Members 3 and 4 - Add catalog items
  if (Object.hasOwn(programSchemas, section)) {
    const data = await readBody(request, programSchemas[section]);
    return json(await saveProgram(db, user, section, data), 201);
  }
}

// Handle updates using the record ID.
async function updateResource(request, connection, user, section, item) {
  const { db } = connection;
  const itemId = checkedId(item);
  // Shared by Members 1, 2 and 3 - Update pickup
  if (section === "pickups") {
    const action = await readBody(request, actionSchema);
    const result = await updatePickup(connection, user, itemId, action);
    scheduleEmailDelivery(db, itemId);
    return json(result);
  }
  // Shared - Collector approval
  if (section === "collectors") {
    const { status } = await readBody(request, verifySchema);
    return json(await verifyCollector(db, user, itemId, status));
  }
  // Member 1 (Module 3) - Complaints
  if (section === "complaints") {
    const data = await readBody(request, complaintResponseSchema);
    const result = await respondToComplaint(db, user, itemId, data);
    return json(result);
  }
  if (Object.hasOwn(programSchemas, section)) {
    let schema = programSchemas[section];
    if (section === "categories") schema = categoryUpdateSchema;
    const data = await readBody(request, schema);
    return json(await saveProgram(db, user, section, data, itemId));
  }
}

// Handle actions such as routes, photos and reward redemption.
async function handleResourceAction(request, connection, user, section, item, subroute) {
  const { db } = connection;
  const { method } = request;
  if (section === "pickups") {
    if (subroute === "image" && method === "GET") return await getPickupImage(db, user, checkedId(item));
    // Member 2 (Module 2) - Collector routes using OpenRouteService
    if (subroute === "route" && method === "POST") {
      const { origin } = await readBody(request, routeSchema);
      return json(await getPickupRoute(db, user, checkedId(item), origin));
    }
  }
  // Member 3 (Module 3) - Redeem rewards
  if (section === "rewards" && subroute === "redeem" && method === "POST") {
    const rewardId = checkedId(item);
    const data = await readBody(request, redemptionSchema);
    return json(await redeemReward(connection, user, rewardId, data));
  }
}

// Start sending queued emails after the response.
function scheduleEmailDelivery(db, pickupId) {
  if (emailConfigured()) {
    after(async () => {
      try {
        await dispatchEmails(db, 3, { pickupId });
      } catch {
        console.error("EcoCycle email dispatch failed");
      }
    });
  }
}

