"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import markerAsset from "leaflet/dist/images/marker-icon.png";
import { api, Field } from "./ui.jsx";

const dhaka = [23.8103, 90.4125];
let markerUrl = markerAsset;
if (typeof markerAsset !== "string") markerUrl = markerAsset.src;

function pointFromMap(position) {
  const { lat, lng } = position.wrap();
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

export function isMapPoint(point) {
  const { lat, lng } = point ?? {};
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is unavailable."));
      return;
    }
    function onLocation({ coords }) {
      const lat = Number(coords.latitude.toFixed(6));
      const lng = Number(coords.longitude.toFixed(6));
      resolve({ lat, lng });
    }

    function onLocationError({ code }) {
      let message = "Unable to access your current location.";
      if (code === 1) message = "Location permission was denied.";
      reject(new Error(message));
    }

    navigator.geolocation.getCurrentPosition(onLocation, onLocationError, { timeout: 10000 });
  });
}

// Shared by Members 1 and 2 - Leaflet map
// Use the same map for pickup locations and collector routes.
export function PickupMap({ point, onSelect, routePath, origin, onSelectOrigin }) {
  const container = useRef(null);
  const [layers, setLayers] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let map;
    let observer;
    async function setup() {
      // Load Leaflet after the map element is ready.
      const { map: createMap, tileLayer, circleMarker, marker: createMarker, icon, polyline } = await import("leaflet");
      if (cancelled) return;
      const element = container.current;
      map = createMap(element).setView(dhaka, 12);
      let tileFailed = false;
      const tiles = tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      });
      tiles.on("loading", () => { tileFailed = false; });
      tiles.on("tileerror", () => {
        tileFailed = true;
        setError("Some map tiles could not load.");
      });
      tiles.on("load", () => { if (!tileFailed) setError(""); }).addTo(map);
      observer = new ResizeObserver(() => {
        if (element.clientWidth && element.clientHeight) map.invalidateSize({ pan: false });
      });
      observer.observe(element);
      // Use a draggable pin for the customer and a fixed green marker for the collector.
      let marker;
      if (onSelect) {
        marker = createMarker(dhaka, {
          draggable: true, autoPan: true, alt: "Pickup location marker",
          icon: icon({ iconUrl: markerUrl, iconSize: [25, 41], iconAnchor: [12, 41] }),
        });
      } else {
        marker = circleMarker(dhaka, {
          radius: 8, color: "white", fillColor: "#226345", fillOpacity: 1, weight: 2, interactive: false,
        });
      }
      if (onSelect) {
        map.on("click", ({ latlng }) => onSelect(pointFromMap(latlng)));
        marker.on("dragend", () => onSelect(pointFromMap(marker.getLatLng())));
      }
      const route = polyline([], { color: "#226345", weight: 5, interactive: false }).addTo(map);
      const routeStart = circleMarker(dhaka, {
        radius: 7, color: "white", fillColor: "#24558c", fillOpacity: 1, weight: 2, interactive: false,
      });
      setLayers({ map, marker, route, routeStart });
    }
    setup().catch(() => { if (!cancelled) setError("The map could not load."); });
    // Remove the map and observer when the component closes.
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
    };
  }, [onSelect]);

  const lat = point?.lat;
  const lng = point?.lng;
  const originLat = origin?.lat;
  const originLng = origin?.lng;

  // Listen for clicks when the collector is selecting a starting point.
  useEffect(() => {
    if (!layers || !onSelectOrigin) return;
    const { map } = layers;
    const chooseOrigin = ({ latlng }) => onSelectOrigin(pointFromMap(latlng));
    map.on("click", chooseOrigin);
    return () => { map.off("click", chooseOrigin); };
  }, [layers, onSelectOrigin]);

  // Move the pickup marker when the selected coordinates change.
  useEffect(() => {
    if (!layers) return;
    const { map, marker } = layers;
    if (!isMapPoint({ lat, lng })) {
      marker.remove();
      return;
    }
    marker.setLatLng([lat, lng]).addTo(map);
    map.panTo([lat, lng]);
  }, [layers, lat, lng]);

  // Draw the route and zoom the map to fit it.
  useEffect(() => {
    if (!layers) return;
    const { map, route, routeStart } = layers;
    let selectedOrigin = null;
    if (isMapPoint({ lat: originLat, lng: originLng })) selectedOrigin = [originLat, originLng];
    const start = selectedOrigin ?? routePath?.[0];
    route.setLatLngs(routePath || []);
    if (start) routeStart.setLatLng(start).addTo(map);
    else routeStart.remove();
    if (!routePath?.length) return;

    const bounds = route.getBounds();
    if (isMapPoint({ lat, lng })) bounds.extend([lat, lng]);
    if (selectedOrigin) bounds.extend(selectedOrigin);
    map.fitBounds(bounds, { padding: [20, 20], maxZoom: 17 });
  }, [layers, lat, lng, originLat, originLng, routePath]);

  let mapLabel = "Pickup location map";
  if (onSelectOrigin) {
    mapLabel = "Select a starting point on the map";
  } else if (onSelect) {
    mapLabel = "Select a pickup point on the map";
  }
  return <div className="map-frame">
    {error && <p className="message error" role="alert">{error}
      {onSelect && " You can still enter coordinates below."}
      {onSelectOrigin && " You can still use a starting address or coordinates."}
    </p>}
    <div ref={container} className="map-canvas" aria-label={mapLabel} />
  </div>;
}

