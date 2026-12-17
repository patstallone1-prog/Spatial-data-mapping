// Island audit for tools/dev/kb_page.mjs (City mode, or a region page): what stands, lies or is
// painted round the road islands, measured against the islands as built (module 15 KB_ISLANDS
// and the shapes module 16 laid) -- not against the rings they were drawn from.
//
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 5 \
//     --js tools/dev/island_audit/audit.js > run.json
//   python3 tools/dev/island_audit/report.py run.json            (the counts and worst places)
//   python3 tools/dev/island_audit/plot.py run.json x z r out.png (one place from above)
//
// Options before the step: --eval "window.__islandAuditOpts = { near: 20, plots: [[x, z, r]] }".
//
// The ground truth at a point (page metres, x east, z south):
//   island  -- on an island shape laid (KB_ISLAND_RINGS_LAID: the islands built and the dividers);
//   road    -- not on one, and on a carriageway (0.25 m in from its edge), in a junction's box, on
//              the asphalt the fill laid between the kerbs (module 16), or where an island was said to be (the evidence's rings, module 15 KB_STALE_RINGS)
//              beside the roadway;
//   off     -- anything else (the pavement, a yard).
// Categories counted within ``near`` of an island (laid or said):
//   furniture_on_road  -- an upright thing (every instanced mesh but trees, people, cars and
//                         the ground's own) standing on the road;
//   plates_on_road     -- a sign plate whose post stands on the road;
//   plates_misfacing   -- a plate on an island facing no traffic: the carriageway three metres in
//                         front of it runs across its face (|n . t| < 0.5) or away from it;
//   pavement_on_road   -- walk / kerb / underlay / gutter / median triangles on the road (m2 of
//                         plan, and triangles for the upright faces);
//   paint_on_island    -- road paint inside an island laid, more than 0.3 m in from its kerb;
//   stop_pads_misfit   -- a bus stop's island pad partly on an island and partly off it, or
//                         turned more than 10 degrees from the island's nearest kerb.
const opts = window.__islandAuditOpts || {};
const NEAR = opts.near ?? 20;
const K = window.kerbside, ag = K?.activeGuest, g = typeof ag === "function" ? ag() : ag;
const W = g?.window || window;
const H = W.kerbsideIslandHooks?.();
if (!H) return { error: "no kerbsideIslandHooks on the page (rebuild the pages)" };
const THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const t0 = performance.now();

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
const nearIsland = (x, z) => recsAt(x, z).length > 0 && inWindow(x, z);
const onLaid = (x, z, slack = 0) => recsAt(x, z).some((s) => s.kind === "laid" && x >= s.box[0] - slack && x <= s.box[2] + slack && z >= s.box[1] - slack && z <= s.box[3] + slack
  && (inRing(x, z, s.ring) || (slack > 0 && ringD(x, z, s.ring) <= slack)));
const deepInLaid = (x, z, depth) => recsAt(x, z).some((s) => s.kind === "laid" && inRing(x, z, s.ring) && ringD(x, z, s.ring) > depth);
const ringWithin = (x, z, d) => recsAt(x, z).some((s) => x >= s.box[0] - d && x <= s.box[2] + d && z >= s.box[1] - d && z <= s.box[3] + d && (inRing(x, z, s.ring) || ringD(x, z, s.ring) <= d));
const inSaid = (x, z) => recsAt(x, z).some((s) => s.kind === "said" && x >= s.box[0] && x <= s.box[2] && z >= s.box[1] && z <= s.box[3] && inRing(x, z, s.ring));
const carriage = (x, z, slack) => { try { return H.insideCarriageway(x, z, slack); } catch { return false; } };
const box = (x, z) => { try { return H.insideJunctionBox(x, z) || Boolean(H.roadFillAreaAt?.(x, z)); } catch { return false; } };
const roadAt = (x, z) => {
  if (onLaid(x, z, 0.1)) return false;
  if (carriage(x, z, 0.25) || box(x, z)) return true;
  // Where an island was said to be and none was laid: the roadway, when it is beside the roadway.
  return inSaid(x, z) && (carriage(x, z, -3) || box(x, z));
};
const ground = (x, z) => (onLaid(x, z, 0) ? "island" : roadAt(x, z) ? "road" : "off");
// Where an island was said to be, beside the roadway, and none was laid (the "s" of the lattice).
const staleAt = (x, z) => !onLaid(x, z, 0.35) && inSaid(x, z) && !carriage(x, z, 0.25) && !box(x, z) && (carriage(x, z, -3) || box(x, z));
// Well on the road: a carriageway a hand or more in (a gutter or a kerb's lip lies at its edge),
// a junction's box, or where an island was said to be and is not.
const wellOnRoad = (x, z, inset) => !onLaid(x, z, 0.35) && (carriage(x, z, inset) || box(x, z) || staleAt(x, z));

