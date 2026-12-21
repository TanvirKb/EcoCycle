import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { computeRoute } from "../../integrations/index.js";
import { imageSchema, imageResponse, validateImage } from "../../shared/images.js";
import { isAvailable } from "../collectors/collectors.js";
import { queuePickupEmails } from "../notifications/notifications.js";
import { coordinates, id, notes, slotSchema } from "../../shared/scheduling.js";

const quantity = z.number().positive().max(100000);

// Member 4 (Module 2) - Gemini waste image scan
export { imageSchema };

// Member 1 (Module 1) - Pickup requests
export const pickupSchema = z.object({
  categoryId: id, estimate: quantity, scheduledAt: slotSchema,
  address: z.string().trim().min(5).max(240), point: coordinates,
  description: notes.default(""), image: imageSchema.nullish(),
});
// Shared by Members 1, 2 and 3 - Allowed pickup actions
export const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), collectorId: id }),
  z.object({ action: z.literal("reschedule"), scheduledAt: slotSchema }),
  z.object({ action: z.literal("reject") }),
  z.object({ action: z.literal("accept") }),
  z.object({ action: z.literal("depart") }),
  z.object({ action: z.literal("collect"), quantities: z.array(z.object({
    categoryId: id, quantity,
  })).min(1).max(30), notes: notes.default("") }),
  z.object({ action: z.literal("complete") }),
  z.object({ action: z.literal("cancel") }),
]);
// Member 2 (Module 2) - Collector routes using OpenRouteService
export const routeSchema = z.object({
  origin: z.union([coordinates, z.string().trim().min(5).max(240)]),
});

// Shared - Pickup access
// Customers see their requests, collectors see their jobs and admins see all pickups.
function visibleTo(user) {
  if (user.role === "admin") return {};
  if (user.role === "customer") return { customerId: user._id };
  return { collectorId: user._id };
}
const privatePickupFields = { customerEmail: 0, collectorEmail: 0, categoryRewardRule: 0, "history.actorId": 0 };

export function listPickups(db, user) {
  return db.collection("pickups").find(visibleTo(user), { projection: privatePickupFields })
    .sort({ scheduledAt: 1 }).toArray();
}

export async function getPickup(db, user, pickupId, session) {
  const filter = { _id: pickupId, ...visibleTo(user) };
  const pickup = await db.collection("pickups").findOne(filter, { session });
  requireCondition(pickup, 404, "Pickup not found.");
  return pickup;
}

// Member 4 (Module 3) - Waste categories and point rules
function rewardRule(category) {
  const recyclable = category.recyclable === true;
  let pointsPerKg = 0;
  if (recyclable) pointsPerKg = category.pointsPerKg ?? 0;
  return { recyclable, pointsPerKg };
}

// Member 1 (Module 1) - Pickup requests
// Save the pickup, photo and queued emails together.
export async function createPickup({ client, db }, user, { image, ...data }) {
  requireRole(user, "customer");
  const file = await validateImage(image);
  const _id = randomUUID();
  const now = new Date();
  // A transaction saves everything together. If one write fails, MongoDB rolls back the other writes.
  await client.withSession((session) => session.withTransaction(async () => {
    const category = await db.collection("categories").findOne({ _id: data.categoryId, active: true }, { session });
    requireCondition(category, 400, "Choose an active waste category.");
    // Member 4 (Module 1) - Recycling campaigns
    const campaigns = await db.collection("campaigns").find({
      categoryId: category._id, startsAt: { $lte: now }, endsAt: { $gt: now },
    }, { session }).toArray();
    const savedCampaigns = [];
    for (const campaign of campaigns) {
      savedCampaigns.push({ _id: campaign._id, title: campaign.title, bonus: campaign.bonus });
    }
    const pickup = {
      _id, ...data, categoryName: category.name, createdAt: now,
      // Save the points rate used when this pickup was booked.
      categoryRewardRule: rewardRule(category),
      customerId: user._id, customerName: user.name, customerEmail: user.email,
      collectorId: null, collectorName: null, collectorEmail: null,
      hasImage: Boolean(file), status: "pending", reserved: false,
      campaigns: savedCampaigns,
      history: [{ status: "pending", event: "requested", actor: user.name, actorId: user._id, at: now }],
    };
    await db.collection("pickups").insertOne(pickup, { session });
    if (file) await db.collection("pickupImages").insertOne({ _id, ...file }, { session });
    await queuePickupEmails(db, pickup, "requested", 0, session);
  }));
  return { _id };
}

// Member 1 (Module 1) - Pickup requests
export async function getPickupImage(db, user, pickupId) {
  await getPickup(db, user, pickupId);
  const image = await db.collection("pickupImages").findOne({ _id: pickupId });
  requireCondition(image, 404, "Pickup image not found.");
  return imageResponse(image);
}

