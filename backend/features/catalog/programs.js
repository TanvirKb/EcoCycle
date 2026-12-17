import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { id, notes } from "../../shared/scheduling.js";

const title = z.string().trim().min(2).max(80);
const points = z.number().int().min(0).max(100000);
export const rewardCost = points.min(1);
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
export const categorySchema = z.object({
  name: title, recyclable: z.boolean(), active: z.boolean(), pointsPerKg: points,
});
export const categoryUpdateSchema = z.union([categorySchema, z.strictObject({ active: z.boolean() })]);
export const rewardSchema = z.object({
  title, description: notes, points: rewardCost, active: z.boolean(),
});

export const campaignSchema = z.object({
  title, description: notes, categoryId: id, startsAt: date, endsAt: date, bonus: points,
}).refine(({ startsAt, endsAt }) => startsAt < endsAt, "End must be after the start.");

// Categories, campaigns, and rewards use the same admin save flow, with rules specific to each type.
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
