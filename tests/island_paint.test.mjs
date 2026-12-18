// The paint round the islands (module 15, docs/99): a line that meets an island is led off it on a
// ten-to-one taper and runs past a hand's breadth off its kerb; the double yellow parts round a
// median's nose with bars across the gap ahead of it; a line that would have to move too far
// stops short of the nose. Nothing painted is left on an island.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- island paint (tests/island_paint.test.mjs) ----"), b = M15.indexOf("//: ---- island paint end ----");
assert.ok(a > 0 && b > a, "the island paint block is marked");
// The page's frame: one degree of either is 100 km here, simply; z is south.
const make = (islands, carriageway = () => true) => new Function("SURVEYED_ISLANDS", "insideCarriageway", `
  const window = {}, midLon = 0, midLat = 0, metersPerLon = 1e5, metersPerLat = 1e5, MARK_W = 0.102;
  const xy = (lon, lat) => [(lon - midLon) * metersPerLon, (lat - midLat) * metersPerLat];
  function wayLength(p) { let t = 0; for (let i = 1; i < p.length; i += 1) { const [x1, y1] = xy(...p[i - 1]), [x2, y2] = xy(...p[i]); t += Math.hypot(x2 - x1, y2 - y1); } return t; }
  function densifyWay(p, m) { const out = [p[0]]; for (let i = 1; i < p.length; i += 1) { const [ax, ay] = xy(...p[i - 1]), [bx, by] = xy(...p[i]); const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / m)); for (let k = 1; k <= n; k += 1) out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n]); } return out; }
  function pointInRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
  function distanceToSegmentSquared(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0; const x = ax + dx * t - px, z = az + dz * t - pz; return x * x + z * z; }
  ${M15.slice(a, b)}
  return { ISLAND_PAINT, kbPaintAroundIslands, kbCentreHatch, islandNearPaint, islandPaintStats, kbOffIslands, kbSegmentsOffIslands };`)(islands.map((ring) => ({ ring,
  x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])), z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) })), carriageway);
// x/z (z south) to the lon/lat the paint is in.
const ll = ([x, z]) => [x / 1e5, -z / 1e5];
const xz = ([lon, lat]) => [lon * 1e5, -lat * 1e5];
// A street running east along z = 0, 120 m.
const street = (off = 0) => [ll([0, off]), ll([120, off])];
// A median 1.6 m wide on the line from x 50 to x 70, its nose pointed.
const median = [[48, 0], [50, -0.8], [70, -0.8], [72, 0], [70, 0.8], [50, 0.8]];

test("a line nowhere near an island is painted as it was", () => {
  const K = make([median]);
  const r = K.kbPaintAroundIslands(street(-6), "lane");
  assert.equal(r.runs.length, 1);
  assert.equal(r.xz, null);
});

test("the double yellow parts round a median's nose, a taper each side, and back", () => {
  const K = make([median]), apart = 0.102;
  const up = K.kbPaintAroundIslands(street(-apart), "centre"), down = K.kbPaintAroundIslands(street(apart), "centre");
  for (const r of [up, down]) {
    assert.equal(r.runs.length, 1, "one line, unbroken: led round, not cut");
    for (const p of r.runs[0]) assert.equal(K.islandNearPaint(...xz(p), K.ISLAND_PAINT.clear_m * 0.5), null, `paint at ${xz(p)} on the island`);
  }
  // Each to its own side: the north line (z < 0) further north beside the median, the south one south.
  const at = (r, x) => { let best = null; for (const p of r.runs[0]) { const q = xz(p); if (!best || Math.abs(q[0] - x) < Math.abs(best[0] - x)) best = q; } return best; };
  assert.ok(at(up, 60)[1] < -0.8 - 0.25, `north line beside the median at ${at(up, 60)}`);
  assert.ok(at(down, 60)[1] > 0.8 + 0.25, `south line beside the median at ${at(down, 60)}`);
  // A taper ten along for one across: halfway along the lead-in, about half the shift.
  const shift = Math.abs(at(up, 60)[1] + apart), lead = shift * 10;
  const mid = at(up, 48 - lead / 2);
  assert.ok(Math.abs(Math.abs(mid[1] + apart) - shift / 2) < 0.25, `halfway along the taper ${mid} for a shift of ${shift}`);
  assert.ok(Math.abs(at(up, 20)[1] + apart) < 1e-6, "back on its line well clear of it");
  // And yellow bars across the widening gap, ahead of the nose only.
  const bars = K.kbCentreHatch(up, down, apart);
  assert.ok(bars.length >= 2, `bars: ${bars.length}`);
  for (const bar of bars) for (const p of bar) { const [x] = xz(p); assert.ok(x < 50 || x > 70, `a bar at x ${x} is on the island's length`); }
});

