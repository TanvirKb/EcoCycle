"use client";

import { useCallback, useState } from "react";
import { Navigation } from "lucide-react";
import { isMapPoint, locate, PickupMap } from "../../shared/map.jsx";
import { api, Field, Select } from "../../shared/ui.jsx";

// Member 2 (Module 2) - Collector routes using OpenRouteService
// Choose the start point and get directions to the customer.
export default function RoutePlanner({ pickup }) {
  const [route, setRoute] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [originType, setOriginType] = useState("address");
  const [mapOrigin, setMapOrigin] = useState(null);
  const [lastRequest, setLastRequest] = useState(null);
  const hasDestination = isMapPoint(pickup.point);
  const choosingMapOrigin = originType === "map";
  let displayedOrigin = null;
  if (route && lastRequest?.fromMap) {
    displayedOrigin = lastRequest.origin;
  } else if (!route && choosingMapOrigin) {
    displayedOrigin = mapOrigin;
  }

  const selectMapOrigin = useCallback((point) => {
    if (!isMapPoint(point)) return;
    setMapOrigin(point);
    setRoute(null);
    setLastRequest(null);
    setError("");
  }, []);

  function changeOriginType(type) {
    setOriginType(type);
    setError("");
    if (type === "map") {
      setRoute(null);
      setLastRequest(null);
    }
  }

  async function load(request) {
    setBusy(true);
    setError("");
    setRoute(null);
    setLastRequest(request);
    // Show a different message if location permission fails.
    let locating = request.current;
    try {
      let origin = request.origin;
      if (request.current) origin = await locate();
      locating = false;
      const result = await api(`pickups/${pickup._id}/route`, "POST", { origin });
      setRoute(result);
    } catch (failure) {
      if (locating) {
        setError(`${failure.message} You can choose a starting point on the map or enter an address or coordinates.`);
      } else {
        setError(failure.message);
      }
    } finally {
      setBusy(false);
    }
  }

  function submitOrigin(event) {
    event.preventDefault();
    if (choosingMapOrigin) {
      if (!mapOrigin) {
        setError("Click the map to choose a starting point.");
        return;
      }
      load({ origin: mapOrigin, fromMap: true });
      return;
    }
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

  let selectOrigin;
  if (choosingMapOrigin && !busy) selectOrigin = selectMapOrigin;
  let mapMessage = "Click the map above to place a blue starting pin. The green marker is the pickup point.";
  if (mapOrigin) mapMessage = `Starting point · ${mapOrigin.lat}, ${mapOrigin.lng}. Click the map again to change it.`;

  return <div className="card-subsection stack">
    <h4>Driving route</h4>
    {hasDestination && <>
      <PickupMap point={pickup.point} routePath={route?.path} origin={displayedOrigin}
        onSelectOrigin={selectOrigin} />
      <form className="stack" onSubmit={submitOrigin}>
        <div className="row">
          <Field label="Starting point">
            <Select value={originType} disabled={busy} onChange={(event) => changeOriginType(event.target.value)}>
              <option value="address">Address</option>
              <option value="map">Select on map</option>
              <option value="coordinates">Coordinates</option>
            </Select>
          </Field>
          {originType === "address" && <Field label="Starting address"><input name="origin" required minLength={5} maxLength={240} /></Field>}
          {originType === "coordinates" && <>
              <Field label="Starting latitude"><input name="latitude" type="number" required min="-90" max="90" step="any" /></Field>
              <Field label="Starting longitude"><input name="longitude" type="number" required min="-180" max="180" step="any" /></Field>
            </>}
        </div>
        {choosingMapOrigin && <p role="status" className="muted">
          {mapMessage}
        </p>}
        <div className="row">
          <button className="button small" disabled={busy}><Navigation size={16} /> Get route</button>
          <button type="button" className="button small" disabled={busy} onClick={() => load({ current: true })}>Use current location</button>
          {lastRequest && <button type="button" className="button small" disabled={busy} onClick={() => load(lastRequest)}>Recalculate route</button>}
        </div>
      </form>
    </>}
    {!hasDestination && <p className="message error" role="alert">This pickup has no valid location. Ask the dispatcher to verify the pickup point.</p>}
    {busy && <p role="status" className="muted">Calculating route…</p>}
    {route && <>
      <p role="status">{(route.distanceMeters / 1000).toFixed(1)} km · {Math.ceil(route.durationSeconds / 60)} min by car</p>
      <p className="muted">Blue marker · route start. Green marker · pickup point.</p>
      {route.steps.length > 0 && <details open>
        <summary>Turn-by-turn directions</summary>
        <ol className="route-steps">{route.steps.map((step, index) => <li key={index}>
          {step.instruction}{step.distanceMeters > 0 && <span className="muted"> · {Math.round(step.distanceMeters)} m</span>}
        </li>)}</ol>
      </details>}
      <p className="muted">Route by <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">OpenRouteService</a></p>
    </>}
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}
