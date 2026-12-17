"use client";

import { Leaf } from "lucide-react";
import { displayDate, Empty, Panel } from "../../shared/ui.jsx";

// A customer can start a pickup from a campaign with its eligible category selected.
export function Campaigns({ data, onRequest }) {
  return <Panel title="Active campaigns">
    {data.campaigns.length ? <div className="program-grid">{data.campaigns.map((campaign) => <article className="program-card stack" key={campaign._id}>
      <div className="icon-tile"><Leaf size={21} /></div>
      <div><h3>{campaign.title}</h3><p className="muted">{campaign.categoryName} · {campaign.bonus} bonus points</p></div>
      {campaign.description && <p>{campaign.description}</p>}
      <p className="muted">{displayDate(campaign.startsAt, data.timeZone)} to {displayDate(campaign.endsAt, data.timeZone)} · {data.timeZone}</p>
      <button className="button small" onClick={() => onRequest(campaign.categoryId)}>Book eligible pickup</button>
    </article>)}</div> : <Empty>There are no active campaigns.</Empty>}
  </Panel>;
}
