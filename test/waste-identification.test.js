import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { identifyWaste, validateImage } from "../backend/integrations/index.js";
import { createPickup, imageSchema } from "../backend/features/pickups/pickups.js";

const samples = [
  ["Plastic", '<path d="M54 16h20v22l14 17v55H40V55l14-17z" fill="#79b8ee"/><path d="M45 70h38v19H45z" fill="#237bb5"/>'],
  ["Paper", '<path d="M30 18h56l16 16v72H30z" fill="#fff" stroke="#667"/><path d="M43 52h45m-45 12h45m-45 12h45" stroke="#71827d" stroke-width="3"/>'],
  ["Glass", '<path d="M43 32h42l12 15v58H31V47z" fill="#9aceb5" stroke="#267465" stroke-width="3"/><path d="M41 31h46v-9H41z" fill="#59796d"/><path d="M41 53v39" stroke="white" stroke-width="5"/>'],
  ["Metal", '<rect x="34" y="24" width="60" height="84" rx="12" fill="#8795a1"/><ellipse cx="64" cy="26" rx="28" ry="9" fill="#cad2d7"/><path d="M43 49v41" stroke="#dce8ed" stroke-width="4"/>'],
  ["Electronic Waste", '<rect x="17" y="24" width="94" height="80" rx="4" fill="#26754e"/><path d="M24 41h22v34h60M30 89h21V53h53" fill="none" stroke="#dfba5a" stroke-width="4"/><rect x="45" y="45" width="38" height="38" fill="#222"/>'],
];
const categories = [];
const percentageNames = [];
for (let index = 0; index < samples.length; index++) {
  const name = samples[index][0];
  categories.push({ _id: String(index + 1), name });
  percentageNames.push(name);
}
percentageNames.push("Other or unclear");

