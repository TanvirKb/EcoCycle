import { createHash, randomUUID } from "node:crypto";
import { emailConfigured, sendPickupEmail } from "./integrations.js";
import { timeZone } from "./scheduling.js";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone, dateStyle: "medium", timeStyle: "short",
});
const customerEvents = ["requested", "accepted", "rescheduled", "cancelled", "completed"];
const collectorEvents = ["assigned", "rescheduled", "cancelled"];
const cancelReminderEvents = ["rescheduled", "cancelled", "collected", "completed"];

export async function queuePickupEmails(db, pickup, event, session) {
  const outbox = db.collection("outbox");
  const emails = [];
  if (customerEvents.includes(event)) emails.push({ to: pickup.customerEmail, event });
  if (pickup.collectorEmail && collectorEvents.includes(event)) emails.push({
    to: pickup.collectorEmail, event,
  });
  if (event === "accepted") {
    const dueAt = new Date(Math.max(Date.now(), pickup.scheduledAt.getTime() - 60 * 60 * 1000));
    for (const to of [pickup.customerEmail, pickup.collectorEmail].filter(Boolean)) {
      emails.push({ to, event: "reminder", dueAt });
    }
  }

  if (cancelReminderEvents.includes(event)) {
    await outbox.updateMany({ pickupId: pickup._id, event: "reminder", state: { $in: ["queued", "sending"] } },
      { $set: { state: "cancelled" } }, { session });
  }
  if (!emails.length) return;
  const slot = `${dateFormat.format(pickup.scheduledAt)} (${timeZone})`;
  await outbox.insertMany(emails.map(({ to, event, dueAt = new Date() }) => ({
    _id: randomUUID(), pickupId: pickup._id, to, event, dueAt,
    subject: event === "reminder" ? "EcoCycle pickup reminder" : `EcoCycle pickup ${event}`,
    body: `Pickup ${pickup._id}\nStatus: ${event}\nPickup time: ${slot}\nOpen EcoCycle for details.`,
    state: "queued", attempts: 0,
  })), { session });
}

export async function dispatchEmails(db, maxJobs = 5) {
  if (!emailConfigured()) return { sent: 0, configured: false };
  const outbox = db.collection("outbox");
  const now = new Date();
  const ready = { dueAt: { $lte: now }, $or: [
    { state: "queued" }, { state: "sending", leaseUntil: { $lte: now } },
  ] };
  let sent = 0;
  for (let index = 0; index < maxJobs; index++) {
    const lease = randomUUID();
    const job = await outbox.findOneAndUpdate(ready, {
      $set: { state: "sending", lease, leaseUntil: new Date(Date.now() + 90000) },
    }, { sort: { dueAt: 1 }, returnDocument: "after" });
    if (!job) break;
    const claim = { _id: job._id, state: "sending", lease };
    if (job.event === "reminder") {
      const pickup = await db.collection("pickups").findOne({
        _id: job.pickupId, status: { $in: ["accepted", "on the way"] }, scheduledAt: { $gt: new Date() },
      });
      if (!pickup) {
        await outbox.updateOne(claim, { $set: { state: "cancelled" } });
        continue;
      }
    }
    try {
      await sendPickupEmail(job);
    } catch {
      const attempts = job.attempts + 1;
      await outbox.updateOne(claim, { $set: {
        attempts,
        state: attempts >= 8 ? "failed" : "queued",
        dueAt: new Date(Date.now() + 60000 * 2 ** attempts),
      } });
      continue;
    }
    await outbox.updateOne(claim, { $set: { state: "sent", sentAt: new Date() } });
    sent++;
  }
  return { sent, configured: true };
}

export function validCronAuthorization(value) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !value) return false;
  const digest = (text) => createHash("sha256").update(text).digest();
  return digest(value).equals(digest(`Bearer ${secret}`));
}
