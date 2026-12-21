import { createHash, randomUUID } from "node:crypto";
import { pickupEmail } from "./email-templates.js";
import { emailConfigured, sendPickupEmail } from "../../integrations/index.js";

// Member 3 (Module 2) - SendGrid emails and reminders
const customerEvents = ["requested", "accepted", "rescheduled", "cancelled", "completed"];
const collectorEvents = ["assigned", "rescheduled", "cancelled"];
const cancelReminderEvents = ["rescheduled", "cancelled", "collected", "completed"];

// Queue the emails while saving the pickup change.
export async function queuePickupEmails(db, pickup, event, version, session) {
  const emails = [];
  if (pickup.customerEmail && customerEvents.includes(event)) emails.push({ to: pickup.customerEmail, event, recipient: "customer" });
  if (pickup.collectorEmail && collectorEvents.includes(event)) emails.push({
    to: pickup.collectorEmail, event, recipient: "collector",
  });
  if (event === "accepted") {
    const dueAt = new Date(Math.max(Date.now(), pickup.scheduledAt.getTime() - 60 * 60 * 1000));
    if (pickup.customerEmail) emails.push({ to: pickup.customerEmail, event: "reminder", recipient: "customer", dueAt });
    if (pickup.collectorEmail) emails.push({ to: pickup.collectorEmail, event: "reminder", recipient: "collector", dueAt });
  }

  const outbox = db.collection("outbox");
  if (cancelReminderEvents.includes(event)) {
    await outbox.updateMany({ pickupId: pickup._id, event: "reminder", state: { $in: ["queued", "sending"] } },
      { $set: { state: "cancelled" } }, { session });
  }
  if (!emails.length) return;
  const operations = [];
  for (const email of emails) {
    const { to, event, recipient, dueAt = new Date() } = email;
    // Use a unique ID so the same event cannot queue the same email twice.
    const recipientKey = createHash("sha256").update(to.toLowerCase()).digest("hex");
    const _id = `${pickup._id}:${version}:${event}:${recipientKey}`;
    const message = pickupEmail(pickup, event, recipient);
    operations.push({ updateOne: {
      filter: { _id },
      update: { $setOnInsert: {
        _id, pickupId: pickup._id, to, event, dueAt, scheduledAt: pickup.scheduledAt,
        ...message, state: "queued", attempts: 0,
      } },
      upsert: true,
    } });
  }
  // $setOnInsert saves a message only the first time its ID is used.
  await outbox.bulkWrite(operations, { session });
}

function nextRetry(attempts, retryAfter) {
  const now = Date.now();
  const delay = 60000 * 2 ** attempts;
  // SendGrid may return a number of seconds or a date in the Retry-After header.
  let providerTime;
  if (retryAfter && /^\d+$/.test(retryAfter)) {
    providerTime = now + Number(retryAfter) * 1000;
  } else {
    providerTime = Date.parse(retryAfter);
  }
  const validTime = Number.isFinite(providerTime) && providerTime <= 8.64e15;
  if (!validTime) providerTime = 0;
  return new Date(Math.max(now + delay, providerTime));
}

async function deliverClaim(outbox, job, claim) {
  let delivery;
  try {
    delivery = await sendPickupEmail(job);
  } catch {
    console.warn("EcoCycle email delivery uncertain", { notificationId: job._id, reason: "no provider response" });
    await outbox.updateOne(claim, { $set: { state: "uncertain", failure: "no provider response" } });
    return false;
  }

  const { status, retryAfter, reason } = delivery;
  if (status === 202) {
    await outbox.updateOne(claim, { $set: { state: "sent", sentAt: new Date() }, $unset: { failure: "" } });
    return true;
  }

  const attempts = job.attempts + 1;
  const retry = attempts < 8 && (status === 429 || status >= 500);
  const failure = reason ?? `SendGrid HTTP ${status}`;
  console.warn("EcoCycle SendGrid rejected email", { notificationId: job._id, status, failure, attempts, retry });
  const update = {
    attempts, failure, state: "failed",
  };
  if (retry) {
    update.state = "queued";
    update.dueAt = nextRetry(attempts, retryAfter);
  }
  await outbox.updateOne(claim, { $set: update });
  return false;
}

export async function dispatchEmails(db, maxJobs = 5, { pickupId } = {}) {
  if (!emailConfigured()) return { sent: 0, configured: false };
  const outbox = db.collection("outbox");
  const now = new Date();
  // An expired job may have already been sent to SendGrid.
  const expired = await outbox.updateMany({ state: "sending", leaseUntil: { $lte: now } },
    { $set: { state: "uncertain", failure: "expired lease" } });
  if (expired.modifiedCount) console.warn("EcoCycle email delivery uncertain", { count: expired.modifiedCount, reason: "expired lease" });
  const ready = { state: "queued", dueAt: { $lte: now } };
  if (pickupId) ready.pickupId = pickupId;
  const sort = { dueAt: 1 };
  if (pickupId) sort.dueAt = -1;
  let sent = 0;
  for (let index = 0; index < maxJobs; index++) {
    const lease = randomUUID();
    // Claim one email atomically so two workers cannot send the same message.
    const job = await outbox.findOneAndUpdate(ready, {
      $set: { state: "sending", lease, leaseUntil: new Date(Date.now() + 90000) },
    }, { sort, returnDocument: "after" });
    if (!job) break;
    // Update only the job claimed by this worker.
    const claim = { _id: job._id, state: "sending", lease };
    if (job.event === "reminder") {
      const scheduledAt = { $gt: new Date() };
      if (job.scheduledAt) scheduledAt.$eq = job.scheduledAt;
      const pickup = await db.collection("pickups").findOne({
        _id: job.pickupId, status: { $in: ["accepted", "on the way"] }, scheduledAt,
      });
      if (!pickup) {
        await outbox.updateOne(claim, { $set: { state: "cancelled" } });
        continue;
      }
    }
    if (await deliverClaim(outbox, job, claim)) sent++;
  }
  return { sent, configured: true };
}

export function validCronAuthorization(value) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !value) return false;
  const digest = (text) => createHash("sha256").update(text).digest();
  return digest(value).equals(digest(`Bearer ${secret}`));
}
