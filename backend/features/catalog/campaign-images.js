import { randomUUID } from "node:crypto";
import { imageResponse, validateImage } from "../../shared/images.js";
import { requireCondition, requireRole } from "../../shared/http.js";

// Member 4 (Module 1) - Store reusable campaign images
export function listCampaignImages(db, user) {
  requireRole(user, "admin");
  // The library list needs names and IDs. Load the actual image only when selected.
  return db.collection("campaignImages").find({}, { projection: { data: 0 } })
    .sort({ createdAt: -1 }).toArray();
}

export async function uploadCampaignImage(db, user, { name, image }) {
  requireRole(user, "admin");
  // Resize photos to save database space.
  const file = await validateImage(image, { forAnalysis: true });
  const entry = { _id: randomUUID(), name, createdAt: new Date() };
  await db.collection("campaignImages").insertOne({ ...entry, ...file });
  return entry;
}

export async function getCampaignImage(db, user, imageId) {
  requireRole(user, "admin", "customer");
  if (user.role === "customer") {
    const now = new Date();
    const activeCategories = await db.collection("categories").find({ active: true }, { projection: { _id: 1 } }).toArray();
    const activeCategoryIds = [];
    for (const category of activeCategories) {
      activeCategoryIds.push(category._id);
    }
    // Customers can see an image when it belongs to an active campaign.
    const campaign = await db.collection("campaigns").findOne({
      imageId, categoryId: { $in: activeCategoryIds },
      startsAt: { $lte: now }, endsAt: { $gt: now },
    });
    requireCondition(campaign, 404, "Campaign image not found.");
  }
  const image = await db.collection("campaignImages").findOne({ _id: imageId });
  requireCondition(image, 404, "Campaign image not found.");
  return imageResponse(image);
}
