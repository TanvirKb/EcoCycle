import assert from "node:assert/strict";
import test from "node:test";
import { actionSchema, createPickup, listPickups, updatePickup } from "../backend/features/pickups/pickups.js";

const paperId = "3d93ff9f-9e04-4c96-82ec-e2e4542afd41";
const organicId = "71f1bb21-39ba-424a-b5e8-2d8a026c44c5";
const collector = { _id: "collector", role: "collector", status: "active", name: "Collector" };
const customerAccount = { _id: "customer", role: "customer", name: "Customer", email: "customer@example.test" };

function pickupFixture({ newRequest = false } = {}) {
  let pickup = {};
  if (!newRequest) pickup = {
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
  const matchesPickup = (query) => Object.entries(query).every(([key, value]) => pickup[key] === value);
  const collections = {
    categories: {
      find: (query) => ({ toArray: async () => categories.filter(({ _id }) => query._id.$in.includes(_id)) }),
      findOne: async ({ _id, active }) => categories.find((category) => category._id === _id && category.active === active),
    },
    campaigns: { find: () => ({ toArray: async () => [] }) },
    pickups: {
      find: (query) => ({ sort: () => ({ toArray: async () => {
        if (matchesPickup(query)) return [structuredClone(pickup)];
        return [];
      } }) }),
      findOne: async (query) => {
        if (matchesPickup(query)) return structuredClone(pickup);
        return null;
      },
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
  const act = (input, user = collector) => updatePickup(connection, user, pickup._id, actionSchema.parse(input));
  const request = (categoryId) => createPickup(connection, customerAccount, {
    categoryId, estimate: 50, scheduledAt: new Date(), address: "10 Test Road", point: { lat: 23.81, lng: 90.41 },
  });
  const list = (user) => listPickups(connection.db, user);
  return { pickup, customer, ledger, categories, act, request, list };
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
  const { pickup, customer, ledger, act, list } = pickupFixture();
  await act({ action: "collect", quantities: [
    { categoryId: paperId, quantity: 0.29 },
    { categoryId: organicId, quantity: 30 },
  ], notes: "  Paper was bundled.  " });
  assert.equal(customer.points, 12);
  assert.equal(ledger.length, 0);
  const [saved] = await list(customerAccount);
  assert.equal(saved._id, pickup._id);
  assert.equal(saved.collection.notes, "Paper was bundled.");
  assert.ok(saved.collection.recordedAt instanceof Date);
  assert.deepEqual(saved.collection.entries.map(({ quantity }) => quantity), [0.29, 30]);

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
    pickup.estimate = 100000;
    await act({ action: "collect", quantities: [{ categoryId: paperId, quantity }], notes: "" });
    assert.equal(pickup.collection.entries[0].points, expected);
  }
});

test("collections cannot exceed the requested total across all categories", async () => {
  const { pickup, act, ledger } = pickupFixture();
  pickup.estimate = 0.3;
  const collect = (quantities) => act({ action: "collect", quantities });
  await assert.rejects(() => collect([{ categoryId: paperId, quantity: 0.31 }]), { status: 400 });
  await assert.rejects(() => collect([
    { categoryId: paperId, quantity: 0.2 },
    { categoryId: organicId, quantity: 0.11 },
  ]), { status: 400 });
  assert.equal(pickup.status, "on the way");
  assert.equal(pickup.collection, undefined);
  assert.equal(ledger.length, 0);
  // Decimal totals such as 0.1 + 0.2 must be allowed at the exact limit.
  await collect([{ categoryId: paperId, quantity: 0.1 }, { categoryId: organicId, quantity: 0.2 }]);
  assert.equal(pickup.status, "collected");
  await act({ action: "complete" });
  assert.equal(ledger[0].points, 10);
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
  const { pickup, customer, ledger, categories, act, request } = pickupFixture();
  await request(paperId);
  Object.assign(pickup, { status: "on the way", collectorId: collector._id });
  const [paper] = categories;
  Object.assign(paper, { active: false, pointsPerKg: 30 });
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

test("inactive waste can be recorded and stays ineligible after a rule becomes active", async () => {
  const { pickup, categories, ledger, act } = pickupFixture();
  const [paper] = categories;
  paper.active = false;
  pickup.campaigns = [{ bonus: 50 }];
  await act({ action: "collect", quantities: [{ categoryId: paperId, quantity: 2 }], notes: "" });
  assert.equal(pickup.collection.entries[0].quantity, 2);
  assert.equal(pickup.collection.entries[0].rewardEligible, false);
  paper.active = true;
  await act({ action: "complete" });
  assert.equal(pickup.earnedPoints, 0);
  assert.equal(ledger.length, 0);
});

test("collection rejects invalid quantities, duplicate categories and unauthorized or repeat recording", async () => {
  const { pickup, act, list } = pickupFixture();
  const row = { categoryId: paperId, quantity: 1 };
  const collect = { action: "collect", quantities: [row] };
  for (const quantity of [0, -1, Infinity, NaN, 100001, "2"]) {
    assert.equal(actionSchema.safeParse({ ...collect, quantities: [{ ...row, quantity }] }).success, false);
  }
  assert.equal(actionSchema.safeParse({ ...collect, quantities: [] }).success, false);
  const otherCollector = { ...collector, _id: "other-collector" };
  assert.equal((await list(collector)).length, 1);
  assert.deepEqual(await list(otherCollector), []);
  await assert.rejects(() => act(collect, otherCollector), { status: 404 });
  await assert.rejects(() => act(collect, { ...collector, status: "pending" }), { status: 403 });
  await assert.rejects(() => act(collect, customerAccount), { status: 403 });
  await assert.rejects(() => act({ ...collect, quantities: [row, row] }), { status: 400 });
  await assert.rejects(() => act({
    ...collect, quantities: [{ ...row, categoryId: "133bc399-115d-4d2b-930f-2a7a91bb047b" }],
  }), { status: 400 });
  assert.equal(pickup.collection, undefined);
  await act(collect);
  await assert.rejects(() => act(collect), { status: 409 });
  assert.equal(pickup.collection.entries.length, 1);
  assert.equal(pickup.collection.notes, "");
  assert.equal(pickup.history.length, 1);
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
