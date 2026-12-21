"use client";

import { useRef, useState } from "react";
import { CalendarDays, ClipboardList, MapPin, Navigation, Plus, Trash2, Truck } from "lucide-react";
import { PickupMap } from "../../shared/map.jsx";
import RoutePlanner from "../collectors/route-planner.jsx";
import { ActionForm, Badge, changeRow, DateSlot, displayDate, Empty, Field, localIso, Panel, removeRow, Select } from "../../shared/ui.jsx";

// Shared - Pickup status rules
const pendingStates = ["pending", "assigned", "accepted"];
const collectorRouteStates = ["accepted", "on the way", "collected"];

// Member 2 (Module 3) - Collected waste records
// Enter the actual waste weight and collection notes.
function CollectionForm({ pickup, categories, submit }) {
  const [rows, setRows] = useState([{ key: 0, categoryId: pickup.categoryId, quantity: "" }]);
  const nextKey = useRef(1);

  function update(key, field, value) {
    setRows((current) => changeRow(current, key, field, value));
  }

  function addCategory() {
    const key = nextKey.current++;
    setRows((current) => [...current, { key, categoryId: "", quantity: "" }]);
  }

  function removeCategory(key) {
    setRows((current) => removeRow(current, key));
  }

  function saveCollection(form) {
    if (overLimit) return;
    // Convert the quantity inputs to numbers before sending them to the pickup API.
    const quantities = [];
    for (const row of rows) {
      quantities.push({ categoryId: row.categoryId, quantity: Number(row.quantity) });
    }
    return submit("collect", { quantities, notes: form.get("notes") });
  }

  const selectedCategories = new Set();
  // The form uses two decimal places, so add weights in hundredths of a kg.
  let totalHundredths = 0;
  for (const row of rows) {
    selectedCategories.add(row.categoryId);
    totalHundredths += Math.round(Number(row.quantity) * 100);
  }
  const totalKg = totalHundredths / 100;
  const overLimit = totalKg > pickup.estimate;

  // Build the options for one row. A category selected in another row is disabled.
  function categoryOptions(categoryId) {
    const options = [];
    for (const category of categories) {
      let categoryName = category.name;
      if (category.active === false) categoryName += " (inactive)";
      const alreadySelected = category._id !== categoryId && selectedCategories.has(category._id);
      options.push(
        <option key={category._id} value={category._id} disabled={alreadySelected}>
          {categoryName}
        </option>
      );
    }
    return options;
  }

  return <ActionForm label="Save collected waste" onSubmit={saveCollection} disabled={overLimit}>
    <p className="full muted" role="status">Requested: {pickup.estimate} kg · Total collected: {totalKg} kg</p>
    {overLimit && <p className="message error full" role="alert">Total collected waste cannot exceed the requested {pickup.estimate} kg.</p>}
    {rows.map((row) => <div className="row full repeat-row" key={row.key}>
      <Field label="Collected category">
        <Select value={row.categoryId} onChange={(event) => update(row.key, "categoryId", event.target.value)} required>
          <option value="" disabled>Select a category</option>
          {categoryOptions(row.categoryId)}
        </Select>
      </Field>
      <Field label="Actual kg">
        <input value={row.quantity} onChange={(event) => update(row.key, "quantity", event.target.value)} type="number" min=".01" max={pickup.estimate} step=".01" required />
      </Field>
      {rows.length > 1 && <button type="button" className="button small icon" aria-label="Remove quantity" onClick={() => removeCategory(row.key)}><Trash2 size={17} /></button>}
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
  const collectors = [];
  for (const item of users) {
    if (item.role === "collector" && item.status === "active") collectors.push(item);
  }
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

  // Send each form to the same pickup update endpoint with its action and values.
  function assignCollector(form) {
    return submit("assign", { collectorId: form.get("collectorId") });
  }

  function reschedulePickup(form) {
    const scheduledAt = localIso(`${form.get("day")}T${form.get("slot")}`, timeZone);
    return submit("reschedule", { scheduledAt });
  }

  // Member 3 (Module 3) - Reviews and ratings
  async function postReview(form) {
    const values = {
      pickupId: pickup._id,
      rating: Number(form.get("rating")),
      comment: form.get("comment"),
    };
    const result = await mutate("reviews", "POST", values, "Review posted.");
    if (result) setEditor("");
  }

  // The user role and latest status decide which buttons are available.
  const canChange = pendingStates.includes(pickup.status);
  const canCancel = canChange || (role !== "customer" && pickup.status === "on the way");
  const isCollector = role === "collector" && user.status === "active";
  const canRoute = isCollector && collectorRouteStates.includes(pickup.status);
  const canReview = role === "customer" && pickup.status === "completed" && pickup.collectorId;
  const reviewSubmitted = reviewed.includes(pickup._id);
  let detailsLabel = "View details";
  if (expanded) detailsLabel = "Hide details";
  const campaignTitles = [];
  for (const campaign of pickup.campaigns ?? []) {
    campaignTitles.push(campaign.title);
  }
  const history = [...(pickup.history ?? [])];
  history.reverse();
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
      <button type="button" aria-expanded={expanded} className="button small" onClick={() => setExpanded(!expanded)}>{detailsLabel}</button>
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
      {canReview && reviewSubmitted && <span className="muted">Review submitted</span>}
      {canReview && !reviewSubmitted && <button type="button" className="button small" onClick={() => openEditor("review")}>Review collector</button>}
    </div>
    {expanded && <div className="stack">
      {editor && <div className="card-subsection">
        {editor === "assign" && collectors.length > 0 && <ActionForm label="Confirm assignment" onSubmit={assignCollector}>
          <Field label="Verified collector" full><Select name="collectorId" defaultValue="" required><option value="" disabled>Select a collector</option>
            {collectors.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.serviceArea}</option>)}</Select></Field>
        </ActionForm>}
        {editor === "assign" && collectors.length === 0 && <Empty>No verified collectors are available.</Empty>}
        {editor === "reschedule" && <ActionForm label="Confirm new time" onSubmit={reschedulePickup}>
          <DateSlot timeZone={timeZone} />
        </ActionForm>}
        {editor === "cancel" && <div className="row"><strong>Cancel this pickup request?</strong>
          <button type="button" className="button danger small" disabled={busy} onClick={() => submit("cancel")}>Confirm cancellation</button>
          <button type="button" className="button small" onClick={() => setEditor("")}>Keep pickup</button>
        </div>}
        {editor === "collect" && <CollectionForm pickup={pickup} categories={categories} submit={submit} />}
        {/* Member 3 (Module 3) - Reviews and ratings */}
        {editor === "review" && <ActionForm label="Post review" onSubmit={postReview}>
          <Field label="Rating"><Select name="rating">{[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} out of 5</option>)}</Select></Field>
          <Field label="Review" full><textarea name="comment" rows="2" minLength={2} maxLength={500} required /></Field>
        </ActionForm>}
      </div>}
      {canRoute && <RoutePlanner pickup={pickup} />}
      {!canRoute && <div className="card-subsection stack">
          <h4>Pickup location</h4><PickupMap point={pickup.point} />
        </div>}
      {pickup.description && <p>{pickup.description}</p>}
      {pickup.hasImage && <a href={`/api/${pickupPath}/image`} target="_blank" rel="noreferrer">View waste photo</a>}
      {/* Member 2 (Module 3) - Collected waste records */}
      {pickup.collection && <div className="card-subsection">
        <h4>Collected waste</h4>
        {pickup.collection.recordedAt && <p className="muted">Recorded {displayDate(pickup.collection.recordedAt, timeZone)}</p>}
        <ul className="plain-list">
          {pickup.collection.entries.map((entry) => <li key={entry.categoryId}>{entry.name} · {entry.quantity} kg</li>)}
        </ul>
        {pickup.collection.notes && <p>{pickup.collection.notes}</p>}
        {/* Member 3 (Module 1) - Earn recycling points */}
        {pickup.earnedPoints > 0 && <p>{pickup.earnedPoints} reward points earned</p>}
      </div>}
      {/* Member 4 (Module 1) - Recycling campaigns */}
      {campaignTitles.length > 0 && <p>Campaigns · {campaignTitles.join(", ")}</p>}
      {/* Member 1 (Module 3) - Pickup tracking and status */}
      <div className="card-subsection">
        <h4>Tracking history</h4>
        <ol className="timeline">
          {history.map((entry, index) =>
            <li key={`${entry.at}-${index}`}>
            <strong>{entry.event}</strong> <Badge value={entry.status} />
              <div className="muted">{entry.actor} · <time dateTime={new Date(entry.at).toISOString()}>{displayDate(entry.at, timeZone)}</time>
                {entry.event === "rescheduled" && entry.scheduledAt && ` · New slot ${displayDate(entry.scheduledAt, timeZone)}`}
              </div>
            </li>
          )}
        </ol>
      </div>
    </div>}
  </article>;
}

