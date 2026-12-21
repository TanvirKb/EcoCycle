import assert from "node:assert/strict";
import test from "node:test";
import { dispatchEmails, queuePickupEmails, validCronAuthorization } from "../backend/features/notifications/notifications.js";
import { createPickup, listPickups, updatePickup } from "../backend/features/pickups/pickups.js";

const customer = { _id: "customer", role: "customer", name: "Ava <Test>", email: "customer@example.test" };
const collector = {
  _id: "collector", role: "collector", status: "active", name: "Collector", email: "collector@example.test",
  availability: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => ({ day, start: "00:00", end: "24:00" })),
};
const admin = { _id: "admin", role: "admin", name: "Admin" };
const category = { _id: "paper", name: "Paper", active: true, recyclable: false };
const future = (minutes) => new Date(Date.now() + minutes * 60000);

function matches(row, query) {
  return Object.entries(query).every(([key, value]) => {
    const field = row[key];
    if (value?.$in) return value.$in.includes(field);
    if (value?.$gt && !(field > value.$gt)) return false;
    if (value?.$lte && !(field <= value.$lte)) return false;
    if (value?.$eq) return field?.getTime() === value.$eq.getTime();
    if (value?.$gt || value?.$lte) return true;
    return field === value;
  });
}

function fixture() {
  const pickups = [];
  const jobs = new Map();
  const session = { withTransaction: (run) => run() };
  const collections = {
    pickups: {
      insertOne: async (pickup) => pickups.push(pickup),
      find: (query, { projection }) => {
        assert.equal(projection["history.actorId"], 0);
        return { sort: () => ({ toArray: async () => pickups.filter((item) => matches(item, query)) }) };
      },
      findOne: async (query) => structuredClone(pickups.find((pickup) => matches(pickup, query))),
      updateOne: async (query, { $set, $push }) => {
        const pickup = pickups.find((item) => matches(item, query));
        Object.assign(pickup, $set);
        pickup.history.push($push.history);
      },
    },
    categories: { findOne: async () => category, find: () => ({ toArray: async () => [category] }) },
    campaigns: { find: () => ({ toArray: async () => [] }) },
    users: { findOne: async () => collector },
    outbox: {
      bulkWrite: async (operations, options) => {
        assert.equal(options.session, session);
        for (const { updateOne: { filter, update, upsert } } of operations) {
          assert.equal(upsert, true);
          if (!jobs.has(filter._id)) jobs.set(filter._id, update.$setOnInsert);
        }
      },
      updateMany: async (query, { $set }) => {
        const selected = [...jobs.values()].filter((job) => matches(job, query));
        for (const job of selected) Object.assign(job, $set);
        return { modifiedCount: selected.length };
      },
      findOneAndUpdate: async (query, { $set }, { sort }) => {
        const job = [...jobs.values()].filter((item) => matches(item, query)).sort((a, b) => (a.dueAt - b.dueAt) * sort.dueAt)[0];
        if (!job) return null;
        Object.assign(job, $set);
        return structuredClone(job);
      },
      updateOne: async (query, { $set, $unset }) => {
        const job = jobs.get(query._id);
        if (!matches(job, query)) return;
        Object.assign(job, $set);
        for (const key of Object.keys($unset ?? {})) delete job[key];
      },
    },
  };
  const db = { collection: (name) => collections[name] };
  const connection = { db, client: { withSession: (run) => run(session) } };
  async function create(scheduledAt = future(120)) {
    const { _id } = await createPickup(connection, customer, {
      categoryId: category._id, estimate: 4, address: "20 A&B Road <Gate>", point: { lat: 23.81, lng: 90.41 },
      scheduledAt, description: "",
    });
    return pickups.find((pickup) => pickup._id === _id);
  }
  const act = (pickup, user, action, fields) => updatePickup(connection, user, pickup._id, { action, ...fields });
  return { db, jobs, session, create, act };
}

const forEvent = (jobs, event, pickup) => [...jobs.values()].filter((job) => job.event === event && job.pickupId === pickup._id);
const recipients = (jobs) => jobs.map(({ to }) => to).sort();
const both = [customer.email, collector.email].sort();

