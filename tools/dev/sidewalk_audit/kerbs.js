// Kerb audit for tools/dev/kb_page.mjs (City mode, or a region page): the walk's edge against the
// road, measured on what is drawn (docs/137b). Run after the page is ready, alone or after audit.js:
//
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 5 \
//     --js tools/dev/sidewalk_audit/kerbs.js > run.json
//   python3 tools/dev/sidewalk_audit/report.py run.json      (prints this audit's part too)
//
// Options before the step: --eval "window.__kerbAuditOpts = { station: 0.5, cornerR: 6 }".
//
// Every number is read off the drawn triangles of the region (flat ones, as audit.js), at points:
//
// 1. Profiles across the kerb. Along every street carriageway piece (as audit.js: no service way,
//    junction piece or tunnel), every `station` m, on both sides, from 1 m inside the kerb line to
//    1.5 m outside it every 0.1 m, the surface shown and its top. Stations where no frontage walk
//    belongs are left out: a building, another carriageway, a junction's box, the road fill or an
//    island within 1.5 m of the kerb, a median (a carriageway again within 8 m before a building),
//    and driveways (a service carriageway beside the kerb). Each station:
//      edge   where the walk shown starts (the first 0.3 m run of walk), from the kerb line;
//      step   the walk's top there less the top shown 0.2 m before it (the kerb's face);
//    and is one of
//      ok     the edge within 0.3 m of the kerb line and the walk 6 cm or more over what is before it;
//      flat   the edge at the kerb, but the walk not raised over what is before it (walk at road
//             height, or road over walk);
//      gap    the edge more than 0.3 m out: asphalt, low concrete, a yard or bare ground between the
//             kerb and the walk (by what shows in the gap);
//      over   the edge more than 0.3 m into the carriageway (bulb-outs apart, counted as bulb);
//      none   no walk within 1.5 m of the kerb.
// 2. Edge smoothness. Along each side's run of stations, `teeth` are steps of the edge between two
//    neighbours of more than 0.25 m; `rough` stations are more than 0.15 m off the median of the
//    9 around them; `edge_len_ratio` is the drawn edge's length over the kerb's.
// 3. Corner meetings. Within `cornerR` m of each corner (kerbsideSidewalkHooks().corners) on a
//    0.25 m lattice: the pieces of walk shown (8-way, not on an island built); a corner is `split`
//    when two or more pieces of 1 m2 or more lie there (the two streets' walks do not join), and
//    `steps` are neighbouring walk cells whose tops differ by more than 3 cm (a lip between pieces
//    laid at different heights; ramps apart).
// 4. Furniture. Every instance of an instanced mesh under the region (not cars, people, animals,
//    plants' leaves, ground, wires or lamp arms) in the window: what is shown under its foot --
//    walk, island, road, low (an underlay: concrete at ground height), other (a yard, a park, a
//    lot) or bare -- and whether that point is roadway (a street carriageway, a junction's box,
//    the road fill).
const opts = window.__kerbAuditOpts || {};
const STATION = opts.station ?? 0.5, D0 = -1.0, D1 = 1.5, DS = 0.1, CORNER_R = opts.cornerR ?? 6, CC = 0.25;
const K = window.kerbside, ag = K?.activeGuest, g = typeof ag === "function" ? ag() : ag;
const W = g?.window || window;
const H = W.kerbsideSidewalkHooks?.();
if (!H) return { error: "no kerbsideSidewalkHooks on the page (rebuild the pages)" };
const THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const t0 = performance.now();
const boxesLL = (opts.window !== false && g?.windowBoxes?.length) ? g.windowBoxes : null;
const inWindow = (x, z) => { if (!boxesLL || !H.lonLat) return true; const [lon, lat] = H.lonLat(x, z); return boxesLL.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d); };
const tryB = (f) => (x, z, s) => { try { return Boolean(f(x, z, s)); } catch { return false; } };
const carriage = tryB(H.insideCarriageway), street = tryB(H.insideStreetCarriageway || H.insideCarriageway);
const jbox = tryB(H.insideJunctionBox), bldg = tryB(H.buildingAt), isle = tryB(H.builtIslandAt), stale = tryB(H.staleIslandAt), fill = tryB(H.roadFillAreaAt);
const roadway = (x, z) => (street(x, z, 0) || jbox(x, z) || fill(x, z)) && !isle(x, z);

