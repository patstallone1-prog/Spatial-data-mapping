// The drawn city's navigation map, measured (docs/137a). Run in City mode inside tools/dev/kb_page.mjs,
// after tools/dev/traffic/track.js (which takes the walker to Chestnut & Fillmore), once with the
// map in use and once with it off on the same build:
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 [--init "globalThis.__kerbsideDrawnNav1218 = false"] \
//     --js tools/dev/traffic/track.js --js tools/dev/drawn_nav/stats.js --measure > run.json
//   python3 tools/dev/drawn_nav/compare.py before.json after.json      (the table, docs/137a)
// What it counts (the map itself -- kerbsideCity().drawnNav().nav -- is made either way, so the
// two runs are measured against the same drawn lanes):
//   lanes     every car, taxi, van and bus under way within ``half`` m, every 250 ms: whether its
//             middle is on the roadway as built (module 15 kbRoadwayAt), and -- away from junctions
//             and corners, on a stretch the paint lays lanes on -- how far its middle is from the
//             middle of the nearest lane painted there (the drawn map's lanes for its own way);
//   bikes     the same for riders, and on a street with a bike lane painted, whether they are in it;
//   walkers   people on foot under way: on the walk as laid, on the road at a crossing or junction,
//             on the road elsewhere (astray), or on other ground;
//   speed     the mean speed of the vehicles under way, and the share standing in the lane;
//   trips     vehicles seen under way that are later seen parked (arrived), per car-minute;
//   buses     a sweep of every bus line over an hour of the timetable (busesAt, no waiting): the
//             turning samples with any point of the body off the roadway as built (docs/136c's
//             bar: under 10%), inside the built window only;
//   frames    the drawn frames' times while it counts (p50, p95, p99).
const DURATION_S = Number(window.__navSeconds || 150), HALF = Number(window.__navHalf || 220);
const c = window.kerbsideCity(), K = window.kerbside;
// (The region round you is built again as you go -- another window, its own grids: the hooks are
// asked of the one drawn now, kept by window.)
let hooksWin = null, hooksNow = null;
const cur = () => { const G = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest; if (G?.window !== hooksWin) { hooksWin = G?.window; hooksNow = hooksWin?.kerbsideIslandHooks?.() || null; } return { G, H: hooksNow }; };
const { G: G0, H: H0 } = cur();
const info = c.drawnNav?.();
if (!info || !H0) return { error: "no drawn navigation map (kerbsideCity().drawnNav) or no island hooks" };
const nav = info.nav;
const { VEHICLE_DIMS } = await import(new URL("city/vehicles.mjs", document.baseURI).href).catch(() => ({ VEHICLE_DIMS: {} }));
const PM = await import(new URL("city/people.mjs", document.baseURI).href).catch(() => null);
const call = (fn) => (x, z) => { const { G, H } = cur(); if (!G || !H) return false; return fn(H, (x - G.ox) / G.sx, z - G.oz); };
const roadAt = call((H, a, b) => Boolean(H.insideCarriageway(a, b, 0)));
// (The roadway as built -- carriageway, junction box, the fill between kerbs, less the islands:
// module 15 kbRoadwayAt. A vehicle off it is over a kerb.)
const roadwayAt = call((H, a, b) => Boolean(H.roadwayAt ? H.roadwayAt(a, b, 0) : H.insideCarriageway(a, b, 0)));
const walkAt = call((H, a, b) => H.pavementTopAt(a, b) !== undefined);
const junction = call((H, a, b) => Boolean(H.insideJunctionBox(a, b) || H.insideIntersection(a, b)));
const crossing = call((H, a, b) => Boolean(H.onMappedCrossing(a, b)));
// Whether the ground round (x, z) is built just now (some roadway or walk within 10 m), kept by
// 16 m square for 5 s: where it is not, nothing there is counted (off the road, off the walk).
const builtCells = new Map();
const built = (x, z) => {
  const k = Math.floor(x / 16) * 65536 + Math.floor(z / 16), now = performance.now(), b = builtCells.get(k);
  if (b && now - b.t < 5000) return b.on;
  let on = false;
  for (const [dx, dz] of [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10], [7, 7], [-7, -7], [7, -7], [-7, 7]]) if (roadwayAt(x + dx, z + dz) || walkAt(x + dx, z + dz)) { on = true; break; }
  builtCells.set(k, { on, t: now });
  return on;
};
const inWindow = (x, z) => { const { G, H } = cur(), boxesLL = G?.windowBoxes?.length ? G.windowBoxes : null; if (!boxesLL || !H?.lonLat) return true; const [lon, lat] = H.lonLat((x - G.ox) / G.sx, z - G.oz); return boxesLL.some(([p, q, r, t]) => lon >= p && lon <= r && lat >= q && lat <= t); };
const r1 = (n) => Math.round(n * 10) / 10, r3 = (n) => Math.round(n * 1000) / 1000;
const me0 = K.avatar?.position;
const centre = window.__trackAt ? { x: window.__trackAt[0], z: window.__trackAt[1] } : { x: me0.x, z: me0.z };
const inBox = (o) => Math.abs(o.x - centre.x) <= HALF && Math.abs(o.z - centre.z) <= HALF;
const bands = () => ({ "<0.25": 0, "0.25-0.5": 0, "0.5-1": 0, "1-1.5": 0, "1.5-2": 0, ">2": 0 });
const band = (h, d) => { h[d < 0.25 ? "<0.25" : d < 0.5 ? "0.25-0.5" : d < 1 ? "0.5-1" : d < 1.5 ? "1-1.5" : d < 2 ? "1.5-2" : ">2"] += 1; };
const kindOf = (v) => (v.model === "bus" ? "bus" : v.model === "taxi" ? "taxi" : "car");
const out = { on: info.on, map: { ways: info.ways, lineSegs: info.lineSegs, bikeBands: info.bikeBands, bars: info.bars, crossings: info.crossings, build_ms: info.build_ms, read_ms: info.read_ms, total_ms: info.total_ms },
  lanes: {}, bikes: { samples: 0, moving: 0, off_road: 0, lane_street: 0, in_lane: 0, from_line: bands(), sum: 0, n: 0 },
  walkers: { samples: 0, walk: 0, road_crossing: 0, road_astray: 0, other: 0 }, speed: { moving: 0, sum: 0, standing: 0, under_way: 0 },
  trips: { arrived: 0, car_s: 0 }, frames: { n: 0 }, buses: null };