// Member 1 (Module 2) - Pickup location using Leaflet
// Send the chosen coordinates and address back to the pickup form.
export function LocationPicker({ address, onAddressChange, confirmed, onConfirm }) {
  const [point, setPoint] = useState({ lat: "", lng: "" });
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const [lookup, setLookup] = useState(null);
  // Ignore old location results if the user has already moved the pin.
  const revision = useRef(0);
  const coordinates = { lat: Number(point.lat), lng: Number(point.lng) };
  const hasCoordinates = point.lat !== "" && point.lng !== "";
  let selected = null;
  if (hasCoordinates && isMapPoint(coordinates)) selected = coordinates;

  const selectPoint = useCallback((next) => {
    revision.current++;
    setPoint(next);
    setError("");
    setLookup(null);
    onConfirm(null);
  }, [onConfirm]);

  async function currentLocation() {
    const atStart = revision.current;
    setLocating(true);
    setError("");
    try {
      const next = await locate();
      if (atStart === revision.current) selectPoint(next);
    } catch (failure) {
      if (atStart === revision.current) setError(`${failure.message} Choose a point on the map or enter coordinates.`);
    } finally {
      setLocating(false);
    }
  }

  async function findAddress() {
    const atStart = revision.current;
    setLookup({ pending: true });
    try {
      const result = await api("pickup-address", "POST", selected);
      if (atStart === revision.current) setLookup(result);
    } catch {
      if (atStart === revision.current) setLookup({ unavailable: true });
    }
  }

  function confirmLocation() {
    if (!selected) {
      setError("Select a valid point. Latitude must be between −90 and 90 and longitude between −180 and 180.");
      return;
    }
    const trimmedAddress = address.trim();
    if (trimmedAddress.length < 5 || trimmedAddress.length > 240) {
      setError("Enter a pickup address between 5 and 240 characters.");
      return;
    }
    setError("");
    onConfirm({ point: selected, address: trimmedAddress });
  }

  let locationLabel = "Use my location";
  if (locating) locationLabel = "Finding location…";
  let addressLabel = "Find address from pin";
  if (lookup?.pending) addressLabel = "Looking up address…";
  let addressMessage = "No address was found for this pin.";
  if (lookup?.unavailable) addressMessage = "Address lookup is unavailable.";
  return <div className="location-picker full">
    <div className="row between">
      <span className="row"><MapPin size={18} /> <strong>Pickup point</strong></span>
      <button className="button small" type="button" disabled={locating} onClick={currentLocation}>
        <LocateFixed size={16} /> {locationLabel}
      </button>
    </div>
    <p className="muted">Click the map to choose a pickup point, drag the marker to adjust it, or enter coordinates below.</p>
    <PickupMap point={selected} onSelect={selectPoint} />
    <div className="form-grid">
      <Field label="Latitude"><input type="number" value={point.lat} onChange={(event) => selectPoint({ ...point, lat: event.target.value })} step="any" min="-90" max="90" /></Field>
      <Field label="Longitude"><input type="number" value={point.lng} onChange={(event) => selectPoint({ ...point, lng: event.target.value })} step="any" min="-180" max="180" /></Field>
    </div>
    <div className="row">
      <button className="button small" type="button" disabled={!selected || locating || lookup?.pending} onClick={findAddress}>
        {addressLabel}
      </button>
      <button className="button small primary" type="button" disabled={locating || confirmed} onClick={confirmLocation}>Confirm Location</button>
    </div>
    {lookup?.address && <div className="row">
      <span role="status">Suggested address from OpenRouteService · {lookup.address}</span>
      <button className="button small" type="button" onClick={() => onAddressChange(lookup.address)}>Use suggested address</button>
    </div>}
    {lookup && !lookup.pending && !lookup.address && <p className="muted" role="status">
      {addressMessage} You can enter the pickup address manually.
    </p>}
    {confirmed && <p role="status">Location confirmed · {address.trim()}</p>}
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}