// Member 2 (Module 2) - Collector routes using OpenRouteService
// Check who can open the job, then use the saved pickup location.
export async function getPickupRoute(db, user, pickupId, origin) {
  requireRole(user, "collector");
  requireCondition(user.status === "active", 403, "Collector approval is required.");
  const pickup = await getPickup(db, user, pickupId);
  requireCondition(["accepted", "on the way", "collected"].includes(pickup.status), 409, "Accept the pickup before opening its route.");
  const destination = coordinates.safeParse(pickup.point);
  requireCondition(destination.success, 409, "This pickup has no valid location. Ask the dispatcher to verify the pickup point.");
  return computeRoute(origin, destination.data);
}

// Member 3 (Module 1) - Earn recycling points
// Convert a decimal into whole units and decimal places, e.g. 0.29 becomes 29 and 2.
function decimalWeight(quantity) {
  const [mantissa, exponent = "0"] = quantity.toString().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  // Handle very small weights written in scientific notation.
  const scale = fraction.length - Number(exponent);
  const units = BigInt(whole + fraction);
  return { units, scale };
}

function pointsForWeight(quantity, pointsPerKg) {
  // Use exact decimal arithmetic so rounding cannot award the wrong number of points.
  const { units, scale } = decimalWeight(quantity);
  const divisor = 10n ** BigInt(scale);
  // BigInt division discards fractional points without floating-point rounding.
  const points = units * BigInt(pointsPerKg) / divisor;
  return Number(points);
}

// Member 2 (Module 3) - Collected waste records
// Compare the total collected weight with the requested weight without rounding errors.
function exceedsRequestedWeight(quantities, estimate) {
  const requested = decimalWeight(estimate);
  const collected = [];
  // Use the same number of decimal places for every weight before adding them.
  let scale = requested.scale;
  for (const entry of quantities) {
    const weight = decimalWeight(entry.quantity);
    collected.push(weight);
    scale = Math.max(scale, weight.scale);
  }
  const limit = requested.units * 10n ** BigInt(scale - requested.scale);
  let total = 0n;
  for (const weight of collected) {
    total += weight.units * 10n ** BigInt(scale - weight.scale);
  }
  return total > limit;
}

// Save actual weights and calculate the points for each category.
async function collectionDetails(db, session, pickup, quantities, notes) {
  const categoryIds = [];
  for (const entry of quantities) {
    categoryIds.push(entry.categoryId);
  }
  requireCondition(new Set(categoryIds).size === categoryIds.length, 400, "Enter each waste category once.");
  requireCondition(Number.isFinite(pickup.estimate) && pickup.estimate > 0, 409, "This pickup has no valid requested weight.");
  requireCondition(!exceedsRequestedWeight(quantities, pickup.estimate), 400,
    `Total collected waste cannot exceed the requested ${pickup.estimate} kg.`);
  const categories = await db.collection("categories").find({ _id: { $in: categoryIds } }, { session }).toArray();
  requireCondition(categories.length === categoryIds.length, 400, "Choose valid waste categories.");
  // Store each category by its ID for quick lookup while recording quantities.
  const categoriesById = new Map();
  for (const category of categories) {
    categoriesById.set(category._id, category);
  }
  const entries = [];
  for (const { categoryId, quantity } of quantities) {
    const category = categoriesById.get(categoryId);
    const isRequestedCategory = categoryId === pickup.categoryId;
    const savedRule = isRequestedCategory && pickup.categoryRewardRule;
    // The booked category keeps its old reward rate even if the admin changes it later.
    const rule = savedRule || rewardRule(category);
    const { recyclable, pointsPerKg } = rule;
    const rewardEligible = recyclable && Boolean(savedRule || category.active);
    let name = category.name;
    if (savedRule) name = pickup.categoryName;
    let points = 0;
    if (rewardEligible) points = pointsForWeight(quantity, pointsPerKg);
    entries.push({
      categoryId, name, quantity,
      recyclable, pointsPerKg, rewardEligible,
      points,
    });
  }
  return { entries, notes, recordedAt: new Date() };
}

// Member 3 (Module 1) - Earn recycling points
// Add the earned points to the balance and save the points history.
async function awardPoints(db, session, pickup) {
  // Use the saved eligibility rules for older records.
  const entries = pickup.collection.entries;
  let eligible = false;
  for (const entry of entries) {
    const rewardEligible = entry.rewardEligible ?? (entry.recyclable !== false);
    if (entry.categoryId === pickup.categoryId && rewardEligible) {
      eligible = true;
      break;
    }
  }
  let campaignPoints = 0;
  if (eligible) {
    for (const campaign of pickup.campaigns) {
      campaignPoints += campaign.bonus;
    }
  }
  let total = campaignPoints;
  for (const entry of entries) {
    total += entry.points;
  }
  if (!total) return 0;
  await db.collection("ledger").insertOne({
    _id: `pickup:${pickup._id}`, pickupId: pickup._id, customerId: pickup.customerId,
    type: "earned", points: total, label: `${pickup.categoryName} pickup`,
    campaignPoints, createdAt: new Date(),
  }, { session });
  await db.collection("users").updateOne({ _id: pickup.customerId }, { $inc: { points: total } }, { session });
  return total;
}

