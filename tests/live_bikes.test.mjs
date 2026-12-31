// Bicycles in Unreal's streets (server/live/bikes.mjs; docs/200-play.md): the racks are where they are drawn, riders lock up to
// them, a locked one takes the steal bar, one nobody locked is a theft all the same, and it stands where you leave it.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { loadCity } from "../server/city/http.mjs";
import { placeRacks } from "../server/live/bikes.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { playInUnreal } from "../server/live/serve.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-bikes-")), "district.json");
const BLOCKS = [37.7975, -122.4410, 37.8036, -122.4330], ground = readGround(DEFAULT_GROUND, frameOf(canon.projection));
const at = { ms: Date.UTC(2026, 11, 17, 21, 30) }, sent = [], crimes = [];
const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS, ground }), now: () => at.ms, transit: false, ground });
const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => null, home: () => null,
  send: async (command, args) => { sent.push([command, args]); return { ok: true, ...(command === "break_in" ? { offence: { id: `o${sent.length}`, crime: args.got === "in" ? "theft" : "break_in", severity: 3, alarm: args.got === "alarm" } } : {}) }; } }));
const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
const to = (x, z) => { Object.assign(play.at, { x, z }); Object.assign(live.player, { x, z }); };
play.police.crime = (...a) => crimes.push(a);

test("the racks: on the pavement by a kerb, clear of walls and of each other, two bicycles to each", () => {
  const racks = live.city.racks; assert.ok(racks.length > 35, `${racks.length} racks`);
  for (const r of racks) {
    assert.ok(r.slots.length <= 2, "what is left of its two places"); assert.ok(!live.city.footprintAt(r.x, r.z), `${r.id} is in a building`);
    const k = ground.kerbNear(r.x, r.z, 3); assert.ok(k, `${r.id} has its kerb`);
    for (const s of r.slots) assert.ok(Math.hypot(s.x - r.x, s.z - r.z) < 0.2);
  }
  const one = placeRacks([{ id: "a", p: [0, 0], racks: 3, placement: "sidewalk" }], { fromLonLat: () => [5, 3], ground: { onRoad: (x, z) => z > 0, kerbNear: () => ({ x: 4, z: 0, nx: 0, nz: -1, ax: 1, az: 0 }) } });
  assert.deepEqual(one.map((r) => [r.x, r.z]), [[2.6, -0.95], [5, -0.95], [7.4, -0.95]], "in a row along the kerb");
});

test("bicycles stand locked at them, the same ones each day, and no rider is sent to a place that is taken", async () => {
  const S = live.standing, places = live.city.racks.reduce((n, r) => n + r.slots.length, 0) + S.length; assert.equal(places % 2, 0); assert.ok(S.length > places * 0.25 && S.length < places * 0.55, `${S.length} of ${places}`);
  for (const b of S) for (const r of live.city.racks) for (const s of r.slots) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) > 0.25);
  to(S[0].x + 2, S[0].z); await step(1); assert.ok(live.snapshot().vehicles.some((v) => v.id === S[0].id && v.model === "bike" && v.parked), "told to Unreal");
});

test("a locked one: asked, the bar with its count, then it is yours and ridden off; it stands where you leave it", async () => {
  const v = live.standing[1]; to(v.x + 1, v.z); await step(2); assert.equal(play.bikes.locked(v.id), true);
  assert.equal((await play.act({ act: "bike", id: v.id })).ok, false, "not before the lock is off");
  await play.act({ act: "ask_bike", id: v.id }); let c = play.choices.snapshot(); assert.equal(c.title, "This bicycle is not yours"); assert.deepEqual(c.options.map((o) => o.word), ["Break the lock"]);
  await play.act({ act: "choose", id: "steal" }); const b = play.crime.snapshot().bar; assert.equal(b.count, 3); assert.equal(b.lead_s, 3); assert.equal(b.end, "The lock holds");
  await step(Math.ceil((b.cross_s + b.lead_s) * 10)); assert.ok((await play.act({ act: "bar", n: b.n, holds: b.stripes })).won); await step(25);
  assert.deepEqual([play.crime.open.kind, play.crime.open.id], ["cycle", v.id]); assert.equal(crimes.length, 1); assert.equal(crimes[0][2].alarm, false, "no alarm on a bicycle");
  assert.ok((await play.act({ act: "bike", id: v.id })).ok); await step(2);
  assert.equal(play.snapshot().bike.id, v.id); assert.ok(!live.snapshot().vehicles.some((q) => q.id === v.id), "not at the rack as well");
  to(v.x + 40, v.z + 5); await play.act({ act: "bike_off", x: v.x + 41, z: v.z + 5, yaw: -90 }); await step(1);
  const s = live.snapshot().vehicles.find((q) => q.id === v.id); assert.ok(s?.parked, "left standing"); assert.ok(Math.abs(s.x - v.x - 41) < 0.02); assert.ok(Math.abs(s.yaw) < 0.01, "facing north");
  assert.equal(play.snapshot().bike, null); assert.equal(sent.filter(([k]) => k === "break_in").length, 1);
  // (Got back on without a word.)
  await play.act({ act: "ask_bike", id: v.id }); assert.equal(play.choices.open, false); assert.ok((await play.act({ act: "bike", id: v.id })).ok);
  play.hold = "arrest"; play.bikes.step(); play.hold = null; assert.equal(play.bikes.on, null, "off it in their hands");
});

test("one that nobody locked is taken at once, and is as much a theft", async () => {
  const v = { ...live.standing[2], id: "bike:by-a-door", locked: false }; live.standing.push(v);
  to(v.x + 1, v.z); await step(2); await play.act({ act: "ask_bike", id: v.id }); assert.deepEqual(play.choices.snapshot().options.map((o) => o.word), ["Take it"]);
  const n = crimes.length; await play.act({ act: "choose", id: "steal" }); assert.equal(play.crime.bar, null); assert.equal(crimes.length, n + 1); assert.equal(play.crime.open.kind, "cycle");
});

test("the world's own word for it: theft, not the theft of a car", async () => {
  const { installBreakIn } = await import("../docs/city/break-in.mjs"); class W { constructor() { this.R = R; } player() { return { id: "me" }; } offence(p, crime) { return { id: "o", crime, severity: 3 }; } log() {} }
  installBreakIn(W, Error); const w = new W();
  assert.equal(w.cmd_break_in("me", { got: "in", what: { kind: "cycle", id: "b" } }).offence.crime, "theft"); assert.equal(w.cmd_break_in("me", { got: "in", what: { kind: "car", id: "c" } }).offence.crime, "car_theft");
});
test("Unreal is told which one is under you", () => { const s = play.snapshot(); assert.ok("bike" in playInUnreal(s)); assert.ok(readFileSync(new URL("../tools/unreal/bundle_helper.mjs", import.meta.url), "utf8").includes("docs/bike-racks.json"), "and the packed game has the racks"); });
