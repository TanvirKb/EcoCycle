"use client";

import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CollectorFeedback } from "../reviews/directory.jsx";
import { Availability } from "../collectors/availability.jsx";
import { ActionForm, Badge, Field, Panel } from "../../shared/ui.jsx";

// Shared - Profile management
// Show saved addresses for customers, and reviews and availability for collectors.
export default function Profile({ data, mutate, onAvailabilitySaved }) {
  const { user, timeZone } = data;
  const collector = user.role === "collector";
  const [addresses, setAddresses] = useState(() => (user.savedAddresses || []).map((item, key) => ({ ...item, key })));
  const nextAddressKey = useRef(addresses.length);
  function editAddress(key, field, value) {
    setAddresses((current) => current.map((item) => item.key === key ? { ...item, [field]: value } : item));
  }

  function addAddress() {
    const key = nextAddressKey.current++;
    setAddresses((current) => [...current, { key, label: "", address: "" }]);
  }

  function removeAddress(key) {
    setAddresses((current) => current.filter((item) => item.key !== key));
  }

  function saveProfile(form) {
    const profile = Object.fromEntries(form);
    if (!collector) profile.savedAddresses = addresses.map(({ label, address }) => ({ label, address }));
    return mutate("profile", "PATCH", profile, "Profile saved.");
  }

  return <div className="stack">
    <Panel title="Account details" aside={<Badge value={user.status} />}>
      <ActionForm label="Save profile" onSubmit={saveProfile}>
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
            <button type="button" className="button icon" aria-label="Remove saved address" onClick={() => removeAddress(key)}><Trash2 size={17} /></button>
          </div>)}
          {addresses.length < 10 && <div className="full"><button type="button" className="button small" onClick={addAddress}>
            <Plus size={16} /> Add saved address
          </button></div>}
        </>}
      </ActionForm>
    </Panel>
    {collector && data.collectorProfile && <Panel title="Customer reviews">
      <div className="stack"><CollectorFeedback collector={data.collectorProfile} timeZone={timeZone} /></div>
    </Panel>}
    {collector && <Availability user={user} timeZone={timeZone} mutate={mutate} onSaved={onAvailabilitySaved} />}
  </div>;
}
