"use client";

import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, Empty, Field, Panel, pickupSlots, Select } from "../../shared/ui.jsx";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayNames = {
  Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday",
  Thu: "Thursday", Fri: "Friday", Sat: "Saturday",
};
const endTimes = [...pickupSlots.slice(1), "24:00"];

// Member 2 (Module 1) - Availability and job acceptance
// Save the collector's available days and times for assignment.
export function Availability({ user, timeZone, mutate, onSaved }) {
  const availability = user.availability ?? [];
  const [rows, setRows] = useState(() => availability.map((row, key) => ({ ...row, key })));
  const nextKey = useRef(availability.length);

  function update(key, field, value) {
    setRows((current) => current.map((row) => row.key === key ? { ...row, [field]: value } : row));
  }

  function addWindow() {
    const key = nextKey.current++;
    setRows((current) => [...current, { key, day: "Mon", start: "09:00", end: "17:00" }]);
  }

  function removeWindow(key) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  async function saveAvailability() {
    const availability = rows.map(({ day, start, end }) => ({ day, start, end }));
    const result = await mutate("availability", "PATCH", { availability }, "Availability saved.");
    if (result) onSaved(availability);
  }

  return <Panel title="Weekly availability" description={`Add the time windows you can accept pickups in. Times use ${timeZone}.`}>
    <ActionForm label="Save availability" onSubmit={saveAvailability}>
      {!rows.length && <Empty>No availability has been set.</Empty>}
      {rows.map(({ key, day, start, end }) => <div key={key} className="row full repeat-row">
        <Field label="Day">
          <Select value={day} onChange={(event) => update(key, "day", event.target.value)}>
            {days.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <Field label="From">
          <Select value={start} onChange={(event) => update(key, "start", event.target.value)}>
            {pickupSlots.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <Field label="Until">
          <Select value={end} onChange={(event) => update(key, "end", event.target.value)}>
            {endTimes.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <button className="button small icon" aria-label="Remove window" type="button" onClick={() => removeWindow(key)}>
          <Trash2 size={17} />
        </button>
      </div>)}
      {rows.length < 28 && <div className="full"><button className="button small" type="button" onClick={addWindow}>
        <Plus size={16} /> Add time window
      </button></div>}
    </ActionForm>
  </Panel>;
}

// Member 2 (Module 1) - Show the saved weekly schedule after saving.
export function AvailabilitySummary({ user, timeZone, onEdit }) {
  const availability = [...(user.availability ?? [])].sort((a, b) =>
    days.indexOf(a.day) - days.indexOf(b.day) || a.start.localeCompare(b.start)
  );

  return <Panel title="Saved weekly availability" description={`Collection time slots · ${timeZone}`}
    aside={<button className="button small primary" onClick={onEdit}>Edit availability</button>}>
    {availability.length ? <ul className="data-list">
      {availability.map(({ day, start, end }, index) => <li className="row between" key={index}>
        <strong>{dayNames[day]}</strong>
        <span>{start} – {end}</span>
      </li>)}
    </ul> : <Empty>No working days or time windows have been set.</Empty>}
  </Panel>;
}
