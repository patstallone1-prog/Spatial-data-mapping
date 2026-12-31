// ---- interchanges: every deck's height solved together ----------------------------------------
//
// A freeway interchange is a graph of decks joined end to end, crossing over each other on two
// or three levels. Each deck used to be lifted on its own -- the Central Freeway at 5.2 m a
// layer, the stacked connectors (OpenStreetMap layer 2 and 3) not at all -- so the Hairball's
// ramps lay on the street and the decks that cross drew at one height. solveDeckLevels takes them
// together (docs/34-bridges-and-highways.md):
//
// * each deck is a line of stations every DECK_STATION_M; decks that share an end node share
//   that height exactly, and an end on an ordinary street is pinned to the street;
// * a highway deck aims for ground + DECK_LEVEL_M per OpenStreetMap layer (Caltrans' 16.5 ft
//   clearance over a freeway and the deck's depth); an ordinary bridge aims for the line between
//   its abutments, as it always did;
// * where two decks cross in plan, the one on the higher layer clears the lower by a level, and
//   a deck clears every street it passes over (bridgeClearanceControls);
// * no grade is steeper than 6% on a named freeway or 8% on a ramp or bridge.
//
// The heights are relaxed together (smoothing toward the targets, then each rule enforced in
// turn) a fixed number of times, so the result is the same on every load. What it reaches is
// reported (DECK_LEVEL_REPORT): every crossing's clearance, every deck's steepest grade.
const DECK_LEVEL_M = 6.6, DECK_STATION_M = 10, DECK_GRADES = { mainline: 0.06, ramp: 0.08 };
//: decks: [{ id, pts: [[x, z], ...], layer, highway, mainline, ends: [key, key], base?(x, z),
//:   controls?: [{ x, z, target }] }]; pins: Map(key -> height); ground(x, z).
//: Returns { profiles: Map(id -> (x, z) => height), stations: Map(id -> { pts, h }), report }.
function solveDeckLevels(decks, { ground, pins = new Map(), level = 6.6, step = 10,
  grades = { mainline: 0.06, ramp: 0.08 }, iterations = 260 } = {}) {
  const lines = decks.map((d) => {
    const pts = [d.pts[0]];
    for (let i = 1; i < d.pts.length; i += 1) {
      const [ax, az] = d.pts[i - 1], [bx, bz] = d.pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 1; k <= n; k += 1) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
    const s = [0];
    for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const lv = Math.max(1, Number(d.layer) || 1);
    const target = pts.map(([x, z]) => (d.highway || !d.base ? ground(x, z) + level * lv : d.base(x, z)));
    const floor = pts.map(([x, z]) => ground(x, z));
    const pinned = [pins.has(d.ends[0]) ? pins.get(d.ends[0]) : null, pins.has(d.ends[1]) ? pins.get(d.ends[1]) : null];
    const h = target.slice();
    if (pinned[0] !== null) h[0] = pinned[0];
    if (pinned[1] !== null) h[h.length - 1] = pinned[1];
    return { d, pts, s, h, target, floor, lv, pinned, grade: d.mainline ? grades.mainline : grades.ramp };
  });
  // Ends shared by decks: one height.
  const ties = new Map();
  lines.forEach((L, li) => L.d.ends.forEach((key, e) => {
    if (!ties.has(key)) ties.set(key, []);
    ties.get(key).push([li, e ? L.h.length - 1 : 0]);
  }));
  // Where two decks cross in plan, away from an end they share.
  const crossings = [];
  const box = lines.map((L) => L.pts.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]));
  // Two decks the map puts on one layer that still cross in plan, away from where they meet
  // (OpenStreetMap's "crossing ways, same layer") cross too: they were let through each other.
  // Which goes over is decided once, a third of the way through, by which stands higher then
  // (`same`). Two on one layer that share an end are a diverge or a merge: side by side at the
  // gore, their centre lines touching or (recentred on their kerbs) crossing near it. That is not
  // a crossing (docs/129: all three such pairs in the Alemany Maze were gores).
  for (let a = 0; a < lines.length; a += 1) for (let b = a + 1; b < lines.length; b += 1) {
    const A = lines[a], B = lines[b];
    const same = A.lv === B.lv;
    if (box[a][0] > box[b][2] || box[b][0] > box[a][2] || box[a][1] > box[b][3] || box[b][1] > box[a][3]) continue;
    const shared = A.d.ends.filter((k) => B.d.ends.includes(k));
    if (same && shared.length) continue;
    const found = crossings.length;
    for (let i = 1; i < A.pts.length; i += 1) for (let j = 1; j < B.pts.length; j += 1) {
      const [p0, p1] = [A.pts[i - 1], A.pts[i]], [q0, q1] = [B.pts[j - 1], B.pts[j]];
      const rx = p1[0] - p0[0], rz = p1[1] - p0[1], sx = q1[0] - q0[0], sz = q1[1] - q0[1];
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((q0[0] - p0[0]) * sz - (q0[1] - p0[1]) * sx) / den, u = ((q0[0] - p0[0]) * rz - (q0[1] - p0[1]) * rx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const x = p0[0] + rx * t, z = p0[1] + rz * t;
      // (A crossing on a station is found in each of the segments that meet there: once.)
      if (crossings.slice(found).some((c) => Math.hypot(c.x - x, c.z - z) < 1)) continue;
      if (shared.length && [A.pts[0], A.pts.at(-1)].some(([ex, ez]) => Math.hypot(ex - x, ez - z) < 25)) continue;
      if (same && [A.pts[0], A.pts.at(-1), B.pts[0], B.pts.at(-1)].some(([ex, ez]) => Math.hypot(ex - x, ez - z) < 25)) continue;
      const [up, upI, upT, lo, loI, loT] = A.lv > B.lv ? [a, i, t, b, j, u] : [b, j, u, a, i, t];
      crossings.push({ up, upI, upT, lo, loI, loT, x, z, same });
    }
  }
  // A deck over a street: the street's clearance at the point of the deck over it.
  const controls = [];
  lines.forEach((L, li) => (L.d.controls || []).forEach((c) => {
    let best = null;
    for (let i = 1; i < L.pts.length; i += 1) {
      const [ax, az] = L.pts[i - 1], [bx, bz] = L.pts[i];
      const dx = bx - ax, dz = bz - az, n = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / n));
      const dist = Math.hypot(ax + dx * t - c.x, az + dz * t - c.z);
      if (!best || dist < best.dist) best = { i, t, dist };
    }
    if (best && best.dist < 3) controls.push({ li, i: best.i, t: best.t, target: c.target });
  }));
  const at = (L, i, t) => L.h[i - 1] * (1 - t) + L.h[i] * t;
  // The end heights every deck must meet: a pin (the street), or the decks' shared mean.
  const endValues = () => {
    const out = new Map();
    for (const [key, members] of ties) out.set(key, pins.has(key) ? pins.get(key)
      : members.reduce((sum, [li, i]) => sum + lines[li].h[i], 0) / members.length);
    // A deck with one end on the street (a pin) and the other on decks it shares: that shared
    // end is held within the deck's grade of the street, and the decks that share it come down
    // to meet it. A 41 m layer-3 deck between a ramp on fill (the map's street) and two layer-3
    // connectors took 36% to reach them (docs/129); the connectors descend there instead.
    for (const L of lines) {
      const [k0, k1] = L.d.ends, len = L.s[L.s.length - 1] - L.s[0];
      for (const [pinKey, freeKey] of [[k0, k1], [k1, k0]]) {
        if (!pins.has(pinKey) || pins.has(freeKey) || pinKey === freeKey) continue;
        const p = pins.get(pinKey), v = out.get(freeKey);
        out.set(freeKey, Math.max(p - L.grade * len, Math.min(p + L.grade * len, v)));
      }
    }
    return out;
  };
  // A deck's heights: at least what it must clear (req), the least grade-limited profile over
  // that (each requirement a cone of the road's grade), and no further than its grade from the
  // heights its ends are held at. Exact for the grade by construction.
  // A deck whose two ends are held further apart in height than its grade climbs in its length
  // takes the grade it needs (reported in maxGradeOver): held to its limit it stopped short of
  // one end, a step of metres where a ramp met its deck (docs/129: 3.1 m at the Alemany Maze).
  const shape = (L, req, ends) => {
    const n = L.h.length, h = L.h;
    const held = [[0, ends[0]], [n - 1, ends[1]]].filter(([, v]) => v !== null && v !== undefined);
    let g = held.length === 2 ? Math.max(L.grade, Math.abs(held[1][1] - held[0][1]) / Math.max(1e-6, L.s[n - 1] - L.s[0]) * 1.0001) : L.grade;
    // What it must clear outranks its grade too (up to 15%): a short deck held at
    // both ends by the decks it joins, over a deck that crosses under it, was capped by its grade
    // from those ends and passed 1.6 m too low (docs/129: 3.8 m clear, layer 4 over layer 3).
    // The steeper grade is reported in maxGradeOver.
    for (const [k, v] of held) for (let i = 0; i < n; i += 1) {
      const run = Math.abs(L.s[i] - L.s[k]);
      if (run > 1 && req[i] > v + g * run) g = Math.min(0.15, Math.max(g, (req[i] - v) / run * 1.0001));
    }
    for (let i = 0; i < n; i += 1) h[i] = Math.max(h[i], req[i]);
    for (const [k, v] of held) for (let i = 0; i < n; i += 1) h[i] = Math.max(h[i], v - g * Math.abs(L.s[i] - L.s[k]));
    for (let i = 1; i < n; i += 1) h[i] = Math.max(h[i], h[i - 1] - g * (L.s[i] - L.s[i - 1]));
    for (let i = n - 2; i >= 0; i -= 1) h[i] = Math.max(h[i], h[i + 1] - g * (L.s[i + 1] - L.s[i]));
    for (const [k, v] of held) for (let i = 0; i < n; i += 1) h[i] = Math.min(h[i], v + g * Math.abs(L.s[i] - L.s[k]));
  };
  for (let it = 0; it <= iterations; it += 1) {
    if (it < iterations) for (const L of lines) {
      const n = L.h.length;
      for (let i = 1; i < n - 1; i += 1) L.h[i] += 0.5 * ((L.h[i - 1] + L.h[i + 1]) / 2 - L.h[i]) + 0.06 * (L.target[i] - L.h[i]);
      for (const i of [0, n - 1]) L.h[i] += 0.2 * (L.target[i] - L.h[i]);
    }
    const ends = endValues();
    const req = lines.map((L) => L.floor.slice());
    for (const c of controls) { const r = req[c.li]; r[c.i - 1] = Math.max(r[c.i - 1], c.target); r[c.i] = Math.max(r[c.i], c.target); }
    if (it === Math.floor(iterations / 3)) for (const c of crossings) {
      if (!c.same || at(lines[c.up], c.upI, c.upT) >= at(lines[c.lo], c.loI, c.loT)) continue;
      [c.up, c.upI, c.upT, c.lo, c.loI, c.loT] = [c.lo, c.loI, c.loT, c.up, c.upI, c.upT];
    }
    for (const c of crossings) {
      if (c.same && it < Math.floor(iterations / 3)) continue;
      const need = at(lines[c.lo], c.loI, c.loT) + level, r = req[c.up];
      r[c.upI - 1] = Math.max(r[c.upI - 1], need); r[c.upI] = Math.max(r[c.upI], need);
    }
    lines.forEach((L, li) => shape(L, req[li], L.d.ends.map((k) => ends.get(k))));
  }
  const report = { decks: lines.length, crossings: crossings.length, minClearance: Infinity, maxGrade: 0, maxGradeOver: 0, endGap: 0,
    streetControls: controls.length, minStreetMargin: Infinity };
  for (const c of crossings) report.minClearance = Math.min(report.minClearance, at(lines[c.up], c.upI, c.upT) - at(lines[c.lo], c.loI, c.loT));
  for (const c of controls) report.minStreetMargin = Math.min(report.minStreetMargin, at(lines[c.li], c.i, c.t) - c.target);
  for (const L of lines) for (let i = 1; i < L.h.length; i += 1) {
    const g = Math.abs(L.h[i] - L.h[i - 1]) / Math.max(1e-6, L.s[i] - L.s[i - 1]);
    report.maxGrade = Math.max(report.maxGrade, g);
    report.maxGradeOver = Math.max(report.maxGradeOver, g - L.grade);
  }
  for (const members of ties.values()) {
    const hs = members.map(([li, i]) => lines[li].h[i]);
    report.endGap = Math.max(report.endGap, Math.max(...hs) - Math.min(...hs));
  }
  const profiles = new Map(), stations = new Map();
  for (const L of lines) {
    const { pts, h } = L;
    stations.set(L.d.id, { pts, h, s: L.s });
    profiles.set(L.d.id, (x, z) => {
      let best = null;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const dx = bx - ax, dz = bz - az, n = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / n));
        const dist = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
        if (!best || dist < best.dist) best = { dist, y: h[i - 1] + (h[i] - h[i - 1]) * t };
      }
      return best ? best.y : h[0];
    });
  }
  return { profiles, stations, crossings, report };
}
var DECK_LEVEL_REPORT = null;
//: The Central Freeway's decks as solved with the rest (centralFreewayProfile reads them).
const CENTRAL_SOLVED = new Map();
const BRIDGE_LIFTS = (() => {
  const lifts = new Map();
  if (!REGION_BRIDGE_WAYS.length && !CENTRAL_FREEWAY_WAYS.length) return lifts;
  // A deck's ends as the map joined them: the node it ended on before it was recentred on its
  // kerbs (way._node, module 08). Keyed by its moved ends, a recentred deck (14 of the 35 at the
  // Alemany Maze, moved up to 4 m) lost the decks and streets it joins: a free end, steps of up
  // to 26 m where a ramp met its deck (docs/129).
  const mappedEnds = (way) => way._node || [way.points[0], way.points[way.points.length - 1]];
  const keyOf = (x, z) => `${Math.round(x * 2)}:${Math.round(z * 2)}`;
  const parent = REGION_BRIDGE_WAYS.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const ends = REGION_BRIDGE_WAYS.map((way) => [way.points[0], way.points[way.points.length - 1]]
    .map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }));
  const endKeys = REGION_BRIDGE_WAYS.map((way) => mappedEnds(way)
    .map(([lon, lat]) => { const [x, y] = xy(lon, lat); return keyOf(x, -y); }));
  const byKey = new Map();
  endKeys.forEach((pair, i) => pair.forEach((key) => {
    if (byKey.has(key)) parent[find(i)] = find(byKey.get(key)); else byKey.set(key, i);
  }));
  const counts = new Map();
  endKeys.forEach((pair) => pair.forEach((key) => counts.set(key, (counts.get(key) || 0) + 1)));
  // Where a street (not a deck) ends, by the node the map ended it on, recentred or not.
  const groundJoins = new Set(GROUND_JOIN_NODES);
  for (const way of DATA.ways || []) {
    if (way.kind !== "street" || way.bridge || !way._node) continue;
    for (const p of way._node) groundJoins.add(bridgeNodeKey(p));
  }
  const groups = new Map();
  REGION_BRIDGE_WAYS.forEach((way, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
  // The interchanges: every group with a highway's deck in it, and the Central Freeway, solved
  // together (solveDeckLevels). An ordinary bridge's group is carried between its abutments.
  const solvedWays = [];
  for (const members of groups.values()) {
    if (members.some((i) => structureKindOf(REGION_BRIDGE_WAYS[i]) === "highway")) solvedWays.push(...members.map((i) => REGION_BRIDGE_WAYS[i]));
  }
  solvedWays.push(...CENTRAL_FREEWAY_WAYS);
  if (solvedWays.length) {
    const local = (p) => { const [x, y] = xy(p[0], p[1]); return [x, -y]; };
    const pins = new Map();
    const decks = solvedWays.map((way, i) => {
      const keys = mappedEnds(way).map(bridgeNodeKey);
      [way.points[0], way.points[way.points.length - 1]].forEach((p, e) => {
        if (groundJoins.has(keys[e]) && !pins.has(keys[e])) { const [x, z] = local(p); pins.set(keys[e], groundLiftAt(x, z)); }
      });
      return { id: i, pts: densifyWay(way.points, 3).map(local), layer: Number(way.layer) || 1, highway: true,
        mainline: isHighwayName(way.name), ends: keys, controls: bridgeClearanceControls([way]) };
    });
    const solved = solveDeckLevels(decks, { ground: (x, z) => groundLiftAt(x, z), pins, level: DECK_LEVEL_M,
      step: DECK_STATION_M, grades: DECK_GRADES });
    DECK_LEVEL_REPORT = { ...solved.report, basis: "inferred: OpenStreetMap layers and shared nodes, Caltrans clearance and grade limits" };
    solvedWays.forEach((way, i) => {
      const lift = solved.profiles.get(i);
      // Piers keep clear of whatever passes under: the streets, and the decks below.
      const under = solved.crossings.filter((c) => c.up === i).map((c) => ({ x: c.x, z: c.z, half: (solvedWays[c.lo].road_m || 7) / 2 }));
      lift.clearanceControls = [...bridgeClearanceControls([way]), ...under];
      lift.clearanceBasis = "inferred_visual_not_measured";
      lift.groundLiftKey = "deck:" + i;
      lift.abutments = [];
      lift.level = Number(way.layer) || 1;
      if (CENTRAL_FREEWAY_WAYS.includes(way)) CENTRAL_SOLVED.set(way, lift); else lifts.set(way, lift);
    });
  }
  for (const members of groups.values()) {
    if (lifts.has(REGION_BRIDGE_WAYS[members[0]])) continue;
    const abutments = [];
    for (const i of members) ends[i].forEach(([x, z], e) => { if (counts.get(endKeys[i][e]) === 1) abutments.push([x, z, groundLiftAt(x, z)]); });
    if (!abutments.length) continue;
    const lift = (x, z) => {
      let sum = 0, weight = 0;
      for (const [ax, az, ah] of abutments) {
        const d = Math.hypot(ax - x, az - z);
        if (d < 0.5) return ah;
        const w = 1 / (d * d);
        sum += w * ah; weight += w;
      }
      return sum / weight;
    };
    const resolved=bridgeClearanceProfile(lift,abutments,
      bridgeClearanceControls(members.map(i=>REGION_BRIDGE_WAYS[i])));
    resolved.abutments = abutments;
    resolved.groundLiftKey='bridge:'+members[0];
    for (const i of members) lifts.set(REGION_BRIDGE_WAYS[i], resolved);
  }
  return lifts;
})();
//: The piers as laid (addRegionBridgeStructures), for checks: centre, top and base, the box's
//: size on its own x axis (ax, az) and across it, and the deck it holds up.
var DECK_PIERS = [];
//: For checks from outside (docs/129): every solved deck with its lift, the piers, and the road
//: surface height of any way at a point (a deck's lift, or the ground a street is laid on).
window.kerbsideDeckCheck = () => ({
  report: DECK_LEVEL_REPORT, piers: DECK_PIERS, depth: 1.2, roadTop: ROAD_TOP_M,
  decks: [...BRIDGE_LIFTS.keys(), ...CENTRAL_SOLVED.keys()],
  liftOf: (way) => BRIDGE_LIFTS.get(way) || CENTRAL_SOLVED.get(way) || null,
  topOf: (way, x, z) => {
    const lift = BRIDGE_LIFTS.get(way) || CENTRAL_SOLVED.get(way);
    return (lift ? lift(x, z) : wayFollowsCut(way) ? cutRibbonLiftAt(x, z) : groundLiftAt(x, z)) + ROAD_TOP_M;
  },
});
//: Where a pier under a deck stands (docs/129). A pier is a blade along the deck, `along` long and
//: `across` thick, at a station (x, z) of a deck running (ux, uz); blocked(x, z) says a road or a
//: lower deck is there. It stands at the station, or slid along the deck up to `slide` m either
//: way; failing that, a straddle bent: a column each side across the deck at the nearest clear
//: points within `reach`, a cap beam between them. Returns { kind: "pier", x, z },
//: { kind: "straddle", columns: [[x, z], [x, z]] }, or null where neither stands clear.
function deckPierSpot(x, z, ux, uz, blocked, { along = 4, across = 1.1, slide = 12, step = 2, reach = 30, column = 1.2 } = {}) {
  const nx = -uz, nz = ux;
  const clear = (cx, cz, a, b) => {
    for (const s of [-0.5, 0, 0.5]) for (const t of [-0.5, 0, 0.5]) {
      if (blocked(cx + ux * a * s + nx * b * t, cz + uz * a * s + nz * b * t)) return false;
    }
    return true;
  };
  for (let d = 0; d <= slide; d += step) for (const sign of d ? [1, -1] : [1]) {
    const px = x + ux * d * sign, pz = z + uz * d * sign;
    if (clear(px, pz, along, across)) return { kind: "pier", x: px, z: pz };
  }
  const columns = [-1, 1].map((sign) => {
    for (let o = column; o <= reach; o += 0.5) {
      const cx = x + nx * o * sign, cz = z + nz * o * sign;
      if (clear(cx, cz, column, column)) return [cx, cz];
    }
    return null;
  });
  return columns[0] && columns[1] ? { kind: "straddle", columns } : null;
}
//: Is there a road or a deck at (x, z) lower than `under` (a deck's underside) -- something a pier
//: from `way` would stand in or pass through? Its own deck and any deck level with it (a ramp
//: leaving it) are not.
function deckPierBlocked(way, under) {
  return (x, z) => {
    for (const s of carriagewayGrid.get(Math.floor(x / CARRIAGEWAY_CELL) * 1048576 + Math.floor(z / CARRIAGEWAY_CELL)) || []) {
      const source = s[6];
      if (!source || source === way || source.kind !== "street" || source.tunnel || source.underground) continue;
      const lift = BRIDGE_LIFTS.get(source) || CENTRAL_SOLVED.get(source);
      // (A deck's underside and parapets are drawn at its mapped width, wider than its road.)
      const reach = Math.max(carriagewayHalfAt(s, x, z), lift ? (source.road_m || 7) / 2 + 0.2 : 0) + 0.3;
      if (distanceToSegmentSquared(x, z, s[0], s[1], s[2], s[3]) > reach * reach) continue;
      if ((lift ? lift(x, z) : groundLiftAt(x, z)) + ROAD_TOP_M < under - 0.3) return true;
    }
    return false;
  };
}
function addRegionBridgeStructures() {
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb8b5ad, roughness: 0.9 });
  const position = [], index = [];
  const pierMatrices = [];
  const quad = (a, b, c, d) => {
    const base = position.length / 3;
    position.push(...a, ...b, ...c, ...d);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const [way, lift] of BRIDGE_LIFTS) {
    // The deck lift has interior clearance controls, not just endpoint heights.
    // Its parapets/underside must sample that same profile, or a long chord
    // still crosses the road even though the asphalt above it was corrected.
    const pts = densifyWay(way.points,3).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    const half = (way.road_m || 7) / 2 + 0.2;
    let s = 0, nextPier = 10;
    for (let i = 1; i < pts.length; i += 1) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      const ya = lift(ax, az) + ROAD_TOP_M, yb = lift(bx, bz) + ROAD_TOP_M;
      for (const side of [-1, 1]) {
        const o = side * half;
        // The parapet: its outer face down to the deck's underside, its top a metre over the road.
        quad([ax + nx * o, ya - 1.2, az + nz * o], [bx + nx * o, yb - 1.2, bz + nz * o], [bx + nx * o, yb + 1.0, bz + nz * o], [ax + nx * o, ya + 1.0, az + nz * o]);
        quad([ax + nx * (o - side * 0.3), ya + 1.0, az + nz * (o - side * 0.3)], [bx + nx * (o - side * 0.3), yb + 1.0, bz + nz * (o - side * 0.3)],
             [bx + nx * o, yb + 1.0, bz + nz * o], [ax + nx * o, ya + 1.0, az + nz * o]);
        quad([ax + nx * (o - side * 0.3), ya, az + nz * (o - side * 0.3)], [bx + nx * (o - side * 0.3), yb, bz + nz * (o - side * 0.3)],
             [bx + nx * (o - side * 0.3), yb + 1.0, bz + nz * (o - side * 0.3)], [ax + nx * (o - side * 0.3), ya + 1.0, az + nz * (o - side * 0.3)]);
      }
      // The deck's underside.
      quad([ax - nx * half, ya - 1.2, az - nz * half], [bx - nx * half, yb - 1.2, bz - nz * half], [bx + nx * half, yb - 1.2, bz + nz * half], [ax + nx * half, ya - 1.2, az + nz * half]);
      while (nextPier <= s + len) {
        const t = (nextPier - s) / len;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const top = ya + (yb - ya) * t - 1.2;
        // Clear of every road and lower deck under it (deckPierSpot): slid along the deck, or a
        // straddle bent over them. (It had been left out within a road's half-width of each
        // crossing point and stood anywhere else: in the lanes of a road running alongside under
        // it, and through the lower deck of a stack -- docs/129.)
        const spot = top - terrainHeightAt(x, z) > 2.5
          ? deckPierSpot(x, z, nz, -nx, deckPierBlocked(way, top), { along: Math.max(1.2, half * 1.2) }) : null;
        const box = (cx, cz, h0, h1, sx, sz, ux, uz) => {
          pierMatrices.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, (h0 + h1) / 2, cz),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-uz, ux)),
            new THREE.Vector3(sx, h1 - h0, sz)));
        };
        if (spot?.kind === "pier") {
          const at = lift(spot.x, spot.z) + ROAD_TOP_M - 1.2, base = terrainHeightAt(spot.x, spot.z);
          if (at - base > 2.5) {
            // A blade along the deck (its x axis along it, (nz, -nx)).
            box(spot.x, spot.z, base, at, Math.max(1.2, half * 1.2), 1.1, nz, -nx);
            DECK_PIERS.push({ x: spot.x, z: spot.z, top: at, base, sx: Math.max(1.2, half * 1.2), sz: 1.1, ax: nz, az: -nx, way });
          }
        } else if (spot?.kind === "straddle") {
          // A cap beam under the deck across from column to column, and the two columns.
          const [p, q] = spot.columns, length = Math.hypot(q[0] - p[0], q[1] - p[1]);
          box((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, top - 1.4, top, length + 1.2, 1.4, nx, nz);
          for (const [cx, cz] of spot.columns) {
            const base = terrainHeightAt(cx, cz);
            box(cx, cz, base, top - 1.4, 1.2, 1.2, nx, nz);
            DECK_PIERS.push({ x: cx, z: cz, top: top - 1.4, base, sx: 1.2, sz: 1.2, ax: nx, az: nz, way, straddle: true });
          }
        }
        nextPier += lift.level ? 32 : 18;   // a freeway viaduct's bents, an ordinary bridge's piers
      }
      s += len;
    }
  }
  if (index.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb8b5ad, roughness: 0.9, side: THREE.DoubleSide }));
    mesh.userData = { surface: "bridge_parapet", liftedOntoGround: true,provenance:"inferred_visual_not_measured" };
    groups.streets.add(mesh);
  }
  if (pierMatrices.length) {
    const piers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), concrete, pierMatrices.length);
    pierMatrices.forEach((m, i) => piers.setMatrixAt(i, m));
    piers.instanceMatrix.needsUpdate = true;
    piers.computeBoundingSphere();
    piers.userData = { surface: "bridge_pier", liftedOntoGround: true };
    groups.streets.add(piers);
  }
  return { decks: BRIDGE_LIFTS.size, piers: pierMatrices.length };
}

//: The islands and their canopies (TRANSIT_CANOPIES), and the busways' paint.
function addTransitIslands() {
  const concrete = new THREE.MeshStandardMaterial({ color: 0xc4c0b6, roughness: 0.88 });
  const tactile = new THREE.MeshStandardMaterial({ color: 0xe2bf3c, roughness: 0.7 });
  const roof = new THREE.MeshStandardMaterial({ color: STOP_ROOF_RED, roughness: 0.45, metalness: 0.25 });
  const post = new THREE.MeshStandardMaterial({ color: 0x5f676b, roughness: 0.45, metalness: 0.55 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe3ea, roughness: 0.05, transparent: true, opacity: 0.3,
    side: THREE.DoubleSide, depthWrite: false });
  realGlass(glass);
  const seat = new THREE.MeshStandardMaterial({ color: 0x8c949a, roughness: 0.5, metalness: 0.4 });
  const parts = new Map();
  const add = (material, x, y, z, w, h, d, yaw) => {
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(w, h, d)));
  };
  const islands = [];
  for (const way of TRANSIT_CANOPIES) {
    const pts = way.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    // The canopy's long axis, from its longest edge.
    let best = 0, ux = 1, uz = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dz);
      if (l > best) { best = l; ux = dx / l; uz = dz / l; }
    }
    const nx = -uz, nz = ux;
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let along = 0, across = 0;
    for (const [x, z] of pts) {
      along = Math.max(along, Math.abs((x - cx) * ux + (z - cz) * uz));
      across = Math.max(across, Math.abs((x - cx) * nx + (z - cz) * nz));
    }
    const yaw = Math.atan2(-uz, ux);
    const ground = groundLiftAt(cx, cz) + ROAD_TOP_M;
    // The platform: the canopy's length and more, kerb high, with a tactile strip down each edge.
    const length = Math.max(2 * along + 14, 30), width = Math.max(2 * across + 1.6, 3.2);
    add(concrete, cx, ground + 0.11, cz, length, 0.22, width, yaw);
    for (const sgn of [-1, 1]) add(tactile, cx + nx * sgn * (width / 2 - 0.35), ground + 0.225, cz + nz * sgn * (width / 2 - 0.35), length - 0.4, 0.01, 0.6, yaw);
    // The canopy over it, on posts.
    const top = ground + 0.22 + 3.0;
    add(roof, cx, top, cz, 2 * along + 0.6, 0.14, 2 * across + 0.6, yaw);
    for (let a = -along; a <= along + 0.01; a += Math.max(3, along)) {
      add(post, cx + ux * a, ground + 0.22 + 1.5, cz + uz * a, 0.14, 3.0, 0.14, yaw);
    }
    // A windscreen down the middle, and benches either side of it.
    add(glass, cx, ground + 0.22 + 1.2, cz, 2 * along - 0.4, 1.9, 0.03, yaw);
    for (const sgn of [-1, 1]) add(seat, cx + nx * sgn * 0.45, ground + 0.22 + 0.45, cz + nz * sgn * 0.45, Math.max(1.6, along), 0.06, 0.42, yaw);
    islands.push([cx, cz, length / 2 + 2]);
  }
  for (const [material, list] of parts) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData = { surface: "transit_island", liftedOntoGround: true };
    groups.streets.add(mesh);
  }
  TRANSIT_ISLAND_SPOTS.push(...islands);
  return { islands: islands.length, busways: BUSWAY_WAYS.length };
}
var TRANSIT_ISLAND_SPOTS = [];

// ---- the islands the survey has, ahead of the ones the page infers ----
//
// The aerial pass (scripts/build_ortho_islands.py, docs/sf-corridor-islands.json) gives the
// islands it saw raised, at the survey's own kerb lines. Between the two halves of a divided
// street the page also infers a median from the gap: wherever the gap was wide enough it was
// raised, kerb to kerb. Where the survey has an island in that gap, the survey's island is the
// island and the rest of the gap is roadway. At Fillmore & Chestnut the inferred one was a
// slab 5-8 m wide where the street has a strip under 2 m with angled parking beside it.
//
//: Islands confirmed from a photograph where the aerial pass could not confirm them, by the
//: survey's line ids (``lines`` in the islands file). 4137: the narrow island between
//: Fillmore's southbound lanes and its right-turn lane at Chestnut (street photograph,
//: 2026-11-26). 6603: the triangle between Cervantes Boulevard and Fillmore at Bay, drawn as a
//: stub with the road's grey over the rest of it (the owner, 2026-12-03).
const CONFIRMED_SURVEY_ISLAND_LINES = new Set([4137, 6603]);
//: The longest crossing drawn when the inventory and the photograph both have it (m), and the
//: yellow of a school crossing's thermoplastic.
const CROSSING_CONFIRMED_MAX_M = 60;
const CROSSING_SCHOOL_YELLOW = 0xe9bd2f;
//: Whether an island of the islands file stands without further evidence: the photograph saw it
//: raised, or the owner confirmed it. An unconfirmed survey ring stands only where the city's own
//: records put something on it -- a light, a signal, a crossing (kbIslandEvidence).
function surveyedIslandKept(island) {
  // (A photograph-only outline the aerial review found cars driving over: module 00.)
  if (island.rejected_by) return false;
  // (Or the lidar found it a kerb above the road, or the city's median trees stand on it:
  // scripts/confirm_survey_islands.py, docs/111.)
  return island.basis !== "survey_unconfirmed" || Boolean(island.confirmed_by)
    || (island.lines || []).some((id) => CONFIRMED_SURVEY_ISLAND_LINES.has(id));
}

