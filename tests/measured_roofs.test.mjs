// The measured roofs laid over a house's outline (module 12 measuredRoofGeometry, tools/build_measured_roofs.py).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const three = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url);
const skip = existsSync(three) ? false : "three is not installed (npm ci in tools/unreal)";
const root = new URL("../", import.meta.url), text = (p) => readFileSync(new URL(p, root), "utf8");
const source = text("src/smc/renderer/page/module/12-what-a-roof-is-made.js");
const from = source.indexOf("function measuredRoofGeometry"), body = source.slice(from, source.indexOf("\n}\n", from) + 2);
const saved = JSON.parse(text("docs/sf-corridor-measured-roofs.json"));

async function made() {
  const THREE = await import(three), { bbox } = saved, lon0 = (bbox.west + bbox.east) / 2, lat0 = (bbox.south + bbox.north) / 2;
  const xy = (lon, lat) => [(lon - lon0) * 111320 * Math.cos(lat0 * Math.PI / 180), (lat - lat0) * 111320];
  return { xy, roofOf: new Function("THREE", "xy", "BAY_M", `${body}; return measuredRoofGeometry;`)(THREE, xy, 3) };
}
const plan = (g) => { const p = g.getAttribute("position").array; let up = 0, down = 0; for (let i = 0; i < p.length; i += 9) { const s = ((p[i + 3] - p[i]) * -(p[i + 8] - p[i + 2]) + (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i])) / 2; if (s > 0) up += s; else down -= s; } return { up, down }; };

test("a gable over a plain house: two slopes, two gable ends, the ridge where it was measured", { skip }, async () => {
  const THREE = await import(three), xy = (x, y) => [x, y], roofOf = new Function("THREE", "xy", "BAY_M", `${body}; return measuredRoofGeometry;`)(THREE, xy, 3);
  // 8 m by 12 m, the ridge along the 12 m side at 4 m in, eaves at 6 m, slope 0.5: the ridge at 8 m.
  const points = [[0, 0], [8, 0], [8, 12], [0, 12], [0, 0]], entry = { planes: [[0.5, 0, 6], [-0.5, 0, 10]] };
  for (const ring of [points, [...points].reverse()]) {
    const moved = ring[0], shifted = { planes: entry.planes.map(([a, b, c]) => [a, b, c + a * moved[0] + b * moved[1]]) };
    const { roof, gables } = roofOf({ points: ring }, shifted, 6, 10);
    const ys = [...roof.getAttribute("position").array].filter((_, i) => i % 3 === 1);
    assert.ok(Math.abs(Math.max(...ys) - 18) < 1e-4 && Math.abs(Math.min(...ys) - 16) < 1e-4);
    assert.ok(Math.abs(plan(roof).up - 96) < 1e-3 && plan(roof).down < 1e-6, "covers the house once, facing up");
    const p = gables.getAttribute("position").array; let area = 0;
    for (let i = 0; i < p.length; i += 9) area += Math.hypot((p[i + 4] - p[i + 1]) * (p[i + 8] - p[i + 2]) - (p[i + 5] - p[i + 2]) * (p[i + 7] - p[i + 1]), (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]), (p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i])) / 2;
    assert.ok(Math.abs(area - 16) < 1e-3, `two gable ends of 8 m2, got ${area}`);
  }
});

