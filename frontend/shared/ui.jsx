"use client";

import { useState } from "react";
import { Check, ChevronDown, Inbox, LoaderCircle, Recycle } from "lucide-react";

// Pickup and campaign photos have the same upload limits.
export function isValidImageFile(file) {
  return ["image/jpeg", "image/png"].includes(file.type) && file.size > 0 && file.size <= 2 * 1024 * 1024;
}

// Read an image before uploading it to the backend.
export function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => resolve({ type: file.type, data: reader.result.split(",")[1] });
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
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export function Brand() {
  return <div className="brand"><span className="brand-icon"><Recycle size={23} /></span>EcoCycle</div>;
}

export function Field({ label, children, full = false, hint }) {
  return <label className={full ? "field full" : "field"}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Select({ children, ...props }) {
  return <span className="select"><select {...props}>{children}</select><ChevronDown size={16} aria-hidden="true" /></span>;
}

export function Badge({ value }) {
  return <span className="badge" data-status={value}>{value}</span>;
}

export function Empty({ children }) {
  return <div className="empty"><Inbox size={25} strokeWidth={1.5} /><p>{children}</p></div>;
}

export function Panel({ title, description, children, aside }) {
  return <section className="panel">
    <div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{aside}</div>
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
      await onSubmit(new FormData(form), form);
    } finally {
      setBusy(false);
    }
  }
  return <form className={className} onSubmit={submit}>
    {children}
    <div className="full"><button className="button primary" disabled={busy || disabled}>
      {busy ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />}{label}
    </button></div>
  </form>;
}

// Create the 30-minute time slots used in forms.
export const pickupSlots = Array.from({ length: 48 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hour}:${index % 2 ? "30" : "00"}`;
});

export const displayDate = (value, timeZone) => new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone,
}).format(new Date(value));
export const signed = (value) => value > 0 ? `+${value}` : String(value);

function offsetAt(date, timeZone) {
  const name = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(date).find(({ type }) => type === "timeZoneName").value;
  return name.replace("GMT", "") || "+00:00";
}

// Convert the selected date and time for the backend.
export function localIso(value, timeZone) {
  const input = value.length === 10 ? `${value}T00:00` : value;
  const localTime = `${input}:00`;
  const firstOffset = offsetAt(new Date(`${localTime}Z`), timeZone);
  const offset = offsetAt(new Date(localTime + firstOffset), timeZone);
  return new Date(localTime + offset).toISOString();
}

export function localInput(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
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
