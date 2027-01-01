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
const start = (area, state = null, more = {}) => new LiveSidecar({ cachePath: CACHE, state, economy: Boolean(state), area, now: () => ms, log: () => {}, ...more }).load();
//: One street in each part that was empty: Gough at Union and up the hill, Broadway, upper Fillmore, Lafayette Park, Ghirardelli, North Point.
const PARTS = { "Gough and Union": [-679, -93], "Pacific and Gough": [-669, 377], Broadway: [-1155, 346], "upper Fillmore": [-1302, 650], "by Lafayette Park": [-601, 566], Ghirardelli: [-365, -907], "North Point": [-132, -886] };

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
  assert.ok(was.wallet.joined && was.wallet.home, JSON.stringify(was.wallet)); const then = was.wallet, home = was.homeSpot(); await was.economy.save?.(); was.hoops?.stop();
  const now = start("built", state); for (let i = 0; i < 5; i += 1) { ms += 100; now.step(); } await now.refreshWallet();
  assert.equal(now.wallet.home, then.home); assert.equal(now.wallet.balance, then.balance); assert.equal(now.wallet.name, then.name); assert.deepEqual(now.homeSpot(), home);
  assert.ok(now.homesListed().every((l) => inSquares(l.x, l.z)), "no home for sale behind the city's wall");
  now.hoops?.stop();
});

test("in each new part people walk and cars drive, on the ground as it is drawn", () => {
  // (No allowance of real time for new routes: with the game's own 15 ms a step a machine five times slower planned a fifth of the cars, 31 December 2026.)
  const side = start("built", null, { planMs: null }), C = side.city, ground = readGround(GROUND_DIR, C.F);
  for (let i = 0; i < 4320 && Math.abs((C.fleetAt(ms).gameMinute / 60) % 24 - 13) > 0.1; i += 1) ms += 1000;   // (One o'clock by the game's clock: at night a street has two people in it.)
  let all = 0, walls = 0;
  const [x0, z0] = PARTS["Gough and Union"]; for (let i = 0; i < 300; i += 1) { ms += 100; C.setPlayer({ x: x0, z: z0, y: null, yaw: 0, speed: 0, driving: false }); side.step(); }   // (Half a minute for the first cars to come.)
  try { for (const [name, [x, z]] of Object.entries(PARTS)) {
    const who = new Set();
    let people = 0, cars = 0, inWall = 0, offRoad = 0, parked = 0, onWalk = 0, known = 0, most = 0;
    for (let i = 0; i < 300 || (cars <= 5 && i < 1200); i += 1) {   // (A quiet street may see no car for a quarter of a minute: watched up to two minutes before it is called empty.)
      ms += 100; C.setPlayer({ x, z, y: null, yaw: 0, speed: 0, driving: false }); const s = side.step(); if (i < 150 || i % 10) continue;
      most = Math.max(most, s.people.length);
      for (const p of s.people) { if (p.indoors || p.inside) continue; people += 1; if (C.city.footprintAt(p.x, p.z)) { inWall += 1; who.add(p.id); } }
      for (const v of s.vehicles) {
        if (Math.hypot(v.x - x, v.z - z) > 200) continue; const on = ground.onRoad(v.x, v.z), moving = Math.abs(v.speed || 0) > 0.5; if (moving) cars += 1; else parked += 1;
        if (on === null) continue; known += 1; if (!on && moving && !v.inStall) offRoad += 1; if (!on && !moving && v.kind !== "bike" && ground.drawn.walkAt(v.x, v.z)) onWalk += 1;   // (A bicycle's rack is on the walk; a lot behind a house is neither; the walk's own ground runs on under the parking lane.)
      }
    }
    console.log(`  ${name}: ${most} people at once, ${inWall}/${people} in a wall, ${cars} sightings of a moving car (${offRoad} off the road), ${parked} parked (${onWalk} on a walk), ground known for ${known}`);
    assert.ok(most >= 3, `${name}: people`); assert.ok(cars > 5 && parked > 20, `${name}: cars`); assert.ok(who.size <= 2 || inWall <= people * 0.04, `${name}: ${who.size} people in a wall`); all += people; walls += inWall;
    assert.ok(known > 500, `${name}: drawn ground`); assert.ok(onWalk <= known * 0.02, `${name}: ${onWalk} parked on a walk`);
    if (known) assert.ok(offRoad <= known * 0.03, `${name}: ${offRoad} driving off the road`);
  } } finally { side.hoops?.stop(); }
  // (A slow walker cuts a house's corner now and then, in the Marina as here: 27 in 6,837 sightings on 30 December, 21 in 3,039 in
  // another run: who is about differs from run to run, so it is a share and not a number of people.)
  assert.ok(walls <= all * 0.015, `${walls} of ${all} in a wall`);
});

test("a game day that is over is let go of, whoever's it was, and today is kept", () => {
  const c = { plans: new Map([["npc:12:0:7", 1], ["npc:12:0:8", 1], ["v9:8", 1]]), _base: new Map([["npc:12:0:7", 1]]), admitted: new Map([["npc:8:0:7:610:55", 1], ["npc:8:0:8:610:55", 1]]), shopBooks: new Map([["55:7", 1], ["55:8", 1]]) };
  assert.equal(forgetDays(c, 8), 4);
  assert.deepEqual([c.plans, c._base, c.admitted, c.shopBooks].map((m) => [...m.keys()]), [["npc:12:0:8", "v9:8"], [], ["npc:8:0:8:610:55"], ["55:8"]]);
});