test("every measured roof covers its own outline once, between its eaves and its top", { skip }, async () => {
  const { xy, roofOf } = await made(), world = JSON.parse(text("docs/sf-corridor-3d.json"));
  let n = 0;
  for (const f of world.ways) {
    const e = f.kind === "building" && saved.buildings[String(f.osm_id)];
    if (!e) continue;
    const ring = f.points.map((p) => xy(...p)), area = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    const { roof } = roofOf(f, e, e.eave_m, 0), { up, down } = plan(roof), ys = roof.getAttribute("position").array.filter((_, i) => i % 3 === 1);
    assert.ok(Math.abs(up - area) < Math.max(0.05, area * 0.005) && down < 0.01, `${f.osm_id}: ${up.toFixed(2)} of ${area.toFixed(2)} m2`);
    assert.ok(ys.every((y) => Number.isFinite(y) && y >= e.eave_m - 0.02 && y <= e.top_m + 1.2), `${f.osm_id} stays between eaves and top`);
    n += 1;
  }
  assert.equal(n, saved.told.drawn);
  assert.ok(saved.told.off_m < saved.told.flat_off_m / 2, "nearer the laser than the flat tops were");
});

test("a pitched front with a flat rear: two pieces, the step between them closed, the house covered once", { skip }, async () => {
  const THREE = await import(three), xy = (x, y) => [x, y], roofOf = new Function("THREE", "xy", "BAY_M", `${body}; return measuredRoofGeometry;`)(THREE, xy, 3);
  // 8 m wide, 12 deep: over the front 5 m a gable, its ridge across the street's way at 2.5 m deep and 8 m up; behind it flat, at the walls' top.
  const points = [[0, 0], [8, 0], [8, 12], [0, 12], [0, 0]], front = { within: [[0, -1, 5]], planes: [[0, 0.8, 6], [0, -0.8, 10]] };
  const areaOf = (p) => { let a = 0; for (let i = 0; i < p.length; i += 9) a += Math.hypot((p[i + 4] - p[i + 1]) * (p[i + 8] - p[i + 2]) - (p[i + 5] - p[i + 2]) * (p[i + 7] - p[i + 1]), (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]), (p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i])) / 2; return a; };
  const level = roofOf({ points }, { pieces: [front, { within: [[0, 1, -5]], planes: [[0, 0, 6]] }] }, 6, 0);
  assert.ok(Math.abs(plan(level.roof).up - 96) < 1e-3 && plan(level.roof).down < 1e-6);
  assert.ok(Math.abs(areaOf(level.gables.getAttribute("position").array) - 2 * 5) < 1e-3, "two gable ends of 5 m2, no step");
  // The rear a metre up: a wall of a metre round its own three sides, and one along the step. The gable's ends stay.
  const raised = roofOf({ points }, { pieces: [front, { within: [[0, 1, -5]], planes: [[0, 0, 7]] }] }, 6, 0);
  assert.ok(Math.abs(areaOf(raised.gables.getAttribute("position").array) - (10 + 7 + 7 + 8 + 8)) < 0.01, String(areaOf(raised.gables.getAttribute("position").array)));
});

test("no roof has a hole in it: its slopes, ends and steps close over the walls' top", { skip }, async () => {
  const { xy, roofOf } = await made(), world = JSON.parse(text("docs/sf-corridor-3d.json")); let looked = 0; const open = [];
  for (const f of world.ways) {
    const e = f.kind === "building" && saved.buildings[String(f.osm_id)]; if (!e?.pieces) continue;
    const { roof, gables } = roofOf(f, e, e.eave_m, 0), sum = [0, 0];
    // Every face as an arrow, as long as it is large, pointing out of the house: over a level floor what points north, south, east
    // and west comes to nothing where the shape is shut, and to the size of the hole where it is not.
    for (const p of [roof.getAttribute("position").array, gables?.getAttribute("position").array || []]) for (let i = 0; i < p.length; i += 9) {
      const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], v = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
      sum[0] += (u[1] * v[2] - u[2] * v[1]) / 2; sum[1] += (u[0] * v[1] - u[1] * v[0]) / 2;
    }
    looked += 1; if (Math.hypot(...sum) > 0.25) open.push(`${f.osm_id}: ${Math.hypot(...sum).toFixed(2)} m2`);
  }
  assert.ok(looked > 800, `${looked} looked at`);
  assert.deepEqual(open.slice(0, 8), [], `${open.length} of ${looked} are open`);
});
