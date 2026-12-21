"use client";

import { useState } from "react";
import { Badge, Empty, Panel } from "../../shared/ui.jsx";

// Shared - Admin account management
// List registered users and let admins approve or reject collectors.
export function Accounts({ data, mutate }) {
  const [busy, setBusy] = useState("");
  // Approve or reject the selected application, then reload the account list.
  async function verify(id, status) {
    setBusy(id);
    try {
      let message = "Application rejected.";
      if (status === "active") message = "Collector approved.";
      await mutate(`collectors/${id}`, "PATCH", { status }, message);
    } finally {
      setBusy("");
    }
  }
  const pending = [];
  for (const user of data.users) {
    if (user.role === "collector" && user.status === "pending") pending.push(user);
  }
  return <div className="stack">
    <Panel title="Collector applications">
      {pending.length > 0 && <ul className="data-list">{pending.map((user) => <li key={user._id} className="row between">
        <div><strong>{user.name}</strong><p>{user.serviceArea} · {user.vehicle}</p><p className="muted">ID or permit · {user.identification}</p></div>
        <div className="row">
          <button className="button primary small" disabled={busy === user._id} onClick={() => verify(user._id, "active")}>Approve</button>
          <button className="button small danger" disabled={busy === user._id} onClick={() => verify(user._id, "rejected")}>Reject</button>
        </div>
      </li>)}</ul>}
      {pending.length === 0 && <Empty>No pending collector applications.</Empty>}
    </Panel>
    <Panel title="Registered accounts">
      {data.users.length > 0 && <ul className="data-list">{data.users.map((user) => <li key={user._id} className="row between">
        <div><strong>{user.name}</strong><p className="muted">{user.email} · {user.phone}</p></div>
        <div className="row"><span className="capitalize">{user.role}</span><Badge value={user.status} /></div>
      </li>)}</ul>}
      {data.users.length === 0 && <Empty>No customers or collectors have registered.</Empty>}
    </Panel>
  </div>;
}