test("pickup tracking records each actor and timestamp while enforcing ownership and lifecycle", async () => {
  const { db, create, act } = fixture();
  const pickup = await create();
  const otherCollector = { ...collector, _id: "other-collector" };
  assert.equal((await listPickups(db, customer))[0].status, "pending");
  assert.deepEqual(await listPickups(db, collector), []);
  await act(pickup, admin, "assign", { collectorId: collector._id });
  assert.equal((await listPickups(db, collector))[0].status, "assigned");
  assert.deepEqual(await listPickups(db, otherCollector), []);
  await assert.rejects(() => act(pickup, otherCollector, "accept"), { status: 404 });
  await assert.rejects(() => act(pickup, { ...collector, status: "pending" }, "accept"), { status: 403 });
  await assert.rejects(() => act(pickup, customer, "accept"), { status: 403 });
  await assert.rejects(() => act(pickup, collector, "complete"), { status: 409 });
  for (const [action, status, fields] of [
    ["accept", "accepted"],
    ["depart", "on the way"],
    ["collect", "collected", { quantities: [{ categoryId: category._id, quantity: 4 }], notes: "" }],
    ["complete", "completed"],
  ]) {
    await act(pickup, collector, action, fields);
    assert.equal((await listPickups(db, customer))[0].status, status);
  }
  assert.deepEqual(pickup.history.map(({ status }) => status),
    ["pending", "assigned", "accepted", "on the way", "collected", "completed"]);
  assert.deepEqual(pickup.history.map(({ actorId }) => actorId),
    [customer._id, admin._id, collector._id, collector._id, collector._id, collector._id]);
  assert.ok(pickup.history.every(({ actor, at }, index, entries) =>
    actor && at instanceof Date && Number.isFinite(+at) && (index === 0 || at >= entries[index - 1].at)));
  await assert.rejects(() => act(pickup, collector, "cancel"), { status: 409 });
  const cancelled = await create();
  await act(cancelled, admin, "assign", { collectorId: collector._id });
  await act(cancelled, collector, "accept");
  await act(cancelled, collector, "cancel");
  assert.equal(cancelled.history.at(-1).status, "cancelled");
  assert.equal(cancelled.history.at(-1).actorId, collector._id);
});

