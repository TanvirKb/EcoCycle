import assert from "node:assert/strict";
import test from "node:test";
import { dashboard } from "../backend/dashboard.js";
import { redeemReward, redemptionSchema } from "../backend/features/rewards/redemption.js";

const customer = { _id: "customer", role: "customer" };
const reward = { _id: "reward", title: "Configured reward", active: true, points: 10 };
const confirmation = { requestId: "0589c8ca-ab19-473b-93b7-fc20022a6d66", expectedPoints: reward.points };
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);

function fixture(points) {
  const account = { ...customer, points };
  const configuredReward = { ...reward };
  const entries = [];
  let pending = Promise.resolve();
  let failWrite = false;
  const cursor = (rows = []) => ({ sort() { return this; }, toArray: async () => structuredClone(rows) });
  const db = { collection: (name) => ({
    find: (filter) => {
      if (name === "ledger") return cursor(entries.filter((row) => matches(row, filter)).sort((a, b) => a.createdAt - b.createdAt));
      return cursor([]);
    },
    aggregate: () => cursor(),
    findOne: async (filter) => {
      if (name === "rewards") {
        if (matches(configuredReward, filter)) return configuredReward;
        return null;
      }
      return entries.find((row) => matches(row, filter));
    },
    findOneAndUpdate: async ({ points: { $gte }, ...filter }, { $inc }) => {
      assert.equal(name, "users");
      if (!matches(account, filter) || account.points < $gte) return null;
      account.points += $inc.points;
      return { ...account };
    },
    insertOne: async (entry) => {
      assert.equal(name, "ledger");
      if (failWrite) throw new Error("Ledger write failed");
      assert.ok(entries.every(({ _id }) => _id !== entry._id));
      entries.push(entry);
    },
  }) };
  // Simulate transactions and roll back the balance if saving fails.
  const client = { withSession: (run) => run({ withTransaction(transaction) {
    const job = pending.then(async () => {
      const previous = account.points;
      try {
        return await transaction();
      } catch (error) {
        account.points = previous;
        throw error;
      }
    });
    pending = job.catch(() => {});
    return job;
  } }) };
  const redeem = (input = confirmation, user = customer, rewardId = reward._id) => redeemReward(
    { client, db }, user, rewardId, redemptionSchema.parse(input),
  );
  return { account, configuredReward, db, entries, redeem, failLedgerWrite: () => { failWrite = true; } };
}

test("redeeming an affordable reward deducts its cost and records the balance", async () => {
  const { account, db, entries, redeem } = fixture(10);
  entries.push(
    { _id: "earned", customerId: customer._id, type: "earned", points: 15, createdAt: new Date(0) },
    { _id: "legacy", customerId: customer._id, type: "redeemed", points: -5, createdAt: new Date(1) },
    { _id: "private", customerId: "other", type: "earned", points: 100, createdAt: new Date(2) },
  );
  assert.deepEqual(await redeem(), { points: 0 });
  assert.equal(account.points, 0);
  const { ledger } = await dashboard(db, account);
  assert.deepEqual(ledger.map(({ type, points, balanceAfter }) => [type, points, balanceAfter]),
    [["redeemed", -10, 0], ["redeemed", -5, 10], ["earned", 15, 15]]);
  assert.equal(ledger[0].label, reward.title);
  assert.equal(ledger[0].rewardId, reward._id);
});

test("a repeated confirmation deducts points once and a new confirmation can redeem again", async () => {
  const { account, configuredReward, entries, redeem } = fixture(35);
  const retry = { ...confirmation, requestId: confirmation.requestId.toUpperCase() };
  assert.deepEqual(await Promise.all([redeem(), redeem(retry)]), [{ points: 25 }, { points: 25 }]);
  assert.equal(entries.length, 1);
  assert.equal(account.points, 25);
  await assert.rejects(() => redeem({ ...confirmation, expectedPoints: 9 }), { status: 409 });
  await assert.rejects(() => redeem(confirmation, customer, "different-reward"), { status: 409 });
  configuredReward.active = false;
  assert.deepEqual(await redeem(), { points: 25 });
  configuredReward.active = true;
  assert.deepEqual(await redeem({ ...confirmation, requestId: "fb722cb3-4b1c-46a2-8783-924f1ac9c0d2" }), { points: 15 });
  assert.equal(entries.length, 2);
});

test("insufficient balance, authorization and reward validation leave the ledger untouched", async () => {
  const { account, configuredReward, entries, redeem } = fixture(9);
  await assert.rejects(() => redeem(), { status: 409, message: /enough points/ });
  await assert.rejects(() => redeem(confirmation, { ...customer, role: "collector" }), { status: 403 });
  await assert.rejects(() => redeem(confirmation, { ...customer, _id: "other" }), { status: 409 });
  configuredReward.points = 11;
  await assert.rejects(() => redeem(), { status: 409, message: /cost changed/ });
  configuredReward.active = false;
  await assert.rejects(() => redeem(), { status: 404 });
  assert.equal(account.points, 9);
  assert.equal(entries.length, 0);
  assert.equal(redemptionSchema.safeParse({ expectedPoints: 10 }).success, false);
  assert.equal(redemptionSchema.safeParse({ ...confirmation, expectedPoints: -10 }).success, false);
});

test("a ledger failure rolls back the points deduction", async () => {
  const { account, entries, redeem, failLedgerWrite } = fixture(25);
  failLedgerWrite();
  await assert.rejects(() => redeem(), /Ledger write failed/);
  assert.equal(account.points, 25);
  assert.equal(entries.length, 0);
});
