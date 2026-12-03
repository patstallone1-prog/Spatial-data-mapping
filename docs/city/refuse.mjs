// The city's rubbish: every building's three carts -- landfill (black), recycling (blue) and
// compost (green), San Francisco's three-cart system -- what is in them, the public litter cans on
// the shopping streets, and when each is emptied; and the street sweeping, block side by block
// side. The page draws the carts out at the kerb, the truck that empties them and its crew, and the
// sweeper (refuse-run.mjs); this is when and what.
//
// When: closed form from the address and the day, the same in every browser and on the server.
//   - A building's carts are emptied on its street's run: the block (a hundred house numbers) of
//     a street, both sides in one pass, on its weekday (Monday to Friday), from early morning, a
//     stop a building in house-number order -- out the evening before, back in by the evening.
//   - A business's carts (shops, restaurants, hotels, offices) are emptied every day but Sunday,
//     earlier, on the same streets.
//   - The public litter cans every morning.
//   - Street sweeping: each block side once or twice a month, two hours, on its weekday.
// What: the world keeps what was thrown in each cart (installRefuse: ``bin_throw``, and what a
// kitchen bins), as records gone into the bin (things.mjs ``bin``), until the cart is emptied --
// seen emptied by the truck (``bin_collected``), or at the run's end when nobody saw it.
// Pure apart from installRefuse (tests/city_refuse.test.mjs).

import { cityTime } from "./core.mjs";
import { hash32 } from "./people.mjs";

//: The three carts, their colours and what goes in each.
export const STREAMS = ["landfill", "recycling", "compost"];
export const CART_COLOUR = { landfill: 0x1f2124, recycling: 0x1f5ba7, compost: 0x2c7a3c };
//: Cart sizes (gallons) and their bodies (m): the 32 a flat's, the 64 a house's or a small shop's,
//: the 96 a restaurant's.
export const CART_SIZE = { 32: { w: 0.48, d: 0.56, h: 0.95 }, 64: { w: 0.6, d: 0.73, h: 1.06 }, 96: { w: 0.7, d: 0.86, h: 1.1 } };
//: Times in the game's minutes of the day; a stop's work in real seconds (the crew are seen doing
//: it at the pace it is done), the drive between stops at ``drive_ms``.
export const REFUSE = {
  out_from: 18 * 60, in_by: 20 * 60,
  run_from: 6 * 60, run_spread: 5 * 60,
  business_from: 4 * 60 + 30, business_spread: 2 * 60,
  stop_s: 12, cart_s: 17, drive_s: 9,
  public_at: 7 * 60,
  sweep_from: [8 * 60, 10 * 60, 12 * 60], sweep_len: 120,
  // Game seconds a real second (the 72-minute day): a stop's real seconds as the game's.
  game_per_real: 20,
  reach_m: 2.2,
};
const DAY_MS = 86_400_000, MIN = 60_000, ZONE = "America/Los_Angeles";
//: The city's day at game time ``ms``: its weekday (0 Sunday), the minute of it, and when it began
//: (ms); ``back`` days before it the same.
export function localDay(ms, zone = ZONE) {
  const t = cityTime(ms, zone), start = ms - t.minute * MIN;
  return { weekday: t.weekday, minute: t.minute, start, date: t.date, back: (k) => ({ weekday: (((t.weekday - k) % 7) + 7) % 7, start: start - k * DAY_MS }) };
}

//: A place's address: {num, street} (the street's name made plain: "Fillmore St" and
//: "Fillmore Street" alike), or null where its name is not one.
export function addressOf(place) {
  const m = /^(\d+)[^\s]*\s+([^,]+)/.exec(place?.name || "");
  if (!m) return null;
  const street = m[2].toLowerCase().replace(/\s+/g, " ").trim()
    .replace(/\b(street)$/, "st").replace(/\b(avenue)$/, "ave").replace(/\b(boulevard)$/, "blvd").replace(/\b(place)$/, "pl").replace(/\b(terrace)$/, "ter").replace(/\b(court)$/, "ct");
  return { num: Number(m[1]), street };
}
//: Whether a place puts out a business's carts (and has them emptied daily).
export const isBusiness = (place) => Boolean(place?.shops?.length) || ["restaurant", "retail", "hotel", "office", "gas_station"].includes(place?.use);
const isHome = (place) => place?.use === "residential" || (!isBusiness(place) && place?.use !== "park" && place?.use !== "parking");

