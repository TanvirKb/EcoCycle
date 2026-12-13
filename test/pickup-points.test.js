import assert from "node:assert/strict";
import test from "node:test";
import { actionSchema, createPickup, updatePickup } from "../backend/pickups.js";

const paperId = "3d93ff9f-9e04-4c96-82ec-e2e4542afd41";
const organicId = "71f1bb21-39ba-424a-b5e8-2d8a026c44c5";
const collector = { _id: "collector", role: "collector", status: "active", name: "Collector" };

function pickupFixture({ newRequest = false } = {}) {
  const pickup = newRequest ? {} : {
    _id: "pickup", status: "on the way", categoryId: paperId, categoryName: "Paper",
    collectorId: collector._id, customerId: "customer", customerEmail: "customer@example.test",
    estimate: 50, scheduledAt: new Date(), history: [], campaigns: [],
  };
  const customer = { points: 12 };
  const ledger = [];
  const categories = [
    { _id: paperId, name: "Paper", active: true, recyclable: true, pointsPerKg: 100 },
    { _id: organicId, name: "Organic", active: true, recyclable: false, pointsPerKg: 0 },
  ];
  const collections = {
    categories: {
      find: (query) => ({ toArray: async () => categories.filter(({ _id }) => query._id.$in.includes(_id)) }),
      findOne: async ({ _id, active }) => categories.find((category) => category._id === _id && category.active === active),
    },
    campaigns: { find: () => ({ toArray: async () => [] }) },
    pickups: {
      findOne: async () => structuredClone(pickup),
      insertOne: async (record) => { Object.assign(pickup, record); },
      updateOne: async (query, update) => {
        assert.equal(query._id, pickup._id);
        Object.assign(pickup, update.$set);
        pickup.history.push(update.$push.history);
      },
    },
    users: {
      updateOne: async (query, update) => {
        assert.equal(query._id, pickup.customerId);
        customer.points += update.$inc.points;
      },
    },
    ledger: { insertOne: async (entry) => ledger.push(entry) },
    outbox: { bulkWrite: async () => {}, updateMany: async () => {} },
  };
  const connection = {
    client: { withSession: (run) => run({ withTransaction: (transaction) => transaction() }) },
    db: { collection: (name) => collections[name] },
  };
  const act = (input) => updatePickup(connection, collector, pickup._id, actionSchema.parse(input));
  const request = (categoryId) => createPickup(connection, {
    _id: "customer", role: "customer", name: "Customer", email: "customer@example.test",
  }, {
    categoryId, estimate: 2, scheduledAt: new Date(), address: "10 Test Road", point: { lat: 23.81, lng: 90.41 },
  });
  return { pickup, customer, ledger, categories, act, request };
}

test("new requests retain the booked category rate when it is changed or deactivated before collection", async () => {
  const { pickup, categories, act, request, ledger } = pickupFixture({ newRequest: true });
  await request(paperId);
  const [paper, organic] = categories;
  Object.assign(paper, { name: "Renamed", active: false, recyclable: false, pointsPerKg: 0 });
  Object.assign(organic, { recyclable: true, pointsPerKg: 4 });
  Object.assign(pickup, { status: "on the way", collectorId: collector._id });
  await act({ action: "collect", quantities: [
    { categoryId: paperId, quantity: 2 },
    { categoryId: organicId, quantity: 3 },
  ], notes: "" });
  assert.deepEqual(pickup.collection.entries.map(({ name, points }) => [name, points]), [
    ["Paper", 200],
    ["Organic", 12],
  ]);
  await act({ action: "complete" });
  assert.equal(ledger[0].points, 212);
});

test("a request booked as non-recyclable stays ineligible if the category later becomes recyclable", async () => {
  const { pickup, categories, act, request, ledger } = pickupFixture({ newRequest: true });
  await request(organicId);
  Object.assign(categories[1], { recyclable: true, pointsPerKg: 5 });
  Object.assign(pickup, { status: "on the way", collectorId: collector._id, campaigns: [{ bonus: 10 }] });
  await act({ action: "collect", quantities: [{ categoryId: organicId, quantity: 3 }], notes: "" });
  await act({ action: "complete" });
  assert.equal(pickup.earnedPoints, 0);
  assert.equal(ledger.length, 0);
});

test("completion credits actual recyclable weight exactly once and records the award", async () => {
  const { pickup, customer, ledger, act } = pickupFixture();
  await act({ action: "collect", quantities: [
    { categoryId: paperId, quantity: 0.29 },
    { categoryId: organicId, quantity: 30 },
  ], notes: "" });
  assert.equal(customer.points, 12);
  assert.equal(ledger.length, 0);

  await act({ action: "complete" });
  assert.equal(pickup.status, "completed");
  assert.equal(pickup.earnedPoints, 29);
  assert.equal(customer.points, 41);
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].type, "earned");
  assert.equal(ledger[0].pickupId, pickup._id);
  assert.equal(ledger[0].customerId, pickup.customerId);
  assert.equal(ledger[0].points, 29);

  await assert.rejects(() => act({ action: "complete" }), { status: 409 });
  assert.equal(customer.points, 41);
  assert.equal(ledger.length, 1);
});

test("collection keeps whole-point flooring and supports small quantities", async () => {
  for (const [quantity, expected] of [[0.2899999999999999, 28], [1e-7, 0], [100000, 10000000]]) {
    const { pickup, act } = pickupFixture();
    await act({ action: "collect", quantities: [{ categoryId: paperId, quantity }], notes: "" });
    assert.equal(pickup.collection.entries[0].points, expected);
  }
});

test("a non-recyclable pickup completes without a balance or history entry", async () => {
  const { pickup, customer, ledger, act } = pickupFixture();
  pickup.categoryId = organicId;
  pickup.campaigns = [{ bonus: 50 }];
  await act({ action: "collect", quantities: [{ categoryId: organicId, quantity: 30 }], notes: "" });
  await act({ action: "complete" });
  assert.equal(pickup.status, "completed");
  assert.equal(pickup.earnedPoints, 0);
  assert.equal(customer.points, 12);
  assert.equal(ledger.length, 0);
});

test("deactivation and later rule changes preserve the collection reward snapshot", async () => {
  const { pickup, customer, ledger, categories, act } = pickupFixture();
  const [paper] = categories;
  paper.active = false;
  pickup.campaigns = [{ bonus: 5 }];
  await act({ action: "collect", quantities: [{ categoryId: paperId, quantity: 0.29 }], notes: "" });
  const [entry] = pickup.collection.entries;
  assert.equal(entry.recyclable, true);
  assert.equal(entry.pointsPerKg, 100);
  assert.equal(entry.points, 29);
  Object.assign(paper, { name: "Renamed", recyclable: false, pointsPerKg: 0 });
  await act({ action: "complete" });
  assert.equal(entry.name, "Paper");
  assert.equal(pickup.earnedPoints, 34);
  assert.equal(customer.points, 46);
  assert.equal(ledger[0].campaignPoints, 5);
});

test("previously recorded collections keep their stored points and original campaign eligibility", async () => {
  const { pickup, ledger, act } = pickupFixture();
  Object.assign(pickup, {
    status: "collected",
    collection: { entries: [{ categoryId: paperId, name: "Paper", quantity: 1, points: 3 }] },
    campaigns: [{ bonus: 5 }],
  });
  await act({ action: "complete" });
  assert.equal(ledger[0].points, 8);
});
