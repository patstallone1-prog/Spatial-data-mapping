// Sidewalk audit for tools/dev/kb_page.mjs (City mode, or a region page): along every street's
// kerb, where a sidewalk should be and none is drawn. Measured in the page's own frame against
// what is drawn (the triangles under the region's root), not against what the builders meant.
//
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 5 \
//     --js tools/dev/sidewalk_audit/audit.js > run.json
//   python3 tools/dev/sidewalk_audit/report.py run.json             (counts, worst places)
//   python3 tools/dev/sidewalk_audit/plot.py run.json k out.png      (the k-th plotted place)
//
// Options before the step: --eval "window.__sidewalkAuditOpts = { plots: [[x, z, r]], depth: 3 }".
//
// Where a sidewalk should be (page metres, x east, z south), on a 0.5 m lattice:
//   along every carriageway piece of a street (not a service way, a junction's inside piece or a
//   tunnel), on both sides, from 0.5 m past its kerb out to `depth` (3 m) or the first building,
//   other carriageway, junction box or island built -- and not where the strip carries on into
//   another carriageway within 8 m of the kerb with no building first (a median, the gap
//   between a divided street's halves). Only inside the area's boxes (City's windowBoxes).
// What is drawn there: the highest flat triangle of the region's ground at the cell's middle --
//   walk    walk, narrow walk, kerb, inferred paving, plaza, island tops, pads, tree pits, ramps;
//   low     the underlays (the walk's concrete, low: it shows only where nothing covers it);
//   road    road, its paint, gutters, bike lanes, asphalt;
//   other   yards, lots, parks, grass;
//   bare    terrain, or nothing.
// A missing cell is one whose top is road, other or bare. Missing cells that touch make one hole:
//   speck  under 0.75 m2 (two cells): a seam, not counted as a failure;
//   square under 6 m2 and under 4 m across: a square or two of the walk;
//   chunk  under 15 m along;
//   run    15 m or more: a block's frontage, or most of it.
const opts = window.__sidewalkAuditOpts || {};
const DEPTH = opts.depth ?? 3.0, C = 0.5, STEP = 0.5;
const K = window.kerbside, ag = K?.activeGuest, g = typeof ag === "function" ? ag() : ag;
const W = g?.window || window;
const H = W.kerbsideSidewalkHooks?.();
if (!H) return { error: "no kerbsideSidewalkHooks on the page (rebuild the pages)" };
const THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const t0 = performance.now();
const boxesLL = (opts.window !== false && g?.windowBoxes?.length) ? g.windowBoxes : null;
const inWindow = (x, z) => { if (!boxesLL || !H.lonLat) return true; const [lon, lat] = H.lonLat(x, z); return boxesLL.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d); };
const carriage = (x, z, s = 0) => { try { return H.insideCarriageway(x, z, s); } catch { return false; } };
const jbox = (x, z) => { try { return H.insideJunctionBox(x, z); } catch { return false; } };
const bldg = (x, z) => { try { return Boolean(H.buildingAt(x, z)); } catch { return false; } };
const isle = (x, z) => { try { return Boolean(H.builtIslandAt(x, z)); } catch { return false; } };
const stale = (x, z) => { try { return Boolean(H.staleIslandAt(x, z)); } catch { return false; } };
const fill = (x, z) => { try { return Boolean(H.roadFillAreaAt(x, z)); } catch { return false; } };

