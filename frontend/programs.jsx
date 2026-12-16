"use client";

import { useState } from "react";
import { Gift, Leaf, Star, Ticket, UsersRound } from "lucide-react";
import { ActionForm, Badge, displayDate, Empty, Field, localInput, localIso, Panel, Select, signed } from "./ui.jsx";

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

export function CollectorFeedback({ collector, timeZone }) {
  const { rating, reviews } = collector;
  return <>
    {rating ? <div className="row rating"><Star size={17} aria-hidden="true" />
      {rating.average.toFixed(1)} out of 5 · {rating.count} {rating.count === 1 ? "review" : "reviews"}
    </div> : <p className="muted">No reviews yet</p>}
    {reviews.length > 0 && <details><summary>Recent customer reviews</summary>
      <ul className="data-list">{reviews.map((review) => <li key={review._id}>
        <strong>{review.name} · {review.rating} out of 5</strong>
        {review.createdAt && <p className="muted">{displayDate(review.createdAt, timeZone)}</p>}
        <p>{review.comment}</p>
      </li>)}</ul>
    </details>}
  </>;
}

export function Directory({ data }) {
  return <Panel title="Verified collectors">
    {data.collectors.length ? <div className="program-grid">{data.collectors.map((collector) => <article className="program-card stack" key={collector._id}>
      <div className="row"><div className="icon-tile"><UsersRound size={20} /></div><div>
        <h3>{collector.name}</h3><p className="muted">{collector.serviceArea} · {collector.vehicle}</p>
      </div></div>
      <CollectorFeedback collector={collector} timeZone={data.timeZone} />
    </article>)}</div> : <Empty>No collectors have been verified yet.</Empty>}
  </Panel>;
}

const schemas = {
  categories: { singular: "category", title: "Waste categories", description: "Manage recyclability and points per kilogram. Inactive categories are hidden from new pickup requests." },
  rewards: { singular: "reward", title: "Rewards", description: "Set up benefits customers can redeem with their points." },
  campaigns: { singular: "campaign", title: "Recycling campaigns", description: "Offer bonus points when customers request eligible pickups during a campaign." },
};

