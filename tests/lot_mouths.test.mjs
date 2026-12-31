// The ways out of car parks: the kerb let down and what stands there carried aside (modules 13, 9, 18, 19; docs/202).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const m13 = src("13-photographed-facades.js"), from = m13.indexOf("const LOT_MOUTHS ="), to = m13.indexOf("window.kerbsideLotMouths =");
const inRing = (x, y, ring) => { let q = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) q = !q; return q; };
const far2 = (x, z, ax, az, bx, bz) => { const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1))); return (x - ax - vx * t) ** 2 + (z - az - vz * t) ** 2; };
//: A street along x at z = 0, 10 m wide, with a walk 3 m deep on its far side (z from 5 to 8). Ways come as [x, y north].
function world(lots = []) {
  const zones = [], street = [-100, 0, 100, 0, 5, null, { kind: "street" }, 5, 5], grid = { get: () => [street] };
  const make = new Function("xy", "isUnmarkedService", "insideStreetCarriageway", "renderedRoadWidth", "pavementSurfaceAt", "carriagewayGrid", "CARRIAGEWAY_CELL", "carriagewayHalfAt", "pointInRing", "distanceToSegmentSquared", "buildingAt", "DRIVEWAY_ZONES",
    `${m13.slice(from, to)}\nreturn { noteLotMouths, LOT_MOUTHS, LOT_ENTRIES, lotMouthsOf, lotMouthStats };`);
  const w = make((x, y) => [x, y], (way) => Boolean(way.service), (x, z) => Math.abs(z) < 5, () => 5, (x, z) => (z > 5 && z < 8 ? 0.18 : null), grid, 16, () => 5, inRing, far2, () => false, zones);
  w.LOT_ENTRIES.push(...lots); return { ...w, zones };
}
const way = (points, service = "driveway") => ({ kind: "street", service, points, osm_id: 1 });

test("a driveway that crosses the kerb gets one opening there, as deep as the walk, facing out", () => {
  const w = world(); w.noteLotMouths([way([[10, 0], [10, -30]])]);
  assert.equal(w.LOT_MOUTHS.length, 1); const m = w.LOT_MOUTHS[0];
  assert.ok(Math.abs(m.x - 10) < 0.01 && Math.abs(m.z - 5) < 0.01 && m.oz > 0.99 && m.through); assert.ok(m.depth >= 3 && m.depth < 3.6); assert.equal(m.half * 2, 5);
  assert.ok(inRing(10, 7, w.zones[0].ring) && !inRing(14, 7, w.zones[0].ring), "a driveway's ground, for trees and poles");
});
test("a way that stays in the road, or only brushes the kerb, has none; two lanes side by side are one opening", () => {
  const w = world(); w.noteLotMouths([way([[0, 0], [50, -2]]), way([[0, 0], [10, -6], [20, 0]])]); assert.equal(w.LOT_MOUTHS.length, 0);
  const two = world(); two.noteLotMouths([way([[10, 0], [10, -30]]), way([[15.5, 0], [15.5, -30]])]); assert.equal(two.LOT_MOUTHS.length, 1); assert.ok(two.LOT_MOUTHS[0].half * 2 > 10);
});
test("a lot no way reaches has its opening in the middle of its frontage; a lot with a way has only that", () => {
  const ring = [[0, 8], [40, 8], [40, 40], [0, 40]], lot = { x: 20, z: 8, nx: 0, nz: 1, ring, reach: 12, id: "L" };
  const alone = world([lot]); alone.noteLotMouths([]); assert.equal(alone.LOT_MOUTHS.length, 1); assert.ok(Math.abs(alone.LOT_MOUTHS[0].x - 20) < 0.01); assert.equal(alone.lotMouthsOf(ring).length, 1);
  const served = world([lot]); served.noteLotMouths([way([[5, 0], [5, -20]], "access")]); assert.equal(served.LOT_MOUTHS.length, 1); assert.ok(Math.abs(served.LOT_MOUTHS[0].x - 5) < 0.01);
});
test("the page notes them before the pads, and lets the walk, the kerb and the walker down there", () => {
  const m15 = src("15-interchanges-every-deck-s-height.js"), m19 = src("19-the-dropped-kerb-at-every.js");
  assert.ok(m15.indexOf("noteLotMouths(DATA.ways)") > 0 && m15.indexOf("noteLotMouths(DATA.ways)") < m15.indexOf("for (const pad of deferredTactilePads) {"));
  assert.ok(m19.includes("for (const drop of typeof LOT_MOUTHS") && (m19.match(/d\.through \? 0 :/g) || []).length >= 1 && m13.includes("d.through ? 0 :"));
  assert.ok(src("09-where-openstreetmap-says-there-is.js").includes("padOffLotMouth(placeTactilePad("));
});
test("the trees wait for the streets as long as they take: an export needs an hour, and stood them on walk a corner had cut away", () => {
  const m18 = src("18-inside-the-parks-playgrounds-dog.js"), at = m18.indexOf("let walkSquares = null;"), wait = m18.slice(at, at + 500);
  assert.ok(wait.includes("while (!laid && !window.kerbsideBoot?.error)") && !/60000/.test(wait)); assert.ok(at < m18.indexOf("lineUpKerbTrees(trees, survey.api"));
});
