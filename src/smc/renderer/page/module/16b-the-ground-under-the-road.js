// ---- the ground under the road: no bare ground between what is laid ----
//
// The roadway is laid from the streets' centre lines (ribbons, junction boxes) and the islands
// and pavements from the kerbs; where two of them do not quite meet -- beside an island, along a
// divider, at the foot of a kerb, at the end of a ribbon the page's own carriageway test still
// calls road -- the hill's bare ground showed through as small grey patches (2026-12-05: "little
// bits of gray keep popping up between road island shapes and near road dividers ... bits on a
// curb edge"). Module 18 fills a gap shut in on every side on a half-metre grid; a sliver
// narrower than its cells, or one that leaks out to open ground, is left.
//
// Here every place is given what it would be if what is laid on it had a hole: drawn under the
// surfaces, so it shows only where nothing else is laid (docs/111).
//
//  - **Asphalt under the carriageway.** The page's own carriageway (insideCarriageway: each
//    street's centre line at its rendered width) as a sheet 3 cm under the road's top, in the
//    road's own material and merge bucket (no draw of its own): holes in the roadway are road.
//  - **Asphalt at its edges, low.** A band either side of the kerb line and a cap at each end of
//    a way, just under the ground covers (a lawn, a yard, a plaza wins over it), so a gap at the
//    foot of a kerb or at a ribbon's end is road and not ground.
//  - **Concrete round an island.** A band a quarter metre either side of each island's outline,
//    over the asphalt sheet and under the road: a gap beside an island is split between the two
//    -- the half next to the island is its concrete, the rest road.
//
// Each is cut on the same terrain grid as the road (TERRAIN_REFINE_BY_SURFACE), so it lies
// parallel to it and cannot come up through it. ``kerbsideGapAudit`` (below) is the test: a
// top-down picture of what is laid, with nothing under it, and every bare pixel the page calls
// road, pavement or island counted.
const UNDER_ROAD = {
  //: The sheet's top under the road's top, and how far past the rendered width it runs (under
  //: the kerb's foot).
  sheet_drop_m: 0.03, sheet_margin_m: 0.05,
  //: The low edge band: from this far inside the kerb line to this far outside it, at this height
  //: (under every ground cover: INFERRED_Y 0.011 is the lowest).
  edge_in_m: 0.4, edge_out_m: 0.25, edge_y: 0.005,
  //: An end cap's sides (a half disc).
  cap_steps: 12,
  //: The island band: either side of its outline, its top under the road's.
  island_band_m: 0.25, island_drop_m: 0.015, island_step_m: 1.0,
  //: The kerbside fill: a band this far out from every kerb line, on cells this wide, each the
  //: nearer of the walk and the road (searched out to the band's width, every half metre); the
  //: walk's at walk_y, the road's at the edge band's, both under every ground cover; lapped.
  side_m: 3.0, cell_m: 0.5, walk_y: 0.007, lap_m: 0.2,
};
const underRoadStats = { ways: 0, caps: 0, islands: 0, skipped: 0, ms: 0, side_walk_m2: 0, side_road_m2: 0, side_ms: 0 };

