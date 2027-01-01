// The living city for Unreal (server/live, docs/146-unreal-live-city.md): the page's own people,
// traffic and buses run headless on the game's clock round the Unreal player, from a cached
// district; the city server's economy beside it; the snapshot Unreal draws, in either frame.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { clockOf, fleetTime } from "../docs/city/clock.mjs";
import { loadCity } from "../server/city/http.mjs";
import { AREAS, CACHE_SCHEMA, REGION, boxOf, frameOf, loadDistrict } from "../server/live/district.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { OUTSIDE_M, outsideDoor } from "../server/live/home.mjs";
import { MANIFEST, manifest } from "../server/live/models.mjs";
import { followParent, inUnreal, playerFrom, processAlive, start, yawFromUe, yawToUe } from "../server/live/serve.mjs";
import { LIMITS, LiveCity, SIDECAR_DENSITY, START_LONLAT, paintHex, sidecarRules } from "../server/live/sim.mjs";

const { R, canon } = loadCity();
const DIR = mkdtempSync(join(tmpdir(), "kerbside-live-"));
const CACHE = join(DIR, "district.json");
//: A few blocks round Chestnut and Fillmore: [south, west, north, east].
const BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334];
//: A Thursday at 19:00 UTC (the game's own hour follows from the clock).
const T0 = Date.UTC(2026, 11, 17, 19, 0);
const district = () => loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS });
//: A city stepped ``n`` times a tenth of a second apart from ``t0``: [city, last snapshot].
function run(n = 20, t0 = T0, before = null) {
  let ms = t0;
  const city = new LiveCity({ R, district: district(), now: () => ms });
  before?.(city);
  let snap = null;
  for (let i = 0; i < n; i += 1) { snap = city.step(ms); ms += 100; }
  return [city, snap];
}

test("the district is the page's: its frame, built once and read back from the cache", () => {
  const first = district();
  assert.ok(existsSync(CACHE), "the cache is written");
  const doc = JSON.parse(readFileSync(CACHE, "utf8"));
  assert.equal(doc.schema, CACHE_SCHEMA);
  assert.ok(doc.places.length > 9000, `${doc.places.length} places over City mode's whole area`);
  const again = district();
  assert.equal(first.from, "built"); assert.equal(again.from, "cache");
  assert.deepEqual(again.places.map((p) => p.id), first.places.map((p) => p.id));
  assert.ok(again.places.length > 150 && again.places.length < doc.places.length, `${again.places.length} places in the blocks`);
  assert.ok(again.places.every((p) => p.keys instanceof Set), "keys are Sets again");
  // The page's frame (module 01 xy): the canon's places sit where its projection puts them.
  const F = frameOf(canon.projection);
  for (const p of [...canon.places.values()].slice(0, 50)) {
    const [x, z] = F.fromLonLat(p.lon, p.lat);
    assert.ok(Math.hypot(x - p.x, z - p.z) < 0.01, p.id);
    const [lon, lat] = F.toLonLat(x, z);
    assert.ok(Math.abs(lon - p.lon) < 1e-9 && Math.abs(lat - p.lat) < 1e-9);
  }
  assert.ok(Math.abs(F.mid_lon - -122.41975) < 1e-6 && Math.abs(F.mid_lat - 37.79775) < 1e-6, "the corridor page's middle");
  const box = boxOf("marina", F);
  assert.ok(box.x1 - box.x0 > 1000 && box.z1 - box.z0 > 1000 && AREAS.city);
});

test("the sidecar's rules are the page's with only its density changed", () => {
  const S = sidecarRules(R);
  for (const [k, v] of Object.entries(SIDECAR_DENSITY)) assert.equal(S.density[k], v, k);
  assert.equal(S.density.house_ring_m, R.density.house_ring_m);
  assert.equal(S.routine, R.routine);
  assert.equal(S.neighbourhoods, R.neighbourhoods, "attached data comes along");
  assert.notEqual(R.density.visitors_max, SIDECAR_DENSITY.visitors_max, "the page's own rules untouched");
  // The same through traffic on the street: fewer visitors, more of their trips driven in sight.
  assert.ok(Math.abs(SIDECAR_DENSITY.visitors_max * SIDECAR_DENSITY.through_driven - R.density.visitors_max * R.density.through_driven) < 1);
});

