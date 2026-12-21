"use client";

import { useState } from "react";
import { ActionForm, Badge, displayDate, Empty, Field, localInput, localIso, Panel, Select } from "../../shared/ui.jsx";
import { CampaignImage, CampaignImagePicker } from "./campaign-images.jsx";

// Shared by Members 3 and 4 - Admin catalog editor
const schemas = {
  categories: { singular: "category", title: "Waste categories", description: "Manage recyclability and points per kilogram. Inactive categories are hidden from new pickup requests." },
  rewards: { singular: "reward", title: "Rewards", description: "Set up benefits customers can redeem with their points." },
  campaigns: { singular: "campaign", title: "Recycling campaigns", description: "Offer bonus points when customers request eligible pickups during a campaign." },
};

// Reuse the form for categories, campaigns and rewards.
function ProgramEditor({ type, item, data, onSave }) {
  const { timeZone, categories } = data;
  const isCategory = type === "categories";
  const isCampaign = type === "campaigns";
  const [recyclable, setRecyclable] = useState(item?.recyclable ?? true);
  const [pointsPerKg, setPointsPerKg] = useState(item?.pointsPerKg ?? 0);
  const [imageBusy, setImageBusy] = useState(isCampaign);

  // Shared - Prepare the form data
  function save(form) {
    const name = form.get("name");
    const points = Number(form.get("points"));
    const active = form.has("active");
    if (isCategory) {
      let rate = 0;
      if (recyclable) rate = points;
      return onSave({ name, pointsPerKg: rate, active, recyclable });
    }
    const description = form.get("description");
    if (isCampaign) {
      return onSave({
        title: name, description, categoryId: form.get("categoryId"), bonus: points,
        imageId: form.get("imageId") || null,
        startsAt: localIso(form.get("start"), timeZone),
        endsAt: localIso(form.get("end"), timeZone),
      });
    }
    return onSave({ title: name, description, points, active });
  }

  let saveLabel = `Create ${schemas[type].singular}`;
  if (item) saveLabel = "Save changes";
  let nameLabel = "Title";
  if (isCategory) nameLabel = "Category name";
  let rateHint = "Non-recyclable categories earn 0 points.";
  let rate = 0;
  if (recyclable) {
    rateHint = "New requests keep this rate for the selected category.";
    rate = pointsPerKg;
  }
  let pointsLabel = "Points required";
  if (isCampaign) pointsLabel = "Bonus points";
  let minimumPoints = 0;
  if (type === "rewards") minimumPoints = 1;
  let startDate = "";
  let endDate = "";
  if (isCampaign && item) {
    startDate = localInput(item.startsAt, timeZone);
    endDate = localInput(item.endsAt, timeZone);
  }
  return <ActionForm label={saveLabel} onSubmit={save} disabled={imageBusy}>
    <Field label={nameLabel} full>
      <input name="name" required minLength={2} maxLength={80} defaultValue={item?.name || item?.title} />
    </Field>
    {!isCategory && <Field label="Description" full>
      <textarea name="description" rows="2" maxLength={1000} defaultValue={item?.description} />
    </Field>}
    {isCategory && <Field label="Points per kg" hint={rateHint}>
      <input name="points" type="number" min="0" max="100000" step="1" required disabled={!recyclable}
        value={rate} onChange={(event) => setPointsPerKg(event.target.value)} />
    </Field>}
    {!isCategory && <Field label={pointsLabel}>
      <input name="points" type="number" min={minimumPoints} max="100000" step="1" required defaultValue={item?.bonus ?? item?.points ?? 0} />
    </Field>}
    {isCampaign && <>
      <Field label="Eligible waste category">
        <Select name="categoryId" defaultValue={item?.categoryId || ""} required>
          <option value="" disabled>Select a category</option>
          {categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
        </Select>
      </Field>
      <Field label="Starts" hint={timeZone}>
        <input type="datetime-local" name="start" defaultValue={startDate} required />
      </Field>
      <Field label="Ends" hint={timeZone}>
        <input type="datetime-local" name="end" defaultValue={endDate} required />
      </Field>
      <CampaignImagePicker initialImageId={item?.imageId} busy={imageBusy} setBusy={setImageBusy} />
    </>}
    {!isCampaign && <div className="row">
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
    // A new item uses POST. An existing item uses PATCH with its ID in the URL.
    let path = type;
    let method = "POST";
    if (item) {
      path = `${type}/${item._id}`;
      method = "PATCH";
    }
    const result = await mutate(path, method, values, "Changes saved.");
    if (result) setEditing(null);
  }
  // Member 4 (Module 3) - Waste categories and point rules
  async function changeCategoryStatus(category) {
    const active = !category.active;
    setChangingStatus(true);
    try {
      let message = "Category deactivated.";
      if (active) message = "Category activated.";
      await mutate(`categories/${category._id}`, "PATCH", { active }, message);
    } finally {
      setChangingStatus(false);
    }
  }
  let editorTitle = "New";
  if (item) editorTitle = "Edit";
  const entries = data[type];
  const listItems = [];
  for (const entry of entries) {
    let status = "inactive";
    let statusButton = "Activate";
    if (entry.active) {
      status = "active";
      statusButton = "Deactivate";
    }
    if (type === "campaigns") status = campaignStatus(entry, data.categories, now);
    let categoryDescription = "Non-recyclable";
    if (entry.recyclable) categoryDescription = `${entry.pointsPerKg} points per kg`;
    listItems.push(<li key={entry._id} className="row between">
      <div>
        {type === "campaigns" && entry.imageId && <div className="campaign-thumbnail">
          <CampaignImage imageId={entry.imageId} title={entry.title} />
        </div>}
        <strong>{entry.name || entry.title}</strong>
        <p className="muted">
          {type === "categories" && categoryDescription}
          {type === "rewards" && `${entry.points} points · ${entry.description}`}
          {type === "campaigns" && `${entry.categoryName} · ${entry.bonus} bonus points · ${displayDate(entry.startsAt, data.timeZone)} to ${displayDate(entry.endsAt, data.timeZone)}`}
        </p>
      </div>
      <div className="row">
        <Badge value={status} />
        <button className="button small" disabled={changingStatus} onClick={() => setEditing(entry._id)}>Edit</button>
        {type === "categories" && <button className="button small" disabled={changingStatus || Boolean(editing)}
          onClick={() => changeCategoryStatus(entry)}>{statusButton}</button>}
      </div>
    </li>);
  }

  return <Panel title={config.title} description={config.description}
    aside={<button className="button primary small" disabled={changingStatus} onClick={() => setEditing("new")}>Add {config.singular}</button>}>
    {editing && <div className="editor-box stack">
      <div className="row between">
        <h3>{editorTitle} {config.singular}</h3>
        <button className="button small" onClick={() => setEditing(null)}>Close editor</button>
      </div>
      <ProgramEditor key={editing} type={type} item={item} data={data} onSave={save} />
    </div>}
    {listItems.length > 0 && <ul className="data-list">{listItems}</ul>}
    {listItems.length === 0 && <Empty>No entries yet.</Empty>}
  </Panel>;
}

// Member 4 (Module 1) - Recycling campaigns
function campaignStatus(campaign, categories, now) {
  if (Date.parse(campaign.endsAt) <= now) return "ended";
  if (Date.parse(campaign.startsAt) > now) return "scheduled";
  const activeCategory = categories.some((category) => category._id === campaign.categoryId && category.active);
  if (activeCategory) return "active";
  return "category inactive";
}