// ---- where a sidewalk should be ----
const drawnSide = new Map();
// (Each street side as the page laid it: drawn, drawn round a mapped footway, or not drawn.)
for (const s of H.sides) if (s.way?.id != null) { const m = drawnSide.get(s.way.id) || {}; m[s.side] = s.drawn ? (s.round ? "round" : "drawn") : "not"; drawnSide.set(s.way.id, m); }
const expect = new Map();   // cell key -> [segIndex, side, d]
const stats = { segments: 0, stations: 0, median_stations: 0, side_not_drawn_cells: 0, expected_cells: 0 };
const key = (x, z) => Math.floor(x / C) * 1048576 + Math.floor(z / C);
const keyXZ = (k) => { const i = Math.round(k / 1048576), j = k - i * 1048576; return [(i + 0.5) * C, (j + 0.5) * C]; };
const segs = H.segments;
segs.forEach((s, si) => {
  const w = s.way;
  if (!w || w.unmarked || w.junction || w.tunnel) return;
  if (/^(footway|path|cycleway|steps|pedestrian|track|bridleway|corridor|motorway|motorway_link|service|construction)$/.test(w.kind || "")) return;
  const [ax, az] = s.a, [bx, bz] = s.b, L = Math.hypot(bx - ax, bz - az);
  if (!(L > 0.2)) return;
  stats.segments += 1;
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  for (let t = STEP / 2; t < L; t += STEP) {
    const px = ax + ux * t, pz = az + uz * t;
    if (!inWindow(px, pz)) continue;
    const half = s.halfA === undefined || s.halfA === s.halfB ? s.half : s.halfA + (s.halfB - s.halfA) * (t / L);
    for (const side of [1, -1]) {
      // left of travel (x east, z south): (uz, -ux); side +1 is the left.
      const nx = side * uz, nz = -side * ux;
      stats.stations += 1;
      const cells = [];
      let stop = null;
      for (let d = half + 0.5; d <= half + DEPTH + 1e-6; d += C) {
        const x = px + nx * d, z = pz + nz * d;
        if (bldg(x, z)) { stop = "building"; break; }
        if (carriage(x, z, 0) || jbox(x, z)) { stop = "road"; break; }
        // (The asphalt module 16 lays between the kerbs where no carriageway reaches: roadway.)
        if (fill(x, z)) { stop = "fill"; stats.fill_stops = (stats.fill_stops || 0) + 1; break; }
        if (isle(x, z) || stale(x, z)) { stop = "island"; break; }
        cells.push(key(x, z));
      }
      if (!cells.length) continue;
      // A median: the strip runs on into another carriageway before any building.
      // (An island, the fill's asphalt or where an island was said to be, beyond: a strip in the
      // roadway, not a frontage.)
      if (stop === "road" || stop === "island" || stop === "fill" || stop === null) {
        let med = stop !== null;
        if (!med) for (let d = half + DEPTH + C; d <= half + 8; d += C) {
          const x = px + nx * d, z = pz + nz * d;
          if (bldg(x, z)) break;
          if (carriage(x, z, 0) || jbox(x, z)) { med = true; break; }
        }
        if (med) { stats.median_stations += 1; continue; }
      }
      const how = w.id != null ? drawnSide.get(w.id)?.[side] : undefined, notDrawn = how === "not", round = how === "round";
      for (const k of cells) if (!expect.has(k)) { expect.set(k, [si, side, notDrawn ? 1 : round ? 2 : 0]); if (notDrawn) stats.side_not_drawn_cells += 1; if (round) stats.side_round_cells = (stats.side_round_cells || 0) + 1; }
    }
  }
});
stats.expected_cells = expect.size;
stats.ms_expect = Math.round(performance.now() - t0);

