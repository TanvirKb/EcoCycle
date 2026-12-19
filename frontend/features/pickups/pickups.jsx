"use client";

import { useRef, useState } from "react";
import { CalendarDays, ClipboardList, MapPin, Navigation, Plus, Trash2, Truck } from "lucide-react";
import { PickupMap } from "../../shared/map.jsx";
import RoutePlanner from "../collectors/route-planner.jsx";
import { ActionForm, Badge, DateSlot, displayDate, Empty, Field, localIso, Panel, Select } from "../../shared/ui.jsx";

// Shared - Pickup status rules
const pendingStates = ["pending", "assigned", "accepted"];
const collectorRouteStates = ["accepted", "on the way", "collected"];

// Member 2 (Module 3) - Collected waste records
// Enter the actual waste weight and collection notes.
function CollectionForm({ pickup, categories, submit }) {
  const [rows, setRows] = useState([{ key: 0, categoryId: pickup.categoryId, quantity: "" }]);
  const nextKey = useRef(1);

  function update(key, field, value) {
    setRows((current) => current.map((row) => row.key === key ? { ...row, [field]: value } : row));
  }

  function addCategory() {
    const key = nextKey.current++;
    setRows((current) => [...current, { key, categoryId: "", quantity: "" }]);
  }

  function removeCategory(key) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  function saveCollection(form) {
    if (overLimit) return;
    const quantities = rows.map(({ categoryId, quantity }) => ({ categoryId, quantity: Number(quantity) }));
    return submit("collect", { quantities, notes: form.get("notes") });
  }

  const selectedCategories = new Set(rows.map(({ categoryId }) => categoryId));
  // The form uses two decimal places, so add weights in hundredths of a kg.
  const totalKg = rows.reduce((sum, { quantity }) => sum + Math.round(Number(quantity) * 100), 0) / 100;
  const overLimit = totalKg > pickup.estimate;
  return <ActionForm label="Save collected waste" onSubmit={saveCollection} disabled={overLimit}>
    <p className="full muted" role="status">Requested: {pickup.estimate} kg · Total collected: {totalKg} kg</p>
    {overLimit && <p className="message error full" role="alert">Total collected waste cannot exceed the requested {pickup.estimate} kg.</p>}
    {rows.map(({ key, categoryId, quantity }) => <div className="row full repeat-row" key={key}>
      <Field label="Collected category"><Select value={categoryId} onChange={(event) => update(key, "categoryId", event.target.value)} required>
        <option value="" disabled>Select a category</option>
        {categories.map(({ _id, name, active }) => <option key={_id} value={_id}
          disabled={_id !== categoryId && selectedCategories.has(_id)}>{name}{active === false ? " (inactive)" : ""}</option>)}
      </Select></Field>
      <Field label="Actual kg"><input value={quantity} onChange={(event) => update(key, "quantity", event.target.value)} type="number" min=".01" max={pickup.estimate} step=".01" required /></Field>
      {rows.length > 1 && <button type="button" className="button small icon" aria-label="Remove quantity" onClick={() => removeCategory(key)}><Trash2 size={17} /></button>}
    </div>)}
    {rows.length < Math.min(categories.length, 30) && <div className="full">
      <button className="button small" type="button" onClick={addCategory}><Plus size={16} /> Add category</button>
    </div>}
    <Field label="Collection notes" full><textarea name="notes" rows="2" maxLength={1000} /></Field>
  </ActionForm>;
}

