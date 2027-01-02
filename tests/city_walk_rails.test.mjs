// Walkers on rails (docs/city/walk-rails.mjs, docs/120): a body on its way goes only forward, at a
// pace its legs step, faces the way it moves, steps to one side round someone and comes back, waits
// at a kerb, and never walks in a roadway off a crossing where there is pavement beside it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { RAILS, STAND, TURN, WALK, createRails } from "../docs/city/walk-rails.mjs";

// A way: a polyline with its lengths; ``at`` the point ``d`` along it.
const way = (pts, extra = {}) => {
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, s, length: s[s.length - 1], ...extra };
};
const at = (w, d) => {
  const { pts, s } = w.pave;
  let i = 0; while (i < s.length - 2 && s[i + 1] <= d) i += 1;
  const t = Math.max(0, Math.min(1, (d - s[i]) / (s[i + 1] - s[i] || 1)));
  return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t };
};
const wrap = (a) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const DT = 1 / 30;
// One walker's day: on along its way at ``pace`` unless held (the host's holdWalk).
function walker(id, pave, { pace = 1.35, d = 0, dir = 1 } = {}) {
  return { id, walk: { key: `${id}:0`, pave, d, dir, pace }, pace, body: null };
}
// Runs ``frames`` frames; returns what each frame did. ``each(f, now)`` may change the options.
function run(rails, people, frames, { wait = () => false, each = null, ground = null } = {}) {
  const log = people.map(() => []);
  let now = 1000;
  for (let f = 0; f < frames; f += 1) {
    now += DT * 1000;
    each?.(f, now);
    const drawn = people.map((p) => (p.body ? { id: p.id, x: p.body.x, z: p.body.z, yaw: p.body.yaw, moving: p.body.moving, speed: p.body.speed } : { id: p.id, x: Infinity, z: Infinity }));
    people.forEach((p, k) => {
      const before = p.body ? { x: p.body.x, z: p.body.z, yaw: p.body.yaw, d: p.body.d } : null;
      const b = rails.step(p.id, p.walk, { pace: p.pace, slow: 0, others: p.alone ? [] : drawn, wait: wait(p, f), fresh: true }, DT, now);
      assert.ok(b, "taken onto its way");
      p.body = b;
      // The host: their day goes on at its pace, and waits for them while they are behind it.
      if (!(b.behind > RAILS.hold_m)) p.walk.d = Math.max(0, Math.min(p.walk.pave.length, p.walk.d + p.walk.dir * p.pace * DT));
      if (before) log[k].push({ dx: b.x - before.x, dz: b.z - before.z, dyaw: wrap(b.yaw - before.yaw), dd: (b.d - before.d) * p.walk.dir, yaw: b.yaw, moving: b.moving, speed: b.speed, mode: b.mode, x: b.x, z: b.z, side: b.side });
    });
  }
  return log;
}
// What no walker may ever do, whatever happens to them.
function lawful(log, label) {
  let pivots = 0, lastBig = 0;
  for (const s of log) {
    const m = Math.hypot(s.dx, s.dz);
    assert.ok(s.dd >= -1e-9, `${label}: never back along its way`);
    if (m > 1e-4) {
      const cos = (s.dx * -Math.sin(s.yaw) + s.dz * -Math.cos(s.yaw)) / m;
      assert.ok(cos > 0.3, `${label}: steps the way it faces (cos ${cos.toFixed(2)})`);
      assert.ok(s.moving && s.speed > 0.3, `${label}: no place is slid to: it moves only while its legs step`);
      assert.ok(m / DT < 3.2, `${label}: no jump`);
    }
    if (Math.abs(s.dyaw) > 0.02) { const dir = Math.sign(s.dyaw); if (lastBig && dir !== lastBig) pivots += 1; lastBig = dir; }
  }
  return pivots;
}

