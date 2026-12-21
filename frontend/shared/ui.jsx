"use client";

import { useState } from "react";
import { Check, ChevronDown, Inbox, LoaderCircle, Recycle } from "lucide-react";

// Shared by forms with editable rows. Each row needs a stable key for React.
export function addRowKeys(items) {
  const rows = [];
  for (let index = 0; index < items.length; index++) {
    rows.push({ ...items[index], key: index });
  }
  return rows;
}

export function changeRow(rows, key, field, value) {
  const updatedRows = [];
  for (const row of rows) {
    if (row.key === key) {
      const updatedRow = { ...row };
      updatedRow[field] = value;
      updatedRows.push(updatedRow);
    } else {
      updatedRows.push(row);
    }
  }
  return updatedRows;
}

export function removeRow(rows, key) {
  const remainingRows = [];
  for (const row of rows) {
    if (row.key !== key) remainingRows.push(row);
  }
  return remainingRows;
}

// Pickup and campaign photos have the same upload limits.
export function isValidImageFile(file) {
  const validType = ["image/jpeg", "image/png"].includes(file.type);
  const validSize = file.size > 0 && file.size <= 2 * 1024 * 1024;
  return validType && validSize;
}

// Read an image before uploading it to the backend.
export function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => {
      const data = reader.result.split(",")[1];
      resolve({ type: file.type, data });
    };
    reader.readAsDataURL(file);
  });
}

// Use this function to call the backend API.
export async function api(path, method = "GET", body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`/api/${path}`, options);
  const data = await response.json();
  // Show the error message returned by the backend when a request fails.
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export function Brand() {
  return <div className="brand"><span className="brand-icon"><Recycle size={23} /></span>EcoCycle</div>;
}

export function Field({ label, children, full = false, hint }) {
  let className = "field";
  if (full) className = "field full";
  return <label className={className}>
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>;
}

export function Select({ children, ...props }) {
  return <span className="select">
    <select {...props}>{children}</select>
    <ChevronDown size={16} aria-hidden="true" />
  </span>;
}

export function Badge({ value }) {
  return <span className="badge" data-status={value}>{value}</span>;
}

export function Empty({ children }) {
  return <div className="empty"><Inbox size={25} strokeWidth={1.5} /><p>{children}</p></div>;
}

export function Panel({ title, description, children, aside }) {
  return <section className="panel">
    <div className="panel-heading">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {aside}
    </div>
    {children}
  </section>;
}

// Disable the submit button until saving is done.
export function ActionForm({ children, onSubmit, label, className = "form-grid", disabled = false }) {
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (disabled) return;
    const form = event.currentTarget;
    setBusy(true);
    try {
      const fields = new FormData(form);
      await onSubmit(fields, form);
    } finally {
      setBusy(false);
    }
  }
  return <form className={className} onSubmit={submit}>
    {children}
    <div className="full"><button className="button primary" disabled={busy || disabled}>
      {busy && <LoaderCircle size={17} className="spin" />}
      {!busy && <Check size={17} />}{label}
    </button></div>
  </form>;
}

// Create the 30-minute time slots used in forms.
export const pickupSlots = [];
for (let hour = 0; hour < 24; hour++) {
  const time = String(hour).padStart(2, "0");
  pickupSlots.push(`${time}:00`, `${time}:30`);
}

export function displayDate(value, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone,
  });
  return formatter.format(new Date(value));
}

export function signed(value) {
  if (value > 0) return `+${value}`;
  return String(value);
}

function offsetAt(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const part = formatter.formatToParts(date).find((item) => item.type === "timeZoneName");
  return part.value.replace("GMT", "") || "+00:00";
}

// Convert the selected date and time for the backend.
export function localIso(value, timeZone) {
  let input = value;
  if (value.length === 10) input = `${value}T00:00`;
  const localTime = `${input}:00`;
  // Check the offset at the chosen date because some time zones change during the year.
  const firstOffset = offsetAt(new Date(`${localTime}Z`), timeZone);
  const offset = offsetAt(new Date(localTime + firstOffset), timeZone);
  return new Date(localTime + offset).toISOString();
}

export function localInput(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const dateParts = {};
  for (const part of parts) {
    dateParts[part.type] = part.value;
  }
  const { year, month, day, hour, minute } = dateParts;
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function DateSlot({ timeZone, dayName = "day", timeName = "slot" }) {
  return <>
    <Field label="Pickup date"><input name={dayName} type="date" min={localInput(new Date(), timeZone).slice(0, 10)} required /></Field>
    <Field label="Time slot" hint={timeZone}>
      <Select name={timeName} defaultValue="" required>
        <option value="" disabled>Choose a time</option>
        {pickupSlots.map((slot) => <option key={slot}>{slot}</option>)}
      </Select>
    </Field>
  </>;
}
