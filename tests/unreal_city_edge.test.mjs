// The ground's straight end at the city's outer line (tools/unreal/city_edge.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CITY_TILES, LATER_TILES, cutAtCityEdge as cut, edgeHouses } from "../tools/unreal/city_edge.mjs";

const S = 250, cityOf = new Set(["0:0", "1:0"]);
const area = (d, n) => { let a = 0; for (let t = 0; t < d.length; t += 3 * n) a += Math.abs((d[t + n] - d[t]) * (d[t + 2 * n + 2] - d[t + 2]) - (d[t + 2 * n] - d[t]) * (d[t + n + 2] - d[t + 2])) / 2; return a; };
const cutAtCityEdge = (d, n, size, tiles) => {
  const whole = cut((i) => d.slice(i * n, (i + 1) * n), 0, d.length / n, size, tiles), place = Float32Array.from({ length: d.length / n * 3 }, (_, k) => d[Math.floor(k / 3) * n + k % 3]);
  assert.deepEqual(cut((i) => d.slice(i * n, (i + 1) * n), 0, d.length / n, size, tiles, place), whole, "passed by quickly, the same comes out");
  return whole?.pieces.flat() ?? null;
};
const tri = (...p) => p.flatMap(([x, z]) => [x, x / 100, z, x / 10]);

test("a triangle over the outer line is cut there, with its height and uvs, and nothing of it is lost", () => {
  const d = tri([240, 240], [240, 262], [246, 240]), out = cutAtCityEdge(d, 4, S, cityOf);
  assert.ok(Math.abs(area(out, 4) - area(d, 4)) < 1e-6);
  for (let t = 0; t < out.length; t += 12) {
    const z = [out[t + 2], out[t + 6], out[t + 10]];
    assert.ok(z.every((v) => v <= 250) || z.every((v) => v >= 250));
  }
  for (let i = 0; i < out.length; i += 4) assert.ok(Math.abs(out[i + 1] - out[i] / 100) < 1e-9 && Math.abs(out[i + 3] - out[i] / 10) < 1e-9);
});

test("between two squares of the city, and away from any line, triangles are left whole", () => {
  assert.equal(cutAtCityEdge(tri([240, 100], [262, 100], [240, 110]), 4, S, cityOf), null);
  assert.equal(cutAtCityEdge(tri([10, 100], [20, 100], [10, 110]), 4, S, cityOf), null);
  assert.equal(cutAtCityEdge(tri([-900, 100], [-600, 100], [-900, 110]), 4, S, cityOf), null, "outside altogether");
});

test("a large triangle over a corner comes apart by square", () => {
  const d = tri([200, 200], [560, 200], [200, 400]), out = cutAtCityEdge(d, 4, S, cityOf);
  assert.ok(Math.abs(area(out, 4) - area(d, 4)) < 1e-6);
  for (let t = 0; t < out.length; t += 12) {
    const at = (k) => Math.floor((out[t + k] + out[t + 4 + k] + out[t + 8 + k]) / 3 / S);
    for (const [k, c] of [[0, at(0)], [2, at(2)]]) for (const v of [out[t + k], out[t + 4 + k], out[t + 8 + k]]) assert.ok(v >= c * S - 1e-9 && v <= (c + 1) * S + 1e-9);
  }
});

test("the exporter cuts the ground there before the pavement's squares, and the city has its 38", () => {
  const source = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  assert.ok(source.indexOf("edged(g, triangleRange(") > 0 && source.indexOf("edged(g, triangleRange(") < source.indexOf("cutSquares(g, drawn"));
  assert.equal(CITY_TILES.size, 38);
  assert.deepEqual(cut((i) => [[240, 0, 240], [240, 0, 262], [246, 0, 240], [1, 0, 1], [2, 0, 1], [1, 0, 2]][i], 0, 6, S, cityOf).over, [0]);
});

test("a house over the outer line is whole in the square that has most of it, and only such houses", () => {
  const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], squares = new Set(["0:0", "0:1"]);
  const of = edgeHouses([box(240, 100, 260, 110), box(100, 100, 110, 110), box(300, 100, 320, 110), box(244, 240, 256, 256)], S, squares);
  assert.equal(of(258, 105), "0:0", "its far side");
  assert.equal(of(260.8, 105), "0:0", "a sill out of its wall");
  assert.equal(of(262, 105), null);
  assert.equal(of(105, 105), null, "a house within needs no rule");
  assert.equal(of(310, 105), null, "nor has the city one outside it");
  assert.equal(of(255, 254), "0:0", "over a corner: the one with most of it");
});

test("a square that came later meets the old ones at a straight line, stops straight itself, and leaves them the houses on the line", () => {
  const old = new Set(["0:0"]), later = new Set(["1:0", "2:0"]), at = (t) => cut((i) => t[i], 0, 3, S, old, null, later);
  const over = (...p) => at(p.map(([x, z]) => [x, 0, z]));
  assert.equal(over([240, 100], [262, 100], [240, 110]).pieces.length, 9, "between an old one and a later one");
  assert.equal(over([490, 100], [512, 100], [490, 110]), null, "between two that came later");
  assert.ok(over([740, 100], [762, 100], [740, 110]), "at the outer line of a later one");
  assert.equal(over([990, 100], [1012, 100], [990, 110]), null, "outside altogether");
  const box = (x, z, w) => [[x, z], [x + w, z], [x + w, z + 10], [x, z + 10]];
  const owner = edgeHouses([box(247, 50, 20), box(740, 50, 15), box(497, 50, 8)], S, old, later);
  assert.equal(owner(262, 55), "0:0", "most of it in the later square, but the old one has built it"); assert.equal(owner(752, 55), "2:0"); assert.equal(owner(500, 55), null, "between two later ones by its middles, as within the city");
});

test("the squares that came later are none of the first ones, and touch the city", () => {
  for (const t of LATER_TILES) { const [x, z] = t.split(":").map(Number); assert.ok(!CITY_TILES.has(t)); assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => CITY_TILES.has(`${x + i}:${z + j}`) || LATER_TILES.has(`${x + i}:${z + j}`))); }
});