// (A driveway's drop, module 19: the kerb let down to the gutter on purpose, and the walk sloping
// up from it. A point in one is not a flat kerb.)
const DROP_CELL = 6, dropGrid = new Map(), flare = H.apronFlare ?? 0.35;
for (const d of H.kerbDrops || []) {
  const [x, z, , , half, depth] = d, reach = half + flare + depth;
  for (let i = Math.floor((x - reach) / DROP_CELL); i <= Math.floor((x + reach) / DROP_CELL); i += 1) for (let j = Math.floor((z - reach) / DROP_CELL); j <= Math.floor((z + reach) / DROP_CELL); j += 1) {
    const k = i * 65536 + j; let l = dropGrid.get(k); if (!l) dropGrid.set(k, l = []); l.push(d);
  }
}
const inDrop = (x, z) => (dropGrid.get(Math.floor(x / DROP_CELL) * 65536 + Math.floor(z / DROP_CELL)) || []).some(([dx0, dz0, ox, oz, half, depth]) => {
  const dx = x - dx0, dz = z - dz0, inward = dx * ox + dz * oz, across = Math.abs(-dx * oz + dz * ox);
  return inward >= -0.6 && inward <= depth + 0.2 && across <= half + flare + 0.2;
});
// ---- the query points, on 1 m buckets ----
const BK = 1.0, bkey = (x, z) => Math.floor(x / BK) * 1048576 + Math.floor(z / BK);
const need = new Set();
const stations = [];   // [px, pz, nx, nz, runId, segIndex, side]
let runId = 0;
const skipped = { building: 0, road: 0, box: 0, fill: 0, island: 0, median: 0, driveway: 0, window: 0 };
H.segments.forEach((s, si) => {
  const w = s.way;
  if (!w || w.unmarked || w.junction || w.tunnel) return;
  if (/^(footway|path|cycleway|steps|pedestrian|track|bridleway|corridor|motorway|motorway_link|service|construction)$/.test(w.kind || "")) return;
  const [ax, az] = s.a, [bx, bz] = s.b, L = Math.hypot(bx - ax, bz - az);
  if (!(L > 1)) return;
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  for (const side of [1, -1]) {
    runId += 1;
    const nx = side * uz, nz = -side * ux;
    for (let t = STATION / 2; t < L; t += STATION) {
      const half = s.halfA === undefined || s.halfA === s.halfB ? s.half : s.halfA + (s.halfB - s.halfA) * (t / L);
      const px = ax + ux * t + nx * half, pz = az + uz * t + nz * half;   // the kerb line
      if (!inWindow(px, pz)) { skipped.window += 1; continue; }
      let why = null;
      for (let d = 0.3; d <= 1.5 + 1e-6 && !why; d += 0.3) {
        const x = px + nx * d, z = pz + nz * d;
        if (bldg(x, z)) why = "building";
        else if (jbox(x, z)) why = "box";
        else if (carriage(x, z, 0)) why = street(x, z, 0) ? "road" : "driveway";
        else if (fill(x, z)) why = "fill";
        else if (isle(x, z) || stale(x, z)) why = "island";
      }
      if (!why) for (let d = 1.8; d <= 8; d += 0.5) {
        const x = px + nx * d, z = pz + nz * d;
        if (bldg(x, z)) break;
        if (street(x, z, 0) || jbox(x, z)) { why = "median"; break; }
      }
      if (why) { skipped[why] += 1; continue; }
      stations.push([px, pz, nx, nz, runId, si, side]);
      for (let d = D0; d <= D1 + 1e-6; d += 0.5) need.add(bkey(px + nx * d, pz + nz * d));
      need.add(bkey(px + nx * D1, pz + nz * D1));
    }
  }
});
const cornerPts = (H.corners?.kerbs || []).filter((q) => inWindow(q.x, q.z));
for (const q of cornerPts) for (let x = q.x - CORNER_R; x <= q.x + CORNER_R + 1e-6; x += BK) for (let z = q.z - CORNER_R; z <= q.z + CORNER_R + 1e-6; z += BK) need.add(bkey(x, z));

