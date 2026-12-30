// The ground's straight end at the city's outer line (tools/unreal/city_edge.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CITY_TILES, cutAtCityEdge as cut, edgeHouses } from "../tools/unreal/city_edge.mjs";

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
