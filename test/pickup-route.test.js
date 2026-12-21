import assert from "node:assert/strict";
import test from "node:test";
import { getPickupRoute, routeSchema } from "../backend/features/pickups/pickups.js";

const origin = { lat: 23.7265, lng: 90.3978 };
const destination = { lat: 23.8103, lng: 90.4125 };
const collector = { _id: "collector", role: "collector", status: "active" };

function fixture() {
  const pickup = { _id: "pickup", collectorId: collector._id, status: "accepted", point: destination };
  const db = { collection: () => ({
    findOne: async ({ _id, collectorId }) => {
      if (_id === pickup._id && collectorId === pickup.collectorId) return pickup;
      return null;
    },
  }) };
  const route = (user = collector, start = origin) => getPickupRoute(db, user, pickup._id, start);
  return { pickup, route };
}

test("routes use the saved pickup point and preserve distance, duration and steps", async (t) => {
  const previous = process.env.OPENROUTESERVICE_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENROUTESERVICE_API_KEY;
    else process.env.OPENROUTESERVICE_API_KEY = previous;
  });
  delete process.env.OPENROUTESERVICE_API_KEY;
  const { route } = fixture();
  await assert.rejects(() => route(), { status: 503 });
  process.env.OPENROUTESERVICE_API_KEY = "fixture-key";
  const startPosition = [origin.lng, origin.lat];
  const pickupPosition = [destination.lng, destination.lat];
  const geocoder = { features: [{ geometry: { coordinates: startPosition } }] };
  const providerRoute = { features: [{
    geometry: { coordinates: [startPosition, pickupPosition] },
    properties: {
      summary: { distance: 12300, duration: 1840 },
      segments: [{ steps: [{ instruction: "Turn left", distance: 120 }] }],
    },
  }] };
  let answer = () => Response.json(providerRoute);
  let addressResponse = geocoder;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    requests.push({ url: new URL(input), options });
    if (requests.at(-1).url.pathname === "/pelias/v1/search") return Response.json(addressResponse);
    return answer();
  });

  const expected = {
    distanceMeters: 12300, durationSeconds: 1840, path: [[origin.lat, origin.lng], [destination.lat, destination.lng]],
    steps: [{ instruction: "Turn left", distanceMeters: 120 }],
  };
  assert.deepEqual(await route(), expected);
  assert.deepEqual(await route(collector, "Test Address, Dhaka"), expected);
  assert.equal(requests[1].url.origin, "https://api.heigit.org");
  assert.equal(requests[1].url.searchParams.get("text"), "Test Address, Dhaka");
  for (const { url, options } of [requests[0], requests[2]]) {
    assert.equal(url.href, "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson");
    assert.equal(options.headers.Authorization, "fixture-key");
    assert.deepEqual(JSON.parse(options.body), { coordinates: [startPosition, pickupPosition], instructions: true });
  }

  addressResponse = { features: [] };
  await assert.rejects(() => route(collector, "Unknown Address"), { status: 404, message: /Starting address not found/ });
  addressResponse = { features: [{ ...geocoder.features[0], properties: { match_type: "fallback" } }] };
  const requestCount = requests.length;
  await assert.rejects(() => route(collector, "Ambiguous Address"), { status: 404, message: /Starting address not found/ });
  assert.equal(requests.length, requestCount + 1);
  answer = () => Response.json({ features: [{ ...providerRoute.features[0],
    properties: { summary: providerRoute.features[0].properties.summary },
  }] });
  assert.deepEqual((await route()).steps, []);
  answer = () => new Response("No route", { status: 404 });
  await assert.rejects(() => route(), { status: 404, message: /No driving route/ });
  answer = () => new Response("Unavailable", { status: 503 });
  await assert.rejects(() => route(), { status: 502 });
  answer = () => new Response("Invalid JSON");
  await assert.rejects(() => route(), { status: 502 });
  answer = () => { throw new Error("Network timeout"); };
  await assert.rejects(() => route(), { status: 502 });
});

test("route access requires an approved assigned collector, an accepted pickup, and a valid point", async (t) => {
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected provider call"); });
  const { pickup, route } = fixture();
  await assert.rejects(() => route({ ...collector, role: "customer" }), { status: 403 });
  await assert.rejects(() => route({ ...collector, status: "pending" }), { status: 403 });
  await assert.rejects(() => route({ ...collector, _id: "other-collector" }), { status: 404 });
  pickup.status = "assigned";
  await assert.rejects(() => route(), { status: 409, message: /Accept the pickup/ });
  pickup.status = "accepted";
  for (const invalid of [null, { lat: 91, lng: 90 }]) {
    pickup.point = invalid;
    await assert.rejects(() => route(), { status: 409, message: /no valid location/ });
  }
  assert.equal(provider.mock.callCount(), 0);
  assert.equal(routeSchema.safeParse({ origin: { lat: 0, lng: 0 } }).success, true);
  assert.equal(routeSchema.safeParse({ origin: { lat: 23, lng: 181 } }).success, false);
});
