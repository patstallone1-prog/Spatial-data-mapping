// Crime in Unreal, as the sidecar runs it (server/live/play-crime.mjs).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { loft } from "../server/live/play-glass.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-crime-")), "district.json");
const BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 19, 0);
export function city({ answer = () => ({}), self = null } = {}) {
  const at = { ms: T0 }, sent = [];
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false });
  live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: async (command, args) => { sent.push([command, args]); return { ok: true, ...answer(command, args) }; } });
  const step = async (n = 1) => { let s = null; for (let i = 0; i < n; i += 1) { s = live.step(at.ms); at.ms += 100; await null; } return s; };
  return { live, at, sent, step, play: live.play };
}
async function atCar(c) { await c.step(3); const v = c.live.vehicles.find((q) => q.parked); assert.ok(v, "a parked car"); Object.assign(c.play.at, { x: v.x + 1.5, z: v.z }); c.live.player.x = v.x + 1.5; c.live.player.z = v.z; return v; }

test("a car: the bar, held right, lets you in and is a theft only the law can see", async () => {
  const c = city({ answer: (k, a) => (k === "break_in" ? { offence: { id: "o1", crime: a.got === "in" ? "car_theft" : "break_in", severity: 4, alarm: a.got === "alarm" } } : {}) }), v = await atCar(c);
  assert.equal((await c.play.act({ act: "break_in", kind: "car", id: v.id })).ok, true);
  let s = c.play.snapshot().crime; assert.equal(s.bar.state, "run");
  assert.equal((await c.play.act({ act: "bar", n: s.bar.n, holds: s.bar.stripes })).ok, false, "too soon");
  await c.step(Math.ceil((s.bar.cross_s + s.bar.lead_s) * 10));
  const r = await c.play.act({ act: "bar", n: s.bar.n, holds: s.bar.stripes }); assert.deepEqual([r.won, r.white, r.black], [true, 100, 100]);
  assert.match(c.play.snapshot().crime.bar.marks.words, /100% on white/);
  await c.step(25); s = c.play.snapshot().crime;
  assert.equal(s.bar, null); assert.equal(s.open.id, v.id);
  assert.equal(c.sent.filter(([k]) => k === "break_in").length, 1);
  await c.play.act({ act: "car", id: v.id }); assert.equal(c.sent.some(([k]) => k === "strike_vehicle"), false, "no window goes");
});
test("three misses: new stripes each time, then the alarm", async () => {
  const c = city({ answer: (k) => (k === "break_in" ? { offence: { id: "o2", crime: "break_in", severity: 3, alarm: true } } : {}) }), v = await atCar(c), seen = [];
  await c.play.act({ act: "break_in", kind: "car", id: v.id });
  for (let i = 0; i < 3; i += 1) {
    // (Counted in, 3, 2, 1, before the first alone.)
    const b = c.play.snapshot().crime.bar; assert.equal(b.left, 3 - i); assert.equal(b.count, i ? 0 : 3); assert.equal(b.lead_s, i ? R.crime.break_in.lead_s : 3); seen.push(JSON.stringify(b.stripes));
    await c.step(Math.ceil((b.cross_s + b.lead_s) * 10)); await c.play.act({ act: "bar", n: b.n, holds: [] }); await c.step(19);
  }
  assert.equal(new Set(seen).size, 3); await c.step(3);
  assert.equal(c.sent.find(([k]) => k === "break_in")[1].got, "alarm"); assert.equal(c.play.snapshot().crime.open, null);
});
test("a bar nobody answers is put away", async () => {
  const c = city(), v = await atCar(c); await c.play.act({ act: "break_in", kind: "car", id: v.id }); await c.step(150); assert.equal(c.play.snapshot().crime.bar, null); assert.equal(c.sent.length, 0);
});
test("a brick picked up by a wall and thrown at a window: broken, booked, and told to Unreal", async () => {
  const { readPanes } = await import("../server/live/panes.mjs"), { crimeInUnreal } = await import("../server/live/serve.mjs");
  const c = city({ answer: (k, a) => (k === "throw" ? { lands: "whole" } : k === "glass" && a.do === "hit" ? { state: a.now.state, offence: { id: "o9", crime: "vandalism", severity: 2, alarm: false } } : {}), self: { id: "me", account: "a", hands: "brick", inventory: { brick: 1 }, vitals: { strength: 50, health: 100 } } });
  await c.step(2); const G = c.play.crime.glass;
  G.panes = readPanes(null, { schema: "kerbside.panes/1", fields: ["x", "y", "z", "nx", "nz", "w", "h", "sill", "gap", "floor"], panes: [[c.play.at.x, c.play.at.y + 1.7, c.play.at.z - 3, 0, 1, 1.1, 1.4, 1, null, c.play.at.y + 0.5]] });
  c.play.people = []; c.play.at.yaw = 0;
  const r = await c.play.act({ act: "throw", charge: 1, pitch: 0.12 }); assert.equal(r.hit, "glass", JSON.stringify(r)); assert.ok(r.joules > 100);
  const s = c.play.snapshot().crime; assert.equal(s.glass.length, 1); assert.equal(s.glass[0].state, "broken"); assert.equal(s.glass[0].way, true); assert.equal(s.throws[0].item, "brick");
  const u = crimeInUnreal(s); assert.equal(u.glass[0].yaw, 90, "out of it is south: Unreal's +y"); assert.equal(u.glass[0].w, 110); assert.equal(u.glass[0].hole.length, 4);
  assert.deepEqual(c.sent.map(([k]) => k), ["throw", "glass"]);
  assert.equal((await c.play.act({ act: "glass", do: "clear", id: s.glass[0].id })).ok, true); assert.equal(c.play.snapshot().crime.glass[0].ragged, 0);
});
test("loose bricks lie by walls, never in one, and a click takes one", async () => {
  const c = city({ self: { id: "me", account: "a", hands: null, inventory: {}, vitals: { strength: 50, health: 100 } } }); await c.step(2); const G = c.play.crime.glass; let n = 0, b = null;
  for (const pl of [...c.live.roster.places.values()].slice(0, 200)) { Object.assign(c.play.at, { x: pl.x, z: pl.z }); G.spots = null; for (const q of G.loose()) { n += 1; b = q; assert.equal(c.live.city.footprintAt(q.x, q.z) ? 1 : 0, 0); } }
  assert.ok(n > 3, `${n} bricks`); Object.assign(c.play.at, { x: b.x, z: b.z }); assert.equal((await c.play.act({ act: "pick_up", id: b.id })).ok, true); assert.equal(c.play.snapshot().crime.hand, "brick"); assert.ok(!G.loose().some((q) => q.id === b.id));
});
test("thrown at what is looked at, the arc comes down on it", () => {
  const from = { x: 0, y: 1.6, z: 0 }, to = { x: 4, y: 2, z: 0 }, v = 7.8, up = loft(from, to, v), t = 4 / (Math.cos(up) * v); assert.ok(Math.abs(1.6 + Math.sin(up) * v * t - 9.81 / 2 * t * t - 2) < 0.01); assert.equal(loft(from, { x: 90, y: 0, z: 0 }, v), Math.PI / 4);
});
