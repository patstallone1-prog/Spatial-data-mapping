// Lane audit for tools/dev/kb_page.mjs (City mode): the lanes round the road islands -- the paint
// laid (lane, centre, edge and median-edge lines, the fill's lines, stop lines, arrows) and the
// City's driving lanes -- measured against the islands as built (module 15 KB_ISLANDS and the
// shapes module 16 laid). docs/136a.
//
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 5 \
//     --eval "window.__laneAuditOpts = { near: 20, plots: [[x, z, r]] }" \
//     --js tools/dev/lane_audit/audit.js > run.json
//   python3 tools/dev/lane_audit/report.py run.json            (the counts and worst places)
//   python3 tools/dev/lane_audit/plot.py run.json k out.png    (the k-th plotted place, from above)
//
// What is counted, within ``near`` metres of an island laid, inside the City area's boxes
// (page metres of the region shown, x east, z south; lines sampled every 0.25 m):
//   line_on_island      -- metres of a painted line (by kind) more than 0.1 m inside an island;
//   end_short           -- a line's end with an island's nose straight ahead of it, 1.5 to 10 m on
//                          over the roadway, no junction (its box, its reach) or crossing between:
//                          the line stops short of the island instead of meeting or passing it;
//   line_across_street  -- metres of a painted line across a street that crosses it (its
//                          carriageway at more than the bike lanes' crossing angle), outside a
//                          junction's reach: a line laid through the cross street's traffic;
//   end_at_old_outline  -- a line's end at a ring the island was said to have (within 1 m of it, or
//                          in it) and more than 1.5 m from any island built: it stops where the
//                          island used to be drawn;
//   bar_across_island   -- a stop line whose middle line runs over an island (it is cut there, and
//                          stands on both sides of it);
//   arrow_on_island     -- a turn arrow within 0.5 m of an island;
//   legend_on_island    -- paint of the junction's legends or a bus box (triangles) inside an island;
//   city_lane_island    -- metres of a City driving lane (people.mjs laneOffset, each lane of each
//                          street the cars drive) whose middle comes within 1.0 m of an island (a car
//                          is 1.8 m wide): the car's body goes over the kerb;
//   city_lane_on_line   -- metres of a City lane whose middle is within 0.9 m of a painted lane,
//                          centre or median-edge line: the car drives on the line;
//   city_vs_paint       -- City lane samples where the painted lane it is in is bounded on both sides
//                          by paint or an island's kerb: how far its middle is from that lane's
//                          middle (counted over 0.5 m).
const opts = window.__laneAuditOpts || {};
const NEAR = opts.near ?? 20;
const K = window.kerbside, ag = K?.activeGuest, g = typeof ag === "function" ? ag() : ag;
const W = g?.window || window;
const H = W.kerbsideIslandHooks?.();
if (!H) return { error: "no kerbsideIslandHooks on the page (rebuild the pages)" };
if (!H.paintedLines) return { error: "no paintedLines in kerbsideIslandHooks (rebuild the pages)" };
const THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const t0 = performance.now();
const STEP = 0.25;

