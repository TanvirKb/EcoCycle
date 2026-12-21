import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { id, notes } from "../../shared/scheduling.js";

const title = z.string().trim().min(2).max(80);
const points = z.number().int().min(0).max(100000);
export const rewardCost = points.min(1);
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
// Member 4 (Module 3) - Waste categories and point rules
export const categorySchema = z.object({
  name: title, recyclable: z.boolean(), active: z.boolean(), pointsPerKg: points,
});
export const categoryUpdateSchema = z.union([categorySchema, z.strictObject({ active: z.boolean() })]);
// Member 3 (Module 3) - Redeem rewards
export const rewardSchema = z.object({
  title, description: notes, points: rewardCost, active: z.boolean(),
});

// Member 4 (Module 1) - Recycling campaigns
export const campaignSchema = z.object({
  title, description: notes, categoryId: id, startsAt: date, endsAt: date, bonus: points,
  imageId: id.nullish(),
}).refine(({ startsAt, endsAt }) => startsAt < endsAt, "End must be after the start.");

// Shared by Members 3 and 4 - Save catalog items
// Use one save function for categories, campaigns and rewards.
export async function saveProgram(db, user, type, data, programId = null) {
  requireRole(user, "admin");
  const collection = db.collection(type);
  if (type === "categories" && "name" in data) {
    // nameKey makes duplicate category names case-insensitive.
    data = { ...data, nameKey: data.name.toLowerCase() };
    if (!data.recyclable) data.pointsPerKg = 0;
  }
  if (type === "campaigns") {
    const category = await db.collection("categories").findOne({ _id: data.categoryId }, { projection: { name: 1 } });
    requireCondition(category, 400, "Choose an existing waste category.");
    if (data.imageId) {
      const image = await db.collection("campaignImages").findOne({ _id: data.imageId }, { projection: { _id: 1 } });
      requireCondition(image, 400, "Choose an existing campaign image.");
    }
    data = { ...data, categoryName: category.name };
  }
  // Create a new item when there is no ID. Otherwise update the existing item.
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
