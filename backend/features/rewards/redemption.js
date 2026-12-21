import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { id } from "../../shared/scheduling.js";
import { rewardCost } from "../catalog/programs.js";

// Member 3 (Module 3) - Redeem rewards
export const redemptionSchema = z.object({
  requestId: id.transform((value) => value.toLowerCase()), expectedPoints: rewardCost,
});

export async function redeemReward({ client, db }, user, rewardId, { requestId, expectedPoints }) {
  requireRole(user, "customer");
  const ledger = db.collection("ledger");
  // The confirmation ID prevents the same reward from being redeemed twice.
  const _id = `redemption:${user._id}:${requestId}`;
  // MongoDB rolls back both the balance and the ledger if either write fails.
  return client.withSession((session) => session.withTransaction(async () => {
    // If this reward was already redeemed with the same ID, return the saved result.
    const previous = await ledger.findOne({ _id, customerId: user._id }, { session });
    if (previous) {
      requireCondition(previous.rewardId === rewardId && previous.points === -expectedPoints, 409,
        "This confirmation was already used for a different redemption.");
      return { points: previous.balanceAfter };
    }
    const reward = await db.collection("rewards").findOne({ _id: rewardId, active: true }, { session });
    requireCondition(reward, 404, "This reward is unavailable.");
    const validCost = rewardCost.safeParse(reward.points).success;
    requireCondition(validCost && reward.points === expectedPoints, 409,
      "The reward cost changed. Refresh and confirm the current cost.");
    // Check the balance, deduct points and save the history in one transaction.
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
