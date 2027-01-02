// The weekend's events: one calendar of what is on -- the Sunday farmers' market at Fort Mason,
// youth soccer at Moscone on Saturday mornings, an afternoon on the Marina Green, a stroll round
// the Palace of Fine Arts' lagoon, stoop sales and open houses -- and who goes. Each event is a
// venue (an open place: a market's stall rows, a field's sidelines, a lawn) with its hours, and a
// draw: of the grown-ups within reach and free then, so many go, more of those it is for (parents
// to their children's game), households together. The day's plan (routines.mjs) fits it into
// their free time; the fleet has them about the venue -- along the stalls, on the sideline, on the
// grass -- not stood in one spot (``spotAt``), and the page draws the market's stalls.
//
// Closed form: what is on and who goes is worked out from the day and the person, the same in
// every browser and on the server. Pure (tests/city_events.test.mjs).

import { hash32 } from "./people.mjs";

//: The events, real ones of the Marina where there are (Fort Mason Center's farmers' market is
//: Sundays 9:30-13:30). ``days``: weekdays (0 Sunday); ``from``/``to``: minutes of the day;
//: ``at``: [lon, lat]; ``r``: the venue's size (m); ``layout``: how people are about it;
//: ``draw``: the share of grown-ups within ``reach`` m and free who go; ``for``: who it draws
//: more of ({children: ages}: households with a child that age, at ``for.draw``); ``stay``:
//: minutes there.
//: ``half`` (a lawn): the grass is no circle -- half its length and half its depth (m). Until 2 January 2027 the Marina
//: Green's afternoon was a circle of 60 m round the curb of Marina Boulevard: people sat in the road and before the houses.
export const WEEKEND_EVENTS = [
  { id: "fort-mason-market", kind: "market", label: "At the farmers' market", name: "the farmers' market at Fort Mason", days: [0], from: 570, to: 810,
    at: [-122.4316, 37.8064], r: 38, layout: "market", rows: 4, draw: 0.07, reach: 1600, stay: [30, 70], yaw: 0.35 },
  { id: "moscone-soccer", kind: "game", label: "Watching the soccer", name: "youth soccer at Moscone", days: [6], from: 540, to: 780,
    at: [-122.4331, 37.8026], r: 34, layout: "field", draw: 0.01, reach: 1500, stay: [60, 110], for: { children: [5, 13], draw: 0.26 }, yaw: 0.05 },
  { id: "marina-green", kind: "park", label: "On the Marina Green", name: "an afternoon on the Marina Green", days: [6, 0], from: 690, to: 1050,
    at: [-122.43993, 37.80654], r: 60, half: [65, 16], layout: "lawn", draw: 0.05, reach: 1400, stay: [45, 120], yaw: 0 },
  { id: "palace-lagoon", kind: "stroll", label: "Round the Palace of Fine Arts", name: "a stroll round the Palace of Fine Arts", days: [6, 0], from: 600, to: 1080,
    at: [-122.4480, 37.8025], r: 45, layout: "lawn", draw: 0.025, reach: 1500, stay: [30, 70], yaw: 0 },
];
//: Stoop sales (a Saturday morning, one home in so many) and open houses (a Sunday afternoon at a
//: home for sale): made from the homes themselves.
export const HOME_EVENTS = {
  stoop: { label: "At a stoop sale", name: "a stoop sale", day: 6, from: 540, to: 780, share: 1 / 180, draw: 0.02, reach: 350, stay: [10, 25] },
  open: { label: "At an open house", name: "an open house", day: 0, from: 840, to: 960, share: 1 / 220, draw: 0.012, reach: 900, stay: [15, 30] },
};

