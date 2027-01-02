// The Hush Hush club's courses (docs/222-racing.md), laid out on the streets as they are drawn:
//
//     node tools/race/courses.mjs [--only id] [--out docs/city/race-courses.json]
//
// Each is given below as the corners it goes by. From them: the way along the streets (people.mjs Streets), the lane a driver
// would keep (DRIVE_LANE, on the painted lanes), and out of that the line a race car takes -- wide into a bend, in at its
// middle, wide out of it -- kept clear of every kerb, island and row of parked cars, by the roadway as the game draws it
// (server/live/ground). Then how much room there is beside the line, left and right, metre by metre.
// It writes docs/city/race-courses.json and says of each course what there is to know; tools/race/draw.py draws them.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCity } from "../../server/city/load.mjs";
import { frameOf, loadDistrict } from "../../server/live/district.mjs";
import { GROUND_DIR, readGround } from "../../server/live/ground.mjs";
import { LiveCity } from "../../server/live/sim.mjs";
import { inSquares } from "../../server/live/squares.mjs";
import { DRIVE_LANE, alongRoute } from "../../docs/city/people.mjs";

const ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
//: The corners each goes by, [x, z] in the page's metres (junctions of the map), and the place on the line's first and last street
//: where it starts and ends. ``laps``: a ring, so many times round. ``sights``: what it is for.
export const PLAN = [
  { id: "marina-green", name: "Marina Green Loop", about: "The bay, Marina Green and the gate of Fort Mason, then home along Bay Street", sights: ["Marina Green", "Golden Gate view", "Fort Mason Center", "Moscone Rec Center"], ring: true, laps: 1,
    by: [[-1771, -931], [-1559, -965], [-1386, -929], [-1231, -811], [-1085, -827], [-1052, -614], [-1196, -592], [-1341, -568], [-1501, -560], [-1557, -597], [-1716, -705], [-1854, -799], [-1966, -871], [-1977, -898], [-1771, -931]] },
  { id: "palace", name: "Palace Run", about: "Down Beach Street with the Palace of Fine Arts ahead of you, and back to Fort Mason", sights: ["Palace of Fine Arts", "Moscone Rec Center", "Fort Mason Center"],
    by: [[-1374, -780], [-1532, -755], [-1607, -723], [-1716, -705], [-1873, -680], [-1953, -687], [-2100, -664], [-2083, -560], [-2066, -456], [-2050, -353], [-1903, -376], [-1828, -394], [-1757, -423], [-1606, -536], [-1557, -597], [-1501, -560], [-1341, -568], [-1196, -592], [-1052, -614], [-1067, -723], [-1085, -827]], from: 0, to: 70 },
  { id: "golden-gate", name: "Golden Gate Sprint", about: "All of Marina Boulevard with the bridge before you, round the Marina and back along the Green", sights: ["Golden Gate view", "Marina Green", "Palace of Fine Arts"],
    by: [[-1085, -827], [-1231, -811], [-1386, -929], [-1559, -965], [-1771, -931], [-1977, -898], [-2133, -872], [-2116, -768], [-2100, -664], [-2083, -560], [-1936, -583], [-1950, -668], [-1969, -791], [-1966, -871], [-1977, -898], [-1771, -931], [-1559, -965], [-1437, -968]], from: 20, to: 70 },
  { id: "moscone", name: "Moscone Circuit", about: "Round the ball fields, two laps", sights: ["Moscone Rec Center", "Fillmore Street", "Fort Mason hill"], ring: true, laps: 2,
    by: [[-1341, -568], [-1196, -592], [-1052, -614], [-1035, -516], [-1018, -412], [-1163, -388], [-1308, -365], [-1453, -342], [-1486, -553], [-1341, -568]] },
  { id: "mansions", name: "Mansion Mile", about: "Broadway's mansions, the hills of Pacific Heights and Lafayette Park", sights: ["Flood Mansion", "Bourn Mansion", "Spreckels Mansion", "Lafayette Park"],
    by: [[-613, 270], [-758, 293], [-902, 316], [-1047, 340], [-1191, 363], [-1336, 386], [-1320, 489], [-1175, 466], [-1030, 443], [-886, 419], [-741, 396], [-597, 373], [-580, 470], [-565, 568], [-713, 592], [-855, 615], [-870, 517], [-886, 419], [-902, 316]], from: 0, to: 70 },
  { id: "ghirardelli", name: "Ghirardelli Laps", about: "Ghirardelli Square, the cable car's turntable and Hyde Street, three laps", sights: ["Ghirardelli Square", "Aquatic Park", "Hyde Street Pier", "The Buena Vista"], ring: true, laps: 3,
    by: [[-217, -969], [-72, -993], [-56, -888], [-202, -863], [-345, -839], [-362, -944], [-217, -969]] },
  // (One street wide where it winds: two cars, one behind the other there. Filbert is driven up, against its one way.)
  { id: "lombard", name: "Lombard Duel", about: "Hyde Street's cable car hill, down the crooked block of Lombard, and up Filbert again. Two cars, no room to pass in the bends", sights: ["Lombard Street", "Hyde Street cable car", "Bay view from Hyde"], ring: true, laps: 2, duel: true, against: "Filbert Street",
    by: [[43, -266], [27, -369], [11, -473], [64, -487], [155, -497], [188, -289], [43, -266]] },
  // The Grand Tour's legs. The neighborhoods that are built do not touch: between them the clock stops and the club drives over.
  { id: "tour-marina", tour: "grand-tour", leg: 1, name: "Palace to Fort Mason", about: "", sights: ["Palace of Fine Arts", "Marina Green", "Fort Mason Center"],
    by: [[-2050, -353], [-2066, -456], [-2083, -560], [-2100, -664], [-2116, -768], [-2133, -872], [-1977, -898], [-1771, -931], [-1559, -965], [-1386, -929], [-1231, -811], [-1085, -827], [-1052, -614]], from: 10, to: 60 },
  { id: "tour-wharf", tour: "grand-tour", leg: 2, name: "Ghirardelli", about: "", sights: ["Ghirardelli Square", "Aquatic Park", "The Buena Vista"],
    by: [[-345, -839], [-362, -944], [-217, -969], [-72, -993], [-56, -888], [-202, -863], [-345, -839], [-362, -944], [-217, -969]], from: 0, to: 60 },
  { id: "tour-lombard", tour: "grand-tour", leg: 3, name: "Down Lombard", about: "", sights: ["Hyde Street cable car", "Lombard Street"],
    by: [[43, -266], [27, -369], [11, -473], [64, -487], [155, -497], [188, -289]], from: 6, to: 45 },
  { id: "tour-heights", tour: "grand-tour", leg: 4, name: "Pacific Heights", about: "", sights: ["Spreckels Mansion", "Lafayette Park", "Flood Mansion", "Bay view from Broadway"],
    by: [[-565, 568], [-713, 592], [-855, 615], [-870, 517], [-886, 419], [-1030, 443], [-1175, 466], [-1320, 489], [-1336, 386], [-1191, 363], [-1047, 340], [-902, 316], [-758, 293]], from: 12, to: 60 },
];
//: The long one: legs in a row, for somebody who has won a few.
export const TOURS = [{ id: "grand-tour", name: "Grand Tour", about: "Palace of Fine Arts, Marina Green, Ghirardelli, down Lombard and home over Pacific Heights", legs: ["tour-marina", "tour-wharf", "tour-lombard", "tour-heights"], wins: 3 }];