// ---- what is drawn: the highest flat ground triangle at each expected cell ----
const FAM = { none: 0, walk: 1, low: 2, road: 3, other: 4, bare: 5 };
const FAMN = ["none", "walk", "low", "road", "other", "bare"];
const famOf = (m) => {
  const k = String(m.userData?.surface || m.name || "");
  if (m.userData?.crossingRamp) return FAM.walk;
  // (The asphalt at the kerb's foot and beside it, module 16b: road, though it is an underlay.)
  if (/^road_edge/.test(k)) return FAM.road;
  if (/underlay$/.test(k)) return FAM.low;
  if (/^(walk|walk_narrow|kerb|inferred:paving|plaza|median|transit_island|tactile_warning|tree_pit|front_walk|island)$/.test(k)) return FAM.walk;
  if (/^(road|crossing|crossing_edges|marking|waterworks:gutter|bike|inferred:asphalt|inferred:service|parking_bays|junction|furniture:road_legend|road_edge)/.test(k)) return FAM.road;
  if (/^(yard|park|inferred:grass|parking_lot|service_yard|setback|front|lot|grass|garden|sand|beach|water)/.test(k)) return FAM.other;
  if (/^(terrain|tile|ground)/.test(k)) return FAM.bare;
  return -1;
};
const cellIdx = new Map(); let n = 0;
for (const k of expect.keys()) cellIdx.set(k, n++);
// (Plots: every cell in a plot's square, expected or not, for context.)
const plots = (opts.plots || []).map(([x, z, r]) => ({ x, z, r }));
for (const p of plots) for (let x = p.x - p.r; x <= p.x + p.r; x += C) for (let z = p.z - p.r; z <= p.z + p.r; z += C) { const k = key(x, z); if (!cellIdx.has(k)) cellIdx.set(k, n++); }
// (Corners: every cell within CORNER_R of a street corner -- where two neighbouring legs' kerb
// lines meet, kerbsideSidewalkHooks().corners -- expected or not, for the corner measures below.)
const CORNER_R = opts.cornerR ?? 10, CORNER_NEAR = opts.cornerNear ?? 12;
const cornerPts = (H.corners?.kerbs || []).filter((q) => inWindow(q.x, q.z));
const cornerZone = new Map();   // cell key -> index of the nearest corner
for (let qi = 0; qi < cornerPts.length; qi += 1) {
  const q = cornerPts[qi];
  for (let x = q.x - CORNER_R; x <= q.x + CORNER_R; x += C) for (let z = q.z - CORNER_R; z <= q.z + CORNER_R; z += C) {
    const k = key(x, z), [cx, cz] = keyXZ(k), d = Math.hypot(cx - q.x, cz - q.z);
    if (d > CORNER_R) continue;
    const was = cornerZone.get(k);
    if (was === undefined || Math.hypot(cx - cornerPts[was].x, cz - cornerPts[was].z) > d) cornerZone.set(k, qi);
    if (!cellIdx.has(k)) cellIdx.set(k, n++);
  }
}
stats.corners = cornerPts.length; stats.corner_cells = cornerZone.size; stats.ms_zone = Math.round(performance.now() - t0);
// The highest of each kind at each cell (and the mesh it came from).
const famY = [1, 2, 3, 4, 5].map(() => new Float32Array(n).fill(-1e9)), famK = [1, 2, 3, 4, 5].map(() => new Int32Array(n).fill(-1));
const topF = new Uint8Array(n), topKey = new Int32Array(n).fill(-1), keyNames = [], keyIds = new Map();
const walkY = famY[0];
const root = H.root; root.updateMatrixWorld(true);
const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
const visible = (m) => { for (let p = m; p && p !== root; p = p.parent) if (!p.visible) return false; return true; };
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), R = new THREE.Matrix4();
let trisSeen = 0;
root.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !visible(m) || !m.geometry?.attributes?.position) return;
  const fam = famOf(m);
  if (fam < 0) return;
  const kname = `${m.userData?.surface || m.name}${m.userData?.basis ? "|" + m.userData.basis : ""}${m.userData?.crossingRamp ? "|ramp" : ""}${m.userData?.mergeKey ? "@" + String(m.userData.mergeKey).split("|")[0] : ""}`;
  if (!keyIds.has(kname)) { keyIds.set(kname, keyNames.length); keyNames.push(kname); }
  const kid = keyIds.get(kname);
  R.multiplyMatrices(rootInv, m.matrixWorld);
  const pos = m.geometry.attributes.position, idx = m.geometry.index, cnt = idx ? idx.count : pos.count;
  const gr = m.geometry.groups?.length ? null : null;
  for (let t = 0; t + 2 < cnt; t += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(R);
    b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(R);
    c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(R);
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const ny = uz * vx - ux * vz, nl = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    if (!(nl > 0) || Math.abs(ny) / nl < 0.7) continue;
    trisSeen += 1;
    const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.floor(Math.min(a.x, b.x, c.x) / C), i1 = Math.floor(Math.max(a.x, b.x, c.x) / C);
    const j0 = Math.floor(Math.min(a.z, b.z, c.z) / C), j1 = Math.floor(Math.max(a.z, b.z, c.z) / C);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400000) continue;
    for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) {
      const ci = cellIdx.get(i * 1048576 + j);
      if (ci === undefined) continue;
      const px = (i + 0.5) * C, pz = (j + 0.5) * C;
      const wa = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d, wb = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d;
      if (wa < -1e-4 || wb < -1e-4 || wa + wb > 1 + 1e-4) continue;
      const y = wa * a.y + wb * b.y + (1 - wa - wb) * c.y;
      if (y > famY[fam - 1][ci]) { famY[fam - 1][ci] = y; famK[fam - 1][ci] = kid; }
    }
  }
});
// What shows at each cell: the highest kind; the walk only where it stands clear (1 cm) of the
// road and the other covers -- within a centimetre the two fight, and the asphalt was seen.
for (let ci = 0; ci < n; ci += 1) {
  let best = 0, by = -1e9;
  for (let f = 2; f <= 5; f += 1) if (famY[f - 1][ci] > by) { by = famY[f - 1][ci]; best = f; }
  const wy = famY[0][ci];
  if (wy > -1e8 && (best === 0 || wy >= by + 0.01 || (best === FAM.low || best === FAM.bare) && wy >= by)) best = FAM.walk;
  topF[ci] = best; topKey[ci] = best ? famK[best - 1][ci] : -1;
}
stats.tris = trisSeen;
stats.ms_raster = Math.round(performance.now() - t0);
const famAt = (k) => { const ci = cellIdx.get(k); return ci === undefined ? 0 : topF[ci]; };
const missingFam = (f) => f === FAM.road || f === FAM.other || f === FAM.bare || f === FAM.none;