//: A place's carts: [{stream, gal}] -- the business's bigger ones where it is one.
export function cartsOf(place) {
  if (!place || place.use === "park" || place.use === "parking") return [];
  const food = place.use === "restaurant" || (place.shops || []).some((s) => /restaurant|cafe|bakery|grocery|deli|bar|pizza/.test(String(s)));
  const big = place.use === "restaurant" || food ? 96 : isBusiness(place) || (place.area || 0) > 400 ? 64 : 32;
  return STREAMS.map((stream) => ({ stream, gal: stream === "landfill" || stream === "recycling" ? big : Math.min(big, food ? 96 : 32) }));
}

//: The runs of a district's places (``places``: {id, name, use, shops, x, z}): one a street's block
//: for the homes and one for the businesses, each {key, kind: "homes"|"business", street, block,
//: members: [place ids in house-number order]}. Cached per list.
const RUNS = new WeakMap();
//: The most stops one truck's run takes.
export const RUN_MOST = 12;
export function runsOf(places) {
  const had = RUNS.get(places);
  if (had) return had;
  const by = new Map(), runOfPlace = new Map();
  for (const pl of places) {
    if (!cartsOf(pl).length) continue;
    const a = addressOf(pl);
    // (A place known only by its name: a run of its own, at its own number.)
    // (Odd numbers on one side of the street, even on the other: a side a run, so the truck goes
    // the way the traffic goes with the carts at its right.)
    const street = a?.street ?? `#${pl.id}`, block = a ? Math.floor(a.num / 100) : 0, side = a ? a.num % 2 : 0;
    for (const kind of ["homes", "business"]) {
      if (kind === "homes" ? !isHome(pl) : !isBusiness(pl)) continue;
      const key = `${street}|${block}|${side ? "odd" : "even"}|${kind}`;
      if (!by.has(key)) by.set(key, { key, kind, street, block, side, members: [], nums: [] });
      const r = by.get(key);
      r.members.push(pl.id); r.nums.push(a?.num ?? 0);
    }
  }
  // (A long block -- more stops than a truck does in a morning -- is two runs or more, each
  // RUN_MOST stops, each its own truck.)
  const runs = [];
  for (const r of by.values()) {
    const order = r.members.map((id, i) => [id, r.nums[i]]).sort((x, y) => x[1] - y[1] || String(x[0]).localeCompare(String(y[0])));
    for (let i = 0, part = 0; i < order.length; i += RUN_MOST, part += 1) {
      runs.push({ ...r, key: part ? `${r.key}|${part}` : r.key, members: order.slice(i, i + RUN_MOST).map(([id]) => id), nums: undefined });
    }
  }
  for (const r of runs) {
    delete r.nums;
    r.day = r.kind === "homes" ? 1 + (hash32(r.street, "refuse-day") % 5) : null;   // Monday..Friday (the whole street's)
    r.start = r.kind === "homes" ? REFUSE.run_from + (hash32(r.key, "start") % REFUSE.run_spread) : REFUSE.business_from + (hash32(r.key, "start") % REFUSE.business_spread);
    for (const [k, id] of r.members.entries()) { if (!runOfPlace.has(id)) runOfPlace.set(id, []); runOfPlace.get(id).push({ run: r, k }); }
  }
  const out = { list: runs, of: runOfPlace };
  RUNS.set(places, out);
  return out;
}
//: The game minutes a stop takes (the crew's real seconds at it, and the drive to the next).
export const stopGameMin = (carts = 3) => ((REFUSE.stop_s + REFUSE.cart_s * carts + REFUSE.drive_s) * REFUSE.game_per_real) / 60;
//: Whether run ``r`` goes on the day with ``weekday`` (0 Sunday).
export const runsOn = (r, weekday) => (r.kind === "homes" ? weekday === r.day : weekday !== 0);
//: The run's day: when it starts and each stop's minute (game minutes of the day), and when it ends.
export function runTimes(r) {
  if (r._times) return r._times;
  const each = stopGameMin(3);
  return (r._times = { start: r.start, stops: r.members.map((_, k) => r.start + k * each), end: r.start + r.members.length * each });
}

