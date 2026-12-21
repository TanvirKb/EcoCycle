import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError, requireCondition, requireRole } from "../../shared/http.js";
import { getPickup } from "../pickups/pickups.js";
import { id, notes } from "../../shared/scheduling.js";

// Member 1 (Module 3) - Complaints
export const complaintSchema = z.object({
  pickupId: id, issue: z.enum(["Missed collection", "Incorrect record", "Service issue", "Other"]),
  description: notes.min(5),
});
export const complaintResponseSchema = z.object({
  status: z.enum(["pending", "under review", "resolved"]),
  response: notes.refine((value) => value.length !== 1, "Enter at least two characters or leave the response blank.").default(""),
});

export function listComplaints(db, user) {
  requireRole(user, "customer", "admin");
  const filter = {};
  if (user.role === "customer") filter.customerId = user._id;
  return db.collection("complaints").find(filter).sort({ createdAt: -1 }).toArray();
}

// Check that the pickup belongs to the customer before saving.
export async function createComplaint(db, user, { pickupId, issue, description }) {
  requireRole(user, "customer");
  await getPickup(db, user, pickupId);
  const _id = randomUUID();
  await db.collection("complaints").insertOne({
    _id, pickupId, issue, description, customerId: user._id, customerName: user.name,
    status: "pending", responses: [], createdAt: new Date(),
  });
  return { _id };
}

export async function respondToComplaint(db, user, complaintId, { status, response }) {
  requireRole(user, "admin");
  const at = new Date();
  const complaints = db.collection("complaints");
  // Save each status change or reply in the complaint history.
  const filter = { _id: complaintId };
  if (!response) filter.status = { $ne: status };
  // $set changes the current status; $push keeps the old replies in the history.
  const historyEntry = { text: response, status, at, author: user.name };
  const { matchedCount } = await complaints.updateOne(filter, {
    $set: { status, updatedAt: at }, $push: { responses: historyEntry },
  });
  if (!matchedCount) {
    // A missing match can mean the complaint is missing, or the status was unchanged.
    let existing = false;
    if (!response) {
      existing = await complaints.findOne({ _id: complaintId }, { projection: { _id: 1 } });
    }
    requireCondition(existing, 404, "Complaint not found.");
    throw new HttpError(409, "Choose a different status or enter a response.");
  }
  return { status };
}