// ---- one island builder (docs/98) ----
//
// Every kerb island is decided here, once, before any street, crossing, pad, light or car needs
// to know where it is. Its evidence is the survey's and the photograph's ring, the mapped closed
// divider, the city's lights and signals standing on it and the crossings landing on it; its
// shape is one to three shapes of fewer than ten sides, each sharing a whole side with another,
// that hold every pad and pole. Nothing is trimmed to the lanes: the lanes keep clear of it
// (people.mjs leftOf).
//: ---- island shapes (pure) ----
const ISLAND_BUILD = {
  cell_m: 0.25, join_m: 2.5, sliver_m: 0.5, min_m2: 1.0, area_max_m2: 2500,
  pole_reach_m: 1.5, pole_clear_m: 0.45, nose_deg: 60, nose_near_m: 0.35, pad_reach_m: 3.0, pad_setback_m: 0.18, pad_depth_m: 0.91, pad_w_m: 1.52, pad_w_min_m: 1.22,
  sides_max: 9, shapes_max: 3, split_sides_max: 23, fit_one: 0.88, fit_gain: 0.05, shared_side_min_m: 0.6, piece_min_m2: 0.3, thin_m: 0.06,
};
function kbRingArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i += 1) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
function kbInRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function kbSegCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12));
}
//: Whether ``r`` is a simple ring (no two of its sides cross).
function kbRingSimple(r) {
  const n = r.length;
  for (let i = 0; i < n; i += 1) for (let j = i + 2; j < n; j += 1) {
    if (i === 0 && j === n - 1) continue;
    if (kbSegCross(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return false;
  }
  return true;
}
function kbSegDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
  const t = ll ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / ll)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function kbRingDist(x, z, r) {
  let d = Infinity;
  for (let i = 0; i < r.length; i += 1) d = Math.min(d, kbSegDist(x, z, r[i], r[(i + 1) % r.length]));
  return d;
}
//: The nearest point of ring ``r``'s edge to (x, z).
function kbRingNearest(x, z, r) {
  let best = null, bd = Infinity;
  for (let i = 0; i < r.length; i += 1) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    const t = ll ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / ll)) : 0;
    const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = [px, pz]; }
  }
  return best;
}
//: A pole off a sharp nose of ring ``r`` (its corner nearest the pole turns through less than
//: ``nose_deg``): the spot on the nose, in along its bisector until a pole's clearance fits, where
//: it stands instead; null where the nearest kerb is not such a nose (the island grows there).
function kbOffNose(x, z, r, B = ISLAND_BUILD) {
  const n = r.length;
  let k = -1, kd = Infinity;
  for (let i = 0; i < n; i += 1) { const d = Math.hypot(r[i][0] - x, r[i][1] - z); if (d < kd) { kd = d; k = i; } }
  if (k < 0 || kd - kbRingDist(x, z, r) > B.nose_near_m) return null;
  const p = r[k], a = r[(k - 1 + n) % n], b = r[(k + 1) % n];
  const ua = [a[0] - p[0], a[1] - p[1]], ub = [b[0] - p[0], b[1] - p[1]];
  const la = Math.hypot(...ua) || 1, lb = Math.hypot(...ub) || 1;
  const angle = Math.acos(Math.max(-1, Math.min(1, (ua[0] * ub[0] + ua[1] * ub[1]) / (la * lb))));
  if (angle * 180 / Math.PI >= B.nose_deg) return null;
  let bx = ua[0] / la + ub[0] / lb, bz = ua[1] / la + ub[1] / lb;
  const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
  // In far enough that the pole's clearance is inside both sides of the nose.
  const d = B.pole_clear_m / Math.max(0.15, Math.sin(angle / 2));
  for (const f of [1, 0.75, 0.5]) {
    const q = [p[0] + bx * d * f, p[1] + bz * d * f];
    if (kbInRing(q[0], q[1], r)) return q;
  }
  return null;
}
//: Posts moved onto an island's nose (kbOffNose), by where the inventory put them.
const KB_POLE_MOVES = new Map();
function kbPoleKey(x, z) { return `${Math.round(x * 20)}:${Math.round(z * 20)}`; }
//: Where a post the inventory put at (x, z) stands: on the nose of its island, or null (as it is).
function kbPoleMoved(x, z) { return KB_POLE_MOVES.get(kbPoleKey(x, z)) || null; }
//: A grid over ``box`` ([x0, z0, x1, z1]) of ``cell`` m: { W, H, x0, z0, cell, m (Uint8Array) }.
function kbGrid(box, cell, pad) {
  const x0 = Math.floor(box[0] / cell) * cell - pad * cell, z0 = Math.floor(box[1] / cell) * cell - pad * cell;
  const W = Math.ceil((box[2] - x0) / cell) + pad + 1, H = Math.ceil((box[3] - z0) / cell) + pad + 1;
  return { W, H, x0, z0, cell, m: new Uint8Array(W * H) };
}
//: Ring ``r`` drawn on grid ``g`` (cells whose middle is inside): into ``into`` (default g.m).
function kbFill(g, r, into = g.m) {
  const { W, H, x0, z0, cell } = g;
  let n = 0;
  for (let y = 0; y < H; y += 1) {
    const z = z0 + (y + 0.5) * cell, xs = [];
    for (let k = 0; k < r.length; k += 1) { const a = r[k], b = r[(k + 1) % r.length]; if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])); }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), c1 = Math.min(W - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
      for (let x = c0; x <= c1; x += 1) { into[y * W + x] = 1; n += 1; }
    }
  }
  return n;
}
//: A band ``w`` wide from a to b (a pole's or a pad's bridge to its island).
function kbCapsule(a, b, w) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9, nx = -dz / L * w / 2, nz = dx / L * w / 2;
  const ux = dx / L * w / 2, uz = dz / L * w / 2;
  return [[a[0] + nx - ux, a[1] + nz - uz], [b[0] + nx + ux, b[1] + nz + uz], [b[0] - nx + ux, b[1] - nz + uz], [a[0] - nx - ux, a[1] - nz - uz]];
}
function kbGrow(src, W, H, r) {
  const mid = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) { let last = -1e9; for (let x = 0; x < W; x += 1) { if (src[y * W + x]) last = x; if (x - last <= r) mid[y * W + x] = 1; } last = 1e9; for (let x = W - 1; x >= 0; x -= 1) { if (src[y * W + x]) last = x; if (last - x <= r) mid[y * W + x] = 1; } }
  for (let x = 0; x < W; x += 1) { let last = -1e9; for (let y = 0; y < H; y += 1) { if (mid[y * W + x]) last = y; if (y - last <= r) out[y * W + x] = 1; } last = 1e9; for (let y = H - 1; y >= 0; y -= 1) { if (mid[y * W + x]) last = y; if (last - y <= r) out[y * W + x] = 1; } }
  return out;
}
function kbShrink(src, W, H, r) {
  const inv = new Uint8Array(W * H); for (let i = 0; i < inv.length; i += 1) inv[i] = src[i] ? 0 : 1;
  const g = kbGrow(inv, W, H, r); for (let i = 0; i < g.length; i += 1) g[i] = g[i] ? 0 : 1;
  return g;
}
//: The 4-joined pieces of a grid, each a list of cells.
function kbPieces(src, W, H) {
  const seen = new Uint8Array(W * H), out = [];
  for (let i = 0; i < src.length; i += 1) {
    if (!src[i] || seen[i]) continue;
    const list = [i]; seen[i] = 1;
    for (let k = 0; k < list.length; k += 1) {
      const c = list[k], x = c % W, y = (c - x) / W;
      for (const n of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < H - 1 ? c + W : -1]) if (n >= 0 && src[n] && !seen[n]) { seen[n] = 1; list.push(n); }
    }
    out.push(list);
  }
  return out;
}
//: A piece's outer outline in metres: the middles of its boundary's unit edges, in order.
function kbOutline(list, g) {
  const { W, H, x0, z0, cell } = g, on = new Uint8Array(W * H);
  for (const c of list) on[c] = 1;
  const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x] === 1;
  const next = new Map(), key = (x, y) => y * (W + 1) + x;
  const add = (ax, ay, bx, by) => { const k = key(ax, ay); if (!next.has(k)) next.set(k, []); next.get(k).push([bx, by]); };
  for (const c of list) {
    const x = c % W, y = (c - x) / W;
    if (!at(x, y - 1)) add(x + 1, y, x, y);
    if (!at(x + 1, y)) add(x + 1, y + 1, x + 1, y);
    if (!at(x, y + 1)) add(x, y + 1, x + 1, y + 1);
    if (!at(x - 1, y)) add(x, y, x, y + 1);
  }
  let best = null;
  while (next.size) {
    const [k0] = next.keys(), loop = [];
    let x = k0 % (W + 1), y = (k0 - x) / (W + 1), dx = 0, dy = 0;
    for (let guard = 0; guard < 4 * W * H + 8; guard += 1) {
      const k = key(x, y), outs = next.get(k);
      if (!outs) break;
      let pick = 0;
      if (outs.length > 1) { let most = -Infinity; outs.forEach(([bx, by], i) => { const cr = dx * (by - y) - dy * (bx - x); if (cr > most) { most = cr; pick = i; } }); }
      const [bx, by] = outs.splice(pick, 1)[0];
      if (!outs.length) next.delete(k);
      loop.push([x, y]); dx = bx - x; dy = by - y; x = bx; y = by;
      if (key(x, y) === k0) break;
    }
    const area = Math.abs(kbRingArea(loop));
    if (!best || area > best.area) best = { loop, area };
  }
  if (!best || best.loop.length < 4) return null;
  return best.loop.map(([x, y], i) => { const [nx, ny] = best.loop[(i + 1) % best.loop.length]; return [x0 + (x + nx) / 2 * cell, z0 + (y + ny) / 2 * cell]; });
}
//: Douglas and Peucker on a closed ring, within ``tol`` (the grid's stair read as the line it is).
function kbThin(r, tol) {
  const n = r.length;
  if (n < 5) return r.slice();
  let far = 0, fd = -1;
  for (let i = 1; i < n; i += 1) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [i, j] = stack.pop(), a = r[i], b = r[j % n];
    let worst = -1, wd = tol;
    for (let k = i + 1; k < j; k += 1) { const d = kbSegDist(r[k][0], r[k][1], a, b); if (d > wd) { wd = d; worst = k; } }
    if (worst >= 0) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
  }
  return r.filter((_, i) => keep[i]);
}
//: Visvalingam and Whyatt: ``r`` reduced a corner at a time (the one whose triangle is least)
//: down to ``least`` corners, the ring kept simple and every point of ``need`` kept inside. The
//: ring at each count on the way: Map(count -> ring).
function kbReduce(r, least, need = []) {
  const steps = new Map();
  let cur = r.slice();
  steps.set(cur.length, cur);
  const okAfter = (next, i) => {
    // (Only the new side can cross another.)
    const n = next.length, a = next[(i - 1 + n) % n], c = next[i % n];
    for (let k = 0; k < n; k += 1) {
      const p = next[k], q = next[(k + 1) % n];
      if (p === a || q === a || p === c || q === c) continue;
      if (kbSegCross(a, c, p, q)) return false;
    }
    return need.every(([x, z]) => kbInRing(x, z, next));
  };
  while (cur.length > Math.max(3, least)) {
    const n = cur.length;
    const order = cur.map((b, i) => {
      const a = cur[(i - 1 + n) % n], c = cur[(i + 1) % n];
      return [Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, i];
    }).sort((p, q) => p[0] - q[0]);
    let done = false;
    for (const [, i] of order) {
      const next = cur.slice(0, i).concat(cur.slice(i + 1));
      if (Math.abs(kbRingArea(next)) < 1e-6 || !okAfter(next, i)) continue;
      cur = next; done = true; break;
    }
    if (!done) break;
    steps.set(cur.length, cur);
  }
  return steps;
}
//: How well ring ``r`` covers grid ``g``'s mask: intersection over union of their cells.
function kbFit(g, r) {
  const mine = new Uint8Array(g.W * g.H);
  kbFill(g, r, mine);
  let both = 0, either = 0;
  for (let i = 0; i < mine.length; i += 1) { if (mine[i] && g.m[i]) both += 1; if (mine[i] || g.m[i]) either += 1; }
  return either ? both / either : 0;
}
//: Whether the chord from corner i to corner j of ``r`` lies inside it.
function kbChordInside(r, i, j) {
  const n = r.length, a = r[i], b = r[j];
  for (let k = 0; k < n; k += 1) {
    const kk = (k + 1) % n;
    if (k === i || kk === i || k === j || kk === j) continue;
    if (kbSegCross(a, b, r[k], r[kk])) return false;
  }
  for (const t of [0.25, 0.5, 0.75]) if (!kbInRing(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r)) return false;
  return true;
}
//: ``r`` cut along one chord into two pieces of at most ``most`` corners, the largest piece as
//: large as it can be; null where none does. Each piece has the chord as a whole side.
function kbSplitTwo(r, most, B = ISLAND_BUILD) {
  const n = r.length;
  let best = null;
  for (let i = 0; i < n; i += 1) for (let j = i + 2; j < n; j += 1) {
    if (i === 0 && j === n - 1) continue;
    const A = r.slice(i, j + 1), C = r.slice(j).concat(r.slice(0, i + 1));
    if (A.length > most || C.length > most) continue;
    if (Math.hypot(r[j][0] - r[i][0], r[j][1] - r[i][1]) < B.shared_side_min_m || !kbChordInside(r, i, j)) continue;
    const aA = Math.abs(kbRingArea(A)), aC = Math.abs(kbRingArea(C));
    if (aA < B.piece_min_m2 || aC < B.piece_min_m2) continue;
    const score = Math.max(aA, aC);
    if (!best || score > best.score) best = { score, pieces: aA >= aC ? [A, C] : [C, A] };
  }
  return best ? best.pieces : null;
}
//: ``r`` as 1-3 pieces of at most ``B.sides_max`` corners: one cut (two pieces), or two (three):
//: the second cut is across one of the first two pieces, so the first cut stays a whole side of
//: one of its halves -- every piece shares a whole side with another. Null where it cannot be.
function kbSplit(r, B = ISLAND_BUILD) {
  const most = B.sides_max;
  if (r.length <= most) return [r];
  const two = kbSplitTwo(r, most, B);
  if (two) return two;
  // Three: a first cut leaving one piece of at most ``most`` and one that two more pieces can make.
  const n = r.length;
  let best = null;
  for (let i = 0; i < n; i += 1) for (let j = i + 2; j < n; j += 1) {
    if (i === 0 && j === n - 1) continue;
    const A = r.slice(i, j + 1), C = r.slice(j).concat(r.slice(0, i + 1));
    const [small, big] = A.length <= C.length ? [A, C] : [C, A];
    if (small.length > most || big.length > 2 * most - 2) continue;
    if (Math.hypot(r[j][0] - r[i][0], r[j][1] - r[i][1]) < B.shared_side_min_m || !kbChordInside(r, i, j)) continue;
    if (Math.abs(kbRingArea(small)) < B.piece_min_m2) continue;
    const rest = kbSplitTwo(big, most, B);
    if (!rest) continue;
    const pieces = [small, ...rest], score = Math.max(...pieces.map((p) => Math.abs(kbRingArea(p))));
    if (!best || score > best.score) best = { score, pieces: pieces.sort((p, q) => Math.abs(kbRingArea(q)) - Math.abs(kbRingArea(p))) };
  }
  return best ? best.pieces : null;
}
//: Whether pieces ``P`` each share a whole side (at least ``min`` m) with another piece.
function kbSharesSides(P, min = ISLAND_BUILD.shared_side_min_m) {
  if (P.length < 2) return true;
  const key = (a, b) => { const s = [a, b].map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).sort(); return s.join("|"); };
  const sides = P.map((r) => new Set(r.map((p, i) => [p, r[(i + 1) % r.length]]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= min).map(([a, b]) => key(a, b))));
  return sides.every((S, i) => sides.some((T, j) => j !== i && [...S].some((k) => T.has(k))));
}
//: The shapes of one island from its outline (``outline``), on its grid (``g``, the mask), keeping
//: every ``need`` point inside: { shapes, fit, sides }.
function kbIslandShapes(outline, g, need = [], B = ISLAND_BUILD) {
  let r = kbThin(outline, B.thin_m);
  if (kbRingArea(r) < 0) r = r.slice().reverse();
  if (!kbRingSimple(r)) r = outline.slice();
  const steps = kbReduce(r, 3, need);
  const counts = [...steps.keys()].sort((a, b) => a - b);
  const fitOf = new Map();
  const fit = (k) => { if (!fitOf.has(k)) fitOf.set(k, kbFit(g, steps.get(k))); return fitOf.get(k); };
  // One shape: the fewest sides, 3 to 9, that fit.
  const ones = counts.filter((k) => k <= B.sides_max);
  let one = ones.find((k) => fit(k) >= B.fit_one);
  if (one === undefined && ones.length) one = ones.reduce((a, b) => (fit(b) > fit(a) ? b : a));
  if (one !== undefined && fit(one) >= B.fit_one) return { shapes: [steps.get(one)], fit: fit(one), sides: one };
  // Two or three, only where they fit clearly better than the one: the fewest corners that fit,
  // or failing that the most a split can take.
  const oneFit = one === undefined ? 0 : fit(one);
  const multi = counts.filter((c) => c > B.sides_max && c <= B.split_sides_max);
  const tries = multi.filter((k) => fit(k) >= B.fit_one);
  if (multi.length && !tries.includes(multi[multi.length - 1])) tries.push(multi[multi.length - 1]);
  for (const k of tries) {
    if (fit(k) < oneFit + B.fit_gain) continue;
    const pieces = kbSplit(steps.get(k), B);
    if (pieces && kbSharesSides(pieces, B.shared_side_min_m)) return { shapes: pieces, fit: fit(k), sides: k };
  }
  if (one !== undefined) return { shapes: [steps.get(one)], fit: oneFit, sides: one };
  return { shapes: [steps.get(counts[0])], fit: fit(counts[0]), sides: counts[0] };
}
//: Islands from their evidence. ``items``: [{ ring, kind }] (kind "ring": an island's own outline;
//: "pole": a light's disc; "pad": a crossing pad's rectangle), each with ``anchor`` for a pole or
//: pad (the ring point its bridge runs to; null for a ring). Rings near each other are one island
//: (closed over gaps under ``join_m``). Returns [{ shapes, outline, fit, sides, area, need }].
function kbIslandsFrom(items, B = ISLAND_BUILD) {
  const rings = items.filter((it) => it.kind === "ring");
  if (!rings.length) return [];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const it of items) for (const [x, z] of it.ring) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
  const rj = Math.max(1, Math.round(B.join_m / 2 / B.cell_m)), ro = Math.max(1, Math.round(B.sliver_m / 2 / B.cell_m));
  const g = kbGrid(box, B.cell_m, rj + ro + 3);
  const { W, H } = g, need = new Uint8Array(W * H), needPts = [];
  for (const it of rings) kbFill(g, it.ring);
  for (const it of items) {
    if (it.kind === "ring") continue;
    const here = new Uint8Array(W * H);
    kbFill(g, it.ring, here);
    if (it.anchor) {
      let cx = 0, cz = 0; for (const [x, z] of it.ring) { cx += x; cz += z; } cx /= it.ring.length; cz /= it.ring.length;
      kbFill(g, kbCapsule([cx, cz], it.anchor, it.kind === "pole" ? 2 * B.pole_clear_m : Math.min(B.pad_w_m, 1.2)), here);
    }
    for (let i = 0; i < here.length; i += 1) if (here[i]) { g.m[i] = 1; need[i] = 1; }
    // (Its points, a little in from its corners, kept inside the shapes.)
    let cx = 0, cz = 0; for (const [x, z] of it.ring) { cx += x; cz += z; } cx /= it.ring.length; cz /= it.ring.length;
    for (const [x, z] of it.ring) needPts.push([cx + (x - cx) * 0.8, cz + (z - cz) * 0.8]);
  }
  // Gaps closed, slivers off (never a pad's or a pole's own ground), holes filled.
  let M = kbShrink(kbGrow(g.m, W, H, rj), W, H, rj);
  for (let i = 0; i < M.length; i += 1) if (g.m[i]) M[i] = 1;
  const opened = kbGrow(kbShrink(M, W, H, ro), W, H, ro);
  for (let i = 0; i < M.length; i += 1) if (M[i] && !opened[i] && !need[i]) M[i] = 0;
  {
    const inv = new Uint8Array(W * H); for (let i = 0; i < M.length; i += 1) inv[i] = M[i] ? 0 : 1;
    for (const list of kbPieces(inv, W, H)) if (!list.some((c) => { const x = c % W, y = (c - x) / W; return x === 0 || y === 0 || x === W - 1 || y === H - 1; })) for (const c of list) M[c] = 1;
  }
  const out = [];
  for (const list of kbPieces(M, W, H)) {
    if (list.length * B.cell_m * B.cell_m < B.min_m2) continue;
    const outline = kbOutline(list, g);
    if (!outline) continue;
    const gi = { ...g, m: new Uint8Array(W * H) };
    for (const c of list) gi.m[c] = 1;
    const mine = needPts.filter(([x, z]) => { const cx = Math.floor((x - g.x0) / g.cell), cy = Math.floor((z - g.z0) / g.cell); return cx >= 0 && cy >= 0 && cx < W && cy < H && gi.m[cy * W + cx] && kbInRing(x, z, outline); });
    const fitted = kbIslandShapes(outline, gi, mine, B);
    out.push({ ...fitted, outline: fitted.shapes.length === 1 ? fitted.shapes[0] : outline, area: list.length * B.cell_m * B.cell_m, need: mine.length });
  }
  return out;
}
//: ---- island shapes end ----

//: ---- centre parking (pure) ----
//: Parking down the middle of a street (docs/135c; the owner at Chestnut and Fillmore, 2026-12-16:
//: "those sharp cuts of sidewalk around the middle-of-the-street parking ... It needs to be smoothed
//: out, and cars need to know how to park in these types of spots"). A thin car park mapped between
//: a street's two halves is a row of stalls along the kerb of the island down the middle. That
//: island was built from the survey's rings (kbBuildIslands), wedges and saw teeth and all; here it
//: is laid again as what it is: a strip of one width along the street, a stall row along its kerb,
//: and at each end of the row an end island as deep as the stalls, its inner side square to the
//: last stall's line, every corner rounded. Frames: u along the strip, v across it (x east, z south).
const CENTRE_PARKING = {
  min_len_m: 30, look_m: 7, centre_share: 0.6, station_m: 0.5, bridge_m: 2.0, run_min_m: 5,
  width_min_m: 0.6, width_max_m: 2.6, corridor_m: 3, own_share: 0.3,
  angle_deg: 45, stall_w_m: 2.7, depth_m: 5.2, end_min_m: 1.2, end_gap_m: 0.25, bulb_inset_m: 0.25,
  fillet_m: 1.0, fillet_in_m: 0.5, arc_steps: 5, edge_step_m: 2, fit_tol_m: 0.25, nose_wider_m: 0.6, nose_max_m: 15,
};
//: The strip's frame from its ring (closed or not): its long axis through the middle, with the
//: ring's extent along it and across it.
function cpFrame(ring) {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  let cx = 0, cz = 0;
  for (const [x, z] of pts) { cx += x; cz += z; }
  cx /= pts.length; cz /= pts.length;
  let sxx = 0, sxz = 0, szz = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2 - cx, mz = (az + bz) / 2 - cz;
    // (Each side by its length, its direction counted: a long thin ring's long sides decide.)
    const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
    sxx += dx * dx * L + mx * mx * L * 1e-3; sxz += dx * dz * L + mx * mz * L * 1e-3; szz += dz * dz * L + mz * mz * L * 1e-3;
  }
  const th = Math.atan2(2 * sxz, sxx - szz) / 2, ux = Math.cos(th), uz = Math.sin(th);
  const F = { ox: cx, oz: cz, ux, uz, nx: -uz, nz: ux };
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of pts) { const [u, v] = cpUV(F, x, z); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return { ...F, u0, u1, v0, v1 };
}
function cpUV(F, x, z) { const dx = x - F.ox, dz = z - F.oz; return [dx * F.ux + dz * F.uz, dx * F.nx + dz * F.nz]; }
function cpXZ(F, u, v) { return [F.ox + F.ux * u + F.nx * v, F.oz + F.uz * u + F.nz * v]; }
//: Where the line across the frame at ``u`` is inside ``ring``: [[v0, v1]...] in order.
function cpCross(F, ring, u) {
  const vs = [];
  for (let i = 0; i < ring.length; i += 1) {
    const [au, av] = cpUV(F, ...ring[i]), [bu, bv] = cpUV(F, ...ring[(i + 1) % ring.length]);
    if ((au <= u) === (bu <= u)) continue;
    vs.push(av + (bv - av) * (u - au) / (bu - au));
  }
  vs.sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < vs.length; k += 2) out.push([vs[k], vs[k + 1]]);
  return out;
}
//: Across the frame at ``u``, the union of ``rings`` within [lo, hi]: the widest piece, or null.
function cpSection(F, rings, u, lo = -Infinity, hi = Infinity) {
  const spans = [];
  for (const r of rings) for (const [a, b] of cpCross(F, r, u)) { const p = Math.max(a, lo), q = Math.min(b, hi); if (q > p) spans.push([p, q]); }
  if (!spans.length) return null;
  spans.sort((a, b) => a[0] - b[0]);
  let best = null, cur = spans[0].slice();
  for (let k = 1; k <= spans.length; k += 1) {
    const s = spans[k];
    if (s && s[0] <= cur[1] + 0.05) { cur[1] = Math.max(cur[1], s[1]); continue; }
    if (!best || cur[1] - cur[0] > best[1] - best[0]) best = cur;
    if (s) cur = s.slice();
  }
  return best;
}
//: The middle value.
function cpMedian(list) { const s = list.slice().sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; }
//: A least-squares polynomial of degree ``deg`` (0..2) through (us, vs): v(u).
function cpPoly(us, vs, deg) {
  const n = us.length;
  if (!n) return () => 0;
  const m = Math.min(deg, n - 1) + 1, mu = us.reduce((a, b) => a + b, 0) / n;
  const A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < n; i += 1) {
    const t = us[i] - mu, p = [1, t, t * t];
    for (let r = 0; r < m; r += 1) { for (let c = 0; c < m; c += 1) A[r][c] += p[r] * p[c]; A[r][m] += p[r] * vs[i]; }
  }
  for (let c = 0; c < m; c += 1) {
    let piv = c; for (let r = c + 1; r < m; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) return cpPoly(us, vs, c - 1 < 0 ? 0 : c - 1);
    for (let r = 0; r < m; r += 1) { if (r === c) continue; const k = A[r][c] / A[c][c]; for (let q = c; q <= m; q += 1) A[r][q] -= k * A[c][q]; }
  }
  const coef = A.map((row, r) => row[m] / row[r]);
  return (u) => { const t = u - mu; return coef[0] + (coef[1] || 0) * t + (coef[2] || 0) * t * t; };
}
//: A robust fit of ``vs`` along ``us``: a line under 40 m, a gentle curve past that, the points
//: furthest out dropped and fitted again (a saw tooth or a wedge on one side does not bend it).
//: { at(u), spread } -- spread: the middle distance of the points kept from it.
function cpRobustFit(us, vs, tol = CENTRE_PARKING.fit_tol_m) {
  const span = us.length ? Math.max(...us) - Math.min(...us) : 0, deg = span < 10 ? 0 : span < 40 ? 1 : 2;
  let keep = us.map((_, i) => i), at;
  // (Begun from the line through the middle points of its first and last thirds, which a wedge in
  // between does not move: a least-squares start leant toward it, and kept it.)
  {
    const order = keep.slice().sort((i, j) => us[i] - us[j]), n3 = Math.max(1, Math.floor(order.length / 3));
    const A = order.slice(0, n3), B = order.slice(-n3), ua = cpMedian(A.map((i) => us[i])), ub = cpMedian(B.map((i) => us[i]));
    const va = cpMedian(A.map((i) => vs[i])), vb = cpMedian(B.map((i) => vs[i]));
    at = ub - ua > 1e-6 && deg > 0 ? (u) => va + (vb - va) * (u - ua) / (ub - ua) : () => cpMedian(vs);
  }
  for (let it = 0; it < 5; it += 1) {
    const res = keep.map((i) => Math.abs(vs[i] - at(us[i]))), cut = Math.max(tol, 2.5 * cpMedian(res));
    const next = us.map((_, i) => i).filter((i) => Math.abs(vs[i] - at(us[i])) <= cut);
    if (next.length < Math.max(3, us.length * 0.4)) break;
    const same = next.length === keep.length && next.every((i, k) => i === keep[k]);
    keep = next; at = cpPoly(keep.map((i) => us[i]), keep.map((i) => vs[i]), deg);
    if (same && it > 0) break;
  }
  return { at, spread: cpMedian(keep.map((i) => Math.abs(vs[i] - at(us[i])))), kept: keep.length / Math.max(1, us.length) };
}
//: The island down the strip, from what is drawn across it at each station (``sections``:
//: [{u, lo, hi}], in order): runs of stations with island, gaps under ``bridge_m`` closed, each as
//: one width along a fitted kerb. ``side``: +1 where the stalls are on the island's high-v side,
//: -1 the low, 0 none. [{ u0, u1, w, kerb(u), far(u), side }] -- kerb: the edge the stalls are
//: along (the middle line where there are none), far: the other.
function cpMedianRuns(sections, side, C = CENTRE_PARKING) {
  const runs = [];
  let cur = null;
  for (const s of sections) {
    if (cur && s.u - cur.last <= C.bridge_m) { cur.list.push(s); cur.last = s.u; continue; }
    if (cur) runs.push(cur);
    cur = { list: [s], last: s.u };
  }
  if (cur) runs.push(cur);
  const out = [];
  for (const run of runs) {
    const L = run.list, u0 = L[0].u, u1 = L[L.length - 1].u;
    if (u1 - u0 < C.run_min_m) continue;
    const us = L.map((s) => s.u), w = Math.max(C.width_min_m, Math.min(C.width_max_m, cpMedian(L.map((s) => s.hi - s.lo))));
    const lo = cpRobustFit(us, L.map((s) => s.lo)), hi = cpRobustFit(us, L.map((s) => s.hi));
    // The steadier edge is the island's; the other is that less (or more) its one width.
    const loRef = lo.spread * (2 - lo.kept) <= hi.spread * (2 - hi.kept);
    const low = loRef ? lo.at : (u) => hi.at(u) - w, high = loRef ? (u) => lo.at(u) + w : hi.at;
    const kerb = side > 0 ? high : side < 0 ? low : (u) => (low(u) + high(u)) / 2, far = side > 0 ? low : side < 0 ? high : low;
    out.push({ u0, u1, w, low, high, kerb, far, side });
  }
  return out;
}
//: A stall row along run ``R``'s kerb, on its side, between u ``a`` and ``b`` (the stalls' corners
//: inside): angled stalls ``angle_deg`` to the kerb, leaning ``lean`` (+1: their heads further on in
//: u -- the traffic beside runs toward +u). ``ok(stall)`` may refuse a stall. Returns the stalls
//: [{ u, corners: [[u, v] x 4: foot, foot, head, head], centre: [u, v], dir: [du, dv] (foot to
//: head, unit) }] in order of u.
function cpStallRow(R, a, b, lean, ok = () => true, C = CENTRE_PARKING) {
  const th = C.angle_deg * Math.PI / 180, D = C.depth_m, P = C.stall_w_m / Math.sin(th), shift = lean * D / Math.tan(th), s = R.side;
  const out = [];
  if (!s) return out;
  const lowShift = Math.min(0, shift), highShift = Math.max(0, shift);
  for (let u = a - lowShift; u + P + highShift <= b + 1e-9; u += P) {
    const kh = (q) => R.kerb(q);
    const corners = [[u, kh(u + D * 0) + s * D], [u + P, kh(u + P) + s * D], [u + P + shift, kh(u + P + shift)], [u + shift, kh(u + shift)]];
    const centre = [u + P / 2 + shift / 2, kh(u + P / 2 + shift / 2) + s * D / 2];
    const len = Math.hypot(shift, D), dir = [shift / len, -s * D / len];
    const stall = { u, corners, centre, dir };
    if (ok(stall)) out.push(stall);
  }
  return out;
}
//: The rows of consecutive stalls in ``stalls`` (one pitch apart).
function cpRows(stalls, C = CENTRE_PARKING) {
  const P = C.stall_w_m / Math.sin(C.angle_deg * Math.PI / 180), rows = [];
  for (const q of stalls) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(q.u - last[last.length - 1].u - P) < 0.05) last.push(q); else rows.push([q]);
  }
  return rows;
}
//: Island run ``R`` as one outline in (u, v): its band from u0 to u1, and at each end of each stall
//: row that comes within ``near`` of the run's end an end island over the stalls' depth, its inner
//: side along the end stall's line ``end_gap_m`` clear of it. Corners rounded (cpFillet).
function cpIslandOutline(R, rows, C = CENTRE_PARKING, near = 8, square = null) {
  const s = R.side || 1, D = C.depth_m - C.bulb_inset_m, step = C.edge_step_m, edge = R.side ? R.kerb : R.high;
  const first = rows.length ? rows[0][0] : null, lastRow = rows.length ? rows[rows.length - 1] : null, last = lastRow ? lastRow[lastRow.length - 1] : null;
  const g = C.end_gap_m;
  // (Each stall's corners: foot a, foot b, head b, head a.)
  // (No end island where the run meets the survey's nose: the nose is the end there -- ``square``.)
  const lowBulb = R.side && first && !square?.low && Math.min(first.corners[0][0], first.corners[3][0]) - R.u0 < near ? first : null;
  const highBulb = R.side && last && !square?.high && R.u1 - Math.max(last.corners[1][0], last.corners[2][0]) < near ? last : null;
  const kerbPts = [], farPts = [];
  const along = (a, b, f, list) => { const n = Math.max(1, Math.ceil(Math.abs(b - a) / step)); for (let k = 0; k <= n; k += 1) { const u = a + (b - a) * k / n; list.push([u, f(u)]); } };
  // The far side, low u to high.
  along(R.u0, R.u1, R.far, farPts);
  // The kerb side, high u to low, with the end islands stepped out over the stalls' depth.
  const out = [...farPts];
  const kerbTo = (u) => [u, edge(u)];
  if (highBulb) {
    const [fb, hb] = [highBulb.corners[1], highBulb.corners[2]];
    // From the run's end across the full depth, back along the foot line, up the stall's line.
    const footU = fb[0] + g, headU = hb[0] + g;
    out.push([R.u1, edge(R.u1) + s * D], [footU, edge(footU) + s * D]);
    out.push(kerbTo(headU));
    along(headU, lowBulb ? lowBulb.corners[3][0] - g : R.u0, edge, kerbPts);
  } else along(R.u1, lowBulb ? lowBulb.corners[3][0] - g : R.u0, edge, kerbPts);
  // (along from high to low: a > b handled by the step sign.)
  out.push(...kerbPts.filter((p, i) => i > 0 || !highBulb));
  if (lowBulb) {
    const [fa] = [lowBulb.corners[0]];
    const footU = fa[0] - g;
    out.push([footU, edge(footU) + s * D], [R.u0, edge(R.u0) + s * D]);
  }
  // (No repeated points.)
  const clean = out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-3);
  if (clean.length > 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 1e-3) clean.pop();
  // (An end that meets the survey's own nose there -- ``square`` {low, high} -- is left square, the
  // two laid edge to edge: rounded, a notch opened between them.)
  const sharp = square && (square.low || square.high) ? ([u]) => (square.low && Math.abs(u - R.u0) < 1e-6) || (square.high && Math.abs(u - R.u1) < 1e-6) : null;
  return cpFillet(clean, C, sharp);
}
//: A nose kept past a run's end, as a clean shape: the hull of the survey's piece (its outline is
//: a traced one, notched), every corner rounded but those on the line it meets the run along
//: (``a``, ``b``: the cuts, u; NaN where the piece ends as the survey drew it).
function cpNose(F, piece, a, b, C = CENTRE_PARKING) {
  const pts = piece.map((p) => [p[0], p[1]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i -= 1) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  if (hull.length < 3) return [];
  const onCut = (p) => { const u = cpUV(F, p[0], p[1])[0]; return Math.abs(u - a) < 0.05 || Math.abs(u - b) < 0.05; };
  return cpFillet(hull, C, onCut);
}
//: ``ring`` (x/z) cut to the slab ``a`` <= u <= ``b`` of frame ``F``: the part of an island beyond a
//: run's end (its nose at a crossing), kept as the survey drew it. Empty when nothing is left.
function cpClipU(F, ring, a, b) {
  const clip = (pts, keep, cut) => {
    const out = [];
    for (let i = 0; i < pts.length; i += 1) {
      const P = pts[i], Q = pts[(i + 1) % pts.length], kp = keep(P), kq = keep(Q);
      if (kp) out.push(P);
      if (kp !== kq) out.push(cut(P, Q));
    }
    return out;
  };
  const uOf = (p) => cpUV(F, p[0], p[1])[0];
  const at = (u0) => (P, Q) => { const up = uOf(P), uq = uOf(Q), t = (u0 - up) / (uq - up || 1e-9); return [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]; };
  let r = clip(ring, (p) => uOf(p) >= a - 1e-9, at(a));
  if (r.length > 2) r = clip(r, (p) => uOf(p) <= b + 1e-9, at(b));
  return r.length > 2 ? r : [];
}
//: A ring (u, v) with each corner rounded: a convex corner by ``fillet_m``, a concave one by
//: ``fillet_in_m``, either no more than a little under half its shorter side allows.
function cpFillet(ring, C = CENTRE_PARKING, sharp = null) {
  const n = ring.length, out = [];
  let area = 0;
  for (let i = 0; i < n; i += 1) { const p = ring[i], q = ring[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const ccw = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i += 1) {
    const P = ring[i], A = ring[(i - 1 + n) % n], B = ring[(i + 1) % n];
    const l1 = Math.hypot(P[0] - A[0], P[1] - A[1]), l2 = Math.hypot(B[0] - P[0], B[1] - P[1]);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const d1 = [(P[0] - A[0]) / l1, (P[1] - A[1]) / l1], d2 = [(B[0] - P[0]) / l2, (B[1] - P[1]) / l2];
    const cross = d1[0] * d2[1] - d1[1] * d2[0], dot = d1[0] * d2[0] + d1[1] * d2[1], phi = Math.atan2(Math.abs(cross), dot);
    if (phi < 0.12 || (sharp && sharp(P))) { out.push(P); continue; }
    const convex = cross * ccw > 0, want = convex ? C.fillet_m : C.fillet_in_m;
    let t = want * Math.tan(phi / 2);
    t = Math.min(t, 0.45 * Math.min(l1, l2));
    const r = t / Math.tan(phi / 2);
    if (!(r > 0.02)) { out.push(P); continue; }
    const a = [P[0] - d1[0] * t, P[1] - d1[1] * t];
    // The centre: from a, square to d1, toward the turn.
    const turn = cross > 0 ? 1 : -1, c = [a[0] - d1[1] * r * turn, a[1] + d1[0] * r * turn];
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), sweep = turn * phi, m = C.arc_steps;
    for (let k = 0; k <= m; k += 1) { const ang = a0 + sweep * k / m; out.push([c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)]); }
  }
  return out;
}
//: ---- centre parking end ----