test("pickup events queue personalized templates and invalidate superseded reminders", async () => {
  const { db, jobs, session, create, act } = fixture();
  const pickup = await create();
  const requested = forEvent(jobs, "requested", pickup);
  assert.deepEqual(recipients(requested), [customer.email]);
  assert.match(requested[0].html, /EcoCycle.*Confirmation/s);
  assert.match(requested[0].html, /20 A&amp;B Road &lt;Gate&gt;/);
  assert.match(requested[0].html, /Ava &lt;Test&gt;/);
  assert.match(requested[0].html, /style="padding:20px 24px;background:#226345/);
  assert.doesNotMatch(requested[0].html, /style="undefined"|\{\{\w+\}\}/);
  assert.match(requested[0].body, /20 A&B Road <Gate>/);
  assert.ok(requested[0].html.includes(pickup._id));
  await queuePickupEmails(db, pickup, "requested", 0, session);
  assert.equal(forEvent(jobs, "requested", pickup).length, 1);

  await act(pickup, admin, "assign", { collectorId: collector._id });
  const assigned = forEvent(jobs, "assigned", pickup);
  assert.deepEqual(recipients(assigned), [collector.email]);
  assert.match(assigned[0].html, /New pickup assignment/);
  assert.match(assigned[0].body, /Customer: Ava <Test>/);

  await act(pickup, collector, "accept");
  const accepted = forEvent(jobs, "accepted", pickup);
  assert.deepEqual(recipients(accepted), [customer.email]);
  assert.match(accepted[0].html, /Your pickup was accepted/);
  await assert.rejects(() => act(pickup, collector, "accept"), { status: 409 });
  const originalReminders = forEvent(jobs, "reminder", pickup);
  assert.deepEqual(recipients(originalReminders), both);
  for (const reminder of originalReminders) {
    assert.equal(+reminder.dueAt, +pickup.scheduledAt - 3600000);
    assert.match(reminder.html, /Upcoming pickup reminder/);
  }
  await act(pickup, customer, "reschedule", { scheduledAt: future(180) });
  const rescheduled = forEvent(jobs, "rescheduled", pickup);
  assert.deepEqual(recipients(rescheduled), both);
  assert.ok(rescheduled.every((job) => job.body.includes("Pickup rescheduled")));
  assert.ok(rescheduled.every((job) => +job.scheduledAt === +pickup.scheduledAt));
  assert.ok(originalReminders.every((job) => job.state === "cancelled"));
  await act(pickup, admin, "assign", { collectorId: collector._id });
  await act(pickup, collector, "accept");
  assert.equal(forEvent(jobs, "accepted", pickup).length, 2);
  assert.equal(forEvent(jobs, "reminder", pickup).filter((job) => job.state === "queued").length, 2);
  await act(pickup, collector, "depart");
  await act(pickup, collector, "collect", { quantities: [{ categoryId: category._id, quantity: 4 }], notes: "" });
  await act(pickup, collector, "complete");
  const completed = forEvent(jobs, "completed", pickup);
  assert.deepEqual(recipients(completed), [customer.email]);
  assert.match(completed[0].html, /Pickup completed/);
  assert.ok(forEvent(jobs, "reminder", pickup).every((job) => job.state === "cancelled"));

  const cancelled = await create();
  await act(cancelled, admin, "assign", { collectorId: collector._id });
  await act(cancelled, collector, "accept");
  await act(cancelled, customer, "cancel");
  const cancellations = forEvent(jobs, "cancelled", cancelled);
  assert.deepEqual(recipients(cancellations), both);
  assert.ok(cancellations.every((job) => job.html.includes("Pickup cancelled")));
  assert.ok(forEvent(jobs, "reminder", cancelled).every((job) => job.state === "cancelled"));
});

test("SendGrid delivery claims once, retries explicit transient errors, and leaves uncertain sends for review", async (t) => {
  const settings = { SENDGRID_API_KEY: "mock-key", SENDGRID_FROM_EMAIL: "verified@example.test", CRON_SECRET: "mock-cron" };
  const previous = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, settings);
  assert.equal(validCronAuthorization("Bearer mock-cron"), true);
  assert.equal(validCronAuthorization("Bearer wrong"), false);

  const { db, jobs, create, act } = fixture();
  let response = () => new Response(null, { status: 202 });
  const sent = [];
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "https://api.sendgrid.com/v3/mail/send");
    assert.equal(request.method, "POST");
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.equal(request.headers.Authorization, "Bearer mock-key");
    sent.push(JSON.parse(request.body));
    return response();
  });
  const pickup = await create();
  const [job] = forEvent(jobs, "requested", pickup);
  const parallel = await Promise.all([dispatchEmails(db), dispatchEmails(db)]);
  let sentCount = 0;
  for (const result of parallel) sentCount += result.sent;
  assert.equal(sentCount, 1);
  assert.equal(job.state, "sent");
  assert.equal(sent[0].from.email, settings.SENDGRID_FROM_EMAIL);
  assert.deepEqual(sent[0].personalizations, [{ to: [{ email: customer.email }], custom_args: { ecocycle_notification: job._id } }]);
  assert.deepEqual(sent[0].content.map(({ type }) => type), ["text/plain", "text/html"]);
  assert.match(sent[0].content[1].value, /Pickup request received/);

  const retryPickup = await create();
  const [retryJob] = forEvent(jobs, "requested", retryPickup);
  response = () => new Response(null, { status: 429, headers: { "Retry-After": "600" } });
  const before = Date.now();
  await dispatchEmails(db);
  assert.equal(retryJob.state, "queued");
  assert.equal(retryJob.attempts, 1);
  assert.ok(+retryJob.dueAt >= before + 600000);
  response = () => new Response(null, { status: 503 });
  retryJob.dueAt = new Date(0);
  await dispatchEmails(db);
  assert.equal(retryJob.state, "queued");
  assert.equal(retryJob.attempts, 2);
  response = () => Response.json({ errors: [{ message: "The from address does not match a verified Sender Identity." }] }, { status: 403 });
  retryJob.dueAt = new Date(0);
  await dispatchEmails(db);
  assert.equal(retryJob.state, "failed");
  assert.equal(retryJob.failure, "SendGrid sender not verified");
  assert.equal(retryPickup.status, "pending");

  const uncertainPickup = await create();
  const [uncertainJob] = forEvent(jobs, "requested", uncertainPickup);
  response = () => { throw new Error("Simulated timeout"); };
  await dispatchEmails(db);
  assert.equal(uncertainJob.state, "uncertain");
  const attempts = sent.length;
  await dispatchEmails(db);
  assert.equal(sent.length, attempts);
  uncertainJob.state = "sending";
  uncertainJob.leaseUntil = new Date(0);
  await dispatchEmails(db);
  assert.equal(uncertainJob.state, "uncertain");
  assert.equal(sent.length, attempts);

  response = () => new Response(null, { status: 202 });
  await act(pickup, admin, "assign", { collectorId: collector._id });
  await act(pickup, collector, "accept");
  await dispatchEmails(db);
  const reminders = forEvent(jobs, "reminder", pickup);
  for (const reminder of reminders) reminder.dueAt = new Date(0);
  await dispatchEmails(db);
  assert.deepEqual(sent.slice(-2).map(({ personalizations }) => personalizations[0].to[0].email).sort(), both);
  assert.ok(sent.slice(-2).every(({ subject }) => subject.includes("Upcoming pickup reminder")));
  assert.ok(reminders.every((reminder) => reminder.state === "sent"));

  const changedPickup = await create();
  await act(changedPickup, admin, "assign", { collectorId: collector._id });
  await act(changedPickup, collector, "accept");
  await dispatchEmails(db);
  const staleReminders = forEvent(jobs, "reminder", changedPickup);
  for (const reminder of staleReminders) reminder.dueAt = new Date(0);
  changedPickup.scheduledAt = future(180);
  const beforeStale = sent.length;
  await dispatchEmails(db);
  assert.equal(sent.length, beforeStale);
  assert.ok(staleReminders.every((reminder) => reminder.state === "cancelled"));

  const backlog = await create();
  const [olderEmail] = forEvent(jobs, "requested", backlog);
  olderEmail.dueAt = new Date(0);
  const current = await create();
  const [currentEmail] = forEvent(jobs, "requested", current);
  assert.deepEqual(await dispatchEmails(db, 3, { pickupId: current._id }), { sent: 1, configured: true });
  assert.equal(currentEmail.state, "sent");
  assert.equal(olderEmail.state, "queued");
});