test("along a pavement and round its corner: forward only, facing the way walked, one turn", () => {
  const rails = createRails({ at, ground: () => 0 });
  const p = walker("a", way([[0, 0], [0, -30], [25, -30]]), { d: 3 });
  const log = run(rails, [p], 30 * 40);
  const pivots = lawful(log[0], "corner");
  assert.ok(pivots <= 1, `turns once at the corner, not back and forth (${pivots} changes of turn)`);
  const turned = log[0].reduce((a, s) => a + Math.abs(s.dyaw), 0);
  assert.ok(turned > 1.4 && turned < 1.9, `a quarter turn in all (${turned.toFixed(2)} rad)`);
  assert.ok(p.body.d > 45, "and got on with it");
  // Walking, the legs go at the pace it moves at: a walk's pace, never a crawl.
  for (const s of log[0].slice(30)) if (s.mode === WALK && Math.hypot(s.dx, s.dz) > 0) assert.ok(s.speed >= RAILS.min_ms * 0.9 && s.speed < 1.35 * RAILS.catch_up + 0.1);
});

test("two meeting head on step each to their own right, pass, and come back to their line", () => {
  const rails = createRails({ at, ground: () => 0 });
  const line = way([[0, 0], [0, -40]]);
  const a = walker("a", line, { d: 4 }), b = walker("b", line, { d: 36, dir: -1 });
  let least = Infinity, across = Infinity;
  const log = run(rails, [a, b], 30 * 22, { each: () => {
    if (!a.body || !b.body) return;
    const d = Math.hypot(a.body.x - b.body.x, a.body.z - b.body.z);
    if (d < least) { least = d; across = Math.abs(a.body.x - b.body.x); }
  } });
  lawful(log[0], "a"); lawful(log[1], "b");
  assert.ok(least > 0.6, `never in one another (${least.toFixed(2)} m at the nearest)`);
  assert.ok(across > 0.6, "they pass side by side");
  // Each went to their own right: a walks -z (its right is +x), b walks +z (its right is -x).
  const aMost = Math.max(...log[0].map((s) => s.x)), bMost = Math.min(...log[1].map((s) => s.x));
  assert.ok(aMost > 0.3 && bMost < -0.3, `each to their own right (${aMost.toFixed(2)}, ${bMost.toFixed(2)})`);
  assert.ok(Math.abs(a.body.x) < 0.05 && Math.abs(b.body.x) < 0.05, "and back on their line after");
  // One step out and one back each: not a dance.
  for (const l of log) { let turns = 0, was = 0; for (const s of l) { const d = Math.sign(Math.round(s.dx * 1000)); if (d && was && d !== was) turns += 1; if (d) was = d; } assert.ok(turns <= 2, `out and back, once (${turns})`); }
});

test("someone stood on the line is gone round on the diagonal, forward all the way", () => {
  const rails = createRails({ at, ground: () => 0 });
  const line = way([[0, 0], [0, -30]]);
  const a = walker("a", line, { d: 2 });
  const stood = { id: "s", x: 0.1, z: -14, yaw: 0, moving: false, speed: 0 };
  let least = Infinity, now = 1000;
  const log = [];
  for (let f = 0; f < 30 * 20; f += 1) {
    now += DT * 1000;
    const was = a.body ? { x: a.body.x, z: a.body.z, yaw: a.body.yaw, d: a.body.d } : null;
    a.body = rails.step("a", a.walk, { pace: 1.35, others: [stood], wait: false, fresh: true }, DT, now);
    if (!(a.body.behind > RAILS.hold_m)) a.walk.d = Math.min(30, a.walk.d + 1.35 * DT);
    least = Math.min(least, Math.hypot(a.body.x - stood.x, a.body.z - stood.z));
    if (was) log.push({ dx: a.body.x - was.x, dz: a.body.z - was.z, dyaw: wrap(a.body.yaw - was.yaw), dd: a.body.d - was.d, yaw: a.body.yaw, moving: a.body.moving, speed: a.body.speed, mode: a.body.mode });
  }
  lawful(log, "round");
  assert.ok(least > 0.6, `clear of them (${least.toFixed(2)} m)`);
  assert.ok(a.body.d > 24 && Math.abs(a.body.x) < 0.05, "past them and back on the line");
});

test("at a kerb they stand until they may cross: no creeping, no turning about", () => {
  const rails = createRails({ at, ground: () => 0 });
  const a = walker("a", way([[0, 0], [0, -30]]), { d: 2 });
  let holdFrom = null;
  const log = run(rails, [a], 30 * 16, { wait: (p, f) => { const w = f > 150 && f < 330; if (w && holdFrom === null) holdFrom = f; return w; } });
  lawful(log[0], "kerb");
  // Stood within a stride of where the wait began, and stood still until it ended.
  const stoodAt = log[0][200], later = log[0][320];
  assert.equal(later.mode, STAND);
  assert.ok(Math.hypot(later.x - stoodAt.x, later.z - stoodAt.z) < 1e-6, "stood, not shuffling");
  assert.ok(log[0].slice(190, 325).every((s) => !s.moving && Math.abs(s.dyaw) < 1e-9), "no step and no turn while waiting");
  assert.ok(a.body.d > 12, "and over when it may");
});