async function sampleImage(shape, format = "png") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
    <rect width="128" height="128" fill="#edf0ef"/>${shape}
  </svg>`;
  const bytes = await sharp(Buffer.from(svg)).toFormat(format).toBuffer();
  return { type: `image/${format}`, data: bytes.toString("base64") };
}

function configureGemini(t) {
  const env = { GEMINI_API_KEY: "fixture-key", GEMINI_MODEL: "fixture-model" };
  const previous = {};
  for (const name of Object.keys(env)) previous[name] = process.env[name];
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, env);
}

function categoryPercentage(name, category, shares) {
  if (shares) return shares[name] ?? 0;
  if (name === (category || "Other or unclear")) return 100;
  return 0;
}

function prediction(category, explanation, shares) {
  const percentages = {};
  for (const name of percentageNames) {
    percentages[name] = categoryPercentage(name, category, shares);
  }
  const result = JSON.stringify({ percentages, explanation });
  return Response.json({ candidates: [{
    finishReason: "STOP",
    content: { parts: [{ thought: true, text: "Internal thought" }, { text: result }] },
  }] });
}

test("Gemini receives decoded images and returns an explanation for each of the five categories", async (t) => {
  configureGemini(t);
  let expected;
  const provider = t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent");
    assert.equal(request.headers["x-goog-api-key"], "fixture-key");
    const body = JSON.parse(request.body);
    const schema = body.generationConfig.responseJsonSchema;
    assert.deepEqual(schema.properties.percentages.required, percentageNames);
    assert.deepEqual(schema.required, ["percentages", "explanation"]);
    const { inlineData } = body.contents[0].parts[1];
    assert.equal(inlineData.mimeType, "image/jpeg");
    const photo = await sharp(Buffer.from(inlineData.data, "base64")).metadata();
    assert.equal(photo.width, 128);
    assert.equal(photo.exif, undefined);
    return prediction(expected, `The main object resembles ${expected.toLowerCase()} waste.`);
  });
  const activeCategories = [...categories, { _id: "organic", name: "Organic Waste" }];
  for (const [index, [name, shape]] of samples.entries()) {
    expected = name;
    let format = "png";
    if (index % 2) format = "jpeg";
    const image = await sampleImage(shape, format);
    const result = await identifyWaste(image, activeCategories);
    assert.deepEqual(result.suggestion, categories[index]);
    assert.deepEqual(result.percentages[0], { name, percentage: 100 });
    assert.match(result.explanation, /The main object resembles/);
  }
  assert.equal(provider.mock.callCount(), 5);
});

test("unclear, blocked, and unavailable category results allow manual selection", async (t) => {
  configureGemini(t);
  const unclear = await sampleImage('<circle cx="64" cy="64" r="14" fill="#888"/>');
  let response = () => prediction("", "The photo is too blurry to tell.");
  const provider = t.mock.method(globalThis, "fetch", async () => response());
  const result = await identifyWaste(unclear, categories);
  assert.equal(result.suggestion, null);
  assert.equal(result.explanation, "The photo is too blurry to tell.");
  response = () => Response.json({ promptFeedback: { blockReason: "SAFETY" } });
  assert.equal((await identifyWaste(unclear, categories)).suggestion, null);
  response = () => prediction("Glass", "This looks like a bottle.");
  assert.equal((await identifyWaste(unclear, [categories[0]])).suggestion, null);
  assert.equal((await identifyWaste(unclear, [{ _id: "organic", name: "Organic Waste" }])).suggestion, null);
  assert.equal(provider.mock.callCount(), 3);
});

test("mixed waste suggests the largest estimated share and handles ties, unknown waste and invalid totals", async (t) => {
  configureGemini(t);
  const photo = await sampleImage(samples[0][1] + samples[1][1]);
  let shares = { Plastic: 25, Paper: 60, Glass: 15 };
  t.mock.method(globalThis, "fetch", async () => prediction("", "Mixed waste.", shares));
  const result = await identifyWaste(photo, categories);
  assert.deepEqual(result.suggestion, categories[1]);
  assert.deepEqual(result.percentages.slice(0, 3), [
    { name: "Paper", percentage: 60 },
    { name: "Plastic", percentage: 25 },
    { name: "Glass", percentage: 15 },
  ]);
  assert.equal((await identifyWaste(photo, [categories[0]])).suggestion, null);
  shares = { Plastic: 50, Paper: 50 };
  assert.equal((await identifyWaste(photo, categories)).suggestion, null);
  shares = { Plastic: 40, "Other or unclear": 60 };
  assert.equal((await identifyWaste(photo, categories)).suggestion, null);
  shares = { Plastic: 80, Paper: 80 };
  await assert.rejects(() => identifyWaste(photo, categories), { status: 502 });
});

test("image validation rejects unsupported, corrupt, spoofed and oversized inputs before Gemini", async (t) => {
  configureGemini(t);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected provider call"); });
  const png = await sampleImage(samples[0][1]);
  assert.deepEqual(await validateImage(png), png);
  const tooManyPixels = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: "#eee" } }).png().toBuffer();
  for (const image of [
    { ...png, type: "image/gif" },
    { ...png, type: "image/jpeg" },
    { ...png, data: Buffer.from(png.data, "base64").subarray(0, 20).toString("base64") },
    { ...png, data: tooManyPixels.toString("base64") },
    { ...png, data: Buffer.alloc(2 * 1024 * 1024 + 1).toString("base64") },
  ]) {
    await assert.rejects(() => identifyWaste(image, categories), { status: 400 });
  }
  assert.equal(imageSchema.safeParse({ type: "image/png", data: "not base64!" }).success, false);
  assert.equal(provider.mock.callCount(), 0);
});

test("Gemini outages and malformed responses do not prevent a manual pickup with a saved photo", async (t) => {
  configureGemini(t);
  const image = await sampleImage(samples[0][1]);
  let response = () => new Response(null, { status: 503 });
  const provider = t.mock.method(globalThis, "fetch", async () => response());
  await assert.rejects(() => identifyWaste(image, categories), { status: 502 });
  response = () => new Response("<html>Bad gateway</html>");
  await assert.rejects(() => identifyWaste(image, categories), { status: 502 });
  response = () => Response.json({ candidates: [{ content: { parts: [{ text: "{not JSON}" }] } }] });
  await assert.rejects(() => identifyWaste(image, categories), { status: 502 });
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(() => identifyWaste(image, categories), { status: 503 });
  const selected = categories[1];
  const stored = {};
  const connection = {
    client: { withSession: (run) => run({ withTransaction: (transaction) => transaction() }) },
    db: { collection: (name) => ({
      findOne: async (query) => {
        assert.deepEqual(query, { _id: selected._id, active: true });
        return selected;
      },
      find: () => ({ toArray: async () => [] }),
      insertOne: async (document) => { stored[name] = document; },
      bulkWrite: async () => {},
    }) },
  };
  const customer = { _id: "customer", role: "customer", email: "test@example.test" };
  const point = { lat: 23.8103, lng: 90.4125 };
  const { _id } = await createPickup(connection, customer, {
    categoryId: selected._id, image, point, address: "10 Test Road", estimate: 2, scheduledAt: new Date(),
  });
  assert.equal(stored.pickups.categoryId, selected._id);
  assert.equal(stored.pickups.status, "pending");
  assert.deepEqual(stored.pickups.point, point);
  assert.deepEqual(stored.pickupImages, { _id, ...image });
  assert.equal(provider.mock.callCount(), 3);
});
