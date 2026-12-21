import assert from "node:assert/strict";
import test from "node:test";
import { complaintResponseSchema, complaintSchema, createComplaint, listComplaints, respondToComplaint } from "../backend/features/complaints/complaints.js";

const customer = { _id: "customer", role: "customer", name: "Customer" };
const otherCustomer = { ...customer, _id: "other-customer" };
const admin = { _id: "admin", role: "admin", name: "Administrator" };
const collector = { _id: "collector", role: "collector" };
const input = {
  pickupId: "0ee9a9b1-beb0-4ea3-8ba6-43e335c205d8",
  issue: "Missed collection",
  description: "  The pickup did not take place.  ",
};

function fixture() {
  const records = [];
  const pickup = { _id: input.pickupId, customerId: customer._id };
  const matches = (record, filter) => Object.entries(filter).every(([key, value]) => record[key] === value);
  const collections = {
    pickups: { findOne: async (filter) => {
      if (matches(pickup, filter)) return pickup;
      return null;
    } },
    complaints: {
      find: (filter) => ({ sort: () => ({ toArray: async () => structuredClone(records.filter((record) => matches(record, filter))) }) }),
      findOne: async (filter) => records.find((record) => matches(record, filter)),
      insertOne: async (record) => records.push(record),
      updateOne: async ({ _id, status }, { $set, $push }) => {
        const record = records.find((entry) => entry._id === _id && entry.status !== status?.$ne);
        if (!record) return { matchedCount: 0 };
        Object.assign(record, $set);
        record.responses.push($push.responses);
        return { matchedCount: 1 };
      },
    },
  };
  const db = { collection: (name) => collections[name] };
  const submit = (user = customer) => createComplaint(db, user, complaintSchema.parse(input));
  const update = (id, data, user = admin) => respondToComplaint(db, user, id, complaintResponseSchema.parse(data));
  return { db, records, submit, update };
}

test("customers submit complaints for their own pickups and only see their own records", async () => {
  const { db, records, submit } = fixture();
  await assert.rejects(() => submit(otherCustomer), { status: 404 });
  await assert.rejects(() => submit(admin), { status: 403 });
  await assert.rejects(() => submit(collector), { status: 403 });
  const { _id } = await submit();
  const [saved] = await listComplaints(db, customer);
  assert.equal(saved._id, _id);
  assert.equal(saved.pickupId, input.pickupId);
  assert.equal(saved.description, input.description.trim());
  assert.equal(saved.status, "pending");
  assert.ok(saved.createdAt instanceof Date);
  assert.deepEqual(saved.responses, []);
  assert.deepEqual(await listComplaints(db, otherCustomer), []);
  assert.deepEqual(await listComplaints(db, admin), records);
  assert.throws(() => listComplaints(db, collector), { status: 403 });
});

test("admin status changes and responses are recorded and visible on the customer's next read", async () => {
  const { db, submit, update } = fixture();
  const { _id } = await submit();
  await assert.rejects(() => update(_id, { status: "resolved" }, customer), { status: 403 });
  await assert.rejects(() => update(_id, { status: "resolved" }, collector), { status: 403 });
  await assert.rejects(() => update("missing", { status: "resolved" }), { status: 404 });
  await assert.rejects(() => update(_id, { status: "pending" }), { status: 409 });
  assert.deepEqual(await update(_id, { status: "under review" }), { status: "under review" });
  await update(_id, { status: "under review", response: "  We contacted the collector.  " });
  await update(_id, { status: "resolved", response: "A replacement pickup was arranged." });
  await update(_id, { status: "pending", response: "" });

  const [saved] = await listComplaints(db, customer);
  assert.equal(saved.status, "pending");
  assert.deepEqual(saved.responses.map(({ status, text }) => [status, text]), [
    ["under review", ""],
    ["under review", "We contacted the collector."],
    ["resolved", "A replacement pickup was arranged."],
    ["pending", ""],
  ]);
  for (const entry of saved.responses) {
    assert.equal(entry.author, admin.name);
    assert.ok(entry.at >= saved.createdAt);
  }
  assert.deepEqual(saved.updatedAt, saved.responses.at(-1).at);
});

test("complaint validation accepts supported types and rejects invalid updates", () => {
  for (const issue of ["Missed collection", "Incorrect record", "Service issue", "Other"]) {
    assert.equal(complaintSchema.safeParse({ ...input, issue }).success, true);
  }
  for (const invalid of [{ issue: "Unknown" }, { pickupId: "invalid" }, { description: " " }, { description: "x".repeat(1001) }]) {
    assert.equal(complaintSchema.safeParse({ ...input, ...invalid }).success, false);
  }
  for (const data of [{ status: "closed" }, { status: "pending", response: "x" }, { status: "resolved", response: "x".repeat(1001) }]) {
    assert.equal(complaintResponseSchema.safeParse(data).success, false);
  }
});
