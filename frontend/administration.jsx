"use client";

import { useState } from "react";
import { ActionForm, Badge, displayDate, Empty, Field, Panel, Select } from "./ui.jsx";

export function Accounts({ data, mutate }) {
  const [busy, setBusy] = useState("");
  async function verify(id, status) {
    setBusy(id);
    try {
      await mutate(`collectors/${id}`, "PATCH", { status }, status === "active" ? "Collector approved." : "Application rejected.");
    } finally { setBusy(""); }
  }
  const pending = data.users.filter((user) => user.role === "collector" && user.status === "pending");
  return <div className="stack">
    <Panel title="Collector applications">
      {pending.length ? <ul className="data-list">{pending.map((user) => <li key={user._id} className="row between">
        <div><strong>{user.name}</strong><p>{user.serviceArea} · {user.vehicle}</p><p className="muted">ID or permit · {user.identification}</p></div>
        <div className="row">
          <button className="button primary small" disabled={busy === user._id} onClick={() => verify(user._id, "active")}>Approve</button>
          <button className="button small danger" disabled={busy === user._id} onClick={() => verify(user._id, "rejected")}>Reject</button>
        </div>
      </li>)}</ul> : <Empty>No pending collector applications.</Empty>}
    </Panel>
    <Panel title="Registered accounts">
      {data.users.length ? <ul className="data-list">{data.users.map((user) => <li key={user._id} className="row between">
        <div><strong>{user.name}</strong><p className="muted">{user.email} · {user.phone}</p></div>
        <div className="row"><span className="capitalize">{user.role}</span><Badge value={user.status} /></div>
      </li>)}</ul> : <Empty>No customers or collectors have registered.</Empty>}
    </Panel>
  </div>;
}

export function Complaints({ data, mutate }) {
  const { user, timeZone, complaints, pickups } = data;
  const [reply, setReply] = useState(null);
  const isAdmin = user.role === "admin";

  async function submitComplaint(form, element) {
    const result = await mutate("complaints", "POST", Object.fromEntries(form), "Complaint submitted.");
    if (result) element.reset();
  }

  async function saveResponse(complaintId, form) {
    const result = await mutate(`complaints/${complaintId}`, "PATCH", Object.fromEntries(form), "Response saved.");
    if (result) setReply(null);
  }

  return <div className="stack">
    {user.role === "customer" && <Panel title="Report a pickup issue">
      {pickups.length ? <ActionForm label="Submit complaint" onSubmit={submitComplaint}>
        <Field label="Pickup"><Select name="pickupId" defaultValue="" required>
          <option value="" disabled>Select a pickup</option>
          {pickups.map((pickup) => <option key={pickup._id} value={pickup._id}>{pickup.categoryName} · {displayDate(pickup.scheduledAt, timeZone)}</option>)}
        </Select></Field>
        <Field label="Issue"><Select name="issue">{["Missed collection", "Incorrect record", "Service issue", "Other"].map((issue) => <option key={issue}>{issue}</option>)}</Select></Field>
        <Field label="Description" full><textarea name="description" minLength={5} maxLength={1000} rows="3" required /></Field>
      </ActionForm> : <Empty>Create a pickup request before reporting an issue.</Empty>}
    </Panel>}
    <Panel title={isAdmin ? "Submitted complaints" : "My complaints"}>
      {complaints.length ? <div className="stack">{complaints.map((complaint) => <article key={complaint._id} className="pickup-card stack">
        <div className="row between"><div><h3>{complaint.issue}</h3>
          <p className="muted">{isAdmin && `${complaint.customerName} · `}{displayDate(complaint.createdAt, timeZone)}</p></div><Badge value={complaint.status} /></div>
        <p>{complaint.description}</p>
        {complaint.responses.length > 0 && <ul className="data-list">{complaint.responses.map((response, index) => <li key={index}>
          <strong>{response.author}</strong> <span className="muted">· {displayDate(response.at, timeZone)}</span><p>{response.text}</p>
        </li>)}</ul>}
        {isAdmin && <div>
          {reply === complaint._id ? <ActionForm label="Save response" onSubmit={(form) => saveResponse(complaint._id, form)}>
            <Field label="Status"><Select name="status" defaultValue={complaint.status}>
              {["pending", "under review", "resolved"].map((status) => <option key={status}>{status}</option>)}</Select></Field>
            <Field label="Response" full><textarea name="response" rows="2" minLength={2} maxLength={1000} required /></Field>
          </ActionForm> : <button className="button small" onClick={() => setReply(complaint._id)}>Respond and update status</button>}
        </div>}
      </article>)}</div> : <Empty>No complaints to display.</Empty>}
    </Panel>
  </div>;
}
