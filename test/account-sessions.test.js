import assert from "node:assert/strict";
import test from "node:test";
import { currentUser, hashPassword, issueSession, login, logout } from "../backend/features/accounts/auth.js";

test("different browser sessions stay signed in independently", async () => {
  const password = "test-password";
  const passwordHash = await hashPassword(password);
  const users = [
    { _id: "customer", email: "customer@example.test", role: "customer", passwordHash },
    { _id: "collector", email: "collector@example.test", role: "collector", passwordHash },
  ];
  const sessions = new Map();
  const db = { collection(name) {
    if (name === "users") return {
      findOne: async (query) => users.find((user) => Object.entries(query).every(([key, value]) => user[key] === value)),
    };
    return {
      insertOne: async (entry) => sessions.set(entry._id, entry),
      findOne: async ({ _id, expiresAt }) => {
        const entry = sessions.get(_id);
        if (entry && entry.expiresAt > expiresAt.$gt) return entry;
        return null;
      },
      deleteOne: async ({ _id }) => sessions.delete(_id),
    };
  } };

  const customer = await login(db, { email: users[0].email, password });
  const collector = await login(db, { email: users[1].email, password });
  const browser1 = await issueSession(db, customer);
  const browser2 = await issueSession(db, collector);
  const browser3 = await issueSession(db, customer);
  assert.notEqual(browser1.token, browser2.token);
  assert.notEqual(browser1.token, browser3.token);
  assert.equal((await currentUser(db, browser1.token))._id, customer._id);
  assert.equal((await currentUser(db, browser2.token))._id, collector._id);
  await logout(db, browser1.token);
  assert.equal(await currentUser(db, browser1.token), null);
  assert.equal((await currentUser(db, browser2.token))._id, collector._id);
  assert.equal((await currentUser(db, browser3.token))._id, customer._id);
});