// Shared - Pickup card
// Show the pickup details and the actions available for its current status.
function PickupCard({ pickup, data, mutate }) {
  const { user, timeZone, categories, users, reviewed } = data;
  const { role } = user;
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [editor, setEditor] = useState("");
  const collectors = users.filter((item) => item.role === "collector" && item.status === "active");
  const pickupPath = `pickups/${pickup._id}`;

  function openEditor(name) {
    setExpanded(true);
    setEditor(name);
  }

  async function submit(action, values = {}) {
    setBusy(true);
    try {
      const message = { accept: "Pickup accepted.", reject: "Pickup declined.", collect: "Collection recorded." }[action] || "Pickup updated.";
      const result = await mutate(pickupPath, "PATCH", { action, ...values }, message);
      if (result) setEditor("");
      return result;
    } finally {
      setBusy(false);
    }
  }
  const canChange = pendingStates.includes(pickup.status);
  const canCancel = canChange || (role !== "customer" && pickup.status === "on the way");
  const isCollector = role === "collector" && user.status === "active";
  const canRoute = isCollector && collectorRouteStates.includes(pickup.status);
  return <article className="pickup-card">
    <div className="row between pickup-heading">
      <div className="row"><div className="icon-tile"><Truck size={20} /></div><div>
        <h3>{pickup.categoryName} pickup</h3>
        <p className="muted">{pickup.estimate} kg estimated{role !== "customer" && ` · ${pickup.customerName}`}</p>
      </div></div>
      <span aria-live="polite"><Badge value={pickup.status} /></span>
    </div>
    <div className="pickup-meta">
      <span><CalendarDays size={17} /> {displayDate(pickup.scheduledAt, timeZone)}</span>
      <span><MapPin size={17} /> {pickup.address}</span>
    </div>
    {pickup.collectorName && <p className="muted">Collector · {pickup.collectorName}</p>}
    <div className="row actions">
      <button type="button" aria-expanded={expanded} className="button small" onClick={() => setExpanded(!expanded)}>{expanded ? "Hide details" : "View details"}</button>
      {/* Member 2 (Module 2) - Collector routes using OpenRouteService */}
      {canRoute && !expanded && <button type="button" className="button small" onClick={() => setExpanded(true)}><Navigation size={16} /> Driving route</button>}
      {/* Member 2 (Module 1) - Availability and job acceptance */}
      {role === "admin" && pickup.status === "pending" && <button type="button" className="button small primary" onClick={() => openEditor("assign")}>Assign collector</button>}
      {isCollector && pickup.status === "assigned" && <>
        <button type="button" className="button small primary" disabled={busy} onClick={() => submit("accept")}>Accept pickup</button>
        <button type="button" className="button small" disabled={busy} onClick={() => submit("reject")}>Decline</button>
      </>}
      {/* Member 1 (Module 3) - Pickup tracking and status */}
      {isCollector && pickup.status === "accepted" && <button type="button" className="button small primary" disabled={busy} onClick={() => submit("depart")}>Mark on the way</button>}
      {/* Member 2 (Module 3) - Collected waste records */}
      {isCollector && pickup.status === "on the way" && <button type="button" className="button small primary" onClick={() => openEditor("collect")}>Record collection</button>}
      {/* Member 1 (Module 3) - Complete, reschedule or cancel pickup */}
      {isCollector && pickup.status === "collected" && <button type="button" className="button small primary" disabled={busy} onClick={() => submit("complete")}>Complete pickup</button>}
      {canChange && (role !== "collector" || isCollector) && <button type="button" className="button small" onClick={() => openEditor("reschedule")}>Reschedule</button>}
      {canCancel && (role !== "collector" || isCollector) && <button type="button" className="button small danger" onClick={() => openEditor("cancel")}>Cancel pickup</button>}
      {/* Member 3 (Module 3) - Reviews and ratings */}
      {role === "customer" && pickup.status === "completed" && pickup.collectorId &&
        (reviewed.includes(pickup._id)
          ? <span className="muted">Review submitted</span>
          : <button type="button" className="button small" onClick={() => openEditor("review")}>Review collector</button>)}
    </div>
    {expanded && <div className="stack">
      {editor && <div className="card-subsection">
        {editor === "assign" && (collectors.length ? <ActionForm label="Confirm assignment" onSubmit={(form) => submit("assign", { collectorId: form.get("collectorId") })}>
          <Field label="Verified collector" full><Select name="collectorId" defaultValue="" required><option value="" disabled>Select a collector</option>
            {collectors.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.serviceArea}</option>)}</Select></Field>
        </ActionForm> : <Empty>No verified collectors are available.</Empty>)}
        {editor === "reschedule" && <ActionForm label="Confirm new time" onSubmit={(form) => submit("reschedule", {
          scheduledAt: localIso(`${form.get("day")}T${form.get("slot")}`, timeZone),
        })}><DateSlot timeZone={timeZone} /></ActionForm>}
        {editor === "cancel" && <div className="row"><strong>Cancel this pickup request?</strong>
          <button type="button" className="button danger small" disabled={busy} onClick={() => submit("cancel")}>Confirm cancellation</button>
          <button type="button" className="button small" onClick={() => setEditor("")}>Keep pickup</button>
        </div>}
        {editor === "collect" && <CollectionForm pickup={pickup} categories={categories} submit={submit} />}
        {/* Member 3 (Module 3) - Reviews and ratings */}
        {editor === "review" && <ActionForm label="Post review" onSubmit={async (form) => {
          const result = await mutate("reviews", "POST", {
            pickupId: pickup._id, rating: Number(form.get("rating")), comment: form.get("comment"),
          }, "Review posted.");
          if (result) setEditor("");
        }}>
          <Field label="Rating"><Select name="rating">{[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} out of 5</option>)}</Select></Field>
          <Field label="Review" full><textarea name="comment" rows="2" minLength={2} maxLength={500} required /></Field>
        </ActionForm>}
      </div>}
      {canRoute
        ? <RoutePlanner pickup={pickup} />
        : <div className="card-subsection stack">
          <h4>Pickup location</h4><PickupMap point={pickup.point} />
        </div>}
      {pickup.description && <p>{pickup.description}</p>}
      {pickup.hasImage && <a href={`/api/${pickupPath}/image`} target="_blank" rel="noreferrer">View waste photo</a>}
      {/* Member 2 (Module 3) - Collected waste records */}
      {pickup.collection && <div className="card-subsection">
        <h4>Collected waste</h4>
        {pickup.collection.recordedAt && <p className="muted">Recorded {displayDate(pickup.collection.recordedAt, timeZone)}</p>}
        <ul className="plain-list">{pickup.collection.entries.map(({ categoryId, name, quantity }) =>
          <li key={categoryId}>{name} · {quantity} kg</li>)}</ul>
        {pickup.collection.notes && <p>{pickup.collection.notes}</p>}
        {/* Member 3 (Module 1) - Earn recycling points */}
        {pickup.earnedPoints > 0 && <p>{pickup.earnedPoints} reward points earned</p>}
      </div>}
      {/* Member 4 (Module 1) - Recycling campaigns */}
      {pickup.campaigns.length > 0 && <p>Campaigns · {pickup.campaigns.map(({ title }) => title).join(", ")}</p>}
      {/* Member 1 (Module 3) - Pickup tracking and status */}
      <div className="card-subsection">
        <h4>Tracking history</h4>
        <ol className="timeline">{[...pickup.history].reverse().map(({ at, status, event, actor, scheduledAt }, index) =>
          <li key={`${at}-${index}`}><strong>{event}</strong> <Badge value={status} />
            <div className="muted">{actor} · <time dateTime={new Date(at).toISOString()}>{displayDate(at, timeZone)}</time>
              {event === "rescheduled" && scheduledAt && ` · New slot ${displayDate(scheduledAt, timeZone)}`}</div>
          </li>)}</ol>
      </div>
    </div>}
  </article>;
}