//: The evidence of the region's islands, in page x/z: [{ id, ring, source, poles: [[x, z]],
//: pads: [{ corners, at }] }] -- each ring of the islands file and each closed mapped divider,
//: with the lights and signals standing on or by it and the crossings landing on it.
async function kbIslandEvidence(B = ISLAND_BUILD) {
  const toXZ = ([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; };
  const boxOf = (r) => { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } return b; };
  const cands = [];
  if (ORTHO_ISLANDS?.schema === "kerbside.islands/1") {
    for (const island of ORTHO_ISLANDS.islands || []) {
      if (!Array.isArray(island.p) || island.p.length < 4 || island.rejected_by) continue;
      const ring = island.p.map(toXZ);
      if (Math.abs(kbRingArea(ring)) > B.area_max_m2) continue;
      cands.push({ id: `survey:${(island.lines || []).join("+") || cands.length}`, ring, kept: surveyedIslandKept(island), source: island.basis, lines: island.lines || [] });
    }
  }
  for (const way of DATA.ways || []) {
    if (way.kind !== "divider" || !way.points || way.points.length < 4) continue;
    const ring = typeof dividerIslandRing === "function" ? dividerIslandRing(way) : null;
    if (!ring || ring.length < 3 || Math.abs(kbRingArea(ring)) < B.min_m2 || Math.abs(kbRingArea(ring)) > B.area_max_m2) continue;
    if (typeof dividerFootprintIsRoadborne === "function" && !dividerFootprintIsRoadborne(way)) continue;
    cands.push({ id: `divider:${way.osm_id ?? cands.length}`, ring, kept: true, source: "osm_divider", lines: [] });
  }
  for (const c of cands) { c.box = boxOf(c.ring); c.poles = []; c.pads = []; }
  const near = (x, z, reach) => cands.filter((c) => x >= c.box[0] - reach && x <= c.box[2] + reach && z >= c.box[1] - reach && z <= c.box[3] + reach);
  const onRoad = (x, z) => insideCarriageway(x, z, 0.3) || (typeof insideJunctionBox === "function" && insideJunctionBox(x, z));
  // The city's lights and signals (sf-corridor-furniture.json).
  let furniture = null;
  try { furniture = typeof streetFurnitureOnce === "function" ? await streetFurnitureOnce() : null; } catch { furniture = null; }
  const official = furniture?.geometry_based || {};
  for (const item of (official.street_lights || []).concat(official.traffic_signals || [])) {
    if (!item?.p || item.p.length < 2) continue;
    const [x, z] = toXZ(item.p);
    for (const c of near(x, z, B.pole_reach_m)) {
      const inside = kbInRing(x, z, c.ring);
      if (inside || (kbRingDist(x, z, c.ring) <= B.pole_reach_m && onRoad(x, z))) c.poles.push([x, z]);
    }
  }
  // The city's sign posts too (the owner, 2026-12-04: "signage poles are still on the street"):
  // a post the inventory puts in the roadway within reach of an island stands on it, and the
  // island grows on that side to hold it -- as a light's does. Off a sharp nose the island is not
  // drawn out to a spike: the post is moved onto the nose instead (kbOffNose, KB_POLE_MOVES).
  // (Street-name blades and ALL WAY plaques are not drawn where the inventory has them.)
  for (const item of official.street_signs || []) {
    if (!item?.p || item.p.length < 2) continue;
    const category = String((item.tags || {}).SIGN_CATEGORY || "").toUpperCase();
    if (item.sign_kind === "all_way" || category === "ALL WAY" || category === "STREET NAME") continue;
    // (Nor a sign that is not standing: module 20 signRecordStands.)
    if (typeof signRecordStands === "function" && !signRecordStands(item)) continue;
    const [x, z] = toXZ(item.p);
    for (const c of near(x, z, B.pole_reach_m)) {
      if (kbInRing(x, z, c.ring)) { c.poles.push([x, z]); continue; }
      if (kbRingDist(x, z, c.ring) > B.pole_reach_m || !onRoad(x, z)) continue;
      const moved = kbOffNose(x, z, c.ring, B);
      if (moved) { KB_POLE_MOVES.set(kbPoleKey(x, z), moved); kbIslandStats.polesMoved += 1; }
      c.poles.push(moved || [x, z]);
      kbIslandStats.signPoles += 1;
    }
  }
  // The crossings landing on each: through it, a pad each side; ending short of it, a pad at the end.
  for (const way of DATA.ways || []) {
    if (way.kind !== "crossing" || !way.points || way.points.length < 2) continue;
    const pts = way.points.map(toXZ);
    const b = boxOf(pts);
    // (As far as module 09 looks ahead of a crossing's end for an island: 6 m.)
    const reach = Math.max(B.pad_reach_m, 6.25);
    const cs = cands.filter((c) => !(b[0] > c.box[2] + reach || b[2] < c.box[0] - reach || b[1] > c.box[3] + reach || b[3] < c.box[1] - reach));
    if (!cs.length) continue;
    const padAt = (c, px, pz, ix, iz, width = B.pad_w_m) => {
      // A pad from the kerb at (px, pz), in along (ix, iz) (out of the crossing, onto the island).
      const ax = -iz, az = ix, s = B.pad_setback_m, d = B.pad_depth_m, w = width / 2;
      const corners = [[px + ix * s - ax * w, pz + iz * s - az * w], [px + ix * s + ax * w, pz + iz * s + az * w],
        [px + ix * (s + d) + ax * w, pz + iz * (s + d) + az * w], [px + ix * (s + d) - ax * w, pz + iz * (s + d) - az * w]];
      c.pads.push({ corners, at: [px, pz], into: [ix, iz] });
    };
    for (const c of cs) {
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1], q = pts[i], L = Math.hypot(q[0] - a[0], q[1] - a[1]);
        if (!(L > 0.2)) continue;
        const ux = (q[0] - a[0]) / L, uz = (q[1] - a[1]) / L;
        for (let k = 0; k < c.ring.length; k += 1) {
          const e0 = c.ring[k], e1 = c.ring[(k + 1) % c.ring.length];
          if (!kbSegCross(a, q, e0, e1)) continue;
          // Where the crossing's line meets this kerb.
          const ex = e1[0] - e0[0], ez = e1[1] - e0[1], den = ux * ez - uz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((e0[0] - a[0]) * ez - (e0[1] - a[1]) * ex) / den, px = a[0] + ux * t, pz = a[1] + uz * t;
          const into = kbInRing(px + ux * 0.3, pz + uz * 0.3, c.ring) ? 1 : -1;
          padAt(c, px, pz, ux * into, uz * into);
        }
      }
      // The pad module 09 lays at a crossing's end that lands on the island (tactilePadCorners,
      // padOnSurveyedIsland: the island within 2 m of the end, or ahead of it along the crossing
      // within 6 m): from the end, on along the crossing a quarter metre at a time until it is
      // wholly on the island -- found here on the evidence ring, so the island keeps it whole.
      for (const [end, prev] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
        const L = Math.hypot(end[0] - prev[0], end[1] - prev[1]);
        if (!(L > 0.3)) continue;
        const ux = (end[0] - prev[0]) / L, uz = (end[1] - prev[1]) / L;
        const lands = KB_PAD_NEAR.some(([dx, dz]) => kbInRing(end[0] + dx, end[1] + dz, c.ring))
          || Array.from({ length: 16 }, (_, k) => 2.25 + k * 0.25).some((d) => kbInRing(end[0] + ux * d, end[1] + uz * d, c.ring));
        if (lands) {
          // (As module 09 tries them: wholly on, full width then narrowed; then within 0.2 m.)
          let fitted = false;
          for (const slack of [0, 0.2]) for (const width of [B.pad_w_m, B.pad_w_min_m]) for (let k = 0; k < 16 && !fitted; k += 1) {
            const px = end[0] + ux * k * 0.25, pz = end[1] + uz * k * 0.25, before = c.pads.length;
            padAt(c, px, pz, ux, uz, width);
            if (c.pads[before].corners.every(([x, z]) => kbInRing(x, z, c.ring) || (slack > 0 && kbRingDist(x, z, c.ring) <= slack))) fitted = true;
            else c.pads.pop();
          }
          if (fitted) continue;
        }
        if (kbInRing(end[0], end[1], c.ring)) { padAt(c, end[0], end[1], ux, uz); continue; }
        let hit = null;
        for (let t = 0.1; t <= B.pad_reach_m + 1e-6; t += 0.1) if (kbInRing(end[0] + ux * t, end[1] + uz * t, c.ring)) { hit = t; break; }
        if (hit === null || !onRoad(end[0], end[1])) continue;
        padAt(c, end[0], end[1], ux, uz);
      }
    }
  }
  return cands;
}
//: Where module 09 looks for an island round a crossing's end (padOnSurveyedIsland).
const KB_PAD_NEAR = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1.2, 1.2], [-1.2, 1.2], [1.2, -1.2], [-1.2, -1.2]];
//: The region's islands, decided once: [{ id, shapes: [ring...], outline, box, source, poles,
//: pads, fit, sides }]. (``?islands=raw`` draws the evidence rings as given, for comparing.)
const ISLAND_RAW = /[?&]islands=raw\b/.test(globalThis.location?.search || "");
const kbIslandStats = { signPoles: 0, polesMoved: 0, evidence: 0, kept: 0, unconfirmedKept: 0, unconfirmedLeft: 0, islands: 0, shapes: 0, sidesMost: 0, split: 0, poles: 0, pads: 0, fitLow: 0 };
//: A long island's outline with the parts of it that lie in a junction's box taken out
//: (docs/110). The survey draws some medians as one outline straight across a cross street
//: (Fillmore's, lines 9184 and 9185, across Bay Street): the photograph has two medians there,
//: each ending in a nose at its crosswalk, and open roadway between. The outline is walked along
//: its length; where its middle is in a junction's box for ``JUNCTION_CUT.least_m`` or more it is
//: cut square across at the box's edges and the part in the box dropped. ``inBox(x, z)``. Returns
//: the pieces (the outline itself where nothing is cut).
const JUNCTION_CUT = { step_m: 0.5, least_m: 3.0, piece_m: 2.5, long: 3.0 };
function kbRingOutOfJunctions(ring, inBox, J = JUNCTION_CUT) {
  if (!ring || ring.length < 3 || typeof inBox !== "function") return [ring];
  // Its length: the way between its two furthest corners.
  let far = 0, ua = ring[0], ub = ring[1];
  for (let i = 0; i < ring.length; i += 1) for (let j = i + 1; j < ring.length; j += 1) { const d = Math.hypot(ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]); if (d > far) { far = d; ua = ring[i]; ub = ring[j]; } }
  if (far < J.least_m + 2 * J.piece_m) return [ring];
  const ux = (ub[0] - ua[0]) / far, uz = (ub[1] - ua[1]) / far;
  const ts = ring.map(([x, z]) => (x - ua[0]) * ux + (z - ua[1]) * uz), vs = ring.map(([x, z]) => -(x - ua[0]) * uz + (z - ua[1]) * ux);
  const width = Math.max(...vs) - Math.min(...vs);
  if (far < width * J.long) return [ring];
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  // Its middle at a length along it: half way between where a line across it enters and leaves.
  const midAt = (t) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < ring.length; i += 1) {
      const j = (i + 1) % ring.length, a = ts[i], b = ts[j];
      if ((a - t) * (b - t) > 0 || a === b) continue;
      const v = vs[i] + (vs[j] - vs[i]) * (t - a) / (b - a);
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    return lo <= hi ? (lo + hi) / 2 : null;
  };
  const cuts = [];
  let from = null;
  for (let t = t0 + J.step_m / 2; t <= t1 + J.step_m; t += J.step_m) {
    const v = t < t1 ? midAt(t) : null;
    const inside = v !== null && inBox(ua[0] + ux * t - uz * v, ua[1] + uz * t + ux * v);
    if (inside && from === null) from = t - J.step_m / 2;
    if (!inside && from !== null) { if (t - J.step_m / 2 - from >= J.least_m) cuts.push([from, t - J.step_m / 2]); from = null; }
  }
  if (!cuts.length) return [ring];
  // What is left between the cuts, each clipped square across at its two ends.
  const clip = (poly, at, keepAbove) => {
    const out = [];
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const sa = ((a[0] - ua[0]) * ux + (a[1] - ua[1]) * uz - at) * (keepAbove ? 1 : -1), sb = ((b[0] - ua[0]) * ux + (b[1] - ua[1]) * uz - at) * (keepAbove ? 1 : -1);
      if (sa >= 0) out.push(a);
      if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) { const k = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
    }
    return out;
  };
  const pieces = [];
  let start = t0;
  for (const [a, b] of cuts.concat([[t1, t1]])) {
    if (a - start >= J.piece_m) { const piece = clip(clip(ring, start, true), a, false); if (piece.length >= 3) pieces.push(piece); }
    start = b;
  }
  return pieces;
}
async function kbBuildIslands(B = ISLAND_BUILD) {
  const cands = await kbIslandEvidence(B);
  kbIslandStats.evidence = cands.length;
  // (Every ring the evidence gave, kept or not, as it was given: where an island was said to be.)
  KB_ISLAND_EVIDENCE_RINGS = cands.filter((c) => Array.isArray(c.ring) && c.ring.length > 2).map((c) => c.ring);
  const used = cands.filter((c) => {
    if (c.kept) return true;
    // An unconfirmed survey ring stands where a light, a signal or a crossing is on it.
    const ok = c.poles.length > 0 || c.pads.length > 0;
    kbIslandStats[ok ? "unconfirmedKept" : "unconfirmedLeft"] += 1;
    return ok;
  });
  kbIslandStats.kept = used.length;
  // A survey outline drawn across a cross street: its parts in the junction's box are roadway.
  // Each piece left keeps the lights and pads that stand on it or by it.
  if (typeof insideJunctionBox === "function") for (let i = used.length - 1; i >= 0; i -= 1) {
    const c = used[i];
    if (!String(c.id).startsWith("survey:")) continue;
    const pieces = kbRingOutOfJunctions(c.ring, insideJunctionBox);
    if (pieces.length === 1 && pieces[0] === c.ring) continue;
    kbIslandStats.junctionCut = (kbIslandStats.junctionCut || 0) + 1;
    const boxOf = (r) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } return b; };
    const parts = pieces.map((ring, k) => ({ ...c, id: `${c.id}/${k}`, ring, box: boxOf(ring), poles: [], pads: [] }));
    const nearest = (x, z) => { let best = null, d = B.pole_reach_m; for (const part of parts) { const q = kbInRing(x, z, part.ring) ? 0 : kbRingDist(x, z, part.ring); if (q <= d) { d = q; best = part; } } return best; };
    for (const pole of c.poles) nearest(pole[0], pole[1])?.poles.push(pole);
    for (const pad of c.pads) nearest(pad.at[0], pad.at[1])?.pads.push(pad);
    used.splice(i, 1, ...parts);
  }
  // Evidence near each other is one island's (union-find on their boxes, within join_m).
  const parent = used.map((_, i) => i), find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < used.length; i += 1) for (let j = i + 1; j < used.length; j += 1) {
    const A = used[i].box, C = used[j].box, r = B.join_m;
    if (A[0] - C[2] > r || C[0] - A[2] > r || A[1] - C[3] > r || C[1] - A[3] > r) continue;
    parent[find(i)] = find(j);
  }
  const groups = new Map();
  used.forEach((c, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
  const out = [];
  for (const group of groups.values()) {
    if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();
    const items = [];
    for (const c of group) {
      items.push({ kind: "ring", ring: c.ring });
      for (const [x, z] of c.poles) {
        const r = B.pole_clear_m, disc = Array.from({ length: 8 }, (_, k) => [x + Math.cos(k * Math.PI / 4) * r, z + Math.sin(k * Math.PI / 4) * r]);
        items.push({ kind: "pole", ring: disc, anchor: kbInRing(x, z, c.ring) ? null : kbRingNearest(x, z, c.ring) });
      }
      for (const p of c.pads) items.push({ kind: "pad", ring: p.corners, anchor: kbInRing(p.at[0] + p.into[0] * 0.5, p.at[1] + p.into[1] * 0.5, c.ring) ? null : kbRingNearest(p.at[0], p.at[1], c.ring) });
    }
    const made = ISLAND_RAW ? group.map((c) => ({ shapes: [c.ring], outline: c.ring, fit: 1, sides: c.ring.length, need: 0 })) : kbIslandsFrom(items, B);
    for (const isl of made) {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const s of isl.shapes) for (const [x, z] of s) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
      const on = (x, z) => isl.shapes.some((s) => kbInRing(x, z, s));
      const poles = group.flatMap((c) => c.poles).filter(([x, z]) => on(x, z));
      const pads = group.flatMap((c) => c.pads).filter((p) => p.corners.every(([x, z]) => on(x, z)));
      out.push({ id: group.map((c) => c.id).join(","), shapes: isl.shapes, outline: isl.outline, box, source: [...new Set(group.map((c) => c.source))].join("+"), poles, pads, fit: +isl.fit.toFixed(3), sides: isl.shapes.map((s) => s.length) });
      kbIslandStats.islands += 1; kbIslandStats.shapes += isl.shapes.length; kbIslandStats.poles += poles.length; kbIslandStats.pads += pads.length;
      kbIslandStats.sidesMost = Math.max(kbIslandStats.sidesMost, ...isl.shapes.map((s) => s.length));
      if (isl.shapes.length > 1) kbIslandStats.split += 1;
      if (isl.fit < B.fit_one) kbIslandStats.fitLow += 1;
    }
  }
  return out;
}
//: The centre parking strips found (kbCentreParking, docs/135c), by their car park's way:
//: { stalls: [{x, z, yaw, angled, centre, tx, tz, side}], stripes, bands: [[x, z]...], runs }.
//: Module 14 addParkingLot lays a strip's stalls from here; the living city's lanes keep off its
//: bands (module 29 parkingBands).
var CENTRE_PARKING_STRIPS = new Map();
var centreParkingStats = { lots: 0, strips: 0, shapesIn: 0, islandsOut: 0, runs: 0, stalls: 0, endIslands: 0, refused: {} };
const CENTRE_PARKING_OFF = /[?&]centreparking=off\b/.test(globalThis.location?.search || "") || globalThis.__kerbsideCentreParking1217 === false;
function kbCentreParking(islands, C = CENTRE_PARKING) {
  if (CENTRE_PARKING_OFF || !Array.isArray(islands)) return islands;
  const toXZ = ([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; };
  const refuse = (why) => { centreParkingStats.refused[why] = (centreParkingStats.refused[why] || 0) + 1; };
  const road = (x, z, slack = 0) => insideCarriageway(x, z, slack);
  const shapeBox = (r) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } return b; };
  const taken = new Set();
  let out = islands.slice();
  for (const way of DATA.ways || []) {
    if (way.kind !== "parking_lot" || !way.points || way.points.length < 4) continue;
    const ring = way.points.map(toXZ);
    const closed = ring.length > 1 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.01 ? ring : [...ring, ring[0]];
    if (typeof parkingStripWidth !== "function" || !(parkingStripWidth(closed) <= PARKING_STRIP_MAX_M)) continue;
    const open = closed.slice(0, -1), F = cpFrame(open);
    if (F.u1 - F.u0 < C.min_len_m) continue;
    centreParkingStats.lots += 1;
    // Down the middle of a street: roadway out from both its long sides (before any building)
    // at most stations along it.
    const lotAt = (u) => { const sec = cpCross(F, open, Math.min(F.u1 - 0.05, Math.max(F.u0 + 0.05, u))); return sec.length ? [sec[0][0], sec[sec.length - 1][1]] : null; };
    let n = 0, both = 0;
    for (let u = F.u0 + (F.u1 - F.u0) * 0.1; u <= F.u1 - (F.u1 - F.u0) * 0.1; u += 4) {
      const span = lotAt(u);
      if (!span) continue;
      n += 1;
      const roadOut = (v0, dir) => { for (let t = 0.5; t <= C.look_m; t += 0.5) { const [x, z] = cpXZ(F, u, v0 + dir * t); if (buildingAt(x, z)) return false; if (road(x, z)) return true; } return false; };
      if (roadOut(span[0], -1) && roadOut(span[1], 1)) both += 1;
    }
    if (!n || both / n < C.centre_share) { refuse("not_centre"); continue; }
    // The island down it: the shapes built that lie mostly in its corridor.
    const corridor = (u) => { const s = lotAt(u); return s ? [s[0] - C.corridor_m, s[1] + C.corridor_m] : null; };
    const inCorridor = (x, z) => { const [u, v] = cpUV(F, x, z); if (u < F.u0 - 2 || u > F.u1 + 2) return false; const c = corridor(u); return Boolean(c && v >= c[0] && v <= c[1]); };
    const mine = [];
    for (const isl of out) for (const s of isl.shapes) {
      if (taken.has(s)) continue;
      const b = shapeBox(s);
      if (b[2] < Math.min(...open.map((p) => p[0])) - 10 || b[0] > Math.max(...open.map((p) => p[0])) + 10 || b[3] < Math.min(...open.map((p) => p[1])) - 10 || b[1] > Math.max(...open.map((p) => p[1])) + 10) continue;
      let all = 0, inside = 0;
      for (let x = b[0] + 0.25; x < b[2]; x += 0.5) for (let z = b[1] + 0.25; z < b[3]; z += 0.5) if (kbInRing(x, z, s)) { all += 1; if (inCorridor(x, z)) inside += 1; }
      if (all && inside / all >= C.own_share) mine.push({ isl, s });
    }
    if (!mine.length) { refuse("no_island"); continue; }
    const shapes = mine.map((m) => m.s);
    // What is drawn across it, station by station, within the corridor.
    const sections = [];
    for (let u = F.u0 - 10; u <= F.u1 + 10; u += C.station_m) {
      const c = corridor(u);
      if (!c) continue;
      const sec = cpSection(F, shapes, u, c[0], c[1]);
      if (sec && sec[1] - sec[0] > 0.2) sections.push({ u, lo: sec[0], hi: sec[1] });
    }
    // Which side of the island the stalls are: the side the car park reaches out over by a stall's
    // room, with traffic beyond it.
    const room = (u, lo, hi, s) => { const span = lotAt(u); if (!span) return false; return s > 0 ? span[1] - hi >= 2.5 : lo - span[0] >= 2.5; };
    let hiRoom = 0, loRoom = 0;
    for (const q of sections) { if (room(q.u, q.lo, q.hi, 1)) hiRoom += 1; if (room(q.u, q.lo, q.hi, -1)) loRoom += 1; }
    const side = Math.max(hiRoom, loRoom) >= sections.length * 0.3 ? (hiRoom >= loRoom ? 1 : -1) : 0;
    const runs = cpMedianRuns(sections, side, C);
    if (!runs.length) { refuse("no_run"); continue; }
    // The traffic beside the stalls: the one-way's way, or (two-way) the way that keeps the strip
    // on its left. lean +1: it runs toward +u.
    let lean = side || 1;
    if (side) {
      const R0 = runs.reduce((a, b) => (b.u1 - b.u0 > a.u1 - a.u0 ? b : a)), um = (R0.u0 + R0.u1) / 2;
      const [sx, sz] = cpXZ(F, um, R0.kerb(um) + side * (C.depth_m + 1.6));
      const lane = typeof carriagewaySourceAt === "function" ? carriagewaySourceAt(sx, sz, 0.5) : null;
      const dir = lane && typeof travelAlong === "function" ? travelAlong(lane.source, sx, sz) : null;
      if (dir) lean = dir[0] * F.ux + dir[1] * F.uz >= 0 ? 1 : -1;
    }
    const others = out.flatMap((i) => i.shapes).filter((s) => !shapes.includes(s));
    const onOther = (x, z) => others.some((s) => kbInRing(x, z, s));
    // The survey's island beyond the runs -- its noses at the crossings, wider than a median, with
    // the lights and the racks on them -- kept as drawn, each an island of its own; a run's end
    // that meets one is left square.
    const noses = [];
    if (globalThis.__kerbsideCentreNoses1217 !== false) {
      // (A nose: from a run's end inward, as long as the island drawn there is wider than the run
      // by more than ``nose_wider_m`` -- the refuge at a crossing -- and no further than
      // ``nose_max_m``. A wedge out into the stalls in the middle of a block is not one.)
      for (const R of runs) {
        const inRun = sections.filter((q) => q.u >= R.u0 - 1e-6 && q.u <= R.u1 + 1e-6), wide = (q) => q.hi - q.lo > R.w + C.nose_wider_m;
        let lo = R.u0, hi = R.u1;
        for (const q of inRun) { if (q.u - R.u0 > C.nose_max_m || !wide(q)) break; lo = q.u + C.station_m / 2; }
        for (let k = inRun.length - 1; k >= 0; k -= 1) { const q = inRun[k]; if (R.u1 - q.u > C.nose_max_m || !wide(q)) break; hi = q.u - C.station_m / 2; }
        if (hi - lo > C.min_len_m / 3) { R.u0 = lo; R.u1 = hi; }
      }
      const cover = runs.map((R) => [R.u0, R.u1]).sort((p, q) => p[0] - q[0]);
      for (const sh of shapes) {
        const us = sh.map(([x, z]) => cpUV(F, x, z)[0]), su0 = Math.min(...us), su1 = Math.max(...us);
        let from = su0;
        for (const [a, b] of [...cover, [Infinity, Infinity]]) {
          const to = Math.min(a, su1);
          if (to - from > 0.3) {
            // (Square only along a cut -- where a run goes on -- not at the survey's own tip.)
            const clipped = cpClipU(F, sh, from, to), piece = clipped.length > 2 ? cpNose(F, clipped, from > su0 + 1e-6 ? from : NaN, to < su1 - 1e-6 ? to : NaN, C) : [];
            if (piece.length > 2 && Math.abs(kbRingArea(piece)) >= 1 && kbRingSimple(piece)) noses.push({ ring: kbRingArea(piece) < 0 ? piece.reverse() : piece, a: from, b: to });
          }
          from = Math.max(from, b);
          if (from >= su1) break;
        }
      }
    }
    centreParkingStats.noses = (centreParkingStats.noses || 0) + noses.length;
    const rings = [], stalls = [], stripes = [], bands = [];
    for (const R of runs) {
      const ok = (q) => {
        const W = q.corners.map(([u, v]) => cpXZ(F, u, v)), Cn = cpXZ(F, ...q.centre);
        if (typeof stallOverCrossingOrJunction === "function" && stallOverCrossingOrJunction(W, Cn)) { refuse("stall_crossing"); return false; }
        if ([...W, Cn].some(([x, z]) => onOther(x, z) || buildingAt(x, z) || (pavementTopAt(x, z) || 0) > 0.1)) { refuse("stall_ground"); return false; }
        // Traffic beyond its foot: it is entered from a lane.
        const fu = (q.corners[0][0] + q.corners[1][0]) / 2, [fx, fz] = cpXZ(F, fu, R.kerb(fu) + R.side * (C.depth_m + 1.2));
        if (!road(fx, fz, -0.5)) { refuse("stall_no_lane"); return false; }
        // Its head on the car park (or the island's own kerb).
        const hu = (q.corners[2][0] + q.corners[3][0]) / 2, [hx, hz] = cpXZ(F, hu, R.kerb(hu) + R.side * 0.4);
        if (!kbInRing(hx, hz, open) && kbRingDist(hx, hz, open) > 0.8) { refuse("stall_off_lot"); return false; }
        return true;
      };
      const row = R.side ? cpStallRow(R, R.u0 + C.end_min_m, R.u1 - C.end_min_m, lean, ok, C) : [];
      const rows = cpRows(row, C);
      const square = { low: noses.some((n) => Math.abs(n.b - R.u0) < 1e-6), high: noses.some((n) => Math.abs(n.a - R.u1) < 1e-6) };
      let ring = cpIslandOutline(R, rows, C, 8, square).map(([u, v]) => cpXZ(F, u, v));
      if (kbRingArea(ring) < 0) ring = ring.reverse();
      if (ring.length < 3 || !kbRingSimple(ring)) { refuse("outline"); continue; }
      rings.push(ring);
      centreParkingStats.runs += 1;
      for (const r of rows) {
        const first = r[0], last = r[r.length - 1];
        if (Math.min(first.corners[0][0], first.corners[3][0]) - R.u0 < 8) centreParkingStats.endIslands += 1;
        if (R.u1 - Math.max(last.corners[1][0], last.corners[2][0]) < 8) centreParkingStats.endIslands += 1;
        bands.push([first.corners[3], first.corners[0], last.corners[1], last.corners[2]].map(([u, v]) => cpXZ(F, u, v)));
        r.forEach((q, k) => {
          const W = q.corners.map(([u, v]) => cpXZ(F, u, v));
          stripes.push([...W[0], ...W[3]]);
          if (k === r.length - 1) stripes.push([...W[1], ...W[2]]);
          const [cx, cz] = cpXZ(F, ...q.centre), fx = F.ux * q.dir[0] + F.nx * q.dir[1], fz = F.uz * q.dir[0] + F.nz * q.dir[1];
          stalls.push({ x: cx, z: cz, yaw: Math.atan2(-fx, -fz), angled: true, centre: true, tx: F.ux * lean, tz: F.uz * lean, depth: C.depth_m });
        });
      }
    }
    if (!rings.length) continue;
    // The island's shapes laid again: the strip's own replaced by its runs, each an island of its own.
    for (const s of shapes) taken.add(s);
    const from = mine[0].isl, next = [];
    for (const isl of out) {
      const keep = isl.shapes.filter((s) => !shapes.includes(s));
      if (keep.length === isl.shapes.length) { next.push(isl); continue; }
      centreParkingStats.shapesIn += isl.shapes.length - keep.length;
      if (!keep.length) { centreParkingStats.islandsOut += 1; continue; }
      if (keep.length === 1) { next.push({ ...isl, shapes: keep, outline: keep[0], box: shapeBox(keep[0]), sides: [keep[0].length] }); continue; }
      // (Each piece left an island of its own, its outline its shape: the old outline still drew
      // the strip's wedge -- the kerb grid, the skirts and the joined shape went by it, and the
      // ground under the road showed through where it had been. docs/135c.)
      const owner = (x, z) => {
        let best = 0, bd = Infinity;
        keep.forEach((ring, j) => { if (bd > 0 && kbInRing(x, z, ring)) { best = j; bd = 0; return; }
          const b = shapeBox(ring), d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3])); if (d < bd) { bd = d; best = j; } });
        return best;
      };
      keep.forEach((ring, j) => next.push({ ...isl, id: `${isl.id}~${j}`, shapes: [ring], outline: ring, box: shapeBox(ring), sides: [ring.length],
        poles: (isl.poles || []).filter(([x, z]) => owner(x, z) === j),
        pads: (isl.pads || []).filter((pad) => owner(pad.corners.reduce((a, c) => a + c[0], 0) / pad.corners.length, pad.corners.reduce((a, c) => a + c[1], 0) / pad.corners.length) === j) }));
    }
    // (Each pole to the piece it is on, or the nearest: a light by the old kerb is moved onto an
    // island laid by the transfer, docs/135a, not lost. A crossing's pad to the piece it lies on.)
    const pieces = [...rings.map((ring, k) => ({ ring, id: `${from.id}~centre${k}`, centre: true })), ...noses.map((n, k) => ({ ring: n.ring, id: `${from.id}~nose${k}`, centre: false }))];
    const pieceOf = (x, z) => {
      let best = 0, bd = Infinity;
      pieces.forEach((pc, j) => { const d = kbInRing(x, z, pc.ring) ? 0 : kbRingDist(x, z, pc.ring); if (d < bd) { bd = d; best = j; } });
      return best;
    };
    const poles = [...new Set(mine.flatMap((m) => m.isl.poles || []))], pads = [...new Set(mine.flatMap((m) => m.isl.pads || []))];
    pieces.forEach((pc, j) => {
      next.push({ id: pc.id, shapes: [pc.ring], outline: pc.ring, box: shapeBox(pc.ring), source: `${from.source}+centre_parking`, centreParking: pc.centre,
        poles: poles.filter(([x, z]) => pieceOf(x, z) === j),
        pads: pads.filter((p) => p.corners.every(([x, z]) => kbInRing(x, z, pc.ring))), fit: 1, sides: [pc.ring.length] });
    });
    out = next;
    CENTRE_PARKING_STRIPS.set(way, { stalls, stripes, bands, rings, lean, side, frame: F, lot: open });
    centreParkingStats.strips += 1;
    centreParkingStats.stalls += stalls.length;
  }
  return out;
}
var KB_ISLAND_EVIDENCE_RINGS = [];
//: Two islands side by side in one road at a junction -- less than a lane apart, road between
//: them, their long sides alongside each other -- are one island said twice: the owner at
//: Chestnut and Fillmore, 2026-12-19 ("if there are two right next to each other it typically
//: means only one actually exists"), where the nose the crossing lands on stood 1.75 m beside the
//: end of the parking strip's island. The one the crossing is on stands (its pads, then its
//: poles, in the stretch they share; the shorter on a tie); the other is cut back off that
//: stretch, or left out when that is nearly all of it. ``?islands=abreast`` keeps both.
const ISLAND_ABREAST = { gap_m: 2.6, junction_m: 30, parallel_deg: 25, share: 0.3, drop_share: 0.7, clear_m: 0.6, keep_m: 2.0 };
var islandAbreastStats = { pairs: 0, dropped: 0, cut: 0, kept: [] };
const ISLAND_ABREAST_OFF = /[?&]islands=abreast\b/.test(globalThis.location?.search || "");
function kbOneIslandAbreast(islands, A = ISLAND_ABREAST) {
  if (ISLAND_ABREAST_OFF || ISLAND_RAW || !Array.isArray(islands) || islands.length < 2) return islands;
  const junctions = (DATA.intersections || []).filter((j) => Number.isFinite(j.lon) && Number.isFinite(j.lat)).map((j) => { const [x, y] = xy(j.lon, j.lat); return [x, -y]; });
  const nearJunction = (x, z) => junctions.some(([jx, jz]) => Math.hypot(jx - x, jz - z) <= A.junction_m);
  const boxOf = (r) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } return b; };
  const items = islands.flatMap((isl, i) => isl.shapes.map((ring, k) => ({ i, k, ring, F: cpFrame(ring), box: boxOf(ring), gone: false })));
  //: The gap between two rings and the point halfway across it.
  const closest = (a, b) => {
    let best = [Infinity, null];
    const look = (from, to) => { for (const p of from.ring) { const q = kbRingNearest(p[0], p[1], to.ring); if (!q) continue; const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best[0]) best = [d, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]; } };
    look(a, b); look(b, a);
    return best;
  };
  const span = (F, ring) => { let lo = Infinity, hi = -Infinity; for (const [x, z] of ring) { const u = cpUV(F, x, z)[0]; lo = Math.min(lo, u); hi = Math.max(hi, u); } return [lo, hi]; };
  const evidence = (isl, F, lo, hi) => {
    const inU = (x, z) => { const u = cpUV(F, x, z)[0]; return u >= lo - 1 && u <= hi + 1; };
    const pads = (isl.pads || []).filter((p) => inU(p.corners.reduce((a, c) => a + c[0], 0) / p.corners.length, p.corners.reduce((a, c) => a + c[1], 0) / p.corners.length)).length;
    const poles = (isl.poles || []).filter(([x, z]) => inU(x, z)).length;
    // (A crossing landing on it decides: pads outweigh any number of poles.)
    return pads * 10 + poles;
  };
  const changed = new Map();   // item -> new rings ([] when dropped)
  for (let a = 0; a < items.length; a += 1) for (let b = a + 1; b < items.length; b += 1) {
    const P = items[a], Q = items[b];
    if (P.i === Q.i || P.gone || Q.gone) continue;
    const g = A.gap_m;
    if (P.box[0] - Q.box[2] > g || Q.box[0] - P.box[2] > g || P.box[1] - Q.box[3] > g || Q.box[1] - P.box[3] > g) continue;
    const [gap, at] = closest(P, Q);
    if (!(gap <= A.gap_m) || !at) continue;
    // At a junction, with road between them (else they are pieces of one pavement).
    if (!nearJunction(at[0], at[1]) || !insideCarriageway(at[0], at[1], 0)) continue;
    // Alongside: their long axes parallel, overlapping along them by ``share`` of the shorter.
    const cos = Math.abs(P.F.ux * Q.F.ux + P.F.uz * Q.F.uz);
    if (cos < Math.cos(A.parallel_deg * Math.PI / 180)) continue;
    const long = (P.F.u1 - P.F.u0) >= (Q.F.u1 - Q.F.u0) ? P : Q, short = long === P ? Q : P;
    const [l0, l1] = span(long.F, long.ring), [s0, s1] = span(long.F, short.ring);
    const lo = Math.max(l0, s0), hi = Math.min(l1, s1);
    if (!(hi - lo >= A.share * Math.min(l1 - l0, s1 - s0))) continue;
    islandAbreastStats.pairs += 1;
    // Each one's evidence along the shorter one's length (a crossing's pads sit at its ends, past
    // the stretch the two share).
    const eShort = evidence(islands[short.i], long.F, s0 - 2, s1 + 2), eLong = evidence(islands[long.i], long.F, s0 - 2, s1 + 2);
    const winner = eLong > eShort ? long : short, loser = winner === long ? short : long;
    islandAbreastStats.kept.push({ kept: islands[winner.i].id, over: islands[loser.i].id, gap: +gap.toFixed(2), evidence: [eLong, eShort] });
    // The loser off the winner's stretch (in its own frame), or out when that is nearly all of it.
    const [w0, w1] = span(loser.F, winner.ring), [m0, m1] = span(loser.F, loser.ring);
    const c0 = Math.max(m0, w0 - A.clear_m), c1 = Math.min(m1, w1 + A.clear_m);
    if ((c1 - c0) >= A.drop_share * (m1 - m0)) { loser.gone = true; changed.set(loser, []); islandAbreastStats.dropped += 1; continue; }
    const pieces = [];
    if (c0 - m0 >= A.keep_m) pieces.push(cpClipU(loser.F, loser.ring, m0 - 1, c0));
    if (m1 - c1 >= A.keep_m) pieces.push(cpClipU(loser.F, loser.ring, c1, m1 + 1));
    const rings = pieces.filter((r) => r.length > 2 && Math.abs(kbRingArea(r)) >= 1 && kbRingSimple(r)).map((r) => (kbRingArea(r) < 0 ? r.reverse() : r));
    loser.gone = true; changed.set(loser, rings);
    if (rings.length) islandAbreastStats.cut += 1; else islandAbreastStats.dropped += 1;
  }
  if (!changed.size) return islands;
  const out = [];
  islands.forEach((isl, i) => {
    const mine = items.filter((it) => it.i === i);
    if (!mine.some((it) => changed.has(it))) { out.push(isl); return; }
    // Each shape left an island of its own (its outline its shape), as kbCentreParking leaves them.
    const rings = mine.flatMap((it) => (changed.has(it) ? changed.get(it) : [it.ring]));
    rings.forEach((ring, j) => {
      const on = (x, z) => kbInRing(x, z, ring) || kbRingDist(x, z, ring) <= 0.5;
      out.push({ ...isl, id: `${isl.id}~abreast${j}`, shapes: [ring], outline: ring, box: boxOf(ring), sides: [ring.length],
        poles: (isl.poles || []).filter(([x, z]) => on(x, z)), pads: (isl.pads || []).filter((pad) => pad.corners.every(([x, z]) => on(x, z))) });
    });
  });
  return out;
}
// (The islands down the middle of a street beside its parking, laid again as a strip: kbCentreParking;
// then never two abreast in one road at a junction: kbOneIslandAbreast.)
const KB_ISLANDS = kbOneIslandAbreast(kbCentreParking(await kbBuildIslands()));
window.kerbsideIslandBuild = (withShapes = false) => ({ ...kbIslandStats, abreast: islandAbreastStats, islands: KB_ISLANDS.map((i) => ({ id: i.id, source: i.source, sides: i.sides, fit: i.fit, poles: i.poles.length, pads: i.pads.length, box: i.box.map((v) => +v.toFixed(1)),
  ...(withShapes ? { shapes: i.shapes.map((r) => r.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])) } : {}) })) });