//: A car's half width and what it leaves beside it (m), and how wide a row of parked cars is.
const CAR = 0.95, KEEP = 0.9, CLEAR = 0.7, PARKED = 2.15, STEP = 2;

// ---- how far it is to the kerb ------------------------------------------------------------------------------

//: The roadway round a course, 0.5 m a place: how far each is from what is no roadway (m, two passes over it).
export function roomOf(onRoad, box, R = 0.5) {
  const [x0, z0, x1, z1] = box, w = Math.ceil((x1 - x0) / R), h = Math.ceil((z1 - z0) / R), d = new Float32Array(w * h), A = R, B = R * Math.SQRT2;
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) d[j * w + i] = onRoad(x0 + (i + 0.5) * R, z0 + (j + 0.5) * R) === true ? 1e6 : 0;
  const at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : d[j * w + i]);
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) { const k = j * w + i; if (d[k]) d[k] = Math.min(d[k], at(i - 1, j) + A, at(i, j - 1) + A, at(i - 1, j - 1) + B, at(i + 1, j - 1) + B); }
  for (let j = h - 1; j >= 0; j -= 1) for (let i = w - 1; i >= 0; i -= 1) { const k = j * w + i; if (d[k]) d[k] = Math.min(d[k], at(i + 1, j) + A, at(i, j + 1) + A, at(i + 1, j + 1) + B, at(i - 1, j + 1) + B); }
  return (x, z) => { const u = (x - x0) / R - 0.5, v = (z - z0) / R - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; };
}

