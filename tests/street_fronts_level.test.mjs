// The ground between a street and its houses (module 1 levelStreetFronts): flat before a hillside house, a bank where a garden is real.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/smc/renderer/page/module/01-settings-frame-rate-quality-and.js", import.meta.url), "utf8");
const from = src.indexOf("const STREET_FRONTS"), to = src.indexOf("//: By house (its way), the ground at its fronts");
const level = new Function(`${src.slice(from, to)}\nreturn levelStreetFronts;`)();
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

test("the road, and ground far from any street, are as surveyed", () => {
  const { heights } = run(smear, [house(15)]), got = run(smear, [house(15)]);
  for (const [c, r] of [[22, 10], [22, 8], [5, 40], [50, 45]]) assert.ok(Math.abs(got.h(c, r) - (heights[r * COLS + c] / 100 - 20)) < 1e-9);
});

test("the page keeps the survey, for the roofs measured over it", () => {
  assert.match(src, /TERRAIN\.surveyed = base;/);
  assert.match(src, /groundAt = typeof surveyedHeightAt === "function" \? surveyedHeightAt : terrainHeightAt/);
});
