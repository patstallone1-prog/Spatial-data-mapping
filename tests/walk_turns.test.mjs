// The sidewalk's squares at a turn (docs/walk-turns.mjs, docs/190): each straight run square to its road, a triangle
// between two, from one edge of the walk to the other, its cuts every three feet meeting the joints on both sides.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inFrame, layWalks, packTurns, quarter, runsOf, sideOf, turnCells, TURN } from "../docs/walk-turns.mjs";

const D = Math.PI / 180, W = 3, M = TURN.square_m;
const strip = (c, w = W) => {
  const u = c.slice(1).map((p, i) => { const d = [p[0] - c[i][0], p[1] - c[i][1]], l = Math.hypot(...d); return d.map((v) => v / l); }), left = [], right = [];
  c.forEach((p, i) => { const a = u[Math.max(0, i - 1)], b = u[Math.min(u.length - 1, i)], m = [a[1] + b[1], -a[0] - b[0]], l = Math.hypot(...m), k = w / 2 / ((m[0] * a[1] - m[1] * a[0]) / l) / l; left.push([p[0] + m[0] * k, p[1] + m[1] * k]); right.push([p[0] - m[0] * k, p[1] - m[1] * k]); });
  return { c, left, right, street: 1, under: false };
};
const bend = (deg, long = 14) => strip([[0, 0], [12.3, 0], [12.3 + long * Math.cos(deg * D), long * Math.sin(deg * D)]]);
const whole = (v) => Math.abs(v - Math.round(v));

test("a walk's line is cut where it turns, a curve every few metres, a wobble not at all", () => {
  assert.equal(runsOf([[0, 0], [10, 0.1], [20, -0.1], [30, 0]]).length, 1);
  assert.equal(runsOf([[0, 0], [10, 0], [18, 6]]).length, 2);
  // (A turn rounded off in short steps is one turn.)
  assert.equal(runsOf([[0, 0], [10, 0], [10.9, 0.25], [11.6, 0.8], [18, 7.2]]).length, 2);
  const arc = Array.from({ length: 31 }, (_, i) => [20 * Math.sin(i * 3 * D), 20 * Math.cos(i * 3 * D)]), runs = runsOf(arc);
  assert.ok(runs.length >= 4 && runs.length <= 8 && runs.slice(0, -1).every((r) => r.L >= 3.9), `${runs.length}`);
});

test("at a bend one triangle, edge to edge across the walk, each run's squares ending whole at its two sides", () => {
  for (const deg of [12, 25, -25, 40, -40]) {
    const walk = bend(deg), { runs, turns } = layWalks([walk], [0]);
    assert.equal(runs.length, 2); assert.equal(turns.length, 1, `${deg}`);
    const [t] = turns, [A, B] = [t.A, t.B];
    assert.equal(A.way, 0); assert.ok(Math.abs(quarter(B.way - deg * D)) < 1e-9, "square to its own road");
    // Its long sides lie as far apart as the walk turns; its point is on the inside edge.
    assert.ok(Math.abs(Math.abs(Math.atan2(t.la[0] * t.lb[1] - t.la[1] * t.lb[0], t.la[0] * t.lb[0] + t.la[1] * t.lb[1])) - Math.abs(deg * D)) < 1e-9);
    const inside = deg > 0 ? walk.right : walk.left, e = [inside[2][0] - inside[1][0], inside[2][1] - inside[1][1]], l = Math.hypot(...e);
    assert.ok(Math.abs(((t.P[0] - inside[1][0]) * e[1] - (t.P[1] - inside[1][1]) * e[0]) / l) < 1e-6, "on the edge");
    assert.ok(Math.hypot(t.P[0] - inside[1][0], t.P[1] - inside[1][1]) < M / Math.cos(deg * D) + 0.05, "within a square of the turn");
    // Each side of it is a joint of the run beside it, and where a cut of its own meets that side, the run has a joint too.
    for (const r of [0.5, 1.3, 2.2]) {
      const p = [t.P[0] + t.la[0] * r, t.P[1] + t.la[1] * r], q = [t.P[0] + t.lb[0] * r, t.P[1] + t.lb[1] * r], [ax, ay] = inFrame(A, ...p), [bx, by] = inFrame(B, ...q);
      assert.ok(whole(ax) < 1e-6 && whole(bx) < 1e-6, `${deg}: ${ax} ${bx}`);
      const y = t.phase + r * (t.bis[0] * t.la[0] + t.bis[1] * t.la[1]) / ((t.bis[0] * t.lb[0] + t.bis[1] * t.lb[1]) * M);
      for (const v of [ay, by]) assert.ok(Math.min(whole(v - y), whole(v + y)) < 1e-6, `${deg}: its cut at a joint`);
    }
  }
});

test("a point is in the triangle only between its sides, and the run it stands on past them", () => {
  const { turns: [t] } = layWalks([bend(30)], [0]);
  assert.equal(sideOf(t, 8, 0).who, "A"); assert.equal(sideOf(t, 17, 2.8).who, "B"); assert.equal(sideOf(t, 40, 0), null);
  const mid = sideOf(t, t.P[0] + t.bis[0] * 2.4, t.P[1] + t.bis[1] * 2.4);
  assert.equal(mid.who, "turn"); assert.ok(Math.abs(mid.x - 2.4 * Math.sin(15 * D)) < 1e-9);
});