// ---- a course ------------------------------------------------------------------------------------------------

const hyp = Math.hypot;
const lengthOf = (P, ring) => { let L = 0; for (let i = 1; i < P.length + (ring ? 1 : 0); i += 1) { const a = P[i - 1], b = P[i % P.length]; L += hyp(b[0] - a[0], b[1] - a[1]); } return L; };
function resample(P, step, ring) {
  const s = [0]; const Q = ring ? [...P, P[0]] : P; for (let i = 1; i < Q.length; i += 1) s.push(s[i - 1] + hyp(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
  const L = s.at(-1), n = Math.max(2, Math.round(L / step)), out = []; let k = 0;
  for (let i = 0; i < (ring ? n : n + 1); i += 1) { const d = (L * i) / n; while (k < Q.length - 2 && s[k + 1] < d) k += 1; const t = (d - s[k]) / Math.max(1e-9, s[k + 1] - s[k]); out.push(Q[k].map((v, c) => v + (Q[k + 1][c] - v) * t)); }
  return out;
}
//: The shortest lawful way from one junction to another, not back the way one came. (Streets.search goes by what a driver likes: it
//: would sooner go round three blocks than along the boulevard, and a race is not that.)
function shortest(S, a, b, from, against = null) {
  // (A street driven against its one way, where the course says so: its edges the other way round.)
  const back = new Map(); if (against) S.edges.forEach((E, i) => { for (const e of E || []) if (e.drive && e.name === against) { if (!back.has(e.to)) back.set(e.to, []); back.get(e.to).push({ ...e, to: i }); } });
  const g = new Map([[a, 0]]), prev = new Map(), open = [[0, a]];
  while (open.length) {
    let k = 0; for (let i = 1; i < open.length; i += 1) if (open[i][0] < open[k][0]) k = i;
    const [d, n] = open.splice(k, 1)[0]; if (d > (g.get(n) ?? Infinity)) continue; if (n === b) { const ids = [b]; while (ids[0] !== a) ids.unshift(prev.get(ids[0])); return { ids, length: d }; }
    if (d > 700) return null;
    for (const e of [...S.edges[n], ...(back.get(n) || [])]) { if (!e.drive || e.cls === "service" || (n === a && e.to === from)) continue; const q = S.nodes[e.to], t = d + hyp(q.x - S.nodes[n].x, q.z - S.nodes[n].z); if (t < (g.get(e.to) ?? Infinity)) { g.set(e.to, t); prev.set(e.to, n); open.push([t, e.to]); } }
  }
  return null;
}
export function lay(live, room, plan) {
  const S = live.streets, K = live.city.kerbside, ring = Boolean(plan.ring);
  // The streets' own way from corner to corner. A street with an island is two ways on the map, and a corner of it several points: of
  // all near each corner those are taken that make the shortest lawful way of the whole.
  const near = ([x, z]) => { const all = []; for (let i = 0; i < S.nodes.length; i += 1) { const q = S.nodes[i], d = hyp(q.x - x, q.z - z); if (d < 26 && S.edges[i]?.some((e) => e.drive)) all.push({ i, d }); } if (!all.length) throw new Error(`${plan.id}: no street at ${x}, ${z}`); return all.sort((a, b) => a.d - b.d).slice(0, 9); };
  const against = []; let front = near(plan.by[0]).map((q) => ({ i: q.i, cost: q.d, ids: [q.i], first: q.i }));
  for (let k = 1; k < plan.by.length; k += 1) {
    const next = [], last = ring && k === plan.by.length - 1;
    for (const q of near(plan.by[k])) {
      let best = null;
      for (const f of front) {
        if (last && q.i !== f.first) continue;
        if (f.i === q.i) { if (!best || f.cost + q.d < best.cost) best = { i: q.i, cost: f.cost + q.d, ids: f.ids, first: f.first }; continue; }
        const r = shortest(S, f.i, q.i, f.ids.length > 1 ? f.ids.at(-2) : null, plan.against); if (!r) continue;
        const cost = f.cost + r.length + q.d * 1.5; if (!best || cost < best.cost) best = { i: q.i, cost, ids: [...f.ids, ...r.ids.slice(1)], first: f.first, len: r.length };
      }
      if (best) next.push(best);
    }
    const crow = hyp(plan.by[k][0] - plan.by[k - 1][0], plan.by[k][1] - plan.by[k - 1][1]), good = next.filter((q) => (q.len || 0) < crow * 1.35 + 45);
    if (!good.length) throw new Error(`${plan.id}: no lawful way from ${plan.by[k - 1]} to ${plan.by[k]} (${next.map((q) => Math.round(q.len))} m, ${Math.round(crow)} m apart)`);
    front = good;
  }
  const ids = front.sort((a, b) => a.cost - b.cost)[0].ids;
  // (As one route, for the lanes: each piece's own numbers from its street.)
  const pts = ids.map((i) => [S.nodes[i].x, S.nodes[i].z]), edges = ids.slice(1).map((b, i) => S.edges[ids[i]].find((e) => e.to === b) || S.edges[b].find((e) => e.to === ids[i]));
  const s = [0]; for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const whole = { ids, pts, s, length: s.at(-1), classes: edges.map((e) => e.cls), halves: edges.map((e) => e.half), parks: edges.map((e) => e.park ?? null), lanes: edges.map((e) => e.lanes || 2), oneways: edges.map((e, i) => !S.edges[ids[i + 1]].some((r) => r.to === ids[i] && r.drive)), bikes: edges.map((e) => e.bike || null), twins: edges.map((e, i) => S.twinOf(ids[i], e)), turns: edges.map((e) => e.turns || null), mode: "drive" };
  const names = []; edges.forEach((e, i) => { if (e.name && names.at(-1)?.name !== e.name) names.push({ name: e.name, at: s[i] }); });
  let P = []; for (let d = 0; d <= whole.length; d += 1) { const q = alongRoute(whole, d, DRIVE_LANE); P.push([q.x, q.z, d]); }
  if (ring) { while (hyp(P.at(-1)[0] - P[0][0], P.at(-1)[1] - P[0][1]) < 1.5) P.pop(); }
  P = resample(P, STEP, ring);
  const n = P.length, at = (Q, i) => (ring ? Q[(i + n * 8) % n] : Q[Math.max(0, Math.min(n - 1, i))]), P0 = P.map((q) => [...q]);
  const dir = (Q, i, w = 2) => { const a = at(Q, i - w), b = at(Q, i + w), L = hyp(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  // Where the streets turn: there the line may leave its lane, before, in and after the corner.
  const turn = P0.map((_, i) => { const a = dir(P0, i - 7, 3), b = dir(P0, i + 7, 3); return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))); });
  const bend = P0.map((_, i) => { let m = 0; for (let k = -14; k <= 14; k += 1) m = Math.max(m, at(turn, i + k) * Math.max(0, 1 - Math.max(0, Math.abs(k) - 5) / 10)); return Math.min(1, m / 0.9); });
  // Beside a kerb where cars are parked: as far from it as they stick out and a little.
  const parked = P0.map((q, i) => { const [dx, dz] = dir(P0, i); const side = (sg) => { const k = K.kerbNear(q[0] - dz * sg * 3, q[1] + dx * sg * 3, 8, dx, dz); return k && (k.x - q[0]) * -dz * sg + (k.z - q[1]) * dx * sg > 0 && !K.kerbParking(k.x, k.z, dx, dz, 1.5); }; return room(q[0], q[1]) < 2.6 ? [false, false] : [side(-1), side(1)]; });
  // The line: an elastic band laid on the lane. It pulls itself into the widest curve there is room for, keeps off what is no roadway and
  // off parked cars, and may leave its lane by half a metre on a straight and by up to ``most`` about a corner.
  const most = bend.map((k) => 0.5 + 5.2 * k), grad = (x, z) => { const a = room(x + 0.6, z) - room(x - 0.6, z), b = room(x, z + 0.6) - room(x, z - 0.6), l = hyp(a, b); return l > 1e-6 ? [a / l, b / l] : [0, 0]; };
  let line = P0.map((q, i) => [q[0], q[1], q[2], i]);
  const lane = (p, i) => { let b = null, bd = Infinity; for (let k = -6; k <= 6; k += 1) { const j = ring ? (i + k + n * 8) % n : Math.max(0, Math.min(n - 1, i + k)), d = hyp(P0[j][0] - p[0], P0[j][1] - p[1]); if (d < bd) { bd = d; b = j; } } return [b, bd]; };
  for (let pass = 0; pass < 1600; pass += 1) {
    const c = line.map((q) => [q[0], q[1]]), g = (i) => (ring ? c[(i + n * 8) % n] : i < 0 ? [2 * c[0][0] - c[-i][0], 2 * c[0][1] - c[-i][1]] : i >= n ? [2 * c[n - 1][0] - c[2 * n - 2 - i][0], 2 * c[n - 1][1] - c[2 * n - 2 - i][1]] : c[i]);
    for (let i = ring ? 0 : 1; i < (ring ? n : n - 1); i += 1) {
      const p = c[i]; let x = p[0], z = p[1];
      // (Towards where the curve through its neighbours would have it: bends are spread out, not cut short.)
      for (const [w, k] of [[0.34, 1], [0.22, 3]]) { const a = g(i - k), b = g(i + k), a2 = g(i - 2 * k), b2 = g(i + 2 * k); x += w * ((4 * (a[0] + b[0]) - (a2[0] + b2[0])) / 6 - p[0]); z += w * ((4 * (a[1] + b[1]) - (a2[1] + b2[1])) / 6 - p[1]); }
      const [j, away] = lane([x, z], i); if (away > most[j]) { const t = (away - most[j]) / away * 0.5; x += (P0[j][0] - x) * t; z += (P0[j][1] - z) * t; }
      const [gx, gz] = grad(x, z), [dx, dz] = dir(P0, j), side = -gx * -dz + -gz * dx > 0 ? 1 : 0, lack = CAR + KEEP + (parked[j][side] ? PARKED : 0) - room(x, z); if (lack > 0) { const t = Math.min(0.5, lack * 0.9); x += gx * t; z += gz * t; }
      line[i][0] = x; line[i][1] = z;
    }
    if (pass % 40 === 39) { const q = resample(line, STEP, ring); if (q.length === n) line = q; else line = resample(line, line.length && lengthOf(line, ring) / (ring ? n : n - 1), ring); }
  }
  line = resample(line, STEP, ring);
  const m = line.length, L = (i) => (ring ? line[(i + m * 8) % m] : line[Math.max(0, Math.min(m - 1, i))]);
  // And how far beside it one can go, either side (m, at most 6): till a car's side would be in something.
  const beside = (i, sg) => { const q = L(i), a = L(i - 1), b = L(i + 1), D = hyp(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / D * sg, nz = (b[0] - a[0]) / D * sg, j = Math.round(q[3]) % n, row = parked[j]?.[sg > 0 ? 1 : 0] ? PARKED : 0; let t = 0; for (; t < 6; t += 0.1) if (room(q[0] + nx * (t + 0.1), q[1] + nz * (t + 0.1)) - CAR - 0.3 < 0 || (row && room(q[0] + nx * (t + 0.1), q[1] + nz * (t + 0.1)) - CAR - 0.3 - row < 0)) break; return t; };
  // (The band gives in where it is pulled hard: round an island's end it lay so near that a car's side was in the sign on it. Where there is
  // less than CLEAR on one side and more on the other, the line goes over, and so do 12 m before and after, by less and less.
  // Only where it is so for more than a place or two in a street with room on the other side; elsewhere the band is right. The crooked block is as wide as
  // a car and has a rule of its own: racing.mjs, "tight".)
  const sides = () => line.map((_, i) => [beside(i, -1), beside(i, 1)]), shut = (q) => Math.min(...q) < 0.4 && q[0] + q[1] > (/lombard/.test(plan.id) ? 9 : 1.5), first = sides(), near1 = (i, k) => first[ring ? (i + k + m) % m : Math.max(0, Math.min(m - 1, i + k))];
  const wrong = first.map((q, i) => shut(q) && (shut(near1(i, -1)) || shut(near1(i, 1))) && [-3, -2, -1, 1, 2, 3].filter((k) => shut(near1(i, k))).length >= 2), about = (i) => { for (let k = -5; k <= 5; k += 1) if (wrong[ring ? (i + k + m) % m : i + k]) return true; return false; };
  if (wrong.some(Boolean)) for (let pass = 0; pass < 14; pass += 1) {
    const over = sides().map(([l, r], i) => (!about(i) || Math.min(l, r) >= CLEAR || Math.abs(l - r) < 0.2 ? 0 : l < r ? Math.min(CLEAR - l, (r - l) / 2) : -Math.min(CLEAR - r, (l - r) / 2)));
    if (!over.some((v) => Math.abs(v) > 0.05)) break;
    const by = line.map((_, i) => { let up = 0, down = 0; for (let k = -6; k <= 6; k += 1) { const j = ring ? (i + k + m * 8) % m : i + k; if (j < 0 || j >= m) continue; const v = over[j] * (0.5 + 0.5 * Math.cos(k / 7 * Math.PI)); up = Math.max(up, v); down = Math.min(down, v); } return (up + down) * 0.8; });
    const was = line.map((q) => [q[0], q[1]]), w = (i) => (ring ? was[(i + m * 8) % m] : was[Math.max(0, Math.min(m - 1, i))]);
    line.forEach((q, i) => { const A = w(i - 1), B = w(i + 1), D = hyp(B[0] - A[0], B[1] - A[1]) || 1; q[0] -= (B[1] - A[1]) / D * by[i]; q[1] += (B[0] - A[0]) / D * by[i]; });
  }
  const rooms = line.map((_, i) => [beside(i, -1), beside(i, 1)]);
  const out = { id: plan.id, name: plan.name, about: plan.about, sights: plan.sights, ...(plan.duel ? { duel: true } : {}), ...(plan.tour ? { tour: plan.tour, leg: plan.leg } : {}), ring, laps: plan.laps || 1, step: 0, pts: [], left: [], right: [], streets: [], against };
  for (let i = 0; i < m; i += 1) { out.pts.push([Math.round(line[i][0] * 100) / 100, Math.round(line[i][1] * 100) / 100]); out.left.push(Math.round(rooms[i][0] * 10) / 10); out.right.push(Math.round(rooms[i][1] * 10) / 10); }
  const sum = lengthOf(out.pts, ring), a0 = 0; out.lap_m = Math.round(sum * 100) / 100; out.step = sum / (ring ? m : m - 1);
  // (Where the grid's line is, behind it room for three rows; and where it is over, behind it room to come to a stand.)
  out.start = (plan.from || 0) + 30; if (!ring) out.finish = Math.round(sum - (plan.to || 70)); out.length = Math.round(ring ? sum * out.laps : out.finish - out.start);
  for (const q of names) { const i = line.findIndex((p) => p[2] >= q.at + 6); if (i >= 0) { const st = Math.max(0, (i - a0)) * out.step; if (out.streets.at(-1)?.name !== q.name) out.streets.push({ name: q.name, s: Math.round(st) }); } }
  return out;
}

//: What there is to know of a course before anybody drives it.
export function judge(c) {
  const P = c.pts, n = P.length, at = (i) => (c.ring ? P[(i + n * 4) % n] : P[Math.max(0, Math.min(n - 1, i))]); let least = Infinity, where = 0, tight = Infinity, off = 0;
  for (let i = 0; i < n; i += 1) { const a = at(i - 2), b = at(i), d = at(i + 2), A = hyp(b[0] - a[0], b[1] - a[1]), B = hyp(d[0] - b[0], d[1] - b[1]), C = hyp(d[0] - a[0], d[1] - a[1]), area = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / 2, r = area > 1e-6 ? (A * B * C) / (4 * area) : Infinity; if (r < least && i > 1 && i < n - 2) { least = r; where = i; } tight = Math.min(tight, c.left[i] + c.right[i]); if (!inSquares(P[i][0], P[i][1])) off += 1; }
  return { length: c.length, lap: c.lap_m, tightest_bend_m: Math.round(least * 10) / 10, at: P[where], narrowest_m: Math.round(tight * 10) / 10, narrow: P.filter((_, i) => c.left[i] + c.right[i] < 0.6).length, outside: off };
}

export function theCity(log = () => {}) {
  const { R, canon } = loadCity(), F = frameOf(canon.projection), ground = readGround(GROUND_DIR, F), district = loadDistrict({ R, canon, area: "built", ground, log });
  return new LiveCity({ R, district, ground, log, transit: false });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; }, only = arg("--only"), live = theCity(), out = [];
  for (const plan of PLAN) {
    if (only && plan.id !== only) continue;
    const xs = plan.by.map((q) => q[0]), zs = plan.by.map((q) => q[1]), box = [Math.min(...xs) - 60, Math.min(...zs) - 60, Math.max(...xs) + 60, Math.max(...zs) + 60];
    try { const c = lay(live, roomOf((x, z) => live.city.kerbside.onRoad(x, z), box), plan); out.push(c); console.log(c.id, JSON.stringify(judge(c)), c.against.length ? `against one way: ${JSON.stringify(c.against)}` : "", c.streets.map((q) => `${q.name}@${q.s}`).join(", ")); } catch (error) { console.log(plan.id, "FAILED", error.stack.split("\n").slice(0, 4).join(" ")); }
  }
  if (!only || arg("--out")) writeFileSync(arg("--out") || resolve(ROOT, "docs/city/race-courses.json"), JSON.stringify({ about: "Made by tools/race/courses.mjs; the line of each race course in the page's metres, and the room left and right of it.", tours: TOURS, courses: out.map(({ against, ...c }) => c) }));
  // (What the city's books need of them, without the lines.)
  if (!only && !arg("--out")) {
    const rows = [...PLAN.filter((q) => !q.tour).map((q) => ({ q, legs: [q.id] })), ...TOURS.map((q) => ({ q, legs: q.legs }))].map(({ q, legs }) => {
      const first = out.find((c) => c.id === legs[0]), i = Math.round((first.start - 6) / first.step), [x, z] = first.pts[i], street = [...first.streets].reverse().find((w) => w.s <= first.start) || first.streets[0];
      return { id: q.id, name: q.name, about: q.about, legs, x: Math.round(x), z: Math.round(z), street: street.name, length: legs.reduce((a, id) => a + out.find((c) => c.id === id).length, 0), sights: [...new Set(legs.flatMap((id) => out.find((c) => c.id === id).sights))], ...(q.duel ? { duel: true } : {}), ...(q.wins ? { wins: q.wins } : {}) };
    });
    writeFileSync(resolve(ROOT, "docs/city/race-places.mjs"), `// Where each race begins and how long it is (made by tools/race/courses.mjs from the courses; not to be changed by hand).\nexport const RACE_PLACES = [\n${rows.map((r) => `  ${JSON.stringify(r)},`).join("\n")}\n];\n`);
  }
}