//: ---- under-road geometry (pure) ----
//: The mitred left and right edges of a path (x, z) at offsets ``inner`` and ``outer`` (m, per
//: point) from it: positive to the left. Joins at most twice the offset (a hairpin's spike).
function underRoadEdges(path, offsetAt) {
  const out = [];
  for (let i = 0; i < path.length; i += 1) {
    const p = path[Math.max(0, i - 1)], n = path[Math.min(path.length - 1, i + 1)];
    let tx = n[0] - p[0], tz = n[1] - p[1];
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    // The bisector's scale: the incoming segment's normal against the join's.
    let scale = 1;
    if (i > 0 && i < path.length - 1) {
      const ax = path[i][0] - p[0], az = path[i][1] - p[1], al = Math.hypot(ax, az) || 1;
      const cos = (-az / al) * -tz + (ax / al) * tx;
      scale = Math.min(2, 1 / Math.max(0.5, cos));
    }
    out.push([-tz * scale, tx * scale]);
  }
  return path.map(([x, z], i) => { const o = offsetAt(i); return [x + out[i][0] * o, z + out[i][1] * o]; });
}
function underRoadSink() { return { position: [], uv: [], index: [] }; }
function underRoadQuad(sink, a, b, c, d, y) {
  const base = sink.position.length / 3;
  for (const [x, z] of [a, b, c, d]) { sink.position.push(x, y, z); sink.uv.push(x / 8, z / 8); }
  sink.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
}
function underRoadFan(sink, cx, cz, r, from, y, steps) {
  // A half disc beyond an end: ``from`` the bearing straight out of the way.
  const base = sink.position.length / 3;
  sink.position.push(cx, y, cz); sink.uv.push(cx / 8, cz / 8);
  for (let k = 0; k <= steps; k += 1) {
    const a = from - Math.PI / 2 + (Math.PI * k) / steps, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    sink.position.push(x, y, z); sink.uv.push(x / 8, z / 8);
  }
  for (let k = 0; k < steps; k += 1) sink.index.push(base, base + k + 2, base + k + 1);
}
//: ---- under-road geometry end ----
//: The pavement shapes the walk fill has drawn (for kerbsideGroundAt's ``shapes``).
const underFilled = new WeakSet();
//: (Where a parking strip down the middle was freed of its old island -- module 15
//: centreParkingFreedAt -- the old island's pavement under it is not laid: docs/135c.)
const FREED_SAMPLES = [[1 / 3, 1 / 3], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8], [0.5, 0.25], [0.25, 0.5], [0.45, 0.45]];
function underRoadMesh(sink, material, surface) {
  if (!sink.position.length) return null;
  // (The walk's concrete only: none where a parking strip's ground was freed of its old island.)
  if (surface === "walk_fill_underlay" && typeof centreParkingFreedAt === "function" && typeof CENTRE_PARKING_STRIPS !== "undefined" && CENTRE_PARKING_STRIPS.size) {
    const P = sink.position, keep = [];
    for (let t = 0; t + 2 < sink.index.length; t += 3) {
      const a = sink.index[t] * 3, b = sink.index[t + 1] * 3, c = sink.index[t + 2] * 3;
      let n = 0;
      for (const [u, w] of FREED_SAMPLES) if (centreParkingFreedAt(P[a] + (P[b] - P[a]) * u + (P[c] - P[a]) * w, P[a + 2] + (P[b + 2] - P[a + 2]) * u + (P[c + 2] - P[a + 2]) * w)) n += 1;
      if (n * 2 > FREED_SAMPLES.length) { underRoadStats.freed_cut = (underRoadStats.freed_cut || 0) + 1; continue; }
      keep.push(sink.index[t], sink.index[t + 1], sink.index[t + 2]);
    }
    sink.index = keep;
    if (!keep.length) return null;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(sink.position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(sink.uv, 2));
  geometry.setIndex(sink.index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.surface = surface;
  return mesh;
}

//: (``?underroad=off`` leaves it out: the gap audit's "before".)
const UNDER_ROAD_OFF = /[?&]underroad=off\b/.test(globalThis.location?.search || "");
function layUnderRoad() {
  if (typeof MERGED === "undefined" || HEADSET || UNDER_ROAD_OFF) return null;
  const U = UNDER_ROAD, t0 = performance.now();
  // Cut on the road's grid (module 02), so the bands stay parallel to what they lie under.
  TERRAIN_REFINE_BY_SURFACE.island_underlay = TERRAIN_REFINE_BY_SURFACE.road || [2.0, 0, 2.0, true];
  TERRAIN_REFINE_BY_SURFACE.road_edge_underlay = TERRAIN_REFINE_BY_SURFACE.road || [2.0, 0, 2.0, true];
  const sheetY = ROAD_TOP_M - U.sheet_drop_m;
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !way.points || way.points.length < 2) continue;
    // At grade only: a deck or a bridge has its own underside, a tunnel is under the hill.
    if (isUndergroundWay(way) || isRoadTunnel(way) || way.bridge || Number(way.layer) > 0
        || CENTRAL_FREEWAY_WAYS.includes(way) || BRIDGE_LIFTS.get(way)) { underRoadStats.skipped += 1; continue; }
    const lonlat = densifyWay(way.points);
    const along = way._spans ? alongDistances(lonlat) : null;
    const whole = renderedRoadWidth(way) / 2;
    const path = [], halves = [];
    lonlat.forEach(([lon, lat], k) => {
      const [x, y] = xy(lon, lat), last = path[path.length - 1];
      if (last && Math.hypot(x - last[0], -y - last[1]) < 0.05) return;
      path.push([x, -y]); halves.push(along ? halfWidthAt(way, along[k]) : whole);
    });
    if (path.length < 2) continue;
    // The way's own lift (a road in a cut follows the cut: module 15's choice for this way).
    WAY_LIFT = wayFollowsCut(way) ? cutRibbonLiftAt : null;
    const sheet = underRoadSink(), edge = underRoadSink();
    const L = underRoadEdges(path, (i) => halves[i] + U.sheet_margin_m), R = underRoadEdges(path, (i) => -(halves[i] + U.sheet_margin_m));
    const Lin = underRoadEdges(path, (i) => Math.max(0, halves[i] - U.edge_in_m)), Lout = underRoadEdges(path, (i) => halves[i] + U.edge_out_m);
    const Rin = underRoadEdges(path, (i) => -Math.max(0, halves[i] - U.edge_in_m)), Rout = underRoadEdges(path, (i) => -(halves[i] + U.edge_out_m));
    for (let i = 1; i < path.length; i += 1) {
      underRoadQuad(sheet, R[i - 1], R[i], L[i], L[i - 1], sheetY);
      underRoadQuad(edge, Lin[i - 1], Lin[i], Lout[i], Lout[i - 1], U.edge_y);
      underRoadQuad(edge, Rout[i - 1], Rout[i], Rin[i], Rin[i - 1], U.edge_y);
    }
    // Each end's round cap: the carriageway test's own (a point within the half width of the
    // end is road), laid low so a lawn or a walk beyond a dead end still wins over it.
    for (const [end, prev, k] of [[path[0], path[1], 0], [path[path.length - 1], path[path.length - 2], path.length - 1]]) {
      const out = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
      // (Out to the circle, not inside it: a polygon's sides fall short of its circle between corners.)
      underRoadFan(edge, end[0], end[1], (halves[k] + U.edge_out_m) / Math.cos(Math.PI / (2 * U.cap_steps)), out, U.edge_y, U.cap_steps);
      underRoadStats.caps += 1;
    }
    const s = underRoadMesh(sheet, surfaceMaterial("road", 0xffffff, 1.0), "road");
    if (s) addMerged("junction:box", s, "road");
    const e = underRoadMesh(edge, surfaceMaterial("road", 0xffffff, 1.0), "road_edge_underlay");
    if (e) addMerged("road:edge-underlay", e, "road_edge_underlay");
    underRoadStats.ways += 1;
  }
  WAY_LIFT = null;
  // The islands: the survey's, as laid (module 15), and the closed dividers (module 09).
  const band = underRoadSink(), islandY = ROAD_TOP_M - U.island_drop_m, h = U.island_band_m;
  const rings = [...SURVEYED_ISLANDS.map((s) => s.ring), ...DIVIDER_ISLAND_RINGS];
  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    for (let i = 0; i < ring.length; i += 1) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0.02)) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz * h, nz = ux * h;
      // Run on past each corner by the band's width, so the bands of two sides overlap there.
      const sx = ax - ux * h, sz = az - uz * h, steps = Math.max(1, Math.ceil((len + 2 * h) / U.island_step_m));
      for (let k = 0; k < steps; k += 1) {
        const t0 = (k * (len + 2 * h)) / steps, t1 = ((k + 1) * (len + 2 * h)) / steps;
        const p0 = [sx + ux * t0, sz + uz * t0], p1 = [sx + ux * t1, sz + uz * t1];
        underRoadQuad(band, [p0[0] - nx, p0[1] - nz], [p1[0] - nx, p1[1] - nz], [p1[0] + nx, p1[1] + nz], [p0[0] + nx, p0[1] + nz], islandY);
      }
    }
    underRoadStats.islands += 1;
  }
  const m = underRoadMesh(band, surfaceMaterial("walk", 0xffffff, 1.0), "island_underlay");
  if (m) addMerged("island:underlay", m, "island_underlay");
  underRoadStats.ms = Math.round(performance.now() - t0);
  return underRoadStats;
}
//: The ground beside the kerb: a corner's wedge between the road's curve and the walk, a strip
//: between a ribbon's edge and a walk laid a little back, the end of a walk short of the road.
//: Every half-metre cell within ``side_m`` of a kerb line that is neither carriageway nor under a
//: building gets what is nearer to it -- the walk (a laid pavement, pavementSurfaceAt) or the
//: road -- drawn under every cover, so it shows only where nothing else is laid: a gap split
//: between the two materials beside it.
const SIDE_DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
//: Under every pavement laid (pavedSegmentGrid: each ribbon's segments, each corner's ring), its
//: own outline in concrete: a hole in a walk is walk, however far it is from the kerb. Each shape
//: is drawn once (underFilled); called again before the merge is flushed (module 18) for the
//: shapes laid after this module -- tree islands, frontage setbacks: the last bare pixel of the
//: gap test was the edge of a tree island laid after the fill (12-06).
function fillPavedShapes(sink) {
  const U = UNDER_ROAD, shapes = new Set();
  for (const list of pavedSegmentGrid.values()) for (const r of list) if (!underFilled.has(r)) shapes.add(r);
  for (const r of shapes) {
    underFilled.add(r);
    if (r.ring) {
      if (r.ring.length < 3) continue;
      const contour = r.ring.map(([x, z]) => new THREE.Vector2(x, z));
      let tris;
      try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
      const base = sink.position.length / 3;
      for (const [x, z] of r.ring) { sink.position.push(x, U.walk_y, z); sink.uv.push(x / 8, z / 8); }
      for (const [i, j, k] of tris) sink.index.push(base + i, base + k, base + j);
      // A ring meets its neighbour edge to edge, and two outlines traced apart do not quite meet:
      // a hairline of bare ground ran between them (the last two specks of the gap test, 12-06).
      // Each edge is laid again as a strip lap_m either side of it, as a rectangle is widened.
      for (let i = 0; i < r.ring.length; i += 1) {
        const [ax0, az0] = r.ring[i], [bx0, bz0] = r.ring[(i + 1) % r.ring.length], span = Math.hypot(bx0 - ax0, bz0 - az0);
        if (!(span > 1e-3)) continue;
        const ux = (bx0 - ax0) / span, uz = (bz0 - az0) / span, l = U.lap_m, nx = -uz * l, nz = ux * l;
        const ax = ax0 - ux * l, az = az0 - uz * l, bx = bx0 + ux * l, bz = bz0 + uz * l;
        underRoadQuad(sink, [ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz], U.walk_y);
        underRoadStats.ring_edges = (underRoadStats.ring_edges || 0) + 1;
      }
    } else {
      const ex = r.bx - r.ax, ez = r.bz - r.az, span = Math.hypot(ex, ez);
      if (!(span > 1e-3)) continue;
      const ux = ex / span, uz = ez / span, h = r.half + U.lap_m, e = PAVED_SEGMENT_SEAM_M + U.lap_m;
      const nx = -uz * h, nz = ux * h, ax = r.ax - ux * e, az = r.az - uz * e, bx = r.bx + ux * e, bz = r.bz + uz * e;
      underRoadQuad(sink, [ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz], U.walk_y);
    }
    underRoadStats.paved_shapes = (underRoadStats.paved_shapes || 0) + 1;
  }
  return shapes.size;
}
//: What a cell of the kerbside fill is (docs/136b): 1 the walk's concrete, 2 the road's asphalt.
//: ``walkAt`` and ``roadAt``: how far the nearest walk and the carriageway are (Infinity: not within
//: ``reach``); ``roadway``: the cell is in a junction's box, the fill's asphalt or a stale island.
//: Every cell is beyond a kerb line (on a carriageway nothing is filled), so it is the pavement's
//: wherever a pavement is laid within reach, and the road's only on the roadway or with no walk
//: near. Before (``split`` false) each cell was whichever was nearer: the line between them ran half
//: way across any gap between a walk and its kerb, stepped on the half-metre grid -- teeth of
//: asphalt and concrete at the corners and along every walk laid back from its kerb.
function kerbsideFillKind(walkAt, roadAt, roadway, reach, split = true) {
  if (split) return !roadway && walkAt <= reach ? 1 : 2;
  return walkAt <= roadAt && walkAt <= reach ? 1 : 2;
}
async function layKerbsideFill() {
  if (typeof MERGED === "undefined" || HEADSET || UNDER_ROAD_OFF) return null;
  const U = UNDER_ROAD, c = U.cell_m, t0 = performance.now(), cells = new Map();
  TERRAIN_REFINE_BY_SURFACE.walk_fill_underlay = TERRAIN_REFINE_BY_SURFACE.walk || [2.0, 0, 2.0, true];
  const paved = (x, z) => pavementSurfaceAt(x, z) !== null;
  // (A walk's, not an island's: the ground between an island and the lanes round it is roadway,
  // and laid as walk it stood as a pale slab on the road beside the island. Docs/135a.)
  const walkPaved = (x, z) => {
    const list = pavedSegmentGrid.get(Math.floor(x / PAVED_SEGMENT_CELL_M) * 1048576 + Math.floor(z / PAVED_SEGMENT_CELL_M));
    if (!list) return false;
    for (const r of list) if (!r.island && (r.ring ? nearRing(r.ring, x, z, 0) : onPavedSegment(r, x, z))) return true;
    return false;
  };
  const sinks = { 1: underRoadSink(), 2: underRoadSink() };
  fillPavedShapes(sinks[1]);
  // The band beside each kerb line that no pavement covers: swept along each street's segments,
  // out from its kerb line on both sides (and round its ends), a half-metre cell at a time.
  // (A cell is asked at its middle and near each corner: one whose middle is road, walk or a
  // building can still hold a sliver of bare ground along its side.)
  const SAMPLE = [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]];
  // (Nor, beside an island, under the asphalt the fill laid between the kerbs, module 16: roadway
  // already. A walk's concrete laid there stood up through it as a pale slab, docs/135a.)
  const islandFill = (x, z) => typeof roadFillAreaAt === "function" && roadFillAreaAt(x, z)
    && typeof kbNearestIsland === "function" && Boolean(kbNearestIsland(x, z, 6));
  const open = (x, z) => !insideCarriageway(x, z, 0) && !paved(x, z) && !buildingAt(x, z) && insideCarriageway(x, z, -U.side_m)
    && !islandFill(x, z);
  // (Split at the kerb, docs/136b: the roadway beyond a carriageway's own kerb line -- a junction's
  // box, the fill's asphalt between kerbs, where an island was said to be -- is still the road's.)
  const split = !(typeof corners1217Off === "function" && corners1217Off("fill"));
  const fillRoadway = (x, z) => insideJunctionBox(x, z) || (typeof roadFillAreaAt === "function" && Boolean(roadFillAreaAt(x, z)))
    || (typeof kbStaleIslandAt === "function" && Boolean(kbStaleIslandAt(x, z)));
  const visit = (ix, iz) => {
    const key = ix * 1048576 + iz;
    if (cells.has(key)) return;
    let x = 0, z = 0, found = false;
    for (const [fx, fz] of SAMPLE) { x = (ix + fx) * c; z = (iz + fz) * c; if (open(x, z)) { found = true; break; } }
    if (!found) { cells.set(key, null); return; }
    // How far the nearest walk is (and, as before docs/136b, the carriageway), on the cells' steps.
    let walkAt = Infinity, roadAt = Infinity;
    const roadway = split && fillRoadway(x, z);
    if (!roadway) for (let r = c; r <= U.side_m + 1e-6; r += c) {
      if (SIDE_DIRS.some(([dx, dz]) => walkPaved(x + dx * r, z + dz * r))) { walkAt = r; break; }
      if (!split && insideCarriageway(x, z, -r)) { roadAt = r; break; }
    }
    cells.set(key, [ix, iz, typeof kerbsideFillKind === "function" ? kerbsideFillKind(walkAt, roadAt, roadway, U.side_m, split) : (walkAt <= roadAt && walkAt <= U.side_m ? 1 : 2)]);
  };
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !way.points || way.points.length < 2) continue;
    if (isUndergroundWay(way) || isRoadTunnel(way) || way.bridge || Number(way.layer) > 0
        || CENTRAL_FREEWAY_WAYS.includes(way) || BRIDGE_LIFTS.get(way)) continue;
    if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();
    const lonlat = way.points, along = way._spans ? alongDistances(lonlat) : null, whole = renderedRoadWidth(way) / 2;
    const pts = lonlat.map(([lon, lat], k) => { const [x, y] = xy(lon, lat); return [x, -y, along ? halfWidthAt(way, along[k]) : whole]; });
    for (let i = 1; i < pts.length; i += 1) {
      if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();
      const [ax, az, ha] = pts[i - 1], [bx, bz, hb] = pts[i], span = Math.hypot(bx - ax, bz - az);
      if (!(span > 1e-3)) continue;
      const ux = (bx - ax) / span, uz = (bz - az) / span;
      for (let t = -c; t <= span + c; t += c / 2) {
        const f = Math.max(0, Math.min(1, t / span)), half = ha + (hb - ha) * f, px = ax + ux * t, pz = az + uz * t;
        for (let o = half - c; o <= half + U.side_m; o += c / 2) for (const side of [1, -1]) {
          visit(Math.floor((px - uz * o * side) / c), Math.floor((pz + ux * o * side) / c));
        }
      }
    }
    // Round each end: the cap's band.
    for (const [ex, ez, h] of [pts[0], pts[pts.length - 1]]) {
      const reach = h + U.side_m;
      for (let ix = Math.floor((ex - reach) / c); ix <= Math.floor((ex + reach) / c); ix += 1)
        for (let iz = Math.floor((ez - reach) / c); iz <= Math.floor((ez + reach) / c); iz += 1) visit(ix, iz);
    }
  }
  const rows = new Map();
  // Each row's runs of one kind, one quad each.
  for (const cell of cells.values()) {
    if (!cell) continue;
    const [ix, iz, kind] = cell, row = `${iz}:${kind}`;
    if (!rows.has(row)) rows.set(row, { iz, kind, xs: [] });
    rows.get(row).xs.push(ix);
  }
  const lap = U.lap_m;
  for (const { iz, kind, xs } of rows.values()) {
    xs.sort((a, b) => a - b);
    for (let k = 0; k < xs.length;) {
      let m = k;
      while (m + 1 < xs.length && xs[m + 1] === xs[m] + 1) m += 1;
      const ax = xs[k] * c - lap, bx = (xs[m] + 1) * c + lap, az = iz * c - lap, bz = (iz + 1) * c + lap;
      underRoadQuad(sinks[kind], [ax, az], [bx, az], [bx, bz], [ax, bz], kind === 1 ? U.walk_y : U.edge_y);
      underRoadStats[kind === 1 ? "side_walk_m2" : "side_road_m2"] += (m - k + 1) * c * c;
      k = m + 1;
    }
  }
  const w = underRoadMesh(sinks[1], surfaceMaterial("walk", 0xffffff, 1.0), "walk_fill_underlay");
  if (w) addMerged("walk:fill-underlay", w, "walk_fill_underlay");
  const r = underRoadMesh(sinks[2], surfaceMaterial("road", 0xffffff, 1.0), "road_edge_underlay");
  if (r) addMerged("road:edge-underlay", r, "road_edge_underlay");
  underRoadStats.side_walk_m2 = Math.round(underRoadStats.side_walk_m2);
  underRoadStats.side_road_m2 = Math.round(underRoadStats.side_road_m2);
  underRoadStats.side_ms = Math.round(performance.now() - t0);
  return underRoadStats;
}
try { layUnderRoad(); } catch (error) { underRoadStats.error = String(error?.stack || error).slice(0, 400); console.warn("kerbside: the ground under the road was left", error); }
try { await layKerbsideFill(); } catch (error) { underRoadStats.side_error = String(error?.stack || error).slice(0, 400); console.warn("kerbside: the ground beside the kerb was left", error); }
//: ---- the walk carried out to its kerb (docs/137b) ----
//: Where the walk is laid back from a street's kerb line -- a mapped footway or a lot's paving a
//: metre in, the street's own walk not laid at that stretch -- the kerbside fill's concrete (5 cm
//: under the road's top) or the road's asphalt showed between them: a pit in front of the kerb, no
//: kerb at the road's edge, and the walk's edge stepping in and out along the block (the kerb
//: audit's 315 "gap" stations, and half its edge teeth). Every half metre along each street's kerb
//: line, out to KERB_STRIP.reach_m: where a laid walk (not an island's) starts within reach and
//: nothing between is a building, a carriageway (a driveway's too: its drop stays), a junction's box,
//: the road fill or an island, a strip of walk is laid from the kerb line to it at its height (a
//: few millimetres under, lapped under it), with the kerb's face down to the road -- the walk meets
//: the kerb's top. Strips stand together station to station; a lone station is left.
const KERB_STRIP = { step_m: 0.5, probe_m: 0.1, least_m: 0.25, reach_m: 1.6, lap_m: 0.06, under_m: 0.003, min_run: 2 };
const kerbStripStats = { stations: 0, strips: 0, m2: 0 };
//: The stations of one kerb (pure): ``gapAt(i)`` the walk's start out from the kerb line at station i
//: (null where none, or where something between refuses it). Runs of ``min_run`` or more stations,
//: as [first, last] index pairs.
function kerbStripRuns(gaps, K = KERB_STRIP) {
  const runs = [];
  for (let i = 0; i < gaps.length;) {
    if (gaps[i] === null || !(gaps[i] >= K.least_m)) { i += 1; continue; }
    let j = i;
    while (j + 1 < gaps.length && gaps[j + 1] !== null && gaps[j + 1] >= K.least_m) j += 1;
    if (j - i + 1 >= K.min_run) runs.push([i, j]);
    i = j + 1;
  }
  return runs;
}
function layKerbToWalkStrips(K = KERB_STRIP) {
  if (typeof MERGED === "undefined" || HEADSET || UNDER_ROAD_OFF) return null;
  if (typeof walks1218Off === "function" && walks1218Off("strips")) return null;
  const t0 = performance.now();
  const walkTop = (x, z) => {
    const list = pavedSegmentGrid.get(Math.floor(x / PAVED_SEGMENT_CELL_M) * 1048576 + Math.floor(z / PAVED_SEGMENT_CELL_M));
    if (!list) return null;
    let best = null;
    for (const r of list) if (!r.island && (r.ring ? nearRing(r.ring, x, z, 0) : onPavedSegment(r, x, z)) && (best === null || r.top > best)) best = r.top;
    return best;
  };
  const refused = (x, z) => buildingAt(x, z) || insideCarriageway(x, z, 0) || insideJunctionBox(x, z)
    || (typeof roadFillAreaAt === "function" && Boolean(roadFillAreaAt(x, z)))
    || (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z))
    || (typeof kbStaleIslandAt === "function" && Boolean(kbStaleIslandAt(x, z)));
  const pieces = [];
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !way.points || way.points.length < 2 || isUnmarkedService(way)) continue;
    if (isUndergroundWay(way) || isRoadTunnel(way) || way.bridge || Number(way.layer) > 0
        || CENTRAL_FREEWAY_WAYS.includes(way) || BRIDGE_LIFTS.get(way) || way._junctionInternal) continue;
    const lonlat = way.points, along = way._spans ? alongDistances(lonlat) : null, whole = renderedRoadWidth(way) / 2;
    const pts = lonlat.map(([lon, lat], k) => { const [x, y] = xy(lon, lat); return [x, -y, along ? halfWidthAt(way, along[k]) : whole]; });
    for (let i = 1; i < pts.length; i += 1) {
      const [ax, az, ha] = pts[i - 1], [bx, bz, hb] = pts[i], span = Math.hypot(bx - ax, bz - az);
      if (!(span > 1)) continue;
      const ux = (bx - ax) / span, uz = (bz - az) / span;
      for (const side of [1, -1]) {
        const nx = side * uz, nz = -side * ux, st = [];
        for (let t = K.step_m / 2; t < span; t += K.step_m) {
          const half = ha + (hb - ha) * (t / span), kx = ax + ux * t + nx * half, kz = az + uz * t + nz * half;
          kerbStripStats.stations += 1;
          // (The kerb point itself on another carriageway or a box: a mouth, not a kerb.)
          if (insideCarriageway(kx + nx * 0.05, kz + nz * 0.05, 0) || insideJunctionBox(kx + nx * 0.05, kz + nz * 0.05)) { st.push(null); continue; }
          let gap = null, top = null;
          for (let d = 0.05; d <= K.reach_m + 1e-6; d += K.probe_m) {
            const x = kx + nx * d, z = kz + nz * d, w = walkTop(x, z);
            if (w !== null) { gap = d; top = w; break; }
            if (refused(x, z)) break;
          }
          st.push(gap === null ? null : { t, half, gap, top });
        }
        for (const [p, q] of kerbStripRuns(st.map((s) => (s ? s.gap : null)), K)) {
          for (let k = p; k < q; k += 1) {
            const s0 = st[k], s1 = st[k + 1];
            const at = (s, d) => { const x = ax + ux * s.t + nx * (s.half + d), z = az + uz * s.t + nz * (s.half + d); return [x, -z]; };
            const top = Math.min(s0.top, s1.top) - K.under_m;
            pieces.push({ ring: [at(s0, 0), at(s1, 0), at(s1, s1.gap + K.lap_m), at(s0, s0.gap + K.lap_m)], top });
            kerbStripStats.m2 += K.step_m * ((s0.gap + s1.gap) / 2);
          }
          kerbStripStats.strips += 1;
        }
      }
    }
  }
  for (const { ring, top } of pieces) {
    const mesh = squarePavementMesh(ring, [[0, 1]], () => top, ROAD_TOP_M - 0.02, (q) => q[0] / WALK_UV_M, (q) => q[1] / WALK_UV_M, 0xffffff, 1.0);
    if (!mesh) continue;
    mesh.userData.basis = "inferred";
    addMerged("walk:kerb-strip", mesh, "walk");
    stampPavedRing(ring.map(([east, north]) => [east, -north]), top);
  }
  kerbStripStats.m2 = Math.round(kerbStripStats.m2);
  kerbStripStats.ms = Math.round(performance.now() - t0);
  return kerbStripStats;
}
try { if (typeof layKerbToWalkStrips === "function") layKerbToWalkStrips(); } catch (error) { kerbStripStats.error = String(error?.stack || error).slice(0, 400); console.warn("kerbside: the walk was not carried to its kerb", error); }
window.kerbsideKerbStrips = () => ({ ...kerbStripStats });
//: ---- a walk carried on to the pavement past its end (docs/190) ----
//: Walks, corner pieces and the closings between them are laid by different rules, each to where it takes the next to
//: begin, and many stop a hand to half a metre short: a dark bar right across the pavement (the walker's own test of the
//: pavement reaches a little past each end, so no earlier pass saw it). From every walk's end, straight on at five places
//: across it: where pavement of about its height starts again within ``reach_m`` and the ground between is bare -- no
//: carriageway, junction, building or island -- it is laid from the one to the other, with the kerb's face on the street side.
const WALK_JOIN = { reach_m: 4.5, step_m: 0.03, least_m: 0.06, level_m: 0.09, lap_m: 0.04, under_m: 0.003, inset_m: 0.03, across: 4, skew_m: 1.2 };
const walkJoinStats = { ends: 0, joined: 0, m2: 0, refused: 0, list: [] };
//: The strips to lay at one end (pure). ``L``, ``R``: the corners of its end edge, ``o``: the way on, ``topAt(x, z)``: the pavement's
//: top there or null, ``refused(x, z)``. Returns [{ ring: [[x, z] x 4], top, first, last }] from L to R (``first``: along L's side).
function walkJoinStrips(L, R, o, topAt, refused, J = WALK_JOIN) {
  const at = (k) => [L[0] + (R[0] - L[0]) * k / J.across, L[1] + (R[1] - L[1]) * k / J.across], w = Math.hypot(R[0] - L[0], R[1] - L[1]);
  if (!(w > 0.3)) return [];
  const own = topAt((L[0] + R[0]) / 2 - o[0] * 0.1, (L[1] + R[1]) / 2 - o[1] * 0.1);
  if (own === null) return [];
  const found = [];
  for (let k = 0; k <= J.across; k += 1) {
    const s = (k === 0 ? J.inset_m : k === J.across ? -J.inset_m : 0) / w, p = at(k), x0 = p[0] + (R[0] - L[0]) * s, z0 = p[1] + (R[1] - L[1]) * s;
    let hit = null;
    for (let d = J.step_m / 2; d <= J.reach_m; d += J.step_m) {
      const x = x0 + o[0] * d, z = z0 + o[1] * d, top = topAt(x, z);
      if (top !== null) { if (Math.abs(top - own) <= J.level_m) hit = { d, top }; break; }
      if (refused(x, z)) { found.refused = true; break; }
    }
    found.push(hit);
  }
  const out = [];
  for (let k = 0; k < J.across; k += 1) {
    const a = found[k], b = found[k + 1];
    if (!a || !b || Math.max(a.d, b.d) < J.least_m) continue;
    // (Where one side comes to a narrower piece and the other goes on past it: square, on under that piece.)
    const square = Math.abs(a.d - b.d) > J.skew_m, da = square ? Math.max(a.d, b.d) : a.d, db = square ? da : b.d;
    const p = at(k), q = at(k + 1), on = (v, d) => [v[0] + o[0] * d, v[1] + o[1] * d];
    out.push({ ring: [on(p, -J.lap_m), on(q, -J.lap_m), on(q, db + J.lap_m), on(p, da + J.lap_m)], top: Math.min(own, a.top, b.top) - J.under_m, first: k === 0, last: k === J.across - 1, m2: w / J.across * (a.d + b.d) / 2 });
  }
  if (found.refused && !out.length) out.refused = true;
  return out;
}
function layWalkJoins(J = WALK_JOIN) {
  const grid = NEAR_SURFACE.walkGrid;
  if (typeof MERGED === "undefined" || HEADSET || UNDER_ROAD_OFF || !grid) return null;
  // (Exactly as drawn: with nothing past a run's own ends.)
  const topAt = (x, z) => {
    let best = null;
    for (const r of pavedSegmentGrid.get(Math.floor(x / PAVED_SEGMENT_CELL_M) * 1048576 + Math.floor(z / PAVED_SEGMENT_CELL_M)) || []) {
      if (r.island || (best !== null && r.top <= best)) continue;
      if (!r.ring) { const ex = r.bx - r.ax, ez = r.bz - r.az, ll = ex * ex + ez * ez, t = ((x - r.ax) * ex + (z - r.az) * ez) / (ll || 1e-9); if (t < -1e-4 || t > 1 + 1e-4) continue; }
      if (r.ring ? nearRing(r.ring, x, z, 0) : onPavedSegment(r, x, z)) best = r.top;
    }
    return best;
  };
  const refused = (x, z) => buildingAt(x, z) || insideCarriageway(x, z, 0) || insideJunctionBox(x, z)
    || (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z)) || (typeof kbStaleIslandAt === "function" && Boolean(kbStaleIslandAt(x, z)));
  const from = performance.now(), pieces = [];
  for (const line of grid.lines) {
    if (line.under || line.realm !== KB_WALK_REALM || !line.left || !line.right || line.c.length < 2) continue;
    const n = line.c.length;
    for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
      let L = line.left[i], R = line.right[i];
      const x = line.c[i][0] - line.c[j][0], z = line.c[i][1] - line.c[j][1], l = Math.hypot(x, z);
      if (!L || !R || !(l > 0.05)) continue;
      walkJoinStats.ends += 1;
      const o = [x / l, z / l], w = Math.hypot(R[0] - L[0], R[1] - L[1]) || 1, lip = [(R[0] - L[0]) / w * KERB_LIP_M, (R[1] - L[1]) / w * KERB_LIP_M];
      // (Its kerb is a strip of its own beside it: out to that one's edge.)
      if (line.street > 0 && topAt(L[0] - lip[0] / 2 - o[0] * 0.1, L[1] - lip[1] / 2 - o[1] * 0.1) !== null) L = [L[0] - lip[0], L[1] - lip[1]];
      if (line.street < 0 && topAt(R[0] + lip[0] / 2 - o[0] * 0.1, R[1] + lip[1] / 2 - o[1] * 0.1) !== null) R = [R[0] + lip[0], R[1] + lip[1]];
      const strips = walkJoinStrips(L, R, o, topAt, refused, J);
      if (strips.refused) walkJoinStats.refused += 1;
      if (!strips.length) continue;
      walkJoinStats.joined += 1;
      if (walkJoinStats.list.length < 400) walkJoinStats.list.push([+line.c[i][0].toFixed(1), +line.c[i][1].toFixed(1), +strips[0].m2.toFixed(2)]);
      for (const s of strips) {
        walkJoinStats.m2 += s.m2;
        pieces.push({ ...s, kerb: line.street > 0 && s.first ? [[3, 0]] : line.street < 0 && s.last ? [[1, 2]] : [] });
        stampPavedRing(s.ring, s.top);
      }
    }
  }
  for (const { ring, top, kerb } of pieces) {
    const mesh = squarePavementMesh(ring.map(([x, z]) => [x, -z]), kerb, () => top, ROAD_TOP_M - 0.02, (q) => q[0] / WALK_UV_M, (q) => q[1] / WALK_UV_M, 0xffffff, 1.0);
    if (!mesh) continue;
    mesh.userData.basis = "inferred";
    addMerged("walk:join", mesh, "walk");
  }
  walkJoinStats.m2 = Math.round(walkJoinStats.m2); walkJoinStats.ms = Math.round(performance.now() - from);
  return walkJoinStats;
}
try { layWalkJoins(); } catch (error) { walkJoinStats.error = String(error?.stack || error).slice(0, 400); console.warn("kerbside: the walks were not joined up", error); }
window.kerbsideWalkJoins = () => ({ ...walkJoinStats, list: walkJoinStats.list.slice() });
//: The pavement laid after this module, drawn under it: before the merge is flushed (module 18),
//: and again in module 18's ground pass (``ground``: tree islands and frontage setbacks are laid
//: there, after the flush, and go straight into the ground group as they do).
function layLateWalkFill(ground = false) {
  if (typeof MERGED === "undefined" || HEADSET || UNDER_ROAD_OFF) return 0;
  const sink = underRoadSink(), n = fillPavedShapes(sink);
  const w = underRoadMesh(sink, surfaceMaterial("walk", 0xffffff, 1.0), "walk_fill_underlay");
  if (w && ground) addGround(w, "walk_fill_underlay");
  else if (w) addMerged("walk:fill-underlay", w, "walk_fill_underlay");
  underRoadStats.late_shapes = (underRoadStats.late_shapes || 0) + n;
  return n;
}
window.kerbsideUnderRoad = () => ({ ...underRoadStats });