//: Where a parking strip down the middle of a street was laid again and no island stands now --
//: stall or lane (within ``reach`` of its lot: the old island's kerb could stand a little past it).
//: What the old island left there -- the pavement under its ring and the cells along its kerb,
//: the gutter along it -- showed as a jagged pale slab and teeth beside the island laid. docs/135c.
function centreParkingFreedAt(x, z, reach = 0) {
  if (typeof CENTRE_PARKING_STRIPS === "undefined" || !CENTRE_PARKING_STRIPS.size || globalThis.__kerbsideCentreParkingStale1217 === false) return false;
  for (const strip of CENTRE_PARKING_STRIPS.values()) {
    if (!strip.box) { const all = [strip.lot, ...strip.rings].flat(); strip.box = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))]; }
    const b = strip.box;
    if (x < b[0] - reach || x > b[2] + reach || z < b[1] - reach || z > b[3] + reach) continue;
    // (On its lot -- or, for the low layers, within ``reach`` of the lot or of an island laid on it:
    // the old island's kerb on the far side ran a little past the lot.)
    if (!kbInRing(x, z, strip.lot) && !(reach > 0 && (kbRingDist(x, z, strip.lot) <= reach || strip.rings.some((r) => kbRingDist(x, z, r) <= reach)))) continue;
    return !kbNearestIsland(x, z, 0.05);
  }
  return false;
}
//: (For checks: the centre parking strips laid -- docs/135c.)
window.kerbsideCentreParking = () => ({ ...centreParkingStats, refused: { ...centreParkingStats.refused }, strips: [...CENTRE_PARKING_STRIPS.values()].map((c) => ({ stalls: c.stalls.length, runs: c.rings.length, lean: c.lean, side: c.side, rings: c.rings.map((r) => r.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)])), bands: c.bands })) });
//: Every island shape as x/z rings with their bounds: [{ ring, x0, z0, x1, z1, island }].
const SURVEYED_ISLANDS = KB_ISLANDS.flatMap((island) => island.shapes.map((ring) => ({ ring, island,
  x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
  z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) })));
// The kerbs the crossings and the fill read an island by: the islands' own outlines, not the
// survey's every line (some of which no island is drawn at).
if (typeof officialIslandCurbGrid !== "undefined") {
  officialIslandCurbGrid.clear();
  if (typeof crossingIslandCurbGrid !== "undefined") crossingIslandCurbGrid.clear();
  if (typeof mappedDividerCurbGrid !== "undefined") mappedDividerCurbGrid.clear();
  for (const island of KB_ISLANDS) {
    const r = island.outline;
    for (let i = 0; i < r.length; i += 1) {
      const a = r[i], b = r[(i + 1) % r.length];
      addOfficialCurbGridSegment(officialIslandCurbGrid, a[0], a[1], b[0], b[1]);
      if (typeof crossingIslandCurbGrid !== "undefined") addOfficialCurbGridSegment(crossingIslandCurbGrid, a[0], a[1], b[0], b[1]);
    }
  }
}
function surveyedIslandAt(x, z) {
  for (const s of SURVEYED_ISLANDS) {
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    if (pointInRing(x, z, s.ring)) return true;
  }
  return false;
}
//: Where an island was said to be and is not (docs/134, 2026-12-16; the owner at Chestnut and
//: Fillmore: "the kerb island has moved but the benches, signs and a snippet of sidewalk were left
//: at the previous location, which is confusing traffic"). The survey's and the map's rings are
//: the evidence; the island built (KB_ISLANDS) is where it stands -- moved off the line drawn
//: across the cross street, fitted to its kerbs, its sides fewer. What was laid by the evidence's
//: ring before the build (the low pavement under it, its gutter, a mapped path over it) and the
//: furniture set on it were left there, on the roadway. A point is in such a place when it is in
//: an evidence ring, more than ``KB_STALE_SLACK_M`` from the island built, and on no island.
const KB_STALE_SLACK_M = 0.35, KB_STALE_BAND_M = 1.6;
// (With the parking strips down the middle laid again, docs/135c: their ground beside the island
// laid is stall or lane now, and what the old island left on it -- the crossing's landing, its low
// pavement -- is a scrap as anywhere an island was said to be.)
const KB_STALE_RINGS = [...KB_ISLAND_EVIDENCE_RINGS, ...(typeof RAW_ISLAND_RINGS !== "undefined" ? RAW_ISLAND_RINGS : []),
  ...(globalThis.__kerbsideCentreParkingStale1217 === false ? [] : [...CENTRE_PARKING_STRIPS.values()].map((s) => s.lot))].filter((ring) => ring.length > 2).map((ring) => ({ ring,
  x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
  z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) }));
var kbStaleStats = { furnitureMoved: 0, furnitureOff: 0, trianglesCut: 0, pathsCut: 0 };
function kbNearestIsland(x, z, reach = Infinity) {
  let best = null, bd = reach;
  for (const s of SURVEYED_ISLANDS) {
    if (x < s.x0 - bd || x > s.x1 + bd || z < s.z0 - bd || z > s.z1 + bd) continue;
    const inside = pointInRing(x, z, s.ring), q = inside ? 0 : kbRingDist(x, z, s.ring);
    if (q < bd || (inside && !best)) { bd = q; best = { s, d: q, inside }; }
  }
  return best;
}
//: ---- loose ground beside an island (docs/170) ----
//: Where three streets meet round an island, the gap their carriageways leave is wider than the
//: island in it, and a strip of some street's walk, a landing's pads and low concrete were laid in
//: what was left: a slab a hand from the island and a corner in six scraps, on the roadway (the
//: owner, 2026-12-24, at the island at Fillmore and Cervantes: "broken with clear shapes visible").
//: Ground near a built island that is off the streets' carriageways, off every island, holds no
//: building and is shut in all round by them is roadway. A block's own walk runs on past the look
//: and is not shut in. Worked out an island at a time, the first time it is asked.
const KB_LOOSE = { cell_m: 0.5, look_m: 10, most_m2: 140, island_max_m: 45 };
//: The shut-in cells (pure): ``kind(i, j)``: 0 open ground, 1 roadway or island, 2 a building.
//: Returns a Uint8Array, 1 where the cell is in a patch that reaches no edge, touches no building
//: and is no bigger than ``most`` cells.
function kbShutIn(W, H, kind, most) {
  const k = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) k[j * W + i] = kind(i, j);
  const seen = new Uint8Array(W * H);
  for (let s = 0; s < k.length; s += 1) {
    if (k[s] !== 0 || seen[s]) continue;
    const patch = [s]; seen[s] = 1;
    let shut = true;
    for (let c = 0; c < patch.length; c += 1) {
      const q = patch[c], i = q % W, j = (q - i) / W;
      if (i === 0 || j === 0 || i === W - 1 || j === H - 1) shut = false;
      for (const [r, ok] of [[q - 1, i > 0], [q + 1, i < W - 1], [q - W, j > 0], [q + W, j < H - 1]]) {
        if (!ok) continue;
        if (k[r] === 2) shut = false; else if (k[r] === 0 && !seen[r]) { seen[r] = 1; patch.push(r); }
      }
    }
    if (shut && patch.length <= most) for (const q of patch) out[q] = 1;
  }
  return out;
}
let kbLooseCells = null, kbLooseList = [];
const KB_LOOSE_BIN_M = 16;
function kbLooseCellsOf(one, L = KB_LOOSE) {
  if (one.cells) return one.cells;
  const W = one.W = Math.ceil((one.x1 - one.x0) / L.cell_m), H = one.H = Math.ceil((one.z1 - one.z0) / L.cell_m);
  const islands = SURVEYED_ISLANDS.filter((s) => s.x1 > one.x0 && s.x0 < one.x1 && s.z1 > one.z0 && s.z0 < one.z1);
  one.cells = kbShutIn(W, H, (i, j) => {
    const px = one.x0 + (i + 0.5) * L.cell_m, pz = one.z0 + (j + 0.5) * L.cell_m;
    if (insideStreetCarriageway(px, pz, 0) || insideJunctionBox(px, pz) || islands.some((s) => pointInRing(px, pz, s.ring))) return 1;
    return buildingAt(px, pz) ? 2 : 0;
  }, L.most_m2 / (L.cell_m * L.cell_m));
  one.any = one.cells.some((v) => v);
  if (one.any) kbStaleStats.loose = (kbStaleStats.loose || 0) + 1;
  return one.cells;
}
//: The islands with loose ground beside them: [{ x0, z0, W, H, cells }].
function kbLoosePlaces() {
  kbLooseGroundAt(0, 0);
  return kbLooseList.filter((one) => { kbLooseCellsOf(one); return one.any; });
}
function kbLooseGroundAt(x, z, L = KB_LOOSE) {
  if (globalThis.__kerbsideLoose1224 === false || typeof insideStreetCarriageway !== "function") return false;
  if (!kbLooseCells) {
    kbLooseCells = new Map();
    for (const s of SURVEYED_ISLANDS) {
      if (Math.hypot(s.x1 - s.x0, s.z1 - s.z0) > L.island_max_m) continue;
      const one = { x0: s.x0 - L.look_m, z0: s.z0 - L.look_m, x1: s.x1 + L.look_m, z1: s.z1 + L.look_m, cells: null };
      kbLooseList.push(one);
      for (let i = Math.floor(one.x0 / KB_LOOSE_BIN_M); i <= Math.floor(one.x1 / KB_LOOSE_BIN_M); i += 1)
        for (let j = Math.floor(one.z0 / KB_LOOSE_BIN_M); j <= Math.floor(one.z1 / KB_LOOSE_BIN_M); j += 1) {
          const key = i * 1048576 + j;
          if (!kbLooseCells.has(key)) kbLooseCells.set(key, []);
          kbLooseCells.get(key).push(one);
        }
    }
  }
  for (const one of kbLooseCells.get(Math.floor(x / KB_LOOSE_BIN_M) * 1048576 + Math.floor(z / KB_LOOSE_BIN_M)) || []) {
    if (x < one.x0 || x > one.x1 || z < one.z0 || z > one.z1) continue;
    kbLooseCellsOf(one, L);
    const W = one.W;
    if (one.cells[Math.min(one.cells.length - 1, Math.floor((z - one.z0) / L.cell_m) * W + Math.floor((x - one.x0) / L.cell_m))]) return true;
  }
  return false;
}
function kbStaleIslandAt(x, z) {
  if (globalThis.__kerbsideStaleIslands1216 === false || (!KB_STALE_RINGS.length && !SURVEYED_ISLANDS.length)) return false;
  // In an evidence ring -- or on the roadway along its kerb (``KB_STALE_BAND_M``): the gutter and
  // the low pavement laid along the ring's kerb, a metre off the island built, on the road.
  let inEvidence = false, band = false;
  for (const s of KB_STALE_RINGS) {
    if (x < s.x0 - KB_STALE_BAND_M || x > s.x1 + KB_STALE_BAND_M || z < s.z0 - KB_STALE_BAND_M || z > s.z1 + KB_STALE_BAND_M) continue;
    if (pointInRing(x, z, s.ring)) { inEvidence = true; break; }
    if (!band && kbRingDist(x, z, s.ring) < KB_STALE_BAND_M) band = true;
  }
  if (!inEvidence && !(band && typeof insideCarriageway === "function" && insideCarriageway(x, z, 0.1)) && !kbLooseGroundAt(x, z)) return false;
  // (Nor on any island laid: the twin dividers' pieces as well, module 16 joinedIslandAt.)
  // (Asked while the streets are painted too, before module 16 has its list: docs/136a.)
  let joined = false;
  try { joined = typeof joinedIslandAt === "function" && joinedIslandAt(x, z, KB_STALE_SLACK_M); } catch { joined = false; }
  if (joined) return false;
  const near = kbNearestIsland(x, z, KB_STALE_SLACK_M);
  return !near;
}
//: The low layers (the pavement under the pavement, a gutter) round an island, on the roadway:
//: within ``KB_ROAD_SCRAP_NEAR_M`` of an island's ring -- said or built -- and more than
//: ``KB_ROAD_SCRAP_CLEAR_M`` from any island laid (a gutter along its kerb, the skirt under it,
//: are within that). Laid round the ring before the island was built, they stood up through the
//: roadway beside it as a grey slab (docs/134).
const KB_ROAD_SCRAP_NEAR_M = 3, KB_ROAD_SCRAP_CLEAR_M = 0.6;
const kbRoadScrapMemo = new Map();
function kbRoadScrapAt(x, z) {
  if (globalThis.__kerbsideStaleIslands1216 === false || typeof insideCarriageway !== "function") return false;
  // (Asked of every sample of every low triangle near an island: kept by half-metre cell.)
  const key = Math.round(x * 2) * 1048576 + Math.round(z * 2);
  const was = kbRoadScrapMemo.get(key);
  if (was !== undefined) return was;
  if (kbRoadScrapMemo.size > 400000) kbRoadScrapMemo.clear();
  const v = kbRoadScrapTest(x, z);
  kbRoadScrapMemo.set(key, v);
  return v;
}
function kbRoadScrapTest(x, z) {
  // Near a ring first (cheap), then off every island laid, then on the roadway -- or the strip
  // between a divided street's two carriageways: where an island was drawn by the survey, the
  // carriageways were laid round it (module 08), and the strip beside the island built is
  // between them, not on either.
  const r = KB_ROAD_SCRAP_NEAR_M;
  let near = Boolean(kbNearestIsland(x, z, r));
  if (!near) for (const s of KB_STALE_RINGS) {
    if (x < s.x0 - r || x > s.x1 + r || z < s.z0 - r || z > s.z1 + r) continue;
    if (pointInRing(x, z, s.ring) || kbRingDist(x, z, s.ring) < r) { near = true; break; }
  }
  if (!near) return false;
  if (kbNearestIsland(x, z, KB_ROAD_SCRAP_CLEAR_M)) return false;
  if (typeof joinedIslandAt === "function" && joinedIslandAt(x, z, KB_ROAD_SCRAP_CLEAR_M)) return false;
  if (insideCarriageway(x, z, 0.1)) return true;
  try { return typeof betweenRoads === "function" && betweenRoads(x, z); } catch { return false; }
}
//: Whether a mapped footpath's run is over an island that was said to be and is not -- the map's
//: path across the old island at Chestnut and Fillmore, laid as a strip of pavement (and the low
//: pavement under it) on the roadway beside the island built (docs/134). Half or more of its
//: points within a metre of an island's ring, said or laid, and none of those on the island built.
function kbPathOnGoneIsland(run) {
  if (globalThis.__kerbsideStaleIslands1216 === false || !run?.length || !KB_STALE_RINGS.length) return false;
  let nearRing = 0, onBuilt = 0;
  for (const p of run) {
    const x = p[0], z = p[1];   // (pathRunsOffStreets: page metres)
    if (kbNearestIsland(x, z, KB_STALE_SLACK_M)) { onBuilt += 1; continue; }
    for (const s of KB_STALE_RINGS) {
      if (x < s.x0 - 1 || x > s.x1 + 1 || z < s.z0 - 1 || z > s.z1 + 1) continue;
      if (pointInRing(x, z, s.ring) || kbRingDist(x, z, s.ring) < 1) { nearRing += 1; break; }
    }
  }
  const gone = onBuilt === 0 && nearRing * 2 >= run.length;
  if (gone) kbStaleStats.pathsCut += 1;
  return gone;
}
//: A thing at (x, z) on such a place, put on the island built if one is within ``reach``: the
//: nearest point of it, ``inset`` in from its kerb. Null where it is not on such a place, or no
//: island is near enough (then it is the roadway's: the kerb's furniture rules have it).
function kbIslandSnap(x, z, reach = 14, inset = 0.45) {
  if (!kbStaleIslandAt(x, z)) return null;
  const near = kbNearestIsland(x, z, reach);
  if (!near) return { off: true };
  const ring = near.s.ring, p = kbRingNearest(x, z, ring);
  if (!p) return { off: true };
  // In from the kerb toward the shape's middle, until it is inside by ``inset``.
  let cx = 0, cz = 0; for (const q of ring) { cx += q[0]; cz += q[1]; } cx /= ring.length; cz /= ring.length;
  const dx = cx - p[0], dz = cz - p[1], L = Math.hypot(dx, dz) || 1;
  for (let k = inset; k >= 0.1; k -= 0.1) {
    const sx = p[0] + (dx / L) * Math.min(k, L * 0.5), sz = p[1] + (dz / L) * Math.min(k, L * 0.5);
    if (pointInRing(sx, sz, ring)) return { x: sx, z: sz, d: near.d };
  }
  return { x: cx, z: cz, d: near.d };
}
window.kerbsideStaleIslands = () => ({ ...kbStaleStats, rings: KB_STALE_RINGS.length });
//: (For checks: why (x, z) is or is not such a place.)
window.kerbsideStaleIslandAt = (x, z) => ({ stale: kbStaleIslandAt(x, z), inRings: KB_STALE_RINGS.filter((s) => pointInRing(x, z, s.ring)).length,
  nearRings: KB_STALE_RINGS.filter((s) => kbRingDist(x, z, s.ring) < 4).map((s) => ({ n: s.ring.length, d: +kbRingDist(x, z, s.ring).toFixed(2), inside: pointInRing(x, z, s.ring) })).slice(0, 8),
  island: kbNearestIsland(x, z, 10)?.d ?? null, joined: typeof joinedIslandAt === "function" ? joinedIslandAt(x, z, KB_STALE_SLACK_M) : null });