//: The lon/lat of the district's places fitted to their (x, z): a function to put a [lon, lat] on
//: the page's ground (the district's own projection, near enough for a venue). Cached per list.
const FITS = new WeakMap();
export function lonLatToXZ(places, toLonLat = null) {
  let f = FITS.get(places);
  if (f) return f;
  // (Places without their lon/lat have it from the district's own projection, where there is one.)
  const P = [];
  for (const p of places) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    if (Number.isFinite(p.lon) && Number.isFinite(p.lat)) P.push(p);
    else if (toLonLat) { const [lon, lat] = toLonLat(p.x, p.z) || []; if (Number.isFinite(lon)) P.push({ x: p.x, z: p.z, lon, lat }); }
    if (P.length > 400) break;
  }
  const solve = (key) => {
    const S = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const p of P) { const v = [p.lon, p.lat, 1]; for (let i = 0; i < 3; i += 1) { S[i][3] += v[i] * p[key]; for (let j = 0; j < 3; j += 1) S[i][j] += v[i] * v[j]; } }
    for (let i = 0; i < 3; i += 1) {
      let m = i; for (let k = i + 1; k < 3; k += 1) if (Math.abs(S[k][i]) > Math.abs(S[m][i])) m = k;
      [S[i], S[m]] = [S[m], S[i]];
      for (let k = 0; k < 3; k += 1) if (k !== i && S[i][i]) { const q = S[k][i] / S[i][i]; for (let j = i; j < 4; j += 1) S[k][j] -= q * S[i][j]; }
    }
    return S.map((r, i) => (r[i] ? r[3] / r[i] : 0));
  };
  const fx = P.length >= 3 ? solve("x") : null, fz = P.length >= 3 ? solve("z") : null;
  f = (lon, lat) => (fx ? { x: fx[0] * lon + fx[1] * lat + fx[2], z: fz[0] * lon + fz[1] * lat + fz[2] } : null);
  FITS.set(places, f);
  return f;
}
//: The venues as the district's places (``places``: the roster's list): {id: "event:<id>", x, z,
//: use: "park", keys, event} -- only those on the district's ground (within its places).
export function eventVenues(places, toLonLat = null) {
  const xz = lonLatToXZ(places, toLonLat), out = [];
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of places) { if (!Number.isFinite(p.x)) continue; lo = [Math.min(lo[0], p.x), Math.min(lo[1], p.z)]; hi = [Math.max(hi[0], p.x), Math.max(hi[1], p.z)]; }
  for (const ev of WEEKEND_EVENTS) {
    const at = xz(ev.at[0], ev.at[1]);
    if (!at || at.x < lo[0] - 300 || at.x > hi[0] + 300 || at.z < lo[1] - 300 || at.z > hi[1] + 300) continue;
    out.push({ id: `event:${ev.id}`, name: ev.name, x: at.x, z: at.z, use: "park", keys: new Set(["use:park", `event:${ev.kind}`]), shops: [], event: ev, outdoor: true, area: Math.PI * ev.r * ev.r });
  }
  return out;
}

//: The events on ``weekday`` that a person living at ``home`` ({x, z}) could go to, with the
//: venue: [{ev, venue, d}] (nearest first). ``venues``: eventVenues.
const VENUES = new WeakMap();
//: The venues among a district's places (the roster adds them: fleet.mjs Roster.add).
export function venuesIn(places) {
  let v = VENUES.get(places);
  if (!v) { v = places.filter((p) => p.event); VENUES.set(places, v); }
  return v;
}
export function eventsNear(venues, weekday, home) {
  const out = [];
  for (const v of venues) {
    const ev = v.event;
    if (!ev.days.includes(weekday)) continue;
    const d = Math.hypot(v.x - home.x, v.z - home.z);
    if (d <= ev.reach) out.push({ ev, venue: v, d });
  }
  return out.sort((a, b) => a.d - b.d);
}
//: Whether a household goes to ``ev`` on ``day`` (all of it together: the draw is the household's,
//: not each one's), more for a household it is for, less the further they live: and if so, when
//: they get there (minutes) and how long they stay. ``hh``: {id, members: [{age}]}.
export function goesTo(ev, hh, day, d, { outgoing = 1 } = {}) {
  const kids = ev.for?.children ? (hh?.members || []).some((m) => (m.age ?? 30) >= ev.for.children[0] && (m.age ?? 30) <= ev.for.children[1]) : false;
  const base = kids ? ev.for.draw : ev.draw;
  const far = Math.max(0.25, 1 - d / (ev.reach * 1.25));
  const u = (hash32(hh?.id ?? "", ev.id, day, "go") % 100000) / 100000;
  if (u >= base * far * outgoing) return null;
  const v = (hash32(hh?.id ?? "", ev.id, day, "when") % 100000) / 100000;
  const stay = ev.stay[0] + Math.floor(((hash32(hh?.id ?? "", ev.id, day, "stay") % 1000) / 1000) * (ev.stay[1] - ev.stay[0] + 1));
  // (Most come in the first half of it; a game is watched from its start.)
  const latest = Math.max(ev.from, ev.to - stay);
  const at = ev.layout === "field" ? ev.from + Math.floor(v * 15) : ev.from + Math.floor(v * v * (latest - ev.from));
  return { at, stay: Math.min(stay, ev.to - at), kids };
}