// ---- furniture: every instance standing ----
const root = H.root; root.updateMatrixWorld(true);
const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
const visible = (m) => { for (let p = m; p && p !== root; p = p.parent) if (!p.visible) return false; return true; };
const keyOf = (m) => String(m.userData?.surface || m.name || m.parent?.userData?.surface || m.parent?.name || "?");
const SKIP_THING = /leaf|leaves|twig|crown|canopy|grass|tuft|hedge|shrub|bush|flower|building|roof|facade|wall|window|car|vehicle|van|bus\b|truck|person|people|walker|avatar|body|crowd|bird|dog|cat|rat|animal|cloud|water|wave|road|walk|kerb|median|crossing|paint|line|underlay|ground|terrain|lot|gutter|drain|manhole|lid|litter|wire|span|garage|door|awning|sign_face|plate|stair|fence|rail|furniture:shelter-pad/i;
const things = [];
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), R = new THREE.Matrix4();
root.traverse((m) => {
  if (!m.isInstancedMesh || !visible(m)) return;
  const key = keyOf(m);
  if (SKIP_THING.test(key) && !/trunk|pole|post|bench|rack|bin|hydrant|meter|bollard|kiosk|shelter|signal|light|lamp|box|tree/i.test(key)) return;
  R.multiplyMatrices(rootInv, m.matrixWorld);
  for (let i = 0; i < m.count; i += 1) {
    m.getMatrixAt(i, M); M.premultiply(R); M.decompose(P, Q, S);
    if (!Number.isFinite(P.x) || S.y < 1e-3) continue;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(Q).y;
    // (A lamp's or a signal's arm is a rod laid over the road from its pole: only the upright shaft.)
    // (Its housing or lens hangs over the road from the pole: only the shaft, stretched tall.)
    if (/light|lamp|signal|utility_pole|trolley_pole|small_cell|arm/i.test(key) && !(Math.abs(up) > 0.7 && S.y >= 1.5)) continue;
    if (/lens|_ad$|floodlight/i.test(key)) continue;
    if (!inWindow(P.x, P.z)) continue;
    things.push([P.x, P.z, key]);
    need.add(bkey(P.x, P.z));
  }
});