test("from a stand facing the wrong way: one turn on the spot, stepping round, then the walk", () => {
  const rails = createRails({ at, ground: () => 0 });
  const a = walker("a", way([[0, 0], [0, -30]]), { d: 6 });
  // Drawn there by other means a moment ago, facing back the way (yaw pi faces +z).
  rails.note("a", 0, -5.5, Math.PI, 1000);
  const log = run(rails, [a], 30 * 8);
  lawful(log[0], "turn");
  const turning = log[0].filter((s) => s.mode === TURN);
  assert.ok(turning.length > 10, "a turn on the spot");
  assert.ok(turning.every((s) => Math.hypot(s.dx, s.dz) < 1e-9 && s.moving && s.speed > 0.3), "turned where it stands, its legs stepping");
  const signs = new Set(turning.filter((s) => Math.abs(s.dyaw) > 1e-6).map((s) => Math.sign(s.dyaw)));
  assert.equal(signs.size, 1, "one way round, all the way");
  assert.ok(a.body.d > 10 && a.body.mode === WALK);
});

test("where the line runs in the roadway off any crossing, the pavement beside it is walked", () => {
  // The pavement is x >= 1; the way's line was laid at x = 0, in the road (ground 1) -- but its
  // crossing (d 20..28) is the road by right.
  const ground = (x) => (x < 0.95 ? 1 : 0);
  const rails = createRails({ at, ground });
  const a = walker("a", way([[0, 0], [0, -40]], { crossings: [{ s0: 20, s1: 28 }] }), { d: 1 });
  a.alone = true;
  const log = run(rails, [a], 30 * 30);
  lawful(log[0], "road");
  const off = log[0].filter((s) => s.z < -4 && s.z > -17);
  assert.ok(off.length > 50 && off.every((s) => s.x >= 0.95), "on the pavement along the block");
  assert.ok(a.body.d > 30, "and on over the crossing");
});

test("a body is not taken onto a way from far off it, and a wall stops it short", () => {
  // (A wall 2 m thick: more than RAILS.thin_m, not gone through.)
  const rails = createRails({ at, ground: (x, z) => (z < -10 && z > -12 ? 2 : 0) });
  const a = walker("a", way([[0, 0], [0, -30]]), { d: 6 });
  rails.note("a", 9, -6, 0, 1000);
  assert.equal(rails.step("a", a.walk, { pace: 1.35, others: [], wait: false }, DT, 1033), null);
  // (Stood short of it -- and since 2026-12-14 not for ever: a wall across the line itself lets
  // them off the rails after RAILS.wall_s, the host walking them on. docs/132.)
  const b = walker("b", way([[0, 0], [0, -30]]), { d: 2 });
  let now = 1000, stood = 0, off = false;
  for (let f = 0; f < 30 * 14 && !off; f += 1) {
    now += DT * 1000;
    const body = rails.step("b", b.walk, { pace: 1.35, others: [], wait: false, fresh: true }, DT, now);
    if (!body) { off = true; break; }
    assert.ok(body.z > -10.2, "never through the wall");
    if (body.mode === STAND && body.z < -9) stood += DT;
    b.walk.d = Math.min(30, b.walk.d + 1.35 * DT);
  }
  assert.ok(off, "let off the rails at the wall");
  assert.ok(stood > 0.5 && stood < RAILS.wall_s + 1, `stood ${stood.toFixed(1)} s short of the wall first`);
});

