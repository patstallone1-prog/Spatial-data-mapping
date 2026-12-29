import { readFileSync, readdirSync } from "node:fs";
// Every tree of a block side on one line, its place along the walk kept (docs/170).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLEAR_PATH, blockSides, clearPathFlags, kerbBulge, lineUp } from "../docs/sf-tree-placement.mjs";

const dir = new URL("../src/smc/renderer/page/module/", import.meta.url), of = (n) => readFileSync(new URL(readdirSync(dir).find((f) => f.startsWith(n)), dir), "utf8");
const row = (id, s, d, room = 3.6, w = 1.2192) => ({ id, s, d, w, l: w, room });

test("a row takes the distance most of it stands at, and one opening", () => {
  const line = lineUp([row("a", 0, 1.1), row("b", 8, 1.1), row("c", 16, 1.9), row("d", 24, 0.7, 3.6, 0.9144)]);
  assert.equal(line.d, 1.1);
  assert.equal(line.w, 1.2192);
  assert.deepEqual(line.narrow, []);
});

test("a narrow walk brings the whole row to the kerb with a smaller opening, not one tree out of it", () => {
  const line = lineUp([row("a", 0, 1.4), row("b", 8, 1.4), row("c", 16, 1.4, 2.4)]);
  assert.ok(line.w < 1.2192);
  assert.ok(2.4 - (line.d + line.w / 2) >= CLEAR_PATH.sf_m - 1e-3);
  assert.ok(line.d - line.w / 2 >= 0.4572 - 1e-3, "never nearer the kerb than the city's setback");
});

test("where even the least opening leaves no path the tree is named, and the others keep theirs", () => {
  const line = lineUp([row("a", 0, 1.1), row("tight", 8, 1.1, 1.9)]);
  assert.deepEqual(line.narrow, ["tight"]);
  assert.equal(line.w, 1.2192);
});

test("a row is one side of one street between junctions, in order along the kerb, round a bend too", () => {
  const at = (x, z, nx, nz, street = "A") => ({ x, z, nx, nz, street });
  const trees = [at(24, 0, 0, -1), at(0, 0, 0, -1), at(12, 0, 0, -1), at(12, 14, 0, 1), at(36, 0, 0, -1), at(13, 1, 0, -1, "B"),
    at(47.4, 1.5, 0.26, -0.966), at(58, 6, 0.5, -0.866)];
  const rows = blockSides(trees, (a, b) => (a.x < 30) !== (b.x < 30));
  const kerb = rows.find((r) => r.includes(1));
  assert.ok(String(kerb) === "1,2,0" || String(kerb) === "0,2,1");
  assert.deepEqual(rows.find((r) => r.includes(4)).slice().sort((a, b) => a - b), [4, 6, 7]);
  assert.deepEqual(rows.find((r) => r.includes(3)), [3]);
  assert.deepEqual(rows.find((r) => r.includes(5)), [5]);
});

test("the ADA's 36 in, the city's 48 in and the 80 in of head room are told apart", () => {
  assert.deepEqual(clearPathFlags(1.0, 2.5), { path_m: 1, head_m: 2.5, ada: false, sf: true, head: false });
  assert.deepEqual(clearPathFlags(0.8, 1.9), { path_m: 0.8, head_m: 1.9, ada: true, sf: true, head: true });
  assert.equal(clearPathFlags(1.3).sf, false);
});

test("where the walk is built out into the road its trees are set back from the bulge's own kerb", () => {
  // A bulge 2 m deep over 10 m of kerb, the street's line at nought.
  const paved = (out, along) => out <= 2.001 && along >= -5 && along <= 5;
  assert.equal(kerbBulge(paved), 2);
  assert.equal(kerbBulge((out, along) => paved(out, along + 5.2)), 0, "an opening half off its end stays in the street's line");
  assert.equal(kerbBulge(() => false), 0);
  assert.equal(kerbBulge((out) => out > 1 && out < 3), 0, "an island out in the road is no bulge of the walk");
  assert.equal(kerbBulge((out) => out <= 0.31), 0, "a kerb's lip is not one either");
});

test("a tree steps out only on a strip the corner's outline has left standing", () => {
  assert.match(of("18-"), /const onWalkBulge = [^\n]*!walkCutAway\(x, z\)/);
  assert.match(of("19-"), /walkCutAway = streetGroundCleared = /);
  assert.match(of("08-"), /let walkCutAway = \(\) => false;/);
});

test("a tree does not step out onto walk that is taken out when all is laid", () => {
  const src = of("18-"), line = src.match(/const walkCutLater = [^\n]*/)[0];
  const cut = (loose, stale, road, freed) => new Function("kbLooseGroundAt", "kbStaleIslandAt", "insideCarriageway", "centreParkingFreedAt", `${line}\nreturn walkCutLater(1, 2);`)(() => loose, () => stale, () => road, () => freed);
  assert.equal(cut(false, false, true, false), false, "a corner built out over the road stays");
  assert.equal(cut(false, true, false, false), false, "a real corner under an island's ring stays");
  assert.equal(cut(false, true, true, false), true);
  assert.equal(cut(true, false, false, false), true);
  assert.equal(cut(false, false, false, true), true);
  assert.match(src, /const onWalkBulge = [^\n]*!walkCutLater\(x, z\)/);
});

test("a tree steps out only onto walk that is drawn", () => {
  
  const src = of("18-"), from = src.indexOf("let drawnWalk = null;"), body = src.slice(from, src.indexOf("\n}\n", from) + 2);
  const make = (surface, points) => ({ isMesh: true, userData: { surface }, geometry: { getAttribute: () => ({ array: points, count: points.length / 3, getX: (i) => points[i * 3], getZ: (i) => points[i * 3 + 2] }), getIndex: () => null } });
  const asked = (meshes, bulges) => new Function("groups", "walkBulgeGrid", "PAVED_SEGMENT_CELL_M", `${body}\nreturn walkDrawnAt;`)({ streets: { traverse: (f) => meshes.forEach(f) } }, new Map(bulges.map((k) => [k, []])), 8);
  const tri = [0, 0, 0, 4, 0, 0, 0, 0, 4];
  const on = asked([make("walk", tri), make("road", [4, 0, 4, 7, 0, 4, 4, 0, 7])], [0]);
  assert.equal(on(1, 1), true);
  assert.equal(on(3, 3), false);
  assert.equal(on(4.5, 4.5), false, "road is not walk");
  assert.equal(asked([make("walk", [])], [0])(1, 1), true, "nothing to read: the record stands");
  assert.match(src, /const onWalkBulge = [^\n]*walkDrawnAt\(x, z\)/);
});
