import assert from "node:assert/strict";
import test from "node:test";
import { reversePickupAddress } from "../backend/integrations/index.js";
import { coordinates } from "../backend/shared/scheduling.js";

const point = { lat: 23.8103, lng: 90.4125 };

test("reverse lookup returns a usable address and tolerates missing or failed results", async (t) => {
  const previous = process.env.OPENROUTESERVICE_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENROUTESERVICE_API_KEY;
    else process.env.OPENROUTESERVICE_API_KEY = previous;
  });
  delete process.env.OPENROUTESERVICE_API_KEY;
  await assert.rejects(() => reversePickupAddress(point), { status: 503 });
  process.env.OPENROUTESERVICE_API_KEY = "test-key";

  let response = Response.json({ features: [{ properties: { label: "  10 Test Road  " } }] });
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.heigit.org");
    assert.equal(url.pathname, "/pelias/v1/reverse");
    assert.equal(url.searchParams.get("point.lat"), String(point.lat));
    assert.equal(url.searchParams.get("point.lon"), String(point.lng));
    assert.equal(url.searchParams.get("size"), "1");
    assert.equal(url.searchParams.get("api_key"), "test-key");
    return response;
  });
  assert.deepEqual(await reversePickupAddress(point), { address: "10 Test Road" });

  response = Response.json({ features: [] });
  assert.deepEqual(await reversePickupAddress(point), { address: null });

  response = new Response("Service unavailable", { status: 503 });
  await assert.rejects(() => reversePickupAddress(point), { status: 502 });

  response = new Response("<html>Invalid provider response</html>");
  await assert.rejects(() => reversePickupAddress(point), { status: 502 });
});

test("pickup coordinate validation accepts zero and rejects blank or out-of-range values", () => {
  assert.equal(coordinates.safeParse({ lat: 0, lng: 0 }).success, true);
  for (const invalid of [{ lat: "", lng: 90 }, { lat: 91, lng: 90 }, { lat: 23, lng: -181 }]) {
    assert.equal(coordinates.safeParse(invalid).success, false);
  }
});