// ---- rings ----
const boxOf = (r) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of r) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1e-12; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
const ringD = (x, z, r) => { let d = Infinity; for (let i = 0; i < r.length; i += 1) d = Math.min(d, segD(x, z, r[i], r[(i + 1) % r.length])); return d; };
const CELL = 25;
const grid = new Map();
const file = (rec) => { const [x0, z0, x1, z1] = rec.box; for (let ix = Math.floor((x0 - NEAR) / CELL); ix <= Math.floor((x1 + NEAR) / CELL); ix += 1) for (let iz = Math.floor((z0 - NEAR) / CELL); iz <= Math.floor((z1 + NEAR) / CELL); iz += 1) { const k = ix * 65536 + iz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(rec); } };
const laid = H.laid.filter((r) => r && r.length > 2).map((ring, i) => ({ ring, box: boxOf(ring), kind: "laid", i }));
const said = H.evidence.filter((r) => r && r.length > 2).map((ring, i) => ({ ring, box: boxOf(ring), kind: "said", i }));
laid.forEach(file); said.forEach(file);
const recsAt = (x, z) => grid.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) || [];
// Only what is shown: in City the region is drawn inside the area's boxes (lon/lat).
const boxesLL = (opts.window !== false && g?.windowBoxes?.length) ? g.windowBoxes : null;
const inWindow = (x, z) => { if (!boxesLL || !H.lonLat) return true; const [lon, lat] = H.lonLat(x, z); return boxesLL.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d); };
const nearIsland = (x, z) => recsAt(x, z).some((s) => s.kind === "laid") && inWindow(x, z);
// Distance to the nearest island laid (negative inside), within ``reach``; Infinity past it.
const islandD = (x, z, reach = 3) => {
  let best = Infinity;
  for (const s of recsAt(x, z)) {
    if (s.kind !== "laid" || x < s.box[0] - reach || x > s.box[2] + reach || z < s.box[1] - reach || z > s.box[3] + reach) continue;
    const d = ringD(x, z, s.ring), v = inRing(x, z, s.ring) ? -d : d;
    if (v < best) best = v;
  }
  return best;
};
const saidD = (x, z, reach = 2) => {
  let best = Infinity;
  for (const s of recsAt(x, z)) {
    if (s.kind !== "said" || x < s.box[0] - reach || x > s.box[2] + reach || z < s.box[1] - reach || z > s.box[3] + reach) continue;
    const d = inRing(x, z, s.ring) ? 0 : ringD(x, z, s.ring);
    if (d < best) best = d;
  }
  return best;
};
const call = (fn, ...a) => { try { return fn ? fn(...a) : false; } catch { return false; } };
const roadway = (x, z) => (H.roadwayAt ? call(H.roadwayAt, x, z, 0) : call(H.insideCarriageway, x, z, 0));
const inBox = (x, z) => call(H.insideJunctionBox, x, z);
// A junction as the paint knows one: its box, its reach (the crosswalk and the stop line's room),
// a crossing's paint.
const inJunction = (x, z) => inBox(x, z) || call(H.insideIntersection, x, z) || call(H.onMappedCrossing, x, z);