// Member 2 (Module 1) - Availability and job acceptance
// Show upcoming accepted jobs on the collector dashboard.
export function UpcomingJobs({ data, mutate }) {
  const now = Date.now();
  const jobs = data.pickups.filter(({ status, scheduledAt }) =>
    (status === "accepted" || status === "on the way") && new Date(scheduledAt).getTime() >= now
  );
  return <Panel title="Upcoming jobs">
    {jobs.length ? <div className="stack">
      {jobs.map((pickup) => <PickupCard key={pickup._id} pickup={pickup} data={data} mutate={mutate} />)}
    </div> : <Empty>No upcoming jobs. Accepted pickups will appear here.</Empty>}
  </Panel>;
}

// Member 1 (Module 3) - Pickup tracking and status
export function PickupList({ data, mutate, onlyRecent = false, onNew }) {
  const [filter, setFilter] = useState("");
  const pickups = data.pickups.filter(({ status, collection }) =>
    !filter || (filter === "recorded" ? Boolean(collection) : status === filter)
  );
  const items = onlyRecent ? [...pickups].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)).slice(0, 3) : pickups;
  return <Panel title={onlyRecent ? "Recent pickups" : "Pickup requests"}
    aside={onlyRecent ? null : <Select aria-label="Filter by status" value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="">All statuses</option>
      <option value="recorded">With collected waste records</option>
      {["pending", "assigned", "accepted", "on the way", "collected", "completed", "cancelled"].map((status) => <option key={status} value={status}>{status}</option>)}
    </Select>}>
    {items.length ? <div className="stack">{items.map((pickup) => <PickupCard key={pickup._id} pickup={pickup} data={data} mutate={mutate} />)}</div>
      : <><Empty>{filter ? "No pickups match this status." : "No pickup requests yet."}</Empty>
        {data.user.role === "customer" && !filter && onNew && <button className="button small" onClick={onNew}><ClipboardList size={17} /> Request your first pickup</button>}</>}
  </Panel>;
}
