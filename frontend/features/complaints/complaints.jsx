"use client";

import { useState } from "react";
import { ActionForm, Badge, displayDate, Empty, Field, Panel, Select } from "../../shared/ui.jsx";

// Member 1 (Module 3) - Complaints
const complaintTypes = {
  "Missed collection": "Missed Collection",
  "Incorrect record": "Incorrect Records",
  "Service issue": "Service Issues",
  Other: "Other",
};
const complaintStatuses = {
  pending: "Pending",
  "under review": "Under Review",
  resolved: "Resolved",
};

// Customers send complaints and admins reply or change the status.
export function Complaints({ data, mutate }) {
  const { user, timeZone, complaints, pickups } = data;
  const [reply, setReply] = useState(null);
  const isAdmin = user.role === "admin";
  const pickupById = new Map(pickups.map((pickup) => [pickup._id, pickup]));

  async function submitComplaint(form, element) {
    const result = await mutate("complaints", "POST", Object.fromEntries(form), "Complaint submitted.");
    if (result) element.reset();
  }

  async function saveResponse(complaintId, form) {
    const result = await mutate(`complaints/${complaintId}`, "PATCH", Object.fromEntries(form), "Complaint updated.");
    if (result) setReply(null);
  }

  return <div className="stack">
    {user.role === "customer" && <Panel title="Report a pickup issue">
      {pickups.length ? <ActionForm label="Submit complaint" onSubmit={submitComplaint}>
        <Field label="Pickup"><Select name="pickupId" defaultValue="" required>
          <option value="" disabled>Select a pickup</option>
          {pickups.map((pickup) => <option key={pickup._id} value={pickup._id}>{pickup.categoryName} · {displayDate(pickup.scheduledAt, timeZone)}</option>)}
        </Select></Field>
        <Field label="Issue"><Select name="issue">{Object.entries(complaintTypes).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</Select></Field>
        <Field label="Description" full><textarea name="description" minLength={5} maxLength={1000} rows="3" required /></Field>
      </ActionForm> : <Empty>Create a pickup request before reporting an issue.</Empty>}
    </Panel>}
    <Panel title={isAdmin ? "Submitted complaints" : "My complaints"}>
      {complaints.length ? <div className="stack">{complaints.map((complaint) => {
        const pickup = pickupById.get(complaint.pickupId);
        return <article key={complaint._id} className="pickup-card stack">
          <div className="row between">
            <div><h3>{complaintTypes[complaint.issue] ?? complaint.issue}</h3>
              <p className="muted">{pickup ? `${pickup.categoryName} pickup · ${displayDate(pickup.scheduledAt, timeZone)}` : `Pickup reference ${complaint.pickupId}`}</p>
              {isAdmin && <p className="muted">{complaint.customerName}</p>}
            </div>
            <span aria-live="polite"><Badge value={complaint.status} /></span>
          </div>
          <p>{complaint.description}</p>
          <section>
            <h4>Complaint history</h4>
            <ol className="timeline">
              <li><strong>Submitted · Pending</strong><p className="muted">{displayDate(complaint.createdAt, timeZone)}</p></li>
              {complaint.responses.map(({ status, at, author, text }, index) => <li key={index}>
                <strong>{complaintStatuses[status]}</strong>
                <p className="muted">{author} · {displayDate(at, timeZone)}</p>
                {text && <p>{text}</p>}
              </li>)}
            </ol>
          </section>
          {isAdmin && <div>
            {reply === complaint._id ? <ActionForm label="Save update" onSubmit={(form) => saveResponse(complaint._id, form)}>
              <Field label="Status"><Select name="status" defaultValue={complaint.status}>
                {Object.entries(complaintStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
              <Field label="Response (optional)" full><textarea name="response" rows="2" minLength={2} maxLength={1000} /></Field>
            </ActionForm> : <button className="button small" onClick={() => setReply(complaint._id)}>Update complaint</button>}
          </div>}
        </article>;
      })}</div> : <Empty>No complaints to display.</Empty>}
    </Panel>
  </div>;
}