test("a car stood over the crossing is walked round, not stood at in the road while it waits for them", () => {
  // The crossing is d 10..20 (z -10..-20, the roadway); a car's body lies across the line at z -15.
  const ground = (x, z) => (Math.abs(x) < 1.1 && z < -14.5 && z > -15.5 ? 3 : z < -10 && z > -20 ? 1 : 0);
  const rails = createRails({ at, ground });
  const a = walker("a", way([[0, 0], [0, -40]], { crossings: [{ s0: 10, s1: 20 }] }), { d: 2 });
  a.alone = true;
  const log = run(rails, [a], 30 * 30);
  lawful(log[0], "round a car");
  const stoodInRoad = log[0].filter((s) => !s.moving && s.z < -10 && s.z > -20).length * DT;
  assert.ok(stoodInRoad < 2.5, `stood ${stoodInRoad.toFixed(1)} s in the roadway`);
  assert.ok(a.body.d > 25, "and over");
  assert.ok(log[0].some((s) => Math.abs(s.x) > 1.1 && s.z < -14 && s.z > -16), "round its end, not through it");
  assert.ok(Math.abs(a.body.x) < 0.1, "back on the line after");
});

test("their day put back behind them on a crossing: they walk on off it, and wait on the pavement", () => {
  const rails = createRails({ at, ground: (x, z) => (z < -10 && z > -20 ? 1 : 0) });
  const a = walker("a", way([[0, 0], [0, -40]], { crossings: [{ s0: 10, s1: 20 }] }), { d: 13 });
  a.alone = true;
  run(rails, [a], 30 * 2);
  // (Half way over, their day goes back to the kerb they left -- a held clock, a round turned.)
  a.walk.d = 9; a.pace = 0;
  const log = run(rails, [a], 30 * 12);
  lawful(log[0], "off the crossing");
  assert.ok(a.body.d >= 20.1 && a.body.mode === STAND, `stood on the far pavement (d ${a.body.d.toFixed(1)})`);
});

test("a line that doubles back on itself is never walked backwards: they stop, turn, and go", () => {
  // Out to a kerb and a metre back along itself, then off to the side (as some corners are laid).
  const rails = createRails({ at, ground: () => 0 });
  const a = walker("a", way([[0, 0], [0, -10], [0, -8.6], [6, -8.6], [6, -20]]), { d: 2 });
  a.alone = true;
  const log = run(rails, [a], 30 * 30);
  lawful(log[0], "kink");
  assert.ok(a.body.d > 24, `and got on (d ${a.body.d.toFixed(1)})`);
});

test("a thin wall across their own line (a fence's corner) is gone through after a moment, not stood at or paced back from", () => {
  // A wall 0.5 m thick across the way at z -10..-10.5.
  const rails = createRails({ at, ground: (x, z) => (z < -10 && z > -10.5 ? 2 : 0) });
  const a = walker("a", way([[0, 0], [0, -30]]), { d: 2 });
  a.alone = true;
  const log = run(rails, [a], 30 * 20);
  lawful(log[0], "through a thin wall");
  assert.ok(a.body.z < -20, `on past it (${a.body.z.toFixed(1)})`);
  const stood = log[0].filter((s) => !s.moving && s.z > -10.2 && s.z < -8).length * DT;
  assert.ok(stood < RAILS.thin_s + 0.5, `stood ${stood.toFixed(1)} s at it`);
  assert.ok(rails.stats.thin_walls >= 1 && rails.stats.wall_let_go === 0);
});

test("a step aside is taken back where the curb comes in: not carried on into the street", () => {
  // The sidewalk is 3.2 m wide up to x = 7 and 0.7 m after it; someone stands at x = 6.
  const ground = (x, z) => (Math.abs(z) > (x < 7 ? 1.6 : 0.35) ? 1 : 0), rails = createRails({ at, ground });
  const p = walker("a", way([[0, 0], [20, 0]])), log = [];
  let now = 1000, off = 0, side = 0;
  for (let f = 0; f < 600; f += 1) {
    now += DT * 1000;
    const b = rails.step("a", p.walk, { pace: 1.35, slow: 0, others: [{ id: "s", x: 6, z: 0, yaw: 0, moving: false, speed: 0 }], wait: false, fresh: true }, DT, now), was = log.at(-1);
    p.walk.d = Math.min(20, p.walk.d + 1.35 * DT); side = Math.max(side, Math.abs(b.z));
    if (was && ground(b.x, b.z) === 1) off += Math.hypot(b.x - was.x, b.z - was.z);
    log.push({ x: b.x, z: b.z });
  }
  assert.ok(side > 0.45, `they went round (${side})`); assert.ok(log.at(-1).x > 18, "and on");
  assert.ok(off < 0.9, `${off.toFixed(2)} m in the street`);
});
