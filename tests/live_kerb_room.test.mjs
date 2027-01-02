// People who wait to cross stand with room between them (server/live/walkers.mjs): the crowd at a busy corner stood inside
// each other (seen 2026-12-30 at a stop sign on Chestnut Street), because one who stood behind the first of them for five
// seconds squeezed by, and stopped where the others stood.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Walkers } from "../server/live/walkers.mjs";

const PAVE = { length: 80, crossings: [{ s0: 40, s1: 52, node: 1, bearing: 0, signal: true }] };
const at = (w, d) => ({ x: 0, z: -d });
// (waitsAtKerb asks for the crossing's two ends of the real streets' ways: alongRoute.)
PAVE.pts = [[0, 0], [0, -80]]; PAVE.s = [0, 80];
// A pavement 3 m wide up to a crossing, and one after it.
function corner({ red, n = 14, apart = 2.2, from = 6, dt = 0.1, secs = 90, together = false }) {
  const lag = new Map(), held = new Map(), W = new Walkers({ walkEnds: at, holdWalk: (k, s, on) => { held.set(k, on); if (on) lag.set(k, (lag.get(k) || 0) + s); }, lagOf: (k) => lag.get(k) || 0, wallAt: (x) => Math.abs(x) > 1.6, roadAt: (x, z) => z < -40 && z > -52, signalAt: (node, b, t) => (red(t) ? "green" : "red") });
  const all = Array.from({ length: n }, (_, i) => ({ e: { p: { id: `npc:${i}`, pace: 1.2 + 0.03 * (i % 7) } }, walk: { key: `k${i}`, pave: PAVE, d: together ? 38.2 + 0.05 * i : from + 34 - (i + 1) * apart, dir: 1, pace: 1.35 } }));
  let now = 1000, out = [], least = Infinity, jump = 0; const last = new Map(), near = [];
  W.setCars([]);
  for (let t = 0; t < secs; t += dt) {
    now += dt * 1000;
    out = W.step(all.map(({ e, walk }) => ({ e, pos: { ...at(walk, walk.d), yaw: 0, moving: true, speed: 1.35, walk } })), null, { x: 0, z: -40 }, dt, now, t);
    for (const { e, pos } of out) { const was = last.get(e.p.id); if (was) jump = Math.max(jump, Math.hypot(pos.x - was.x, pos.z - was.z) / dt); last.set(e.p.id, { x: pos.x, z: pos.z }); }
    for (const q of all) if (!held.get(q.walk.key)) q.walk.d = Math.min(80, q.walk.d + 1.35 * dt);
    const stood = out.filter(({ pos }) => !pos.moving && -pos.z < 40.2); least = Infinity;
    for (const a of stood) for (const b of stood) if (a.e.p.id < b.e.p.id) least = Math.min(least, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    near.push({ t, least, stood: stood.length });
  }
  return { near, out, jump };
}

test("fourteen who come to a red light stand half a metre apart at least, none inside another", () => {
  const { near, jump } = corner({ red: () => true });
  const end = near.at(-1); assert.ok(end.stood >= 12, `they wait (${end.stood})`);
  const worst = Math.min(...near.filter((q) => q.t > 60).map((q) => q.least));
  assert.ok(worst >= 0.5, `${worst.toFixed(2)} m between the nearest two`);
  assert.ok(jump < 3.2, `nobody is put anywhere (${jump.toFixed(1)} m/s)`);
});

test("and when it turns green they all go over", () => {
  const { out } = corner({ red: (t) => t < 40, secs: 140 });
  assert.equal(out.filter(({ pos }) => pos.z > -52).length, 0);
});

test("those who are there at once, as the player comes round the corner, are not on one spot either", () => {
  const { near } = corner({ red: () => true, together: true, secs: 20 });
  assert.ok(near[0].stood === 0 || near[0].least >= 0.5, `${near[0].least}`);
  assert.ok(near.at(-1).least >= 0.5, `${near.at(-1).least.toFixed(2)} m`);
});

test("a car that stands over the crossing and waits for them is walked round, not waited for till night (2027-01-02)", () => {
  const over = (lane, waited, held, speed = 0) => {
    const pave = { ...PAVE, crossings: [{ s0: 40, s1: 52, ...(lane ? { lane: true } : { node: 1, bearing: 0, signal: true }) }] };
    const W = new Walkers({ walkEnds: at, holdWalk() {}, lagOf: () => waited, wallAt: () => false, roadAt: () => false, signalAt: () => "red" });
    const car = [{ id: "v", model: "sedan", x: 0.4, z: -46, yaw: Math.PI / 2, speed, held: 0 }];
    W.setCars(car); W.now = held * 1000; W.setCars(car);
    return W.waitsAtKerb({ key: "k", pave, d: 39.5, dir: 1 }, 10, at(null, 39.5));
  };
  assert.equal(over(true, 1, 30), true, "it may go yet");
  assert.equal(over(true, 6, 30), false, "a driveway: after five seconds round it");
  assert.equal(over(false, 6, 30), true); assert.equal(over(false, 21, 30), false, "a street: after twenty");
  assert.equal(over(false, 60, 1), true, "one that has only just stopped");
  assert.equal(over(true, 60, 0, 4), true, "never in front of one that drives");
  const W = new Walkers({ walkEnds: at, holdWalk() {}, lagOf: () => 0, wallAt: () => false, roadAt: () => false, signalAt: () => "red" });
  const along = { id: "v", model: "sedan", x: 6, z: -28, yaw: 0.25, speed: 8 }, pave = (lane) => ({ ...PAVE, crossings: [{ s0: 40, s1: 52, ...(lane ? { lane: true } : {}) }] });
  W.setCars([along]);
  assert.equal(W.waitsAtKerb({ key: "k", pave: pave(false), d: 39.5, dir: 1 }, 10, at(null, 39.5)), true);
  assert.equal(W.waitsAtKerb({ key: "k", pave: pave(true), d: 39.5, dir: 1 }, 10, at(null, 39.5)), false, "the street's traffic goes by a driveway");
});

test("two side by side do not each wait for the other once the way is free (2027-01-02)", () => {
  const W = new Walkers({ walkEnds: at, holdWalk() {}, lagOf: () => 0, wallAt: () => false, roadAt: () => false, signalAt: () => "red" });
  const walk = { key: "k", pave: PAVE, d: 39, dir: 1 }, me = { x: 0, z: -39, yaw: -0.4, v: 0.5 }, stands = (x, z, yaw) => [{ x, z, yaw, kerb: true, moving: false }];
  assert.equal(W.queued(walk, me, stands(0.45, -39.1, 0.4)), false);
  assert.equal(W.queued(walk, { ...me, x: 0.45, z: -39.1, yaw: 0.4 }, stands(0, -39, -0.4)), false);
  assert.equal(W.queued(walk, { ...me, yaw: 0 }, stands(0, -39.55, 0)), true, "one who stands in front is waited behind");
});

test("somebody in the street already lets the racers by, beside where they drive, and is not stopped in front of them", () => {
  // (A street from z 0 to 16, the racers' line along z 8. He walked on into it from 9 m beside it, 2 January 2027.)
  const W = new Walkers({ walkEnds: at, holdWalk() {}, lagOf: () => 0, wallAt: () => false, roadAt: (x, z) => z > 0 && z < 16, signalAt: () => "red", racedAt: (x, z, side = 12) => Math.abs(z - 8) < side });
  const s = Math.PI; assert.equal(W.steppingOut({ x: 0, z: 1, yaw: s }), false, "still far beside it: he goes on"); assert.equal(W.steppingOut({ x: 0, z: 3.2, yaw: s }), true, "one step from it: he stands");
  assert.equal(W.steppingOut({ x: 0, z: 6, yaw: s }), false, "on it: off it, quickly"); assert.equal(W.steppingOut({ x: 0, z: 12.8, yaw: s }), false, "past it"); assert.equal(W.steppingOut({ x: 0, z: 3.2, yaw: 0 }), false, "away from it");
});