// ---- the drawn ground: flat triangles over the buckets needed ----
const FAM = { walk: 1, low: 2, road: 3, other: 4, bare: 5 };
const FAMN = ["none", "walk", "low", "road", "other", "bare"];
const famOf = (m) => {
  const k = String(m.userData?.surface || m.name || "");
  if (m.userData?.crossingRamp) return FAM.walk;
  if (/^road_edge/.test(k)) return FAM.road;
  if (/underlay$/.test(k)) return FAM.low;
  if (/^(walk|walk_narrow|kerb|inferred:paving|plaza|median|transit_island|tactile_warning|tree_pit|front_walk|island)$/.test(k)) return FAM.walk;
  if (/^(road|crossing|crossing_edges|marking|waterworks:gutter|bike|inferred:asphalt|inferred:service|parking_bays|junction|furniture:road_legend|road_edge)/.test(k)) return FAM.road;
  if (/^(yard|park|inferred:grass|parking_lot|service_yard|setback|front|lot|grass|garden|sand|beach|water)/.test(k)) return FAM.other;
  if (/^(terrain|tile|ground)/.test(k)) return FAM.bare;
  return -1;
};
const keyNames = [], keyIds = new Map();
let T = new Float32Array(1 << 20), TF = new Int32Array(1 << 18), nT = 0;   // 9 floats / tri; fam*65536+key
const buckets = new Map();
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
let trisSeen = 0;
root.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !visible(m) || !m.geometry?.attributes?.position) return;
  const fam = famOf(m);
  if (fam < 0) return;
  const kname = `${m.userData?.surface || m.name}${m.userData?.crossingRamp ? "|ramp" : ""}${m.userData?.mergeKey ? "@" + String(m.userData.mergeKey).split("|")[0] : ""}`;
  if (!keyIds.has(kname)) { keyIds.set(kname, keyNames.length); keyNames.push(kname); }
  const kid = keyIds.get(kname);
  R.multiplyMatrices(rootInv, m.matrixWorld);
  const pos = m.geometry.attributes.position, idx = m.geometry.index, cnt = idx ? idx.count : pos.count;
  for (let t = 0; t + 2 < cnt; t += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(R);
    b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(R);
    c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(R);
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const ny = uz * vx - ux * vz, nl = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    if (!(nl > 0) || Math.abs(ny) / nl < 0.7) continue;
    const i0 = Math.floor(Math.min(a.x, b.x, c.x) / BK), i1 = Math.floor(Math.max(a.x, b.x, c.x) / BK);
    const j0 = Math.floor(Math.min(a.z, b.z, c.z) / BK), j1 = Math.floor(Math.max(a.z, b.z, c.z) / BK);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 250000) continue;
    let ti = -1;
    for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) {
      const k = i * 1048576 + j;
      if (!need.has(k)) continue;
      if (ti < 0) {
        ti = nT++;
        if (ti * 9 + 9 > T.length) { const T2 = new Float32Array(T.length * 2); T2.set(T); T = T2; }
        if (ti >= TF.length) { const F2 = new Int32Array(TF.length * 2); F2.set(TF); TF = F2; }
        T.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], ti * 9); TF[ti] = fam * 65536 + kid;
        trisSeen += 1;
      }
      let l = buckets.get(k); if (!l) buckets.set(k, l = []); l.push(ti);
    }
  }
});
const ms_tris = Math.round(performance.now() - t0);
// What shows at (x, z): [family, top, key]. The walk shows where it stands clear (1 cm) of the road
// and the other covers, as audit.js.
const famY = new Float64Array(6), famK = new Int32Array(6);
const shownAt = (x, z) => {
  famY.fill(-1e9); famK.fill(-1);
  const l = buckets.get(bkey(x, z));
  if (l) for (const ti of l) {
    const o = ti * 9, ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) continue;
    const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (wa < -1e-4 || wb < -1e-4 || wa + wb > 1 + 1e-4) continue;
    const y = wa * ay + wb * by + (1 - wa - wb) * cy, f = TF[ti] >> 16;
    if (y > famY[f]) { famY[f] = y; famK[f] = TF[ti] & 65535; }
  }
  let best = 0, by2 = -1e9;
  for (let f = 2; f <= 5; f += 1) if (famY[f] > by2) { by2 = famY[f]; best = f; }
  const wy = famY[1];
  if (wy > -1e8 && (best === 0 || wy >= by2 + 0.01 || (best === FAM.low || best === FAM.bare) && wy >= by2)) best = FAM.walk;
  return [best, best ? famY[best] : NaN, best ? famK[best] : -1];
};

