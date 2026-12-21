"use client";

import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, addRowKeys, changeRow, Empty, Field, Panel, pickupSlots, removeRow, Select } from "../../shared/ui.jsx";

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
  const [rows, setRows] = useState(() => addRowKeys(availability));
  // Row keys let React keep the time inputs in the correct row when a window is removed.
  const nextKey = useRef(availability.length);

  function update(key, field, value) {
    setRows((current) => changeRow(current, key, field, value));
  }

  function addWindow() {
    const key = nextKey.current++;
    setRows((current) => [...current, { key, day: "Mon", start: "09:00", end: "17:00" }]);
  }

  function removeWindow(key) {
    setRows((current) => removeRow(current, key));
  }

  async function saveAvailability() {
    const availability = [];
    for (const row of rows) {
      availability.push({ day: row.day, start: row.start, end: row.end });
    }
    const result = await mutate("availability", "PATCH", { availability }, "Availability saved.");
    // Open the saved schedule only after the API accepts the new time windows.
    if (result) onSaved(availability);
  }

  return <Panel title="Weekly availability" description={`Add the time windows you can accept pickups in. Times use ${timeZone}.`}>
    <ActionForm label="Save availability" onSubmit={saveAvailability}>
      {!rows.length && <Empty>No availability has been set.</Empty>}
      {rows.map((row) => <div key={row.key} className="row full repeat-row">
        <Field label="Day">
          <Select value={row.day} onChange={(event) => update(row.key, "day", event.target.value)}>
            {days.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <Field label="From">
          <Select value={row.start} onChange={(event) => update(row.key, "start", event.target.value)}>
            {pickupSlots.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <Field label="Until">
          <Select value={row.end} onChange={(event) => update(row.key, "end", event.target.value)}>
            {endTimes.map((value) => <option key={value}>{value}</option>)}
          </Select>
        </Field>
        <button className="button small icon" aria-label="Remove window" type="button" onClick={() => removeWindow(row.key)}>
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
    {availability.length > 0 && <ul className="data-list">
      {availability.map((window, index) => <li className="row between" key={index}>
        <strong>{dayNames[window.day]}</strong>
        <span>{window.start} – {window.end}</span>
      </li>)}
    </ul>}
    {availability.length === 0 && <Empty>No working days or time windows have been set.</Empty>}
  </Panel>;
}
