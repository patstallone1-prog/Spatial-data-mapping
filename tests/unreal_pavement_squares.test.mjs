// The pavement cut for Unreal (tools/unreal/pavement_squares.mjs): at every point of every piece the squares are the
// ones the page's shader finds there (module 02 kbSwFrame), and no piece lies in two frames.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { layWalks, OWN_TURN, packTurns, sideOf, turnCells, TURN } from "../docs/walk-turns.mjs";
import { cutByFrames, CUT, gridOf, ownersOf, placeIn } from "../tools/unreal/pavement_squares.mjs";

const D = Math.PI / 180, M = TURN.square_m, W = 3.2;
const strip = (c, w = W) => {
  const u = c.slice(1).map((p, i) => { const d = [p[0] - c[i][0], p[1] - c[i][1]], l = Math.hypot(...d); return d.map((v) => v / l); }), left = [], right = [];
  c.forEach((p, i) => { const a = u[Math.max(0, i - 1)], b = u[Math.min(u.length - 1, i)], m = [a[1] + b[1], -a[0] - b[0]], l = Math.hypot(...m), k = w / 2 / ((m[0] * a[1] - m[1] * a[0]) / l) / l; left.push([p[0] + m[0] * k, p[1] + m[1] * k]); right.push([p[0] - m[0] * k, p[1] - m[1] * k]); });
  return { c, left, right, street: 1, under: false };
};
//: The page's grid for these walks (module 02 walkGrid.build, without the kerb's line).
function gridFor(lines, rule) {
  const { runs, turns } = layWalks(lines, [0], rule), cell = 6, x0 = -31.7, z0 = -29.3, n = 18, rows = Math.ceil(turns.length * 4 / n);
  const frame = new Float32Array(n * (n + rows) * 4), kerb = new Float32Array(n * n * 4), dist = new Float32Array(n * n).fill(Infinity);
  for (let k = 0; k < n * n; k += 1) frame[k * 4] = -100;
  frame.set(packTurns(turns), n * n * 4);
  for (const { line, i0, i1, F } of runs) for (let i = i0; i < i1; i += 1) {
    const [a, b] = [lines[line].c[i], lines[line].c[i + 1]], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    for (let k = 0; k < n * n; k += 1) {
      const px = x0 + (k % n + 0.5) * cell, pz = z0 + (Math.floor(k / n) + 0.5) * cell, t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / ll)), d = Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
      if (d < 30 && d < dist[k]) { dist[k] = d; frame.set([F.way, F.ox, F.oz, F.a], k * 4); }
    }
  }
  turnCells(turns, { x0, z0, cell, n }).forEach((v, k) => { kerb[k * 4 + 3] = v; });
  return { turns, grid: gridOf({ map: { value: { image: { data: frame } } }, kerb: { value: { image: { data: kerb } } }, box: { value: { x: x0, y: z0, z: 1 / cell, w: n } } }) };
}
//: What the shader draws at a point: the joint lines' distances (m), along and across.
function shown(grid, turns, x, z) {
  const k = Math.floor((z - grid.z0) * grid.inv) * grid.n + Math.floor((x - grid.x0) * grid.inv), code = grid.kerb[k * 4 + 3];
  const mine = [code % 4096, Math.floor(code / 4096)].filter(Boolean).map((q) => turns[q - 1]);
  const off = (t) => { const d = [x - t.P[0], z - t.P[1]], q = Math.max(0, Math.min(t.w, d[0] * t.bis[0] + d[1] * t.bis[1])); return Math.hypot(d[0] - t.bis[0] * q, d[1] - t.bis[1] * q); };
  const t = mine.sort((a, b) => off(a) - off(b))[0], who = t && sideOf(t, x, z);
  if (who?.who === "turn") return [Math.min(who.x / M, 0.5), who.y];
  const F = who ? t[who.who] : { way: grid.frame[k * 4], ox: grid.frame[k * 4 + 1], oz: grid.frame[k * 4 + 2], a: grid.frame[k * 4 + 3] };
  const c = Math.cos(F.way), s = Math.sin(F.way), dx = x - F.ox, dz = z - F.oz;
  return [(dx * c + dz * s) / (M * (1 + F.a)), (dz * c - dx * s) / M];
}
const frac = (v) => v - Math.floor(v), apart = (a, b) => { const d = Math.abs(frac(a) - frac(b)); return Math.min(d, 1 - d); };