// ---- the transfer onto the islands built (docs/135a) ----
//
// The island built is where it stands; the rings it was drawn from are not (kbStaleIslandAt).
// What stands on the street and was put there by a ring, a kerb or a record from before the
// island was built is carried over to it here, at the last moment each thing is placed, by one
// rule for every kind:
//
//   * On an island built: it stays, at least ``KB_TRANSFER.inset_m`` in from its kerb.
//   * On the roadway as the islands built leave it (kbRoadwayAt: a carriageway, a junction's box,
//     or where an island was said to be and is not): onto the nearest island built -- within
//     ``stale_reach_m`` where an island was said to be, within ``near_m`` anywhere else (a sign
//     the inventory puts a step into the lane beside an island is the island's). Otherwise it is
//     the roadway's, and goes to the kerb by the kerb's own rules.
//   * A plate on an island faces the traffic that comes at it (kbtFaceYaw): the lane beside it,
//     or at a nose, the lane whose traffic meets that nose first.
//   * A stop's shelter or bench on an island fits wholly on it, square to the kerb the bus pulls
//     up to (kbtFitRect); one that does not fit there is not put up there.
//: ---- island transfer (pure) ----
const KB_TRANSFER = { inset_m: 0.45, stale_reach_m: 14, near_m: 3, lane_look_m: 9, nose_share: 0.55, fit_clear_m: 0.2, fit_slide_m: 12 };
function kbtInRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function kbtEdgeDist(x, z, r) {
  let d = Infinity;
  for (let i = 0; i < r.length; i += 1) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    const t = ll ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / ll)) : 0;
    d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return d;
}
//: The nearest side of ``r`` to (x, z): { a, b, t, p: [x, z], d, ux, uz, nx, nz } -- (nx, nz) the
//: way into the ring from that side.
function kbtNearestSide(x, z, r) {
  let best = null;
  for (let i = 0; i < r.length; i += 1) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    if (ll < 1e-10) continue;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / ll)), px = a[0] + dx * t, pz = a[1] + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (best && d >= best.d) continue;
    const L = Math.sqrt(ll), ux = dx / L, uz = dz / L;
    // Into the ring: the side of the edge its middle's neighbour lies on.
    const mx = a[0] + dx / 2, mz = a[1] + dz / 2, s = kbtInRing(mx - uz * 0.05, mz + ux * 0.05, r) ? 1 : -1;
    best = { a, b, t, p: [px, pz], d, ux, uz, nx: -uz * s, nz: ux * s, L, i };
  }
  return best;
}
//: (x, z) put on ring ``r``, ``inset`` in from its nearest kerb (or as far in as the ring is
//: wide), and kept that far from every other side it can be. Null for an empty ring.
function kbtInset(x, z, r, inset) {
  if (kbtInRing(x, z, r) && kbtEdgeDist(x, z, r) >= inset - 1e-6) return [x, z];
  const side = kbtNearestSide(x, z, r);
  if (!side) return null;
  // Straight in from the nearest kerb first; at a corner (or a nose) the other side is near too,
  // so the nearest spot round it that is ``inset`` clear of every side; else the clearest.
  let best = null, bestD = -1, bestGo = Infinity;
  const consider = (qx, qz) => {
    if (!kbtInRing(qx, qz, r)) return;
    const d = kbtEdgeDist(qx, qz, r), go = Math.hypot(qx - x, qz - z);
    if (d >= inset - 1e-6) { if (bestD < inset - 1e-6 || go < bestGo) { best = [qx, qz]; bestD = d; bestGo = go; } }
    else if (bestD < inset - 1e-6 && d > bestD) { best = [qx, qz]; bestD = d; }
  };
  consider(side.p[0] + side.nx * inset, side.p[1] + side.nz * inset);
  if (bestD >= inset - 1e-6) return best;
  for (const k of [1, 1.5, 2, 3, 4, 6]) for (let a = 0; a < 24; a += 1) {
    const th = (a * Math.PI) / 12;
    consider(side.p[0] + Math.cos(th) * inset * k, side.p[1] + Math.sin(th) * inset * k);
  }
  if (best) return best;
  for (const k of [0.6, 0.4, 0.25, 0.1]) consider(side.p[0] + side.nx * inset * k, side.p[1] + side.nz * inset * k);
  if (best) return best;
  let cx = 0, cz = 0;
  for (const [px, pz] of r) { cx += px; cz += pz; }
  return [cx / r.length, cz / r.length];
}
//: The long way of ring ``r``: { cx, cz, ux, uz, half } (its middle, its axis, half its length).
function kbtAxis(r) {
  let cx = 0, cz = 0;
  for (const [x, z] of r) { cx += x; cz += z; }
  cx /= r.length; cz /= r.length;
  let sxx = 0, sxz = 0, szz = 0;
  for (const [x, z] of r) { sxx += (x - cx) ** 2; sxz += (x - cx) * (z - cz); szz += (z - cz) ** 2; }
  const th = Math.atan2(2 * sxz, sxx - szz) / 2, ux = Math.cos(th), uz = Math.sin(th);
  let lo = Infinity, hi = -Infinity;
  for (const [x, z] of r) { const a = (x - cx) * ux + (z - cz) * uz; lo = Math.min(lo, a); hi = Math.max(hi, a); }
  return { cx: cx + ux * (lo + hi) / 2, cz: cz + uz * (lo + hi) / 2, ux, uz, half: (hi - lo) / 2 };
}
//: The way traffic travels at (x, z) on a carriageway piece [ax, az, bx, bz] of a way that is
//: one-way ``sign`` (1 along the piece, -1 against it, 0 both ways: then it keeps right -- along
//: the piece on its right-hand side; x east, z south).
function kbtTravel(seg, sign, x, z) {
  const [ax, az, bx, bz] = seg, L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L;
  if (sign) return [dx * sign, dz * sign];
  return (x - ax) * -dz + (z - az) * dx > 0 ? [dx, dz] : [-dx, -dz];
}
//: The yaw a plate at (x, z) on island shape ``r`` is turned to (its face's normal is
//: (sin yaw, cos yaw)): toward the traffic coming at it. ``lanes``: [{ t: [tx, tz], d }] -- the
//: traffic beside it, each the way it travels and how far off it runs. Near an end of the
//: island (beyond ``nose_share`` of its half length from the middle), the lane whose traffic
//: comes at that end; else the nearest lane. ``yaw`` (as it was) is kept where it already faces
//: one of the lanes' oncoming traffic (within 60 degrees). Null where no lane is beside it.
function kbtFaceYaw(x, z, r, lanes, yaw = null, T = KB_TRANSFER) {
  if (!lanes || !lanes.length) return null;
  if (Number.isFinite(yaw)) {
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    if (lanes.some((l) => nx * l.t[0] + nz * l.t[1] < -0.5)) return yaw;
  }
  const ax = kbtAxis(r), along = (x - ax.cx) * ax.ux + (z - ax.cz) * ax.uz;
  let pick = null;
  if (ax.half > 1 && Math.abs(along) > T.nose_share * ax.half) {
    // At a nose: the traffic heading from this end toward the island's middle meets it first.
    const toMid = [ax.cx - x, ax.cz - z];
    const meeting = lanes.filter((l) => l.t[0] * toMid[0] + l.t[1] * toMid[1] > 0).sort((p, q) => p.d - q.d);
    pick = meeting[0] || null;
  }
  if (!pick) pick = lanes.slice().sort((p, q) => p.d - q.d)[0];
  return Math.atan2(-pick.t[0], -pick.t[1]);
}
//: A rectangle ``L`` long and ``D`` deep (a shelter, a bench) stood wholly on ring ``r``, its
//: length along the ring's side nearest (x, z), its back ``clear`` in from that kerb -- and slid
//: along it up to ``slide`` either way to fit: { x, z, kerb: [x, z], out: [nx, nz] } -- its
//: middle, the kerb point it stands back from, and the way out of the road there (onto the
//: island); null where it fits nowhere.
function kbtFitRect(x, z, r, L, D, clear = KB_TRANSFER.fit_clear_m, slide = KB_TRANSFER.fit_slide_m) {
  const side = kbtNearestSide(x, z, r);
  if (!side || side.L < L * 0.6) return null;
  const { ux, uz, nx, nz } = side;
  const fits = (cx, cz) => {
    for (const a of [-L / 2, -L / 4, 0, L / 4, L / 2]) for (const b of [-D / 2, 0, D / 2]) {
      const px = cx + ux * a + nx * b, pz = cz + uz * a + nz * b;
      if (!kbtInRing(px, pz, r) || kbtEdgeDist(px, pz, r) < clear * 0.5) return false;
    }
    return true;
  };
  const depthIn = clear + D / 2;
  for (const s of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 8, -8, 10, -10, 12, -12]) {
    if (Math.abs(s) > slide) continue;
    const cx = side.p[0] + ux * s + nx * depthIn, cz = side.p[1] + uz * s + nz * depthIn;
    if (fits(cx, cz)) return { x: cx, z: cz, kerb: [side.p[0] + ux * s, side.p[1] + uz * s], out: [nx, nz] };
  }
  return null;
}
//: Island shape ``r`` as rectangles for the paint plan (docs/street-paint.mjs, kind "island"):
//: strips ``step`` long across its long way, each as wide as the shape is between its two ends --
//: [{ x, z, ux, uz, along, across }] (half lengths). No word, arrow or box is laid under one.
function kbtIslandStrips(r, step = 1.0) {
  const ax = kbtAxis(r), vx = -ax.uz, vz = ax.ux, out = [];
  const across = (a) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < r.length; i += 1) {
      const p = r[i], q = r[(i + 1) % r.length];
      const pa = (p[0] - ax.cx) * ax.ux + (p[1] - ax.cz) * ax.uz, qa = (q[0] - ax.cx) * ax.ux + (q[1] - ax.cz) * ax.uz;
      if ((pa - a) * (qa - a) > 0 || pa === qa) continue;
      const t = (a - pa) / (qa - pa), x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t;
      const v = (x - ax.cx) * vx + (z - ax.cz) * vz;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    return hi > lo ? [lo, hi] : null;
  };
  for (let a = -ax.half; a < ax.half - 1e-6; a += step) {
    const b = Math.min(ax.half, a + step), ends = [across(a + 1e-4), across((a + b) / 2), across(b - 1e-4)].filter(Boolean);
    if (!ends.length) continue;
    const lo = Math.min(...ends.map((e) => e[0])), hi = Math.max(...ends.map((e) => e[1])), m = (a + b) / 2, w = (lo + hi) / 2;
    out.push({ x: ax.cx + ax.ux * m + vx * w, z: ax.cz + ax.uz * m + vz * w, ux: ax.ux, uz: ax.uz, along: (b - a) / 2, across: (hi - lo) / 2 });
  }
  return out;
}
//: ---- island transfer end ----
var kbTransferStats = { toIsland: 0, inset: 0, roadway: 0, turned: 0, faced: 0, stopsFitted: 0, stopsDropped: 0, postsMoved: 0, postsDropped: 0 };
//: The dividers laid between a divided street's halves (module 16 KB_ISLAND_RINGS_LAID, less the
//: islands' own shapes), as SURVEYED_ISLANDS' records; [] until they are laid.
var kbLaidDividers = null;
function kbLaidDividerShapes() {
  if (kbLaidDividers) return kbLaidDividers;
  // (Asked, not tried: reading module 16's list before module 16 has run throws, and a thrown error
  // for every point of every line of paint was a quarter of the page's load.)
  if (!kbRingsListed) return [];
  const laid = KB_ISLAND_RINGS_LAID;
  if (!laid.length) return [];
  const own = new Set(SURVEYED_ISLANDS.map((s) => s.ring));
  kbLaidDividers = laid.filter((ring) => !own.has(ring) && ring.length > 2).map((ring) => ({ ring, island: null,
    x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])), z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) }));
  return kbLaidDividers;
}
//: The island shape built at (x, z) (module 15 SURVEYED_ISLANDS, or a divider laid), or null.
function kbBuiltIslandAt(x, z) {
  for (const list of [SURVEYED_ISLANDS, kbLaidDividerShapes()]) for (const s of list) {
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    if (pointInRing(x, z, s.ring)) return s;
  }
  return null;
}
//: Whether a line of the lanes' paint may lie at (x, z) (docs/136a): on a carriageway ``slack`` in
//: from its edge, or where an island was said to be and is not -- the strip the island built left
//: between its kerb and the ring's, roadway now -- and never on an island built. (The carriageway
//: alone is the survey's ring's: lines ran up to where the island used to be drawn and stopped.)
function kbLanePaintGround(x, z, slack = 0) {
  if (globalThis.__kerbsideLanes1217 === false) return insideCarriageway(x, z, slack);
  if (kbBuiltIslandAt(x, z)) return false;
  return insideCarriageway(x, z, slack) || kbStaleIslandAt(x, z);
}
//: The probe kbLineToNoses reads a line's way on by (x/z): "island" within the paint's clearance
//: of an island built (or a divider laid), "road" on the roadway as the islands built leave it (a
//: carriageway, the strip an island left, the fill's asphalt), "stop" in a junction, on a crossing,
//: in a street across the line's heading (``bearing``, x/z radians), or off the road.
function kbNoseProbe(bearing, way = null) {
  return (x, z) => {
    if (islandNearPaint(x, z, ISLAND_PAINT.clear_m, kbNoseIslands())) return "island";
    if ((typeof insideIntersection === "function" && insideIntersection(x, z)) || (typeof insideJunctionBox === "function" && insideJunctionBox(x, z))
        || (typeof onMappedCrossing === "function" && onMappedCrossing(x, z))
        || (typeof crosswiseCarriagewayAt === "function" && crosswiseCarriagewayAt(x, z, bearing, 0.2, way, false))) return "stop";
    return kbLanePaintGround(x, z, MARK_W / 2) || (typeof roadFillAreaAt === "function" && roadFillAreaAt(x, z)) ? "road" : "stop";
  };
}
//: The islands built, and the dividers once module 16 has laid them.
function kbNoseIslands() {
  const dividers = kbLaidDividerShapes();
  return dividers.length ? (kbNoseIslands.all ||= [...SURVEYED_ISLANDS, ...dividers]) : SURVEYED_ISLANDS;
}
//: Whether (x, z), on a line heading (ux, uz) (x/z), lies in a median opening (kbMedianOpening),
//: against the islands built near it. Safe to ask before the islands are built (false then).
function kbOpeningAt(x, z, ux, uz) {
  if (globalThis.__kerbsideLanes1217 === false || globalThis.__kerbsideOpenings1217 === false) return false;
  let list;
  try { list = kbNoseIslands(); } catch { return false; }
  const r = KB_OPENING.reach_m + 1;
  const near = list.filter((s) => x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r);
  if (near.length < 1) return false;
  kbOpeningStats.asked += 1;
  const L = Math.hypot(ux, uz) || 1;
  const bearing = Math.atan2(uz, ux);
  const crossAt = typeof crosswiseCarriagewayAt === "function" ? (px, pz) => crosswiseCarriagewayAt(px, pz, bearing, 0.2, null, false) : null;
  const open = kbMedianOpening(x, z, ux / L, uz / L, (px, pz) => islandNearPaint(px, pz, KB_OPENING.side_m, near), KB_OPENING, crossAt);
  if (open) kbOpeningStats.open += 1;
  return open;
}
window.kerbsideOpenings = () => ({ ...kbOpeningStats });
//: (For checks: how kbOpeningAt reads (x, z) heading (ux, uz): the island at it, ahead and behind.)
window.kerbsideOpeningWhy = (x, z, ux, uz) => {
  const list = kbNoseIslands(), L = Math.hypot(ux, uz) || 1, at = (px, pz) => islandNearPaint(px, pz, KB_OPENING.side_m, list);
  const first = (sign) => { for (let d = 0.5; d <= 30; d += 0.5) { const s = at(x + sign * ux / L * d, z + sign * uz / L * d); if (s) return { d, n: s.ring?.length, box: [s.x0, s.z0, s.x1, s.z1].map((v) => +v.toFixed(1)) }; } return null; };
  const self = at(x, z);
  return { open: kbOpeningAt(x, z, ux, uz), self: self ? { n: self.ring?.length, box: [self.x0, self.z0, self.x1, self.z1].map((v) => +v.toFixed(1)) } : null, ahead: first(1), behind: first(-1) };
};
//: A piece of the lanes' paint (lon/lat) as the runs of it out of the median openings
//: (kbOpeningAt), each at least 2 m: asked where the line is painted -- a median-edge line is
//: offset from its half's own line into the gap, where the half's line passes no island.
function kbRunsOutOfOpenings(points) {
  if (!points || points.length < 2 || globalThis.__kerbsideLanes1217 === false || globalThis.__kerbsideOpenings1217 === false) return [points];
  // (Most pieces lie nowhere near an island: asked of their box first.)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [lon, lat] of points) { const [x, y] = xy(lon, lat); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, -y); z1 = Math.max(z1, -y); }
  let list; try { list = kbNoseIslands(); } catch { return [points]; }
  const r = KB_OPENING.reach_m + 1;
  if (!list.some((s) => s.x1 > x0 - r && s.x0 < x1 + r && s.z1 > z0 - r && s.z0 < z1 + r)) return [points];
  points = densifyWay(points, KB_OPENING.step_m);
  const xz = points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  const runs = []; let run = [];
  const flush = () => { if (run.length >= 2 && wayLength(run) > 2.0) runs.push(run); run = []; };
  for (let i = 0; i < xz.length; i += 1) {
    const a = xz[Math.max(0, i - 1)], b = xz[Math.min(xz.length - 1, i + 1)];
    if (kbOpeningAt(xz[i][0], xz[i][1], b[0] - a[0], b[1] - a[1])) flush();
    else run.push(points[i]);
  }
  flush();
  return runs;
}
//: A piece of the lanes' paint (lon/lat) carried on to the island it heads for (kbLineToNoses).
function kbPaintToNoses(points, way = null) {
  if (globalThis.__kerbsideLanes1217 === false || !points || points.length < 2 || !SURVEYED_ISLANDS.length) return points;
  const xz = points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  // (Most lines end nowhere near an island: asked of their ends' boxes first.)
  const r = KB_NOSE.reach_m + 1, ends = [xz[0], xz[xz.length - 1]];
  if (!kbNoseIslands().some((s) => ends.some(([x, z]) => x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r))) return points;
  const out = kbLineToNoses(xz, (ux, uz) => kbNoseProbe(Math.atan2(uz, ux), way));
  if (out === xz || out.length === xz.length) return points;
  // (Never on into a median opening: the line would cross the gap the streets across go through.)
  for (const [tip, end] of [[out[0], xz[0]], [out[out.length - 1], xz[xz.length - 1]]]) {
    if (tip === end) continue;
    if (kbOpeningAt((tip[0] + end[0]) / 2, (tip[1] + end[1]) / 2, tip[0] - end[0], tip[1] - end[1])) return points;
  }
  return out.map(([x, z]) => lonLatFromXZ(x, z));
}
//: The fill's lines (module 16, x/z segments) clear of the junctions, as the lanes' own lines are
//: (markingRunsClearOfJunctions): not in a junction's reach, on a crossing, or across a street that
//: crosses them -- in a gap between two islands where the cross street's traffic goes through
//: (Cervantes and Alhambra over Fillmore) a yellow pair lay across its lanes. docs/136a.
function kbFillLinesClearOfJunctions(list) {
  if (globalThis.__kerbsideLanes1217 === false || !list.length) return list;
  return list.filter(([a, b]) => {
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, bearing = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return !(kbOpeningAt(x, z, b[0] - a[0], b[1] - a[1]) || (typeof insideIntersection === "function" && insideIntersection(x, z)) || (typeof onMappedCrossing === "function" && onMappedCrossing(x, z))
      || (typeof crosswiseCarriagewayAt === "function" && crosswiseCarriagewayAt(x, z, bearing, 0.2, null, false)));
  });
}
//: The fill's lines (x/z segments) out of the median openings, asked again once they are cut at the
//: islands: a segment over an island and on into the gap had its middle on the island, and the
//: piece the cut left lay in the gap (kbMedianOpening).
function kbFillLinesOutOfOpenings(list) {
  if (globalThis.__kerbsideLanes1217 === false || !list.length) return list;
  return list.filter(([a, b]) => !kbOpeningAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1]));
}
//: The lines across the roadway filled to the kerbs (module 16, x/z segments [[a, b]...]) carried on
//: to the islands' noses at the ends of their runs: an end no other segment of the line shares.
function kbFillLinesToNoses(list) {
  if (globalThis.__kerbsideLanes1217 === false || !list.length || !SURVEYED_ISLANDS.length) return list;
  const key = ([x, z]) => `${Math.round(x * 20)}:${Math.round(z * 20)}`;
  const degree = new Map();
  for (const [a, b] of list) for (const p of [a, b]) degree.set(key(p), (degree.get(key(p)) || 0) + 1);
  const out = list.slice();
  for (const [a, b] of list) for (const [q, e] of [[a, b], [b, a]]) {
    if (degree.get(key(e)) !== 1) continue;
    const r = KB_NOSE.reach_m + 1;
    if (!kbNoseIslands().some((s) => e[0] > s.x0 - r && e[0] < s.x1 + r && e[1] > s.z0 - r && e[1] < s.z1 + r)) continue;
    const line = kbLineToNoses([q, e], (ux, uz) => kbNoseProbe(Math.atan2(uz, ux)), KB_NOSE, [false]);
    if (line.length > 2 && !kbOpeningAt((e[0] + line[2][0]) / 2, (e[1] + line[2][1]) / 2, line[2][0] - e[0], line[2][1] - e[1])) out.push([e, line[2]]);
  }
  return out;
}
window.kerbsideLaneNoses = () => ({ ...kbNoseStats, carried_m: +kbNoseStats.carried_m.toFixed(1) });
//: (For checks: what the probe reads, step by step, from (x, z) heading (ux, uz).)
window.kerbsideNoseProbe = (x, z, ux, uz, reach = KB_NOSE.reach_m) => {
  const bearing = Math.atan2(uz, ux), out = [];
  for (let d = KB_NOSE.step_m; d <= reach; d += KB_NOSE.step_m) {
    const px = x + ux * d, pz = z + uz * d;
    out.push([+d.toFixed(2), kbNoseProbe(bearing)(px, pz), Boolean(islandNearPaint(px, pz, ISLAND_PAINT.clear_m, kbNoseIslands())),
      typeof insideIntersection === "function" && insideIntersection(px, pz), insideJunctionBox(px, pz), onMappedCrossing(px, pz),
      crosswiseCarriagewayAt(px, pz, bearing, 0.2, null, false), insideCarriageway(px, pz, MARK_W / 2), kbStaleIslandAt(px, pz), roadFillAreaAt(px, pz), Boolean(kbBuiltIslandAt(px, pz))]);
  }
  return out;
};
//: The roadway as the islands built leave it: a carriageway (``slack`` in from its edge), a
//: junction's box, or where an island was said to be and is not -- and never an island built.
function kbRoadwayAt(x, z, slack = 0.1) {
  if (kbBuiltIslandAt(x, z)) return false;
  if (insideCarriageway(x, z, slack)) return true;
  if (typeof insideJunctionBox === "function" && insideJunctionBox(x, z)) return true;
  // (The asphalt the fill laid between the kerbs where no carriageway is: module 16.)
  if (typeof roadFillAreaAt === "function" && roadFillAreaAt(x, z)) return true;
  return kbStaleIslandAt(x, z);
}
//: Where a thing standing at (x, z) goes (the rules above): { x, z, island: true, moved } onto
//: or on an island built; { road: true } on the roadway with no island to take it; null off the
//: roadway (as it is).
function kbTransfer(x, z, T = KB_TRANSFER) {
  if (globalThis.__kerbsideTransfer1216 === false) return null;
  const on = kbBuiltIslandAt(x, z);
  if (on) {
    if (kbRingDist(x, z, on.ring) >= T.inset_m - 1e-6) return { x, z, island: true, moved: false, s: on };
    const p = kbtInset(x, z, on.ring, T.inset_m);
    kbTransferStats.inset += 1;
    return { x: p[0], z: p[1], island: true, moved: true, s: on };
  }
  // (Ground a parking strip down the middle was freed of -- the old island's, now stall or lane:
  // what stood on the old island goes to the island laid, as from a ring no island was built on.
  // Its pavement grid still reads raised there, so this is asked first. docs/135c.)
  const freed = typeof centreParkingFreedAt === "function" && centreParkingFreedAt(x, z, 0.5);
  if (!freed && !kbRoadwayAt(x, z)) return null;
  const near = kbNearestIsland(x, z, freed || kbStaleIslandAt(x, z) ? T.stale_reach_m : T.near_m);
  if (!near) { kbTransferStats.roadway += 1; return { road: true }; }
  const p = kbtInset(x, z, near.s.ring, T.inset_m);
  kbTransferStats.toIsland += 1;
  return { x: p[0], z: p[1], island: true, moved: true, s: near.s };
}
//: The traffic beside (x, z), within ``look``: [{ t, d, way }] (kbtFaceYaw's lanes) -- the first
//: carriageway off the island in each of sixteen ways round.
function kbLanesBeside(x, z, look = KB_TRANSFER.lane_look_m) {
  if (typeof nearestCarriagewaySegment !== "function") return [];
  const lanes = [];
  for (let k = 0; k < 16; k += 1) {
    const a = (k * Math.PI) / 8, ux = Math.cos(a), uz = Math.sin(a);
    for (let d = 0.5; d <= look; d += 0.5) {
      const qx = x + ux * d, qz = z + uz * d;
      if (kbBuiltIslandAt(qx, qz) || !insideCarriageway(qx, qz, 0.3)) continue;
      const seg = nearestCarriagewaySegment(qx, qz);
      if (seg) lanes.push({ t: kbtTravel(seg, seg[6] ? onewaySign(seg[6]) : 0, qx, qz), d, way: seg[6] || null });
      break;
    }
  }
  return lanes;
}
//: The yaw for a plate on its post at (x, z): turned to the traffic coming at it where the post
//: is on an island built (kbtFaceYaw); as it was elsewhere. A street's name, a stop's flag and a
//: ONE WAY plate read across the street and keep their yaw.
function kbIslandPlateYaw(x, z, yaw, style, label = "") {
  if (globalThis.__kerbsideTransfer1216 === false || style === "street_name" || style === "muni_flag" || /ONE WAY/i.test(label || "")) return yaw;
  const s = kbBuiltIslandAt(x, z);
  if (!s) return yaw;
  const out = kbtFaceYaw(x, z, s.ring, kbLanesBeside(x, z), yaw);
  if (out === null) return yaw;
  if (Math.abs(out - yaw) > 1e-6) kbTransferStats.turned += 1; else kbTransferStats.faced += 1;
  return out;
}
//: A stop's shelter or bench (``L`` by ``D``) wanted at ``at`` ({ x, y, z, yaw }): where it is
//: on or by an island built (any corner on one, or its middle within a metre), stood wholly on
//: it square to its kerb (kbtFitRect), or null -- it does not go up there. Elsewhere ``at``.
function kbStopOnIsland(at, L, D) {
  if (globalThis.__kerbsideTransfer1216 === false || !at) return at;
  const c = Math.cos(at.yaw), s = Math.sin(at.yaw);
  const corners = [[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2], [0, 0]].map(([a, b]) => [at.x + a * c + b * s, at.z - a * s + b * c]);
  let isle = null;
  for (const [px, pz] of corners) { isle = kbBuiltIslandAt(px, pz); if (isle) break; }
  if (!isle) { const near = kbNearestIsland(at.x, at.z, 1.0); isle = near?.s || null; }
  if (!isle) {
    // (Nor in the roadway as the islands built leave it: where an island was said to be.)
    if (corners.some(([px, pz]) => kbStaleIslandAt(px, pz))) { kbTransferStats.stopsDropped += 1; return null; }
    return at;
  }
  const fit = kbtFitRect(at.x, at.z, isle.ring, L, D);
  if (!fit) { kbTransferStats.stopsDropped += 1; return null; }
  kbTransferStats.stopsFitted += 1;
  return { ...at, x: fit.x, z: fit.z, yaw: Math.atan2(-fit.out[0], -fit.out[1]) };
}
window.kerbsideIslandTransfer = () => ({ ...kbTransferStats });
//: (For tools/dev/island_audit: the islands, the rings they were drawn from and the roadway's
//: tests, as this page has them -- read after the page is built.)
window.kerbsideIslandHooks = () => ({
  islands: KB_ISLANDS.map((i) => ({ id: i.id, shapes: i.shapes, outline: i.outline, box: i.box })),
  laid: typeof KB_ISLAND_RINGS_LAID !== "undefined" ? KB_ISLAND_RINGS_LAID : [],
  evidence: KB_STALE_RINGS.map((s) => s.ring),
  lonLat: typeof lonLatFromXZ === "function" ? lonLatFromXZ : null,
  insideCarriageway, insideJunctionBox: typeof insideJunctionBox === "function" ? insideJunctionBox : () => false,
  roadFillAreaAt: typeof roadFillAreaAt === "function" ? roadFillAreaAt : () => false,
  roadwayAt: typeof kbRoadwayAt === "function" ? kbRoadwayAt : null,
  betweenRoads: typeof betweenRoads === "function" ? betweenRoads : () => false,
  buildingAt, pavementTopAt, onewaySign: typeof onewaySign === "function" ? onewaySign : () => 0,
  nearestCarriagewaySegment: typeof nearestCarriagewaySegment === "function" ? nearestCarriagewaySegment : () => null,
  root: groups.streets.parent,
  plates: typeof SIGN_PLATES_LAID !== "undefined" ? SIGN_PLATES_LAID : [],
  // (The lines of paint laid, the arrows and the stop lines: tools/dev/lane_audit, docs/136a.)
  paintedLines: typeof KB_PAINTED_LINES !== "undefined" ? KB_PAINTED_LINES : [],
  bikeEdges: typeof KB_PAINTED_BIKE_EDGES !== "undefined" ? KB_PAINTED_BIKE_EDGES : [],
  arrows: typeof paintedArrows !== "undefined" ? paintedArrows : [],
  insideIntersection: typeof insideIntersection === "function" ? insideIntersection : () => false,
  onMappedCrossing: typeof onMappedCrossing === "function" ? onMappedCrossing : () => false,
  crosswiseAt: typeof crosswiseCarriagewayAt === "function" ? (x, z, bearing) => crosswiseCarriagewayAt(x, z, bearing, 0.2, null, false) : () => false,
  legends: typeof streetPaintStats !== "undefined" ? streetPaintStats.laid || [] : [],
  transfer: typeof kbTransferStats !== "undefined" ? kbTransferStats : null,
  // (For the living city's navigation map, docs/137a: the bike lanes' bands as laid, and the
  // mapped crossings as drawn -- each one's pose, {x, z, bearing, length, width}. Read only.)
  bikeBands: typeof paintedBikeBands !== "undefined" ? paintedBikeBands : [],
  crossings: typeof mappedCrossingGrid !== "undefined" ? [...new Set([...mappedCrossingGrid.values()].flat())] : [],
});
//: Whether a surveyed island lies on the segment from (ax, az) to (bx, bz), looked at every
//: 0.4 m (the narrowest island the survey keeps is wider than that).
function surveyedIslandAcross(ax, az, bx, bz) {
  if (!SURVEYED_ISLANDS.length) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4));
  for (let k = 0; k <= n; k += 1) if (surveyedIslandAt(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return true;
  return false;
}
//: The pieces of a line (lon/lat points) not running beside a surveyed island: each point is
//: asked whether one lies within ``reach`` m to its left (a divided half's median side).
function clearOfSurveyedIslands(points, reach) {
  if (!SURVEYED_ISLANDS.length || points.length < 2) return [points];
  const xz = points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  const beside = xz.map(([x, z], i) => {
    const [px, pz] = xz[Math.max(0, i - 1)], [qx, qz] = xz[Math.min(xz.length - 1, i + 1)];
    const len = Math.hypot(qx - px, qz - pz) || 1;
    // Left of travel in x/z (z is south): (dz, -dx).
    const lx = (qz - pz) / len, lz = -(qx - px) / len;
    return surveyedIslandAcross(x, z, x + lx * reach, z + lz * reach);
  });
  const pieces = [];
  let run = [];
  points.forEach((p, i) => {
    if (beside[i]) { if (run.length >= 2) pieces.push(run); run = []; medianSurveyStats.edgeLinesCut += 1; return; }
    run.push(p);
  });
  if (run.length >= 2) pieces.push(run);
  return pieces;
}
//: ---- island paint (tests/island_paint.test.mjs) ----
// ---- the paint round the islands (docs/99) ---------------------------------------------------------
//
// A line painted along a street that meets an island in it does what the paint in the street does
// (MUTCD 3B.10, approach markings for an obstruction in the roadway; the 2025 aerials at Fillmore
// and Chestnut): it is led off the island on a taper -- ten along for one across -- and runs past
// it a hand's breadth off its kerb, then back. The double yellow parts round a median's nose, one
// line down each side, with yellow bars across the widening gap ahead of the nose. A line that
// would have to move more than a lane's share to clear it (a lane line meeting a slip lane's pork
// chop end on) stops short of the nose instead. Every lane and centre line ran straight on under
// the islands (only the median-edge line was ever cut): a line into the kerb's face, out of the
// far end, and a yellow stripe along the slab where the island was narrower than the pair.
const ISLAND_PAINT = { clear_m: 0.3, step_m: 0.5, taper: 10, taper_min_m: 4, probe_m: 0.1, most_shift_m: { centre: 2.6, lane: 1.2, edge: 1.2 },
  lead_m: 1.0, hatch_from_m: 0.5, hatch_every_m: 2.4, hatch_slant_m: 1.8, hatch_w_m: 0.2 };
const islandPaintStats = { lines: 0, met: 0, deflected_m: 0, cut_m: 0, hatches: 0 };
window.kerbsideIslandPaint = () => ({ ...islandPaintStats });
//: The island shape (SURVEYED_ISLANDS) within ``c`` m of (x, z), or null.
function islandNearPaint(x, z, c, list = SURVEYED_ISLANDS) {
  for (const s of list) {
    if (x < s.x0 - c || x > s.x1 + c || z < s.z0 - c || z > s.z1 + c) continue;
    if (pointInRing(x, z, s.ring)) return s;
    const r = s.ring;
    for (let i = 0; i < r.length; i += 1) {
      const a = r[i], b = r[(i + 1) % r.length];
      if (distanceToSegmentSquared(x, z, a[0], a[1], b[0], b[1]) < c * c) return s;
    }
  }
  return null;
}
//: A painted line (lon/lat points) led round the islands it meets: { runs (lon/lat pieces to
//: paint), xz, keep, st, hit } -- ``xz`` the line as moved, point for point with the line
//: densified to ``step_m`` (so two lines offset from one densified run keep step: the hatch).
function kbPaintAroundIslands(points, kind = "lane") {
  const P = ISLAND_PAINT, most = P.most_shift_m[kind] ?? P.most_shift_m.lane;
  islandPaintStats.lines += 1;
  if (!SURVEYED_ISLANDS.length || !points || points.length < 2) return { runs: [points], xz: null };
  const dense = densifyWay(points, P.step_m);
  const xz = dense.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  // (Most lines are nowhere near an island: their box is asked first.)
  const pad = most + P.clear_m + 1;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of xz) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  // (And only the islands near it are asked after: a long street's box takes in many.)
  const near = SURVEYED_ISLANDS.filter((s) => s.x1 >= x0 - pad && s.x0 <= x1 + pad && s.z1 >= z0 - pad && s.z0 <= z1 + pad);
  if (!near.length) return { runs: [points], xz: null };
  const n = xz.length, st = new Float64Array(n), nx = new Float64Array(n), nz = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    if (i) st[i] = st[i - 1] + Math.hypot(xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]);
    const a = xz[Math.max(0, i - 1)], b = xz[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // Left of travel in x/z (z is south): (dz, -dx).
    nx[i] = (b[1] - a[1]) / L; nz[i] = -(b[0] - a[0]) / L;
  }
  const hit = xz.map(([x, z]) => islandNearPaint(x, z, P.clear_m, near));
  if (!hit.some(Boolean)) return { runs: [points], xz: null };
  islandPaintStats.met += 1;
  // Each stretch on an island: moved off it, away from the island's middle, as far as it must go.
  const shift = new Float64Array(n), cut = new Uint8Array(n);
  for (let i = 0; i < n;) {
    if (!hit[i]) { i += 1; continue; }
    let j = i;
    while (j + 1 < n && hit[j + 1]) j += 1;
    let vote = 0;
    for (let k = i; k <= j; k += 1) {
      const s = hit[k], cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
      vote += (cx - xz[k][0]) * nx[k] + (cz - xz[k][1]) * nz[k] > 0 ? -1 : 1;
    }
    const side = vote >= 0 ? 1 : -1;
    let ok = true;
    for (let k = i; k <= j && ok; k += 1) {
      let d = P.probe_m;
      while (d <= most && islandNearPaint(xz[k][0] + nx[k] * side * d, xz[k][1] + nz[k] * side * d, P.clear_m, near)) d += P.probe_m;
      if (d > most) ok = false; else shift[k] = side * d;
    }
    if (!ok) for (let k = i; k <= j; k += 1) { cut[k] = 1; shift[k] = 0; }
    i = j + 1;
  }
  // Led in and out on a taper: the most any shift near asks, less a metre for every ``taper`` along.
  const led = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    if (!shift[i]) continue;
    const m = Math.abs(shift[i]), sg = Math.sign(shift[i]), reach = Math.max(P.taper_min_m, m * P.taper);
    for (let k = i; k >= 0 && st[i] - st[k] <= reach; k -= 1) { const v = m * (1 - (st[i] - st[k]) / reach); if (v > Math.abs(led[k])) led[k] = sg * v; }
    for (let k = i + 1; k < n && st[k] - st[i] <= reach; k += 1) { const v = m * (1 - (st[k] - st[i]) / reach); if (v > Math.abs(led[k])) led[k] = sg * v; }
  }
  // A line that cannot be moved clear stops short of the nose (and starts again past the tail).
  const off = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) if (cut[i]) {
    for (let k = i; k >= 0 && st[i] - st[k] <= P.lead_m; k -= 1) off[k] = 1;
    for (let k = i; k < n && st[k] - st[i] <= P.lead_m; k += 1) off[k] = 1;
  }
  const out = xz.map(([x, z], i) => [x + nx[i] * led[i], z + nz[i] * led[i]]);
  // (On the roadway as the islands built leave it, where the page knows it: kbLanePaintGround.)
  const ground = typeof kbLanePaintGround === "function" ? kbLanePaintGround : insideCarriageway;
  const keep = out.map(([x, z], i) => !off[i] && (!led[i] || (!islandNearPaint(x, z, P.clear_m * 0.5, near) && ground(x, z, MARK_W / 2))));
  for (let i = 1; i < n; i += 1) { const dl = st[i] - st[i - 1]; if (led[i]) islandPaintStats.deflected_m += dl; if (!keep[i]) islandPaintStats.cut_m += dl; }
  const lonLat = ([x, z]) => [midLon + x / metersPerLon, midLat - z / metersPerLat];
  const runs = [];
  let run = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) run.push(lonLat(out[i]));
    else { if (run.length >= 2) runs.push(run); run = []; }
  }
  if (run.length >= 2) runs.push(run);
  return { runs: runs.filter((r) => wayLength(r) > 1.0), xz: out, keep, st, hit, near };
}
//: The yellow bars across the gap where a double yellow parts round an island (each a pair of
//: lon/lat points), from two lines kbPaintAroundIslands moved point for point. Only ahead of the
//: nose (the middle between them not yet on the island) and where they stand apart by more than
//: ``hatch_from_m`` beyond the pair's own gap.
function kbCentreHatch(a, b, apart) {
  const P = ISLAND_PAINT, bars = [];
  if (!a?.xz || !b?.xz || a.xz.length !== b.xz.length) return bars;
  const n = a.xz.length, lonLat = ([x, z]) => [midLon + x / metersPerLon, midLat - z / metersPerLat];
  let next = -Infinity;
  for (let i = 0; i < n; i += 1) {
    if (a.st[i] < next || !a.keep[i] || !b.keep[i]) continue;
    const [ax, az] = a.xz[i], [bx, bz] = b.xz[i];
    const gap = Math.hypot(bx - ax, bz - az);
    if (gap - 2 * apart < P.hatch_from_m) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (islandNearPaint(mx, mz, P.clear_m, a.near)) continue;
    // Slanted: from this line to the other a little further on.
    let j = i;
    while (j + 1 < n && a.st[j] - a.st[i] < P.hatch_slant_m) j += 1;
    if (!b.keep[j] || islandNearPaint(b.xz[j][0], b.xz[j][1], P.clear_m, a.near)) continue;
    // (Only the gap between them, not the lines themselves: each bar starts and ends a line's width in.)
    const [cx, cz] = b.xz[j], L = Math.hypot(cx - ax, cz - az) || 1, ux = (cx - ax) / L, uz = (cz - az) / L, inset = MARK_W * 1.5;
    bars.push([lonLat([ax + ux * inset, az + uz * inset]), lonLat([cx - ux * inset, cz - uz * inset])]);
    next = a.st[i] + P.hatch_every_m;
  }
  islandPaintStats.hatches += bars.length;
  return bars;
}
//: The pieces of a line (lon/lat points) that are off the islands -- for paint that is not led
//: round them but stops at their kerb: a bike lane mapped through a median's nose. Within
//: ``clear`` m of an island's edge counts as on it.
function kbOffIslands(points, clear = 0.1) {
  if (!SURVEYED_ISLANDS.length || !points || points.length < 2) return [points];
  const dense = densifyWay(points, ISLAND_PAINT.step_m);
  const xz = dense.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of xz) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const near = SURVEYED_ISLANDS.filter((s) => s.x1 >= x0 - 1 && s.x0 <= x1 + 1 && s.z1 >= z0 - 1 && s.z0 <= z1 + 1);
  if (!near.length) return [points];
  const runs = [];
  let run = [];
  for (let i = 0; i < dense.length; i += 1) {
    if (!islandNearPaint(xz[i][0], xz[i][1], clear, near)) { run.push(dense[i]); continue; }
    if (i) islandPaintStats.cut_m += ISLAND_PAINT.step_m;
    if (run.length >= 2) runs.push(run);
    run = [];
  }
  if (run.length >= 2) runs.push(run);
  return runs.filter((r) => wayLength(r) > 0.5);
}
//: The same for straight pieces of paint given in x/z ([[x, z], [x, z]], module 16's lines across
//: the roadway filled to the kerbs): each cut where it runs over an island. (Those lines ran down
//: the middle of Marina Boulevard's lit median, 2,700 triangles of paint on its slab.)
function kbSegmentsOffIslands(segments, clear = 0.1, islands = SURVEYED_ISLANDS) {
  if (!islands.length) return segments;
  const out = [], step = ISLAND_PAINT.step_m;
  for (const [a, b] of segments) {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
    const near = islands.filter((s) => s.x1 >= x0 - clear && s.x0 <= x1 + clear && s.z1 >= z0 - clear && s.z0 <= z1 + clear);
    if (!near.length) { out.push([a, b]); continue; }
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
    let start = null, last = null;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (islandNearPaint(p[0], p[1], clear, near)) {
        islandPaintStats.cut_m += L / n;
        if (start && last && last !== start) out.push([start, last]);
        start = null; last = null;
        continue;
      }
      if (!start) start = p;
      last = p;
    }
    if (start && last && last !== start) out.push([start, last]);
  }
  return out;
}
//: ---- lines to the islands' noses (pure; tests/lanes_islands.test.mjs) ----
// (docs/136a) A line of the lanes' paint that ends with an island's nose straight ahead of it, over
// the roadway as the islands built leave it, is carried on to the nose: it had stopped where the
// island used to be drawn (the carriageways and their kerbs are the survey's rings', module 08),
// or a few metres short of where it stands now, with bare asphalt between -- a lane that ended
// nowhere. Not through a junction, a crossing or a cross street, nor off the road: the probe says.
const KB_NOSE = { reach_m: 10, step_m: 0.25, least_m: 0.4, back_m: 2 };
const kbNoseStats = { ends: 0, carried: 0, carried_m: 0 };
//: How far on from (x, z), heading (ux, uz), the line can be carried to meet an island:
//: ``probe(x, z)`` is "island" within the paint's clearance of one, "road" on the roadway, anything
//: else where it must stop. The distance to the last point on the road before the island, or 0.
function kbNoseAhead(x, z, ux, uz, probe, P = KB_NOSE) {
  let last = 0;
  for (let d = P.step_m; d <= P.reach_m + 1e-9; d += P.step_m) {
    const what = probe(x + ux * d, z + uz * d);
    if (what === "island") return last >= P.least_m ? last : 0;
    if (what !== "road") return 0;
    last = d;
  }
  return 0;
}
//: A line (x/z points) with each end carried on to the island's nose it heads for (kbNoseAhead),
//: or the same line. ``probeFor(ux, uz)`` gives the probe for a heading (the cross streets are read
//: across it); ``ends``: the start's (true) and the end's (false) to try.
function kbLineToNoses(xz, probeFor, P = KB_NOSE, ends = [true, false]) {
  if (!xz || xz.length < 2) return xz;
  let out = xz;
  for (const atStart of ends) {
    const n = out.length, e = atStart ? out[0] : out[n - 1];
    // Its heading out of the end, read over the last ``back_m``.
    let k = atStart ? 1 : n - 2;
    while (k > 0 && k < n - 1 && Math.hypot(out[k][0] - e[0], out[k][1] - e[1]) < P.back_m) k += atStart ? 1 : -1;
    const q = out[k], L = Math.hypot(e[0] - q[0], e[1] - q[1]);
    if (!(L > 0.2)) continue;
    const ux = (e[0] - q[0]) / L, uz = (e[1] - q[1]) / L;
    kbNoseStats.ends += 1;
    const d = kbNoseAhead(e[0], e[1], ux, uz, probeFor(ux, uz), P);
    if (!d) continue;
    kbNoseStats.carried += 1; kbNoseStats.carried_m += d;
    const tip = [e[0] + ux * d, e[1] + uz * d];
    out = atStart ? [tip, ...out] : [...out, tip];
  }
  return out;
}
//: A median opening (docs/136a): open road on a line's own heading with an island's nose ahead of
//: it and another behind it, each within ``reach_m``, the gap between them no longer than
//: ``most_m`` -- where a divided street's islands stop to let the traffic of the streets across it
//: through (Cervantes and Alhambra over Fillmore). No line of the lanes is painted there: the cross
//: street's traffic goes over it, and the junctions' tests know only the ways' own nodes, which lie
//: on the street's two halves, not in the gap. ``islandAt(x, z)``: an island (within the paint's
//: clearance) there, or null.
//: A longer gap, up to ``crossed_most_m`` (a wide or skewed junction: Cervantes meets Fillmore at a
//: slant, 33 m between the noses), is one where ``crossAt(x, z)`` -- a street across the line --
//: holds somewhere in it, looked at every ``cross_step_m``.
//: ``side_m``: how near an island a point counts as at it -- on the line's way (a nose a line passes
//: a hand to one side of, as the fill's pair at Cervantes did, is still the nose it meets) and where
//: the line itself is (a line along an island's kerb is the island's, never in an opening).
const KB_OPENING = { reach_m: 25, most_m: 25, crossed_most_m: 45, step_m: 0.5, cross_step_m: 1, side_m: 1.0 };
const kbOpeningStats = { asked: 0, open: 0, crossed: 0 };
function kbMedianOpening(x, z, ux, uz, islandAt, P = KB_OPENING, crossAt = null) {
  if (islandAt(x, z)) return false;
  const hit = (sign) => {
    for (let d = P.step_m; d <= P.reach_m + 1e-9; d += P.step_m) if (islandAt(x + sign * ux * d, z + sign * uz * d)) return d;
    return 0;
  };
  const ahead = hit(1);
  if (!ahead) return false;
  const behind = hit(-1);
  if (!(behind > 0)) return false;
  const gap = ahead + behind;
  if (gap <= P.most_m) return true;
  if (gap > P.crossed_most_m || !crossAt) return false;
  for (let d = -behind; d <= ahead; d += P.cross_step_m) if (crossAt(x + ux * d, z + uz * d)) { kbOpeningStats.crossed += 1; return true; }
  return false;
}
//: ---- lines to the islands' noses end ----
//: ---- island paint end ----
//: Stations of an inferred median left as roadway because the survey has the island there, and
//: points of the median-edge line not painted beside one.
const medianSurveyStats = { yielded: 0, edgeLinesCut: 0 };
//: ---- paint aligned (pure; tests/paint_align.test.mjs) ----
// (docs/137c) Each way paints its own lines at the offsets its own cross-section gives, and
// OpenStreetMap splits a street wherever a tag changes, so where two ways meet mid-block their
// lines met side by side: a lane line or a double yellow stepped sideways at the join, or carried
// on after a short gap a little to one side. The lines of the lanes are gathered as the ways are
// drawn and laid together once all are in (kbFlushPaintQueue): each line's end is paired with the
// end of the line of its kind that carries on from it, and
//   - a step at a join is closed: the two ends meet halfway, each eased over to it on a taper of
//     ``per_m`` along for each metre across (MUTCD's shifting taper, L = W S^2 / 60 at 25 mph,
//     shared between the two), a step under ``snap_m`` is simply joined;
//   - a short piece between a junction and the join (a way split a few metres into the block) is
//     moved over whole to the line it joins, so the change happens in the junction, not mid-block;
//   - a gap in the middle of a block (no junction in it) with the line resuming to one side gets
//     the same taper either side of the gap;
//   - across a junction nothing is done: that is where the change belongs.
// Never across an island, off the roadway, or between lines of different kinds.
// Kill switch: ``globalThis.__kerbsidePaint1218 = false``.
const KB_ALIGN = { face_deg: 15, back_m: 2, overlap_m: 4.5, gap_m: 30, side_m: { white: 1.25, yellow: 3.0 },
  snap_m: 0.05, per_m: 10, taper_least_m: 3, taper_most_m: 20, short_m: 30, short_side_m: 0.15,
  junction_reach_m: 8, step_m: 1, stub_m: 1.0, transition_m: 0.5 };
