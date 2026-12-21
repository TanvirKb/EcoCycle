"use client";

import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CollectorFeedback } from "../reviews/directory.jsx";
import { Availability } from "../collectors/availability.jsx";
import { ActionForm, addRowKeys, Badge, changeRow, Field, Panel, removeRow } from "../../shared/ui.jsx";

// Shared - Profile management
// Show saved addresses for customers, and reviews and availability for collectors.
export default function Profile({ data, mutate, onAvailabilitySaved }) {
  const { user, timeZone } = data;
  const collector = user.role === "collector";
  const [addresses, setAddresses] = useState(() => addRowKeys(user.savedAddresses || []));
  // Keep a separate key for each editable address row, even when another row is deleted.
  const nextAddressKey = useRef(addresses.length);
  function editAddress(key, field, value) {
    setAddresses((current) => changeRow(current, key, field, value));
  }

  function addAddress() {
    const key = nextAddressKey.current++;
    setAddresses((current) => [...current, { key, label: "", address: "" }]);
  }

  function removeAddress(key) {
    setAddresses((current) => removeRow(current, key));
  }

  function saveProfile(form) {
    const profile = Object.fromEntries(form);
    if (!collector) {
      // Save the address fields, excluding the keys used by React.
      profile.savedAddresses = [];
      for (const item of addresses) {
        profile.savedAddresses.push({ label: item.label, address: item.address });
      }
    }
    return mutate("profile", "PATCH", profile, "Profile saved.");
  }

  return <div className="stack">
    <Panel title="Account details" aside={<Badge value={user.status} />}>
      <ActionForm label="Save profile" onSubmit={saveProfile}>
        <Field label="Name"><input name="name" defaultValue={user.name} minLength={2} maxLength={80} required /></Field>
        <Field label="Phone"><input name="phone" type="tel" defaultValue={user.phone} required /></Field>
        <Field label="Email address" full><input value={user.email} disabled /></Field>
        {collector && <>
          <Field label="Service area"><input name="serviceArea" defaultValue={user.serviceArea} minLength={2} maxLength={120} required /></Field>
          <Field label="Vehicle details"><input name="vehicle" defaultValue={user.vehicle} minLength={2} maxLength={120} required /></Field>
        </>}
        {!collector && <>
          <Field label="Default pickup address" full><input name="address" defaultValue={user.address} minLength={5} maxLength={240} required /></Field>
          {addresses.map((item) => <div className="row full repeat-row" key={item.key}>
            <Field label="Address label">
              <input value={item.label} onChange={(event) => editAddress(item.key, "label", event.target.value)} minLength={2} maxLength={40} placeholder="e.g. Office" required />
            </Field>
            <Field label="Saved pickup address">
              <input value={item.address} onChange={(event) => editAddress(item.key, "address", event.target.value)} minLength={5} maxLength={240} required />
            </Field>
            <button type="button" className="button icon" aria-label="Remove saved address" onClick={() => removeAddress(item.key)}>
              <Trash2 size={17} />
            </button>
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
