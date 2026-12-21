import { z } from "zod";
import { HttpError, requireCondition, requireRole } from "../../shared/http.js";
import { getPickup } from "../pickups/pickups.js";
import { id, notes } from "../../shared/scheduling.js";

// Member 3 (Module 3) - Reviews and ratings
export const reviewSchema = z.object({
  pickupId: id, rating: z.number().int().min(1).max(5), comment: notes.min(2).max(500),
});

export async function createReview(db, user, { pickupId, rating, comment }) {
  requireRole(user, "customer");
  const pickup = await getPickup(db, user, pickupId);
  requireCondition(pickup.status === "completed", 409, "Review a pickup after it is completed.");
  requireCondition(pickup.collectorId, 409, "This pickup has no assigned collector to review.");
  try {
    // Use the pickup ID so each pickup can be reviewed only once.
    await db.collection("reviews").insertOne({
      _id: pickupId, customerId: user._id, collectorId: pickup.collectorId, name: user.name, rating, comment, createdAt: new Date(),
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, "You've already reviewed this pickup.");
    throw error;
  }
  return { _id: pickupId };
}

// Calculate the average from all reviews and show the 10 latest.
export async function collectorDirectory(db, collectorId) {
  const filter = { role: "collector" };
  if (collectorId) filter._id = collectorId;
  else filter.status = "active";

  // $lookup joins users with their reviews. MongoDB calculates the rating and count.
  return db.collection("users").aggregate([
    { $match: filter },
    { $sort: { name: 1 } },
    { $project: { name: 1, serviceArea: 1, vehicle: 1 } },
    { $lookup: {
      from: "reviews", localField: "_id", foreignField: "collectorId", as: "rating",
      pipeline: [{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }],
    } },
    // Load only the ten latest reviews for display.
    { $lookup: {
      from: "reviews", localField: "_id", foreignField: "collectorId", as: "reviews",
      pipeline: [{ $sort: { createdAt: -1 } }, { $limit: 10 }, { $project: { name: 1, rating: 1, comment: 1, createdAt: 1 } }],
    } },
    { $set: { rating: { $first: "$rating" } } },
  ]).toArray();
}