// Only what is shown: in City the region is drawn inside the area's boxes (lon/lat) and clipped
// to them outside (the guest's windowBoxes); a region page shows all of itself.
const boxesLL = (opts.window !== false && g?.windowBoxes?.length) ? g.windowBoxes : null;
const inWindow = (x, z) => { if (!boxesLL || !H.lonLat) return true; const [lon, lat] = H.lonLat(x, z); return boxesLL.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d); };
// ---- the page's frame ----
const root = H.root;
root.updateMatrixWorld(true);
const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
const rel = (m) => new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld);
const visible = (m) => { for (let p = m; p && p !== root; p = p.parent) if (!p.visible) return false; return true; };
const keyOf = (m) => String(m.userData?.surface || m.name || "?");

// ---- what is there ----
const SKIP_UPRIGHT = /tree|leaf|leaves|twig|trunk|crown|grass|tuft|hedge|shrub|bush|plant|flower|building|roof|facade|wall|window|car|vehicle|person|people|walker|avatar|body|crowd|bird|dog|cat|rat|animal|cloud|water|wave|road|walk|kerb|median|crossing|paint|line|underlay|ground|terrain|lot|gutter|drain|manhole|lid|grate|leaf-litter|litter/i;
const GROUND_RE = /^(walk|kerb|median|island|plaza|setback|front|inferred|tactile|waterworks:gutter|underlay|walk_underlay|walk_fill)/i;
const PAINT_RE = /paint|crossing|legend|arrow|lane|marking|stop_line|bike_lane|hatch|zone/i;
const out = { near_m: NEAR, laid: laid.length, said: said.length, categories: {}, worst: {}, byKind: {}, ms: 0 };
const bump = (cat, kind, n = 1) => { const c = out.categories[cat] ||= { count: 0 }; c.count += n; if (kind) { const b = out.byKind[cat] ||= {}; b[kind] = (b[kind] || 0) + n; } };
const worst = (cat, item) => { const w = out.worst[cat] ||= []; if (w.length < 2000) w.push(item); };   // (the first 2000 met)
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
const stopPads = [], things = [];
// The islands' and dividers' raised tops drawn (surface "median"), on half-metre cells.
const medTops = new Set();
// The tops drawn (an island's, a walk's), on half-metre cells: whether each island laid is drawn.
const TOP_RE = /^(median|walk|walk_narrow|transit_island|plaza)$/;
const tops = new Set();
const rasterTop = (a, b, c, into) => {
  const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
  if ((x1 - x0) * (z1 - z0) > 4000) return;
  const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  if (Math.abs(d) < 1e-9) return;
  for (let i = Math.floor(x0 / 0.5); i <= Math.floor(x1 / 0.5); i += 1) for (let j = Math.floor(z0 / 0.5); j <= Math.floor(z1 / 0.5); j += 1) {
    const px = (i + 0.5) * 0.5, pz = (j + 0.5) * 0.5;
    const wa = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d, wb = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d;
    if (wa >= -0.05 && wb >= -0.05 && wa + wb <= 1.05) into.add(i * 65536 + j);
  }
};
const plots = (opts.plots || []).map(([x, z, r]) => ({ x, z, r, tris: [], items: [], plates: [] }));
const inPlot = (x, z) => plots.filter((p) => Math.abs(x - p.x) <= p.r && Math.abs(z - p.z) <= p.r);
root.traverse((m) => {
  if (!m.isMesh || !visible(m) || !m.geometry?.attributes?.position) return;
  const key = keyOf(m);
  const R = rel(m);
  if (m.isInstancedMesh) {
    if (SKIP_UPRIGHT.test(key) && !/shelter|bench|pole|post|sign|flag|light|lamp|meter|signal/i.test(key)) return;
    for (let i = 0; i < m.count; i += 1) {
      m.getMatrixAt(i, M); M.premultiply(R); M.decompose(P, Q, S);
      const x = P.x, z = P.z;
      if (!Number.isFinite(x) || !nearIsland(x, z)) continue;
      things.push([x, z, key, new THREE.Euler().setFromQuaternion(Q, "YXZ").y, S.x, S.y, S.z, new THREE.Vector3(0, 1, 0).applyQuaternion(Q).y]);
    }
    return;
  }
  const isGround = GROUND_RE.test(key), isPaint = !isGround && PAINT_RE.test(key) && !/sign|plate|flag/i.test(key);
  if (!isGround && !isPaint) return;
  const pos = m.geometry.attributes.position, idx = m.geometry.index, n = idx ? idx.count : pos.count;
  if (n > 6e6) return;
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(R);
    b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(R);
    c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(R);
    const x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    if (!nearIsland(x, z)) continue;
    const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
    if (isGround) {
      const flat = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) > 1e-6;
      if (flat && TOP_RE.test(key)) rasterTop(a, b, c, tops);
      if (flat && key === "median") rasterTop(a, b, c, medTops);
      // (The island's own top and its kerb, laid on the island: not a remnant.)
      const stale = staleAt(x, z);
      if (!stale && !(ringWithin(x, z, 6) && wellOnRoad(x, z, 0.8))) continue;
      if (stale) { bump("pavement_stale", key); const cs = out.categories.pavement_stale; cs.m2 = (cs.m2 || 0) + area; worst("pavement_stale", [+x.toFixed(1), +z.toFixed(1), key, +area.toFixed(2), +((a.y + b.y + c.y) / 3).toFixed(2)]); }
      // A triangle hidden under the road's top counts too: it is the low pavement under the ring.
      // (The low layers -- an underlay, a fill under every cover -- show only where nothing else is
      // laid over them; the rest is seen wherever it is.)
      const low = /underlay$/.test(key);
      bump(low ? "pavement_on_road_low" : "pavement_on_road_seen", key); const cl = out.categories[low ? "pavement_on_road_low" : "pavement_on_road_seen"]; cl.m2 = (cl.m2 || 0) + area;
      bump("pavement_on_road", key); const cat = out.categories.pavement_on_road; cat.m2 = (cat.m2 || 0) + area;
      const item = [+x.toFixed(1), +z.toFixed(1), key, +area.toFixed(2), +((a.y + b.y + c.y) / 3).toFixed(2)];
      worst("pavement_on_road", item); worst(low ? "pavement_on_road_low" : "pavement_on_road_seen", item);
      for (const p of inPlot(x, z)) if (p.tris.length < 20000) p.tris.push([key, [a.x, a.z, b.x, b.z, c.x, c.z].map((v) => +v.toFixed(2)), "remnant"]);
    } else {
      if (!deepInLaid(x, z, 0.3) || area < 0.005) continue;
      bump("paint_on_island", key); const cat = out.categories.paint_on_island; cat.m2 = (cat.m2 || 0) + area;
      worst("paint_on_island", [+x.toFixed(1), +z.toFixed(1), key, +area.toFixed(2)]);
      for (const p of inPlot(x, z)) if (p.tris.length < 20000) p.tris.push([key, [a.x, a.z, b.x, b.z, c.x, c.z].map((v) => +v.toFixed(2)), "paint"]);
    }
  }
});