//: The test: a picture straight down at (x, z) (this page's metres, ``size`` across at ``px``
//: pixels), of what is laid on the ground and nothing under it (the hill and the far tiles hidden,
//: a magenta clear), and every bare pixel the page calls road, pavement or island counted, with
//: where the bare patches are (clusters on a metre grid). Hidden too: everything that stands (it
//: is not the ground; a bare patch under a parked car is still a gap). Moves nothing. In the City
//: the page is a region attached over the world: the picture is taken where its root puts it.
const GAP_AUDIT_GROUND = /^(road|walk|kerb|curb|median|island|crossing|marking|bike|busway|tactile|divider_block|transit_island|yard|park$|park:|plaza|front_walk|service_yard|court|parking_lot|parking_bays|neutral|inferred:|tree_pit|beach|pier|path|perimeter_fill|bus_zone|ramp|apron|driveway|lawn|grass|garden|planting|footway|tunnel_floor|junction)/;
const GAP_AUDIT_UNDER = /^(tile|nature_terrain|terrain|perimeter$)/;
//: (An attached region's is its stand-in window's -- ``kerbside.activeGuest().window`` -- and is
//: given the page's own ``renderer`` and ``scene``: the region draws into the page's.)
window.kerbsideGapAudit = async (x, z, size = 120, px = 1600, { png = false, renderer: given = null, scene: into = null } = {}) => {
  const K = window.kerbside, r = given || K?.renderer || (typeof renderer !== "undefined" ? renderer : null);
  const sc = into || K?.scene || (typeof scene !== "undefined" ? scene : null);
  if (!r || !sc) return { error: "no renderer" };
  const tagOf = (o) => { let t = o.userData?.surface || ""; for (let p = o.parent; !t && p; p = p.parent) t = p.userData?.surface || ""; return String(t); };
  const hidden = [], kept = new Map();
  sc.traverse((o) => {
    if (!o.visible || (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite)) return;
    const t = o.isMesh ? tagOf(o) : "";
    if (t && GAP_AUDIT_GROUND.test(t) && !GAP_AUDIT_UNDER.test(t)) { kept.set(t, (kept.get(t) || 0) + 1); return; }
    o.visible = false; hidden.push(o);
  });
  // This page's frame in the world (the region's root, in the City).
  groups.streets.updateMatrixWorld(true);
  const toWorld = groups.streets.matrixWorld.clone(), toPage = toWorld.clone().invert();
  const y0 = typeof groundLiftAt === "function" ? groundLiftAt(x, z) : 0;
  const c = new THREE.Vector3(x, y0, z).applyMatrix4(toWorld);
  const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 2000);
  cam.position.set(c.x, c.y + 400, c.z); cam.up.set(0, 0, -1); cam.lookAt(c.x, c.y, c.z); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const rt = new THREE.WebGLRenderTarget(px, px), bg = sc.background, fog = sc.fog;
  // (The ground as laid, not as cut round the house the walker happens to be standing in:
  // module 02's indoor cut is off for the picture.)
  const cut = typeof indoorCut !== "undefined" ? indoorCut.count : null, cutWas = cut ? cut.value : 0;
  let buf;
  try {
    if (cut) cut.value = 0;
    sc.background = null; sc.fog = null;
    r.setRenderTarget(rt); r.setClearColor(0xff00ff, 1); r.clear(); r.render(sc, cam); r.setRenderTarget(null);
    buf = new Uint8Array(px * px * 4); r.readRenderTargetPixels(rt, 0, 0, px, px, buf);
  } finally {
    if (cut) cut.value = cutWas;
    sc.background = bg; sc.fog = fog; for (const o of hidden) o.visible = true; rt.dispose();
  }
  const pixels = [], step = size / px, counts = { road: 0, walk: 0, island: 0, kerbside: 0, building: 0, bare: 0 }, clusters = new Map(), v = new THREE.Vector3();
  for (let row = 0; row < px; row += 1) for (let col = 0; col < px; col += 1) {
    const s = ((px - 1 - row) * px + col) * 4;
    if (!(buf[s] > 235 && buf[s + 1] < 20 && buf[s + 2] > 235)) continue;
    counts.bare += 1;
    v.set(c.x - size / 2 + (col + 0.5) * step, c.y, c.z - size / 2 + (row + 0.5) * step).applyMatrix4(toPage);
    const wx = v.x, wz = v.z;
    // (Outside the region's window the far tiles draw the ground: not this page's.)
    if (typeof detailClipBox !== "undefined" && !inBoxSet(detailClipBox.value, wx, wz)) continue;
    if (buildingAt(wx, wz)) { counts.building += 1; continue; }
    // ``kerbside``: bare ground within 1.5 m of a kerb line (a corner's wedge, the strip between
    // a ribbon and a walk). A failure as the others are.
    const kind = surveyedIslandAt(wx, wz) ? "island" : insideCarriageway(wx, wz, 0.05) ? "road"
      : pavementSurfaceAt(wx, wz) !== null ? "walk" : insideCarriageway(wx, wz, -1.5) ? "kerbside" : null;
    if (!kind) continue;
    counts[kind] += 1;
    if (pixels.length < 40) pixels.push([+wx.toFixed(3), +wz.toFixed(3), kind]);
    const key = `${Math.floor(wx)}:${Math.floor(wz)}`, cl = clusters.get(key);
    if (cl) cl.n += 1; else clusters.set(key, { x: Math.floor(wx) + 0.5, z: Math.floor(wz) + 0.5, kind, n: 1 });
  }
  const px_m2 = step * step;
  const out = {
    at: [x, z], size, px, pixel_m: +step.toFixed(3),
    gaps_m2: { road: +(counts.road * px_m2).toFixed(3), walk: +(counts.walk * px_m2).toFixed(3), island: +(counts.island * px_m2).toFixed(3), kerbside: +(counts.kerbside * px_m2).toFixed(3) },
    kerbside_m2: +(counts.kerbside * px_m2).toFixed(3), building_m2: +(counts.building * px_m2).toFixed(2),
    gap_px: counts.road + counts.walk + counts.island + counts.kerbside, bare_pct: +(100 * counts.bare / (px * px)).toFixed(2),
    kept: [...kept].sort((a, b) => b[1] - a[1]).slice(0, 12),
    pixels,
    worst: [...clusters.values()].sort((a, b) => b.n - a.n).slice(0, 25).map((q) => [q.x, q.z, q.kind, +(q.n * px_m2).toFixed(3)]),
  };
  if (png) {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = px;
    const g = canvas.getContext("2d"), img = g.createImageData(px, px);
    for (let row = 0; row < px; row += 1) for (let col = 0; col < px; col += 1) {
      const s = ((px - 1 - row) * px + col) * 4, d = (row * px + col) * 4;
      img.data[d] = buf[s]; img.data[d + 1] = buf[s + 1]; img.data[d + 2] = buf[s + 2]; img.data[d + 3] = 255;
    }
    g.putImageData(img, 0, 0); out.png = canvas.toDataURL("image/png");
  }
  return out;
};
//: What the page holds at (x, z): for reading a bare patch the audit found.
//: What is drawn along a line square off a street (for measuring the sidewalk against the lot
//: lines, docs/123): from (lon, lat) toward (east, north), every ``step`` m out to ``reach``: where
//: the roadway stops (the drawn kerb), where the laid walk beyond it stops, and the first building.
window.kerbsideWalkProfile = (lon, lat, east, north, reach = 25, step = 0.1) => {
  const [x0, y0] = xy(lon, lat), z0 = -y0, L = Math.hypot(east, north) || 1, dx = east / L, dz = -north / L;
  let kerb = null, walkEnd = null, building = null, road0 = insideCarriageway(x0, z0, 0);
  for (let t = 0; t <= reach; t += step) {
    const x = x0 + dx * t, z = z0 + dz * t;
    if (kerb === null) { if (!insideCarriageway(x, z, 0)) kerb = t; else continue; }
    if (building === null && buildingAt(x, z)) building = t;
    if (walkEnd === null && pavementSurfaceAt(x, z) === null) walkEnd = t;
    if (walkEnd !== null && building !== null) break;
  }
  return { road0, kerb, walkEnd, building };
};
window.kerbsideGroundAt = (x, z) => ({
  building: Boolean(buildingAt(x, z)), carriageway: insideCarriageway(x, z, 0), street: insideStreetCarriageway(x, z, 0),
  near_road_m: [0.5, 1, 2, 4, 8].find((r) => insideCarriageway(x, z, -r)) ?? null,
  pavement: pavementTopAt(x, z) ?? null, laid: pavementSurfaceAt(x, z), island: surveyedIslandAt(x, z),
  band: insideCarriageway(x, z, -UNDER_ROAD.side_m),
  in_window: typeof detailClipBox === "undefined" || inBoxSet(detailClipBox.value, x, z),
  // The laid pavement shapes over this point: a ring's vertex count and signed area, or a
  // segment's half width; and whether the walk fill drew it.
  shapes: (pavedSegmentGrid.get(Math.floor(x / PAVED_SEGMENT_CELL_M) * 1048576 + Math.floor(z / PAVED_SEGMENT_CELL_M)) || [])
    .filter((r) => (r.ring ? nearRing(r.ring, x, z, 0) : onPavedSegment(r, x, z)))
    .map((r) => (r.ring ? { ring: r.ring.length, area: +(r.ring.reduce((a, [px, pz], i) => { const [qx, qz] = r.ring[(i + 1) % r.ring.length]; return a + px * qz - qx * pz; }, 0) / 2).toFixed(2), top: r.top, filled: underFilled.has(r) }
      : { half: r.half, top: r.top, filled: underFilled.has(r) })),
});
