// An island on the road whole (docs/170): its corners turned, no scraps of sidewalk shut in beside it,
// and the crosswalks the map ends on it ending on it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M14 = source("14-public-stairways.js"), M15 = source("15-interchanges-every-deck-s-height.js"), M16 = source("16-the-rest-of-the-roadway.js");
//: One top-level function (or const) of a module, by its first line, to the closing line at its margin.
const take = (text, first) => { const a = text.indexOf(first); assert.ok(a >= 0, first); return text.slice(a, text.indexOf("\n}\n", a) + 3); };
const line = (text, first) => { const a = text.indexOf(first); assert.ok(a >= 0, first); return text.slice(a, text.indexOf("\n", a) + 1); };

const kbShutIn = new Function(`${take(M15, "function kbShutIn(")}\nreturn kbShutIn;`)();
const picture = (rows) => { const W = rows[0].length, H = rows.length, at = { ".": 0, "#": 1, B: 2 }; return [W, H, (i, j) => at[rows[j][i]]]; };

test("ground shut in by roadway is found; a block's own walk, a yard by a house and a big square are not", () => {
  const rows = [
    "..########",
    "..#..#####",   // two cells shut in: a scrap
    "..########",
    "..####...#",   // three more, against a house: somebody's ground
    "..####B..#",
    "..########",
  ];
  const got = kbShutIn(...picture(rows), 20), W = rows[0].length;
  assert.deepEqual([...got].flatMap((v, k) => (v ? [[k % W, Math.floor(k / W)]] : [])), [[3, 1], [4, 1]]);
  assert.equal(kbShutIn(...picture(rows), 1).some((v) => v), false, "a patch bigger than the most is left");
});

// The island is the square 0..4 by 0..4; lon/lat stand for page metres.
const square = { ring: [[0, 0], [4, 0], [4, 4], [0, 4]], x0: 0, x1: 4, z0: 0, z1: 4 }, median = { ring: [[-40, 20], [40, 20], [40, 22], [-40, 22]], x0: -40, x1: 40, z0: 20, z1: 22 };
const nearest = (x, z, reach) => { const s = z > 12 ? median : square, d = Math.hypot(Math.max(s.x0 - x, 0, x - s.x1), Math.max(s.z0 - z, 0, z - s.z1)); return d <= reach ? { s, d } : null; };
const landing = new Function("xy", "surveyedIslandAt", "kbNearestIsland", `const CROSSING_TO_ISLAND_M = 6.0, CROSSING_SMALL_ISLAND_M = 20;\n${take(M14, "function mappedIslandLanding(")}\nreturn mappedIslandLanding;`)(
  (lon, lat) => [lon, -lat], (x, z) => x >= 0 && x <= 4 && z >= 0 && z <= 4, nearest);

test("a crossing the map ends on an island goes to where its line meets the kerb", () => {
  // Mapped aslant from (12, 10) onto the island at (2, 2); drawn square to the road, it passed the corner at (6, 5).
  const to = landing([[12, 10], [2, 2]], 6, 5, 12, 5);
  assert.ok(to && Math.abs(to[0] - 4) < 0.1 && Math.abs(to[1] - 3.6) < 0.1, `${to}`);
  // The same way about when the map draws it from the island.
  assert.deepEqual(landing([[2, 2], [12, 10]], 6, 5, 12, 5).map((v) => Math.round(v * 10)), to.map((v) => Math.round(v * 10)));
});

test("an end mapped a step short of a small island lands on its kerb; one beside a long median's is left", () => {
  assert.deepEqual(landing([[12, 5], [5.5, 3]], 6, 5, 12, 5), [4, 3]);
  assert.equal(landing([[45, 30], [30, 23]], 30, 24, 45, 30), null);
});

test("one that ends on no island, or whose kerb is too far, is left where it was", () => {
  assert.equal(landing([[12, 10], [7, 7]], 7, 7, 12, 10), null);
  assert.equal(landing([[30, 2], [2, 2]], 20, 2, 30, 2), null);
  assert.equal(landing(null, 0, 0, 1, 1), null);
});

test("an island's corners are turned within its outline, its sides kept straight", () => {
  const cpFillet = new Function(`const CENTRE_PARKING = {};\n${take(M15, "function cpFillet(")}\nreturn cpFillet;`)();
  const ISLAND_KERB = new Function(`${line(M16, "const ISLAND_KERB = ")}return ISLAND_KERB;`)();
  const triangle = [[0, 0], [8, 0], [2, 7]], round = cpFillet(triangle, ISLAND_KERB);
  assert.ok(round.length >= 15);
  const inside = ([x, z]) => triangle.every(([ax, az], i) => { const [bx, bz] = triangle[(i + 1) % 3]; return (bx - ax) * (z - az) - (bz - az) * (x - ax) >= -1e-6; });
  assert.ok(round.every(inside), "never past the kerb the island was fitted to");
  // (No corner left sharper than a sixth of a turn.)
  round.forEach((p, i) => { const a = round.at(i - 1), b = round[(i + 1) % round.length], u = Math.atan2(p[1] - a[1], p[0] - a[0]), v = Math.atan2(b[1] - p[1], b[0] - p[0]); const d = Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))); assert.ok(d < Math.PI / 3, `${d}`); });
  // A corner two shapes share is kept, so that they meet.
  assert.ok(cpFillet(triangle, ISLAND_KERB, (p) => p === triangle[1]).some((p) => p[0] === 8 && p[1] === 0));
});
