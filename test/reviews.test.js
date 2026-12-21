import assert from "node:assert/strict";
import test from "node:test";
import { dashboard } from "../backend/dashboard.js";
import { createReview, reviewSchema } from "../backend/features/reviews/reviews.js";

const customer = { _id: "customer", role: "customer", name: "Customer" };
const collector = { _id: "collector", role: "collector", name: "Collector", status: "active" };
const pickup = {
  _id: "77f7a5be-50bc-4daa-b86a-afe050e3591f", status: "completed",
  customerId: customer._id, collectorId: collector._id,
};
const input = { pickupId: pickup._id, rating: 5, comment: "  Collected on time.  " };
const matches = (row, query) => Object.entries(query).every(([key, value]) => row[key] === value);

function fixture() {
  const record = { ...pickup };
  const reviews = [];
  const users = [
    { ...collector, serviceArea: "Dhaka", vehicle: "Truck", phone: "Private" },
    { ...collector, _id: "other-collector", name: "Other collector" },
    { ...collector, _id: "pending-collector", status: "pending" },
    customer,
  ];
  const cursor = (rows = []) => ({ sort() { return this; }, toArray: async () => rows });
  const db = { collection: (name) => ({
    findOne: async (query) => {
      if (name === "pickups" && matches(record, query)) return record;
      return null;
    },
    find: (query) => {
      if (name === "reviews") return cursor(reviews.filter((review) => matches(review, query)));
      return cursor([]);
    },
    insertOne: async (review) => {
      assert.equal(name, "reviews");
      if (reviews.some(({ _id }) => _id === review._id)) throw Object.assign(new Error("Duplicate key"), { code: 11000 });
      reviews.push(review);
    },
    aggregate: (pipeline) => {
      if (name !== "users") {
        return { toArray: async () => [] };
      }
      const [filter, , fields, stats, recent] = pipeline;
      assert.deepEqual(stats.$lookup.pipeline, [{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }]);
      for (const { $lookup } of [stats, recent]) {
        assert.equal($lookup.from, "reviews");
        assert.equal($lookup.localField, "_id");
        assert.equal($lookup.foreignField, "collectorId");
      }
      const [{ $sort }, { $limit }, projection] = recent.$lookup.pipeline;
      assert.deepEqual($sort, { createdAt: -1 });
      const project = (row, { $project }) => Object.fromEntries(
        Object.entries(row).filter(([key]) => key === "_id" || $project[key])
      );
      const collectors = [];
      for (const user of users) {
        if (!matches(user, filter.$match)) continue;
        const rows = reviews.filter(({ collectorId }) => collectorId === user._id);
        let rating = null;
        let total = 0;
        for (const review of rows) total += review.rating;
        if (rows.length) rating = { average: total / rows.length, count: rows.length };
        rows.sort((left, right) => right.createdAt - left.createdAt);
        const latestReviews = [];
        for (const row of rows.slice(0, $limit)) {
          latestReviews.push(project(row, projection));
        }
        collectors.push({
          ...project(user, fields),
          rating,
          reviews: latestReviews,
        });
      }
      return cursor(collectors);
    },
  }) };
  const submit = (user = customer, data = input) => createReview(db, user, reviewSchema.parse(data));
  return { db, record, reviews, submit };
}

test("only the owner of a completed pickup with a collector can submit one review", async () => {
  const { db, record, reviews, submit } = fixture();
  await assert.rejects(() => submit(collector), { status: 403 });
  await assert.rejects(() => submit({ ...customer, _id: "different-customer" }), { status: 404 });
  record.status = "collected";
  await assert.rejects(() => submit(), { status: 409 });
  record.status = "completed";
  record.collectorId = null;
  await assert.rejects(() => submit(), { status: 409 });
  record.collectorId = collector._id;

  const submissions = await Promise.allSettled([submit(), submit()]);
  assert.deepEqual(submissions[0].value, { _id: pickup._id });
  assert.equal(submissions[1].reason.status, 409);
  assert.equal(reviews.length, 1);
  assert.deepEqual({ ...reviews[0], createdAt: undefined }, {
    _id: pickup._id, customerId: customer._id, collectorId: collector._id,
    name: customer.name, rating: 5, comment: "Collected on time.", createdAt: undefined,
  });
  assert.ok(reviews[0].createdAt instanceof Date);
  assert.deepEqual((await dashboard(db, customer)).reviewed, [pickup._id]);
});

test("ratings must be whole stars from one to five and comments must be short", () => {
  for (const rating of [0, 6, 3.5, "5", null]) assert.equal(reviewSchema.safeParse({ ...input, rating }).success, false);
  for (const rating of [1, 2, 3, 4, 5]) assert.equal(reviewSchema.safeParse({ ...input, rating }).success, true);
  for (const comment of ["  ", "x".repeat(501)]) assert.equal(reviewSchema.safeParse({ ...input, comment }).success, false);
});

test("the collector profile and directory count every review and display the latest ten", async () => {
  const { db, reviews } = fixture();
  for (let index = 0; index < 12; index++) {
    let rating = 4;
    if (index < 2) rating = 1;
    reviews.push({
      _id: `review-${index}`, collectorId: collector._id, customerId: customer._id, name: "Customer",
      rating, comment: "Review", createdAt: new Date(index * 1000),
    });
  }
  reviews.push({ ...reviews[0], collectorId: "other-collector", rating: 5 });
  const { collectors } = await dashboard(db, customer);
  assert.equal(collectors.length, 2);
  const profile = collectors.find(({ _id }) => _id === collector._id);
  assert.equal(profile.serviceArea, "Dhaka");
  assert.equal(profile.vehicle, "Truck");
  assert.equal(profile.phone, undefined);
  assert.deepEqual(profile.rating, { average: 3.5, count: 12 });
  assert.equal(profile.reviews.length, 10);
  assert.equal(profile.reviews[0]._id, "review-11");
  assert.equal(profile.reviews[9]._id, "review-2");
  assert.ok(profile.reviews[0].createdAt instanceof Date);
  assert.equal(profile.reviews[0].customerId, undefined);
  assert.deepEqual((await dashboard(db, collector)).collectorProfile, profile);
});