// Member 2 (Module 1) - Availability and job acceptance
// Show upcoming accepted jobs on the collector dashboard.
export function UpcomingJobs({ data, mutate }) {
  const now = Date.now();
  const jobs = [];
  for (const pickup of data.pickups) {
    const accepted = pickup.status === "accepted" || pickup.status === "on the way";
    const upcoming = new Date(pickup.scheduledAt).getTime() >= now;
    if (accepted && upcoming) jobs.push(pickup);
  }
  return <Panel title="Upcoming jobs">
    {jobs.length > 0 && <div className="stack">
      {jobs.map((pickup) => <PickupCard key={pickup._id} pickup={pickup} data={data} mutate={mutate} />)}
    </div>}
    {jobs.length === 0 && <Empty>No upcoming jobs. Accepted pickups will appear here.</Empty>}
  </Panel>;
}

// Member 1 (Module 3) - Pickup tracking and status
export function PickupList({ data, mutate, onlyRecent = false, onNew }) {
  const [filter, setFilter] = useState("");
  const pickups = [];
  for (const pickup of data.pickups) {
    if (!filter) pickups.push(pickup);
    else if (filter === "recorded") {
      if (pickup.collection) pickups.push(pickup);
    } else if (pickup.status === filter) {
      pickups.push(pickup);
    }
  }
  let items = pickups;
  let title = "Pickup requests";
  let statusFilter = null;
  if (onlyRecent) {
    items = [...pickups].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)).slice(0, 3);
    title = "Recent pickups";
  } else {
    statusFilter = <Select aria-label="Filter by status" value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="">All statuses</option>
      <option value="recorded">With collected waste records</option>
      {["pending", "assigned", "accepted", "on the way", "collected", "completed", "cancelled"].map((status) => <option key={status} value={status}>{status}</option>)}
    </Select>;
  }
  let emptyMessage = "No pickup requests yet.";
  if (filter) emptyMessage = "No pickups match this status.";
  return <Panel title={title} aside={statusFilter}>
    {items.length > 0 && <div className="stack">{items.map((pickup) => <PickupCard key={pickup._id} pickup={pickup} data={data} mutate={mutate} />)}</div>}
    {items.length === 0 && <><Empty>{emptyMessage}</Empty>
        {data.user.role === "customer" && !filter && onNew && <button className="button small" onClick={onNew}><ClipboardList size={17} /> Request your first pickup</button>}</>}
  </Panel>;
}