// Member 1 (Module 3) - Pickup tracking and status
// These are the allowed pickup status changes.
const transitions = {
  accept: { from: "assigned", to: "accepted", event: "accepted" },
  depart: { from: "accepted", to: "on the way", event: "departed" },
  collect: { from: "on the way", to: "collected", event: "collected" },
  complete: { from: "collected", to: "completed", event: "completed" },
};
const openPickupStates = ["pending", "assigned", "accepted"];
const unassigned = { collectorId: null, collectorName: null, collectorEmail: null, reserved: false };

async function planChange(db, session, user, pickup, input) {
  // Decide which fields to save once the role and current status have been checked.
  const { action } = input;
  // Member 2 (Module 1) - Availability and job acceptance
  if (action === "assign") {
    requireRole(user, "admin");
    requireCondition(pickup.status === "pending" && pickup.scheduledAt > new Date(), 409, "Only future pending pickups can be assigned.");
    const collector = await db.collection("users").findOne({
      _id: input.collectorId, role: "collector", status: "active",
    }, { session });
    requireCondition(collector && isAvailable(collector.availability, pickup.scheduledAt), 409,
      "This collector is not available for the requested time.");
    return { status: "assigned", event: "assigned", fields: {
      collectorId: collector._id, collectorName: collector.name, collectorEmail: collector.email, reserved: true,
    } };
  }
  if (action === "reject") {
    requireRole(user, "collector");
    requireCondition(pickup.status === "assigned", 409, "Only assigned pickups can be declined.");
    return { status: "pending", event: "declined", fields: unassigned };
  }
  // Member 1 (Module 3) - Pickup tracking and status
  if (action === "reschedule") {
    requireRole(user, "admin", "customer", "collector");
    requireCondition(openPickupStates.includes(pickup.status) &&
      pickup.scheduledAt.getTime() !== input.scheduledAt.getTime(), 409, "Choose a new time for an open pickup.");
    return { status: "pending", event: "rescheduled", fields: { ...unassigned, scheduledAt: input.scheduledAt } };
  }
  if (action === "cancel") {
    const canCancel = openPickupStates.includes(pickup.status)
      || (user.role !== "customer" && pickup.status === "on the way");
    requireCondition(canCancel, 409, "This pickup can no longer be cancelled.");
    return { status: "cancelled", event: "cancelled", fields: { reserved: false } };
  }
  const { from, to, event } = transitions[action];
  requireRole(user, "collector");
  requireCondition(pickup.status === from, 409, "This pickup has already moved to a different stage.");
  const fields = {};
  // Member 2 (Module 3) - Collected waste records
  if (action === "collect") fields.collection = await collectionDetails(db, session, pickup, input.quantities, input.notes);
  // Member 3 (Module 1) - Earn recycling points
  if (action === "complete") {
    fields.completedAt = new Date();
    fields.earnedPoints = await awardPoints(db, session, pickup);
  }
  return { status: to, event, fields };
}

// Shared - Save pickup changes in one transaction
// Save the status history, collection or points changes, and queued emails together.
export async function updatePickup({ client, db }, user, pickupId, input) {
  if (user.role === "collector") requireCondition(user.status === "active", 403, "Collector approval is required.");
  return client.withSession((session) => session.withTransaction(async () => {
    const pickup = await getPickup(db, user, pickupId, session);
    const historyIndex = pickup.history.length;
    const change = await planChange(db, session, user, pickup, input);
    const { status, event, fields } = change;
    const entry = {
      status, event, actor: user.name, actorId: user._id, at: new Date(),
      scheduledAt: fields.scheduledAt || pickup.scheduledAt,
    };
    await db.collection("pickups").updateOne({ _id: pickupId }, {
      $set: { ...fields, status, updatedAt: entry.at }, $push: { history: entry },
    }, { session });
    const updated = { ...pickup, ...fields, status };
    // Notify the previous collector when a pickup is rescheduled and unassigned.
    if (event === "rescheduled") {
      updated.collectorName = pickup.collectorName;
      updated.collectorEmail = pickup.collectorEmail;
    }
    await queuePickupEmails(db, updated, event, historyIndex, session);
    return { status };
  }));
}