// ---- 1, 2: the profiles ----
const NS = Math.round((D1 - D0) / DS) + 1;
const cls = { ok: 0, flat: 0, gap: 0, over: 0, bulb: 0, ramp: 0, drop: 0, none: 0 }, gapBy = {}, flatBy = {}, worstSt = { flat: [], gap: [], over: [], none: [] }, stepHist = {};
// (Probes: the whole profile at the station nearest each point asked for.)
const probes = (opts.probes || []).map(([x, z]) => ({ x, z, best: Infinity, si: -1 }));
for (const p of probes) stations.forEach((st, si) => { const d = Math.hypot(st[0] - p.x, st[1] - p.z); if (d < p.best) { p.best = d; p.si = si; } });
const probeOf = new Map(probes.filter((p) => p.si >= 0).map((p) => [p.si, p]));
const edges = new Float32Array(stations.length).fill(NaN);
const famRow = new Uint8Array(NS), yRow = new Float64Array(NS), kRow = new Int32Array(NS);
for (let si = 0; si < stations.length; si += 1) {
  const [px, pz, nx, nz] = stations[si];
  for (let k = 0; k < NS; k += 1) { const d = D0 + k * DS, r = shownAt(px + nx * d, pz + nz * d); famRow[k] = r[0]; yRow[k] = r[1]; kRow[k] = r[2]; }
  const pr = probeOf.get(si);
  if (pr) pr.rows = Array.from({ length: NS }, (_, k) => { const d = D0 + k * DS, x = px + nx * d, z = pz + nz * d; let lift = null, ter = null; try { lift = H.groundLiftAt?.(x, z); ter = H.terrainHeightAt?.(x, z); } catch {} return [+d.toFixed(1), FAMN[famRow[k]], +yRow[k].toFixed(3), keyNames[kRow[k]] || "?", lift === null ? null : +lift.toFixed(3), ter === null ? null : +ter.toFixed(3)]; });
  let e = -1;
  for (let k = 0; k + 2 < NS; k += 1) if (famRow[k] === 1 && famRow[k + 1] === 1 && famRow[k + 2] === 1) { e = k; break; }
  const at = [+px.toFixed(1), +pz.toFixed(1)];
  if (e < 0) { cls.none += 1; if (worstSt.none.length < 4000) worstSt.none.push(at); continue; }
  const edge = D0 + e * DS;
  edges[si] = edge;
  const kn = keyNames[kRow[e]] || "?";
  if (edge < -0.3) {
    if (/@walk:bulb$/.test(kn)) { cls.bulb += 1; continue; }
    cls.over += 1; if (worstSt.over.length < 4000) worstSt.over.push([...at, +edge.toFixed(1), kn]); continue;
  }
  if (edge > 0.3) {
    // What shows in the gap: the most common between the kerb line and the walk.
    const seen = {}; for (let k = Math.round(-D0 / DS); k < e; k += 1) { const f = FAMN[famRow[k]], kk = `${f}:${(keyNames[kRow[k]] || "?").split("@")[0]}`; seen[kk] = (seen[kk] || 0) + 1; }
    const top = Object.entries(seen).sort((p, q) => q[1] - p[1])[0]?.[0] || "?";
    cls.gap += 1; gapBy[top] = (gapBy[top] || 0) + 1;
    if (worstSt.gap.length < 4000) worstSt.gap.push([...at, +edge.toFixed(1), top]);
    continue;
  }
  // The kerb's face: the walk's top 0.2 m in, less the top shown 0.2 m before the edge.
  const kb = Math.max(0, e - 2), kw = Math.min(NS - 1, e + 2);
  const step = yRow[kw] - yRow[kb];
  // (A crossing's ramp is let down to the road on purpose, and so is a driveway's drop.)
  if (/\|ramp/.test(kn) || /\|ramp/.test(keyNames[kRow[kw]] || "")) { cls.ramp += 1; continue; }
  if (inDrop(px + nx * (D0 + e * DS), pz + nz * (D0 + e * DS))) { cls.drop += 1; continue; }
  const sb = Number.isFinite(step) ? (Math.round(step * 100) / 100).toFixed(2) : "nan"; stepHist[sb] = (stepHist[sb] || 0) + 1;
  if (!(step >= 0.06)) {
    const why = `${FAMN[famRow[kb]]}:${(keyNames[kRow[kb]] || "?").split("@")[0]}`;
    cls.flat += 1; flatBy[why] = (flatBy[why] || 0) + 1;
    if (worstSt.flat.length < 4000) worstSt.flat.push([...at, +step.toFixed(3), why, kn.split("@")[0]]);
    continue;
  }
  cls.ok += 1;
}
// Edge smoothness along each run.
let teeth = 0, rough = 0, pairs = 0, kerbLen = 0, edgeLen = 0; const teethAt = [];
for (let i = 0; i < stations.length; i += 1) {
  const st = stations[i], e = edges[i];
  if (!Number.isFinite(e)) continue;
  const p = stations[i - 1];
  if (p && p[4] === st[4] && Number.isFinite(edges[i - 1]) && Math.hypot(st[0] - p[0], st[1] - p[1]) < STATION * 1.5) {
    const de = e - edges[i - 1];
    pairs += 1; kerbLen += STATION; edgeLen += Math.hypot(STATION, de);
    if (Math.abs(de) > 0.25) { teeth += 1; if (teethAt.length < 4000) teethAt.push([+st[0].toFixed(1), +st[1].toFixed(1), +de.toFixed(2)]); }
  }
  const win = [];
  for (let j = Math.max(0, i - 4); j <= Math.min(stations.length - 1, i + 4); j += 1) if (stations[j][4] === st[4] && Number.isFinite(edges[j])) win.push(edges[j]);
  if (win.length >= 5) { win.sort((p, q) => p - q); if (Math.abs(e - win[win.length >> 1]) > 0.15) rough += 1; }
}
const ms_profiles = Math.round(performance.now() - t0);

