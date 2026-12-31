// The living city is as large as what is built in Unreal (server/live/squares.mjs): until 30 December 2026 it was the
// Marina's box, and from Fillmore Street eastward and up the hill nobody lived, parked, sold or let anything.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { boxOf, loadDistrict } from "../server/live/district.mjs";
import { GROUND_DIR, readGround } from "../server/live/ground.mjs";
import { LiveSidecar } from "../server/live/serve.mjs";
import { forgetDays } from "../server/live/sim.mjs";
import { BUILT, inSquares, roundSquares } from "../server/live/squares.mjs";
import { loadCity } from "../server/city/http.mjs";

const HERE = mkdtempSync(join(tmpdir(), "kerbside-built-")), CACHE = join(HERE, "district.json");
let ms = Date.UTC(2026, 11, 17, 21);
const start = (area, state = null) => new LiveSidecar({ cachePath: CACHE, state, economy: Boolean(state), area, now: () => ms, log: () => {} }).load();
//: One place in each part that was empty: Fillmore and Union, Pacific Heights, Lafayette Park, Ghirardelli, Russian Hill's foot.
const PARTS = { "Fillmore and Union": [-1040, 60], "Pacific Heights": [-880, 420], "by Lafayette Park": [-640, 600], Ghirardelli: [-330, -880], "Van Ness and Bay": [-640, -760] };

test("every built square has its people's places, and the Marina keeps all of its own", () => {
  const { R, canon } = loadCity(), marina = loadDistrict({ R, canon, cachePath: CACHE, area: "marina" }), built = loadDistrict({ R, canon, cachePath: CACHE, area: "built" });
  const ids = new Set(built.places.map((p) => String(p.id)));
  assert.deepEqual(marina.places.filter((p) => !ids.has(String(p.id))), [], "a home, a job or a case kept in a save is still there");
  const by = {}; for (const p of built.places) { const k = `${Math.floor(p.x / 250)}:${Math.floor(p.z / 250)}`; by[k] = (by[k] || 0) + 1; }
  assert.deepEqual([...BUILT].filter((k) => !by[k] && Number(k.split(":")[1]) > -5), [], "no built square without a place, but for the piers and the water");
  const m = boxOf("marina", built.frame);
  assert.ok(built.places.every((p) => inSquares(p.x, p.z) || (p.x >= m.x0 && p.x <= m.x1 && p.z >= m.z0 && p.z <= m.z1)), "and nobody lives where nothing is built");
  const box = roundSquares(); assert.ok(box.x0 < -2400 && box.x1 > 240 && box.z0 < -1490 && box.z1 > 990);
});

test("the record of places takes in the rest, and the Marina's homes on the market stay as they were", () => {
  const { R, canon } = loadCity(), plain = loadCity().canon, before = plain.listings(3), n = canon.places.size;
  const more = canon.extend(loadDistrict({ R, canon, cachePath: CACHE, area: "built" }).places), after = canon.listings(3);
  assert.ok(more > 1000 && canon.places.size === n + more);
  for (const [id, l] of before) assert.deepEqual(after.get(id), l);
  assert.ok(after.size > before.size); assert.equal(canon.extend([{ id: "x", x: NaN, z: 0 }]), 0);
  assert.equal(plain.places.size, n, "only the helper's own copy");
});

test("a save from the Marina's days opens in the larger city: the same home, money and name", async () => {
  const state = join(HERE, "state"), was = start("marina", state); was.city.setPlayer({ x: -1470, z: -280, y: null, yaw: 0, speed: 0, driving: false });
  for (let i = 0; i < 5; i += 1) { ms += 100; was.step(); } await was.refreshWallet();
  assert.ok(was.wallet.joined && was.wallet.home, JSON.stringify(was.wallet)); const then = was.wallet, home = was.homeSpot(); await was.economy.save?.(); await was.close?.();
  const now = start("built", state); for (let i = 0; i < 5; i += 1) { ms += 100; now.step(); } await now.refreshWallet();
  assert.equal(now.wallet.home, then.home); assert.equal(now.wallet.balance, then.balance); assert.equal(now.wallet.name, then.name); assert.deepEqual(now.homeSpot(), home);
  assert.ok(now.homesListed().every((l) => inSquares(l.x, l.z)), "no home for sale behind the city's wall");
  await now.close?.();
});

test("in each new part people walk and cars drive, on the ground as it is drawn", () => {
  const side = start("built"), C = side.city, ground = readGround(GROUND_DIR, C.F);
  for (let i = 0; i < 4320 && Math.abs((C.fleetAt(ms).gameMinute / 60) % 24 - 13) > 0.1; i += 1) ms += 1000;   // (One o'clock by the game's clock: at night a street has two people in it.)
  for (const [name, [x, z]] of Object.entries(PARTS)) {
    let people = 0, cars = 0, inWall = 0, offRoad = 0, parked = 0, onWalk = 0, known = 0, most = 0;
    for (let i = 0; i < 300; i += 1) {
      ms += 100; C.setPlayer({ x, z, y: null, yaw: 0, speed: 0, driving: false }); const s = side.step(); if (i < 150 || i % 10) continue;
      most = Math.max(most, s.people.length);
      for (const p of s.people) { if (p.indoors || p.inside) continue; people += 1; if (C.city.footprintAt(p.x, p.z)) inWall += 1; }
      for (const v of s.vehicles) {
        if (Math.hypot(v.x - x, v.z - z) > 200) continue; const on = ground.onRoad(v.x, v.z), moving = Math.abs(v.speed || 0) > 0.5; if (moving) cars += 1; else parked += 1;
        if (on === null) continue; known += 1; if (!on && moving && !v.inStall) offRoad += 1; if (!on && !moving && !v.inStall && !v.lot) onWalk += 1;
      }
    }
    console.log(`  ${name}: ${most} people at once, ${inWall}/${people} in a wall, ${cars} sightings of a moving car (${offRoad} off the road), ${parked} parked (${onWalk} off the road), ground known for ${known}`);
    assert.ok(most >= 3, `${name}: people`); assert.ok(cars > 5 && parked > 20, `${name}: cars`); assert.ok(inWall <= people * 0.02, `${name}: ${inWall} of ${people} in a wall`);
    if (known) assert.ok(offRoad <= known * 0.03, `${name}: ${offRoad} driving off the road`);
  }
});

test("a game day that is over is let go of, whoever's it was, and today is kept", () => {
  const c = { plans: new Map([["npc:12:0:7", 1], ["npc:12:0:8", 1], ["v9:8", 1]]), _base: new Map([["npc:12:0:7", 1]]), admitted: new Map([["npc:8:0:7:610:55", 1], ["npc:8:0:8:610:55", 1]]), shopBooks: new Map([["55:7", 1], ["55:8", 1]]) };
  assert.equal(forgetDays(c, 8), 4);
  assert.deepEqual([c.plans, c._base, c.admitted, c.shopBooks].map((m) => [...m.keys()]), [["npc:12:0:8", "v9:8"], [], ["npc:8:0:8:610:55"], ["55:8"]]);
});