test("two streets that meet at a slant get one at the corner; square to one another they need none", () => {
  const corner = (th) => { const u = [Math.cos(th * D), Math.sin(th * D)], n = [u[1], -u[0]], q = (s) => [n[0] * W / 2 + u[0] * s, n[1] * W / 2 + u[1] * s]; return [strip([[-20, -W / 2], [-1, -W / 2]]), strip([q(1), q(16)])]; };
  assert.equal(layWalks(corner(90), [0]).turns.length, 0);
  for (const th of [60, 75, 105, 120]) {
    const { turns } = layWalks(corner(th), [0]);
    assert.equal(turns.length, 1, `${th}`);
    const off = Math.abs(quarter(th * D)), [t] = turns;
    assert.ok(Math.abs(Math.acos(t.la[0] * t.lb[0] + t.la[1] * t.lb[1]) - off) < 1e-6);
  }
});

test("round a curve every run begins at its triangle, and the last fits whole squares between two", () => {
  const arc = Array.from({ length: 31 }, (_, i) => [18 * Math.sin(i * 3 * D), 18 - 18 * Math.cos(i * 3 * D)]);
  const { runs, turns } = layWalks([strip([[-15, 0], ...arc, [18, 33]])], [0]);
  assert.equal(turns.length, runs.length - 1); assert.ok(turns.length >= 4);
  for (const r of runs) assert.ok(Math.abs(r.F.a) <= TURN.stretch);
});

test("the shader is handed what the module works out: four texels a turn, one or two turns a cell, the same arithmetic", () => {
  const { turns } = layWalks([bend(30)], [0]), packed = packTurns(turns), box = { x0: -10, z0: -20, cell: 6, n: 10 }, cells = turnCells(turns, box);
  assert.equal(packed.length, 16); assert.ok(Math.abs(packed[0] - turns[0].P[0]) < 1e-5 && packed[8] === 0);
  const at = (x, z) => cells[Math.floor((z - box.z0) / 6) * 10 + Math.floor((x - box.x0) / 6)];
  assert.equal(at(...turns[0].P), 1); assert.equal(at(45, 35), 0);
  const M02 = readFileSync(new URL("../src/smc/renderer/page/module/02-reconstructed-world-objects.js", import.meta.url), "utf8");
  const glsl = M02.slice(M02.indexOf("NEAR_SURFACE.turnPars ||= `"), M02.indexOf("NEAR_SURFACE.weatherColor ||="));
  assert.match(glsl, /mod\(turns, 4096\.0\)/); assert.match(glsl, /kbSwRow\(k \* 4 \+ \(first \? 2 : 3\)\)/); assert.match(glsl, /if \(off <= KB_SW_REACH\)/);
  assert.match(M02, new RegExp(`#define KB_SW_REACH ${TURN.reach_m.toFixed(1).replace(".", "\\.")}`));
});

test("one street's walk drawn as two: their squares meet, straight or at a bend", () => {
  // (Fillmore end of the Marina, 2026-12-28: two walks 4.3 degrees apart, end to end, each on its own lines.)
  const line = (x0, z0, deg, L, w = 5) => { const u = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)], n = [-u[1], u[0]], at = (s, k) => [x0 + u[0] * s + n[0] * k, z0 + u[1] * s + n[1] * k];
    return { c: [at(0, 0), at(L, 0)], left: [at(0, w / 2), at(L, w / 2)], right: [at(0, -w / 2), at(L, -w / 2)], street: 1, under: false }; };
  const bend = layWalks([line(0, 0, 0, 20), line(23, 0.3, 6, 20)], []);
  assert.equal(bend.turns.length, 1);
  assert.ok(bend.turns[0].P[0] > 18 && bend.turns[0].P[0] < 25);
  // Nearly in line: the one frame goes on, with no triangle.
  const on = layWalks([line(0, 0, 0, 20), line(23, 0.3, 2, 20)], []);
  assert.equal(on.turns.length, 0); assert.equal(on.runs[0].F, on.runs[1].F);
  // The other side of the street, or too far on: not the same walk.
  assert.equal(layWalks([line(0, 0, 0, 20), line(40, 0, 6, 20)], []).turns.length, 0);
  assert.equal(layWalks([line(0, 0, 0, 20), line(23, 4, 6, 20)], []).turns.length, 0);
});

test("a square corner its walk's middle cuts across has no turn: the one lattice goes on through it", () => {
  // In one line: 20 m east, 5 m aslant, 20 m south.
  const aslant = strip([[0, 0], [20, 0], [23.5, 3.5], [23.5, 23.5]]), one = layWalks([aslant], [0]);
  assert.equal(one.runs.length, 3); assert.equal(one.turns.length, 0);
  assert.ok(one.runs.every((r) => r.F === one.runs[0].F || Math.abs(quarter(r.F.way - one.runs[0].F.way)) < 1e-9));
  // At its end, where it comes to another street's walk; and by itself, where there is none, it keeps its own way.
  const stub = strip([[23.5, 23.5], [23.5, 3.5], [20, 0]]), other = strip([[0, 0], [20.5, 0]]);
  assert.equal(layWalks([stub, other], [0]).turns.length, 0);
  assert.equal(layWalks([stub], [0]).turns.length, 1);
  // A longer way aslant is a walk of its own, and so is a short one between two that are not on one lattice.
  assert.equal(layWalks([strip([[0, 0], [20, 0], [30, 10], [30, 30]])], [0]).turns.length, 2);
  assert.equal(layWalks([strip([[0, 0], [20, 0], [24, 2], [36, 16]])], [0]).turns.length, 2);
});