function ProgramEditor({ type, item, data, onSave }) {
  const { timeZone, categories } = data;
  const isCategory = type === "categories";
  const isCampaign = type === "campaigns";
  const [recyclable, setRecyclable] = useState(item?.recyclable ?? true);
  const [pointsPerKg, setPointsPerKg] = useState(item?.pointsPerKg ?? 0);

  function save(form) {
    const name = form.get("name");
    const points = Number(form.get("points"));
    const active = form.has("active");
    if (isCategory) {
      return onSave({ name, pointsPerKg: recyclable ? points : 0, active, recyclable });
    }
    const description = form.get("description");
    if (isCampaign) {
      return onSave({
        title: name, description, categoryId: form.get("categoryId"), bonus: points,
        startsAt: localIso(form.get("start"), timeZone),
        endsAt: localIso(form.get("end"), timeZone),
      });
    }
    return onSave({ title: name, description, points, active });
  }

  return <ActionForm label={item ? "Save changes" : `Create ${schemas[type].singular}`} onSubmit={save}>
    <Field label={isCategory ? "Category name" : "Title"} full><input name="name" required minLength={2} maxLength={80} defaultValue={item?.name || item?.title} /></Field>
    {!isCategory && <Field label="Description" full><textarea name="description" rows="2" maxLength={1000} defaultValue={item?.description} /></Field>}
    {isCategory ? <Field label="Points per kg" hint={recyclable ? "New requests keep this rate for the selected category." : "Non-recyclable categories earn 0 points."}>
      <input name="points" type="number" min="0" max="100000" step="1" required disabled={!recyclable}
        value={recyclable ? pointsPerKg : 0} onChange={(event) => setPointsPerKg(event.target.value)} />
    </Field> : <Field label={isCampaign ? "Bonus points" : "Points required"}>
      <input name="points" type="number" min={type === "rewards" ? 1 : 0} max="100000" step="1" required defaultValue={item?.bonus ?? item?.points ?? 0} />
    </Field>}
    {isCampaign ? <>
      <Field label="Eligible waste category"><Select name="categoryId" defaultValue={item?.categoryId || ""} required>
        <option value="" disabled>Select a category</option>{categories.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
      </Select></Field>
      <Field label="Starts" hint={timeZone}><input type="datetime-local" name="start" defaultValue={item ? localInput(item.startsAt, timeZone) : ""} required /></Field>
      <Field label="Ends" hint={timeZone}><input type="datetime-local" name="end" defaultValue={item ? localInput(item.endsAt, timeZone) : ""} required /></Field>
    </> : <div className="row">
      <label className="checkbox"><input type="checkbox" name="active" defaultChecked={item?.active ?? true} /> Active</label>
      {isCategory && <label className="checkbox">
        <input type="checkbox" name="recyclable" checked={recyclable} onChange={(event) => setRecyclable(event.target.checked)} /> Recyclable
      </label>}
    </div>}
  </ActionForm>;
}

export function ProgramManager({ type, data, mutate }) {
  const [editing, setEditing] = useState(null);
  const [changingStatus, setChangingStatus] = useState(false);
  const config = schemas[type];
  const item = data[type].find(({ _id }) => _id === editing);
  const now = Date.now();
  async function save(values) {
    const result = await mutate(item ? `${type}/${item._id}` : type, item ? "PATCH" : "POST", values, "Changes saved.");
    if (result) setEditing(null);
  }
  async function changeCategoryStatus(category) {
    const active = !category.active;
    setChangingStatus(true);
    try {
      await mutate(`categories/${category._id}`, "PATCH", { active }, active ? "Category activated." : "Category deactivated.");
    } finally {
      setChangingStatus(false);
    }
  }
  return <Panel title={config.title} description={config.description}
    aside={<button className="button primary small" disabled={changingStatus} onClick={() => setEditing("new")}>Add {config.singular}</button>}>
    {editing && <div className="editor-box stack">
      <div className="row between"><h3>{item ? "Edit" : "New"} {config.singular}</h3><button className="button small" onClick={() => setEditing(null)}>Close editor</button></div>
      <ProgramEditor key={editing} type={type} item={item} data={data} onSave={save} />
    </div>}
    {data[type].length ? <ul className="data-list">{data[type].map((entry) => <li key={entry._id} className="row between">
      <div><strong>{entry.name || entry.title}</strong><p className="muted">
        {type === "categories" && (entry.recyclable ? `${entry.pointsPerKg} points per kg` : "Non-recyclable")}
        {type === "rewards" && `${entry.points} points · ${entry.description}`}
        {type === "campaigns" && `${entry.categoryName} · ${entry.bonus} bonus points · ${displayDate(entry.startsAt, data.timeZone)} to ${displayDate(entry.endsAt, data.timeZone)}`}
      </p></div>
      <div className="row">
        <Badge value={type === "campaigns" ? campaignStatus(entry, data.categories, now) : entry.active ? "active" : "inactive"} />
        <button className="button small" disabled={changingStatus} onClick={() => setEditing(entry._id)}>Edit</button>
        {type === "categories" && <button className="button small" disabled={changingStatus || Boolean(editing)}
          onClick={() => changeCategoryStatus(entry)}>{entry.active ? "Deactivate" : "Activate"}</button>}
      </div>
    </li>)}</ul> : <Empty>No entries yet.</Empty>}
  </Panel>;
}

function campaignStatus(campaign, categories, now) {
  if (Date.parse(campaign.endsAt) <= now) return "ended";
  if (Date.parse(campaign.startsAt) > now) return "scheduled";
  return categories.some(({ _id, active }) => _id === campaign.categoryId && active)
    ? "active"
    : "category inactive";
}
