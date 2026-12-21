import { z } from "zod";
import { requireCondition, requireRole } from "../../shared/http.js";
import { pickupTimeFormatter } from "../../shared/scheduling.js";

// Member 2 (Module 1) - Availability and job acceptance
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const time = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|30)$/);

export const availabilitySchema = z.object({
  availability: z.array(z.object({
    day: z.enum(days), start: time, end: z.union([time, z.literal("24:00")]),
  }).refine(({ start, end }) => start < end, "End time must be after start time.")).max(28),
});

// Check if the collector is available at the pickup's local time.
export function isAvailable(availability, date) {
  const parts = {};
  for (const part of pickupTimeFormatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }
  const pickupTime = `${parts.hour}:${parts.minute}`;
  // The end time is excluded, so a 09:00–10:00 window ends at 10:00.
  return availability.some((window) =>
    window.day === parts.weekday && pickupTime >= window.start && pickupTime < window.end
  );
}

// Shared - Collector approval
export const verifySchema = z.object({ status: z.enum(["active", "rejected"]) });

// Only admins can approve or reject pending applications.
export async function verifyCollector(db, user, collectorId, status) {
  requireRole(user, "admin");
  const result = await db.collection("users").updateOne({
    _id: collectorId, role: "collector", status: "pending",
  }, { $set: { status, reviewedAt: new Date(), reviewedBy: user._id } });
  requireCondition(result.matchedCount, 409, "This application is no longer pending.");
  return { status };
}
