// Paint alignment audit for tools/dev/kb_page.mjs (City mode): every line of road paint laid in the
// region shown (not only round the islands, as audit.js), read against its road and its junctions.
// docs/137c.
//
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 \
//     [--eval "window.__paintAlignOpts = { plots: [[x, z, r]] }"] --js tools/dev/lane_audit/align.js > run.json
//   python3 tools/dev/lane_audit/align_report.py run.json
//
// Page metres of the region shown (x east, z south), inside the City area's boxes. Lines: lane,
// centre, edge, median-edge, transition and the fill's lines (paintedLines), and the bike lanes'
// edges (bikeEdges, where the page logs them). Families: white (lane, edge, transition, fill-white),
// yellow (centre, median-edge, fill-yellow), bike.
//
// (a) paint aligned to its road -- sampled every metre, away from a junction's reach:
//   off_road_m       -- paint off the roadway;
//   angle_m          -- metres more than 4 degrees off the road's own direction (the carriageway
//                       segment under it);
//   wander_m         -- metres where, over 10 m, the line's distance to neither kerb holds within
//                       0.3 m (not parallel to either kerb);
//   zig              -- a piece under 2 m turned more than 30 degrees from both its neighbours (a
//                       step drawn inside one line).
// (b) paint aligned to its junctions:
//   end_*            -- a line's end with the junction's paint straight ahead within 20 m: the gap
//                       to a stop bar (ok within 1 m), to a crosswalk (no bar; ok within 2.5 m) or to
//                       the junction's box (neither; ok within 3 m); ``end_into`` an end on a bar, a
//                       crosswalk or in the box;
//   bar_skew         -- a stop bar more than 10 degrees off square to its road and not within 5 of
//                       its crosswalk's line;
//   bar_end_loose    -- a stop bar's end more than 0.6 m from a kerb, a centre line, an island or
//                       a line of the lanes (it does not span its lanes);
//   bar_over_centre  -- a stop bar across a yellow line;
//   crossing_skew    -- a crosswalk more than 10 degrees off square to the road it crosses;
//   arrow_off_middle -- a turn arrow more than 0.5 m from its lane's middle (both sides bounded);
//   arrow_on_line    -- a turn arrow's middle within 0.5 m of a line.
// (c) lateral jumps: each line's end paired with the start of the next line of its family ahead
//   (heading within 15 degrees, up to 45 m on, up to 3.5 m to the side -- 6 m for a bike lane):
//   join_step        -- they meet (under 1 m on) but side by side (over 0.15 m apart): a step at a
//                       segment join;
//   gap_jump         -- a gap mid-block (no junction in it) and a move to the side;
//   junction_jump    -- across a junction, a move to the side (the change taken in the box).
// (b') line_over_bar_m -- metres of a line on a stop bar (its middle stretch): run on past it.
// (d) stub (a line under 3 m), double_m (metres with another line of its family running beside it
//   under 1.2 m away -- a double yellow's own pair excepted), overlap_m (on top of one, under 0.12 m).
const opts = window.__paintAlignOpts || {};
const K = window.kerbside, ag = K?.activeGuest, g = typeof ag === "function" ? ag() : ag;
const W = g?.window || window;
const H = W.kerbsideIslandHooks?.();
if (!H?.paintedLines) return { error: "no kerbsideIslandHooks().paintedLines on the page (rebuild the pages)" };
const t0 = performance.now();
const call = (fn, ...a) => { try { return fn ? fn(...a) : false; } catch { return false; } };
const roadway = (x, z) => (H.roadwayAt ? call(H.roadwayAt, x, z, 0) : call(H.insideCarriageway, x, z, 0));
const inBox = (x, z) => call(H.insideJunctionBox, x, z);
const inJunction = (x, z) => inBox(x, z) || call(H.insideIntersection, x, z) || call(H.onMappedCrossing, x, z);
const boxesLL = (opts.window !== false && g?.windowBoxes?.length) ? g.windowBoxes : null;
const inWindow = (x, z) => { if (!boxesLL || !H.lonLat) return true; const [lon, lat] = H.lonLat(x, z); return boxesLL.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d); };
const deg = (r) => (r * 180) / Math.PI;
const axisDiff = (a, b) => { let d = Math.abs(a - b) % Math.PI; if (d > Math.PI / 2) d = Math.PI - d; return d; };
const out = { counts: {}, hist: {}, worst: {}, lines: 0, line_m: 0, ms: 0 };
const bump = (k, n = 1) => { out.counts[k] = +((out.counts[k] || 0) + n).toFixed(2); };
const hist = (k, v, bands) => { const h = (out.hist[k] ||= Object.fromEntries(bands.map((b, i) => [i ? `${bands[i - 1]}-${b}` : `<${b}`, 0]).concat([[`>${bands[bands.length - 1]}`, 0]]))); let i = bands.findIndex((b) => v < b); const key = i < 0 ? `>${bands[bands.length - 1]}` : i ? `${bands[i - 1]}-${bands[i]}` : `<${bands[0]}`; h[key] += 1; };
const worst = (k, item) => { const w = out.worst[k] ||= []; if (w.length < 3000) w.push(item); };