//: The game time (ms) a place's ``stream`` cart was last emptied at or before ``gameMs``: its runs'
//: stops on the days before (businesses daily but Sunday, homes weekly), the latest. ``places``
//: the district's list (runsOf). 0 when none in the fortnight before.
export function lastEmptied(places, placeId, gameMs, zone = ZONE) {
  const runs = runsOf(places).of.get(placeId) || [];
  const L = localDay(gameMs, zone);
  let best = 0;
  for (let k = 0; k <= 14 && !best; k += 1) {
    const D = L.back(k);
    for (const { run, k: i } of runs) {
      if (!runsOn(run, D.weekday)) continue;
      const t = D.start + runTimes(run).stops[i] * MIN;
      if (t <= gameMs && t > best) best = t;
    }
  }
  return best;
}
//: The run of a place that went last at or before ``gameMs`` and when it ended (game ms): {run,
//: k, at (its stop), end}, or null.
export function lastRun(places, placeId, gameMs, zone = ZONE) {
  const runs = runsOf(places).of.get(placeId) || [];
  const L = localDay(gameMs, zone);
  for (let k = 0; k <= 14; k += 1) {
    const D = L.back(k);
    let best = null;
    for (const { run, k: i } of runs) {
      if (!runsOn(run, D.weekday)) continue;
      const at = D.start + runTimes(run).stops[i] * MIN;
      if (at <= gameMs && (!best || at > best.at)) best = { run, k: i, at, end: D.start + runTimes(run).end * MIN };
    }
    if (best) return best;
  }
  return null;
}
//: Whether a place's carts are out at the kerb at ``gameMs``: from the evening before its homes'
//: run to the evening of it (a business's stand out by its door through the working week).
export function cartsOut(places, placeId, gameMs, zone = ZONE, L = localDay(gameMs, zone)) {
  const runs = runsOf(places).of.get(placeId) || [];
  const m = L.minute, wd = L.weekday;
  for (const { run } of runs) {
    if (run.kind === "business") continue;
    if (runsOn(run, wd) && m < REFUSE.in_by) return true;
    if (runsOn(run, (wd + 1) % 7) && m >= REFUSE.out_from) return true;
  }
  return false;
}

//: The street sweeping of a block side (``key``: the street's block and which side, e.g.
//: "chestnut st|23|odd"): {weekday, weeks (of the month, 1..5), from, to (game minutes)}.
export function sweepOf(key) {
  const h = hash32(key, "sweep");
  const weekday = 1 + (h % 5), twice = (h >>> 4) % 3 !== 0;
  const weeks = twice ? ((h >>> 7) % 2 ? [1, 3] : [2, 4]) : [1 + ((h >>> 9) % 4)];
  const from = REFUSE.sweep_from[(h >>> 12) % REFUSE.sweep_from.length];
  return { weekday, weeks, from, to: from + REFUSE.sweep_len };
}
//: Whether ``gameMs`` is in the side's sweeping window, and the last time it was swept (game ms,
//: the window's middle) at or before it.
export function sweepAt(key, gameMs, zone = ZONE) {
  const S = sweepOf(key), L = localDay(gameMs, zone);
  let last = 0, now = false;
  for (let k = 0; k <= 40 && !last; k += 1) {
    const D = L.back(k);
    // (The date of the month from the day's own clock when it is not today.)
    const dom = k === 0 ? L.date : cityTime(D.start + 12 * 3_600_000, zone).date;
    const week = Math.floor((dom - 1) / 7) + 1;
    if (D.weekday !== S.weekday || !S.weeks.includes(week)) continue;
    const a = D.start + S.from * MIN, b = D.start + S.to * MIN;
    if (gameMs >= a && gameMs < b) now = true;
    if (gameMs >= (a + b) / 2) last = (a + b) / 2;
  }
  return { ...S, now, last };
}
//: The block side of a point along a street: the street's block (from the nearest address's
//: number) and odd/even by which side of the street's line it is (``side`` +1/-1, the page's).
export const sideKey = (street, block, side) => `${street}|${block}|${side > 0 ? "a" : "b"}`;

