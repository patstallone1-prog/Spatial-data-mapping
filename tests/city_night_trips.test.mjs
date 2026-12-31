// The night's traffic (docs/city/fleet.mjs visitorPlan, rules.json traffic.made_by_hour): the visitors go home, and the day is as it was.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { clockOf, fleetTime } from "../docs/city/clock.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), T0 = Date.UTC(2026, 11, 17, 19, 0);
const cachePath = join(mkdtempSync(join(tmpdir(), "kerbside-night-")), "district.json"), area = [37.7990, -122.4392, 37.8026, -122.4334];
//: How many of 400 visitors' cars drive at each of the day's hours by the game's clock, with these rules.
function driving(rules) {
  const city = new LiveCity({ R: rules, district: loadDistrict({ R: rules, canon, cachePath, area }), now: () => T0 }), c = city.city, C = clockOf(rules), hours = new Array(24).fill(0);
  const t = city.fleetAt(T0), people = [...c.roster.visitors.values()].filter((p) => p.kind !== "commuter").slice(0, 400), G = t.toGame || ((m) => m);
  for (const p of people) for (const s of c.visitorPlan(p, t).drives) for (let h = 0; h < 24; h += 1) { const at = (h + 0.5) * 60; if (G(s.t0) <= at && at < G(s.t1)) hours[h] += 1; }
  return { hours, people: people.length, C };
}

test("at two in the morning a twentieth or so of the afternoon drives, and by day as many as ever", () => {
  const now = driving(R), was = driving({ ...R, traffic: { ...R.traffic, made_by_hour: null } }), h = now.hours, day = h[14];
  assert.ok(existsSync(cachePath) && now.people > 100, `${now.people} visitors`);
  assert.ok(h[2] < day * 0.2 && h[3] < day * 0.2, `2 and 3 o'clock: ${h[2]}, ${h[3]} against ${day} at 14`);
  assert.ok(h[23] < day * 0.55, `23 o'clock: ${h[23]} against ${day}`);
  assert.ok(h[2] < was.hours[2] * 0.4, `${h[2]} at 2, ${was.hours[2]} before`);
  for (let k = 8; k <= 17; k += 1) assert.ok(Math.abs(h[k] - was.hours[k]) <= Math.max(4, was.hours[k] * 0.12), `${k} o'clock: ${h[k]}, ${was.hours[k]} before`);
  assert.equal(R.traffic.made_by_hour.length, 24);
});