const L = (k) => (out.lanes[k] ||= { samples: 0, off_road: 0, compared: 0, sum: 0, hist: bands() });
// How far a vehicle is from the middle of the nearest lane painted on the stretch of its own way
// it is on (the drawn map's lanes for that stretch: where the paint lays lanes, not the
// carriageway's split), away from junctions and corners; null where that is not known.
const fromLane = (v) => {
  const R = v.routeRef, d = v.routeD;
  if (!R?.pts || !Number.isFinite(d) || junction(v.x, v.z)) return null;
  let i = 0; while (i < R.s.length - 2 && R.s[i + 1] <= d) i += 1;
  const bend = (k) => { if (k <= 0 || k >= R.pts.length - 1) return 0; const P = R.pts, ax = P[k][0] - P[k - 1][0], az = P[k][1] - P[k - 1][1], bx = P[k + 1][0] - P[k][0], bz = P[k + 1][1] - P[k][1]; return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)); };
  if ((d - R.s[i] < 9 && bend(i) > 0.35) || (R.s[i + 1] - d < 9 && bend(i + 1) > 0.35)) return null;
  const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
  if (!(L > 1)) return null;
  const seg = nav.segment(ax, az, bx, bz);
  if (!seg || seg.src === "carriageway") return null;
  const off = ((v.x - ax) * -(bz - az) + (v.z - az) * (bx - ax)) / L;
  let best = Infinity; for (const q of seg.lanes) best = Math.min(best, Math.abs(off - q));
  // (Which streets the cars off their lanes are on: the class, and whether the sim had the stretch
  // as drawn -- people.mjs drawnSeg -- or kept the old offsets there.)
  if (best > 1) { const W = (out.lanes_far ||= { by_cls: {}, sim_drawn: 0, sim_old: 0, at: [] }); const k = R.classes?.[i] || "?"; W.by_cls[k] = (W.by_cls[k] || 0) + 1; if (PM?.drawnSeg?.(R, i)) W.sim_drawn += 1; else W.sim_old += 1; if (W.at.length < 30 && Math.random() < 0.05) W.at.push([Math.round(v.x), Math.round(v.z), k, Math.round(off * 10) / 10, seg.lanes.map((q) => Math.round(q * 10) / 10)]); }
  return best;
};
// For a rider: the drawn cross-section where it is, along its heading.
const bikeSection = (b) => (junction(b.x, b.z) ? null : nav.sectionAt(b.x, b.z, -Math.sin(b.yaw), -Math.cos(b.yaw), { reach: 7, lanes: 1, twoWay: true }));
const wasMoving = new Set(), arrivedIds = new Set();
const frameMs = [];
let last = performance.now(), sampleAt = 0;
const t0 = last;
while (performance.now() - t0 < DURATION_S * 1000) {
  await new Promise((r) => requestAnimationFrame(r));
  const now = performance.now(), dt = (now - last) / 1000; last = now;
  frameMs.push(dt * 1000);
  if (now < sampleAt) continue;
  sampleAt = now + 250;
  const V = c.visible();
  for (const v of V.vehicles) {
    if (!Number.isFinite(v.x) || v.model === "bike" || v.wrecked || !inBox(v)) continue;
    if (v.parked && !v.moving) { if (wasMoving.has(v.id) && !arrivedIds.has(v.id)) { arrivedIds.add(v.id); out.trips.arrived += 1; } continue; }
    const sp = v.speed || 0;
    out.trips.car_s += 0.25; out.speed.under_way += 1;
    if (sp > 0.3) { out.speed.moving += 1; out.speed.sum += sp; wasMoving.add(v.id); } else out.speed.standing += 1;
    if (sp <= 0.3 || (v.ends ?? 99) < 10) continue;
    const T = L(kindOf(v));
    if (built(v.x, v.z)) { T.samples += 1; if (!roadwayAt(v.x, v.z)) T.off_road += 1; }
    const d = fromLane(v);
    if (d === null) continue;
    T.compared += 1; T.sum += d; band(T.hist, d);
  }
  for (const b of c.bikesNow?.() || []) {
    if (!Number.isFinite(b.x) || !b.person || b.lock || !inBox(b)) continue;
    out.bikes.samples += 1;
    if (!((b.v || 0) > 0.5)) continue;
    if (!built(b.x, b.z)) continue;
    out.bikes.moving += 1;
    if (!roadwayAt(b.x, b.z)) { out.bikes.off_road += 1; continue; }
    const sec = bikeSection(b);
    if (!sec) continue;
    if (sec.bike !== null && sec.bike !== undefined) {
      out.bikes.lane_street += 1;
      const d = Math.abs(sec.bike);
      if (d <= (sec.bikeHalf || 0.8) + 0.1) out.bikes.in_lane += 1;
      band(out.bikes.from_line, d); out.bikes.sum += d; out.bikes.n += 1;
    }
  }
  for (const e of c.drawnPeople?.() || V.people) {
    if (!Number.isFinite(e.x) || e.indoors || e.through || e.ride || e.down || e.fall || e.ghost || e.inCar || !inBox(e) || e.moving === false) continue;
    if (/^playing |^waiting to play/.test(e.activity || "") || !built(e.x, e.z)) continue;
    out.walkers.samples += 1;
    if (walkAt(e.x, e.z)) out.walkers.walk += 1;
    else if (roadAt(e.x, e.z)) { if (crossing(e.x, e.z) || junction(e.x, e.z)) out.walkers.road_crossing += 1; else out.walkers.road_astray += 1; }
    else {
      out.walkers.other += 1;
      // (Where "other ground" is: by a crossing drawn, in a footprint, else -- and what they are doing.)
      const W = (out.walkers.other_where ||= { crossing: 0, footprint: 0, else: 0, doing: {}, at: [] });
      let byX = false; for (const q of nav.crossGrid.near(e.x, e.z, 8, [])) if (Math.hypot(q.x - e.x, q.z - e.z) < 8) { byX = true; break; }
      if (byX) W.crossing += 1; else if (c.district.city?.footprintAt?.(e.x, e.z)) W.footprint += 1; else W.else += 1;
      const act = String(e.activity || e.state || "-").split(" ").slice(0, 2).join(" ");
      W.doing[act] = (W.doing[act] || 0) + 1;
      if (W.at.length < 40 && Math.random() < 0.1) W.at.push([Math.round(e.x), Math.round(e.z), act]);
    }
  }
}
// The frames.
frameMs.sort((a, b) => a - b);
const pct = (p) => r1(frameMs[Math.min(frameMs.length - 1, Math.floor(frameMs.length * p))] || 0);
out.frames = { n: frameMs.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) };
// The shares.
for (const T of Object.values(out.lanes)) { T.off_road_share = r3(T.off_road / Math.max(1, T.samples)); T.mean_from_lane_m = r3(T.sum / Math.max(1, T.compared)); T.within_0_5_share = r3((T.hist["<0.25"] + T.hist["0.25-0.5"]) / Math.max(1, T.compared)); }
{ const B = out.bikes; B.off_road_share = r3(B.off_road / Math.max(1, B.moving)); B.in_lane_share = r3(B.in_lane / Math.max(1, B.lane_street)); B.mean_from_bike_line_m = r3(B.sum / Math.max(1, B.n)); }
{ const P = out.walkers, n = Math.max(1, P.samples); P.walk_share = r3(P.walk / n); P.road_crossing_share = r3(P.road_crossing / n); P.road_astray_share = r3(P.road_astray / n); P.other_share = r3(P.other / n); }
out.speed.mean_moving_ms = r3(out.speed.sum / Math.max(1, out.speed.moving)); out.speed.standing_share = r3(out.speed.standing / Math.max(1, out.speed.under_way));
out.trips.per_car_minute = r3(out.trips.arrived / Math.max(1, out.trips.car_s / 60));
// The buses: every line over an hour of the timetable, every 1.5 s, without waiting for it.
{
  const B = { samples: 0, turning: 0, turning_off: 0, straight_off: 0, unknown: 0 }, prev = new Map();
  const [bw, , bl] = VEHICLE_DIMS.bus || [2.6, 3.2, 12.2];
  const start = Date.now();
  for (let k = 0; k < 2400; k += 1) {
    const ms = start + k * 1500;
    for (const b of c.busesAt(ms) || []) {
      if (!b.moving || !Number.isFinite(b.x)) continue;
      const p = prev.get(b.id); prev.set(b.id, { yaw: b.yaw, k });
      if (!p || p.k !== k - 1) continue;
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = -fz, rz = fx;
      // (Where the window is not built nothing is drawn: such samples are not counted.)
      if (!inWindow(b.x, b.z) || !built(b.x, b.z)) { B.unknown += 1; continue; }
      let off = false;
      for (const [a, s] of [[0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1], [0.5, 0], [-0.5, 0], [0, 1], [0, -1]]) {
        const x = b.x + fx * bl * a + rx * bw / 2 * s, z = b.z + fz * bl * a + rz * bw / 2 * s;
        if (!roadwayAt(x, z)) off = true;
      }
      B.samples += 1;
      const turn = Math.abs(((b.yaw - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / 1.5;
      if (turn > 0.12) { B.turning += 1; if (off) B.turning_off += 1; } else if (off) B.straight_off += 1;
    }
  }
  B.turning_off_share = r3(B.turning_off / Math.max(1, B.turning)); B.straight_off_share = r3(B.straight_off / Math.max(1, B.samples - B.turning));
  out.buses = B;
}
// What the map answered while it ran.
{ const s = c.drawnNav(); out.answered = { segments: s.segments, by: s.by, bike: s.bike, park: s.park, walks: s.walks, walk_drawn: s.walk_drawn, stops: s.stops, stop_bar: s.stop_bar, stop_crossing: s.stop_crossing, crossings_moved: s.crossings_moved }; }
return out;
