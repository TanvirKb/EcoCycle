"use client";

import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { Field } from "./ui.jsx";

const dhaka = [23.8103, 90.4125];

export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is unavailable."));
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      resolve({ lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) });
    }, () => reject(new Error("Unable to access your current location.")), { timeout: 10000 });
  });
}

export function PickupMap({ point, onSelect, routePath }) {
  const container = useRef(null);
  const [layers, setLayers] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let map;
    async function setup() {
      const { map: createMap, tileLayer, circleMarker, polyline } = await import("leaflet");
      if (cancelled) return;
      map = createMap(container.current).setView(dhaka, 12);
      tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(map);
      if (onSelect) {
        map.on("click", (event) => {
          const { lat, lng } = event.latlng.wrap();
          onSelect({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
        });
      }
      const marker = circleMarker(dhaka, {
        radius: 8, color: "white", fillColor: "#226345", fillOpacity: 1, weight: 2, interactive: false,
      });
      const route = polyline([], { color: "#226345", weight: 5, interactive: false }).addTo(map);
      setLayers({ map, marker, route });
    }
    setup().catch(() => { if (!cancelled) setError("The map could not load."); });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [onSelect]);

  const lat = point?.lat;
  const lng = point?.lng;
  useEffect(() => {
    if (!layers) return;
    const { map, marker, route } = layers;
    const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (hasPoint) marker.setLatLng([lat, lng]).addTo(map);
    else marker.remove();
    route.setLatLngs(routePath || []);
    if (routePath?.length) map.fitBounds(route.getBounds(), { padding: [20, 20], maxZoom: 17 });
    else if (hasPoint) map.panTo([lat, lng]);
  }, [layers, lat, lng, routePath]);

  return <div className="map-frame">
    {error && <p className="message error" role="alert">{error}</p>}
    <div ref={container} className="map-canvas" aria-label={onSelect ? "Select a pickup point on the map" : "Pickup location map"} />
  </div>;
}

export function LocationPicker({ point, setPoint }) {
  const [error, setError] = useState("");
  const selected = point.lat !== "" && point.lng !== "" ? { lat: Number(point.lat), lng: Number(point.lng) } : null;
  async function currentLocation() {
    try {
      setPoint(await locate());
      setError("");
    } catch (failure) {
      setError(failure.message);
    }
  }
  return <div className="location-picker full">
    <div className="row between">
      <span className="row"><MapPin size={18} /> <strong>Pickup point</strong></span>
      <button className="button small" type="button" onClick={currentLocation}><LocateFixed size={16} /> Use my location</button>
    </div>
    <p className="muted">Click the map to pin the pickup location.</p>
    <PickupMap point={selected} onSelect={setPoint} />
    <div className="form-grid">
      <Field label="Latitude"><input type="number" value={point.lat} onChange={(event) => setPoint({ ...point, lat: event.target.value })} step="any" min="-90" max="90" required /></Field>
      <Field label="Longitude"><input type="number" value={point.lng} onChange={(event) => setPoint({ ...point, lng: event.target.value })} step="any" min="-180" max="180" required /></Field>
    </div>
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}
