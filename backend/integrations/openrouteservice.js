import { requireCondition } from "../shared/http.js";
import { jsonPost, serviceRequest } from "./integration-http.js";
import { coordinates } from "../shared/scheduling.js";

const routeService = "OpenRouteService";
const apiHost = "https://api.heigit.org";
// ORS takes longitude first. Leaflet takes latitude first.
const toCoordinates = ({ lat, lng }) => [lng, lat];
const noRoute = "No driving route was found. Try another starting point near a road.";

async function readFeatures(response, invalidMessage = "OpenRouteService returned an invalid response.") {
  const result = await response.json().catch(() => null);
  requireCondition(Array.isArray(result?.features), 502, invalidMessage);
  return result.features;
}

function isPosition(position) {
  return Array.isArray(position) && coordinates.safeParse({ lng: position[0], lat: position[1] }).success;
}

function isNonnegativeNumber(value) {
  return Number.isFinite(value) && value >= 0;
}

// Member 1 (Module 2) - Pickup location using Leaflet
// Get an address from the selected map coordinates.
export async function reversePickupAddress({ lat, lng }) {
  const key = process.env.OPENROUTESERVICE_API_KEY;
  requireCondition(key, 503, "Address lookup is unavailable.");
  const query = new URLSearchParams({
    api_key: key, "point.lat": String(lat), "point.lon": String(lng), size: "1",
  });
  const response = await serviceRequest(`${apiHost}/pelias/v1/reverse?${query}`, {}, routeService);
  const [match] = await readFeatures(response, "Address lookup returned an invalid response.");
  const label = match?.properties?.label;
  const address = typeof label === "string" ? label.trim() : "";
  return { address: address.length >= 5 && address.length <= 240 ? address : null };
}

// Member 2 (Module 2) - Collector routes using OpenRouteService
async function geocode(address, destination, key) {
  const query = new URLSearchParams({
    api_key: key, text: address, size: "1",
    "focus.point.lon": String(destination.lng),
    "focus.point.lat": String(destination.lat),
  });
  const response = await serviceRequest(`${apiHost}/pelias/v1/search?${query}`, {}, routeService);
  const features = await readFeatures(response);
  const [match] = features;
  requireCondition(match && match.properties?.match_type !== "fallback", 404,
    "Starting address not found. Try a more specific address or use your current location.");
  const origin = match.geometry?.coordinates;
  requireCondition(isPosition(origin), 502, "OpenRouteService returned an invalid starting point.");
  return origin.slice(0, 2);
}

export async function computeRoute(origin, destination) {
  const key = process.env.OPENROUTESERVICE_API_KEY?.trim();
  requireCondition(key, 503, "OpenRouteService is not configured.");
  const start = typeof origin === "string" ? await geocode(origin, destination, key) : toCoordinates(origin);
  const response = await serviceRequest(`${apiHost}/openrouteservice/v2/directions/driving-car/geojson`, jsonPost(
    { Authorization: key },
    { coordinates: [start, toCoordinates(destination)], instructions: true },
  ), routeService, noRoute);
  const features = await readFeatures(response);
  requireCondition(features.length, 404, noRoute);
  const route = features[0];
  const summary = route?.properties?.summary;
  const path = route?.geometry?.coordinates;
  requireCondition(isNonnegativeNumber(summary?.distance) && isNonnegativeNumber(summary?.duration)
    && Array.isArray(path) && path.length >= 2 && path.every(isPosition), 502, "OpenRouteService returned an invalid route.");
  const segments = route.properties.segments;
  const steps = Array.isArray(segments) ? segments.flatMap((segment) => Array.isArray(segment?.steps) ? segment.steps : []) : [];
  return {
    distanceMeters: summary.distance,
    durationSeconds: summary.duration,
    path: path.map(([longitude, latitude]) => [latitude, longitude]),
    steps: steps.filter((step) => typeof step?.instruction === "string" && step.instruction.trim())
      .map(({ instruction, distance }) => ({ instruction, distanceMeters: isNonnegativeNumber(distance) ? distance : 0 })),
  };
}