test("a snapshot: the people and the traffic near the player, the game's clock, the page's people", () => {
  const [city, snap] = run(30);
  assert.equal(snap.schema, "kerbside.live/1");
  assert.equal(snap.t, T0 + 2900);
  assert.equal(snap.warming, false);
  // The game's clock (clock.mjs): a day of 72 real minutes, 48 of daylight.
  const tt = fleetTime(clockOf(R), snap.t, R.clock.zone);
  assert.equal(snap.clock.label, tt.label);
  assert.equal(snap.clock.game_ms, Math.round(clockOf(R).game(snap.t)));
  assert.equal(snap.clock.day_minutes + snap.clock.night_minutes, 72);
  assert.ok(snap.people.length > 10, `${snap.people.length} people`);
  assert.ok(snap.vehicles.length > 10, `${snap.vehicles.length} vehicles`);
  assert.ok(snap.people.length <= LIMITS.people && snap.vehicles.length <= LIMITS.vehicles);
  const P = snap.player;
  for (const p of snap.people) {
    for (const k of ["id", "x", "z", "yaw", "speed", "kind", "look"]) assert.ok(k in p, `person ${k}`);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.yaw) <= Math.PI + 1e-3);
    assert.ok(Math.abs(p.x - P.x) <= LIMITS.reach_m && Math.abs(p.z - P.z) <= LIMITS.reach_m);
    assert.ok(["walk", "stand", "sit", "down"].includes(p.kind));
    assert.ok(p.look.seed >= 0 && p.look.seed < 1000 && p.look.height > 0.8);
    // The page's people: the roster seeded with the page's region name.
    if (p.id.startsWith("npc:")) assert.ok(city.roster.people.has(p.id));
  }
  const models = manifest().models;
  for (const v of snap.vehicles) {
    for (const k of ["id", "x", "z", "yaw", "speed", "kind", "model", "lights"]) assert.ok(k in v, `vehicle ${k}`);
    assert.ok(models[v.model], `${v.model} is a model Unreal has`);
    assert.ok(v.paint === null || /^#[0-9a-f]{6}$/.test(v.paint));
  }
  assert.ok(snap.vehicles.some((v) => v.moving), "some traffic moves");
  assert.ok(snap.people.some((p) => p.moving), "some people walk");
  assert.equal(city.roster.seed, REGION);
  // The nearest first, parked and moving alike; the traffic never has more than half the list while parked ones wait (told.mjs).
  const far = (v) => Math.hypot(v.x - P.x, v.z - P.z);
  for (let i = 1; i < snap.vehicles.length; i += 1) assert.ok(far(snap.vehicles[i]) >= far(snap.vehicles[i - 1]) - 0.02, "nearest first");
  if (snap.vehicles.length === LIMITS.vehicles && city.vehicles.filter((v) => v.parked).length > 70) assert.ok(snap.vehicles.filter((v) => v.parked).length >= 70, "parked cars keep their half");
  assert.equal(paintHex("taxi", 0.3), "#f2c018");
});