// ---- the paint laid ----
const out = { near_m: NEAR, laid: laid.length, said: said.length, categories: {}, worst: {}, byKind: {}, ms: 0 };
const bump = (cat, kind, n = 1) => { const c = out.categories[cat] ||= { count: 0 }; c.count = +(c.count + n).toFixed(2); if (kind) { const b = out.byKind[cat] ||= {}; b[kind] = +((b[kind] || 0) + n).toFixed(2); } };
const worst = (cat, item) => { const w = out.worst[cat] ||= []; if (w.length < 2000) w.push(item); };
const kindOf = (key) => { const k = String(key).replace(/^marking:/, ""); return k.startsWith("fill:") ? (k === "fill:d8a92e" ? "fill-yellow" : "fill-white") : k.startsWith("transition") ? "transition" : k; };
const LINE_KINDS = new Set(["lane", "centre", "edge", "median-edge", "transition", "fill-yellow", "fill-white"]);
// The lines, sampled, filed by 1 m cell for the City's lanes to be read against.
const lineCells = new Map();
const lines = [];
// (The fill's lines are logged a station's segment at a time: chained here into the lines they
// make, end to end, so their ends are the lines' ends.)
const recs = [], fillSegs = new Map();
for (const rec of H.paintedLines) {
  const kind = kindOf(rec.key);
  if (!LINE_KINDS.has(kind)) continue;
  if (kind.startsWith("fill") && rec.xz.length === 4) { if (!fillSegs.has(kind)) fillSegs.set(kind, []); fillSegs.get(kind).push([[rec.xz[0], rec.xz[1]], [rec.xz[2], rec.xz[3]]]); continue; }
  recs.push({ kind, xz: rec.xz });
}
for (const [kind, segs] of fillSegs) {
  const key = ([x, z]) => `${Math.round(x * 20)}:${Math.round(z * 20)}`;
  const at = new Map();
  segs.forEach((sg, i) => { for (const p of sg) { const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
  const used = new Uint8Array(segs.length);
  const walk = (i, from) => { const chain = [from]; let cur = i, p = from; for (;;) { used[cur] = 1; const sg = segs[cur], q = key(sg[0]) === key(p) ? sg[1] : sg[0]; chain.push(q); const next = (at.get(key(q)) || []).find((j) => !used[j]); if (next === undefined) break; cur = next; p = q; } return chain; };
  for (let i = 0; i < segs.length; i += 1) {
    if (used[i]) continue;
    // From an end of its chain: walk back first.
    let start = i, p = segs[i][0], guard = 0;
    const seen = new Set([i]);
    for (;;) { const prev = (at.get(key(p)) || []).find((j) => j !== start && !used[j] && !seen.has(j)); if (prev === undefined || guard++ > 100000) break; seen.add(prev); const sg = segs[prev]; p = key(sg[0]) === key(p) ? sg[1] : sg[0]; start = prev; }
    const chain = walk(start, key(segs[start][0]) === key(p) ? segs[start][0] : segs[start][1]);
    const xz = new Float32Array(chain.length * 2);
    chain.forEach(([x, z], k) => { xz[k * 2] = x; xz[k * 2 + 1] = z; });
    recs.push({ kind, xz });
  }
}
for (const rec of recs) {
  const kind = rec.kind;
  const xz = rec.xz, n = xz.length / 2;
  let nearAny = false;
  for (let i = 0; i < n && !nearAny; i += 1) if (nearIsland(xz[i * 2], xz[i * 2 + 1])) nearAny = true;
  if (!nearAny) continue;
  const pts = [];
  for (let i = 0; i < n; i += 1) pts.push([xz[i * 2], xz[i * 2 + 1]]);
  lines.push({ kind, pts });
  for (let i = 1; i < n; i += 1) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / STEP));
    for (let k = 0; k < m; k += 1) {
      const x = ax + (bx - ax) * k / m, z = az + (bz - az) * k / m;
      // (Across a street that crosses it, away from a junction's reach: in a gap between islands
      // where the cross street's traffic goes through.)
      if (nearIsland(x, z) && call(H.crosswiseAt, x, z, Math.atan2(bz - az, bx - ax)) && !inJunction(x, z)) { bump("line_across_street", kind, L / m); worst("line_across_street", [+x.toFixed(1), +z.toFixed(1), kind]); }
      const key = Math.floor(x) * 65536 + Math.floor(z);
      if (!lineCells.has(key)) lineCells.set(key, []);
      lineCells.get(key).push(x, z, kind === "lane" || kind === "centre" || kind === "median-edge" || kind === "fill-yellow" || kind === "fill-white" ? 1 : 0);
      if (!nearIsland(x, z)) continue;
      const d = islandD(x, z, 1);
      if (d < -0.1) { bump("line_on_island", kind, L / m); worst("line_on_island", [+x.toFixed(1), +z.toFixed(1), kind, +d.toFixed(2)]); }
    }
  }
}
for (const c of Object.values(out.categories)) c.count = +c.count.toFixed(1);
// The ends.
for (const { kind, pts } of lines) {
  if (pts.length < 2) continue;
  for (const atStart of [true, false]) {
    const e = atStart ? pts[0] : pts[pts.length - 1];
    // The direction it runs out of its end, over the last metre or two.
    let k = atStart ? 1 : pts.length - 2, run = 0;
    while (k > 0 && k < pts.length - 1 && Math.hypot(pts[k][0] - e[0], pts[k][1] - e[1]) < 2) k += atStart ? 1 : -1;
    const q = pts[k], L = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1, ux = (e[0] - q[0]) / L, uz = (e[1] - q[1]) / L;
    if (!nearIsland(e[0], e[1])) continue;
    bump("line_ends_near", kind);
    const dI = islandD(e[0], e[1], 2.5), dS = saidD(e[0], e[1], 1.5);
    if (dS <= 1.0 && dI > 1.5) { bump("end_at_old_outline", kind); worst("end_at_old_outline", [+e[0].toFixed(1), +e[1].toFixed(1), kind]); }
    if (dI <= 1.5) { bump("end_at_island", kind); continue; }
    // Straight on: an island's nose within 10 m over the roadway?
    for (let d = STEP; d <= 10; d += STEP) {
      const x = e[0] + ux * d, z = e[1] + uz * d;
      if (inJunction(x, z)) break;
      if (islandD(x, z, 0.5) <= 0.3) {
        if (d >= 1.5) { bump("end_short", kind); worst("end_short", [+e[0].toFixed(1), +e[1].toFixed(1), kind, +d.toFixed(1)]); }
        break;
      }
      if (!roadway(x, z)) break;
      run = d;
    }
  }
}
// The stop lines.
for (const c of H.legends || []) {
  if (c.kind !== "bar" || !Array.isArray(c.corners) || c.corners.length !== 4) continue;
  const [p0, p1, p2, p3] = c.corners, a = [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2], b = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  if (!nearIsland(a[0], a[1]) && !nearIsland(b[0], b[1])) continue;
  bump("bars_near");
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / STEP));
  let over = 0;
  for (let k = 1; k < m; k += 1) if (islandD(a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m, 0.5) < -0.05) over += L / m;
  if (over > 0.2) { bump("bar_across_island"); worst("bar_across_island", [+c.x.toFixed(1), +c.z.toFixed(1), +over.toFixed(1), c.id]); }
}
for (const a of H.arrows || []) {
  if (!nearIsland(a.x, a.z)) continue;
  bump("arrows_near");
  if (islandD(a.x, a.z, 1) < 0.5) { bump("arrow_on_island"); worst("arrow_on_island", [+a.x.toFixed(1), +a.z.toFixed(1)]); }
}
// The junctions' legends and the bus boxes, as drawn (triangles).
const root = H.root;
root.updateMatrixWorld(true);
const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
const plots = (opts.plots || []).map(([x, z, r]) => ({ x, z, r, lines: [], city: [], tris: [] }));
const inPlot = (x, z) => plots.filter((p) => Math.abs(x - p.x) <= p.r && Math.abs(z - p.z) <= p.r);
root.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !m.geometry?.attributes?.position) return;
  const key = String(m.userData?.surface || m.name || "");
  const legend = /road_legend|bus_zone/.test(key), crossing = /^crossing/.test(key);
  if (!legend && !crossing) return;
  const R = new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld);
  const pos = m.geometry.attributes.position, idx = m.geometry.index, n = idx ? idx.count : pos.count;
  if (n > 3e6) return;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(R);
    b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(R);
    c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(R);
    const x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    const ps = inPlot(x, z);
    for (const p of ps) if (p.tris.length < 20000) p.tris.push([crossing ? "crossing" : key.replace(/^furniture:/, ""), [a.x, a.z, b.x, b.z, c.x, c.z].map((v) => +v.toFixed(2))]);
    if (!legend || !nearIsland(x, z)) continue;
    if (islandD(x, z, 0.5) < -0.1) { bump("legend_on_island", key.replace(/^furniture:/, "")); worst("legend_on_island", [+x.toFixed(1), +z.toFixed(1), key]); }
  }
});
for (const p of plots) for (const { kind, pts } of lines) {
  if (!pts.some(([x, z]) => Math.abs(x - p.x) <= p.r && Math.abs(z - p.z) <= p.r)) continue;
  p.lines.push([kind, pts.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])]);
}

