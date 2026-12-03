// The trade's day (fleet.mjs City.supplyWeightsOf, routines.mjs fitShift): delivery drivers call
// most at the places that take in the most -- restaurants, cafés, grocers -- and a shop's crew
// works the hours it keeps (tests/city_routines.test.mjs has the shifts themselves).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { City } from "../docs/city/fleet.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));

test("a delivery is to a restaurant, a café or a grocer three times as often as to a clothes shop", () => {
  const fake = { R };
  const places = [["shop:italian"], ["shop:cafe"], ["shop:grocery"], ["shop:clothing"], ["use:residential"]].map((k, i) => ({ id: `p${i}`, keys: new Set(k) }));
  const cum = City.prototype.supplyWeightsOf.call(fake, "net", places);
  const w = [...cum].map((x, i) => x - (i ? cum[i - 1] : 0));
  assert.equal(w[0], 3); assert.equal(w[1], 3); assert.equal(w[2], 3); assert.equal(w[3], 1);
  assert.ok(w[4] > 0 && w[4] < 1, "a home now and then (a parcel)");
  // Kept for the network until its places change.
  assert.equal(City.prototype.supplyWeightsOf.call(fake, "net", places), cum);
});
