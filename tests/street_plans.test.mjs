// The kerb corners worked out ahead (docs/street-plans.mjs, tools/build_street_plans.mjs, docs/183).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import * as THREE from "../tools/unreal/node_modules/three/build/three.module.js";
import clip from "../docs/vendor/polygon-clipping-0.15.7/index.mjs";
import { OUTLINE, finishPlan, outlineLines, planLine, roadwayRings } from "../docs/street-outline.mjs";
import { PLANS, groundOf, packSpot, sameGround, tileOf, unpackSpot } from "../docs/street-plans.mjs";
import { madeFrom, writePlans } from "../tools/build_street_plans.mjs";

const flat = (ring) => ring.map((p) => new THREE.Vector2(p[0], p[1]));
const triangulate = (ring, holes) => { const all = [ring, ...holes].flat(); return THREE.ShapeUtils.triangulateShape(flat(ring), holes.map(flat)).map((t) => t.map((i) => all[i])); };
const at = [812.4, -331.7], arm = (deg, half = 5) => [[...at, half], [at[0] + Math.cos(deg * Math.PI / 180) * 60, at[1] + Math.sin(deg * Math.PI / 180) * 60, half]];
const roads = [0, 90, 180, 270].map((d) => arm(d)), nodes = [[...at, 5]], pads = [[[5.5, 6], [6.1, 6], [6.1, 7.2], [5.5, 7.2]].map((p) => [p[0] + at[0], p[1] + at[1]])];
function made() {
  const edges = roadwayRings(clip, roads, nodes, at), world = { pads, ramps: [], road: edges.road, clip, strips: [], thorns: [], paved: offRoad, walkDepth: () => 3, onKerb: () => false, opening: () => false, island: () => false };
  return outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {})).map((p) => finishPlan(p, triangulate, { road: edges.road }));
}
//: Walk everywhere but on the two streets (10 m wide, crossing at ``at``).
const offRoad = (x, z) => Math.abs(x - at[0]) > 5 && Math.abs(z - at[1]) > 5;
const m2 = (rings) => rings.reduce((s, r) => s + Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2, 0);

test("a corner read from its file is the corner that was worked out", () => {
  const plans = made(), row = JSON.parse(JSON.stringify(packSpot(at, groundOf(at, { roads, nodes, pads }), { plans, strays: [[[812, -331], [813, -331], [813, -330]]], left: [[810, -330, "no walk"]] }))), got = unpackSpot(row, triangulate);
  assert.equal(plans.length, 4, "a piece at each corner");
  assert.equal(got.plans.length, plans.length);
  assert.ok(plans.some((p) => p.ramps.length), "one has a ramp");
  plans.forEach((p, i) => {
    const q = got.plans[i], near = (a) => Math.min(...q.path.slice(1).map((w, k) => { const v = q.path[k].p, d = [w.p[0] - v[0], w.p[1] - v[1]], t = Math.max(0, Math.min(1, ((a[0] - v[0]) * d[0] + (a[1] - v[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(a[0] - v[0] - d[0] * t, a[1] - v[1] - d[1] * t); }));
    for (const { p: a } of p.path) assert.ok(near(a) < 0.004, `the kerb is ${near(a)} m off`);
    assert.ok(q.path.every((w, k) => !k || Math.hypot(w.p[0] - q.path[k - 1].p[0], w.p[1] - q.path[k - 1].p[1]) < 0.6));
    assert.ok(Math.abs(m2(p.pieces) - m2(q.pieces)) < 0.05 && Math.abs(m2(p.clear) - m2(q.clear)) < 0.3);
    assert.deepEqual(q.ramps.map((r) => [r.shape.length, r.pads.length, r.corner]), p.ramps.map((r) => [r.shape.length, r.pads.length, Boolean(r.corner)]));
  });
  assert.equal(got.left[0][2], "no walk"); assert.ok(Math.hypot(got.left[0][0] - 810, got.left[0][1] + 330) < 0.002);
  assert.ok(JSON.stringify(row).length < 12000, `${JSON.stringify(row).length} bytes`);
});

test("a junction's plan holds for its own ground: another width, pad or join and it does not, a street further off changes nothing", () => {
  const own = groundOf(at, { roads, nodes, pads }), other = (o) => sameGround(own, JSON.parse(JSON.stringify(groundOf(at, { roads, nodes, pads, ...o }))));
  assert.ok(other({ roads: [...roads].reverse() }));
  assert.ok(other({ roads: [...roads, arm(0).map(([x, z, h]) => [x, z + 300, h])] }));
  for (const o of [{ roads: [arm(0, 5.3), ...roads.slice(1)] }, { roads: roads.slice(1) }, { roads: [...roads, arm(45)] }, { nodes: [] }, { pads: [] }, { bulbs: [{ K: [at[0] + 5, at[1] + 5], sides: [{ dir: [1, 0], into: [0, 1], bulb: 2, run: 5 }] }] }]) assert.ok(!other(o), JSON.stringify(o).slice(0, 80));
});

test("the same road divided otherwise, or a few centimetres wider, is the same ground", () => {
  // (A page that shows a window of the city: Union and Filbert Streets came with the same widths in fewer points, Hyde
  // Street 6 cm wider, and eleven of 78 junctions were worked out again while a player waited, 2026-12-27.)
  const fine = roads.map(([a, b]) => Array.from({ length: 18 }, (_, i) => a.map((v, k) => v + (b[k] - v) * i / 17))), own = groundOf(at, { roads, nodes, pads });
  assert.ok(sameGround(own, groundOf(at, { roads: fine, nodes, pads })) && sameGround(groundOf(at, { roads: fine, nodes, pads }), own));
  assert.deepEqual(groundOf(at, { roads: fine }).r.map((l) => l.length), [6, 6, 6, 6]);
  assert.ok(sameGround(own, groundOf(at, { roads: [arm(0, 5.06), ...roads.slice(1)], nodes, pads })));
});

test("the files are one for each half kilometre, and the index says what each holds", () => {
  const into = mkdtempSync(join(tmpdir(), "plans-")), rows = [[10, 10], [600, 10], [20, 30]].map((p) => packSpot(p, null, {})), index = writePlans(rows, into, { streets: "a", rules: "b" });
  assert.deepEqual(Object.entries(index.tiles).map(([t, v]) => [t, v.junctions]), [["0_0", 2], ["1_0", 1]]);
  assert.equal(JSON.parse(readFileSync(join(into, "1_0.json"))).rows[0].at[0], 600);
  assert.equal(tileOf(-1, 499), "-1_0");
  rmSync(into, { recursive: true });
});

test("docs/street-plans was made from the streets and the rules as they are now", () => {
  const index = JSON.parse(readFileSync(new URL("../docs/street-plans/index.json", import.meta.url)));
  assert.equal(index.schema, PLANS.schema);
  assert.deepEqual(index.made_from, madeFrom(), "run tools/build_street_plans.mjs again (its head says how)");
  for (const [t, { sha }] of Object.entries(index.tiles)) assert.equal(createHash("sha256").update(readFileSync(new URL(`../docs/street-plans/${t}.json`, import.meta.url))).digest("hex").slice(0, 16), sha, t);
});
