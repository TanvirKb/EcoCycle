import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { pickupTimeFormatter } from "../../shared/scheduling.js";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const time = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|30)$/);

export const availabilitySchema = z.object({
  availability: z.array(z.object({
    day: z.enum(days), start: time, end: z.union([time, z.literal("24:00")]),
  }).refine(({ start, end }) => start < end, "End time must be after start time.")).max(28),
});

// Check the pickup's local weekday and time against the collector's weekly windows.
export function isAvailable(availability, date) {
  const { weekday, hour, minute } = Object.fromEntries(pickupTimeFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const local = `${hour}:${minute}`;
  return availability.some(({ day, start, end }) => (
    day === weekday && local >= start && local < end
  ));
}

export const verifySchema = z.object({ status: z.enum(["active", "rejected"]) });

// An administrator can approve or reject a collector application while it is pending.
export async function verifyCollector(db, user, collectorId, status) {
  requireRole(user, "admin");
  const { matchedCount } = await db.collection("users").updateOne({
    _id: collectorId, role: "collector", status: "pending",
  }, { $set: { status, reviewedAt: new Date(), reviewedBy: user._id } });
  requireCondition(matchedCount, 409, "This application is no longer pending.");
  return { status };
}