const kbAlignStats = { lines: 0, ends: 0, pairs: 0, across: 0, snapped: 0, tapered: 0, shifted: 0, closed: 0, stubs: 0, most_m: 0 };
const kbPaint1218On = () => globalThis.__kerbsidePaint1218 !== false;
//: Lines: [{ pts: [[x, z], ...] (metres), fam, kind, fixed }] -- ``fixed`` lines (a transition's
//: taper) are never moved, and an end of another line at one of theirs is taken. ``junctionAt(x, z,
//: ux, uz)``: a junction, a crossing or a cross street there; ``roadAt(x, z)``: the roadway (an
//: island is not). Each line's ``pts`` replaced where it moved; ``drop`` set on a piece left under
//: ``stub_m``. Returns the stats of this pass.
function kbAlignPaintLines(lines, junctionAt = () => false, roadAt = () => true, P = KB_ALIGN) {
  const st = { lines: lines.length, ends: 0, pairs: 0, across: 0, snapped: 0, tapered: 0, shifted: 0, closed: 0, stubs: 0, most_m: 0 };
  const lenOf = (pts) => { let s = 0; for (let i = 1; i < pts.length; i += 1) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const endOf = (L, li, atStart) => {
    const pts = L.pts, n = pts.length, e = atStart ? pts[0] : pts[n - 1];
    let k = atStart ? 1 : n - 2;
    while (k > 0 && k < n - 1 && Math.hypot(pts[k][0] - e[0], pts[k][1] - e[1]) < P.back_m) k += atStart ? 1 : -1;
    const q = pts[k], d = Math.hypot(e[0] - q[0], e[1] - q[1]);
    if (!(d > 0.2)) return null;
    return { li, atStart, x: e[0], z: e[1], ux: (e[0] - q[0]) / d, uz: (e[1] - q[1]) / d };
  };
  const ends = [];
  lines.forEach((L, li) => { L.len = L.pts && L.pts.length >= 2 ? lenOf(L.pts) : 0; if (L.len < 0.5) return; for (const atStart of [true, false]) { const e = endOf(L, li, atStart); if (e) ends.push(e); } });
  st.ends = ends.length;
  const CELL = 16, grid = new Map();
  ends.forEach((E, i) => { const k = `${Math.floor(E.x / CELL)}:${Math.floor(E.z / CELL)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const around = (x, z, r, fn) => { for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix += 1) for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz += 1) for (const j of grid.get(`${ix}:${iz}`) || []) fn(j); };
  // An end at a fixed line's end (a transition's taper begins there) is already joined.
  const taken = new Uint8Array(ends.length);
  ends.forEach((E, i) => { if (lines[E.li].fixed) { taken[i] = 1; around(E.x, E.z, P.transition_m, (j) => { const F = ends[j]; if (!lines[F.li].fixed && lines[F.li].fam === lines[E.li].fam && Math.hypot(F.x - E.x, F.z - E.z) <= P.transition_m) taken[j] = 1; }); } });
  const face = Math.cos((P.face_deg * Math.PI) / 180);
  const cands = [];
  ends.forEach((E, i) => {
    if (taken[i]) return;
    const A = lines[E.li], most = P.side_m[A.fam] ?? 1.25;
    around(E.x, E.z, P.gap_m, (j) => {
      if (j <= i || taken[j]) return;
      const F = ends[j], B = lines[F.li];
      if (F.li === E.li || B.fam !== A.fam || B.kind !== A.kind) return;
      if (E.ux * F.ux + E.uz * F.uz > -face) return;
      const dx = F.x - E.x, dz = F.z - E.z, along = dx * E.ux + dz * E.uz, side = -dx * E.uz + dz * E.ux;
      if (along < -P.overlap_m || along > P.gap_m || Math.abs(side) > most) return;
      // (From F's side as well: the two see each other the same way round.)
      const back = -(dx * F.ux + dz * F.uz);
      if (back < -P.overlap_m || back > P.gap_m) return;
      cands.push({ i, j, along, side, score: Math.abs(side) * 3 + Math.abs(along) * 0.1 });
    });
  });
  cands.sort((p, q) => p.score - q.score);
  const pairs = [];
  for (const c of cands) {
    if (taken[c.i] || taken[c.j]) continue;
    const E = ends[c.i], F = ends[c.j];
    // Nothing between them but roadway, and no junction: the change across a junction is the
    // junction's, and a gap over an island is the island's.
    let blocked = false, through = false;
    if (c.along > P.step_m) {
      const n = Math.ceil(c.along / P.step_m);
      for (let k = 1; k < n && !blocked; k += 1) {
        const x = E.x + ((F.x - E.x) * k) / n, z = E.z + ((F.z - E.z) * k) / n;
        if (junctionAt(x, z, E.ux, E.uz)) through = true;
        if (!roadAt(x, z)) blocked = true;
      }
    }
    if (blocked) continue;
    taken[c.i] = taken[c.j] = 1;
    if (through) { st.across += 1; continue; }
    pairs.push(c);
  }
  // Two pairs side by side (a double yellow's two lines) keep their order across: crossed, swapped.
  const byCell = new Map();
  pairs.forEach((c, p) => { const E = ends[c.i], k = `${Math.round(E.x)}:${Math.round(E.z)}`; if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(p); });
  for (let p = 0; p < pairs.length; p += 1) for (let ox = -1; ox <= 1; ox += 1) for (let oz = -1; oz <= 1; oz += 1) for (const q of byCell.get(`${Math.round(ends[pairs[p].i].x) + ox}:${Math.round(ends[pairs[p].i].z) + oz}`) || []) {
    if (q <= p) continue;
    const a = pairs[p], b = pairs[q], Ea = ends[a.i], Eb = ends[b.i], Fa = ends[a.j], Fb = ends[b.j];
    if (lines[Ea.li].fam !== lines[Eb.li].fam || Math.hypot(Ea.x - Eb.x, Ea.z - Eb.z) > 0.6 || Math.hypot(Fa.x - Fb.x, Fa.z - Fb.z) > 0.6) continue;
    const sE = -(Eb.x - Ea.x) * Ea.uz + (Eb.z - Ea.z) * Ea.ux, sF = -(Fb.x - Fa.x) * Ea.uz + (Fb.z - Fa.z) * Ea.ux;
    if (sE * sF < 0) { const t = a.j; a.j = b.j; b.j = t; }
  }
  // What each line is to have done: a whole move, and at each end a lateral ease and a closure.
  const ops = new Map();
  const opsOf = (li) => { if (!ops.has(li)) ops.set(li, { shift: null, ends: [] }); return ops.get(li); };
  const otherEndJunction = (E) => {
    const L = lines[E.li], o = endOf(L, E.li, !E.atStart);
    if (!o) return false;
    for (let d = 0; d <= P.junction_reach_m; d += 1) if (junctionAt(o.x + o.ux * d, o.z + o.uz * d, o.ux, o.uz)) return true;
    return false;
  };
  const pairedEnd = new Set(pairs.flatMap((c) => [`${ends[c.i].li}:${ends[c.i].atStart}`, `${ends[c.j].li}:${ends[c.j].atStart}`]));
  for (const c of pairs) {
    const E = ends[c.i], F = ends[c.j], A = lines[E.li], B = lines[F.li];
    const dx = F.x - E.x, dz = F.z - E.z;
    const along = dx * E.ux + dz * E.uz, side = -dx * E.uz + dz * E.ux;   // F from E: on, and to E's left
    const nx = -E.uz, nz = E.ux;
    st.pairs += 1; st.most_m = Math.max(st.most_m, +Math.abs(side).toFixed(2));
    const join = along <= P.step_m * 1.5;
    // A short piece from a junction to the join moves over whole (the change is the junction's).
    if (join && Math.abs(side) >= P.short_side_m) {
      const pick = [[E, A, F, 1], [F, B, E, -1]].filter(([X, LX]) => !LX.fixed && LX.len <= P.short_m
        && !pairedEnd.has(`${X.li}:${!X.atStart}`) && otherEndJunction(X))
        .sort((p, q) => p[1].len - q[1].len)[0];
      if (pick) {
        const [X, LX, , sgn] = pick, mx = nx * side * sgn, mz = nz * side * sgn;
        if (LX.pts.every(([x, z]) => roadAt(x + mx, z + mz)) && !opsOf(X.li).shift) {
          opsOf(X.li).shift = [mx, mz];
          // (And the ends meet: X's end carried on to Y's, or cut back to it.)
          const Yp = X === E ? F : E;
          opsOf(X.li).ends.push({ atStart: X.atStart, lat: null, target: [Yp.x, Yp.z], ux: X.ux, uz: X.uz });
          st.shifted += 1; st.closed += 1;
          continue;
        }
      }
    }
    const half = side / 2;
    const small = Math.abs(side) < P.snap_m;
    const L = small ? 0 : Math.min(P.taper_most_m, Math.max(P.taper_least_m, P.per_m * Math.abs(half)));
    if (small) st.snapped += 1; else st.tapered += 1;
    // E's line eased toward F by half the step, F's toward E by the other half; at a join both
    // then end at the point halfway between (a step under the snap: only that).
    const target = join ? [(E.x + F.x) / 2, (E.z + F.z) / 2] : null;
    if (join) st.closed += 1;
    opsOf(E.li).ends.push({ atStart: E.atStart, lat: small ? null : [nx * half, nz * half], L, target, ux: E.ux, uz: E.uz });
    opsOf(F.li).ends.push({ atStart: F.atStart, lat: small ? null : [-nx * half, -nz * half], L, target, ux: F.ux, uz: F.uz });
  }
  // Applied: each moved line densified to a metre (a taper needs its vertices), moved, closed.
  const dense = (pts) => { const o = [pts[0]]; for (let i = 1; i < pts.length; i += 1) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.0)); for (let k = 1; k <= n; k += 1) o.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); } return o; };
  for (const [li, op] of ops) {
    const Ln = lines[li];
    let pts = op.ends.some((e) => e.lat && e.L > 0) ? dense(Ln.pts) : Ln.pts.map((p) => p.slice());
    if (op.shift) pts = pts.map(([x, z]) => [x + op.shift[0], z + op.shift[1]]);
    // Distance of each vertex from either end.
    const s = [0]; for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = s[s.length - 1];
    for (const e of op.ends) {
      if (!e.lat) continue;
      const L = e.L > 0 ? Math.min(e.L, total * (op.ends.length > 1 ? 0.45 : 0.9)) : 0;
      for (let i = 0; i < pts.length; i += 1) {
        const d = e.atStart ? s[i] : total - s[i];
        let w;
        if (L <= 0) w = d < 1e-6 ? 1 : 0;
        else { if (d >= L) continue; const u = 1 - d / L; w = u * u * (3 - 2 * u); }
        pts[i] = [pts[i][0] + e.lat[0] * w, pts[i][1] + e.lat[1] * w];
      }
    }
    // The closures: an end cut back to its target (where it is past it, along its own way out) or
    // carried on to it.
    for (const e of op.ends) {
      if (!e.target) continue;
      const [mx, mz] = e.target, past = (p) => (p[0] - mx) * e.ux + (p[1] - mz) * e.uz;
      const endI = () => (e.atStart ? 0 : pts.length - 1), inI = () => (e.atStart ? 1 : pts.length - 2);
      while (pts.length > 2 && past(pts[inI()]) > 1e-6) { if (e.atStart) pts.shift(); else pts.pop(); }
      const pe = pts[endI()], pi = pts[inI()], de = past(pe), di = past(pi);
      if (de > 1e-6 && di < de) { const t = de / (de - di); pts[endI()] = [pe[0] + (pi[0] - pe[0]) * t, pe[1] + (pi[1] - pe[1]) * t]; }
      const q = pts[endI()];
      if (Math.hypot(q[0] - mx, q[1] - mz) > 0.01) { if (past(q) < -0.01) { if (e.atStart) pts.unshift([mx, mz]); else pts.push([mx, mz]); } else pts[endI()] = [mx, mz]; }
    }
    Ln.pts = pts;
    Ln.moved = true;
  }
  for (const Ln of lines) if (!Ln.fixed && Ln.pts && Ln.pts.length >= 2 && lenOf(Ln.pts) < P.stub_m) { Ln.drop = true; st.stubs += 1; }
  return st;
}
//: A line's end set where the stop line is: ``back_m`` (the stop bar's 1.2 m behind the crosswalk
//: and its 0.45 m) short of the crosswalk it heads into, cut back to it or carried on to it -- the
//: line had stopped 0.6 m from the crossing (over the bar laid later) or wherever the junction's
//: radius ran out, metres short. ``crossingAt(x, z)``: on a crosswalk's paint; ``roadOk(x, z, ux,
//: uz)``: roadway a line heading (ux, uz) may be carried over (no cross street, island or box). Looked for
//: within ``reach_m`` ahead; carried on no more than ``most_m``. The points, or the same points.
const KB_END_AT_BAR = { back_m: 1.65, reach_m: 10, most_m: 6, step_m: 0.25, least_m: 0.2 };
function kbEndAtStopLine(pts, atStart, crossingAt, roadOk, P = KB_END_AT_BAR) {
  if (!pts || pts.length < 2) return pts;
  const n = pts.length, e = atStart ? pts[0] : pts[n - 1];
  let k = atStart ? 1 : n - 2;
  while (k > 0 && k < n - 1 && Math.hypot(pts[k][0] - e[0], pts[k][1] - e[1]) < 2) k += atStart ? 1 : -1;
  const q = pts[k], L = Math.hypot(e[0] - q[0], e[1] - q[1]);
  if (!(L > 0.5)) return pts;
  const ux = (e[0] - q[0]) / L, uz = (e[1] - q[1]) / L;
  // Where the crosswalk's near edge is, along the line from its end (negative: the end is on it).
  let edge = null;
  if (crossingAt(e[0], e[1])) {
    for (let d = P.step_m; d <= P.reach_m; d += P.step_m) if (!crossingAt(e[0] - ux * d, e[1] - uz * d)) { edge = -d + P.step_m / 2; break; }
  } else {
    for (let d = P.step_m; d <= P.reach_m; d += P.step_m) {
      const x = e[0] + ux * d, z = e[1] + uz * d;
      if (crossingAt(x, z)) { edge = d - P.step_m / 2; break; }
      if (!roadOk(x, z, ux, uz)) break;
    }
  }
  if (edge === null) return pts;
  const want = edge - P.back_m;              // how far on the end is to go (negative: back)
  if (Math.abs(want) < P.least_m) return pts;
  if (want > 0) {
    if (want > P.most_m) return pts;
    const tip = [e[0] + ux * want, e[1] + uz * want];
    return atStart ? [tip, ...pts] : [...pts, tip];
  }
  // Cut back -want along the line (never below 1 m of it left).
  const out = atStart ? pts.slice() : pts.slice().reverse();
  let cut = -want, total = 0;
  for (let i = 1; i < out.length; i += 1) total += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
  if (total - cut < 1) return pts;
  while (out.length >= 2 && cut > 1e-6) {
    const a = out[0], b = out[1], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg <= cut) { out.shift(); cut -= seg; continue; }
    out[0] = [a[0] + ((b[0] - a[0]) * cut) / seg, a[1] + ((b[1] - a[1]) * cut) / seg];
    cut = 0;
  }
  return atStart ? out : out.reverse();
}
//: ---- paint aligned end ----
//: The lines of the lanes waiting to be laid together (kbPaintLine, kbFlushPaintQueue): each
//: { points (lon/lat), width, color, y, opts, key, kind, fam, fixed, lift }.
const KB_PAINT_QUEUE = [];
let kbPaintQueueOpen = false;
//: A line of the lanes' paint: laid now, or -- while the streets are drawn -- queued to be laid with
//: the rest once all are in, aligned (kbAlignPaintLines).
function kbPaintLine(points, width, color, y, opts, key, kind, fixed = false) {
  if (kbPaintQueueOpen && kbPaint1218On() && points && points.length >= 2) {
    const fam = color === 0xd8a92e ? "yellow" : "white";
    KB_PAINT_QUEUE.push({ points, width, color, y, opts: opts || {}, key, kind, fam, fixed, lift: WAY_LIFT });
    return;
  }
  const line = paintedLine(points, width, color, y, opts || {});
  if (line) addMerged(key, line, "marking");
}
function kbFlushPaintQueue() {
  kbPaintQueueOpen = false;
  const items = KB_PAINT_QUEUE.splice(0);
  if (!items.length) return kbAlignStats;
  const t0 = performance.now();
  const lines = items.map((it) => ({ pts: it.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }), fam: it.fam, kind: it.kind, fixed: it.fixed }));
  const junctionAt = (x, z, ux, uz) => insideIntersection(x, z) || (typeof insideJunctionBox === "function" && insideJunctionBox(x, z))
    || (typeof onMappedCrossing === "function" && onMappedCrossing(x, z))
    || (typeof kbOpeningAt === "function" && kbOpeningAt(x, z, ux, uz))
    || Boolean(crosswiseCarriagewayAt(x, z, Math.atan2(uz, ux), 0.2, null, false));
  const roadAt = (x, z) => (typeof kbRoadwayAt === "function" ? kbRoadwayAt(x, z, MARK_W / 2) : insideCarriageway(x, z, MARK_W / 2));
  let st = null;
  try { st = kbAlignPaintLines(lines, junctionAt, roadAt); } catch (error) { console.warn("kerbside: paint alignment skipped", error); }
  if (st) Object.assign(kbAlignStats, st);
  // Each line's ends where the stop line is before a crosswalk (kbEndAtStopLine).
  if (st && typeof crossingClearAt === "function") {
    const crossingAt = (x, z) => crossingClearAt(x, z, 0, 0) !== null;
    let moved = 0;
    lines.forEach((L) => {
      if (L.fixed || L.drop || !L.pts || L.pts.length < 2) return;
      const roadOk = (x, z, ux, uz) => roadAt(x, z) && !(typeof insideJunctionBox === "function" && insideJunctionBox(x, z))
        && !crosswiseCarriagewayAt(x, z, Math.atan2(uz, ux), 0.2, null, false);
      let pts = L.pts;
      for (const atStart of [true, false]) {
        const next = kbEndAtStopLine(pts, atStart, crossingAt, roadOk);
        if (next !== pts) { pts = next; moved += 1; }
      }
      if (pts !== L.pts) { L.pts = pts; L.moved = true; }
    });
    kbAlignStats.endsAtStopLine = moved;
  }
  const keep = WAY_LIFT;
  items.forEach((it, k) => {
    const L = lines[k];
    if (st && L.drop) return;
    const points = st && L.moved ? L.pts.map(([x, z]) => lonLatFromXZ(x, z)) : it.points;
    WAY_LIFT = it.lift;
    const line = paintedLine(points, it.width, it.color, it.y, it.opts);
    if (line) addMerged(it.key, line, "marking");
  });
  WAY_LIFT = keep;
  kbAlignStats.ms = Math.round(performance.now() - t0);
  return kbAlignStats;
}
window.kerbsidePaintAlign = () => ({ on: kbPaint1218On(), ...kbAlignStats });
window.kerbsideMedianSurvey = () => ({ ...medianSurveyStats, islands: SURVEYED_ISLANDS.length });

const DRAW_ORDER = DATA.ways.slice().sort((a, b) => {
  const rank = (w) => w.kind === "divider" ? 2
    : (w.kind === "sidewalk" || w.kind === "path" ? 0 : 1);
  return rank(a) - rank(b);
});
let builtWays = 0;
// (The lines of the lanes gathered as the ways are drawn and laid together after: docs/137c.)
kbPaintQueueOpen = kbPaint1218On();
//: The footpaths, laid once the streets, their walks and the frontage fill are down: each is cut
//: where it meets that pavement (pathCutAt), which is not known until it is laid.
const deferredPaths = [];
for (const way of DRAW_ORDER) {
 // The budget is asked after every way, not every thirty-second: a run of thirty-two buildings
 // was a third of a second of a walking frame. Asking only reads the clock.
 ++builtWays; if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame(`Building the streets: ${Math.round(100 * builtWays / DRAW_ORDER.length)}%`);
 const centralDeck = CENTRAL_FREEWAY_WAYS.includes(way) ? centralFreewayProfile(way) : null;
 WAY_LIFT = centralDeck || BRIDGE_LIFTS.get(way) || (["street","sidewalk","path","wall"].includes(way.kind)
   && !way.bridge && !(Number(way.layer)>0) && wayFollowsCut(way) ? cutRibbonLiftAt
   : way.kind === "crossing" && way.points && way.points.length >= 2 ? lineLiftFor(way.points) : null);
 if (way.kind === "street" && (centralDeck || BRIDGE_LIFTS.get(way))) registerElevatedWay(way, WAY_LIFT);
 if (way.kind === "beach") {
 const shape = footprintShape(way.points);
 if (shape) {
 const geom = new THREE.ShapeGeometry(shape);
 geom.rotateX(-Math.PI / 2);
 const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({
 map: SAND, color: 0xffffff, roughness: 0.96, metalness: 0.0,
 side: THREE.DoubleSide,
 }));
 mesh.position.y = BEACH_Y;
 mesh.userData.surface = "beach";
 mesh.userData.liftedOntoGround = true;   // the beach is at the water's edge, not on the hill
 groups.ground.add(mesh);
 }
 continue;
 }
 if (way.kind === "pier") {
 // A pier's deck: scored concrete, lifted onto the ground the grid has under it (the quay's
 // height, carried out along the pier), so it stands over the water at the quay's level.
 const shape = footprintShape(way.points);
 if (shape) {
 const geom = new THREE.ShapeGeometry(shape);
 geom.rotateX(-Math.PI / 2);
 const uv = geom.getAttribute("uv"), pos = geom.getAttribute("position");
 for (let i = 0; i < uv.count; i += 1) uv.setXY(i, pos.getX(i) / 1.5, pos.getZ(i) / 1.5);
 const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({
 map: SIDEWALK, color: 0xd8d8d4, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide,
 }));
 mesh.position.y = PIER_DECK_Y;
 mesh.userData.surface = "pier";
 groups.ground.add(mesh);
 }
 continue;
 }
 if (way.kind === "water") {
    // The bay, the lagoon and Aquatic Park. Nothing in the query reached them before, so the
    // whole northern edge of the corridor was drawn as ground. Where the grid has a measured
    // waterline the sea is the ground's own (the waterline pass set the grid to the surface
    // under these very polygons), and a sheet laid over it a centimetre up is a second plane
    // the depth buffer cannot tell from the first a few kilometres out: the bands off the
    // coastline were long shards of darker water from any height.
    if (LANDWATER || (TERRAIN && TERRAIN.meta.waterline && TERRAIN.meta.waterline.surface_m !== null
        && TERRAIN.meta.waterline.surface_m !== undefined)) continue;
    const shape = footprintShape(way.points);
    if (shape) {
      const geom = new THREE.ShapeGeometry(shape);
      geom.rotateX(-Math.PI / 2);
      // Flat and matte rather than polished. At 0.28 roughness the near water went almost black
      // whenever it was seen at a grazing angle with the sun off to one side -- which from a
      // quay is most of the time -- so the cove read as a hole while the far bay read as water.
      // A rougher, lighter surface loses the mirror and keeps the colour from every angle.
      const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({
        color: 0x2c6187, roughness: 0.62, metalness: 0.04,
        envMapIntensity: 0.5, side: THREE.DoubleSide,
      }));
      mesh.position.y = WATER_Y;
      // Water is at sea level and stays there: lifted onto the terrain it stood over the
      // hillside as a sheet of reflecting blue wherever its polygon ran inland.
      mesh.userData.surface = "water";
      mesh.userData.liftedOntoGround = true;
      groups.streets.add(mesh);
    }
    continue;
  }
  if (way.kind === "divider") {
    if (!way.points || way.points.length < 2 || !dividerFootprintIsRoadborne(way)) continue;
    // (A closed one is an island: laid with the survey's islands as one shape, module 16.)
    const islandRing = typeof dividerIslandRing === "function" ? dividerIslandRing(way) : null;
    if (islandRing && islandRing.length >= 3) { DIVIDER_ISLAND_RINGS.push(islandRing); continue; }
    const divider = dividerBlockMesh(way, ROAD_TOP_M);
    if (divider) addMerged("divider:block", divider, "divider_block");
    continue;
  }
  if (way.kind === "poi" || way.kind === "coastline") continue;
  // A parking aisle on a mapped lot is the lot's surface (fold_parking_aisles_into_lots); it
  // fell through to the street branch here and was drawn as a six-metre road across the lot.
  if (way.kind === "parking_aisle") continue;
  if (way.kind === "wall") {
    // A wall the map draws along a tunnel's cut is that cut's retaining wall, which addCutWalls
    // builds to the cut's own road and the ground above it; stood on the ground here it leaned
    // across the cut, its foot on the road and its head on the hill.
    if (insideCutBand(way)) continue;
    const wall = addWall(way);
    if (wall) addMerged(`wall:${wallFinishOf(way)}`, wall, "mapped_wall");
    continue;
  }
  if (way.kind === "parking_lot") {
    const lot = addParkingLot(way);
    if (lot) groups.streets.add(lot);
    continue;
  }
  if (way.kind === "building" && isTransitCanopy(way)) {
    TRANSIT_CANOPIES.push(way);
    continue;
  }
  if (way.kind === "building") {
    // This OSM footprint is the Posey headhouse around the tunnel mouth, not a solid
    // obstruction. The dedicated arched portal already represents its street face.
    if (mappedTubePortalBuilding(way)) continue;
    // On the ground, where a footprint is. At 1.8 m it was a plate floating at head height
    // through the middle of every building.
    // The flat footprint under a building is the fallback for one that has no 3D mesh. Drawn
    // for the covered ones too it is 15,213 slabs lying under 15,213 buildings, entirely hidden
    // and entirely paid for: sixteen thousand draw calls a frame that cannot be seen.
    if (way.covered) { dropEditedWallGarages(way); dropStorefrontGarages(way); }
    // Every building that has a footprint stands, surveyed or not. One outside the survey's
    // coverage (``covered`` false: 41 in the Marina -- the houses of Casa Way and Rico Way, the
    // park buildings at Moscone) was left as a faint plate on the ground, and the city put its
    // door there all the same: a door standing in the air (2026-11-19). Its height is the
    // city's lidar's, its walls the plain ones of its kind.
    const building = buildingMesh(way);
    if (!building) {
      const base = footprintMesh(way.points, way.covered ? 0x2b4148 : 0x1b2a2f,
                                 way.covered ? 0.42 : 0.18, 0.04);
      if (base) addMerged("footprint", base, "footprint");
    }
    if (!way.covered && building && building.isObject3D) groups.mapped3d.add(building);
    if (way.covered) {
      if (building && building.isObject3D) groups.mapped3d.add(building);
      // A dropped kerb outside means a way in. The city records 14,130 of these against
      // buildings in this corridor, with the width of each.
      for (const opening of way.garages || []) {
        const panel = garagePanel(opening, opening.colour ? new THREE.Color(liftSampledColour(opening.colour)).getHex()
          : way.colour !== undefined ? new THREE.Color(way.colour).getHex() : 0x9aa0a4);
        // Fourteen thousand garage doors, six styles between them, tinted to their building.
        // The tint is already in the texture, so keying on that merges them down to the number
        // of distinct doors the city actually has rather than the number of openings.
        if (panel) {
          // (No pad of "wall made good" round it: the house's own wall runs to its edge.)
          rememberGarageDoor(panel, way.osm_id, opening); addMerged("garage", panel, "garage");
        }
        // The dropped kerb itself is made after the pavements are merged, in
        // dropKerbsAtDriveways: the pavement is let down, not a ramp laid on it.
      }
    }
    continue;
  }
  if (way.busway && way.points && way.points.length > 1) {
    // The busway's lanes painted red the way a bike lane is painted green, stopped at each
    // junction's box so the crosswalks run across it unbroken. The way still draws its own
    // asphalt below. It stands a few centimetres clear of the asphalt rather than one: the
    // carriageways' ribbons are long flat triangles laid on a hill, and between their vertices
    // they rise through a red that follows the ground -- the lane came out in torn patches.
    let run = [];
    const paintRun = () => {
      if (run.length > 1) {
        const fill = ribbon(run, Math.max(3.0, (way.road_m || 7.2) - 0.5), 0xa23a2c, 1.0, ROAD_TOP_M + 0.034, 0.012, "busway");
        if (fill) addMerged("busway:fill", fill, "busway");
      }
      run = [];
    };
    const dense = densifyWay(way.points, 1.5);
    dense.forEach((point, i) => {
      const [x, y] = xy(point[0], point[1]);
      const [px, py] = xy(...dense[Math.max(0, i - 1)]), [qx, qy] = xy(...dense[Math.min(dense.length - 1, i + 1)]);
      if (insideJunctionBox(x, -y) || medianCrossStreetAt(x, -y, qx - px, -(qy - py))) paintRun(); else run.push(point);
    });
    paintRun();
  }
  if (way.kind === "cycleway") {
    // A cycle track mapped as its own way (a road's cycleway=separate): the green and its two
    // edge lines, at road level, joined onto the lanes that run into it. No carriageway, no
    // kerbs, no footways -- it is a lane, not a street.
    if (!way.points || way.points.length < 2) continue;
    const trackWidth = way.track_m || (way.oneway && way.oneway !== "no" ? BIKE_LANE_M : BIKE_TRACK_TWO_WAY_M);
    let lane = densifyWay(way.points, 2.0);
    const [sx, sy] = xy(lane[0][0], lane[0][1]);
    const [ex, ey] = xy(lane[lane.length - 1][0], lane[lane.length - 1][1]);
    const joinStart = bikeLaneJoinTarget(sx, -sy, ...laneEndDirection(lane, true));
    const joinEnd = bikeLaneJoinTarget(ex, -ey, ...laneEndDirection(lane, false));
    if (joinStart) lane = blendLaneEnd(lane, joinStart, true);
    if (joinEnd) lane = blendLaneEnd(lane, joinEnd, false);
    // (Stopped at an island's kerb, not painted over its slab: kbOffIslands.)
    for (const piece of kbOffIslands(lane)) {
      const fill = ribbon(piece, trackWidth, 0xffffff, 1.0, ROAD_TOP_M + 0.010, 0.012, "bike");
      if (fill) addMerged("bike:fill", fill, "bike");
    }
    for (const side of [1, -1]) {
      for (const piece of kbOffIslands(offsetWay(lane, side * bikePaintEdgeOffset(trackWidth)))) {
        const edge = paintedLine(piece, BIKE_EDGE_W_M, 0xf2f5ef, ROAD_TOP_M + 0.030);
        if (edge) addMerged("bike:edge", edge, "marking");
      }
    }
    continue;
  }
  const isPath = way.kind === "path";
  // A path across a plaza the map draws as paving (Union Square): the paving is the path. Laid
  // as kerb-height slabs on it, nineteen footways crossed and overlapped in a tangle of edges.
  if (isPath && pathInsidePlaza(way)) continue;
  // A short path mapped over the carriageway is a crossing (its markings are the crossing's
  // own): drawn as a kerb-height slab it lay diagonally across Powell and Post.
  if (isPath && pathMostlyOnRoad(way)) continue;
  // A footpath mapped along a street on the street's own walk: the walk is drawn already.
  if (isPath && !pathHasOwnMaterial(way) && pathAlongKerbsideWalk(way)) continue;
  const isCrossing = way.kind === "crossing";
  // A few OpenStreetMap ways tagged as crossings run the length of a block -- a path across a
  // plaza, a mis-tagged footway. Painted as ladders they laid bars clear across the scene.
  // (One the city's inventory records and the aerial photograph shows is drawn, long as it is:
  // the ladder across the wide mouth of Avila and Casa at Marina Boulevard is 44 m between its
  // pavements. Module 00 kbApplyAerialReview.)
  if (isCrossing && wayLength(way.points) > (way.aerial_confirmed ? CROSSING_CONFIRMED_MAX_M : 40)) continue;
  const isSidewalk = way.kind === "sidewalk";
  // A mapped sidewalk along a street's own kerbside walk: the street lays it, kerb to property
  // line, at its height (addKerbsidePavement); drawn again it was a second slab on the first.
  if (isSidewalk && typeof mappedSidewalkIsStreetWalk === "function" && mappedSidewalkIsStreetWalk(way)) continue;
  // White for everything: the value now comes from the texture, and tinting a photograph of
  // concrete amber to say "this is a crossing" was a legend, not a street.
  // (But a school crossing's ladder is yellow paint: read off the aerial photograph, module 00.)
  const color = isCrossing && way.crossing_colour === "yellow" ? CROSSING_SCHOOL_YELLOW : 0xffffff;
  // Widths from San Francisco's own records where it has them: the surveyed footway width for
  // this segment and side, and the carriageway left over after both footways are taken out of
  // the recorded right of way. Every street used to be eight metres wide and every footway
  // 3.6, which made Grant Avenue and Van Ness the same street.
  // A San Francisco crosswalk band is about twelve feet, not seventeen. The extra width made
  // the bars sparse and the whole marking read as a couple of stripes.
  if (isUndergroundWay(way)) continue;
  // A path whose evidence names a material other than the footway concrete it was always drawn
  // in is laid in that material, run by run. Every other path keeps the pavement treatment --
  // kerb height, trimming at corners, crossing replacements -- exactly as before.
  if (isPath && pathHasOwnMaterial(way)) {
    deferredPaths.push({ lift: WAY_LIFT, draw: () => renderPedestrianPath(way) });
    continue;
  }
  const widthMeters = isCrossing ? (way.crossing_m || 3.7)
    : isSidewalk ? renderedWalkWidth(way, 3.6)
    : isPath ? 2.4
    : renderedRoadWidth(way);
  const renderPoints = densifyWay(way.points);
  if (centralDeck) addCentralFreewayDetails(way, renderPoints, widthMeters, centralDeck);
  // A road tunnel: its two mouths, and nothing at the surface between them.
  if (isRoadTunnel(way)) {
    const bore = addTunnel(way, renderPoints, widthMeters, ROAD_TOP_M);
    if (bore) groups.streets.add(bore);
    continue;
  }
 const surfacePoints = isCrossing ? crossingReachesIslands(crossingOverDividers(crossingRectanglePoints(renderPoints)), way.osm_id, way.points)
 : (isSidewalk || isPath) ? trimWalkwayForCorners(renderPoints, widthMeters) : renderPoints;
  // This kerb, not the city's median kerb. Four thousand nine hundred of these carry their own
  // measured height, spread from 60 to 445 mm; the fallback is the corridor median.
  // A measured kerb that is taller than any kerb is a measurement of something else -- a
  // planter wall, a step, a bank of ground the lidar's plane fit ran up. The record keeps its
  // number; the pavement is drawn no taller than a kerb can be, since at 445 mm a footway
  // read as a raised slab with a face you could sit on.
  const KERB = renderedKerbHeight(way);
  // Opaque, because these are surfaces rather than overlays. Once the kerb was built at its
  // measured 126 mm the old 0.62 made the footway a faint film on dark ground and it read as
  // missing -- the geometry was right and the material was still drawn like a diagram.
  const opacity = 1.0;
  // Heights are metres of actual street. They used to be chosen for legibility from above --
  // a footway was a 1.4 m slab floating 4.5 m up, and the measured-kerb band was a 5.5 m slab
  // three storeys in the air. Read from a bird's eye that was merely stylised; walked at street
  // level it made every footway taller than the person on it.
  const roadTop = ROAD_TOP_M;
  const surfaceY = isCrossing ? roadTop + 0.02
    : (isSidewalk || isPath) ? roadTop + KERB / 2 : roadTop / 2;
  const surfaceThickness = isCrossing ? 0.02 : (isSidewalk || isPath) ? KERB : roadTop;
 // A mapped sidewalk is the street's own walk, drawn as the kerbside walk is ("walk": its
 // concrete, its squares) however narrow it is mapped: as a narrow walk it lay over the kerbside
 // walk in another shade, a brown band along the shops on Chestnut (2026-11-21). A footpath
 // narrower than a walk is a narrow walk.
 const surfaceKind = isCrossing ? crossingMarkingKind(way)
  : isSidewalk ? "walk" : isPath ? (widthMeters <= NARROW_WALK_M ? "walk_narrow" : "walk") : "road";
  if (isCrossing && !shouldDrawCrossing(surfacePoints, widthMeters, surfaceKind ? null : "unmarked")) continue;
    // Continental unless we positively know otherwise. San Francisco has been converting its
    // marked crossings to ladders for years, and the inventory is demonstrably incomplete --
    // 598 of its points sit near no mapped crossing at all, which is the two datasets
    // disagreeing about where a crossing is rather than evidence that one is plain. The
  // ``continental`` flag still records the 817 the city confirms.
  if (isSidewalk || isPath) {
    addSidewalkCrossingReplacements(renderPoints, roadTop + 0.024);
    // walk_m is often inherited from the neighbouring street record, not a survey
    // of this mapped footway's position. Preserve that record, but fit *every*
    // placed ribbon to the measured carriageway; a valid width cannot justify
    // laying its inner edge over asphalt and hiding a crossing.
    // A footpath off the streets and their walks only (pathRunsOffStreets), once they are laid:
    // it ends at the pavement's edge, and the pavement carries on whole past it.
    const lay = (pieces) => {
      for (const piece of pieces) {
        if (!piece || piece.length < 2) continue;
        let fitted = walkWidthAgainstMeasuredKerbs(piece, widthMeters), at = piece;
        // (A mapped sidewalk's road-side edge on the kerb line of the street as drawn: docs/137b.)
        if (isSidewalk && typeof fitWalkOffRoadway === "function" && !(typeof walks1218Off === "function" && walks1218Off("kerbs"))) {
          const fit = fitWalkOffRoadway(piece, fitted);
          if (fit) { at = fit.points; fitted = fit.width; walkKerbFitStats.pieces += 1; walkKerbFitStats.most_m = Math.max(walkKerbFitStats.most_m, +fit.most.toFixed(2)); }
        }
        addPavementRibbon(at, fitted, color, opacity,
                          surfaceY, surfaceThickness,
                          fitted <= NARROW_WALK_M && !isSidewalk ? "walk_narrow" : surfaceKind, true);
      }
    };
    if (isPath) deferredPaths.push({ lift: WAY_LIFT,
      draw: () => lay(pathRunsOffStreets(way.points).filter((run) => !kbPathOnGoneIsland(run)).map((run) => trimWalkwayForCorners(densifyWay(run), widthMeters))) });
    else lay([surfacePoints]);
  } else {
    // A crossing's paint is dense along its length -- a vertex every half metre -- because it
    // is settled onto the road as drawn afterwards (settleOnto), and it can only follow the
    // road's folds where it has vertices.
    const legs = isCrossing ? crossingPaintLegs(surfacePoints) : [surfacePoints];
    // The legs of one crossing share its run of bars (crossingLegPhases).
    const phases = isCrossing ? crossingLegPhases(legs, CROSSING_PAINT_END_TRIM_M) : [];
    const paintRuns = legs
      .map((run, k) => { const out = isCrossing ? densifyWay(trimWay(run, CROSSING_PAINT_END_TRIM_M), CROSSING_PAINT_STEP_M) : run; if (out && phases[k] != null) out.stripePhase = phases[k]; return out; })
      .filter((run) => run && run.length >= 2);
    if (!isCrossing || surfaceKind) {
      for (const paintRun of paintRuns) {
        // A divided half is as wide as the city's two kerbs say at each point along it.
        const widths = way._spans
          ? alongDistances(paintRun).map((along) => halfWidthAt(way, along) * 2) : widthMeters;
        addMerged(`ribbon:${surfaceKind}:${(Math.round(surfaceThickness / 0.05) * 0.05).toFixed(2)}`,
                  ribbon(paintRun, widths, color, opacity,
                         surfaceY, surfaceThickness, surfaceKind, paintRun.stripePhase ?? null), surfaceKind);
      }
    }
    if (isCrossing) {
      // The pads wait for the pavements and the corner pieces; see deferredTactilePads.
      deferredTactilePads.push({ points: surfacePoints, width: widthMeters, fallbackY: roadTop + KERB + 0.018 });
    }
  }
if (!isSidewalk && !isCrossing && !isPath) {
addBikeLaneMarkings(way, renderPoints, widthMeters, roadTop);
}
  // The footways, laid from the kerb outward on both sides. Drawn a centimetre below the
  // mapped sidewalk ways so that where OpenStreetMap has one the two do not fight, and so
  // that where it has none there is still pavement rather than a hole.
  if (!isSidewalk && !isCrossing && !isPath) {
    // Three metres was too narrow a fallback, and clamping the carriageways to the room they
    // have made it show: a narrower road leaves a wider strip between the kerb and the building
    // line, and a three metre footway no longer reached across it. San Francisco's minimum
    // sidewalk is ten feet and its commercial streets are commonly twelve to fifteen, so four
    // is both closer to the city and enough to meet the building.
    const walk = renderedWalkWidth(way, 4.0);
    const inner = widthMeters / 2;
    // Both sides unless one of them is inside another street's carriageway, which happens
    // wherever a divided road is drawn as two ways.
    // Both sides go to the frontage fill, drawn or not: where OpenStreetMap has no sidewalk on
    // a side but one is laid there anyway (a mapped footway, the next street's), the fill only
    // carries on what it finds at the kerb, so a side with nothing there gets nothing.
    const drawnSides = walkSidesToDraw(way, renderPoints, inner);
    for (const side of [1, -1]) frontageSides.push({ way, renderPoints, side, inner, walk, roadTop, color, opacity, drawn: drawnSides.includes(side), round: Boolean(drawnSides.round?.has(side)) });
    for (const side of drawnSides) {
      addPropertyLinePavementUnderlay(renderPoints, side, inner, walk, color, opacity);
      addKerbsidePavement(renderPoints, side, inner, walk, color, opacity,
                          roadTop + KERB / 2 - KERBSIDE_BELOW_MAPPED_M, KERB, way);
    }
  }
  // A centreline belongs on a roadway, not on a footway: drawn on everything it read as a
  // white thread stitched over the whole city, and on a 3.6 m pavement it was simply wrong.
  // It does not belong on a crossing either -- a crosswalk has bars painted across it and no
  // line down its middle, and the bars are now real paint rather than a coloured slab.
  // A yellow centreline separates opposing traffic, so a one-way street does not have one.
  // Drawing it on every roadway put the marking on 784 segments of this corridor that do not
  // carry it -- and a yellow line specifically tells a driver there is traffic coming the
  // other way.
  // Lane dividers, from OpenStreetMap's own count. White and broken between lanes running the
  // same way; the yellow is reserved for the line that separates opposing traffic.
  if (!isSidewalk && !isCrossing && !isPath && !isUnmarkedService(way)) {
    const road = widthMeters;
    const [markCutStart, markCutEnd] = laneMarkingTrims(way, renderPoints, road);
    const markingPoints = trimWayEnds(renderPoints, markCutStart, markCutEnd);
    const markingRuns = markingRunsClearOfJunctions(markingPoints, way);
    // Each piece carried on to the island's nose it heads for (kbPaintToNoses, docs/136a).
    const toNoses = (piece) => (typeof kbPaintToNoses === "function" ? kbPaintToNoses(piece, way) : piece);
    // One profile, the same one the transitions and the trims read; this loop used to carry
    // its own copy of the lane arithmetic and the two could disagree.
    // The paints come from the one profile the transitions read too. White lane lines are
    // broken; the double yellow down the middle of the travel lanes is solid, which is what
    // San Francisco paints on a two-way street (a broken line means overtaking is allowed
    // and is the exception here). Both sit inside the travel lanes: with parking down one
    // side the yellow is off the road's middle, as it is in the street.
    if (markingPoints.length >= 2 && way.xs
        && (!(typeof KERB_RENDER_UNIFORM !== "undefined" && KERB_RENDER_UNIFORM)
            || crossSectionBandsNearMiddle(way, road / 2))) {
      // From the cross-sections: each boundary between bands is its own run, painted for
      // what the two bands are, and a station the solver could not close paints nothing.
      const apart = (MARK_W + DOUBLE_GAP_M) / 2;
      for (const mark of crossSectionMarks(way, markingPoints, markCutStart) || []) {
        for (const run of markingRunsClearOfJunctions(mark.points, way)) {
          if (mark.kind === "centre") {
            // Led round the islands it meets (kbPaintAroundIslands): the pair parts round a nose.
            const dense = densifyWay(run, ISLAND_PAINT.step_m);
            const pair = [1, -1].map((side) => kbPaintAroundIslands(offsetWay(dense, side * apart), "centre"));
            for (const one of pair) for (const piece of one.runs) {
              kbPaintLine(toNoses(piece), MARK_W, 0xd8a92e, roadTop + 0.02, {}, "marking:centre", "centre");
            }
            for (const bar of kbCentreHatch(pair[0], pair[1], apart)) {
              const line = paintedLine(bar, ISLAND_PAINT.hatch_w_m, 0xd8a92e, roadTop + 0.02);
              if (line) addMerged("marking:centre", line, "marking");
            }
          } else if (mark.kind === "turn-left" || mark.kind === "turn-right") {
            // Beside a two-way left-turn lane: a solid yellow toward the through lane, a broken
            // yellow toward the turn lane (left of travel is the positive offset).
            const dense = densifyWay(run, ISLAND_PAINT.step_m), inner = mark.kind === "turn-left" ? 1 : -1;
            for (const side of [1, -1]) for (const piece of kbPaintAroundIslands(offsetWay(dense, side * apart), "centre").runs) {
              kbPaintLine(toNoses(piece), MARK_W, 0xd8a92e, roadTop + 0.02, side === inner ? { dash: true } : {}, "marking:centre", side === inner ? "turn-centre" : "centre");
            }
          } else {
            for (const led of kbPaintAroundIslands(run, mark.kind === "lane" ? "lane" : "edge").runs) {
              const piece = toNoses(led);
              // A lane line is broken; solid for the last LANE_SOLID_APPROACH_M to a junction where
              // the way has turn lanes (no changing lanes beside the arrows).
              const parts = mark.kind === "lane" && (way.turn || way.turn_fwd || way.turn_back) ? laneLineApproach(piece, way) : [{ points: piece, dash: mark.kind === "lane" }];
              for (const part of parts) {
                kbPaintLine(part.points, MARK_W, 0xdfe3e0, roadTop + 0.015, part.dash ? { dash: true } : {}, `marking:${mark.kind}`, mark.kind);
              }
            }
          }
        }
      }
    } else if (markingPoints.length >= 2) {
      const paints = laneMarkingPaints(laneMarkingProfile(way, road));
      for (const run of markingRuns) {
        // Each led round the islands it meets (kbPaintAroundIslands); the two of the double
        // yellow from one densified run, point for point, for the bars between them.
        const dense = densifyWay(run, ISLAND_PAINT.step_m), centres = [];
        for (const mark of paints) {
          const moved = kbPaintAroundIslands(offsetWay(dense, mark.offset), mark.kind === "centre" ? "centre" : "lane");
          if (mark.kind === "centre") centres.push(moved);
          for (const whole of moved.runs) for (const piece of kbRunsOutOfOpenings(whole)) {
            kbPaintLine(toNoses(piece), MARK_W, mark.color, roadTop + mark.y, mark.kind === "lane" ? { dash: true } : {}, `marking:${mark.kind}`, mark.kind);
          }
        }
        if (centres.length === 2) for (const bar of kbCentreHatch(centres[0], centres[1], (MARK_W + DOUBLE_GAP_M) / 2)) {
          const line = paintedLine(bar, ISLAND_PAINT.hatch_w_m, 0xd8a92e, roadTop + 0.02);
          if (line) addMerged("marking:centre", line, "marking");
        }
      }
    }
    // Half of a divided road (one-way, with its opposite-direction twin across a median): the
    // edge of its travel lanes on the median side is a solid yellow line -- the line that says
    // the traffic beyond runs the other way. Without it a divided street (Broadway in Oakland,
    // the Embarcadero) read as dashed white and nothing else, as if one-way.
    // Not beside an island the survey has in the gap: San Francisco paints no edge line along a
    // raised median's kerb (Fillmore north of Chestnut), and where the island stands off the
    // half, the line ran down the asphalt between them.
    if (way._twin === true && markingRuns.length) {
      const profile = laneMarkingProfile(way, road);
      const edge = (profile.left ?? road / 2) - MARK_W * 1.5;
      for (const run of markingRuns) {
        for (const whole of clearOfSurveyedIslands(offsetWay(run, edge), 9)) for (const piece of kbRunsOutOfOpenings(whole)) {
          kbPaintLine(toNoses(piece), MARK_W, 0xd8a92e, roadTop + 0.02, {}, "marking:median-edge", "median-edge");
        }
      }
    }
    addLaneTransitionMarkings(way, renderPoints, road, roadTop);
  }
  // Turn arrows, at the end of the way -- which is where the junction is and where they are
  // painted. 224 ways in this corridor say which lane turns where.
  const turns = way.turn || way.turn_fwd;
  if (turns && way.road_m && !isSidewalk && !isCrossing) {
    const tokens = String(turns).split("|");
    const { offsets, laneWidth } = turnArrowLanes(way, widthMeters, tokens.length);
    for (let i = 0; i < tokens.length; i += 1) {
      const kind = arrowKind(tokens[i]);
      if (!kind) continue;
      // Clear the arrow from the junction before placing it. A fixed six-metre trim
      // could leave an isolated chevron in the middle of a broad intersection.
      const clearRuns = markingRunsClearOfJunctions(
        offsetWay(renderPoints, offsets[i]), way);
      const clearRun = clearRuns.length ? clearRuns[clearRuns.length - 1] : null;
      if (!clearRun || wayLength(clearRun) < 8.0) continue;
      const lane = trimWayEnds(clearRun, 0, 3.0);
      if (!lane || lane.length < 2) continue;
      const tail = lane[lane.length - 1];
      const before = lane[lane.length - 2];
      const [x1, y1] = xy(before[0], before[1]);
      const [x2, y2] = xy(tail[0], tail[1]);
      // (Never on an island, nor in the lane where the paint is led off one.)
      if (islandNearPaint(x2, -y2, 1.6) || islandNearPaint(x1, -y1, 1.6)) continue;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(laneWidth * 0.6, 1.9), 2.6),
        new THREE.MeshStandardMaterial({
          map: arrowFor(kind), transparent: true, alphaTest: 0.35,
          roughness: 0.9, metalness: 0.02,
          polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10,
        })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = turnArrowSpin(x2 - x1, y2 - y1);
      mesh.position.set(x2, roadTop + 0.02, -y2);
      addMerged("arrow", mesh, "marking");
      const run = Math.hypot(x2 - x1, y2 - y1) || 1;
      paintedArrows.push({ x: x2, z: -y2, ux: (x2 - x1) / run, uz: -(y2 - y1) / run,
        along: 1.3, across: Math.min(laneWidth * 0.6, 1.9) / 2 });
    }
  }

  if (way.covered && (isCrossing || isSidewalk)) {
    // The measured kerb, marked. This sat at exactly the footway's own height and thickness --
    // two coplanar boxes occupying the same volume, which no depth buffer can order, so it
    // strobed pink against grey every frame. It now caps the kerb rather than sharing it.
    //
    // It is also survey data rather than street, so it belongs with the other layers that
    // describe the dataset and is off until asked for.
    groups.kerbs.add(ribbon(renderPoints, isCrossing ? 0.8 : 0.45, 0xff4d8f,
      0.95, roadTop + KERB + 0.03, 0.05));
  }
  // No street names floating over the roads: point at a street and press S.
}
// The lines of the lanes, aligned to one another and laid (kbFlushPaintQueue, docs/137c).
kbFlushPaintQueue();
WAY_LIFT = null;   // nothing built after the streets belongs to one way's cut
const regionBridges = addRegionBridgeStructures();
const transitIslands = addTransitIslands();
if (transitIslands.busways) console.info(`kerbside: ${transitIslands.busways} busway pieces, ${transitIslands.islands} island stations`);
if (regionBridges.decks) console.info(`kerbside: ${regionBridges.decks} bridge decks carried between their abutments, ${regionBridges.piers} piers`);
addCutWalls();

//: Where the roadway between the kerbs has been filled (medians, islands, asphalt), in half
//: metre cells, so nothing fills it twice.
const ROAD_FILL_CELL_M = 0.5;
const roadFillGrid = new Set();
//: The median of a divided road: the strip between the inner edges of its two halves, raised
//: a kerb's height. Narrower than this it is paint, not an island; wider it is a park.
const MEDIAN_MIN_M = 0.5;
const MEDIAN_MAX_M = 9.0;
//: The height of a median or an island is a kerb's: the same as the pavements either side,
//: so a mapped footway on a platform meets the island it stands on level rather than stepped.
const MEDIAN_KERB_M = 0.126;
const MEDIAN_STATION_M = 2.0;
//: The strip between the halves runs the whole way, end to end -- a way split at a driveway
//: node is followed by the next piece, and any margin here is a hole between them. The raised
//: median stops at the junction box; its nose is where the crossing is.
const MEDIAN_END_M = 0.0;
//: The dividers between a divided street's halves (addDividedMedians), as rings for
//: dividerPieces to lay with the islands: {ring: [[x, z]...], street}.
var TWIN_DIVIDER_RINGS = [];

//: How much of a divided street's gap, at a station, is parking rather than median: from this
//: half's inner edge (``near``) and from the twin's (``far``), in metres. A half parked on its
//: median side (the map, the meters or the census: parkingSidesAt) has a parking lane's width of
//: the gap that is road wherever that strip is not already carriageway; and a car park mapped in
//: the gap is road out to its far side. What is left is the median: Fillmore's angled parking,
//: Richardson's and the boulevards' median-side lanes were under a median the gap's full width.
const MEDIAN_PARKING_STEP_M = 0.25;
function medianParkingTrim(way, twin, along, side, ex, ez, nx, nz, edge) {
  const out = { near: 0, far: 0 };
  if (!(edge > 0)) return out;
  const at = (d) => [ex + nx * d, ez + nz * d];
  const road = (d) => { const [x, z] = at(d); return insideCarriageway(x, z, 0); };
  // A parking lane on this half's median side, where the half's own ribbon stops short of it.
  const sidesHere = typeof parkingSidesAt === "function" ? parkingSidesAt(way, along) : (way.parking_sides || []);
  if (sidesHere.includes(side) && !road(Math.min(edge, PARKING_LANE_M) * 0.5)) out.near = Math.min(edge, PARKING_LANE_M);
  // The twin's: its median side is the one facing this half.
  const twinSides = Array.isArray(twin?.parking_sides) ? twin.parking_sides : [];
  const twinMedian = Array.isArray(twin?.walk_sides) && twin.walk_sides.length === 1 ? -twin.walk_sides[0] : 0;
  if (twinMedian && twinSides.includes(twinMedian) && !road(edge - Math.min(edge, PARKING_LANE_M) * 0.5)) out.far = Math.min(edge - out.near, PARKING_LANE_M);
  // A car park in the gap: road from the edge it touches to its far side.
  if (typeof insideParkingRegion === "function") {
    let d = out.near;
    while (d + MEDIAN_PARKING_STEP_M <= edge - out.far && insideParkingRegion(...at(d + MEDIAN_PARKING_STEP_M / 2))) d += MEDIAN_PARKING_STEP_M;
    out.near = d;
    let e = out.far;
    while (edge - e - MEDIAN_PARKING_STEP_M >= out.near && insideParkingRegion(...at(edge - e - MEDIAN_PARKING_STEP_M / 2))) e += MEDIAN_PARKING_STEP_M;
    out.far = e;
  }
  return out;
}

function twinInnerEdgeAt(way, x, z, nx, nz) {
  // Along the ray from this half's inner edge across the median: the other half's edge.
  const cx = Math.floor(x / CARRIAGEWAY_CELL);
  const cz = Math.floor(z / CARRIAGEWAY_CELL);
  let best = null;
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      const bucket = carriagewayGrid.get((cx + dx) * 1048576 + (cz + dz));
      if (!bucket) continue;
      for (const [ax, az, bx, bz, half, , source] of bucket) {
        // The other half, or the piece of the same street it becomes for its last metres
        // into the junction, which OpenStreetMap often tags without the footway side.
        if (!source || source === way || source.name !== way.name) continue;
        if (!isDividedHalf(source) && onewaySign(source) === 0) continue;
        const sx = bx - ax, sz = bz - az;
        const segLength = Math.hypot(sx, sz) || 1;
        // Running alongside, not across.
        if (Math.abs((sx * -nz + sz * nx) / segLength) < 0.8) continue;
        const denominator = nx * sz - nz * sx;
        if (Math.abs(denominator) < 1e-6) continue;
        const qx = ax - x, qz = az - z;
        const alongRay = (qx * sz - qz * sx) / denominator;
        const alongSeg = (qx * nz - qz * nx) / denominator;
        if (alongSeg < -0.02 || alongSeg > 1.02) continue;
        const edge = alongRay - half;
        if (edge < 0 || edge > MEDIAN_MAX_M) continue;
        if (!best || edge < best.edge) best = { edge, twin: source };
      }
    }
  }
  return best;
}

//: A street crossing the strip here -- another street's carriageway, at an angle to it: where
//: one stretch of a median ends and the next begins (the junction), for medianKind. (At more
//: than 35 degrees to it; written in, as the medians are laid before a constant here is set.)
function medianCrossStreetAt(x, z, bearing, way) {
  const cx = Math.floor(x / CARRIAGEWAY_CELL), cz = Math.floor(z / CARRIAGEWAY_CELL);
  const limit = 35 * Math.PI / 180;
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (const [ax, az, bx, bz, half, other, source] of carriagewayGrid.get((cx + dx) * 1048576 + (cz + dz)) || []) {
        if (!source || source === way || other === undefined || (way.name && source.name === way.name)) continue;
        let difference = Math.abs(other - bearing) % Math.PI;
        if (difference > Math.PI / 2) difference = Math.PI - difference;
        if (difference < limit) continue;
        if (distanceToSegmentSquared(x, z, ax, az, bx, bz) < half * half) return true;
      }
    }
  }
  return false;
}
function addDividedMedians() {
  // Broadway east of Polk is two one-way ways, and once each was drawn at its own width from
  // its own kerb the ground between them showed: a dark strip down the middle of the street.
  // That strip is the median, and it is concrete at kerb height.
  let laid = 0;
  DATA.ways.forEach((way, i) => { way._i = i; });
  const positions = [];
  const uvs = [];
  const index = [];
  // A flat quad faces up whichever way round its corners come: the median is drawn from
  // whichever half has the lower index, and from the other half the corners run the other
  // way, which turned its normals down and lit the strip as a dark patch in the road.
  const facingUp = (a, b, c, d) => {
    let area = 0;
    for (const [pq, qr] of [[a, b], [b, c], [c, d], [d, a]]) area += pq[0] * qr[2] - qr[0] * pq[2];
    return area > 0 ? [a, b, c, d] : [a, d, c, b];
  };
  const quad = (a, b, c, d, flat = true) => {
    const base = positions.length / 3;
    const ring = flat ? facingUp(a, b, c, d) : [a, b, c, d];
    for (const [x, y, z] of ring) { positions.push(x, y, z); uvs.push(x / 4, z / 4); }
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  const road = { positions: [], uvs: [], index: [] };
  const roadQuad = (a, b, c, d) => {
    const base = road.positions.length / 3;
    for (const [x, y, z] of facingUp(a, b, c, d)) { road.positions.push(x, y, z); road.uvs.push(x / 8, z / 8); }
    road.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !isDividedHalf(way) || !way.points || way.points.length < 2) continue;
    const side = -way.walk_sides[0];                        // the median side
    const dense = densifyWay(way.points, MEDIAN_STATION_M);
    const length = wayLength(way.points);
    let along = 0;
    const top = ROAD_TOP_M + MEDIAN_KERB_M;
    const stations = [];
    for (let i = 0; i < dense.length; i += 1) {
      if (i > 0) {
        const [px, py] = xy(dense[i - 1][0], dense[i - 1][1]);
        const [x, y] = xy(dense[i][0], dense[i][1]);
        along += Math.hypot(x - px, y - py);
      }
      const inRange = along >= MEDIAN_END_M && along <= length - MEDIAN_END_M;
      const before = dense[Math.max(0, i - 1)];
      const after = dense[Math.min(dense.length - 1, i + 1)];
      const [bx, by] = xy(before[0], before[1]);
      const [ax, ay] = xy(after[0], after[1]);
      const dx = ax - bx, dz = by - ay;
      const span = Math.hypot(dx, dz) || 1;
      // The right normal in x/z; the median side is `side` times the left one.
      const rx = -dz / span, rz = dx / span;
      const nx = -side * rx, nz = -side * rz;
      const [hx, hy] = xy(dense[i][0], dense[i][1]);
      const halfHere = halfWidthAt(way, along);
      const ex = hx + nx * halfHere, ez = -hy + nz * halfHere; // this half's inner edge
      const found = inRange ? twinInnerEdgeAt(way, ex, ez, nx, nz) : null;
      // The ground between the halves is roadway first -- the median's nose stops short of
      // the crossing, and the box of the junction is asphalt between them -- and the raised
      // median stands on it, outside the junction box.
      // (Not where the survey has an island in the gap: that island is the median, drawn at its
      // own kerbs, and the rest of the gap is roadway.)
      const surveyed = Boolean(found) && surveyedIslandAcross(ex, ez, ex + nx * found.edge, ez + nz * found.edge);
      // The raised part is the gap less what is parked in it: a parking lane along either half's
      // median side, and a car park mapped in the gap (angled stalls along a median), are road,
      // not kerb (medianParkingTrim). The rest of the gap stays roadway.
      const trim = found ? medianParkingTrim(way, found.twin, along, side, ex, ez, nx, nz, found.edge) : null;
      const near0 = trim ? trim.near : 0, far0 = trim ? trim.far : 0;
      const kept = found ? found.edge - near0 - far0 : 0;
      const raised = found && kept >= MEDIAN_MIN_M && !surveyed
        && !insideJunctionBox(ex, ez) && !insideJunctionBox(ex + nx * 1.0, ez + nz * 1.0);
      if (found && (near0 || far0)) medianSurveyStats.parkedTrim = (medianSurveyStats.parkedTrim || 0) + 1;
      stations.push(found && found.edge >= 0.05
        ? { a: [ex + nx * near0, ez + nz * near0], b: [ex + nx * (found.edge - far0), ez + nz * (found.edge - far0)],
            twin: found.twin, raised, surveyed, nx, nz }
        : null);
    }
    // Two stations either side of a surveyed one are not raised either: an inferred piece
    // butting onto the survey's nose was the choppy start of the island.
    const nearSurveyed = stations.map((st, k) => stations.slice(Math.max(0, k - 2), k + 3).some((o) => o?.surveyed));
    stations.forEach((st, k) => { if (st && nearSurveyed[k]) { st.raised = false; medianSurveyStats.yielded += 1; } });
    // A station with no twin between two that have one -- where the other half is split into
    // a new way and the two pieces do not quite meet -- takes the strip its neighbours have.
    for (let i = 1; i + 1 < stations.length; i += 1) {
      if (stations[i] || !stations[i - 1]) continue;
      let j = i + 1;
      while (j < stations.length && !stations[j] && j - i < 3) j += 1;
      if (j >= stations.length || !stations[j]) continue;
      const from = stations[i - 1], to = stations[j];
      for (let m = i; m < j; m += 1) {
        const t = (m - (i - 1)) / (j - (i - 1));
        const lerp = (P, Q) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
        stations[m] = { a: lerp(from.a, to.a), b: lerp(from.b, to.b), twin: from.twin,
                        raised: from.raised && to.raised };
      }
    }
    // A divider (medianKind) is not raised here: each run of raised stations that is one is
    // handed on as a ring (TWIN_DIVIDER_RINGS), cut back short of its crosswalks with rounded
    // noses where the islands are laid (dividerPieces), unless an island there already has it.
    // Each stretch between crosswalks (or junction boxes) is judged on its own: Fillmore's twin
    // halves run unbroken from Chestnut to Marina, and judged as one strip, the thin islands
    // north of Bay made the 4.6 m refuge south of it a divider -- never raised, and the gap
    // paved over by the frontage fill in steps.
    for (let i = 0; i < stations.length;) {
      if (!stations[i]?.raised) { i += 1; continue; }
      let j = i;
      while (j + 1 < stations.length && stations[j + 1]?.raised) j += 1;
      const run = stations.slice(i, j + 1);
      const cut = run.map((st) => {
        const mx = (st.a[0] + st.b[0]) / 2, mz = (st.a[1] + st.b[1]) / 2;
        return insideJunctionBox(mx, mz) || crossingClearAt(mx, mz, 0.3, 0.3) !== null
          || medianCrossStreetAt(mx, mz, Math.atan2(st.a[0] - st.b[0], st.b[1] - st.a[1]), way);
      });
      const kindOf = new Array(run.length).fill(null);
      for (let p = 0; p < run.length;) {
        if (cut[p]) { p += 1; continue; }
        let q = p;
        while (q + 1 < run.length && !cut[q + 1]) q += 1;
        const piece = run.slice(p, q + 1);
        const widths = piece.map((st) => Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1])).sort((u, v) => u - v);
        const mid = piece[piece.length >> 1], mx = (mid.a[0] + mid.b[0]) / 2, mz = (mid.a[1] + mid.b[1]) / 2;
        const lower = way._i < mid.twin._i;
        if (piece.length >= 2) {
          const judged = medianKind({ width: widths[widths.length >> 1], length: (piece.length - 1) * MEDIAN_STATION_M, busStop: busStopOnMedian(mx, mz) });
          // (Counted once, from the half with the lower index, which draws it.)
          if (lower) countMedianKind(judged);
          for (let k = p; k <= q; k += 1) kindOf[k] = judged.kind;
          if (judged.kind === "divider" && lower) {
            TWIN_DIVIDER_RINGS.push({ ring: piece.map((st) => st.a).concat(piece.map((st) => st.b).reverse()), street: way.name || null });
          }
        }
        p = q + 1;
      }
      // A crosswalk's stations stay raised where the strip either side is a refuge (the walk
      // goes over it); between two dividers, or a divider and the strip's end, they are road.
      const near = (k, dir) => { for (let m = k + dir; m >= 0 && m < run.length; m += dir) if (!cut[m]) return kindOf[m]; return "divider"; };
      run.forEach((st, k) => {
        const kind = cut[k] ? (near(k, -1) === "refuge" || near(k, 1) === "refuge" ? "refuge" : "divider") : kindOf[k];
        if (kind === "divider") st.raised = false;
      });
      i = j + 1;
    }
    let previous = null;
    for (const station of stations) {
      // Each pair once: the half with the lower index draws it. Where the twin changes from
      // one piece to the next between two stations, the quad between them is drawn if either
      // piece is the higher, or the changeover is a hole.
      if (station && previous && (way._i < station.twin._i || way._i < previous.twin._i)) {
        const { a: pa, b: pb } = previous;
        const { a, b } = station;
        const under = ROAD_TOP_M - JUNCTION_BOX_DROP_M;
        roadQuad([pa[0], under, pa[1]], [a[0], under, a[1]], [b[0], under, b[1]], [pb[0], under, pb[1]]);
        stampFill(a[0], a[1], b[0], b[1]);
        stampFill(pa[0], pa[1], pb[0], pb[1]);
        if (station.raised && previous.raised) {
          quad([pa[0], top, pa[1]], [a[0], top, a[1]], [b[0], top, b[1]], [pb[0], top, pb[1]]);
          // The kerb faces, down to the road on both sides.
          quad([pa[0], ROAD_TOP_M, pa[1]], [pa[0], top, pa[1]], [a[0], top, a[1]], [a[0], ROAD_TOP_M, a[1]], false);
          quad([pb[0], top, pb[1]], [pb[0], ROAD_TOP_M, pb[1]], [b[0], ROAD_TOP_M, b[1]], [b[0], top, b[1]], false);
          laid += 1;
        }
      }
      previous = station;
    }
  }
  if (road.positions.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(road.positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(road.uvs, 2));
    geometry.setIndex(road.index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, surfaceMaterial("road", 0xffffff, 1.0));
    mesh.userData.surface = "road";
    addMerged("junction:box", mesh, "road");
  }
  if (!positions.length) return laid;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, surfaceMaterial("walk", 0xffffff, 1.0));
  mesh.userData.surface = "median";
  addMerged("median", mesh, "median");
  return laid;
}

// The corner pieces, once every pavement that meets at one is down; then the square at every
// corner of every junction, which completes the corners no way ends at (addJunctionSquares).
const cornersLaid = addPavementCorners();
// (And the corners no square piece fits: closed with their two kerb lines. docs/110.)
const cornersClosed = addPavementCornerClosings();
// (And round every junction, what is left bare is concrete, low: the junction's floor.)
const junctionFloorCells = addJunctionFloors();
const squaresLaid = addJunctionSquares();
if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();   // between whole steps too (a hop's longest task)
const frontageFilled = await runStepsSliced(addFrontageFillSteps());
// The footpaths, each cut off the pavement as it now stands (a snapshot: not off one another).
PATH_CUT_GRID = new Map([...pavedSegmentGrid].map(([key, list]) => [key, list.slice()]));
for (const path of deferredPaths) {
  WAY_LIFT = path.lift;
  path.draw();
  if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();
}
WAY_LIFT = null; PATH_CUT_GRID = null;
const pathsLaid = deferredPaths.splice(0).length;
//: The tactile pads at the crossings' ends, laid now that every pavement and corner piece is
//: down, each on top of the pavement it stands on. They used to be laid with the crossing at
//: the crossing's own kerb height, and a kerb height is measured per way: where the street's
//: kerb stood taller than the crossing's record, the corner piece stood over the pad and the
//: yellow showed through it as a sliver, or not at all. The pad's height is read from what was
//: laid under it (pavedGrid, the highest pavement top in the cells the pad covers); a pad at
//: an end with no pavement laid keeps the old height. Laid after the loop, they take the ground
//: grid's lift like the pavement, not the crossing's line.
let tactilePadsLaid = 0;
//: An end of a crossing out in the road -- two crossing ways joined mid-street, three meeting in
//: a junction with no island mapped -- has no kerb to step down from: nothing paved behind it,
//: carriageway all round. A pad there was a yellow square and a patch of pavement on the asphalt
//: (Lombard west, 2026-11-26); the bars just carry on.
function crossingEndInRoad(end, before) {
  const [ex, ey] = xy(end[0], end[1]);
  const [ix, iy] = xy(before[0], before[1]);
  const len = Math.hypot(ix - ex, iy - ey) || 1;
  const ux = (ex - ix) / len, uz = (-ey + iy) / len;
  for (const back of [0.3, 1.0, 1.8]) {
    for (const side of [-1, 0, 1]) {
      const x = ex + ux * back - uz * side * 1.2, z = -ey + uz * back + ux * side * 1.2;
      if (pavementTopAt(x, z) !== undefined) return false;
      if (!(insideCarriageway(x, z, 0) || insideJunctionBox(x, z))) return false;
    }
  }
  return true;
}
//: An island has a pad at every crossing that ends on it, or none: a refuge too small for all of them had one, on one side
//: (docs/184). Tried first, each island by itself.
const padBareIslands = (() => {
  const bare = new Set(), taken = new Map();
  for (const { points, width } of deferredTactilePads) for (const [end, before] of points?.length > 1 ? [[points[0], points[1]], [points[points.length - 1], points[points.length - 2]]] : []) {
    if (crossingEndOnDivider(end, before) !== null || crossingEndInRoad(end, before)) continue;
    const island = padIslandOf(end, before); if (!island) continue;
    if (!taken.has(island)) taken.set(island, []);
    const pad = placeTactilePad(end, before, width, taken.get(island));
    if (pad) taken.get(island).push(pad.corners); else bare.add(island);
  }
  tactilePadStats.bareIslands = bare.size; tactilePadStats.slid = tactilePadStats.unplaced = tactilePadStats.steppedOn = 0;
  return bare;
})();
//: The island a crossing's end lands on (padOnSurveyedIsland), or null.
function padIslandOf(end, before) {
  const [ex, ey] = xy(end[0], end[1]), [ix, iy] = xy(before[0], before[1]), len = Math.hypot(ex - ix, ey - iy) || 1, ox = (ex - ix) / len, oz = -(ey - iy) / len;
  if (!padOnSurveyedIsland(ex, -ey, ox, oz)) return null;
  for (let d = 0; d <= ISLAND_LANDING_AHEAD_M; d += 0.5) { const near = kbNearestIsland(ex + ox * d, -ey + oz * d, d ? 0.3 : 2); if (near) return near.s.island; }
  return null;
}
// The ways out of the car parks, now that streets, lots and pavements are laid: before the pads, which keep off them.
if (typeof noteLotMouths === "function") try { noteLotMouths(DATA.ways); } catch (error) { console.warn("kerbside: the car parks' ways out were left without their dropped kerbs", error); }
for (const pad of deferredTactilePads) {
  tactilePadsLaid += addCrossingTactilePads(pad.points, pad.width, (endpoint, into) => {
    const [ex, ey] = xy(endpoint[0], endpoint[1]);
    const [ix, iy] = xy(into[0], into[1]);
    const len = Math.hypot(ix - ex, iy - ey) || 1;
    const ux = (ex - ix) / len, uz = (-ey + iy) / len;     // out of the crossing, onto the pavement
    let top;
    for (const back of [0, 0.5, 1.0, 1.5]) {
      for (const side of [-1, 0, 1]) {
        const x = ex + ux * back - uz * side * pad.width * 0.4;
        const z = -ey + uz * back + ux * side * pad.width * 0.4;
        const here = pavementTopAt(x, z);
        if (here !== undefined && (top === undefined || here > top)) top = here;
      }
    }
    return top === undefined ? pad.fallbackY : top + 0.018;
  }, (end, before) => crossingEndOnDivider(end, before) !== null || crossingEndInRoad(end, before) || padBareIslands.has(padIslandOf(end, before)));
}
deferredTactilePads.length = 0;
const junctionBoxes = addJunctionBoxes();
const mediansLaid = addDividedMedians();

//: The plazas: paths mapped as closed areas of some size (a square's paving), as lon/lat rings.
function plazaRings() {
  if (plazaRings.found) return plazaRings.found;
  const out = [];
  for (const w of DATA.ways || []) {
    const pts = w.points;
    if (w.kind !== "path" || !pts || pts.length < 4) continue;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    if (Math.abs(a[0] - b[0]) > 1e-7 || Math.abs(a[1] - b[1]) > 1e-7) continue;
    let area = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const [ax, ay] = xy(...pts[i]), [bx, by] = xy(...pts[(i + 1) % pts.length]);
      area += ax * by - bx * ay;
    }
    if (Math.abs(area) / 2 < 600) continue;
    let w0 = Infinity, s0 = Infinity, e0 = -Infinity, n0 = -Infinity;
    for (const [lon, lat] of pts) { w0 = Math.min(w0, lon); e0 = Math.max(e0, lon); s0 = Math.min(s0, lat); n0 = Math.max(n0, lat); }
    out.push({ ring: pts, box: [w0, s0, e0, n0], way: w });
  }
  return (plazaRings.found = out);
}
//: Whether an open path lies across a plaza: most of its points inside one (not the plaza's own
//: outline).
function pathInsidePlaza(way) {
  const pts = way.points;
  if (!pts || pts.length < 2) return false;
  for (const p of plazaRings()) {
    if (p.way === way) return false;
    let inside = 0;
    for (const [lon, lat] of pts) {
      if (lon < p.box[0] || lon > p.box[2] || lat < p.box[1] || lat > p.box[3]) continue;
      let hit = false;
      for (let i = 0, j = p.ring.length - 1; i < p.ring.length; j = i++) {
        const [ax, ay] = p.ring[i], [bx, by] = p.ring[j];
        if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) hit = !hit;
      }
      if (hit) inside += 1;
    }
    if (inside >= Math.max(2, pts.length * 0.6)) return true;
  }
  return false;
}

//: The streets' centrelines in page metres, by 25 m cell, with their half-widths.
function streetSegmentGrid() {
  if (streetSegmentGrid.grid) return streetSegmentGrid.grid;
  const grid = new Map(), CELL = 25;
  for (const w of DATA.ways || []) {
    if (w.kind !== "street" || !w.points || w.points.length < 2 || w.bridge || w.tunnel) continue;
    const half = (w.road_m || (w.lanes || 2) * 3.3) / 2, walk = renderedWalkWidth(w), reach = Math.max(walk, w.walk_m || 0);
    const pts = w.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    for (let i = 1; i < pts.length; i += 1) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], seg = { ax, az, bx, bz, half, walk, reach };
      for (let gx = Math.floor((Math.min(ax, bx) - half) / CELL); gx <= Math.floor((Math.max(ax, bx) + half) / CELL); gx += 1)
        for (let gz = Math.floor((Math.min(az, bz) - half) / CELL); gz <= Math.floor((Math.max(az, bz) + half) / CELL); gz += 1) {
          const k = `${gx}:${gz}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(seg);
        }
    }
  }
  return (streetSegmentGrid.grid = grid);
}
//: Whether a footpath runs along a street on that street's own kerbside walk: parallel to it,
//: and for most of its length with half or more of its width over the walk the street lays from
//: its kerb (``share`` of it). OpenStreetMap maps some pavements as plain footways
//: (Chestnut Street along Moscone); drawn as well, the footway lay on the street's walk at its
//: own kerb height, so a line of little kerb faces and a strip of another shade ran down the
//: middle of the pavement -- "a strip of road down the middle of the sidewalk" (2026-11-22).
//: The street's walk is that pavement already. (``share``: of the path's length; a parameter, not
//: a module constant, because the streets are laid before this file's constants are set.)
function pathAlongKerbsideWalk(way, width = 2.4, share = 0.75) {
  const pts = (way.points || []).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  if (pts.length < 2) return false;
  const grid = streetSegmentGrid();
  let along = 0, n = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az);
    if (!(len > 0)) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, steps = Math.max(1, Math.ceil(len / 1.5));
    for (let k = 0; k <= steps; k += 1) {
      const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps;
      n += 1;
      for (const s of grid.get(`${Math.floor(x / 25)}:${Math.floor(z / 25)}`) || []) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = Math.hypot(dx, dz);
        if (!(L > 0) || Math.abs((dx * ux + dz * uz) / L) < 0.94) continue;
        const t = ((x - s.ax) * dx + (z - s.az) * dz) / (L * L);
        if (t < 0 || t > 1) continue;
        // Out from the kerb (the street's half-width), the path's centre; its width over the walk.
        const out = Math.abs((x - s.ax) * dz - (z - s.az) * dx) / L - s.half;
        const over = Math.min(out + width / 2, s.walk) - Math.max(out - width / 2, 0);
        if (over >= width / 2) { along += 1; break; }
      }
    }
  }
  return n > 0 && along >= n * share;
}
//: Whether (x, z) is on a street: its carriageway or the kerbside walk the street lays out to
//: its surveyed reach, round the ends of its segments as well as along them.
function onStreetOrItsWalk(x, z) {
  for (const s of streetSegmentGrid().get(`${Math.floor(x / 25)}:${Math.floor(z / 25)}`) || []) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz;
    const t = L ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L)) : 0;
    if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.half + s.reach) return true;
  }
  return false;
}
//: Where a footpath stops: the roadway, the frontage paving, and once the streets are laid the
//: pavement they laid (PATH_CUT_GRID), or before that the street's own reach.
function pathCutAt(x, z) {
  if (insideCarriageway(x, z, 0)) return true;
  // The concrete between the walk and the property line is walk too (a park's frontage paving).
  if (parkPavementAt(x, z)) return true;
  return PATH_CUT_GRID ? pavementSurfaceAt(x, z, PATH_CUT_GRID) !== null : onStreetOrItsWalk(x, z);
}
//: A footpath's runs ([lon, lat] points) off the streets and their walks. A path that comes up to
//: a pavement ends at its edge: the pavement carries on whole and the path leads off it. Laid on
//: through, the path ran under the walk and showed through it as a dark tongue in the concrete
//: (Moscone, 2026-11-22). Each run is cut where it meets the walk's edge, to a few centimetres.
function pathRunsOffStreets(points, step = 0.5, shortest = 1.0) {
  const pts = (points || []).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  const runs = [];
  let run = [];
  const close = () => {
    let length = 0;
    for (let i = 1; i < run.length; i += 1) length += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
    if (run.length >= 2 && length >= shortest) runs.push(run.map(([x, z]) => lonLatFromXZ(x, z)));
    run = [];
  };
  // Where the street begins between a point off it (a) and one on it (b), to 2 cm.
  const edge = (a, b) => {
    let lo = a, hi = b;
    for (let k = 0; k < 8; k += 1) {
      const m = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
      if (pathCutAt(m[0], m[1])) hi = m; else lo = m;
    }
    return lo;
  };
  // The path's own corners, with samples between them to find where it meets a street.
  const samples = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (!i) { samples.push(pts[0]); continue; }
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k += 1) samples.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  let prev = null, prevOn = false;
  for (const p of samples) {
    const on = pathCutAt(p[0], p[1]);
    if (prev && on !== prevOn) {
      if (on) { run.push(edge(prev, p)); close(); } else run.push(edge(p, prev));
    }
    if (!on) run.push(p);
    prev = p; prevOn = on;
  }
  close();
  return runs;
}
//: Whether a short path (under 40 m) lies half or more on a street's carriageway.
function pathMostlyOnRoad(way) {
  const pts = (way.points || []).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  let length = 0;
  for (let i = 1; i < pts.length; i += 1) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (!(length > 0) || length > 40) return false;
  const grid = streetSegmentGrid();
  let on = 0, n = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
    for (let k = 0; k <= steps; k += 1) {
      const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps;
      n += 1;
      for (const s of grid.get(`${Math.floor(x / 25)}:${Math.floor(z / 25)}`) || []) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz;
        const t = L ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L)) : 0;
        if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.half - 0.5) { on += 1; break; }
      }
    }
  }
  return on >= n * 0.5;
}

