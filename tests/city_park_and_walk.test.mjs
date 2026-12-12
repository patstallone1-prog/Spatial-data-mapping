// Parked and walked (docs/119): a resident's car is left where it may legally stand, and its driver
// gets out there and walks to the door -- and walks back to it to drive off. Before, the drive ended
// at the door: the driver went in from the middle of the street.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { cityTime, loadRules } from "../docs/city/core.mjs";
import { City, CAR_WALK_MIN_M, Roster } from "../docs/city/fleet.mjs";
import { Streets, placeFromBuilding } from "../docs/city/people.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const timeAt = (ms) => cityTime(ms, R.clock.zone);
const NOON = Date.UTC(2026, 9, 6, 19, 0);

function district() {
  const ways = [], n = 8, step = 100;
  for (let i = 0; i <= n; i += 1) {
    const along = Array.from({ length: n + 1 }, (_, j) => j * step);
    ways.push({ kind: "street", pts: along.map((v) => [i * step, v]), lanes: 2, oneway: 0, id: `v${i}`, name: `${i} Avenue` });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * step]), lanes: 2, oneway: 0, id: `h${i}`, name: `${i} Street` });
  }
  const streets = new Streets(ways), roster = new Roster(R, { seed: "park" }), out = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
    const k = i * n + j, kind = k % 9 === 0 ? "cafe" : k % 11 === 0 ? "office" : k % 13 === 0 ? "supermarket" : null;
    const pl = placeFromBuilding({ id: `b${k}`, x: i * step + step / 2, z: j * step + step / 2, archetype: kind === "office" ? "office" : "residential", floors: 3, area: 300,
      shops: kind && kind !== "office" ? [{ t: kind, n: "Blue Cup" }] : [], name: `${100 + k} Test Street`, tag: k % 3 ? "apartments" : "house" }, streets, R);
    if (pl) out.push(pl);
  }
  roster.add(out);
  const city = new City(R, roster, streets, { seed: "park", timeAt });
  // The kerb 4 m off each street's middle, all of it legal to park at.
  city.setKerbside({ kerbAt: (x, z, ax, az) => { const fx = x % 100, fz = z % 100; const alongX = Math.min(fz, 100 - fz) < Math.min(fx, 100 - fx); const sx = alongX ? 0 : Math.sign(fx - 50) || 1, sz = alongX ? Math.sign(fz - 50) || 1 : 0;
    return alongX ? { x, z: Math.round(z / 100) * 100 + 4 * -sz, nx: 0, nz: -sz, ax: 1, az: 0 } : { x: Math.round(x / 100) * 100 + 4 * -sx, z, nx: -sx, nz: 0, ax: 0, az: 1 }; }, kerbParking: () => null });
  return { roster, city };
}

const plans = (on) => {
  globalThis.__kerbsideFixes1212 = on;
  const { roster, city } = district();
  const out = [];
  for (const p of roster.people.values()) {
    if (!p.car) continue;
    const plan = city.planOf(p, timeAt(NOON));
    if (plan.drives.some((s) => s.kind === "go" && s.mode === "drive")) out.push({ p, plan, city });
  }
  delete globalThis.__kerbsideFixes1212;
  return out;
};

test("a driver gets out where the car is parked and walks to the door, and walks back to it", () => {
  const drivers = plans(true);
  assert.ok(drivers.length >= 2, `${drivers.length} drivers`);
  let out = 0, back = 0, drives = 0;
  for (const { plan } of drivers) {
    const segs = plan.segs;
    for (let i = 0; i < segs.length; i += 1) {
      const s = segs[i];
      // The day still runs on without a gap or an overlap.
      if (i) assert.ok(Math.abs(segs[i - 1].t1 - s.t0) < 1e-6 || segs[i - 1].t1 <= s.t0, `seg ${i} starts ${s.t0} after ${segs[i - 1].t1}`);
      if (s.kind !== "go" || s.mode !== "drive") continue;
      drives += 1;
      const n = segs[i + 1], pr = segs[i - 1];
      if (n?.fromCar) {
        out += 1;
        assert.equal(n.mode, "walk"); assert.equal(n.t0, s.t1); assert.equal(n.to, s.to);
        const after = segs[i + 2];
        assert.ok(after && after.t0 >= n.t1 - 1e-6, "the stay starts once they are in");
      }
      if (pr?.toCar) { back += 1; assert.equal(pr.mode, "walk"); assert.equal(pr.t1, s.t0); assert.ok(pr.toXZ || pr.carPlace); }
    }
  }
  assert.ok(out >= drives * 0.5, `${out} of ${drives} drives end with a walk from the car`);
  assert.ok(back > 0, `${back} walks back to the car`);
});

test("the walk starts at the car's own legal spot, never at a garage or the door", () => {
  for (const { p, plan, city } of plans(true)) {
    for (const s of plan.segs) {
      if (!s.fromCar) continue;
      // (Found when the walker is first placed, where it was not known when the day was planned.)
      city.carWalkEnds(s);
      if (!s.fromCar) continue;
      const spot = city.spotOf(city.roster.vehicles.get(p.car), s.to);
      assert.ok(spot && !spot.garage, "a kerb or lot spot");
      assert.deepEqual(s.fromXZ, [spot.x, spot.z]);
      const P = city.roster.places.get(s.to), D = P.door || P.front || P;
      assert.ok(Math.hypot(spot.x - D.x, spot.z - D.z) >= CAR_WALK_MIN_M);
    }
  }
});

test("the home spot is not taken for every driver when the days are planned, only when the walker is placed", () => {
  for (const { p, plan, city } of plans(true)) {
    const v = city.roster.vehicles.get(p.car);
    const home = plan.segs.filter((s) => s.carPlace === p.home);
    if (!home.length) continue;
    assert.ok(!city.spots.has(`${v.id}:${p.home}`), "not found while planning");
    city.carWalkEnds(home[0]);
    assert.ok(city.spots.has(`${v.id}:${p.home}`) && !home[0].carPlace);
    assert.ok(home[0].fromXZ || home[0].toXZ);
    return;
  }
  assert.fail("no driver with a walk to or from a car at home");
});

test("with the switch off the drive ends at the door as before", () => {
  for (const { plan } of plans(false)) assert.ok(!plan.segs.some((s) => s.fromCar || s.toCar));
});