// ---- the lines ----
const kindOf = (key) => { const k = String(key).replace(/^marking:/, ""); return k.startsWith("fill:") ? (k === "fill:d8a92e" ? "fill-yellow" : "fill-white") : k.startsWith("transition") ? "transition" : k; };
const FAMILY = { lane: "white", edge: "white", transition: "white", "fill-white": "white", centre: "yellow", "median-edge": "yellow", "fill-yellow": "yellow", bike: "bike" };
const recs = [], fillSegs = new Map();
for (const rec of H.paintedLines) {
  const kind = kindOf(rec.key);
  if (!FAMILY[kind]) continue;
  if (kind.startsWith("fill") && rec.xz.length === 4) { if (!fillSegs.has(kind)) fillSegs.set(kind, []); fillSegs.get(kind).push([[rec.xz[0], rec.xz[1]], [rec.xz[2], rec.xz[3]]]); continue; }
  recs.push({ kind, xz: rec.xz });
}
for (const rec of H.bikeEdges || []) recs.push({ kind: "bike", xz: rec.xz });
// (The fill's lines are logged a segment at a time: chained end to end into the lines they make.)
for (const [kind, segs] of fillSegs) {
  const key = ([x, z]) => `${Math.round(x * 20)}:${Math.round(z * 20)}`;
  const at = new Map();
  segs.forEach((sg, i) => { for (const p of sg) { const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
  const used = new Uint8Array(segs.length);
  for (let i = 0; i < segs.length; i += 1) {
    if (used[i]) continue;
    let start = i, p = segs[i][0], guard = 0;
    const seen = new Set([i]);
    for (;;) { const prev = (at.get(key(p)) || []).find((j) => j !== start && !used[j] && !seen.has(j)); if (prev === undefined || guard++ > 100000) break; seen.add(prev); const sg = segs[prev]; p = key(sg[0]) === key(p) ? sg[1] : sg[0]; start = prev; }
    let cur = start, q0 = key(segs[start][0]) === key(p) ? segs[start][0] : segs[start][1];
    const chain = [q0];
    for (;;) { used[cur] = 1; const sg = segs[cur], q = key(sg[0]) === key(q0) ? sg[1] : sg[0]; chain.push(q); const next = (at.get(key(q)) || []).find((j) => !used[j]); if (next === undefined) break; cur = next; q0 = q; }
    const xz = new Float32Array(chain.length * 2);
    chain.forEach(([x, z], k) => { xz[k * 2] = x; xz[k * 2 + 1] = z; });
    recs.push({ kind, xz });
  }
}
const lines = [];
for (const rec of recs) {
  const n = rec.xz.length / 2;
  if (n < 2) continue;
  const pts = [];
  for (let i = 0; i < n; i += 1) { const x = rec.xz[i * 2], z = rec.xz[i * 2 + 1]; if (!pts.length || Math.hypot(x - pts[pts.length - 1][0], z - pts[pts.length - 1][1]) > 0.01) pts.push([x, z]); }
  if (pts.length < 2) continue;
  let len = 0; for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const mid = pts[Math.floor(pts.length / 2)];
  if (!inWindow(pts[0][0], pts[0][1]) && !inWindow(mid[0], mid[1]) && !inWindow(pts[pts.length - 1][0], pts[pts.length - 1][1])) continue;
  lines.push({ id: lines.length, kind: rec.kind, fam: FAMILY[rec.kind], pts, len });
}
// Each line resampled every ``step`` metres: [x, z, ux, uz].
const resample = (pts, step) => {
  const outp = [];
  let carry = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    for (let d = carry; d < L; d += step) outp.push([ax + ux * d, az + uz * d, ux, uz]);
    carry = step - ((L - carry) % step || step);
    if (carry >= step) carry = 0;
  }
  const [x, z] = pts[pts.length - 1], [px, pz] = pts[pts.length - 2], L = Math.hypot(x - px, z - pz) || 1;
  outp.push([x, z, (x - px) / L, (z - pz) / L]);
  return outp;
};
// A 1 m grid of the lines' samples (0.5 m apart): [x, z, ux, uz, line].
const CELL = 1;
const grid = new Map();
const gkey = (ix, iz) => ix * 131072 + iz;
for (const L of lines) {
  L.s = resample(L.pts, 0.5);
  for (const [x, z, ux, uz] of L.s) { const k = gkey(Math.floor(x / CELL), Math.floor(z / CELL)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(x, z, ux, uz, L.id); }
  out.lines += 1; out.line_m += L.len;
}
out.line_m = Math.round(out.line_m);
const nearLines = (x, z, r, fn) => {
  for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix += 1) for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz += 1) {
    const a = grid.get(gkey(ix, iz));
    if (!a) continue;
    for (let k = 0; k < a.length; k += 5) { const d = Math.hypot(a[k] - x, a[k + 1] - z); if (d <= r) fn(d, a[k + 2], a[k + 3], lines[a[k + 4]], a[k], a[k + 1]); }
  }
};
// The kerb: how far across the roadway from (x, z) in (nx, nz), to 0.05 m; null past 12 m.
const kerbD = (x, z, nx, nz, max = 12) => {
  let a = 0, b = null;
  for (let d = 0.5; d <= max; d += 0.5) if (!roadway(x + nx * d, z + nz * d)) { b = d; a = d - 0.5; break; }
  if (b === null) return null;
  for (let k = 0; k < 4; k += 1) { const m = (a + b) / 2; if (roadway(x + nx * m, z + nz * m)) a = m; else b = m; }
  return (a + b) / 2;
};

// (a) along its road.
for (const L of lines) {
  const S = resample(L.pts, 1.0);
  const dl = [], dr = [];
  for (let i = 0; i < S.length; i += 1) {
    const [x, z, ux, uz] = S[i];
    if (!inWindow(x, z) || inJunction(x, z)) { dl.push(undefined); dr.push(undefined); continue; }
    if (!roadway(x, z)) { bump("off_road_m"); worst("off_road", [+x.toFixed(1), +z.toFixed(1), L.kind]); dl.push(undefined); dr.push(undefined); continue; }
    const seg = call(H.nearestCarriagewaySegment, x, z);
    if (seg && Array.isArray(seg)) {
      const a = Math.atan2(seg[3] - seg[1], seg[2] - seg[0]), off = deg(axisDiff(a, Math.atan2(uz, ux)));
      // (On its road: the segment within the road's half and a little.)
      const sx = seg[2] - seg[0], sz = seg[3] - seg[1], sl = Math.hypot(sx, sz) || 1, t = Math.max(0, Math.min(1, ((x - seg[0]) * sx + (z - seg[1]) * sz) / (sl * sl)));
      const dseg = Math.hypot(x - seg[0] - sx * t, z - seg[1] - sz * t);
      if (dseg <= (seg[4] || 6) + 1 && L.kind !== "transition") { if (off > 4) { bump("angle_m"); worst("angle", [+x.toFixed(1), +z.toFixed(1), L.kind, +off.toFixed(1)]); } hist("angle_deg", off, [1, 2, 4, 8, 15]); }
    }
    dl.push(kerbD(x, z, -uz, ux)); dr.push(kerbD(x, z, uz, -ux));
  }
  // Over 10 m: neither kerb held within 0.3 m.
  for (let i = 5; i + 5 < S.length; i += 1) {
    const span = (arr) => { let lo = Infinity, hi = -Infinity; for (let k = i - 5; k <= i + 5; k += 1) { const v = arr[k]; if (v == null) return null; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
    const a = span(dl), b = span(dr);
    if (a === null || b === null) continue;
    const w = Math.min(a, b);
    hist("wander_m", w, [0.1, 0.3, 0.6, 1.0]);
    if (w > 0.3 && L.kind !== "transition") { bump("wander_m"); worst("wander", [+S[i][0].toFixed(1), +S[i][1].toFixed(1), L.kind, +w.toFixed(2)]); }
  }
  // Zigs: a piece under 2 m turned from both its neighbours.
  for (let i = 1; i + 2 < L.pts.length; i += 1) {
    const [ax, az] = L.pts[i - 1], [bx, bz] = L.pts[i], [cx, cz] = L.pts[i + 1], [dx, dz] = L.pts[i + 2];
    const lb = Math.hypot(cx - bx, cz - bz);
    if (lb > 2 || lb < 0.05) continue;
    const h0 = Math.atan2(bz - az, bx - ax), h1 = Math.atan2(cz - bz, cx - bx), h2 = Math.atan2(dz - cz, dx - cx);
    const t = (p, q) => { let d = Math.abs(p - q) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
    if (deg(t(h0, h1)) > 30 && deg(t(h1, h2)) > 30 && deg(t(h0, h2)) < 15 && inWindow(bx, bz)) { bump("zig"); worst("zig", [+bx.toFixed(1), +bz.toFixed(1), L.kind, +lb.toFixed(2)]); }
  }
}

// ---- the junctions' paint ----
const bars = (H.legends || []).filter((c) => c.kind === "bar" && Array.isArray(c.corners) && c.corners.length === 4).map((c) => {
  const [p0, p1, p2, p3] = c.corners, a = [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2], b = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
  const depth = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  return { a, b, L, tx, tz, depth, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, id: c.id };
});
const barGrid = new Map();
for (const B of bars) for (let ix = Math.floor(Math.min(B.a[0], B.b[0]) / 8) - 1; ix <= Math.floor(Math.max(B.a[0], B.b[0]) / 8) + 1; ix += 1) for (let iz = Math.floor(Math.min(B.a[1], B.b[1]) / 8) - 1; iz <= Math.floor(Math.max(B.a[1], B.b[1]) / 8) + 1; iz += 1) { const k = ix * 65536 + iz; if (!barGrid.has(k)) barGrid.set(k, []); barGrid.get(k).push(B); }
// On a bar (its band, ``pad`` wider at the ends and ``deep`` deeper).
const onBar = (x, z, pad = 0.4, deep = 0) => { for (const B of barGrid.get(Math.floor(x / 8) * 65536 + Math.floor(z / 8)) || []) { const dx = x - B.x, dz = z - B.z, along = dx * B.tx + dz * B.tz, across = -dx * B.tz + dz * B.tx; if (Math.abs(along) <= B.L / 2 + pad && Math.abs(across) <= B.depth / 2 + deep) return B; } return null; };
const crossings = (H.crossings || []).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.bearing));
const xGrid = new Map();
for (const p of crossings) { const r = (p.length || 10) / 2 + 2; for (let ix = Math.floor((p.x - r) / 8); ix <= Math.floor((p.x + r) / 8); ix += 1) for (let iz = Math.floor((p.z - r) / 8); iz <= Math.floor((p.z + r) / 8); iz += 1) { const k = ix * 65536 + iz; if (!xGrid.has(k)) xGrid.set(k, []); xGrid.get(k).push(p); } }
const onCrossing = (x, z) => { for (const p of xGrid.get(Math.floor(x / 8) * 65536 + Math.floor(z / 8)) || []) { const dx = x - p.x, dz = z - p.z, cb = Math.cos(p.bearing), sb = Math.sin(p.bearing); if (Math.abs(dx * cb + dz * sb) <= p.length / 2 && Math.abs(-dx * sb + dz * cb) <= (p.width || 3.7) / 2) return p; } return null; };

// (b) the lines' ends, and (c) the jumps.
const ends = [];
for (const L of lines) {
  if (L.len < 1) continue;
  for (const atStart of [true, false]) {
    const pts = L.pts, e = atStart ? pts[0] : pts[pts.length - 1];
    let k = atStart ? 1 : pts.length - 2;
    while (k > 0 && k < pts.length - 1 && Math.hypot(pts[k][0] - e[0], pts[k][1] - e[1]) < 2) k += atStart ? 1 : -1;
    const q = pts[k], d = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1;
    ends.push({ L, atStart, x: e[0], z: e[1], ux: (e[0] - q[0]) / d, uz: (e[1] - q[1]) / d });
  }
}
for (const E of ends) {
  if (!inWindow(E.x, E.z) || E.L.fam === "bike" || E.L.kind === "transition") continue;
  if (onBar(E.x, E.z, 0.1) || onCrossing(E.x, E.z) || inBox(E.x, E.z)) { bump("end_into"); worst("end_into", [+E.x.toFixed(1), +E.z.toFixed(1), E.L.kind]); continue; }
  let hit = null;
  for (let d = 0.25; d <= 20; d += 0.25) {
    const x = E.x + E.ux * d, z = E.z + E.uz * d;
    if (onBar(x, z, 0.4)) { hit = { what: "bar", d }; break; }
    if (onCrossing(x, z)) { hit = { what: "crosswalk", d }; break; }
    if (inBox(x, z)) { hit = { what: "box", d }; break; }
    if (!roadway(x, z)) break;
  }
  if (!hit) continue;
  const okM = hit.what === "bar" ? 1.0 : hit.what === "crosswalk" ? 2.5 : 3.0;
  bump(`ends_at_${hit.what}`);
  hist(`end_gap_${hit.what}`, hit.d, [0.5, 1, 2.5, 5, 10]);
  if (hit.d > okM) { bump(`end_short_${hit.what}`); worst(`end_short_${hit.what}`, [+E.x.toFixed(1), +E.z.toFixed(1), E.L.kind, +hit.d.toFixed(1)]); }
}
// Bars: square, spanning their lanes.
const crossingNear = (x, z, r) => { let best = null, bd = Infinity; for (const p of crossings) { const d = Math.hypot(p.x - x, p.z - z); if (d < r && d < bd) { bd = d; best = p; } } return best; };
for (const B of bars) {
  if (!inWindow(B.x, B.z)) continue;
  bump("bars");
  const seg = call(H.nearestCarriagewaySegment, B.x, B.z);
  if (seg && Array.isArray(seg)) {
    const road = Math.atan2(seg[3] - seg[1], seg[2] - seg[0]), bar = Math.atan2(B.tz, B.tx);
    const off = 90 - deg(axisDiff(road, bar));
    const cw = crossingNear(B.x, B.z, 12), par = cw ? deg(axisDiff(cw.bearing, bar)) : 99;
    hist("bar_skew_deg", off, [2, 5, 10, 20]);
    if (off > 10 && par > 5) { bump("bar_skew"); worst("bar_skew", [+B.x.toFixed(1), +B.z.toFixed(1), +off.toFixed(1), +par.toFixed(1)]); }
  }
  for (const [p, sx, sz] of [[B.a, -B.tx, -B.tz], [B.b, B.tx, B.tz]]) {
    const k = kerbD(p[0], p[1], sx, sz, 6);
    let line = Infinity, yellow = Infinity;
    nearLines(p[0], p[1], 1.0, (d, ux, uz, L2) => { if (L2.fam !== "bike") line = Math.min(line, d); if (L2.fam === "yellow") yellow = Math.min(yellow, d); });
    const gap = Math.min(k ?? 9, line);
    hist("bar_end_gap", gap, [0.3, 0.6, 1.0, 2.0]);
    if (gap > 0.6) { bump("bar_end_loose"); worst("bar_end_loose", [+p[0].toFixed(1), +p[1].toFixed(1), +gap.toFixed(2), B.id]); }
    void yellow;
  }
  // A yellow line through the bar's middle stretch.
  let over = false;
  for (let t = -B.L / 2 + 0.6; t <= B.L / 2 - 0.6 && !over; t += 0.25) nearLines(B.x + B.tx * t, B.z + B.tz * t, 0.12, (d, ux, uz, L2) => { if (L2.fam === "yellow") over = true; });
  if (over) { bump("bar_over_centre"); worst("bar_over_centre", [+B.x.toFixed(1), +B.z.toFixed(1), B.id]); }
}
for (const p of crossings) {
  if (!inWindow(p.x, p.z)) continue;
  bump("crossings");
  // The road it crosses: the carriageway segment under its middle that runs across it.
  const seg = call(H.nearestCarriagewaySegment, p.x, p.z);
  if (!seg || !Array.isArray(seg)) continue;
  const off = 90 - deg(axisDiff(Math.atan2(seg[3] - seg[1], seg[2] - seg[0]), p.bearing));
  hist("crossing_skew_deg", off, [2, 5, 10, 20]);
  if (off > 10 && off < 60) { bump("crossing_skew"); worst("crossing_skew", [+p.x.toFixed(1), +p.z.toFixed(1), +off.toFixed(1)]); }
}
for (const a of H.arrows || []) {
  if (!inWindow(a.x, a.z)) continue;
  bump("arrows");
  let near = Infinity;
  nearLines(a.x, a.z, 0.5, (d, ux, uz, L2) => { if (L2.fam !== "bike") near = Math.min(near, d); });
  if (near < 0.5) { bump("arrow_on_line"); worst("arrow_on_line", [+a.x.toFixed(1), +a.z.toFixed(1), +near.toFixed(2)]); }
  const side = (sgn) => { for (let d = 0.2; d <= 4.5; d += 0.1) { const x = a.x - a.uz * d * sgn, z = a.z + a.ux * d * sgn; let hitL = false; nearLines(x, z, 0.08, (dd, ux, uz, L2) => { if (L2.fam !== "bike") hitL = true; }); if (hitL || !roadway(x, z)) return d; } return null; };
  const l = side(1), r = side(-1);
  if (l === null || r === null) continue;
  const off = Math.abs(l - r) / 2;
  hist("arrow_off_middle", off, [0.25, 0.5, 1.0]);
  if (off > 0.5) { bump("arrow_off_middle"); worst("arrow_off_middle", [+a.x.toFixed(1), +a.z.toFixed(1), +off.toFixed(2)]); }
}

// (c) jumps: each end paired once, best first.
const endGrid = new Map();
ends.forEach((E, i) => { const k = Math.floor(E.x / 16) * 65536 + Math.floor(E.z / 16); if (!endGrid.has(k)) endGrid.set(k, []); endGrid.get(k).push(i); });
const pairs = [];
ends.forEach((E, i) => {
  if (!inWindow(E.x, E.z)) return;
  const maxSide = E.L.fam === "bike" ? 6 : 3.5;
  for (let ix = Math.floor(E.x / 16) - 3; ix <= Math.floor(E.x / 16) + 3; ix += 1) for (let iz = Math.floor(E.z / 16) - 3; iz <= Math.floor(E.z / 16) + 3; iz += 1) for (const j of endGrid.get(ix * 65536 + iz) || []) {
    if (j <= i) continue;
    const F = ends[j];
    if (F.L === E.L || F.L.fam !== E.L.fam) continue;
    // Facing each other: F's outward direction against E's.
    if (E.ux * F.ux + E.uz * F.uz > -Math.cos((15 * Math.PI) / 180)) continue;
    const dx = F.x - E.x, dz = F.z - E.z, along = dx * E.ux + dz * E.uz, side = Math.abs(-dx * E.uz + dz * E.ux);
    if (along < -1 || along > 45 || side > maxSide) continue;
    pairs.push({ i, j, along, side, score: side * 3 + Math.max(0, along) * 0.1 });
  }
});
pairs.sort((p, q) => p.score - q.score);
const taken = new Uint8Array(ends.length);
for (const p of pairs) {
  if (taken[p.i] || taken[p.j]) continue;
  taken[p.i] = taken[p.j] = 1;
  const E = ends[p.i], F = ends[p.j], fam = E.L.fam;
  let through = false;
  for (let t = 0.5; t < Math.max(0, p.along) - 0.5 && !through; t += 1) { const x = E.x + (F.x - E.x) * (t / p.along), z = E.z + (F.z - E.z) * (t / p.along); if (inJunction(x, z)) through = true; }
  const what = p.along < 1 ? "join_step" : through ? "junction_jump" : "gap_jump";
  const tag = fam === "bike" ? `${what}_bike` : what;
  bump(`${tag}_pairs`);
  hist(tag, p.side, [0.15, 0.3, 0.6, 1.0, 2.0]);
  if (p.side > 0.15) { bump(tag); worst(tag, [+((E.x + F.x) / 2).toFixed(1), +((E.z + F.z) / 2).toFixed(1), E.L.kind, F.L.kind, +p.side.toFixed(2), +p.along.toFixed(1)]); }
}

// (d) stubs, doubles, overlaps.
for (const L of lines) {
  if (L.len < 3 && L.kind !== "transition" && inWindow(L.pts[0][0], L.pts[0][1])) { bump("stub"); worst("stub", [+L.pts[0][0].toFixed(1), +L.pts[0][1].toFixed(1), L.kind, +L.len.toFixed(2)]); }
  for (const [x, z, ux, uz] of L.s) {
    if (!inWindow(x, z)) continue;
    // (Over a stop bar: a line runs on past its junction's stop line.)
    if (L.fam !== "bike" && onBar(x, z, -0.3, 0)) { bump("line_over_bar_m", 0.5); worst("line_over_bar", [+x.toFixed(1), +z.toFixed(1), L.kind]); }
    let dbl = false, ovl = false;
    nearLines(x, z, 1.2, (d, vx, vz, L2) => {
      if (L2.id === L.id || L2.fam !== L.fam || Math.abs(ux * vx + uz * vz) < Math.cos((12 * Math.PI) / 180)) return;
      if (d < 0.12) { if (L2.id > L.id) ovl = true; return; }
      if (L.fam === "yellow" && d < 0.32) return;     // a double yellow's own pair
      if (L.fam === "bike" && d < 1.9) return;        // a bike lane's two edges
      if (L2.id > L.id) dbl = true;
    });
    if (ovl) { bump("overlap_m", 0.5); worst("overlap", [+x.toFixed(1), +z.toFixed(1), L.kind]); }
    else if (dbl) { bump("double_m", 0.5); worst("double", [+x.toFixed(1), +z.toFixed(1), L.kind]); }
  }
}
for (const [cat, list] of Object.entries(out.worst)) {
  const cl = new Map();
  for (const it of list) { const k = `${Math.round(it[0] / 10) * 10},${Math.round(it[1] / 10) * 10}`; cl.set(k, (cl.get(k) || 0) + 1); }
  out.worst[cat] = { places: [...cl].sort((p, q) => q[1] - p[1]).slice(0, 20), sample: list.slice(0, 30) };
}
out.paint1218 = W.kerbsidePaintAlign?.() || null;
out.ms = Math.round(performance.now() - t0);
return { paintAlign: out };