// ---- the sweepers' streets ------------------------------------------------------------------------
//: The sweeper: how fast it goes along the gutter (m a real second: 9 km/h, a broom's pace), how
//: far its middle runs out from the kerb face, how far it swings round a car left parked; one
//: sweeper's stretch of a street side (``part_m`` at most) and the drive in and out of it.
export const SWEEP = { mps: 2.6, gutter_m: 1.35, swing_m: 2.5, part_m: 600, lead_m: 100, turn_deg: 35 };
const edgeKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
//: The named streets as the sweepers go along them (kept on the graph): each street's line, block
//: after block through the junctions it goes straight on through -- {name, ids, pts, cum, len,
//: oneway (+1 driven only the way it runs, -1 only against it, 0 both)} -- and ``of``, each
//: graph link's line and segment. A line runs west to east (south to north when it runs more so).
export function streetLines(streets) {
  const S = streets;
  if (S._lines && S._lines.n === S.nodes.length) return S._lines;
  const used = new Set(), lines = [], of = new Map();
  const drives = (a, e) => e.drive || S.edges[e.to]?.some((q) => q.to === a && q.drive);
  const ok = (a, e) => Boolean(e.name) && e.cls !== "service" && e.cls !== "freeway" && drives(a, e);
  const straight = Math.cos((SWEEP.turn_deg * Math.PI) / 180);
  const next = (prev, cur, name) => {
    const P = S.nodes[prev], C = S.nodes[cur], hx = C.x - P.x, hz = C.z - P.z, hl = Math.hypot(hx, hz) || 1;
    let best = null, bestCos = straight;
    for (const e of S.edges[cur] || []) {
      if (e.to === prev || e.name !== name || !ok(cur, e) || used.has(edgeKey(cur, e.to))) continue;
      const N = S.nodes[e.to], nx = N.x - C.x, nz = N.z - C.z, c = (hx * nx + hz * nz) / (hl * (Math.hypot(nx, nz) || 1));
      if (c > bestCos) { bestCos = c; best = e.to; }
    }
    return best;
  };
  for (let a = 0; a < S.nodes.length; a += 1) for (const e of S.edges[a] || []) {
    if (!ok(a, e) || used.has(edgeKey(a, e.to))) continue;
    used.add(edgeKey(a, e.to));
    let ids = [a, e.to];
    for (let k = 0, p = a, c = e.to, n; k < 4000 && (n = next(p, c, e.name)) !== null; k += 1) { used.add(edgeKey(c, n)); ids.push(n); p = c; c = n; }
    for (let k = 0, p = e.to, c = a, n; k < 4000 && (n = next(p, c, e.name)) !== null; k += 1) { used.add(edgeKey(c, n)); ids.unshift(n); p = c; c = n; }
    const f = S.nodes[ids[0]], l = S.nodes[ids[ids.length - 1]], dx = l.x - f.x, dz = l.z - f.z;
    if (Math.abs(dx) >= Math.abs(dz) ? dx < 0 : dz > 0) ids = ids.reverse();
    const pts = ids.map((id) => ({ x: S.nodes[id].x, z: S.nodes[id].z })), cum = [0];
    let fwd = 0, back = 0;
    for (let i = 1; i < ids.length; i += 1) {
      cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
      const there = S.edges[ids[i - 1]].some((q) => q.to === ids[i] && q.drive), home = S.edges[ids[i]].some((q) => q.to === ids[i - 1] && q.drive);
      const d = cum[i] - cum[i - 1];
      if (there && !home) fwd += d; else if (home && !there) back += d;
    }
    const len = cum[cum.length - 1];
    if (len < 20) continue;
    const L = { name: e.name, ids, pts, cum, len, oneway: fwd > len * 0.6 ? 1 : back > len * 0.6 ? -1 : 0, half: e.half || 3 };
    for (let i = 1; i < ids.length; i += 1) of.set(edgeKey(ids[i - 1], ids[i]), { line: L, i: i - 1 });
    lines.push(L);
  }
  return (S._lines = { n: S.nodes.length, lines, of });
}
//: The point ``u`` m along a line: {x, z, ax, az (the way it runs there), i (its segment)}.
export function pointOnLine(L, u) {
  const v = Math.max(0, Math.min(L.len, u));
  let i = 1;
  while (i < L.cum.length - 1 && L.cum[i] < v) i += 1;
  const a = L.pts[i - 1], b = L.pts[i], d = L.cum[i] - L.cum[i - 1] || 1, f = (v - L.cum[i - 1]) / d;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, ax: (b.x - a.x) / d, az: (b.z - a.z) / d, i: i - 1 };
}
//: Where a point is on the sweepers' streets: {line, u (m along it), side (+1 right of the way it
//: runs, -1 left), off (m from its middle)}, or null off the named streets within ``reach``.
export function lineAt(streets, x, z, reach = 30) {
  const S = streets, { of } = streetLines(S);
  let best = null, bestD = reach;
  const r = Math.ceil((reach + 120) / S.cell), cx = Math.floor(x / S.cell), cz = Math.floor(z / S.cell);
  for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) for (const a of S.grid.get(`${cx + i},${cz + j}`) || []) {
    for (const e of S.edges[a] || []) {
      if (e.to < a) continue;
      const s = of.get(edgeKey(a, e.to));
      if (!s) continue;
      const A = s.line.pts[s.i], B = s.line.pts[s.i + 1], bx = B.x - A.x, bz = B.z - A.z, l2 = bx * bx + bz * bz || 1;
      const t = Math.max(0, Math.min(1, ((x - A.x) * bx + (z - A.z) * bz) / l2)), px = A.x + bx * t, pz = A.z + bz * t, d = Math.hypot(x - px, z - pz);
      if (d < bestD) { bestD = d; best = { s, t, px, pz, bx, bz }; }
    }
  }
  if (!best) return null;
  const { s, t, px, pz, bx, bz } = best, l = Math.hypot(bx, bz) || 1;
  const side = (x - px) * (-bz / l) + (z - pz) * (bx / l) >= 0 ? 1 : -1;
  return { line: s.line, u: s.line.cum[s.i] + t * l, side, off: bestD };
}
//: One sweeper's pass along a stretch of one side of a street: its key (sweepOf's schedule), the
//: way it drives (+1 the way the line runs: the kerb on its right; a one-way street's way on
//: both sides), where it comes in and goes out (u, the drive in and out included), the start of
//: its sweeping and its end, its minute of the day and how long it takes (game minutes).
//: A line's stretches: cut where it crosses the world's grid lines ``part_m`` apart (across the
//: way it mostly runs), so a stretch -- and its sweeping day -- is the same whatever length of the
//: street is loaded: [{idx, lo, hi}] in u.
export function stretchesOf(L) {
  if (L._stretches) return L._stretches;
  const a = L.pts[0], b = L.pts[L.pts.length - 1], alongX = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z);
  const idxAt = (u) => { const p = pointOnLine(L, u); return Math.floor((alongX ? p.x : p.z) / SWEEP.part_m); };
  const out = [];
  let cur = { idx: idxAt(0), lo: 0, hi: 0 };
  for (let u = 5; u <= L.len + 4.99; u += 5) {
    const v = Math.min(u, L.len), k = idxAt(v);
    if (k !== cur.idx) { cur.hi = v - 2.5; out.push(cur); cur = { idx: k, lo: v - 2.5, hi: v }; } else cur.hi = v;
  }
  out.push(cur);
  // (A scrap of a stretch at a loaded line's end goes with its neighbour.)
  const keep = out.filter((q, i) => q.hi - q.lo >= 40 || out.length === 1 || (i > 0 && i < out.length - 1));
  for (const q of out) if (!keep.includes(q)) { const nb = keep.reduce((m, r) => (Math.abs(r.lo - q.hi) < 1 || Math.abs(r.hi - q.lo) < 1 ? r : m), null); if (nb) { nb.lo = Math.min(nb.lo, q.lo); nb.hi = Math.max(nb.hi, q.hi); } }
  return (L._stretches = keep.length ? keep : out);
}
export function passOf(L, u, side) {
  const st = stretchesOf(L), here = st.find((q) => u >= q.lo - 1e-6 && u <= q.hi + 1e-6) || st[u < st[0].lo ? 0 : st.length - 1];
  const part = here.idx, lo = here.lo, hi = here.hi;
  const key = `${L.name.toLowerCase()}|${part}|${side > 0 ? "a" : "b"}`;
  const dir = L.oneway || (side > 0 ? 1 : -1);
  const leadIn = Math.min(SWEEP.lead_m, dir > 0 ? lo : L.len - hi), leadOut = Math.min(SWEEP.lead_m, dir > 0 ? L.len - hi : lo);
  const from = dir > 0 ? lo - leadIn : hi + leadIn, to = dir > 0 ? hi + leadOut : lo - leadOut;
  const S = sweepOf(key), minPerM = REFUSE.game_per_real / 60 / SWEEP.mps;
  const dur = Math.abs(to - from) * minPerM, room = Math.max(1, S.to - S.from - dur);
  return { key, line: L, side, dir, part, lo, hi, from, to, sweepFrom: dir > 0 ? lo : hi, sweepTo: dir > 0 ? hi : lo, at: S.from + (hash32(key, "pass") % Math.floor(room)), dur, minPerM, S };
}
//: The pass's starts (game ms) on its sweeping days at or before ``gameMs``, the latest first (two
//: of them: today's, if today is one, and the one before).
const passMemo = new Map();
export function passStarts(P, gameMs, zone = ZONE) {
  const L = localDay(gameMs, zone), memo = `${P.key}|${L.start}|${Math.round(P.at)}`;
  if (passMemo.has(memo)) return passMemo.get(memo);
  const out = [];
  for (let k = 0; k <= 42 && out.length < 2; k += 1) {
    const D = L.back(k);
    if (D.weekday !== P.S.weekday) continue;
    const dom = k === 0 ? L.date : cityTime(D.start + 12 * 3_600_000, zone).date;
    if (!P.S.weeks.includes(Math.floor((dom - 1) / 7) + 1)) continue;
    out.push(D.start + P.at * MIN);
  }
  if (passMemo.size > 4000) passMemo.clear();
  passMemo.set(memo, out);
  return out;
}
//: When the gutter at (x, z) was last swept (game ms; 0: not in the six weeks before) and whether
//: a sweeper is on its stretch now: the brush reaches each point of the stretch at its own time,
//: the sweeper's pace from where it came in.
export function sweptAt(streets, x, z, gameMs, zone = ZONE) {
  const w = lineAt(streets, x, z);
  if (!w) return null;
  const P = passOf(w.line, w.u, w.side), dist = Math.abs(w.u - P.from);
  let last = 0, now = false;
  for (const t0 of passStarts(P, gameMs, zone)) {
    if (gameMs >= t0 && gameMs < t0 + P.dur * MIN) now = true;
    const at = t0 + dist * P.minPerM * MIN;
    if (at <= gameMs) { last = at; break; }
  }
  return { key: P.key, last, now };
}
//: The passes going on now within ``r`` of (x, z): each with where its sweeper is (``u``) and
//: how far it has gone.
export function passesNear(streets, x, z, r, gameMs, zone = ZONE) {
  const S = streets, { of } = streetLines(S), seen = new Set(), out = [];
  const c = Math.ceil((r + 120) / S.cell), cx = Math.floor(x / S.cell), cz = Math.floor(z / S.cell);
  for (let i = -c; i <= c; i += 1) for (let j = -c; j <= c; j += 1) for (const a of S.grid.get(`${cx + i},${cz + j}`) || []) {
    for (const e of S.edges[a] || []) {
      const s = of.get(edgeKey(a, e.to));
      if (!s || seen.has(s.line)) continue;
      seen.add(s.line);
      const L = s.line;
      for (const st of stretchesOf(L)) for (const side of [1, -1]) {
        const P = passOf(L, (st.lo + st.hi) / 2, side);
        const t0 = passStarts(P, gameMs, zone)[0];
        if (!(gameMs >= t0 && gameMs < t0 + P.dur * MIN)) continue;
        const gone = (gameMs - t0) / MIN / P.minPerM, u = P.from + Math.sign(P.to - P.from) * gone;
        const at = pointOnLine(L, u);
        if (Math.hypot(at.x - x, at.z - z) > r + SWEEP.lead_m) continue;
        out.push({ ...P, t0, u, gone });
      }
    }
  }
  return out;
}

