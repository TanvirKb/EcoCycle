import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { getCampaignImage, listCampaignImages, uploadCampaignImage } from "../backend/features/catalog/campaign-images.js";
import { campaignSchema, saveProgram } from "../backend/features/catalog/programs.js";

const admin = { role: "admin" };
const customer = { role: "customer" };
const categoryId = "7b4f7d23-8b79-4b52-abee-72000accc9a7";

test("campaigns can store and reuse 100 images without including image bytes in the image list", async () => {
  const images = [];
  const campaigns = [];
  const category = { _id: categoryId, name: "Plastic", active: true };
  const db = { collection(name) {
    if (name === "campaignImages") return {
      insertOne: async (image) => images.push(image),
      findOne: async (query) => images.find(({ _id }) => _id === query._id),
      find: () => ({ sort: () => ({ toArray: async () => images.map(({ data, ...image }) => image) }) }),
    };
    if (name === "categories") return {
      findOne: async () => category,
      find: () => ({ toArray: async () => [category] }),
    };
    if (name === "campaigns") return {
      insertOne: async (campaign) => campaigns.push(campaign),
      updateOne: async ({ _id }, { $set }) => {
        Object.assign(campaigns.find((campaign) => campaign._id === _id), $set);
        return { matchedCount: 1 };
      },
      findOne: async (query) => campaigns.find((campaign) =>
        campaign.imageId === query.imageId && query.categoryId.$in.includes(campaign.categoryId) &&
        campaign.startsAt <= query.startsAt.$lte && campaign.endsAt > query.endsAt.$gt),
    };
    throw new Error("Unexpected collection");
  } };
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "green" } }).png().toBuffer();
  const image = { type: "image/png", data: bytes.toString("base64") };
  for (let i = 0; i < 100; i++) {
    await uploadCampaignImage(db, admin, { name: `Image ${i + 1}`, image });
  }
  const library = await listCampaignImages(db, admin);
  assert.equal(library.length, 100);
  assert.equal(new Set(library.map(({ _id }) => _id)).size, 100);
  assert.ok(library.every((entry) => !("data" in entry)));
  const imageId = library[0]._id;
  await assert.rejects(() => uploadCampaignImage(db, customer, { name: "Forbidden", image }), { status: 403 });
  await assert.rejects(async () => listCampaignImages(db, customer), { status: 403 });
  await assert.rejects(() => uploadCampaignImage(db, admin, { name: "Invalid", image: { ...image, data: "bad" } }), { status: 400 });
  await assert.rejects(() => getCampaignImage(db, customer, imageId), { status: 404 });
  const campaign = campaignSchema.parse({
    title: "Recycle plastic", description: "", categoryId, bonus: 5,
    startsAt: new Date(Date.now() - 60000).toISOString(),
    endsAt: new Date(Date.now() + 60000).toISOString(),
    imageId,
  });
  await saveProgram(db, admin, "campaigns", campaign);
  const second = await saveProgram(db, admin, "campaigns", { ...campaign, title: "Reuse plastic" });
  assert.equal(campaigns[0].imageId, campaigns[1].imageId);
  const response = await getCampaignImage(db, customer, imageId);
  assert.equal(response.headers.get("Content-Type"), "image/jpeg");
  assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width, 32);
  await saveProgram(db, admin, "campaigns", { ...campaign, imageId: null }, second._id);
  assert.equal(campaigns[1].imageId, null);
  await assert.rejects(() => saveProgram(db, admin, "campaigns", { ...campaign, imageId: categoryId }), { status: 400 });
  await assert.rejects(() => getCampaignImage(db, { role: "collector" }, imageId), { status: 403 });
});
