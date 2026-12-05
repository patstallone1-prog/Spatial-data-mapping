// The property fence walked once along its line (docs/property-fences.mjs planLine): continuous
// except at walls, roads and ways in; exact ends on a building's wall; and at a building's front,
// turned square in to the building instead of stopping in the open or running on across the front
// (Marina Middle School, 2026-12-04).
import assert from "node:assert/strict";
import { test } from "node:test";
import { planLine, ringInside } from "../docs/property-fences.mjs";

// A 40 x 30 lot: x 0..40, z 0..30. Its building stands back 8 m from the z = 0 line, from x = 12
// to x = 30 (z 8..22); the street runs along z < 0. A driveway crosses the line at x 34..37 (z = 0).
// A neighbour's house stands on the x = 40 line from z = 10 to z = 20.
const ring = [[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]];
const inBuilding = (x, z) => x >= 12 && x <= 30 && z >= 8 && z <= 22;
const neighbour = (x, z) => x >= 39.8 && x <= 46 && z >= 10 && z <= 20;
const street = (x, z) => z < -0.5;
function classify(x, z, ux, uz, nx, nz) {
  if (neighbour(x, z) || neighbour(x - nx * 0.4, z - nz * 0.4)) return "wall";
  if (x >= 34 && x <= 37 && Math.abs(z) < 0.3) return "way";
  // A front: the building within 24 m inward, the street within 10 m outward.
  for (let d = 1; d <= 24; d += 0.5) if (inBuilding(x + nx * d, z + nz * d)) {
    for (let e = 1; e <= 10; e += 1) if (street(x - nx * e, z - nz * e)) return "front";
    break;
  }
  return "fence";
}
const frontDepth = (x, z, nx, nz) => { for (let d = 0.25; d <= 24; d += 0.05) if (inBuilding(x + nx * d, z + nz * d)) return d; return null; };

test("a ring's own side is found from its turning", () => {
  assert.equal(ringInside(ring), 1);
  assert.equal(ringInside(ring.slice().reverse()), -1);
});

test("the fence runs round the lot, stops at the neighbour's wall, opens at the driveway and turns in to the building at its front", () => {
  const plan = planLine(ring, classify, { frontDepth });
  assert.equal(plan.openings.length, 1, "one way in: the driveway");
  const o = plan.openings[0];
  assert.ok(Math.abs(Math.min(o.a[0], o.b[0]) - 34) < 0.1 && Math.abs(Math.max(o.a[0], o.b[0]) - 37) < 0.1, `the opening's posts at the drive's sides: ${o.a} ${o.b}`);
  assert.equal(plan.connectors, 2, "turned in at both ends of the front");
  // No fence along the front (x 12..30 on z = 0).
  for (const run of plan.runs) for (let i = 1; i < run.points.length; i += 1) {
    const [a, b] = [run.points[i - 1], run.points[i]];
    if (Math.abs(a[1]) < 0.01 && Math.abs(b[1]) < 0.01) {
      const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
      assert.ok(hi <= 12.05 || lo >= 29.95, `fence across the front: ${lo}..${hi}`);
    }
  }
  // Each turn-in ends on the building's wall (z = 8), at its corners' x.
  const ends = plan.runs.flatMap((r) => [r.points[0], r.points.at(-1)]).filter((p) => Math.abs(p[1] - 8) < 0.1);
  assert.equal(ends.length, 2, `two ends on the building's front wall: ${JSON.stringify(plan.runs.map((r) => [r.points[0], r.points.at(-1)]))}`);
  assert.ok(ends.some((p) => Math.abs(p[0] - 12) < 0.1) && ends.some((p) => Math.abs(p[0] - 30) < 0.1));
  // The neighbour's wall: the fence stops exactly where it starts and starts again where it ends.
  const onEast = plan.runs.flatMap((r) => [r.points[0], r.points.at(-1)]).filter((p) => Math.abs(p[0] - 40) < 0.05);
  assert.ok(onEast.some((p) => Math.abs(p[1] - 10) < 0.45) && onEast.some((p) => Math.abs(p[1] - 20) < 0.45), JSON.stringify(onEast));
});

test("noise along the line does not fragment the fence", () => {
  // A scatter of single half-metre "walls" (a mapped kerb, a sign) along the back line.
  const noisy = (x, z, ux, uz, nx, nz) => (Math.abs(z - 30) < 0.01 && Math.floor(x) % 7 === 3 && x % 1 < 0.5 ? "wall" : classify(x, z, ux, uz, nx, nz));
  const plan = planLine(ring, noisy, { frontDepth });
  const back = plan.runs.filter((r) => r.points.some((p) => Math.abs(p[1] - 30) < 0.01));
  assert.equal(back.length, 1, "the back line is one fence");
});

test("a line with nothing in the way is one whole fence", () => {
  const plan = planLine(ring, () => "fence");
  assert.equal(plan.runs.length, 1); assert.ok(plan.runs[0].whole);
});