// ---- 3: the corners ----
const cornerOut = [];
let split = 0, stepsAll = 0, unplaced = 0;
for (const q of cornerPts) {
  // (A corner whose kerb lines did not meet is placed at the junction's node, in the middle of the
  // road: its circle takes in the walks of several corners. Not measured.)
  if (street(q.x, q.z, 1.0)) { unplaced += 1; continue; }
  const n = Math.ceil(CORNER_R / CC), cells = new Map();
  for (let i = -n; i <= n; i += 1) for (let j = -n; j <= n; j += 1) {
    const x = q.x + (i + 0.5) * CC, z = q.z + (j + 0.5) * CC;
    if (Math.hypot(x - q.x, z - q.z) > CORNER_R) continue;
    const r = shownAt(x, z);
    if (r[0] !== 1 || isle(x, z)) continue;
    cells.set(i * 4096 + j, [r[1], /\|ramp/.test(keyNames[r[2]] || "") || inDrop(x, z)]);
  }
  const seen = new Set(), pieces = [], lists = [];
  for (const k0 of cells.keys()) {
    if (seen.has(k0)) continue;
    const list = [k0]; seen.add(k0);
    for (let h = 0; h < list.length; h += 1) {
      const k = list[h], i = Math.round(k / 4096), j = k - i * 4096;
      for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) { const k2 = (i + di) * 4096 + j + dj; if (!seen.has(k2) && cells.has(k2)) { seen.add(k2); list.push(k2); } }
    }
    pieces.push(list.length * CC * CC);
    lists.push(list);
  }
  let steps = 0;
  for (const [k, [y, ramp]] of cells) {
    if (ramp) continue;
    const i = Math.round(k / 4096), j = k - i * 4096;
    for (const k2 of [(i + 1) * 4096 + j, i * 4096 + j + 1]) { const o = cells.get(k2); if (o && !o[1] && Math.abs(o[0] - y) > 0.03) steps += 1; }
  }
  const big = pieces.filter((p) => p >= 1).sort((p, q2) => q2 - p);
  if (big.length >= 2) split += 1;
  stepsAll += steps;
  const out = { x: +q.x.toFixed(1), z: +q.z.toFixed(1), streets: [q.a, q.b], pieces: big.map((p) => +p.toFixed(1)), steps };
  // Where split: each big piece's keys and middle, and what is shown between the nearest cells of
  // the two biggest (the gap's width and what fills it).
  if (big.length >= 2) {
    const at = (k) => { const i = Math.round(k / 4096), j = k - i * 4096; return [q.x + (i + 0.5) * CC, q.z + (j + 0.5) * CC]; };
    const order = lists.map((l, i) => [l, pieces[i]]).filter(([, a]) => a >= 1).sort((u, v) => v[1] - u[1]).map(([l]) => l);
    out.parts = order.slice(0, 3).map((l) => {
      const keys = {}; let sx = 0, sz = 0;
      for (const k of l) { const [x, z] = at(k); sx += x; sz += z; const r = shownAt(x, z), n = keyNames[r[2]] || "?"; keys[n] = (keys[n] || 0) + 1; }
      return { x: +(sx / l.length).toFixed(1), z: +(sz / l.length).toFixed(1), keys: Object.entries(keys).sort((u, v) => v[1] - u[1]).slice(0, 3) };
    });
    let best = null;
    for (const ka of order[0]) { const [ax, az] = at(ka); for (const kb of order[1]) { const [bx, bz] = at(kb); const d = Math.hypot(ax - bx, az - bz); if (!best || d < best[0]) best = [d, ax, az, bx, bz]; } }
    const between = {};
    for (let t = 0.1; t < 0.95; t += 0.1) { const x = best[1] + (best[3] - best[1]) * t, z = best[2] + (best[4] - best[2]) * t, r = shownAt(x, z); const n = `${r[0]}:${keyNames[r[2]] || "?"}${street(x, z, 0) ? "|street" : ""}${jbox(x, z) ? "|box" : ""}`; between[n] = (between[n] || 0) + 1; }
    out.gap = { m: +best[0].toFixed(2), from: [+best[1].toFixed(1), +best[2].toFixed(1)], to: [+best[3].toFixed(1), +best[4].toFixed(1)], between };
    out.squares = (H.squareLog || []).filter((e) => Math.hypot(e.x - q.x, e.z - q.z) < 8).map((e) => `${e.why}@${e.x},${e.z} eA${e.eA} eB${e.eB} ${e.streets.join("/")}`);
  }
  cornerOut.push(out);
}
cornerOut.sort((p, q) => (q.pieces.length >= 2 ? q.pieces[1] : 0) + q.steps * 0.0625 - (p.pieces.length >= 2 ? p.pieces[1] : 0) - p.steps * 0.0625);

