"use client";

import { useState } from "react";
import { CalendarDays, Camera, ClipboardList, MapPin, Navigation, Plus, ScanLine, Trash2, Truck } from "lucide-react";
import { isMapPoint, locate, LocationPicker, PickupMap } from "./map.jsx";
import { ActionForm, api, Badge, DateSlot, displayDate, Empty, Field, localIso, Panel, Select } from "./ui.jsx";

const pendingStates = ["pending", "assigned", "accepted"];
const collectorRouteStates = ["accepted", "on the way", "collected"];

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => resolve({ type: file.type, data: reader.result.split(",")[1] });
    reader.readAsDataURL(file);
  });
}

export function PickupRequest({ data, mutate, onCreated, initialCategory }) {
  const { campaigns = [], categories, user, timeZone } = data;
  const [location, setLocation] = useState(null);
  const [image, setImage] = useState(null);
  const [category, setCategory] = useState(initialCategory || "");
  const [address, setAddress] = useState(user.address ?? "");
  const [analysis, setAnalysis] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const [imageError, setImageError] = useState("");
  const [draft, setDraft] = useState(null);
  const [requestError, setRequestError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const now = Date.now();
  const eligibleCampaigns = campaigns.filter((campaign) =>
    campaign.categoryId === (draft?.categoryId ?? category)
    && Date.parse(campaign.startsAt) <= now && Date.parse(campaign.endsAt) > now
  );

  function changeAddress(next) {
    setAddress(next);
    setLocation(null);
  }

  async function changeImage(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    setImage(null);
    setAnalysis(null);
    setImageError("");
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setImageError("Choose a JPEG or PNG up to 2 MB.");
      input.value = "";
      return;
    }
    setReading(true);
    try { setImage(await readImage(file)); }
    catch (failure) {
      input.value = "";
      setImageError(failure.message);
    }
    finally { setReading(false); }
  }

  async function scan() {
    setScanning(true);
    setAnalysis(null);
    setImageError("");
    try { setAnalysis(await api("waste-suggestion", "POST", { image })); }
    catch (failure) { setImageError(failure.message); }
    finally { setScanning(false); }
  }

  function review(fields) {
    setRequestError("");
    if (reading) {
      setImageError("Wait for your image to finish loading.");
      return;
    }
    const scheduledAt = localIso(`${fields.get("day")}T${fields.get("slot")}`, timeZone);
    if (Date.parse(scheduledAt) <= Date.now()) {
      setRequestError("Choose a future pickup time.");
      return;
    }
    if (!location) {
      setRequestError("Confirm the pickup location before reviewing your request.");
      return;
    }
    setDraft({
      categoryId: category, estimate: Number(fields.get("estimate")),
      scheduledAt, ...location, description: fields.get("description").trim(), image,
    });
  }

  async function confirm() {
    if (Date.parse(draft.scheduledAt) <= Date.now()) {
      setDraft(null);
      setRequestError("Choose a future pickup time.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await mutate("pickups", "POST", draft, "Pickup requested.");
      if (result) onCreated();
    } finally {
      setSubmitting(false);
    }
  }

  const campaignNotice = eligibleCampaigns.length > 0 && <div className="message full" role="status">
    <strong>Eligible campaigns</strong>
    <ul className="plain-list">{eligibleCampaigns.map(({ _id, title, bonus, endsAt }) => <li key={_id}>
      {title}{bonus > 0 && ` · ${bonus} bonus points`} · Request before {displayDate(endsAt, timeZone)} ({timeZone})
    </li>)}</ul>
    {eligibleCampaigns.some(({ bonus }) => bonus > 0) && <p>Bonus points are awarded after the eligible waste is collected and the pickup is completed.</p>}
  </div>;

  const editor = <ActionForm onSubmit={review} label="Review request">
      {!draft && campaignNotice}
      <Field label="Waste category"><Select value={category} onChange={(event) => setCategory(event.target.value)} required>
        <option value="" disabled>Select a category</option>
        {categories.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
      </Select></Field>
      <Field label="Estimated quantity (kg)"><input name="estimate" type="number" min=".01" max="100000" step=".01" required /></Field>
      <DateSlot timeZone={timeZone} />
      {user.savedAddresses?.length > 0 && <Field label="Choose a saved address" full>
        <Select defaultValue="" onChange={(event) => changeAddress(event.target.value ? user.savedAddresses[Number(event.target.value)].address : user.address)}>
          <option value="">Default pickup address</option>
          {user.savedAddresses.map(({ label }, index) => <option value={index} key={index}>{label}</option>)}
        </Select>
      </Field>}
      <Field label="Pickup address" full><input name="address" value={address} onChange={(event) => changeAddress(event.target.value)} minLength={5} maxLength={240} required /></Field>
      <LocationPicker address={address} onAddressChange={changeAddress} confirmed={Boolean(location)} onConfirm={setLocation} />
      <Field label="Description" full><textarea name="description" rows="3" maxLength={1000} placeholder="Add instructions for the collector if needed" /></Field>
      <div className="upload-box full">
        <div className="row"><Camera size={20} /><strong>Waste photo (optional)</strong></div>
        <Field label="Upload JPEG or PNG, up to 2 MB"><input type="file" accept="image/jpeg,image/png" disabled={reading || scanning} onChange={changeImage} /></Field>
        {image && <button className="button small" type="button" disabled={scanning} onClick={scan}>
          <ScanLine size={17} /> {scanning ? "Analyzing…" : "Suggest waste category"}
        </button>}
        {imageError && <p role="alert" className="message error">{imageError}</p>}
        {analysis && (analysis.suggestion
          ? <div className="row"><span>Suggested category · {analysis.suggestion.name}</span>
            <button type="button" className="button small" onClick={() => setCategory(analysis.suggestion._id)}>Use suggestion</button></div>
          : <p>No active category matched. Choose the category manually.</p>)}
      </div>
      {requestError && <p role="alert" className="message error full">{requestError}</p>}
    </ActionForm>;

  return <Panel title={draft ? "Review pickup request" : "Pickup details"}
    description={draft ? undefined : "Choose what to collect and where to meet your collector."}>
    <div hidden={Boolean(draft)}>
      {categories.length ? editor : <Empty>No active waste categories are available.</Empty>}
    </div>
    {draft && <ActionForm onSubmit={confirm} label="Confirm pickup request">
      {campaignNotice}
      <dl className="stack full">
        <div><dt className="muted">Waste category</dt><dd>{categories.find(({ _id }) => _id === draft.categoryId)?.name}</dd></div>
        <div><dt className="muted">Estimated quantity</dt><dd>{draft.estimate} kg</dd></div>
        <div><dt className="muted">Pickup date and time</dt><dd>{displayDate(draft.scheduledAt, timeZone)} · {timeZone}</dd></div>
        <div><dt className="muted">Pickup address</dt><dd>{draft.address}</dd></div>
        <div><dt className="muted">Pickup coordinates</dt><dd>{draft.point.lat}, {draft.point.lng}</dd></div>
        {draft.description && <div><dt className="muted">Description</dt><dd>{draft.description}</dd></div>}
        {draft.image && <div><dt className="muted">Waste photo</dt><dd>Attached</dd></div>}
      </dl>
      <div className="full">
        <button type="button" className="button" disabled={submitting} onClick={() => setDraft(null)}>Edit pickup details</button>
      </div>
    </ActionForm>}
  </Panel>;
}

function CollectionForm({ pickup, categories, submit }) {
  const [rows, setRows] = useState([{ key: 0, categoryId: pickup.categoryId, quantity: "" }]);
  const [counter, setCounter] = useState(1);
  function update(key, field, value) {
    setRows(rows.map((row) => row.key === key ? { ...row, [field]: value } : row));
  }
  return <ActionForm label="Save collected waste" onSubmit={(form) => submit("collect", {
    quantities: rows.map(({ categoryId, quantity }) => ({ categoryId, quantity: Number(quantity) })), notes: form.get("notes"),
  })}>
    {rows.map(({ key, categoryId, quantity }) => <div className="row full repeat-row" key={key}>
      <Field label="Collected category"><Select value={categoryId} onChange={(event) => update(key, "categoryId", event.target.value)} required>
        <option value="" disabled>Select a category</option>
        {categories.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
      </Select></Field>
      <Field label="Actual kg"><input value={quantity} onChange={(event) => update(key, "quantity", event.target.value)} type="number" min=".01" max="100000" step=".01" required /></Field>
      {rows.length > 1 && <button type="button" className="button small icon" aria-label="Remove quantity" onClick={() => setRows(rows.filter((row) => row.key !== key))}><Trash2 size={17} /></button>}
    </div>)}
    {rows.length < Math.min(categories.length, 30) && <div className="full"><button className="button small" type="button" onClick={() => {
      setRows([...rows, { key: counter, categoryId: "", quantity: "" }]); setCounter(counter + 1);
    }}><Plus size={16} /> Add category</button></div>}
    <Field label="Collection notes" full><textarea name="notes" rows="2" maxLength={1000} /></Field>
  </ActionForm>;
}

function RoutePlanner({ pickup }) {
  const [route, setRoute] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [originType, setOriginType] = useState("address");
  const [lastRequest, setLastRequest] = useState(null);
  const hasDestination = isMapPoint(pickup.point);

  async function load(request) {
    setBusy(true);
    setError("");
    setRoute(null);
    setLastRequest(request);
    let locating = request.current;
    try {
      const origin = request.current ? await locate() : request.origin;
      locating = false;
      setRoute(await api(`pickups/${pickup._id}/route`, "POST", { origin }));
    } catch (failure) {
      setError(locating
        ? `${failure.message} You can enter a starting address or coordinates.`
        : failure.message);
    } finally {
      setBusy(false);
    }
  }

  function submitOrigin(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (originType === "address") {
      const origin = fields.get("origin").trim();
      if (origin.length < 5) {
        setError("Enter a starting address with at least 5 characters.");
        return;
      }
      load({ origin });
      return;
    }
    const lat = fields.get("latitude");
    const lng = fields.get("longitude");
    const origin = { lat: Number(lat), lng: Number(lng) };
    if (!lat || !lng || !isMapPoint(origin)) {
      setError("Enter a latitude between −90 and 90 and a longitude between −180 and 180.");
      return;
    }
    load({ origin });
  }

  return <div className="card-subsection stack">
    <h4>Driving route</h4>
    {hasDestination ? <>
      <PickupMap point={pickup.point} routePath={route?.path} />
      <form className="stack" onSubmit={submitOrigin}>
        <div className="row">
          <Field label="Starting point">
            <Select value={originType} disabled={busy} onChange={(event) => { setOriginType(event.target.value); setError(""); }}>
              <option value="address">Address</option>
              <option value="coordinates">Coordinates</option>
            </Select>
          </Field>
          {originType === "address"
            ? <Field label="Starting address"><input name="origin" required minLength={5} maxLength={240} /></Field>
            : <>
              <Field label="Starting latitude"><input name="latitude" type="number" required min="-90" max="90" step="any" /></Field>
              <Field label="Starting longitude"><input name="longitude" type="number" required min="-180" max="180" step="any" /></Field>
            </>}
        </div>
        <div className="row">
          <button className="button small" disabled={busy}><Navigation size={16} /> Get route</button>
          <button type="button" className="button small" disabled={busy} onClick={() => load({ current: true })}>Use current location</button>
          {lastRequest && <button type="button" className="button small" disabled={busy} onClick={() => load(lastRequest)}>Recalculate route</button>}
        </div>
      </form>
    </> : <p className="message error" role="alert">This pickup has no valid location. Ask the dispatcher to verify the pickup point.</p>}
    {busy && <p role="status" className="muted">Calculating route…</p>}
    {route && <>
      <p role="status">{(route.distanceMeters / 1000).toFixed(1)} km · {Math.ceil(route.durationSeconds / 60)} min by car</p>
      <p className="muted">Blue marker · route start. Green marker · pickup point.</p>
      {route.steps.length > 0 && <details open>
        <summary>Turn-by-turn directions</summary>
        <ol className="route-steps">{route.steps.map(({ instruction, distanceMeters }, index) => <li key={index}>
          {instruction}{distanceMeters > 0 && <span className="muted"> · {Math.round(distanceMeters)} m</span>}
        </li>)}</ol>
      </details>}
      <p className="muted">Route by <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">OpenRouteService</a></p>
    </>}
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}

function PickupCard({ pickup, data, mutate }) {
  const { user, timeZone, categories, users, reviewed } = data;
  const { role } = user;
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [editor, setEditor] = useState("");
  const collectors = users.filter((item) => item.role === "collector" && item.status === "active");
  const pickupPath = `pickups/${pickup._id}`;
  async function submit(action, values = {}) {
    setBusy(true);
    try {
      const message = { accept: "Pickup accepted.", reject: "Pickup declined." }[action] || "Pickup updated.";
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
      <Badge value={pickup.status} />
    </div>
    <div className="pickup-meta">
      <span><CalendarDays size={17} /> {displayDate(pickup.scheduledAt, timeZone)}</span>
      <span><MapPin size={17} /> {pickup.address}</span>
    </div>
    {pickup.collectorName && <p className="muted">Collector · {pickup.collectorName}</p>}
    <div className="row actions">
      <button type="button" aria-expanded={expanded} className="button small" onClick={() => setExpanded(!expanded)}>{expanded ? "Hide details" : "View details"}</button>
      {canRoute && !expanded && <button type="button" className="button small" onClick={() => setExpanded(true)}><Navigation size={16} /> Driving route</button>}
      {role === "admin" && pickup.status === "pending" && <button type="button" className="button small primary" onClick={() => { setExpanded(true); setEditor("assign"); }}>Assign collector</button>}
      {isCollector && pickup.status === "assigned" && <>
        <button type="button" className="button small primary" disabled={busy} onClick={() => submit("accept")}>Accept pickup</button>
        <button type="button" className="button small" disabled={busy} onClick={() => submit("reject")}>Decline</button>
      </>}
      {isCollector && pickup.status === "accepted" && <button type="button" className="button small primary" disabled={busy} onClick={() => submit("depart")}>Mark on the way</button>}
      {isCollector && pickup.status === "on the way" && <button type="button" className="button small primary" onClick={() => { setExpanded(true); setEditor("collect"); }}>Record collection</button>}
      {isCollector && pickup.status === "collected" && <button type="button" className="button small primary" disabled={busy} onClick={() => submit("complete")}>Complete pickup</button>}
      {canChange && (role !== "collector" || isCollector) && <button type="button" className="button small" onClick={() => { setExpanded(true); setEditor("reschedule"); }}>Reschedule</button>}
      {canCancel && (role !== "collector" || isCollector) && <button type="button" className="button small danger" onClick={() => { setExpanded(true); setEditor("cancel"); }}>Cancel pickup</button>}
      {role === "customer" && pickup.status === "completed" && !reviewed.includes(pickup._id) &&
        <button type="button" className="button small" onClick={() => { setExpanded(true); setEditor("review"); }}>Review collector</button>}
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
      {pickup.collection && <div className="card-subsection">
        <h4>Collected waste</h4>
        <ul className="plain-list">{pickup.collection.entries.map(({ categoryId, name, quantity }) =>
          <li key={categoryId}>{name} · {quantity} kg</li>)}</ul>
        {pickup.collection.notes && <p>{pickup.collection.notes}</p>}
        {pickup.earnedPoints > 0 && <p>{pickup.earnedPoints} reward points earned</p>}
      </div>}
      {pickup.campaigns.length > 0 && <p>Campaigns · {pickup.campaigns.map(({ title }) => title).join(", ")}</p>}
      <div className="card-subsection">
        <h4>Tracking history</h4>
        <ol className="timeline">{[...pickup.history].reverse().map(({ at, status, event, actor, scheduledAt }, index) =>
          <li key={`${at}-${index}`}><strong>{event}</strong> <Badge value={status} />
            <div className="muted">{actor} · {displayDate(at, timeZone)}{event === "rescheduled" && ` · New slot ${displayDate(scheduledAt, timeZone)}`}</div>
          </li>)}</ol>
      </div>
    </div>}
  </article>;
}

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

export function PickupList({ data, mutate, onlyRecent = false, onNew }) {
  const [filter, setFilter] = useState("");
  const pickups = filter ? data.pickups.filter(({ status }) => status === filter) : data.pickups;
  const items = onlyRecent ? [...pickups].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)).slice(0, 3) : pickups;
  return <Panel title={onlyRecent ? "Recent pickups" : "Pickup requests"}
    aside={onlyRecent ? null : <Select aria-label="Filter by status" value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="">All statuses</option>
      {["pending", "assigned", "accepted", "on the way", "collected", "completed", "cancelled"].map((status) => <option key={status} value={status}>{status}</option>)}
    </Select>}>
    {items.length ? <div className="stack">{items.map((pickup) => <PickupCard key={pickup._id} pickup={pickup} data={data} mutate={mutate} />)}</div>
      : <><Empty>{filter ? "No pickups match this status." : "No pickup requests yet."}</Empty>
        {data.user.role === "customer" && !filter && onNew && <button className="button small" onClick={onNew}><ClipboardList size={17} /> Request your first pickup</button>}</>}
  </Panel>;
}
