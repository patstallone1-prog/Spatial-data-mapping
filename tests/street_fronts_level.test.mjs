// The ground between a street and its houses (module 1 levelStreetFronts): flat before a hillside house, a bank where a garden is real.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/smc/renderer/page/module/01-settings-frame-rate-quality-and.js", import.meta.url), "utf8");
const from = src.indexOf("const STREET_FRONTS"), to = src.indexOf("//: By house (its way), the ground at its fronts");
const [level, levelCourts] = new Function(`${src.slice(from, to)}\nreturn [levelStreetFronts, levelCourts];`)();
//: A street 12 m wide along row 10 of a 2 m grid, climbing ``grade``, houses' rings in cells, the hill (m) by column and row.
const COLS = 60, ROWS = 50;
function run(hill, houses, { grade = 0, walk = 4 } = {}) {
  const at = (c, r) => 2000 + c * 2 * grade * 100 + hill(c, r) * 100;
  const heights = Int16Array.from({ length: COLS * ROWS }, (_, k) => Math.round(at(k % COLS, Math.floor(k / COLS))));
  const pass = level({ heights, cols: COLS, rows: ROWS, step: 2, nodata: -32768, houses, streets: [{ points: [[2, 10], [57, 10]], half: 6, walk }] });
  let got; while (!(got = pass.next()).done);
  const h = (c, r) => got.value.heights[r * COLS + c] / 100 - 20 - c * 2 * grade;
  return { h, fronts: got.value.fronts, heights };
}
const house = (r0, c0 = 20, c1 = 24) => [[c0, r0], [c1, r0], [c1, r0 + 8], [c0, r0 + 8]];
//: The yard's height, filled in under the house and out over the walk: from row 14 (2 m on to the walk) up.
const smear = (c, r) => (r < 14 ? 0 : Math.min(3, (r - 13) * 1));

test("the walk before a hillside house is flat to its front, and the house stands there", () => {
  const { h, fronts } = run(smear, [house(15)]);
  for (let c = 20; c <= 24; c += 1) for (let r = 13; r <= 22; r += 1) assert.ok(Math.abs(h(c, r)) < 0.1, `${c},${r}: ${h(c, r)}`);
  assert.ok(fronts.get(0).every(([, , cm]) => Math.abs(cm - 2000) < 10));
});

test("on a street that climbs, the walk climbs with it", () => {
  const { h } = run(smear, [house(15)], { grade: 0.2 });
  for (let c = 21; c <= 23; c += 1) for (let r = 13; r <= 15; r += 1) assert.ok(Math.abs(h(c, r)) < 0.15, `${c},${r}: ${h(c, r)}`);
});

test("a deep front garden keeps its rise, as a bank one can walk up", () => {
  const garden = (c, r) => (r < 15 ? 0 : 2.5), { h } = run(garden, [house(20)]);
  assert.ok(Math.abs(h(22, 14)) < 0.1, "the walk is flat");
  assert.ok(h(22, 19) > 2, "the garden is up");
  for (let r = 14; r < 19; r += 1) assert.ok(h(22, r + 1) - h(22, r) <= 2 * 0.55 + 0.1, `row ${r}`);
});

test("a garden's bank starts well behind the walk, and what only stands up out of the ground is no garden", () => {
  const garden = (c, r) => (r < 15 ? 0 : 2.5), { h } = run(garden, [house(24)]);
  assert.ok(Math.abs(h(22, 15)) < 0.15 && Math.abs(h(22, 16)) < 0.4, `${h(22, 15)}, ${h(22, 16)}: the grid's next cells behind the walk are level with it`);
  assert.ok(h(22, 20) > 2, "and the garden is up after it");
  const heap = run((c, r) => (r === 17 || r === 18 ? 2 : 0), []);
  for (let r = 14; r <= 21; r += 1) assert.ok(Math.abs(heap.h(22, r)) < 0.1, `row ${r}: ${heap.h(22, r)}`);
});

test("the ground in the recess of a house at the street is level with it, every cell", () => {
  // Its front at the walk from column 20 to 24; from 24 to 27 it stands back to row 19, in ground surveyed 3 m up.
  const L = [[20, 15], [24, 15], [24, 19], [27, 19], [27, 25], [20, 25]], { h } = run((c, r) => (r < 14 ? 0 : 3), [L, [[27.4, 15], [31, 15], [31, 25], [27.4, 25]]]);
  for (let c = 24; c <= 27; c += 1) for (let r = 13; r <= 19; r += 1) assert.ok(Math.abs(h(c, r)) < 0.15, `${c},${r}: ${h(c, r)}`);
});

test("the road, and ground far from any street, are as surveyed", () => {
  const { heights } = run(smear, [house(15)]), got = run(smear, [house(15)]);
  for (const [c, r] of [[22, 10], [22, 8], [5, 40], [50, 45]]) assert.ok(Math.abs(got.h(c, r) - (heights[r * COLS + c] / 100 - 20)) < 1e-9);
});

test("the page keeps the survey, for the roofs measured over it", () => {
  assert.match(src, /TERRAIN\.surveyed = base;/);
  assert.match(src, /groundAt = typeof surveyedHeightAt === "function" \? surveyedHeightAt : terrainHeightAt/);
});

test("a court on a hillside lies flat, its neighbour's bank not over it, and a street keeps its own", () => {
  const cols = 40, rows = 40, heights = Int16Array.from({ length: cols * rows }, (_, k) => { const c = k % cols; return c < 14 ? 0 : c < 22 ? 0 + (c === 21 ? 150 : 0) : 300; });
  const said = new Uint8Array(cols * rows); said[20 * cols + 16] = 1; heights[20 * cols + 16] = 77;
  const court = (c0, c1) => [[c0, 14], [c1, 14], [c1, 28], [c0, 28]];
  levelCourts({ heights, cols, rows, step: 2, nodata: -32768, courts: [court(13.5, 21.4), court(21.6, 29.5)], said });
  const h = (c, r) => heights[r * cols + c];
  for (let r = 15; r <= 27; r += 1) { for (let c = 14; c <= 21; c += 1) if (!(c === 16 && r === 20)) assert.ok(Math.abs(h(c, r) - h(17, 21)) < 25, `${c},${r}: ${h(c, r)}`); for (let c = 22; c <= 29; c += 1) assert.ok(Math.abs(h(c, r) - 300) < 25, `${c},${r}: ${h(c, r)}`); }
  assert.equal(h(16, 20), 77);
});

test("a court on a terrace heaps up no hill to it, and a street of hairpins stays as surveyed", () => {
  const cols = 40, rows = 40, on = (c, r) => c >= 14 && c <= 22 && r >= 14 && r <= 28, heights = Int16Array.from({ length: cols * rows }, (_, k) => (on(k % cols, Math.floor(k / cols)) ? 1200 : 0));
  levelCourts({ heights, cols, rows, step: 2, nodata: -32768, courts: [[[14, 14], [22, 14], [22, 28], [14, 28]]] });
  for (let r = 10; r <= 32; r += 1) for (let c = 10; c <= 26; c += 1) assert.equal(heights[r * cols + c], on(c, r) ? 1200 : 0, `${c},${r}`);
  const folds = new Function(`${src.slice(from, to)}\nreturn streetFolds;`)(), S = Array.from({ length: 24 }, (_, i) => [i * 1.5, [0, 4, 4, 0][i % 4]]);
  assert.ok(folds(S, 2)); assert.ok(!folds([[0, 0], [20, 0], [20, 20], [40, 20]], 2), "a street round two corners is none");
});