//: Where a thing thrown away goes: the compost for food and plants, recycling for paper, cans,
//: glass and clean plastic, the landfill for the rest (the item's catalogue ``material_of``, its
//: kind).
export function streamOf(R, sku) {
  const it = R.items?.[sku] || {}, k = `${it.kind || ""} ${it.category || ""} ${it.aisle || ""} ${it.material_of || ""} ${sku}`.toLowerCase();
  if (/food|produce|meat|dairy|bakery|dish|ingredient|fruit|vegetable|flower|plant|coffee|bread|leaf|compost/.test(k) && !/can|bottle|jar|box/.test(sku)) return "compost";
  if (/paper|cardboard|newspaper|magazine|glass|aluminium|aluminum|tin|can\b|bottle|carton|book/.test(k)) return "recycling";
  return "landfill";
}

//: The world's half (installed on CityWorld): ``bin_throw`` puts something you carry into a cart
//: (your home's, your business's, the one you stand at out on the kerb) or a public can; what a
//: kitchen bins goes into its own carts. ``bin_state`` says what is in a cart; ``bin_collected``
//: (from the page that saw the truck empty it, in its run's time) empties it then.
export const REFUSE_COMMANDS = ["bin_throw", "bin_state", "bin_collected"];
export function installRefuse(CityWorld, CityError, { things }) {
  const W = CityWorld.prototype;
  const fail = (m) => { throw new CityError(m); };
  //: The district's places (the server's record, the page's district): the runs are made of them.
  W.knowPlaces = function (list) { if (Array.isArray(list)) this._refusePlaces = list; };
  W.refusePlaces = function () { return this._refusePlaces || []; };
  const B0 = (w) => (w.bins ||= new Map());
  // Saved with the world.
  const toJSON = W.toJSON;
  W.toJSON = function () { const o = toJSON.call(this); o.bins = [...B0(this).values()]; return o; };
  const fromJSON = CityWorld.fromJSON;
  CityWorld.fromJSON = function (R, o) { const w = fromJSON.call(this, R, o); w.bins = new Map((o.bins || []).map((b) => [b.id, b])); return w; };
  const binId = (bin) => (bin?.can ? `can:${bin.can}` : bin?.place !== undefined ? `${bin.place}:${bin.stream || "landfill"}` : null);
  //: When a cart was last emptied: the schedule's stop (the run went, seen or not) or the truck seen
  //: doing it; a public can every morning.
  const zone = (w) => w.R.clock?.zone || ZONE;
  W.binEmptied = function (b) {
    if (b.can) { const L = localDay(this.now, zone(this)), t = L.start + REFUSE.public_at * MIN; return Math.max(b.emptied || 0, t <= this.now ? t : t - DAY_MS); }
    const places = this.refusePlaces?.() || [];
    // (Unseen, a cart is emptied when its run ends -- by when it has surely gone; seen, when the
    // truck emptied it: bin_collected.)
    let last = lastRun(places, b.place, this.now, zone(this));
    if (last && last.end > this.now) last = lastRun(places, b.place, last.at - DAY_MS / 2, zone(this));
    return Math.max(b.emptied || 0, last?.end || 0);
  };
  //: What is in a cart now: [{item, qty, kg, at, by}] (what went in since it was emptied); the
  //: records of what was collected are ended (gone with the truck).
  W.binContents = function (b) {
    const t0 = this.binEmptied(b);
    const keep = [], gone = [];
    for (const e of b.in || []) (e.at > t0 ? keep : gone).push(e);
    if (gone.length) {
      b.in = keep;
      for (const e of gone) for (const id of e.things || []) { try { things(this).end(id, "collected", this.now); } catch { /* (already gone) */ } }
      b.collected = (b.collected || 0) + gone.reduce((n, e) => n + e.kg, 0);
    }
    return keep;
  };
  //: Into a cart: from what you carry (``item``, ``qty``), or a kitchen's waste (``waste``: {sku: n},
  //: from the kitchen itself).
  W.binPut = function (bin, entry) {
    const id = binId(bin);
    if (!id) fail("into which bin?");
    const bins = B0(this);
    let b = bins.get(id);
    if (!b) { b = { id, place: bin.place ?? null, stream: bin.stream || "landfill", can: bin.can || null, x: bin.x, z: bin.z, in: [], collected: 0 }; bins.set(id, b); }
    this.binContents(b);
    b.in.push({ ...entry, at: this.now });
    if (b.in.length > 200) b.in.splice(0, b.in.length - 200);
    if (bins.size > 5000) bins.delete(bins.keys().next().value);
    return b;
  };
  W.cmd_bin_throw = function (pid, { bin = {}, item, qty = 1 }) {
    const p = this.player(pid), spec = this.R.items[item];
    qty = Math.max(1, qty | 0);
    if (!spec || !(p.inventory[item] >= qty)) fail("you are not carrying that");
    if (bin.x !== undefined && p.x !== undefined && Math.hypot(p.x - bin.x, p.z - bin.z) > REFUSE.reach_m) fail("walk up to the bin first");
    if (bin.place !== undefined && !bin.can) {
      // Your home's carts, your business's, or any out at the kerb on its day (who would know).
      const mine = String(p.home?.place ?? p.home ?? "") === String(bin.place) || this.ownsPlace?.(p, bin.place) || bin.out;
      if (!mine) fail("that is someone else's cart");
    }
    const stream = bin.can ? "landfill" : bin.stream || streamOf(this.R, item);
    const B = things(this), ids = [];
    for (let k = 0; k < qty; k += 1) {
      const recs = B.heldBy(p.account, item), th = recs.find((r) => !r.job) || recs[0];
      if (th) { try { B.move(th, { kind: "bin", bin: binId({ ...bin, stream }) }, { t: this.now, why: "thrown away" }); ids.push(th.id); } catch { /* (a record that cannot move: dropped from the count only) */ } }
    }
    p.inventory[item] -= qty;
    if (p.inventory[item] <= 0) delete p.inventory[item];
    for (const slot of Object.keys(p.worn || {})) if (p.worn[slot] === item && !p.inventory[item]) p.worn[slot] = null;
    const b = this.binPut({ ...bin, stream }, { item, qty, kg: Math.round((spec.kg || 0.2) * qty * 100) / 100, by: pid, things: ids });
    return { bin: b.id, stream, in: this.binContents(b).length };
  };
  W.cmd_bin_state = function (pid, { bin = {} }) {
    this.player(pid);
    const b = B0(this).get(binId(bin));
    const list = b ? this.binContents(b) : [];
    return { bin: binId(bin), in: list.map(({ item, qty, kg, at }) => ({ item, qty, kg, at })), kg: Math.round(list.reduce((n, e) => n + e.kg, 0) * 100) / 100, emptied: b ? this.binEmptied(b) : null, collected: b?.collected || 0 };
  };
  //: The truck seen emptying a cart: only while that cart's run is on (so no page can empty one at
  //: will), and then it is emptied at that moment for everyone.
  W.cmd_bin_collected = function (pid, { place, streams = STREAMS }) {
    this.player(pid);
    const places = this.refusePlaces?.() || [], runs = runsOf(places).of.get(place) || [];
    const L = localDay(this.now, zone(this)), m = L.minute, wd = L.weekday;
    const on = runs.some(({ run }) => runsOn(run, wd) && m >= runTimes(run).start - 5 && m <= runTimes(run).end + 30);
    if (!on) fail("no truck on that street now");
    for (const stream of streams) {
      const b = B0(this).get(binId({ place, stream }));
      if (b) { b.emptied = this.now; this.binContents(b); }
    }
    return { place, emptied: this.now };
  };
}