// ---- the City's driving lanes ----
const city = window.kerbsideCity?.();
const net = city?.routeNet?.();
out.city = { streets: Boolean(net?.streets), lanes: Boolean(net?.lanes) };
if (net?.streets && net.lanes) {
  const P = net.lanes;
  const S = net.streets;
  const toGuest = (x, z) => [(x - g.ox) / g.sx, z - g.oz];
  // The drive edges with an end near an island (in the guest's frame).
  const seen = new Set();
  let routes = 0, samples = 0;
  const lineNear = (x, z, r) => {
    let best = Infinity;
    for (let ix = Math.floor(x - r); ix <= Math.floor(x + r); ix += 1) for (let iz = Math.floor(z - r); iz <= Math.floor(z + r); iz += 1) {
      const list = lineCells.get(ix * 65536 + iz);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 3) if (list[k + 2]) best = Math.min(best, Math.hypot(list[k] - x, list[k + 1] - z));
    }
    return best;
  };
  // Along a cast across the lane from (x, z) in (nx, nz): the first painted line, island kerb or
  // roadway's edge, up to 9 m. { d, what }.
  const boundary = (x, z, nx, nz) => {
    for (let d = 0.25; d <= 9; d += 0.25) {
      const px = x + nx * d, pz = z + nz * d;
      if (lineNear(px, pz, 0.15) < 0.15) return { d, what: "paint" };
      if (islandD(px, pz, 0.3) < 0) return { d, what: "island" };
      if (!roadway(px, pz)) return { d, what: "edge" };
    }
    return { d: 9, what: "none" };
  };
  const prevOf = (n, tag) => { for (const e of S.edges[n] || []) { const back = (S.edges[e.to] || []).find((r) => r.to === n && r.drive && r.way === tag); if (back) return e.to; } return null; };
  const nextOf = (n, tag, from) => { for (const e of S.edges[n] || []) if (e.drive && e.way === tag && e.to !== from) return e.to; return null; };
  for (let n = 0; n < S.nodes.length; n += 1) {
    const N = S.nodes[n];
    if (!N?.drive) continue;
    const [gx, gz] = toGuest(N.x, N.z);
    if (!nearIsland(gx, gz)) continue;
    for (const e of S.edges[n] || []) {
      if (!e.drive || e.length < 1) continue;
      const key = `${n}>${e.to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // A route along its street through this edge: back and on up to ~40 m.
      let a = n, back = 0, guard = 0;
      while (back < 40 && guard++ < 20) { const p = prevOf(a, e.way); if (p === null) break; back += Math.hypot(S.nodes[p].x - S.nodes[a].x, S.nodes[p].z - S.nodes[a].z); a = p; }
      let b = e.to, on = 0, from = n; guard = 0;
      while (on < 40 && guard++ < 20) { const q = nextOf(b, e.way, from); if (q === null) break; on += Math.hypot(S.nodes[q].x - S.nodes[b].x, S.nodes[q].z - S.nodes[b].z); from = b; b = q; }
      let route = null;
      try { route = S.route(a, b, "drive"); } catch { route = null; }
      if (!route || route.pts.length < 2) continue;
      routes += 1;
      // The stretch of the route that is this edge.
      const ia = route.ids.indexOf(n), ib = route.ids.indexOf(e.to);
      if (ia < 0 || ib !== ia + 1) continue;
      const lanes = P.laneCount(route, ia);
      for (let j = 0; j < lanes; j += 1) {
        const side = (h, c, pk, i, r) => P.laneOffset(h, c, pk, i, r, j);
        const poly = [];
        for (let d = route.s[ia]; d <= route.s[ib] + 1e-6; d += 1) {
          const at = P.alongRoute(route, d, side);
          const [x, z] = toGuest(at.x, at.z);
          poly.push([+x.toFixed(2), +z.toFixed(2)]);
          if (!nearIsland(x, z)) continue;
          samples += 1;
          const dI = islandD(x, z, 1.5);
          if (dI < 1.0) { bump("city_lane_island", null, 1); worst("city_lane_island", [+x.toFixed(1), +z.toFixed(1), e.name, j, +dI.toFixed(2)]); }
          if (inBox(x, z)) continue;
          const dl = lineNear(x, z, 1);
          if (dl < 0.9) { bump("city_lane_on_line", null, 1); worst("city_lane_on_line", [+x.toFixed(1), +z.toFixed(1), e.name, j, +dl.toFixed(2)]); }
          // The painted lane it is in.
          const ahead = P.alongRoute(route, Math.min(route.length, d + 1), side), [x2, z2] = toGuest(ahead.x, ahead.z);
          const L = Math.hypot(x2 - x, z2 - z);
          if (L < 0.3) continue;
          const nx = -(z2 - z) / L, nz = (x2 - x) / L;
          const l = boundary(x, z, nx, nz), r = boundary(x, z, -nx, -nz);
          if (l.what === "edge" || r.what === "edge" || l.what === "none" || r.what === "none") continue;
          bump("city_vs_paint_compared", null, 1);
          const off = Math.abs(l.d - r.d) / 2;
          // (How far, in bands: how big the difference is, not only how often.)
          { const H = (out.cityVsPaintHist ||= { "<0.25": 0, "0.25-0.5": 0, "0.5-1": 0, "1-1.5": 0, "1.5-2": 0, ">2": 0 });
            H[off < 0.25 ? "<0.25" : off < 0.5 ? "0.25-0.5" : off < 1 ? "0.5-1" : off < 1.5 ? "1-1.5" : off < 2 ? "1.5-2" : ">2"] += 1; }
          if (off > 0.5) { bump("city_vs_paint", null, 1); worst("city_vs_paint", [+x.toFixed(1), +z.toFixed(1), e.name, j, +off.toFixed(2), l.what, r.what]); }
        }
        for (const p of plots) if (poly.some(([x, z]) => Math.abs(x - p.x) <= p.r && Math.abs(z - p.z) <= p.r)) p.city.push([j, poly]);
      }
    }
  }
  out.city.routes = routes; out.city.samples = samples;
}
// The places: the worst listed by cluster (5 m cells), most first.
for (const [cat, list] of Object.entries(out.worst)) {
  const cl = new Map();
  for (const it of list) { const k = `${Math.round(it[0] / 5) * 5},${Math.round(it[1] / 5) * 5}`; cl.set(k, (cl.get(k) || 0) + 1); }
  out.worst[cat] = { places: [...cl].sort((p, q) => q[1] - p[1]).slice(0, 25), sample: list.slice(0, 40) };
}
if (plots.length) {
  out.plots = plots.map((p) => ({ ...p,
    laid: laid.filter((s) => s.box[2] > p.x - p.r && s.box[0] < p.x + p.r && s.box[3] > p.z - p.r && s.box[1] < p.z + p.r).map((s) => s.ring.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])),
    said: said.filter((s) => s.box[2] > p.x - p.r && s.box[0] < p.x + p.r && s.box[3] > p.z - p.r && s.box[1] < p.z + p.r).map((s) => s.ring.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])),
    arrows: (H.arrows || []).filter((a) => Math.abs(a.x - p.x) <= p.r && Math.abs(a.z - p.z) <= p.r).map((a) => [+a.x.toFixed(2), +a.z.toFixed(2), +a.ux.toFixed(3), +a.uz.toFixed(3)]),
    // The ground on a 0.5 m lattice: r roadway, b a junction's box, i island, . off.
    lattice: (() => { const rows = []; for (let z = p.z - p.r; z <= p.z + p.r; z += 0.5) { let row = ""; for (let x = p.x - p.r; x <= p.x + p.r; x += 0.5) row += islandD(x, z, 0.1) < 0 ? "i" : inBox(x, z) ? "b" : roadway(x, z) ? "r" : "."; rows.push(row); } return rows; })() }));
}
out.paintStats = W.kerbsideIslandPaint?.() || null;
out.ms = Math.round(performance.now() - t0);
return out;
