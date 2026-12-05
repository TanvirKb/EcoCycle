"use client";

import { useState } from "react";
import { Check, ChevronDown, Inbox, LoaderCircle, Recycle } from "lucide-react";

export async function api(path, method = "GET", body) {
  const response = await fetch(`/api/${path}`, {
    method,
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  });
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

export function ActionForm({ children, onSubmit, label, className = "form-grid" }) {
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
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
    <div className="full"><button className="button primary" disabled={busy}>
      {busy ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />}{label}
    </button></div>
  </form>;
}

export const asObject = (form) => Object.fromEntries(form);
export const displayDate = (value, timeZone) => new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone,
}).format(new Date(value));
export const signed = (value) => value > 0 ? `+${value}` : String(value);

function offsetAt(date, timeZone) {
  const name = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(date).find(({ type }) => type === "timeZoneName").value;
  return name.replace("GMT", "") || "+00:00";
}

export function localIso(value, timeZone) {
  const input = value.length === 10 ? `${value}T00:00` : value;
  const provisional = new Date(`${input}:00Z`);
  const offset = offsetAt(provisional, timeZone);
  return new Date(`${input}:00${offsetAt(new Date(`${input}:00${offset}`), timeZone)}`).toISOString();
}

export function localInput(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function DateSlot({ timeZone, dayName = "day", timeName = "slot" }) {
  const slots = Array.from({ length: 48 }, (_, index) => {
    const hour = String(Math.floor(index / 2)).padStart(2, "0");
    return `${hour}:${index % 2 ? "30" : "00"}`;
  });
  return <>
    <Field label="Pickup date"><input name={dayName} type="date" min={localInput(new Date(), timeZone).slice(0, 10)} required /></Field>
    <Field label="Time slot" hint={timeZone}>
      <Select name={timeName} defaultValue="" required>
        <option value="" disabled>Choose a time</option>
        {slots.map((slot) => <option key={slot}>{slot}</option>)}
      </Select>
    </Field>
  </>;
}