//: The turn of a lane arrow's plane (rotation.z, after its rotation.x of -PI/2) so that its head
//: points along (dx, dy) -- the way's direction in the page's x and y (y north, z = -y). The
//: plane's +y (the arrow's head) lands on the ground as -z, its +x as +x: so the turn is the
//: angle from +y to (dx, dy). It was -atan2(dx, -dy), which is right east and west and points
//: every arrow on a north-south street backwards, turn hooks mirrored (2026-11-25).
function turnArrowSpin(dx, dy) {
  return Math.atan2(-dx, dy);
}
//: Where the arrows for ``count`` turn:lanes tokens go across ``way`` (offsets left of its line)
//: and how wide each lane is. A one-way street's tokens span its travel lanes. A two-way
//: street's (turn:lanes:forward, or turn:lanes on it) are its forward lanes only, the right-hand
//: ones: spread over the whole road they put Bay Street's three forward arrows across all five
//: lanes, two in the oncoming traffic's.
function turnArrowLanes(way, roadWidth, count) {
  // The lanes the way's cross-section has where the arrows are, near its end: each arrow in the
  // middle of its own lane, measured, not the street's middle section shared out evenly.
  const rows = way && way.xs;
  if (rows && rows.length && count >= 1 && typeof crossSectionBands === "function") {
    const along = Math.max(0, rows[rows.length - 1][0] - 4);
    const half = typeof halfWidthAt === "function" ? halfWidthAt(way, along) : roadWidth / 2;
    const bands = crossSectionBands(way, along, half);
    const oneway1 = typeof onewaySign === "function" ? onewaySign(way) !== 0 : Boolean(way.oneway);
    const lanes = bands ? bands.filter((b) => (b.kind === "travel" || b.kind === "turn")
      && (oneway1 || (b.dir ? b.dir === 1 : (b.left + b.right) / 2 < 0))) : [];
    if (lanes.length === count) {
      return { offsets: lanes.map((b) => (b.left + b.right) / 2),
        laneWidth: lanes.reduce((sum, b) => sum + (b.left - b.right), 0) / count, measured: true };
    }
  }
  const [left, right] = travelSpan(way, roadWidth);
  const oneway = typeof onewaySign === "function" ? onewaySign(way) !== 0 : Boolean(way.oneway);
  const total = Number(way.lanes) || 0, forward = Number(way.lanes_fwd) || 0;
  if (oneway || count < 1) return { offsets: laneOffsets(roadWidth, count, way), laneWidth: (left - right) / Math.max(1, count) };
  let laneWidth;
  if (total > count && (!forward || forward === count)) laneWidth = (left - right) / total;
  else if (forward && total > forward) laneWidth = (left - right) / total;
  else laneWidth = (left - right) / 2 / count;
  const offsets = [];
  for (let i = 0; i < count; i += 1) offsets.push(right + (count - i - 0.5) * laneWidth);
  return { offsets, laneWidth };
}
