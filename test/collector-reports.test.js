import assert from "node:assert/strict";
import test from "node:test";
import { report } from "../backend/features/reports/reports.js";

const collector = { _id: "collector", role: "collector" };
const glass = { categoryId: "glass", name: "Glass", quantity: 3.25 };
const paper = { categoryId: "paper", name: "Paper", quantity: 0.5 };
const jobs = [
  { _id: "early", scheduledAt: "2026-12-14T17:59:59.999Z", status: "completed", entries: [paper] },
  { _id: "first", scheduledAt: "2026-12-14T18:00:00.000Z", status: "completed", entries: [glass, paper] },
  { _id: "second", scheduledAt: "2026-12-15T08:00:00.000Z", status: "completed", entries: [paper] },
  { _id: "cancelled", scheduledAt: "2026-12-15T09:00:00.000Z", status: "cancelled" },
  { _id: "unrated", scheduledAt: "2026-12-15T10:00:00.000Z", status: "completed", entries: [paper] },
  { _id: "collected", scheduledAt: "2026-12-15T17:59:59.999Z", status: "collected", entries: [paper] },
  { _id: "late", scheduledAt: "2026-12-15T18:00:00.000Z", status: "cancelled" },
  { _id: "external", scheduledAt: "2026-12-15T12:00:00.000Z", status: "completed", collectorId: "other", entries: [glass] },
];
const reviews = [
  { _id: "first", collectorId: collector._id, rating: 5 },
  { _id: "second", collectorId: collector._id, rating: 2 },
  { _id: "early", collectorId: collector._id, rating: 1 },
  { _id: "unrated", collectorId: "other", rating: 1 },
  { _id: "external", collectorId: "other", rating: 1 },
];

// Use test pickups and reviews to check the date and collector filters.
const db = { collection(name) {
  assert.equal(name, "pickups");
  return { aggregate(pipeline) {
    const [{ $match }, { $sort }, { $lookup }, { $project }] = pipeline;
    assert.deepEqual($sort, { scheduledAt: -1, _id: -1 });
    assert.equal($lookup.from, "reviews");
    assert.equal($lookup.localField, "_id");
    assert.equal($lookup.foreignField, "_id");
    assert.equal($project.entries, "$collection.entries");
    const range = $match.scheduledAt;
    const reviewCollector = $lookup.pipeline[0].$match.collectorId;
    const rows = [];
    for (const job of jobs) {
      const row = {
        collectorId: collector._id, customerId: "customer", customerName: "Customer", categoryName: "Paper",
        ...job, scheduledAt: new Date(job.scheduledAt),
      };
      if (row.collectorId !== $match.collectorId) continue;
      if (range?.$gte && !(row.scheduledAt >= range.$gte)) continue;
      if (range?.$lt && !(row.scheduledAt < range.$lt)) continue;
      row.rating = reviews.find((entry) => entry._id === row._id && entry.collectorId === reviewCollector)?.rating;
      rows.push(row);
    }
    rows.sort((left, right) => right.scheduledAt - left.scheduledAt);
    return { toArray: async () => rows };
  } };
} };

test("collector report uses scheduled-date boundaries, actual weights and submitted ratings", async () => {
  const period = new URLSearchParams({ from: "2026-12-15T00:00:00+06:00", to: "2026-12-16T00:00:00+06:00" });
  const result = await report(db, collector, period);
  assert.deepEqual(result.counts, { collected: 1, completed: 3, cancelled: 1 });
  assert.deepEqual(result.waste, [{ _id: "glass", name: "Glass", kilograms: 3.25 }, { _id: "paper", name: "Paper", kilograms: 2 }]);
  assert.deepEqual(result.rating, { _id: null, average: 3.5, count: 2 });
  assert.deepEqual(result.records.map(({ _id }) => _id), ["collected", "unrated", "cancelled", "second", "first"]);
  assert.deepEqual(result.records.at(-1), {
    _id: "first", scheduledAt: new Date("2026-12-14T18:00:00Z"), customerName: "Customer",
    categories: ["Glass", "Paper"], kilograms: 3.75, status: "completed", rating: 5,
  });
  assert.equal(result.records.find(({ _id }) => _id === "cancelled").kilograms, null);
  assert.equal(result.records.find(({ _id }) => _id === "unrated").rating, null);
  const allDates = await report(db, collector, new URLSearchParams());
  assert.equal(allDates.counts.cancelled, 2);
  assert.equal(allDates.rating.count, 3);
});

test("collector reports ignore requested collector IDs and reject customer access", async () => {
  const result = await report(db, collector, new URLSearchParams({ collectorId: "other" }));
  assert.equal(result.records.length, 7);
  assert.ok(result.records.every(({ _id }) => _id !== "external"));
  const other = await report(db, { ...collector, _id: "other" }, new URLSearchParams());
  assert.deepEqual(other.records.map(({ _id }) => _id), ["external"]);
  await assert.rejects(() => report(db, { role: "customer" }, new URLSearchParams()), { status: 403 });
});

test("collector reports validate dates and return an empty report outside the selected range", async () => {
  const { counts, records, waste, rating } = await report(db, collector, new URLSearchParams({ from: "2026-12-17" }));
  assert.deepEqual({ counts, records, waste, rating }, { counts: {}, records: [], waste: [], rating: null });
  for (const period of [{ from: "2026-02-30" }, { to: "yesterday" }, { from: "2026-12-16", to: "2026-12-15" }]) {
    await assert.rejects(() => report(db, collector, new URLSearchParams(period)), { status: 400 });
  }
});