for (const [how, rule] of [["", undefined], [" -- each along its own kerb, up a hill (docs/199)", { ...OWN_TURN, height: (x, z) => 0.12 * x + 0.05 * z }]]) test(`the squares Unreal is given are the page's, right up to a turn's sides${how}`, () => {
  const long = Array.from({ length: 5 }, (_, i) => [18 + 16 * Math.sin(i * 11 * D), 16 - 16 * Math.cos(i * 11 * D)]);
  const walks = [strip([[-20, 0], ...long, [long[4][0] + 9 * Math.cos(44 * D), long[4][1] + 9 * Math.sin(44 * D)]])], { turns, grid } = gridFor(walks, rule);
  assert.ok(turns.length >= 2, `${turns.length}`);
  // Its ribbon as the page lays it, each quad two triangles, with a colour to carry.
  const P = [], C = [], quad = (a, b, c, d) => { for (const [x, z] of [a, b, c, a, c, d]) { P.push(x, 0.12 + x * 0.01, z); C.push(x / 50, z / 50, 0.5); } };
  const { left, right } = walks[0];
  for (let i = 0; i + 1 < left.length; i += 1) quad(left[i], right[i], right[i + 1], left[i + 1]);
  const got = cutByFrames({ position: { array: P, itemSize: 3 }, color: { array: C, itemSize: 3 } }, grid, M);
  const area = (q) => { let sum = 0; for (let t = 0; t < q.length; t += 9) sum += Math.abs((q[t + 3] - q[t]) * (q[t + 8] - q[t + 2]) - (q[t + 6] - q[t]) * (q[t + 5] - q[t + 2])) / 2; return sum; };
  assert.ok(Math.abs(area(got.attributes.position) - area(P)) < 1e-3 * area(P), "nothing lost, nothing twice");
  assert.equal(got.frames.length * 3, got.count);
  assert.ok(got.count / 3 < 900, `${got.count / 3} triangles`);
  let seen = 0, wrong = 0, inTurn = 0;
  const Q = got.attributes.position;
  for (let t = 0; t < got.frames.length; t += 1) {
    const at = [0, 1, 2].map((v) => [Q[t * 9 + v * 3], Q[t * 9 + v * 3 + 2]]), uv = at.map(([x, z]) => placeIn(got.frames[t], x, z, M));
    for (const w of [[0.34, 0.33, 0.33], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) {
      const mix = (l, k) => w[0] * l[0][k] + w[1] * l[1][k] + w[2] * l[2][k], x = mix(at, 0), z = mix(at, 1), want = shown(grid, turns, x, z);
      seen += 1; if (got.frames[t]?.turn) inTurn += 1;
      if (apart(mix(uv, 0), want[0]) > 0.01 || apart(mix(uv, 1), want[1]) > 0.01) wrong += 1;
    }
    // (Carried evenly: the height and the colour are the ribbon's own there.)
    for (let v = 0; v < 3; v += 1) { assert.ok(Math.abs(Q[t * 9 + v * 3 + 1] - 0.12 - Q[t * 9 + v * 3] * 0.01) < 1e-6); assert.ok(Math.abs(got.attributes.color[t * 9 + v * 3] - Q[t * 9 + v * 3] / 50) < 1e-6); }
  }
  assert.ok(inTurn > 8, "the triangles themselves are there");
  assert.ok(wrong <= seen * 0.01, `${wrong} of ${seen} points`);
});

test("a turn's squares stay on the walks it joins: the walk beside it keeps its own", () => {
  // A walk that bends by 30 degrees, and another that runs past its corner four metres off.
  const bent = strip([[-20, 0], [0, 0], [15 * Math.cos(30 * D), 15 * Math.sin(30 * D)]]), past = strip([[-20, -4.4], [25, -5.2]]), lines = [bent, past], { turns, grid } = gridFor(lines);
  assert.equal(turns.length, 1);
  const segments = (runs, all) => runs.flatMap(({ line, i0, i1, F }) => all[line].c.slice(i0, i1).map((a, k) => [...a, ...all[line].c[i0 + k + 1], F, 0, 0, -100, W / 2, 0]));
  const walkGrid = { lib: { layWalks, packTurns }, lines, grid_ways: [0], segments }, owner = ownersOf(walkGrid, grid);
  const P = [], quad = (a, b, c, d) => { for (const [x, z] of [a, b, c, a, c, d]) P.push(x, 0.1, z); }, n = 20;
  for (let i = 0; i < n; i += 1) { const at = (l, t) => l[0].map((v, k) => v + (l[1][k] - v) * t); quad(at(past.left, i / n), at(past.right, i / n), at(past.right, (i + 1) / n), at(past.left, (i + 1) / n)); }
  const kinds = (o) => new Set(cutByFrames({ position: { array: P, itemSize: 3 } }, grid, M, CUT, o).frames.map((f) => (f?.turn ? "turn" : String(f?.F)))).size;
  assert.ok(kinds(null) > 1, "by the cells alone the turn reaches over it"); assert.equal(kinds(owner), 1);
  assert.equal(owner(300, 300), null);
  // Not the walks the grid was made of: the cells are asked, as before.
  assert.equal(ownersOf({ ...walkGrid, lines: [strip([[-20, 0], [0, 0], [10, 10]])] }, grid), null);
});

test("far from any walk the pavement is not cut, and an upright face is left whole", () => {
  const { grid } = gridFor([strip([[-20, 0], [20, 0]])]);
  const flat = cutByFrames({ position: { array: [500, 0, 500, 500, 0, 520, 520, 0, 500], itemSize: 3 } }, grid, M);
  assert.equal(flat.count, 3); assert.equal(flat.frames[0], null);
  const face = cutByFrames({ position: { array: [-19, 0, 1.6, 19, 0, 1.6, 19, 0.15, 1.6], itemSize: 3 } }, grid, M);
  assert.equal(face.count, 3); assert.equal(face.cut, 0);
  assert.equal(CUT.reach_m, TURN.reach_m);
});

test("the exporter cuts before it chooses a triangle's tile, and the paved pits too", () => {
  const text = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  assert.ok(text.indexOf("if (squares) cutSquares(") < text.indexOf("// Cut by triangle centroid into tiles;") && text.includes("if (squares) cutSquares("));
  assert.match(text, /cutSquares\(g, \[0, count\], squaresOf\(into\.material\)\);\n\s*g\.computeVertexNormals\(\);\n\s*squaresUv/);
});

test("the damp line to a drain stays out of Unreal's strip", () => {
  const text = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8"), drawn = readFileSync(new URL("../docs/waterworks-renderer.mjs", import.meta.url), "utf8");
  const [, name] = /o\.name === "(waterworks-[a-z-]+)"\) return;/.exec(text);
  assert.ok(drawn.includes(`mesh.name = "${name}"`));
});

test("squares laid along their own kerbs (docs/199) are told by the rule they were laid by, not by the city's directions", () => {
  const own = { ...OWN_TURN, height: (x) => x * 0.1 }, line = (c) => ({ ...strip(c), street: 1 }), lines = [line([[-20, 0], [0, 0], [15 * Math.cos(30 * D), 15 * Math.sin(30 * D)]])], { grid } = gridFor(lines, own);
  const segments = (runs, all) => runs.flatMap(({ line: k, i0, i1, F }) => all[k].c.slice(i0, i1).map((a, i) => [...a, ...all[k].c[i0 + i + 1], F, 0, 0, -100, W / 2, 0])), walkGrid = { lib: { layWalks, packTurns }, lines, grid_ways: [0], segments };
  assert.equal(ownersOf(walkGrid, grid), null, "laid the city's way they are other squares"); const owner = ownersOf({ ...walkGrid, turn: own }, grid); assert.ok(owner);
  assert.ok(owner(-10, 0).F.F[3] < 0, "three feet up the hill, a little less on the map");
});
