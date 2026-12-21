"use client";

import { Leaf } from "lucide-react";
import { displayDate, Empty, Panel } from "../../shared/ui.jsx";
import { CampaignImage } from "./campaign-images.jsx";

// Member 4 (Module 1) - Recycling campaigns
// Start a pickup with the campaign's category already selected.
export function Campaigns({ data, onRequest }) {
  // The dashboard API provides the active campaigns and their selected image IDs.
  return <Panel title="Active campaigns">
    {data.campaigns.length > 0 && <div className="program-grid">{data.campaigns.map((campaign) => <article className="program-card stack" key={campaign._id}>
      {campaign.imageId && <CampaignImage imageId={campaign.imageId} title={campaign.title} />}
      {!campaign.imageId && <div className="icon-tile"><Leaf size={21} /></div>}
      <div><h3>{campaign.title}</h3><p className="muted">{campaign.categoryName} · {campaign.bonus} bonus points</p></div>
      {campaign.description && <p>{campaign.description}</p>}
      <p className="muted">{displayDate(campaign.startsAt, data.timeZone)} to {displayDate(campaign.endsAt, data.timeZone)} · {data.timeZone}</p>
      <button className="button small" onClick={() => onRequest(campaign.categoryId)}>Book eligible pickup</button>
    </article>)}</div>}
    {data.campaigns.length === 0 && <Empty>There are no active campaigns.</Empty>}
  </Panel>;
}
