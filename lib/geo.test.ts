import { test } from "node:test";
import assert from "node:assert/strict";
import { locationFromHeaders } from "@/lib/geo";

test("en-têtes Vercel décodés", () => {
  const headers = new Headers({ "x-vercel-ip-country": "cd", "x-vercel-ip-country-region": "KN", "x-vercel-ip-city": "Kinshasa%20Gombe" });
  assert.deepEqual(locationFromHeaders(headers), { country: "CD", city: "Kinshasa Gombe" });
});

test("repli Cloudflare, pays inconnu ignoré, local vide", () => {
  assert.equal(locationFromHeaders(new Headers({ "cf-ipcountry": "SN" })).country, "SN");
  assert.deepEqual(locationFromHeaders(new Headers({ "cf-ipcountry": "XX", "x-vercel-ip-city": "Nowhere" })), { country: null, city: null });
  assert.deepEqual(locationFromHeaders(new Headers()), { country: null, city: null });
  assert.equal(locationFromHeaders(new Headers({ "x-vercel-ip-country": "FR", "x-vercel-ip-city": "%E0%A4%A" })).city, null);
});