// ---- 4: the furniture ----
// (Counted: the street's furniture, module 19-21's -- and the trees, apart. Fences, park pieces,
// the undergrowth and the rest are listed by kind only.)
const fur = { all: 0, by: {}, byKind: {}, worst: [], trees: { all: 0, by: {} } };
for (const [x, z, key] of things) {
  const isFur = /^furniture:/.test(key), isTree = /^tree:/.test(key);
  const r = shownAt(x, z), kn = keyNames[r[2]] || "";
  let where = FAMN[r[0]];
  if (where === "walk" && (/^(median|transit_island|island)/.test(kn) || isle(x, z))) where = "island";
  const onRoad = roadway(x, z);
  // (Off the walk: on the roadway; beside it, within 1.5 m of a carriageway (the kerbside band);
  // or further off, in a yard, a park, a lot.)
  const cat = where === "walk" || where === "island" ? where : onRoad ? `roadway:${where}` : carriage(x, z, -1.5) ? `kerbside:${where}` : where;
  const bk = fur.byKind[key] ||= {}; bk[cat] = (bk[cat] || 0) + 1;
  if (isTree) { fur.trees.all += 1; fur.trees.by[cat] = (fur.trees.by[cat] || 0) + 1; }
  if (!isFur) continue;
  fur.all += 1; fur.by[cat] = (fur.by[cat] || 0) + 1;
  if (where !== "walk" && where !== "island" && fur.worst.length < 3000) fur.worst.push([+x.toFixed(1), +z.toFixed(1), key, cat, kn.split("@")[0]]);
}
fur.off_walk = fur.all - (fur.by.walk || 0) - (fur.by.island || 0);
fur.on_roadway = Object.entries(fur.by).filter(([k]) => k.startsWith("roadway:")).reduce((s, [, v]) => s + v, 0);
fur.kerbside_off = Object.entries(fur.by).filter(([k]) => k.startsWith("kerbside:")).reduce((s, [, v]) => s + v, 0);

const out = {
  kerbAudit: true, station_m: STATION, stations: stations.length, skipped, tris: trisSeen, ms_tris, ms_profiles,
  probes: probes.map((p) => ({ x: p.x, z: p.z, at: p.si >= 0 ? stations[p.si].slice(0, 4).map((v) => +v.toFixed(2)) : null, rows: p.rows || null })), step_hist: stepHist,
  division: { ...cls, m: Object.fromEntries(Object.entries(cls).map(([k, v]) => [k, +(v * STATION).toFixed(1)])), gap_by: gapBy, flat_by: flatBy },
  edge: { pairs, teeth, teeth_per_km: +(teeth / Math.max(1e-9, kerbLen / 1000)).toFixed(1), rough, rough_share: +(rough / Math.max(1, stations.length)).toFixed(4),
    edge_len_ratio: +(edgeLen / Math.max(1e-9, kerbLen)).toFixed(5), teeth_at: teethAt },
  corners: { corners: cornerPts.length, r: CORNER_R, unplaced, split, steps: stepsAll, worst: cornerOut.slice(0, opts.keepCorners ?? 60) },
  furniture: fur, worst: worstSt,
};
out.ms = Math.round(performance.now() - t0);
window.__kerbAuditLast = out;
return out;
