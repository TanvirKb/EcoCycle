"use client";

import { useRef, useState } from "react";
import { Camera, ScanLine } from "lucide-react";
import { LocationPicker } from "./map.jsx";
import { ActionForm, api, DateSlot, displayDate, Empty, Field, localIso, Panel, Select } from "./ui.jsx";

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => resolve({ type: file.type, data: reader.result.split(",")[1] });
    reader.readAsDataURL(file);
  });
}

export default function PickupRequest({ data, mutate, onCreated, initialCategory }) {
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
  const photoInput = useRef(null);
  const suggestion = categories.find(({ _id }) => _id === analysis?.suggestion?._id);
  const now = Date.now();
  const eligibleCampaigns = campaigns.filter((campaign) =>
    campaign.categoryId === (draft?.categoryId ?? category)
    && Date.parse(campaign.startsAt) <= now && Date.parse(campaign.endsAt) > now
  );

  function changeAddress(next) {
    setAddress(next);
    setLocation(null);
  }

  function clearPhoto() {
    setImage(null);
    setAnalysis(null);
    setImageError("");
  }

  async function changeImage(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    clearPhoto();
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setImageError("Choose a nonempty JPEG or PNG up to 2 MB.");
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
    catch (failure) { setImageError(`${failure.message} You can select a category manually.`); }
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
        <Field label="Upload JPEG or PNG, up to 2 MB"><input ref={photoInput} type="file" accept="image/jpeg,image/png" disabled={reading || scanning} onChange={changeImage} /></Field>
        {image && <div className="row">
          <button className="button small" type="button" disabled={scanning} onClick={scan}>
            <ScanLine size={17} /> {scanning ? "Analyzing…" : "Suggest waste category"}
          </button>
          <button className="button small" type="button" disabled={scanning} onClick={() => {
            photoInput.current.value = "";
            clearPhoto();
          }}>Remove photo</button>
        </div>}
        {imageError && <p role="alert" className="message error">{imageError}</p>}
        {analysis && <div className="message">
          <div role="status">
            {suggestion && <strong>Suggested category · {suggestion.name}</strong>}
            <p>{analysis.explanation}</p>
            {!suggestion && <p>Choose the waste category manually.</p>}
          </div>
          {suggestion && <button type="button" className="button small" onClick={() => setCategory(suggestion._id)}>Use suggestion</button>}
        </div>}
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