//: Where someone at an event is ``minute`` into the day (fleet minutes of their stay), and whether
//: they are walking between spots: at a market along the stall rows (a stall a few minutes, then
//: on to the next), at a game on the sideline (the children on the field, running), on a lawn on
//: the grass in their household's spot. ``seed``: the person; ``group``: their household's (who
//: keep together); ``k``: their place in it. Returns {x, z, yaw, moving, gesture?, activity}.
//: A market's rows of stalls: ROW_M apart, in pairs facing each other across a shoppers' aisle
//: (the backs of the next pair behind them); each stall STALL_M wide.
export const ROW_M = 7, STALL_M = 3.4;
const faceTo = (dx, dz) => Math.atan2(-dx, -dz);
//: Row ``row`` of ``rows``: where it is across the venue (m from its middle) and which way it faces (+1/-1 across).
const rowAt = (row, rows) => ({ u: (row - (rows - 1) / 2) * ROW_M, faces: row % 2 ? -1 : 1 });
export function spotAt(venue, { seed, group = seed, k = 0, child = false, sits = true }, t0, minute) {
  const ev = venue.event, r = ev.r, c = Math.cos(ev.yaw || 0), s = Math.sin(ev.yaw || 0);
  const at = (u, w) => ({ x: venue.x + u * c - w * s, z: venue.z + u * s + w * c });   // u across, w along
  const dirOf = (du, dw) => faceTo(du * c - dw * s, du * s + dw * c);
  const h = (...a) => (hash32(...a) % 100000) / 100000;
  const leg = Math.max(0, Math.floor((minute - t0) / 4)), into = (minute - t0) / 4 - leg;
  // Each household keeps together: one spot for them, each a step from the next.
  const spotOf = (L) => {
    if (ev.layout === "market") {
      // Down one of the shoppers' aisles, in front of a stall on one side of it, facing it.
      const rows = ev.rows || 4, pairs = Math.max(1, Math.floor(rows / 2)), pair = Math.floor(h(group, L, "aisle") * pairs);
      const a = rowAt(pair * 2, rows), b = rowAt(pair * 2 + 1, rows), mid = (a.u + b.u) / 2;
      const side = h(group, L, "side") < 0.5 ? -1 : 1, along = (h(group, L, "along") - 0.5) * 1.5 * r;
      // (A stall's front is 1.2 m into the aisle from its row; they stand a step in front of it.)
      const u = side < 0 ? a.u + 1.2 + 0.75 : b.u - 1.2 - 0.75;
      return { p: at(u + (k % 2) * 0.2 * -side, along + k * 0.62), face: dirOf(side < 0 ? -1 : 1, 0), aisle: pair, mid, along };
    }
    if (ev.layout === "field") {
      if (child) {
        // On the field: running about it.
        return { p: at((h(seed, L, "u") - 0.5) * 1.6 * r, (h(seed, L, "w") - 0.5) * 1.1 * r), face: h(seed, L, "f") * 6.283, run: true };
      }
      // On the sideline, along one long side, facing the field.
      const side = h(group, "side") < 0.5 ? -1 : 1, along = (h(group, L, "along") - 0.5) * 1.6 * r;
      return { p: at(side * (0.62 * r + 2 + k * 0.1), along + k * 0.7), face: dirOf(-side, 0) };
    }
    // A lawn: the household's spot on the grass (kept the whole stay, a few steps about it now and then).
    // (``sits`` false: where nobody can be shown sitting on the ground, they stand about on it.)
    const a = h(group, "a") * 6.283, d = Math.sqrt(h(group, "d")) * r * 0.85;
    const jig = L % 3 === 2 ? 1 : 0;
    if (ev.half) {
      const P = at((2 * h(group, "a") - 1) * (ev.half[0] - 2) + (k - 0.5) * 0.85 + jig * 0.6, (2 * h(group, "d") - 1) * (ev.half[1] - 2) + k * 0.35);
      return { p: P, face: a + Math.PI + k * 0.6, sit: sits && ev.kind === "park" && jig === 0 };
    }
    return { p: { x: venue.x + Math.cos(a) * d + (k - 0.5) * 0.85 + jig * 0.6, z: venue.z + Math.sin(a) * d + k * 0.35 }, face: a + Math.PI + k * 0.6, sit: sits && ev.kind === "park" && jig === 0 };
  };
  const A = spotOf(leg), B = spotOf(leg + 1);
  // The end of each leg: on to the next spot (at a walk; a child at a run). In a market, to
  // another aisle by the end of the rows -- out of this aisle, across and down the next -- never
  // through the stalls; the walk takes as long as its length at their pace.
  let path = [A.p, B.p];
  if (ev.layout === "market" && A.aisle !== B.aisle) {
    const end = (A.along + B.along >= 0 ? 1 : -1) * 0.95 * r;
    path = [A.p, at(A.mid, end), at(B.mid, end), B.p];
  }
  let len = 0;
  for (let i = 1; i < path.length; i += 1) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  const pace = child ? 2.6 : 1.1;
  const walkF = child ? 0.6 : Math.min(0.75, Math.max(0.12, len / pace / 240));
  if (into > 1 - walkF && len > 0.01) {
    let d = ((into - (1 - walkF)) / walkF) * len, i = 1;
    for (; i < path.length - 1; i += 1) { const l = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z); if (d <= l) break; d -= l; }
    const P = path[i - 1], Q = path[i], l = Math.hypot(Q.x - P.x, Q.z - P.z) || 1, f = Math.min(1, d / l);
    return { x: P.x + (Q.x - P.x) * f, z: P.z + (Q.z - P.z) * f, yaw: Math.atan2(-(Q.x - P.x), -(Q.z - P.z)), moving: true, speed: pace, activity: child ? "playing soccer" : ev.label };
  }
  return { x: A.p.x, z: A.p.z, yaw: A.face, moving: Boolean(A.run && child), speed: A.run ? 2.4 : 0, gesture: A.sit ? { kind: "sit", f: 1 } : null,
    activity: child && ev.layout === "field" ? "playing soccer" : ev.layout === "market" ? "looking at a stall" : ev.layout === "field" ? "watching the game" : ev.label };
}

