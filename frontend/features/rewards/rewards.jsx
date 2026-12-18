"use client";

import { useState } from "react";
import { Gift, Ticket } from "lucide-react";
import { displayDate, Empty, Panel, signed } from "../../shared/ui.jsx";

// Member 3 (Module 3) - Redeem rewards
// Show the points balance, available rewards and redemption history.
export function Rewards({ data, mutate }) {
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const balance = data.user.points;
  async function redeem() {
    setBusy(true);
    try {
      const result = await mutate(`rewards/${selected._id}/redeem`, "POST", {
        requestId: selected.requestId, expectedPoints: selected.points,
      }, "Reward redeemed.");
      if (result) setSelected(null);
    } finally { setBusy(false); }
  }
  return <div className="stack">
    <Panel title="Available rewards" aside={<div className="points-pill"><Gift size={19} /> {balance} points</div>}>
      {data.rewards.length ? <div className="program-grid">{data.rewards.map((reward) => <article className="program-card stack" key={reward._id}>
        <div className="icon-tile"><Ticket size={21} /></div>
        <div><h3>{reward.title}</h3><p className="muted">{reward.description}</p></div>
        <div className="row between"><strong>{reward.points} points</strong>
          <button className="button small" disabled={busy || balance < reward.points}
            onClick={() => setSelected({ ...reward, requestId: crypto.randomUUID() })}>
            {balance < reward.points ? "Insufficient points" : "Redeem"}
          </button></div>
      </article>)}</div> : <Empty>No rewards are available yet.</Empty>}
      {selected && <div className="stack card-subsection"><strong>Redeem {selected.title}?</strong>
        <dl className="row">
          <div><dt>Current balance</dt><dd>{balance} points</dd></div>
          <div><dt>Reward cost</dt><dd>{selected.points} points</dd></div>
          <div><dt>Remaining balance</dt><dd>{balance >= selected.points ? `${balance - selected.points} points` : "Insufficient points"}</dd></div>
        </dl>
        <div className="row">
          <button type="button" className="button primary small" disabled={busy || balance < selected.points} onClick={redeem}>Confirm redemption</button>
          <button className="button small" disabled={busy} onClick={() => setSelected(null)}>Cancel</button>
        </div>
      </div>}
    </Panel>
    {/* Member 3 (Module 1) - Earn recycling points */}
    <Panel title="Points history">
      {data.ledger.length ? <ul className="data-list">{data.ledger.map((entry) => <li key={entry._id} className="row between">
        <div><strong>{entry.label}</strong><p className="muted">{displayDate(entry.createdAt, data.timeZone)}{entry.campaignPoints > 0 && ` · Includes ${entry.campaignPoints} bonus points`}</p></div>
        <div>
          <strong className={entry.points > 0 ? "positive" : ""}>{signed(entry.points)} points</strong>
          <p className="muted">Balance after transaction · {entry.balanceAfter} points</p>
        </div>
      </li>)}</ul> : <Empty>Points you earn and redeem will appear here.</Empty>}
    </Panel>
  </div>;
}
