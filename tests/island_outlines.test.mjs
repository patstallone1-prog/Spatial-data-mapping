// Kerb islands' outlines tidied before they are raised (module 16 tidyIslandRing): a side
// length minimum and a limit on sides, allowing for arcs; a sharp end one clean point; a traced
// staircase or a divider's 0.25 m stations one continuous edge down each side; and a drawn
// island's own corners kept.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const M16 = fs.readFileSync(new URL("../src/smc/renderer/page/module/16-the-rest-of-the-roadway.js", import.meta.url), "utf8");
const src = M16.slice(M16.indexOf("//: An island's outline tidied before it is raised"), M16.indexOf("function addClosedOfficialIslandSurfaces()"));
const N = new Function(`${src}\nreturn { tidyIslandRing, ISLAND_TIDY, islandRingArea, islandRingSimple, islandRingJogs };`)();
const T = N.ISLAND_TIDY;

const sides = (r) => r.map((p, i) => Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]));
const area = (r) => Math.abs(N.islandRingArea(r));
const segd = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz, t = ll ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / ll)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
const dev = (from, to) => Math.max(...from.map((p) => Math.min(...to.map((q, i) => segd(p, q, to[(i + 1) % to.length])))));

test("a traced staircase strip comes out with one straight edge down each side", () => {
  // 30 m by 1.6 m, its sides stepping 0.3 m in and out every 1.5 m (a photograph's pixels).
  const top = [], bottom = [];
  for (let x = 0; x <= 30; x += 1.5) { const s = (x / 1.5) % 2 ? 0.3 : 0; top.push([x, 1.6 - s], [x + 1.5, 1.6 - s]); bottom.push([x, s], [x + 1.5, s]); }
  const ring = [...bottom, ...top.reverse()];
  assert.ok(N.islandRingJogs(ring) >= T.jogs_min, "read as ragged");
  const t = N.tidyIslandRing(ring);
  assert.notEqual(t, ring);
  assert.ok(t.length <= 12, `${t.length} sides`);
  // Each long side is one straight edge down the steps' middle: every vertex on one of two lines.
  for (const p of t) assert.ok(Math.abs(p[1] - 0.15) < 0.08 || Math.abs(p[1] - 1.45) < 0.08, `vertex at ${p}`);
  assert.ok(Math.abs(area(t) - area(ring)) < 0.15 * area(ring));
});

test("a wedge's splintered tip closes to one clean point, its sides kept", () => {
  // A gore island 20 m long, 3 m wide at its back, its tip ragged with short slivers.
  const ring = [[0, 0], [20, 1.3], [20.15, 1.42], [20.3, 1.45], [20.32, 1.55], [20.2, 1.6], [20.05, 1.7], [0, 3]];
  const t = N.tidyIslandRing(ring);
  assert.ok(t.length <= 4, `${t.length} corners: ${JSON.stringify(t)}`);
  assert.ok(Math.min(...sides(t)) >= Math.min(T.side_min_m, T.side_of_size * Math.sqrt(area(ring))) - 1e-9);
  // The tip within half a metre of where the slivers were, and nowhere further out.
  const tip = t.reduce((a, b) => (b[0] > a[0] ? b : a));
  assert.ok(tip[0] > 19.8 && tip[0] < 20.9, `tip at ${tip}`);
  assert.ok(dev(t, ring) < 0.6 && dev(ring, t) < 0.6);
});

test("a divider read every quarter metre is one continuous edge each side, its noses still round", () => {
  // dividerPieces' shape: a half circle of 0.6 m at each end, stations every 0.25 m with a
  // centimetre of wobble between them.
  const r0 = 0.6, L = 40, left = [], right = [];
  for (let k = 0; k <= 8; k += 1) { const th = (Math.PI / 2) * (k / 8), a = r0 - r0 * Math.cos(th), w = r0 * Math.sin(th); if (!k) { left.push([a, 0]); continue; } left.push([a, w]); right.push([a, -w]); }
  for (let a = r0 + 0.25; a < L - r0; a += 0.25) { const j = 0.01 * Math.sin(a * 7); left.push([a, r0 + j]); right.push([a, -r0 + j]); }
  for (let k = 8; k >= 0; k -= 1) { const th = (Math.PI / 2) * (k / 8), a = L - r0 + r0 * Math.cos(th), w = r0 * Math.sin(th); if (!k) { left.push([a, 0]); continue; } left.push([a, w]); right.push([a, -w]); }
  const ring = left.concat(right.reverse());
  const t = N.tidyIslandRing(ring);
  assert.ok(ring.length > 300 && t.length < 50, `${ring.length} -> ${t.length}`);
  // The sides: no vertex along the body but at the noses' ends.
  const body = t.filter((p) => p[0] > r0 + 0.5 && p[0] < L - r0 - 0.5);
  assert.equal(body.length, 0, JSON.stringify(body));
  // The noses kept round: several vertices within each nose, none more than 3 cm off the circle.
  for (const cx of [r0, L - r0]) {
    const nose = t.filter((p) => Math.abs(p[0] - cx) <= r0 + 1e-6 && (cx < 1 ? p[0] <= cx : p[0] >= cx));
    assert.ok(nose.length >= 7, `nose at ${cx}: ${nose.length}`);
    for (const p of nose) assert.ok(Math.abs(Math.hypot(p[0] - cx, p[1]) - r0) < 0.03);
  }
});

test("a drawn island keeps its corners: an L-shaped refuge is left as it is", () => {
  const ring = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 7], [0, 7]];
  assert.deepEqual(N.tidyIslandRing(ring), ring);
});

test("a small rounded refuge keeps its shape, and no island has more sides than its limit", () => {
  // A 3 m teardrop: a half circle of radius 1.2 and a point.
  const ring = [];
  for (let k = 0; k <= 16; k += 1) { const th = Math.PI / 2 + Math.PI * k / 16; ring.push([1.2 * Math.cos(th), 1.2 * Math.sin(th)]); }
  ring.push([2.4, 0]);
  const t = N.tidyIslandRing(ring);
  assert.ok(dev(ring, t) < 0.15 && Math.abs(area(t) - area(ring)) < 0.08 * area(ring));
  // Limits: sides_base plus one per curve_deg_per_side of arc, at most sides_max.
  assert.ok(t.length <= T.sides_base + Math.ceil(180 / T.curve_deg_per_side) + 1);
  assert.ok(T.sides_max >= T.sides_base && T.side_min_m >= 0.5 && T.curve_side_min_m < T.side_min_m);
  // And every island is laid through it (module 16 addClosedOfficialIslandSurfaces).
  assert.match(M16, /ring: ISLAND_TIDY\.on \? tidyIslandRing\(ring\) : ring/);
  assert.match(M16, /for \(const \{ ring \} of shaped\) \{/);
});
