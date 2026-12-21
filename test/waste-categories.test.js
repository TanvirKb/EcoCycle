import assert from "node:assert/strict";
import test from "node:test";
import { dashboard } from "../backend/dashboard.js";
import { createPickup } from "../backend/features/pickups/pickups.js";
import { categorySchema, categoryUpdateSchema, saveProgram } from "../backend/features/catalog/programs.js";

const admin = { _id: "admin", role: "admin" };
const customer = { _id: "customer", role: "customer" };
const collector = { _id: "collector", role: "collector" };
const input = { name: "Paper", recyclable: true, active: true, pointsPerKg: 5 };
const matches = (row, query) => Object.entries(query).every(([key, value]) => row[key] === value);

function fixture() {
  const categories = [];
  function ensureUnique(nameKey, id) {
    if (categories.some((row) => row.nameKey === nameKey && row._id !== id)) {
      throw Object.assign(new Error("Duplicate category name"), { code: 11000 });
    }
  }
  const cursor = (rows = []) => ({
    sort() { return this; },
    toArray: async () => rows,
    next: async () => ({ counts: [], waste: [], customers: [], collectors: [], ratings: [] }),
  });
  const db = { collection(name) {
    if (name !== "categories") return { find: () => cursor(), aggregate: () => cursor() };
    return {
    find: (query) => cursor(categories.filter((row) => matches(row, query))),
    findOne: async (query) => categories.find((row) => matches(row, query)),
    insertOne: async (row) => {
      ensureUnique(row.nameKey, row._id);
      categories.push(row);
    },
    updateOne: async (query, { $set }) => {
      const row = categories.find((item) => matches(item, query));
      if (!row) return { matchedCount: 0 };
      if ($set.nameKey) ensureUnique($set.nameKey, row._id);
      Object.assign(row, $set);
      return { matchedCount: 1 };
    },
    };
  } };
  const create = (data, user = admin) => saveProgram(db, user, "categories", categorySchema.parse(data));
  const edit = (id, data, user = admin) => saveProgram(db, user, "categories", categoryUpdateSchema.parse(data), id);
  return { db, categories, create, edit };
}

test("admins manage category names, rates and visibility without removing records", async () => {
  const { db, categories, create, edit } = fixture();
  const paper = await create({ ...input, name: "  Paper  " });
  assert.equal(categories[0].name, "Paper");
  await assert.rejects(() => create({ ...input, name: " pApEr " }), { code: 11000 });
  const glass = await create({ ...input, name: "Glass" });
  await assert.rejects(() => edit(glass._id, { ...input, name: "PAPER" }), { code: 11000 });
  await edit(paper._id, { ...input, pointsPerKg: 25 });
  await edit(paper._id, { active: false });
  assert.equal(categories[0].pointsPerKg, 25);
  assert.equal((await dashboard(db, admin)).categories.length, 2);
  assert.deepEqual((await dashboard(db, customer)).categories.map(({ _id }) => _id), [glass._id]);
  const client = { withSession: (run) => run({ withTransaction: (transaction) => transaction() }) };
  await assert.rejects(() => createPickup({ db, client }, customer, { categoryId: paper._id }), {
    status: 400, message: /active waste category/,
  });
  await edit(paper._id, { active: true });
  assert.equal((await dashboard(db, customer)).categories.length, 2);
  await edit(paper._id, { ...input, recyclable: false, pointsPerKg: 25 });
  assert.equal(categories[0].pointsPerKg, 0);
  await assert.rejects(() => edit("missing", { active: false }), { status: 404 });
});

test("non-admins cannot create or update categories and invalid values are rejected", async () => {
  const { create, edit, categories } = fixture();
  const { _id } = await create(input);
  for (const user of [customer, collector]) {
    await assert.rejects(() => create(input, user), { status: 403 });
    await assert.rejects(() => edit(_id, { active: false }, user), { status: 403 });
    await assert.rejects(() => edit(_id, input, user), { status: 403 });
  }
  assert.equal(categories[0].active, true);
  for (const pointsPerKg of [-1, 0.5, 100001, "5", NaN]) {
    assert.equal(categorySchema.safeParse({ ...input, pointsPerKg }).success, false);
  }
  for (const name of ["  ", "X", "X".repeat(81)]) {
    assert.equal(categorySchema.safeParse({ ...input, name }).success, false);
  }
  assert.equal(categoryUpdateSchema.safeParse({ active: false, pointsPerKg: -1 }).success, false);
});