//: The way between the street (``gate``) and a spot at the venue, as a line of points from the
//: gate: straight over a field or a lawn; into a market by the end of the rows nearer the gate and
//: down the spot's aisle -- never through the stalls.
export function wayIn(venue, spot, gate) {
  const ev = venue.event;
  if (ev.layout !== "market") return [gate, spot];
  const r = ev.r, rows = ev.rows || 4, c = Math.cos(ev.yaw || 0), s = Math.sin(ev.yaw || 0);
  const at = (u, w) => ({ x: venue.x + u * c - w * s, z: venue.z + u * s + w * c });
  const loc = (p) => ({ u: (p.x - venue.x) * c + (p.z - venue.z) * s, w: -(p.x - venue.x) * s + (p.z - venue.z) * c });
  const S = loc(spot), G = loc(gate), pairs = Math.max(1, Math.floor(rows / 2));
  let mid = S.u, best = Infinity;
  for (let q = 0; q < pairs; q += 1) { const m = (rowAt(q * 2, rows).u + rowAt(q * 2 + 1, rows).u) / 2; if (Math.abs(m - S.u) < best) { best = Math.abs(m - S.u); mid = m; } }
  const end = (G.w >= 0 ? 1 : -1) * 0.95 * r, out = [gate];
  // (From beside the rows: out past their end first, then along it.)
  if (Math.abs(G.w) < 0.95 * r) out.push(at(G.u, end));
  out.push(at(mid, end), spot);
  return out;
}
//: The point ``d`` m along a line of points, and the way it goes there.
export function alongWay(pts, d) {
  let i = 1;
  for (; i < pts.length - 1; i += 1) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); if (d <= l) break; d -= l; }
  const P = pts[i - 1], Q = pts[i], l = Math.hypot(Q.x - P.x, Q.z - P.z) || 1, f = Math.max(0, Math.min(1, d / l));
  return { x: P.x + (Q.x - P.x) * f, z: P.z + (Q.z - P.z) * f, yaw: Math.atan2(-(Q.x - P.x), -(Q.z - P.z)) };
}
export const wayLength = (pts) => pts.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - pts[i].x, q.z - pts[i].z), 0);

//: The stalls of a market venue, for the page to draw: [{x, z, yaw, w, d}] (two rows an aisle,
//: facing in).
export function stallsOf(venue) {
  const ev = venue.event;
  if (ev.layout !== "market") return [];
  const r = ev.r, rows = ev.rows || 4, c = Math.cos(ev.yaw || 0), s = Math.sin(ev.yaw || 0), out = [];
  for (let row = 0; row < rows; row += 1) {
    const { u, faces } = rowAt(row, rows);
    for (let w = -0.8 * r; w <= 0.8 * r + 0.01; w += STALL_M) {
      if (hash32(ev.id, row, Math.round(w)) % 7 === 0) continue;   // (a gap here and there)
      // Its front (-z of its own) to the aisle it faces.
      out.push({ x: venue.x + u * c - w * s, z: venue.z + u * s + w * c, yaw: faceTo(faces * c, faces * s), w: 3, d: 2.4, hue: hash32(ev.id, row, Math.round(w), "hue") % 6 });
    }
  }
  return out;
}
