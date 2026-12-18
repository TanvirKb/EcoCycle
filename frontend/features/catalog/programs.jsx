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
      return onSave({ name, pointsPerKg: recyclable ? points : 0, active, recyclable });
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

  return <ActionForm label={item ? "Save changes" : `Create ${schemas[type].singular}`} onSubmit={save} disabled={imageBusy}>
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
      <CampaignImagePicker initialImageId={item?.imageId} busy={imageBusy} setBusy={setImageBusy} />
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
  // Member 4 (Module 3) - Waste categories and point rules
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
      <div>{type === "campaigns" && entry.imageId && <div style={{ maxWidth: 180 }}>
        <CampaignImage imageId={entry.imageId} title={entry.title} />
      </div>}<strong>{entry.name || entry.title}</strong><p className="muted">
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

// Member 4 (Module 1) - Recycling campaigns
function campaignStatus(campaign, categories, now) {
  if (Date.parse(campaign.endsAt) <= now) return "ended";
  if (Date.parse(campaign.startsAt) > now) return "scheduled";
  return categories.some(({ _id, active }) => _id === campaign.categoryId && active)
    ? "active"
    : "category inactive";
}
