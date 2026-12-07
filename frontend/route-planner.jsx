"use client";

import { useState } from "react";
import { Navigation } from "lucide-react";
import { isMapPoint, locate, PickupMap } from "./map.jsx";
import { api, Field, Select } from "./ui.jsx";

export default function RoutePlanner({ pickup }) {
  const [route, setRoute] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [originType, setOriginType] = useState("address");
  const [lastRequest, setLastRequest] = useState(null);
  const hasDestination = isMapPoint(pickup.point);

  async function load(request) {
    setBusy(true);
    setError("");
    setRoute(null);
    setLastRequest(request);
    let locating = request.current;
    try {
      const origin = request.current ? await locate() : request.origin;
      locating = false;
      setRoute(await api(`pickups/${pickup._id}/route`, "POST", { origin }));
    } catch (failure) {
      setError(locating
        ? `${failure.message} You can enter a starting address or coordinates.`
        : failure.message);
    } finally {
      setBusy(false);
    }
  }

  function submitOrigin(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (originType === "address") {
      const origin = fields.get("origin").trim();
      if (origin.length < 5) {
        setError("Enter a starting address with at least 5 characters.");
        return;
      }
      load({ origin });
      return;
    }
    const lat = fields.get("latitude");
    const lng = fields.get("longitude");
    const origin = { lat: Number(lat), lng: Number(lng) };
    if (!lat || !lng || !isMapPoint(origin)) {
      setError("Enter a latitude between −90 and 90 and a longitude between −180 and 180.");
      return;
    }
    load({ origin });
  }

  return <div className="card-subsection stack">
    <h4>Driving route</h4>
    {hasDestination ? <>
      <PickupMap point={pickup.point} routePath={route?.path} />
      <form className="stack" onSubmit={submitOrigin}>
        <div className="row">
          <Field label="Starting point">
            <Select value={originType} disabled={busy} onChange={(event) => { setOriginType(event.target.value); setError(""); }}>
              <option value="address">Address</option>
              <option value="coordinates">Coordinates</option>
            </Select>
          </Field>
          {originType === "address"
            ? <Field label="Starting address"><input name="origin" required minLength={5} maxLength={240} /></Field>
            : <>
              <Field label="Starting latitude"><input name="latitude" type="number" required min="-90" max="90" step="any" /></Field>
              <Field label="Starting longitude"><input name="longitude" type="number" required min="-180" max="180" step="any" /></Field>
            </>}
        </div>
        <div className="row">
          <button className="button small" disabled={busy}><Navigation size={16} /> Get route</button>
          <button type="button" className="button small" disabled={busy} onClick={() => load({ current: true })}>Use current location</button>
          {lastRequest && <button type="button" className="button small" disabled={busy} onClick={() => load(lastRequest)}>Recalculate route</button>}
        </div>
      </form>
    </> : <p className="message error" role="alert">This pickup has no valid location. Ask the dispatcher to verify the pickup point.</p>}
    {busy && <p role="status" className="muted">Calculating route…</p>}
    {route && <>
      <p role="status">{(route.distanceMeters / 1000).toFixed(1)} km · {Math.ceil(route.durationSeconds / 60)} min by car</p>
      <p className="muted">Blue marker · route start. Green marker · pickup point.</p>
      {route.steps.length > 0 && <details open>
        <summary>Turn-by-turn directions</summary>
        <ol className="route-steps">{route.steps.map(({ instruction, distanceMeters }, index) => <li key={index}>
          {instruction}{distanceMeters > 0 && <span className="muted"> · {Math.round(distanceMeters)} m</span>}
        </li>)}</ol>
      </details>}
      <p className="muted">Route by <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">OpenRouteService</a></p>
    </>}
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}
