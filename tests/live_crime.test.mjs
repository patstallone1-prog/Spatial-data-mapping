// Crime in Unreal, as the sidecar runs it (server/live/play-crime.mjs).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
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
    const b = c.play.snapshot().crime.bar; assert.equal(b.left, 3 - i); seen.push(JSON.stringify(b.stripes));
    await c.step(Math.ceil((b.cross_s + b.lead_s) * 10)); await c.play.act({ act: "bar", n: b.n, holds: [] }); await c.step(19);
  }
  assert.equal(new Set(seen).size, 3); await c.step(3);
  assert.equal(c.sent.find(([k]) => k === "break_in")[1].got, "alarm"); assert.equal(c.play.snapshot().crime.open, null);
});
test("a bar nobody answers is put away", async () => {
  const c = city(), v = await atCar(c); await c.play.act({ act: "break_in", kind: "car", id: v.id }); await c.step(130); assert.equal(c.play.snapshot().crime.bar, null); assert.equal(c.sent.length, 0);
});
