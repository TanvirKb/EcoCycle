import { createHash, randomUUID } from "node:crypto";
import { pickupEmail } from "./email-templates.js";
import { emailConfigured, sendPickupEmail } from "../../integrations/index.js";

const customerEvents = ["requested", "accepted", "rescheduled", "cancelled", "completed"];
const collectorEvents = ["assigned", "rescheduled", "cancelled"];
const cancelReminderEvents = ["rescheduled", "cancelled", "collected", "completed"];

// Queue pickup updates and reminders inside the same transaction as the pickup change.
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
  await outbox.bulkWrite(emails.map(({ to, event, recipient, dueAt = new Date() }) => {
    // Each event and recipient has one outbox entry per pickup history version.
    const recipientKey = createHash("sha256").update(to.toLowerCase()).digest("hex");
    const _id = `${pickup._id}:${version}:${event}:${recipientKey}`;
    return { updateOne: {
      filter: { _id },
      update: { $setOnInsert: {
        _id, pickupId: pickup._id, to, event, dueAt, scheduledAt: pickup.scheduledAt,
        ...pickupEmail(pickup, event, recipient), state: "queued", attempts: 0,
      } },
      upsert: true,
    } };
  }), { session });
}

function nextRetry(attempts, retryAfter) {
  const now = Date.now();
  const delay = 60000 * 2 ** attempts;
  const providerTime = retryAfter && /^\d+$/.test(retryAfter)
    ? now + Number(retryAfter) * 1000
    : Date.parse(retryAfter);
  const validTime = Number.isFinite(providerTime) && providerTime <= 8.64e15;
  return new Date(Math.max(now + delay, validTime ? providerTime : 0));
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
  await outbox.updateOne(claim, { $set: {
    attempts, failure, state: retry ? "queued" : "failed",
    ...(retry && { dueAt: nextRetry(attempts, retryAfter) }),
  } });
  return false;
}

export async function dispatchEmails(db, maxJobs = 5, { pickupId } = {}) {
  if (!emailConfigured()) return { sent: 0, configured: false };
  const outbox = db.collection("outbox");
  const now = new Date();
  // An expired worker may already have submitted the message to SendGrid.
  const expired = await outbox.updateMany({ state: "sending", leaseUntil: { $lte: now } },
    { $set: { state: "uncertain", failure: "expired lease" } });
  if (expired.modifiedCount) console.warn("EcoCycle email delivery uncertain", { count: expired.modifiedCount, reason: "expired lease" });
  const ready = { state: "queued", dueAt: { $lte: now }, ...(pickupId && { pickupId }) };
  const sort = { dueAt: pickupId ? -1 : 1 };
  let sent = 0;
  for (let index = 0; index < maxJobs; index++) {
    const lease = randomUUID();
    const job = await outbox.findOneAndUpdate(ready, {
      $set: { state: "sending", lease, leaseUntil: new Date(Date.now() + 90000) },
    }, { sort, returnDocument: "after" });
    if (!job) break;
    // The lease lets this worker update only the job it claimed.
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