test("the same start, the same steps: the same street", () => {
  const [, a] = run(25);
  const [, b] = run(25);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("the player's position is the street's focus, and the traffic brakes for them", () => {
  const seen = [];
  const [city] = run(5, T0, (c) => {
    const step = c.drivers.step.bind(c.drivers);
    c.drivers.step = (dt, tsec, cars, people, blockers) => { seen.push(people.find((q) => q.id === "me") || null); return step(dt, tsec, cars, people, blockers); };
  });
  assert.ok(seen.every((q) => q === null), "nobody there until Unreal says where it is");
  const [sx, sz] = frameOf(canon.projection).fromLonLat(START_LONLAT[0], START_LONLAT[1]);
  // Unreal sends its own frame: cm, y south, a yaw in degrees.
  const said = playerFrom({ op: "player", ue: { x: (sx + 30) * 100, y: (sz - 20) * 100, z: 300, yaw: 0, speed: 150 } });
  assert.ok(Math.abs(said.x - (sx + 30)) < 1e-9 && Math.abs(said.z - (sz - 20)) < 1e-9 && said.speed === 1.5);
  assert.ok(Math.abs(said.yaw - -Math.PI / 2) < 1e-9, "Unreal's yaw 0 (east) is the page's -pi/2");
  // (In the water, and what has been done so far: KerbsideAble.cpp Telling, heights in cm.)
  const wet = playerFrom({ op: "player", ue: { x: 0, y: 0, z: 0, yaw: 0, speed: 0, vx: 0, vy: 0, did: { jumps: 2, leaps: 1, climbs: 3, rise: 180 }, how: "dive" }, driving: false }); assert.deepEqual([wet.how, wet.did], ["dive", { jumps: 2, leaps: 1, climbs: 3, rise: 1.8 }]);
  assert.equal(city.setPlayer(wet), true); assert.deepEqual([city.player.how, city.player.did.climbs], ["dive", 3]);
  assert.equal(city.setPlayer(said), true); assert.deepEqual([city.player.how, city.player.did], [null, null]);
  assert.equal(city.setPlayer({ x: Number.NaN, z: 0 }), false);
  const snap = city.step(T0 + 600);
  assert.ok(seen.some((q) => q && q.player && Math.abs(q.x - said.x) < 1e-9), "the drivers see the player in the road");
  assert.ok(Math.abs(snap.player.x - Math.round(said.x * 100) / 100) < 1e-9 && snap.player.said);
});

test("Unreal's frame: centimetres, y south, z up, yaw in degrees", () => {
  assert.ok(Math.abs(yawToUe(0) - -90) < 1e-9, "the page's 0 faces north: Unreal's -90 (-Y)");
  assert.ok(Math.abs(yawToUe(-Math.PI / 2)) < 1e-9, "east is 0");
  for (const y of [-3, -1.2, 0, 0.4, 2.9]) assert.ok(Math.abs(Math.atan2(Math.sin(yawFromUe(yawToUe(y)) - y), Math.cos(yawFromUe(yawToUe(y)) - y))) < 1e-9);
  const snap = { frame: { units: "m" }, player: { x: 1, z: 2, said: true }, people: [{ id: "a", x: 1.5, y: null, z: -2.25, yaw: 0, speed: 1.2 }], vehicles: [{ id: "v", x: -3, y: 4, z: 5, yaw: -Math.PI / 2, speed: 10 }] };
  const ue = inUnreal(snap);
  assert.deepEqual([ue.people[0].x, ue.people[0].y, ue.people[0].z, ue.people[0].yaw, ue.people[0].speed], [150, -225, null, -90, 120]);
  assert.deepEqual([ue.vehicles[0].x, ue.vehicles[0].y, ue.vehicles[0].z, ue.vehicles[0].yaw, ue.vehicles[0].speed], [-300, 500, 400, 0, 1000]);
  assert.deepEqual(ue.player, { said: true, x: 100, y: 200 });
  assert.equal(ue.frame.units, "cm");
});

test("the economy is the city server's: joined near where you stand, paid from the wallet at a real shop", async () => {
  let now = T0;
  const E = new LiveEconomy({ R, canon, state: null, now: () => now });
  assert.deepEqual(await E.wallet(), { joined: false });
  assert.equal((await E.command("status")).ok, false, "not before the city knows where you are");
  const [sx, sz] = frameOf(canon.projection).fromLonLat(START_LONLAT[0], START_LONLAT[1]);
  E.setPosition(sx, sz);
  const status = await E.command("status");
  assert.equal(status.ok, true); assert.equal(status.result.ok, true);
  assert.equal(status.state, undefined, "Unreal is told the result, not the whole view");
  const w = await E.wallet();
  assert.equal(w.joined, true); assert.equal(w.balance, R.start.balance); assert.ok(w.home, "a room near where they stand");
  const shop = E.shopsNear(sx, sz, 120).find((s) => s.items.includes("soda") || s.items.length);
  assert.ok(shop, "a shop of the city's record nearby");
  E.setPosition(shop.x + 2, shop.z);
  now += 30_000;
  const item = shop.items.includes("soda") ? "soda" : shop.items[0];
  const bought = await E.command("buy", { item, place: { id: shop.id } });
  assert.equal(bought.result.ok, true, JSON.stringify(bought.result));
  assert.ok((await E.wallet()).balance < R.start.balance, "paid for");
  // Too far from the last place seen, too soon: the server's guard refuses it.
  E.setPosition(shop.x + 5000, shop.z);
  assert.equal((await E.command("status")).result.ok, false);
});

test("the server: health at once, the snapshot in both frames, commands through the door", async () => {
  const s = await start({ port: 0, cachePath: CACHE, area: BLOCKS, state: join(DIR, "state"), log: () => {} });
  try {
    const base = `http://127.0.0.1:${s.port}`;
    const health = await (await fetch(`${base}/health`)).json();
    assert.equal(health.ok, true);
    // Up within a few seconds: the district from the cache, the first pass a slice a step.
    let live = null;
    for (let i = 0; i < 200 && !(live?.people?.length); i += 1) {
      await new Promise((done) => setTimeout(done, 100));
      const r = await fetch(`${base}/live`);
      if (r.ok) live = await r.json();
    }
    assert.ok(live?.people?.length, "people in the snapshot");
    assert.equal(live.sidecar.district.from, "cache");
    const ue = await (await fetch(`${base}/live?frame=ue`)).json();
    assert.equal(ue.frame.units, "cm");
    assert.ok(Math.abs(ue.player.x - live.player.x * 100) < 1);
    const post = (body) => fetch(`${base}/command`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    const at = { x: ue.player.x + 100, y: ue.player.y, z: 500, yaw: 90, speed: 0 };
    assert.deepEqual((await post({ op: "player", ue: at })).body, { ok: true });
    assert.ok(Math.abs(s.sidecar.city.player.x - at.x / 100) < 1e-9);
    const st = await post({ command: "status" });
    assert.equal(st.status, 200); assert.equal(st.body.result.ok, true);
    const wallet = await post({ op: "wallet" });
    assert.equal(wallet.body.wallet.joined, true);
    assert.equal((await post({ nonsense: true })).status, 400);
    assert.equal((await fetch(`${base}/nowhere`)).status, 404);
    // Its own world and identity, kept beside it and never the online one's.
    assert.ok(existsSync(join(DIR, "state", "identity.json")) && existsSync(join(DIR, "state", "world.json")));
  } finally { s.close(); }
});

test("the models Unreal imports are the page's bodies, and the manifest is up to date", () => {
  const want = manifest(), have = JSON.parse(readFileSync(MANIFEST, "utf8"));
  assert.deepEqual(have, want, "run node server/live/models.mjs");
  for (const [id, m] of Object.entries(want.models)) {
    assert.ok(existsSync(new URL(`../${m.file}`, import.meta.url)), `${id}: ${m.file}`);
    assert.ok(m.dims.length === 3 && m.kinds.length, id);
  }
  for (const kind of ["sedan", "suv", "taxi", "delivery_van", "bus", "economy", "sports", "pickup"]) assert.ok(want.models[want.kinds[kind].fallback_model], kind);
  assert.equal(want.frame.ue_yaw_offset_deg, 90);
});

test("the sidecar stops when Unreal has gone, and never watches nothing", async () => {
  assert.equal(followParent(NaN), null); assert.equal(followParent(0), null); assert.equal(followParent(1), null);
  assert.ok(processAlive(process.pid));
  let there = true, stopped = 0;
  const timer = followParent(4242, { every: 5, alive: () => there, stop: () => { stopped += 1; }, log: () => {} });
  await new Promise((done) => setTimeout(done, 30)); assert.equal(stopped, 0);
  there = false;
  await new Promise((done) => setTimeout(done, 40)); assert.equal(stopped, 1, "once");
  clearInterval(timer);
});

test("whoever walks into you goes round on their feet: nobody slid, put, or walked through you", () => {
  const spun = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let ms = T0, met = null, nearest = 9, slid = 0, hops = 0, spins = 0, seen = 0;
  const city = new LiveCity({ R, district: district(), now: () => ms }), was = new Map();
  let me = { x: city.player.x, z: city.player.z };
  for (let i = 0; i < 420; i += 1) {
    city.setPlayer({ ...me, speed: 0 });
    const snap = city.step(ms); ms += 100;
    if (i > 30 && i % 100 === 40) {
      const w = snap.people.find((p) => p.moving && Math.hypot(p.x - me.x, p.z - me.z) > 6 && Math.hypot(p.x - me.x, p.z - me.z) < 60);
      if (w) { met = w.id; me = { x: w.x - Math.sin(w.yaw) * 5, z: w.z - Math.cos(w.yaw) * 5 }; }
    }
    for (const p of snap.people) {
      const d = Math.hypot(p.x - me.x, p.z - me.z), q = was.get(p.id);
      was.set(p.id, p);
      if (!q || i < 30 || d > 70) continue;
      if (p.id === met) nearest = Math.min(nearest, d);
      const m = Math.hypot(p.x - q.x, p.z - q.z);
      seen += 1;
      if (m > 0.03 && !p.moving) slid += 1;
      if (m > 1) hops += 1;
      if (Math.abs(spun(p.yaw - q.yaw)) > 0.6) spins += 1;
    }
  }
  assert.ok(met && seen > 500, `${seen} steps watched`);
  assert.ok(nearest > 0.45 && nearest < 5, `passed ${nearest.toFixed(2)} m off`);
  assert.equal(slid, 0, "their feet go when they do");
  assert.ok(hops <= seen * 0.002, `${hops} hops in ${seen}`);
  assert.ok(spins <= seen * 0.002, `${spins} turned at once in ${seen}`);
});

test("the lights the lamps show: each crossing's phase for sixteen bearings, as the traffic obeys them", () => {
  const [, snap] = run(3), ues = inUnreal(snap);
  assert.ok(snap.lights.length > 0, "there are signals on Chestnut and Fillmore");
  for (const l of snap.lights) assert.match(l.ways, /^[rag]{16}$/);
  assert.ok(snap.lights.some((l) => l.ways.includes("g") && l.ways.includes("r")), "one street goes while the other waits");
  assert.ok(Math.abs(ues.lights[0].x - snap.lights[0].x * 100) < 1 && Math.abs(ues.lights[0].y - snap.lights[0].z * 100) < 1);
  assert.equal(snap.vehicles.filter((v) => v.model === "bike" && !v.parked).length, 0, "no bicycle rides itself");
});

test("home: right outside the front door, the back to it", () => {
  // A door in a north-facing front: the way in is south (+z); the street is north (-z).
  const at = outsideDoor({ x: 10, z: 20, nx: 0, nz: 1 });
  assert.ok(Math.abs(at.x - 10) < 1e-9 && Math.abs(at.z - (20 - OUTSIDE_M)) < 1e-9);
  assert.ok(Math.abs(-Math.sin(at.yaw)) < 1e-9 && Math.abs(-Math.cos(at.yaw) - -1) < 1e-9, "facing the street");
  assert.equal(outsideDoor(null), null);
  assert.equal(outsideDoor({ x: 1, z: 2 }), null);
});
