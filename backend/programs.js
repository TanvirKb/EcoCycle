import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError, requireCondition, requireRole } from "./http.js";
import { getPickup } from "./pickups.js";
import { id, notes } from "./scheduling.js";

const title = z.string().trim().min(2).max(80);
const points = z.number().int().min(0).max(100000);
const rewardCost = points.min(1);
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
export const categorySchema = z.object({
  name: title, recyclable: z.boolean(), active: z.boolean(), pointsPerKg: points,
});
export const categoryUpdateSchema = z.union([categorySchema, z.strictObject({ active: z.boolean() })]);
export const rewardSchema = z.object({
  title, description: notes, points: rewardCost, active: z.boolean(),
});
export const redemptionSchema = z.object({
  requestId: id.transform((value) => value.toLowerCase()), expectedPoints: rewardCost,
});
export const campaignSchema = z.object({
  title, description: notes, categoryId: id, startsAt: date, endsAt: date, bonus: points,
}).refine(({ startsAt, endsAt }) => startsAt < endsAt, "End must be after the start.");
export const verifySchema = z.object({ status: z.enum(["active", "rejected"]) });
export const complaintSchema = z.object({
  pickupId: id, issue: z.enum(["Missed collection", "Incorrect record", "Service issue", "Other"]),
  description: notes.min(5),
});
export const complaintResponseSchema = z.object({
  status: z.enum(["pending", "under review", "resolved"]),
  response: notes.refine((value) => value.length !== 1, "Enter at least two characters or leave the response blank.").default(""),
});
export const reviewSchema = z.object({
  pickupId: id, rating: z.number().int().min(1).max(5), comment: notes.min(2).max(500),
});

export async function saveProgram(db, user, type, data, programId = null) {
  requireRole(user, "admin");
  const collection = db.collection(type);
  if (type === "categories" && "name" in data) {
    data = { ...data, nameKey: data.name.toLowerCase(), pointsPerKg: data.recyclable ? data.pointsPerKg : 0 };
  }
  if (type === "campaigns") {
    const category = await db.collection("categories").findOne({ _id: data.categoryId }, { projection: { name: 1 } });
    requireCondition(category, 400, "Choose an existing waste category.");
    data = { ...data, categoryName: category.name };
  }
  const updatedAt = new Date();
  if (!programId) {
    const _id = randomUUID();
    await collection.insertOne({ _id, ...data, createdAt: updatedAt, updatedAt });
    return { _id };
  }
  const { matchedCount } = await collection.updateOne({ _id: programId }, { $set: { ...data, updatedAt } });
  requireCondition(matchedCount, 404, "Item not found.");
  return { _id: programId };
}

export async function verifyCollector(db, user, collectorId, status) {
  requireRole(user, "admin");
  const { matchedCount } = await db.collection("users").updateOne({
    _id: collectorId, role: "collector", status: "pending",
  }, { $set: { status, reviewedAt: new Date(), reviewedBy: user._id } });
  requireCondition(matchedCount, 409, "This application is no longer pending.");
  return { status };
}

export async function redeemReward({ client, db }, user, rewardId, { requestId, expectedPoints }) {
  requireRole(user, "customer");
  const ledger = db.collection("ledger");
  const _id = `redemption:${user._id}:${requestId}`;
  return client.withSession((session) => session.withTransaction(async () => {
    const previous = await ledger.findOne({ _id, customerId: user._id }, { session });
    if (previous) {
      requireCondition(previous.rewardId === rewardId && previous.points === -expectedPoints, 409,
        "This confirmation was already used for a different redemption.");
      return { points: previous.balanceAfter };
    }
    const reward = await db.collection("rewards").findOne({ _id: rewardId, active: true }, { session });
    requireCondition(reward, 404, "This reward is unavailable.");
    requireCondition(rewardCost.safeParse(reward.points).success && reward.points === expectedPoints, 409,
      "The reward cost changed. Refresh and confirm the current cost.");
    const result = await db.collection("users").findOneAndUpdate({
      _id: user._id, role: "customer", points: { $gte: reward.points },
    }, { $inc: { points: -reward.points } }, { session, returnDocument: "after" });
    requireCondition(result, 409, "You don't have enough points.");
    await ledger.insertOne({
      _id, customerId: user._id, rewardId, label: reward.title, type: "redeemed",
      points: -reward.points, balanceAfter: result.points, createdAt: new Date(),
    }, { session });
    return { points: result.points };
  }));
}

export function listComplaints(db, user) {
  requireRole(user, "customer", "admin");
  const filter = user.role === "customer" ? { customerId: user._id } : {};
  return db.collection("complaints").find(filter).sort({ createdAt: -1 }).toArray();
}

export async function createComplaint(db, user, { pickupId, issue, description }) {
  requireRole(user, "customer");
  await getPickup(db, user, pickupId);
  const _id = randomUUID();
  await db.collection("complaints").insertOne({
    _id, pickupId, issue, description, customerId: user._id, customerName: user.name,
    status: "pending", responses: [], createdAt: new Date(),
  });
  return { _id };
}

export async function respondToComplaint(db, user, complaintId, { status, response }) {
  requireRole(user, "admin");
  const at = new Date();
  const complaints = db.collection("complaints");
  const filter = { _id: complaintId, ...(!response && { status: { $ne: status } }) };
  const { matchedCount } = await complaints.updateOne(filter, {
    $set: { status, updatedAt: at }, $push: { responses: { text: response, status, at, author: user.name } },
  });
  if (!matchedCount) {
    requireCondition(!response && await complaints.findOne({ _id: complaintId }, { projection: { _id: 1 } }), 404, "Complaint not found.");
    throw new HttpError(409, "Choose a different status or enter a response.");
  }
  return { status };
}

export async function createReview(db, user, { pickupId, rating, comment }) {
  requireRole(user, "customer");
  const pickup = await getPickup(db, user, pickupId);
  requireCondition(pickup.status === "completed", 409, "Review a pickup after it is completed.");
  requireCondition(pickup.collectorId, 409, "This pickup has no assigned collector to review.");
  try {
    await db.collection("reviews").insertOne({
      _id: pickupId, customerId: user._id, collectorId: pickup.collectorId, name: user.name, rating, comment, createdAt: new Date(),
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, "You've already reviewed this pickup.");
    throw error;
  }
  return { _id: pickupId };
}

export async function collectorDirectory(db, collectorId) {
  return db.collection("users").aggregate([
    { $match: { role: "collector", ...(collectorId ? { _id: collectorId } : { status: "active" }) } },
    { $sort: { name: 1 } },
    { $project: { name: 1, serviceArea: 1, vehicle: 1 } },
    { $lookup: {
      from: "reviews", localField: "_id", foreignField: "collectorId", as: "rating",
      pipeline: [{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }],
    } },
    { $lookup: {
      from: "reviews", localField: "_id", foreignField: "collectorId", as: "reviews",
      pipeline: [{ $sort: { createdAt: -1 } }, { $limit: 10 }, { $project: { name: 1, rating: 1, comment: 1, createdAt: 1 } }],
    } },
    { $set: { rating: { $first: "$rating" } } },
  ]).toArray();
}