// ---- the things standing (now the islands drawn are known) ----
const isle = (x, z) => onLaid(x, z, 0) || medTops.has(Math.floor(x / 0.5) * 65536 + Math.floor(z / 0.5));
for (const [x, z, key, yaw, sx, sy, sz, up] of things) {
  const gnd = isle(x, z) ? "island" : roadAt(x, z) ? "road" : "off";
  for (const p of inPlot(x, z)) if (p.items.length < 3000) p.items.push([+x.toFixed(2), +z.toFixed(2), key, gnd]);
  // A stop's island pad: the long flat box of "furniture:shelter".
  if (key === "furniture:shelter" && sx > 10 && sy < 0.5 && sz > 1.5) { stopPads.push({ x, z, yaw, L: sx, D: sz }); continue; }
  out.byKind.seen ||= {}; out.byKind.seen[key] = (out.byKind.seen[key] || 0) + 1;
  if (/trolley_wire|wire|span/i.test(key)) continue;   // (overhead: its middle is over the road)
  // (A light's or a signal's arm and head reach over the road from its pole: the shaft, the one
  // part stretched tall, is where it stands.)
  // (Upright too: a lamp's arm is a rod as long as that, laid over the road from the pole.)
  if (/light|lamp|signal|utility_pole|trolley_pole|small_cell/i.test(key) && !(sy >= 1.5 && Math.abs(up ?? 1) > 0.7)) continue;
  if (!inWindow(x, z)) continue;
  if (isle(x, z)) continue;
  if (staleAt(x, z)) { bump("furniture_stale", key); worst("furniture_stale", [+x.toFixed(1), +z.toFixed(1), key]); }
  if (ringWithin(x, z, 8) && wellOnRoad(x, z, 0.3)) { bump("furniture_on_road", key); worst("furniture_on_road", [+x.toFixed(1), +z.toFixed(1), key]); }
}
// ---- the plates ----
const trafficAt = (x, z) => {
  const seg = H.nearestCarriagewaySegment(x, z);
  if (!seg || !carriage(x, z, 0)) return null;
  const [ax, az, bx, bz] = seg, way = seg[6], L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L;
  const sign = way ? H.onewaySign(way) : 0;
  if (sign) return { tx: dx * sign, tz: dz * sign, way: way?.name || null, oneway: true };
  // Two-way: traffic keeps right -- along the segment on its right-hand side (x east, z south).
  const right = (x - ax) * -dz + (z - az) * dx > 0;
  return { tx: right ? dx : -dx, tz: right ? dz : -dz, way: way?.name || null, oneway: false };
};
for (const pl of H.plates) {
  if (!nearIsland(pl.x, pl.z)) continue;
  const gnd = isle(pl.x, pl.z) ? "island" : roadAt(pl.x, pl.z) ? "road" : "off";
  for (const p of inPlot(pl.x, pl.z)) if (p.plates.length < 2000) p.plates.push([+pl.x.toFixed(2), +pl.z.toFixed(2), +pl.yaw.toFixed(3), pl.style, gnd, pl.label]);
  bump("plates_near", pl.style);
  if (gnd !== "island" && wellOnRoad(pl.x, pl.z, 0.3)) { bump("plates_on_road", pl.style); worst("plates_on_road", [+pl.x.toFixed(1), +pl.z.toFixed(1), pl.style, pl.label]); }
  if (gnd !== "island" || pl.style === "street_name" || pl.style === "muni_flag" || pl.signal || /ONE WAY/i.test(pl.label || "")) continue;
  bump("plates_on_island", pl.style);
  const nx = Math.sin(pl.yaw), nz = Math.cos(pl.yaw);
  // The traffic beside it: the first carriageway off the island in each of sixteen ways round.
  const dots = [];
  for (let k = 0; k < 16; k += 1) {
    const ux = Math.cos(k * Math.PI / 8), uz = Math.sin(k * Math.PI / 8);
    for (let d = 0.5; d <= 9; d += 0.5) {
      const qx = pl.x + ux * d, qz = pl.z + uz * d;
      if (isle(qx, qz) || !carriage(qx, qz, 0.3)) continue;
      const t = trafficAt(qx, qz);
      if (t) dots.push(+(nx * t.tx + nz * t.tz).toFixed(2));
      break;
    }
  }
  const best = dots.length ? Math.min(...dots) : null;
  if (best === null || best > -0.5) { bump("plates_misfacing", pl.style); worst("plates_misfacing", [+pl.x.toFixed(1), +pl.z.toFixed(1), pl.style, pl.label, best === null ? "no road beside" : best]); }
}
// ---- the stops' island pads ----
for (const pad of stopPads) {
  const ux = Math.cos(pad.yaw), uz = -Math.sin(pad.yaw), vx = -uz, vz = ux;
  const pts = [];
  for (const a of [-0.45, 0, 0.45]) for (const b of [-0.4, 0, 0.4]) pts.push([pad.x + ux * a * pad.L + vx * b * pad.D, pad.z + uz * a * pad.L + vz * b * pad.D]);
  const on = pts.filter(([x, z]) => onLaid(x, z, 0)).length;
  let kerbTurn = null;
  // The nearest island kerb's direction against the pad's length.
  let best = Infinity;
  for (const s of recsAt(pad.x, pad.z)) {
    if (s.kind !== "laid") continue;
    for (let i = 0; i < s.ring.length; i += 1) {
      const A = s.ring[i], B = s.ring[(i + 1) % s.ring.length], d = segD(pad.x, pad.z, A, B), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (d < best && L > 2) { best = d; kerbTurn = Math.acos(Math.min(1, Math.abs(((B[0] - A[0]) * ux + (B[1] - A[1]) * uz) / L))) * 180 / Math.PI; }
    }
  }
  bump("stop_pads_near");
  const misfit = (on > 0 && on < pts.length) || (best < 4 && kerbTurn !== null && kerbTurn > 10);
  for (const p of inPlot(pad.x, pad.z)) p.items.push([+pad.x.toFixed(2), +pad.z.toFixed(2), "stop_pad", `${on}/${pts.length}`, pad.yaw, pad.L, pad.D]);
  if (misfit) { bump("stop_pads_misfit"); worst("stop_pads_misfit", [+pad.x.toFixed(1), +pad.z.toFixed(1), `${on}/${pts.length} on`, kerbTurn === null ? null : +kerbTurn.toFixed(1), +best.toFixed(1)]); }
}
// ---- the islands laid: drawn? ----
for (const s of laid) {
  let n = 0, hit = 0;
  if (!inWindow((s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2)) continue;
  const [x0, z0, x1, z1] = s.box;
  const st = Math.max(0.5, Math.sqrt(((x1 - x0) * (z1 - z0)) / 3000));
  for (let x = x0 + st / 2; x < x1; x += st) for (let z = z0 + st / 2; z < z1; z += st) {
    if (!inRing(x, z, s.ring) || ringD(x, z, s.ring) < 0.3) continue;
    n += 1; if (tops.has(Math.floor(x / 0.5) * 65536 + Math.floor(z / 0.5))) hit += 1;
  }
  if (!n) continue;
  bump("islands_checked");
  if (hit / n < 0.6) {
    let cx = 0, cz = 0; for (const [x, z] of s.ring) { cx += x; cz += z; }
    bump("islands_not_drawn"); const c = out.categories.islands_not_drawn; c.m2 = (c.m2 || 0) + n * st * st;
    worst("islands_not_drawn", [+(cx / s.ring.length).toFixed(1), +(cz / s.ring.length).toFixed(1), +(hit / n).toFixed(2), +(n * st * st).toFixed(1)]);
  }
}
for (const c of Object.values(out.categories)) if (c.m2 !== undefined) c.m2 = +c.m2.toFixed(1);
// The places: the worst listed nearest-first by cluster (5 m cells), most first.
for (const [cat, list] of Object.entries(out.worst)) {
  const cl = new Map();
  for (const it of list) { const k = `${Math.round(it[0] / 5) * 5},${Math.round(it[1] / 5) * 5}`; cl.set(k, (cl.get(k) || 0) + 1); }
  out.worst[cat] = { places: [...cl].sort((p, q) => q[1] - p[1]).slice(0, 25), sample: list.slice(0, 40) };
}
if (plots.length) {
  out.plots = plots.map((p) => ({ ...p,
    laid: laid.filter((s) => s.box[2] > p.x - p.r && s.box[0] < p.x + p.r && s.box[3] > p.z - p.r && s.box[1] < p.z + p.r).map((s) => s.ring.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])),
    said: said.filter((s) => s.box[2] > p.x - p.r && s.box[0] < p.x + p.r && s.box[3] > p.z - p.r && s.box[1] < p.z + p.r).map((s) => s.ring.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])),
    // The ground's verdict on a 0.5 m lattice: r road, i island, . off.
    lattice: (() => { const rows = [], st = 0.5; for (let z = p.z - p.r; z <= p.z + p.r; z += st) { let row = ""; for (let x = p.x - p.r; x <= p.x + p.r; x += st) { const gd = ground(x, z); row += gd === "road" ? (inSaid(x, z) && !carriage(x, z, 0.25) && !box(x, z) ? "s" : "r") : gd === "island" ? "i" : "."; } rows.push(row); } return rows; })() }));
}
out.transfer = H.transfer;
out.guest = g ? { box: g.box ?? null, windowBox: g.windowBox ?? null, windowBoxes: (g.windowBoxes || []).slice(0, 6), ox: g.ox, oz: g.oz, sx: g.sx } : null;
out.stats = { islands: W.kerbsideIslands ? { ...W.kerbsideIslands } : null, shapes: W.kerbsideStreetShapes?.() || null, stale: W.kerbsideStaleIslands?.() || null };
out.ms = Math.round(performance.now() - t0);
return out;
