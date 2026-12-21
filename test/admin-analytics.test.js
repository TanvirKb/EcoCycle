import assert from "node:assert/strict";
import test from "node:test";
import { report } from "../backend/features/reports/reports.js";
import { timeZone } from "../backend/shared/scheduling.js";

const admin = { role: "admin" };
const emptyPickups = { counts: [], waste: [], customers: [], collectors: [], ratings: [], customerActivity: [] };

function fixture(pickups = emptyPickups, rewards = { periods: [], earned: [] }) {
  const pipelines = new Map();
  const db = { collection: (name) => ({
    aggregate(pipeline) {
      pipelines.set(name, pipeline);
      return {
        next: async () => {
          if (name === "pickups") return structuredClone(pickups);
          return structuredClone(rewards);
        },
        toArray: async () => [],
      };
    },
  }) };
  return { db, pipelines };
}

test("admin analytics combine pickup, participation, collector and period reward statistics", async () => {
  const pickups = {
    counts: [{ _id: "completed", count: 2 }, { _id: "cancelled", count: 1 }],
    waste: [{ _id: "paper", name: "Paper", kilograms: 4.5 }],
    customers: [{ count: 1 }],
    customerActivity: [{ _id: "c1", name: "First customer", requests: 3, kilograms: 4.5 }],
    collectors: [{ _id: "collector", name: "Collector", completed: 2, cancelled: 1, averageRating: 3.5 }],
    ratings: [],
  };
  const rewards = {
    periods: [
      { _id: { month: "2026-11", type: "earned" }, points: 40, count: 1 },
      { _id: { month: "2026-12", type: "earned" }, points: 30, count: 1 },
      { _id: { month: "2026-12", type: "redeemed" }, points: -25, count: 2 },
    ],
    earned: [{ _id: "c1", points: 40 }, { _id: "c2", name: "Other customer", points: 30 }],
  };
  const { db, pipelines } = fixture(pickups, rewards);
  const filters = new URLSearchParams({ from: "2026-11-01T00:00:00+06:00", to: "2027-01-01T00:00:00+06:00" });
  const result = await report(db, admin, filters);
  assert.deepEqual(result.counts, { completed: 2, cancelled: 1 });
  assert.deepEqual(result.waste, pickups.waste);
  assert.equal(result.customers, 1);
  assert.deepEqual(result.collectors, pickups.collectors);
  assert.deepEqual(result.customerActivity, [
    { ...pickups.customerActivity[0], points: 40 },
    { _id: "c2", name: "Other customer", points: 30, kilograms: 0, requests: 0 },
  ]);
  assert.deepEqual(result.points, [{ _id: "earned", points: 70, count: 2 }, { _id: "redeemed", points: -25, count: 2 }]);
  assert.deepEqual(result.rewardTrend[1], { month: "2026-12", earned: { points: 30, count: 1 }, redeemed: { points: -25, count: 2 } });

  const range = { $gte: new Date("2026-10-31T18:00:00Z"), $lt: new Date("2026-12-31T18:00:00Z") };
  const [requestsMatch, pickupFacets] = pipelines.get("pickups");
  assert.deepEqual(requestsMatch.$match, { createdAt: range });
  assert.deepEqual(pickupFacets.$facet.waste[0].$match, { status: { $in: ["collected", "completed"] } });
  assert.equal(pickupFacets.$facet.collectors[1].$lookup.from, "reviews");
  const [ledgerMatch, ledgerFacets] = pipelines.get("ledger");
  assert.deepEqual(ledgerMatch.$match.createdAt, range);
  assert.equal(ledgerFacets.$facet.periods[0].$group._id.month.$dateToString.timezone, timeZone);
});

test("admin analytics handle empty periods, reject invalid dates and keep details private", async () => {
  const { db, pipelines } = fixture();
  const empty = await report(db, admin, new URLSearchParams());
  assert.deepEqual(empty, {
    counts: {}, waste: [], customers: 0, collectors: [], rating: null, points: [], customerActivity: [], rewardTrend: [],
  });
  for (const dates of [{ from: "2026-02-30" }, { from: "2026-12-15", to: "2026-12-15" }]) {
    await assert.rejects(() => report(db, admin, new URLSearchParams(dates)), { status: 400 });
  }
  await assert.rejects(() => report(db, { role: "customer" }, new URLSearchParams()), { status: 403 });
  pipelines.clear();
  const collector = await report(db, { role: "collector", _id: "collector" }, new URLSearchParams());
  assert.equal(collector.customerActivity, undefined);
  assert.equal(collector.rewardTrend, undefined);
  assert.deepEqual(pipelines.get("pickups")[0].$match, { collectorId: "collector" });
  assert.equal(pipelines.has("ledger"), false);
});
