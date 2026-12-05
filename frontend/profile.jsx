"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, Badge, Empty, Field, Panel, Select } from "./ui.jsx";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const times = Array.from({ length: 49 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}`);

export function Availability({ user, timeZone, mutate }) {
  const availability = user.availability ?? [];
  const [rows, setRows] = useState(() => availability.map((row, key) => ({ ...row, key })));
  const [counter, setCounter] = useState(availability.length);
  function update(key, field, value) {
    setRows(rows.map((row) => row.key === key ? { ...row, [field]: value } : row));
  }
  return <Panel title="Weekly availability" description={`Add the time windows you can accept pickups in. Times use ${timeZone}.`}>
    <ActionForm label="Save availability" onSubmit={() => mutate("availability", "PATCH", {
      availability: rows.map(({ day, start, end }) => ({ day, start, end })),
    }, "Availability saved.")}>
      {!rows.length && <Empty>No availability has been set.</Empty>}
      {rows.map(({ key, day, start, end }) => <div key={key} className="row full repeat-row">
        <Field label="Day"><Select value={day} onChange={(event) => update(key, "day", event.target.value)}>
          {days.map((value) => <option key={value}>{value}</option>)}</Select></Field>
        <Field label="From"><Select value={start} onChange={(event) => update(key, "start", event.target.value)}>
          {times.slice(0, -1).map((value) => <option key={value}>{value}</option>)}</Select></Field>
        <Field label="Until"><Select value={end} onChange={(event) => update(key, "end", event.target.value)}>
          {times.slice(1).map((value) => <option key={value}>{value}</option>)}</Select></Field>
        <button className="button small icon" aria-label="Remove window" type="button" onClick={() => setRows(rows.filter((row) => row.key !== key))}><Trash2 size={17} /></button>
      </div>)}
      {rows.length < 28 && <div className="full"><button className="button small" type="button" onClick={() => {
        setRows([...rows, { key: counter, day: "Mon", start: "09:00", end: "17:00" }]); setCounter(counter + 1);
      }}><Plus size={16} /> Add time window</button></div>}
    </ActionForm>
  </Panel>;
}

export default function Profile({ data, mutate }) {
  const { user, timeZone } = data;
  const collector = user.role === "collector";
  const [addresses, setAddresses] = useState(() => (user.savedAddresses || []).map((item, key) => ({ ...item, key })));
  const [nextAddress, setNextAddress] = useState(addresses.length);
  function editAddress(key, field, value) {
    setAddresses(addresses.map((item) => item.key === key ? { ...item, [field]: value } : item));
  }
  return <div className="stack">
    <Panel title="Account details" aside={<Badge value={user.status} />}>
      <ActionForm label="Save profile" onSubmit={(form) => mutate("profile", "PATCH", {
        ...Object.fromEntries(form),
        ...(!collector && { savedAddresses: addresses.map(({ label, address }) => ({ label, address })) }),
      }, "Profile saved.")}>
        <Field label="Name"><input name="name" defaultValue={user.name} minLength={2} maxLength={80} required /></Field>
        <Field label="Phone"><input name="phone" type="tel" defaultValue={user.phone} required /></Field>
        <Field label="Email address" full><input value={user.email} disabled /></Field>
        {collector ? <>
          <Field label="Service area"><input name="serviceArea" defaultValue={user.serviceArea} minLength={2} maxLength={120} required /></Field>
          <Field label="Vehicle details"><input name="vehicle" defaultValue={user.vehicle} minLength={2} maxLength={120} required /></Field>
        </> : <>
          <Field label="Default pickup address" full><input name="address" defaultValue={user.address} minLength={5} maxLength={240} required /></Field>
          {addresses.map(({ key, label, address }) => <div className="row full repeat-row" key={key}>
            <Field label="Address label"><input value={label} onChange={(event) => editAddress(key, "label", event.target.value)} minLength={2} maxLength={40} placeholder="e.g. Office" required /></Field>
            <Field label="Saved pickup address"><input value={address} onChange={(event) => editAddress(key, "address", event.target.value)} minLength={5} maxLength={240} required /></Field>
            <button type="button" className="button icon" aria-label="Remove saved address" onClick={() => setAddresses(addresses.filter((item) => item.key !== key))}><Trash2 size={17} /></button>
          </div>)}
          {addresses.length < 10 && <div className="full"><button type="button" className="button small" onClick={() => {
            setAddresses([...addresses, { key: nextAddress, label: "", address: "" }]);
            setNextAddress(nextAddress + 1);
          }}><Plus size={16} /> Add saved address</button></div>}
        </>}
      </ActionForm>
    </Panel>
    {collector && <Availability user={user} timeZone={timeZone} mutate={mutate} />}
  </div>;
}