// ---- the holes ----
const out = { stats, families: {}, classes: {}, worst: {}, ms: 0 };
for (const k of expect.keys()) { const f = FAMN[famAt(k)]; out.families[f] = (out.families[f] || 0) + 1; }
const seen = new Set(), holes = [];
for (const [k0] of expect) {
  if (seen.has(k0) || !missingFam(famAt(k0))) continue;
  const cells = [k0]; seen.add(k0);
  for (let h = 0; h < cells.length; h += 1) {
    const k = cells[h], i = Math.round(k / 1048576), j = k - i * 1048576;
    for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) {
      const q = (i + di) * 1048576 + (j + dj);
      if (seen.has(q) || !expect.has(q) || !missingFam(famAt(q))) continue;
      seen.add(q); cells.push(q);
    }
  }
  holes.push(cells);
}
for (const cells of holes) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, sx = 0, sz = 0;
  const ids = {};
  const tops = {}, ways = {}, why = { paved: 0, buried: 0, notDrawn: 0, fill: 0, stale: 0, mapped: 0, keys: {}, cuts: {} };
  for (const k of cells) {
    const [x, z] = keyXZ(k); sx += x; sz += z;
    x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    const ci = cellIdx.get(k), f = FAMN[topF[ci]]; tops[f] = (tops[f] || 0) + 1;
    if (topKey[ci] >= 0) { const kn = keyNames[topKey[ci]]; why.keys[kn] = (why.keys[kn] || 0) + 1; }
    const [si, side, nd] = expect.get(k), w = segs[si].way, wn = `${w?.name || w?.kind || "?"}:${side}`; ways[wn] = (ways[wn] || 0) + 1;
    const ik = `${w?.id}:${side}`; ids[ik] = (ids[ik] || 0) + 1;
    if (nd === 1) why.notDrawn += 1;
    if (nd === 2) why.round = (why.round || 0) + 1;
    if (walkY[ci] > -1e8) why.buried += 1;
    try { if (H.pavementSurfaceAt(x, z) !== null) why.paved += 1; } catch {}
    try { if (H.roadFillAreaAt(x, z)) why.fill += 1; } catch {}
    try { if (H.staleIslandAt(x, z)) why.stale += 1; } catch {}
    try { if (H.mappedWalkNear(x, z)) why.mapped += 1; } catch {}
    try { const cu = H.shapeCutsAt(x, z); if (cu) for (const [r, v] of Object.entries(cu)) why.cuts[r] = (why.cuts[r] || 0) + v; } catch {}
  }
  const area = cells.length * C * C, len = Math.hypot(x1 - x0 + C, z1 - z0 + C);
  const cls = area < 0.75 ? "speck" : area < 6 && len < 4 ? "square" : len < 15 ? "chunk" : "run";
  const e = out.classes[cls] ||= { count: 0, m2: 0 }; e.count += 1; e.m2 += area;
  // (What shows in the holes, by surface, all holes and specks too: the asphalt of the kerbside fill,
  // a yard, the road's own.)
  for (const [kn, v] of Object.entries(why.keys)) { const kk = kn.split("@")[0]; (out.missing_by_top ||= {})[kk] = +(((out.missing_by_top[kk] || 0) + v * C * C).toFixed(2)); }
  // (How the page laid the side most of the hole is on: addKerbsidePavement's log.)
  const topId = Object.entries(ids).sort((p, q) => q[1] - p[1])[0]?.[0] || "", [lid, lside] = topId.split(":");
  why.lay = (H.layLog || []).filter((e) => String(e.id) === lid && String(e.side) === lside).slice(0, 4);
  const item = { x: +(sx / cells.length).toFixed(1), z: +(sz / cells.length).toFixed(1), m2: +area.toFixed(2), len: +len.toFixed(1), box: [x0, z0, x1, z1].map((v) => +v.toFixed(1)), tops, ways, why };
  (out.worst[cls] ||= []).push(item);
}
for (const [cls, list] of Object.entries(out.worst)) { list.sort((p, q) => q.m2 - p.m2); out.worst[cls] = list.slice(0, opts.keep ?? 40); }
for (const e of Object.values(out.classes)) e.m2 = +e.m2.toFixed(1);
out.missing_m2 = +Object.entries(out.classes).filter(([k]) => k !== "speck").reduce((s, [, e]) => s + e.m2, 0).toFixed(1);
out.expected_m2 = +(expect.size * C * C).toFixed(1);
// ---- plots: every cell, its top; expected cells upper case ----
if (plots.length) out.plots = plots.map((p) => {
  const rows = [];
  for (let z = p.z - p.r; z <= p.z + p.r; z += C) { let row = ""; for (let x = p.x - p.r; x <= p.x + p.r; x += C) { const k = key(x, z), f = famAt(k), ch = "NWLROB"[f]; row += expect.has(k) ? ch : ch.toLowerCase(); } rows.push(row); }
  return { ...p, rows };
});
// ---- corners ----
// Within CORNER_NEAR of a corner (most of a hole's cells): a corner hole; the rest mid-block.
// Jagged pieces, within CORNER_R of a corner:
//   walk_on_road  walk shown well on the roadway: half a metre or more inside a street's carriageway,
//                 or in a junction's box or the road fill, not on an island built (bulb-outs apart:
//                 the walk carried to the city's kerb where it steps into the roadway);
//   stray         a piece of walk shown that touches no other walk and is under 3 m2 (a tooth, a
//                 sliver, a scrap left in the corner), not on an island built and not cut by the
//                 zone's edge;
//   sliver        a piece of walk whose cells are mostly at its edge (under a metre wide), 3 m2 or more,
//                 touching no other walk.
const nearCorner = (x, z) => { const k = key(x, z), qi = cornerZone.get(k); if (qi === undefined) return -1; const [cx, cz] = keyXZ(k); return Math.hypot(cx - cornerPts[qi].x, cz - cornerPts[qi].z) <= CORNER_NEAR ? qi : -1; };
const perCorner = new Map();
const pc = (qi) => { let e = perCorner.get(qi); if (!e) perCorner.set(qi, e = { missing_m2: 0, holes: 0, on_road_m2: 0, stray: 0, stray_m2: 0, sliver: 0, sliver_m2: 0 }); return e; };
const split = { corner: {}, mid: {} };
for (const cells of holes) {
  const area = cells.length * C * C;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; const at = new Map();
  for (const k of cells) { const [x, z] = keyXZ(k); x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); const qi = nearCorner(x, z); if (qi >= 0) at.set(qi, (at.get(qi) || 0) + 1); }
  const len = Math.hypot(x1 - x0 + C, z1 - z0 + C), cls = area < 0.75 ? "speck" : area < 6 && len < 4 ? "square" : len < 15 ? "chunk" : "run";
  let inC = 0, top = -1, topN = 0; for (const [qi, m] of at) { inC += m; if (m > topN) { topN = m; top = qi; } }
  const where = inC * 2 >= cells.length ? "corner" : "mid";
  const e = split[where][cls] ||= { count: 0, m2: 0 }; e.count += 1; e.m2 = +(e.m2 + area).toFixed(2);
  if (where === "corner" && cls !== "speck") { const p = pc(top); p.missing_m2 += area; p.holes += 1; }
}
// (A street's carriageway: a driveway or a parking aisle runs on under the walk, docs/135b.)
const street = (x, z, s) => { try { return (H.insideStreetCarriageway || H.insideCarriageway)(x, z, s); } catch { return false; } };
const onRoadAt = (x, z) => (street(x, z, 0.5) || jbox(x, z) || fill(x, z)) && !isle(x, z);
const walkShown = (k) => { const ci = cellIdx.get(k); return ci !== undefined && topF[ci] === FAM.walk; };
const jag = { on_road_cells: 0, stray: 0, stray_m2: 0, sliver: 0, sliver_m2: 0, by_key: {} };
for (const [k, qi] of cornerZone) {
  if (!walkShown(k)) continue;
  const [x, z] = keyXZ(k);
  if (!onRoadAt(x, z)) continue;
  const kn = keyNames[topKey[cellIdx.get(k)]] || "?"; jag.by_key[kn] = (jag.by_key[kn] || 0) + 1;
  // (A bulb-out is the walk carried out to the city's kerb where it steps into the roadway: meant.)
  if (/@walk:bulb$/.test(kn)) { jag.bulb_cells = (jag.bulb_cells || 0) + 1; continue; }
  jag.on_road_cells += 1; pc(qi).on_road_m2 += C * C;
}
const pieceSeen = new Set();
for (const [k0, q0] of cornerZone) {
  if (pieceSeen.has(k0) || !walkShown(k0)) continue;
  const cells = [k0]; pieceSeen.add(k0); let cut = false;
  for (let h = 0; h < cells.length && cells.length < 4000; h += 1) {
    const k = cells[h], i = Math.round(k / 1048576), j = k - i * 1048576;
    for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) {
      const q = (i + di) * 1048576 + (j + dj);
      if (pieceSeen.has(q)) continue;
      if (!cornerZone.has(q)) { if (walkShown(q) || !cellIdx.has(q)) cut = true; continue; }
      if (!walkShown(q)) continue;
      pieceSeen.add(q); cells.push(q);
    }
  }
  if (cut || cells.length >= 4000) continue;
  const area = cells.length * C * C;
  let onIsle = 0, edge = 0; const qs = new Map();
  for (const k of cells) {
    const [x, z] = keyXZ(k); if (isle(x, z)) onIsle += 1;
    const i = Math.round(k / 1048576), j = k - i * 1048576;
    if (![[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a1, b1]) => walkShown((i + a1) * 1048576 + j + b1))) edge += 1;
    const qi = cornerZone.get(k); qs.set(qi, (qs.get(qi) || 0) + 1);
  }
  if (onIsle * 2 >= cells.length) continue;
  const qi = [...qs].sort((p, q) => q[1] - p[1])[0][0];
  if (area < 3) { jag.stray += 1; jag.stray_m2 += area; pc(qi).stray += 1; pc(qi).stray_m2 += area; }
  else if (edge >= cells.length * 0.8) { jag.sliver += 1; jag.sliver_m2 += area; pc(qi).sliver += 1; pc(qi).sliver_m2 += area; }
}
jag.ms = Math.round(performance.now() - t0);
jag.on_road_m2 = +(jag.on_road_cells * C * C).toFixed(1); jag.stray_m2 = +jag.stray_m2.toFixed(1); jag.sliver_m2 = +jag.sliver_m2.toFixed(1);
const scoreOf = (e) => e.missing_m2 + e.on_road_m2 + e.stray_m2 + e.sliver_m2;
const cornerList = [...perCorner].map(([qi, e]) => ({ x: +cornerPts[qi].x.toFixed(1), z: +cornerPts[qi].z.toFixed(1), streets: [cornerPts[qi].a, cornerPts[qi].b], valid: cornerPts[qi].valid, laid: cornerPts[qi].laid,
  ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, +(+v).toFixed(2)])), score: +scoreOf(e).toFixed(2) })).sort((p, q) => q.score - p.score);