test("a lane line meeting an island it cannot clear stops short of the nose", () => {
  // A wide pork chop straight across the lane line's path.
  const chop = [[40, -6], [60, -6], [60, 2], [40, 2]];
  const K = make([chop]);
  const r = K.kbPaintAroundIslands(street(-1.5), "lane");
  assert.equal(r.runs.length, 2, "before it and after it");
  const ends = r.runs.map((run) => run.map(xz));
  assert.ok(ends[0].at(-1)[0] <= 40 - K.ISLAND_PAINT.clear_m - 0.5, `stops short: ${ends[0].at(-1)}`);
  assert.ok(ends[1][0][0] >= 60 + K.ISLAND_PAINT.clear_m + 0.5, `starts past it: ${ends[1][0]}`);
});

test("a line led off an island but out of the carriageway is not painted there", () => {
  const K = make([median], (x, z) => Math.abs(z) < 1.0);
  const r = K.kbPaintAroundIslands(street(-0.1), "centre");
  for (const run of r.runs) for (const p of run) { const [x, z] = xz(p); assert.ok(Math.abs(z) < 1.0 + 1e-6 || x < 30 || x > 90, `${x},${z}`); }
});

// Paint that stops at an island's kerb rather than going round it (12-04 probe of the City: 2,898
// paint triangles still on islands, all module 16's lines across the roadway filled to the kerbs
// down Marina Boulevard's lit median, and a bike lane's edge over a median's nose).
test("lines across the filled roadway and bike lanes are cut where they cross an island", () => {
  const K = make([median]);
  const segs = K.kbSegmentsOffIslands([[[0, 0], [120, 0]], [[0, -6], [120, -6]]]);
  assert.ok(segs.some((s) => Math.abs(s[0][1] + 6) < 1e-9 && s[1][0] - s[0][0] > 119.9), "the line clear of it untouched");
  const cut = segs.filter((s) => Math.abs(s[0][1]) < 1e-9);
  assert.equal(cut.length, 2, "the line through it in two");
  for (const [p, q] of cut) for (let t = 0; t <= 1; t += 0.05) assert.equal(K.islandNearPaint(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0.05), null);
  assert.ok(cut[0][1][0] > 46 && cut[1][0][0] < 74, "up to its kerb at each end");
  const lanes = K.kbOffIslands(street(0));
  assert.equal(lanes.length, 2);
  for (const run of lanes) for (const p of run) assert.equal(K.islandNearPaint(...xz(p), 0.05), null);
  assert.equal(K.kbOffIslands(street(-6)).length, 1, "beside it, kept whole");
});

test("the lines across the filled roadway are painted after every island is laid, and cut by all of them", () => {
  const M16 = readFileSync(new URL("../src/smc/renderer/page/module/16-the-rest-of-the-roadway.js", import.meta.url), "utf8");
  // Held while the roadway is filled; the twin dividers are laid after that, in the same module.
  assert.match(M16, /KB_FILL_LINES_PENDING = lines;\n  return counts;/);
  const laid = M16.indexOf("const officialIslandsLaid = addClosedOfficialIslandSurfaces();"), painted = M16.indexOf("\nemitFillLines();");
  assert.ok(laid > 0 && painted > laid, "painted once the islands are laid");
  // (Cut after they are cleared of the junctions and median openings: docs/136a.)
  assert.match(M16, /kbSegmentsOffIslands\(clear, 0\.1, \[\.\.\.SURVEYED_ISLANDS, \.\.\.laid\]\)/);
  // Bike lanes stop at an island's kerb in both places they are drawn.
  const M06 = readFileSync(new URL("../src/smc/renderer/page/module/06-the-curb-ramps-the-inventory.js", import.meta.url), "utf8");
  assert.match(M06, /splitAtMappedCrossings\(run\.points\)\.flatMap\(\(p\) => \(typeof kbOffIslands === "function" \? kbOffIslands\(p\) : \[p\]\)\)/);
  assert.match(M15, /for \(const piece of kbOffIslands\(offsetWay\(lane, side \* bikePaintEdgeOffset\(trackWidth\)\)\)\)/);
});