const jaggedCorners = cornerList.filter((e) => e.on_road_m2 >= 1 || e.stray > 0 || e.sliver > 0);
out.corners = { corners: cornerPts.length, corner_r: CORNER_R, near: CORNER_NEAR, holes: split, jagged: jag,
  corners_with_holes: cornerList.filter((e) => e.holes > 0).length, jagged_corners: jaggedCorners.length,
  missing_corner_pieces: cornerPts.filter((q) => q.valid && !q.laid).length, invalid_corners: cornerPts.filter((q) => !q.valid).length,
  worst: cornerList.slice(0, opts.keepCorners ?? 40) };
for (const s1 of Object.values(split)) for (const e of Object.values(s1)) e.m2 = +e.m2.toFixed(1);
// (The worst corners' plots, from the cells the corner zones rasterised: white where none were.)
const cornerPlots = opts.cornerPlots ?? 8;
out.cornerPlots = cornerList.slice(0, cornerPlots).map((p) => {
  const r = CORNER_R, rows = [];
  // (X: walk shown on the roadway, as walk_on_road counts it.)
  for (let z = p.z - r; z <= p.z + r; z += C) { let row = ""; for (let x = p.x - r; x <= p.x + r; x += C) { const k = key(x, z), f = famAt(k), ch = "NWLROB"[f]; const [cx, cz] = keyXZ(k); row += f === FAM.walk && cornerZone.has(k) && onRoadAt(cx, cz) ? "X" : expect.has(k) ? ch : ch.toLowerCase(); } rows.push(row); }
  return { x: p.x, z: p.z, r, rows };
});
out.frontage = { sides: H.frontageStats?.sides, skipped: H.frontageStats?.skipped, filled_m2: H.frontageStats?.filled_m2, bridged_m: H.frontageStats?.bridged_m };
out.streetShapes = H.streetShapes ? { ...H.streetShapes } : null;
out.ms = Math.round(performance.now() - t0);
window.__sidewalkAuditLast = out;
return out;
