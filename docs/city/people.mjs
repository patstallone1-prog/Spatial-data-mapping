// The people of a district and the traffic on its streets, as a function of time.
//
// Everyone's day is decided by a seeded roll for that person and that day: a job at a real
// building that does that work, a shift, a commute, breaks, errands, meals and evenings out.
// Where anyone is at any moment follows from that and the street graph: travelling between two
// places they are so far along the route, at their own pace. Nothing is stepped or stored, so two
// browsers in a party with the same seed and clock see the same person on the same corner
// without sending a byte about them. Pure, as docs/city/core.mjs is (tests/city_people.test.mjs).

import { groceryScale, shopKinds, useOf, tenantKinds } from "./core.mjs";

// ---- seeded numbers ------------------------------------------------------------------------------

export function hash32(...parts) {
  let h = 2166136261 >>> 0;
  for (const part of parts) {
    const s = String(part);
    for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= 0x9e3779b9; h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  }
  return h >>> 0;
}
export function rng(...parts) {
  let a = hash32(...parts) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

// ---- streets -------------------------------------------------------------------------------------

//: (``stall``: the last metres into a stall off a lane and the first out of it -- docs/135c.)
export const SPEED_MS = { freeway: 29, arterial: 13.4, residential: 11.2, shared: 6.7, service: 4.5, stall: 3.0 };

export function roadClass(way) {
  if (["driveway", "parking_aisle", "drive-through", "access"].includes(way.service)) return "service";
  if (way.service === "alley") return "shared";
  const name = way.name || "";
  if (/Freeway|Interstate|Skyway|Expressway|\bHighway\b/.test(name) && !/Avenue|Street/.test(name)) return "freeway";
  if (way.busway || (way.lanes || 0) >= 3 || (way.road_m || 0) >= 14) return "arterial";
  return "residential";
}

//: Junction nodes joined by a link shorter than this are one junction, no wider than the span (m).
//: The most of a way that may go against a one-way street: the last few metres to a kerb.
export const WRONG_WAY_MAX_M = 40;
//: How far apart the two lines of one divided street are looked for (Streets.otherCarriageway).
export const MEDIAN_REACH_M = 45;
export const JUNCTION_JOIN_M = 13, JUNCTION_SPAN_M = 34, JUNCTION_LINK_M = 4;

//: A route still being looked for (Streets.within), and how long one part done is kept for whoever
//: asked for it (ms).
export const LATER = Object.freeze({ later: true });
const PART_KEPT_MS = 1500;
//: What a route search keeps of each place it has met (Streets.search), in flat arrays used again by
//: the next: ``g`` the cost there, ``prev`` the place before it (-1: the start), ``edge`` the piece
//: of street between them, ``from`` the node that piece leaves.
class SearchWork {
  constructor() { this.mark = 0; this.n = 0; this.edge = []; this.heap = new Heap(); this.grow(4096); }
  grow(n) {
    const g = new Float64Array(n), seen = new Uint32Array(n), prev = new Int32Array(n), from = new Int32Array(n);
    if (this.n) { g.set(this.g); seen.set(this.seen); prev.set(this.prev); from.set(this.from); }
    Object.assign(this, { g, seen, prev, from, n });
  }
  begin() { this.mark += 1; this.heap.clear(); return this.heap; }
  met(k) { return k < this.n && this.seen[k] === this.mark; }
  put(k, g, prev, edge, from) {
    if (k >= this.n) this.grow(Math.max(k + 1, this.n * 2));
    this.g[k] = g; this.seen[k] = this.mark; this.prev[k] = prev; this.edge[k] = edge; this.from[k] = from;
  }
}
//: A binary min-heap of (f, p, n) held in three parallel arrays: a push makes no tuple, a pop
//: leaves the least in topF / topP / topN (the route searches push hundreds of thousands a second).
class Heap {
  constructor() { this.f = []; this.p = []; this.n = []; this.topF = 0; this.topP = 0; this.topN = 0; }
  push(f, p, n) {
    const F = this.f, P = this.p, N = this.n; let i = F.length;
    F.push(f); P.push(p); N.push(n);
    while (i) { const j = (i - 1) >> 1; if (F[j] <= f) break; F[i] = F[j]; P[i] = P[j]; N[i] = N[j]; i = j; }
    F[i] = f; P[i] = p; N[i] = n;
  }
  pop() {
    const F = this.f, P = this.p, N = this.n;
    this.topF = F[0]; this.topP = P[0]; this.topN = N[0];
    const f = F.pop(), p = P.pop(), n = N.pop(), len = F.length;
    if (!len) return;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1; let m = i, fm = f;
      if (l < len && F[l] < fm) { m = l; fm = F[l]; }
      if (r < len && F[r] < fm) m = r;
      if (m === i) break;
      F[i] = F[m]; P[i] = P[m]; N[i] = N[m]; i = m;
    }
    F[i] = f; P[i] = p; N[i] = n;
  }
  get size() { return this.f.length; }
  clear() { this.f.length = this.p.length = this.n.length = 0; }
}

//: A district's streets as a graph in page metres. ``ways`` are the region's own streets and
//: footways: {pts: [[x, z], ...], kind, lanes, oneway (1 forward, -1 back, 0 both), road_m, name}.
//: Nodes joined by a link this short (m) are one corner, for naming the streets that meet there.
const CORNER_LINK_M = 16;
//: A street's name as a sign or an address shortens it: "Chestnut Street" -> "Chestnut St".
export const shortStreet = (name) => String(name).replace(/\bStreet$/, "St").replace(/\bAvenue$/, "Ave").replace(/\bBoulevard$/, "Blvd").replace(/\bDrive$/, "Dr");
//: Whether ``text`` (an address, a label) names the street ``name``, in full or shortened, as a
//: word of its own: "2150 Chestnut Street" names Chestnut Street; "Bay Street" does not name
//: "Bayshore Street".
export function saysStreet(text, name) {
  if (!text || !name) return false;
  const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [name, shortStreet(name)].some((n) => new RegExp(`(^|[^A-Za-z0-9])${esc(n)}($|[^A-Za-z0-9])`, "i").test(text));
}
//: The census block of a way's ``lane_blocks`` ([{from, to, sides, lanes}], metres along the way)
//: that ``along`` is in, or null.
export function blockAt(blocks, along) {
  if (!Array.isArray(blocks)) return null;
  for (const b of blocks) if (along >= b.from && along <= b.to) return b;
  return null;
}
//: The narrowest half-width a drawn piece of street is taken at (m): a lane and a car's width.
export const DRAWN_HALF_MIN_M = 2.2;
//: An end's join off the road as drawn is left out where the streets already reach that point
//: within this (m): round by the junction, not over its corner.
export const JOIN_ROUND_M = 60;
//: Whether a timed rule (turn-rules.json ``when``: null always, else {days: [0 Monday ..], from,
//: to: "HH:MM"}) is in force on ``day`` at ``hour`` (a decimal hour). A span past midnight runs on.
export function ruleInForce(w, day, hour) {
  if (!w) return true;
  const hm = (t) => { const [h, m] = String(t).split(":").map(Number); return h + (m || 0) / 60; };
  const a = hm(w.from), b = hm(w.to), days = w.days || [0, 1, 2, 3, 4, 5, 6];
  if (a <= b) return days.includes(day) && hour >= a && hour < b;
  return (days.includes(day) && hour >= a) || (days.includes((day + 6) % 7) && hour < b);
}
export class Streets {
  constructor(ways, { snap = 0.8, cell = 60, onRoad = null } = {}) {
    this.nodes = []; this.edges = []; this.cell = cell; this.grid = new Map(); this.index = new Map();
    this.snap = snap;
    this.ends = []; this.crosswalks = [];
    //: The road as the page draws it, where it is known (view.mjs: ctx.roadAt): (x, z) => true on
    //: the carriageway. The streets' own joins are made only along it (joinEnds).
    this.onRoad = onRoad;
    this.joins = { made: 0, met: 0, offRoad: 0 };
    for (const way of ways) this.addWay(way);
    this.joinEnds();
    this.reach = this.largestDriveNetwork();
    this.routes = new Map();
  }
  //: The map draws a street to the kerb of the one it meets, not always to a shared point: each
  //: street's end is joined to the nearest drivable point of another street within a few metres
  //: (Python's smc.city.streets does the same).
  //: Only an end that meets no other street is joined (docs/119): a street that ends at a junction
  //: it shares a corner with was joined again to whatever corner of the next street lay within
  //: reach -- across the skewed corners (Steiner at Chestnut, at Lombard), a way the drawn city
  //: has no road for, and the cars took it, over the kerb. And where the road as drawn is known,
  //: a join is made only along it.
  joinEnds(reach = 9) {
    const strict = globalThis.__kerbsideFixes1212 !== false;
    // (The drawn road trusted only where it covers the streets: most of their points on it. Asked
    // before the road is drawn, it is nowhere, and every join would be refused.)
    if (strict && this.onRoad) {
      let on = 0, n = 0;
      for (let i = 0; i < this.nodes.length && n < 60; i += Math.max(1, Math.floor(this.nodes.length / 60))) {
        const o = this.nodes[i];
        if (!o.drive) continue;
        // (Where nothing is drawn -- the area's streets past the window you are in -- the road is
        // not known either way, and is not counted against it.)
        const v = this.onRoad(o.x, o.z);
        if (v === null || v === undefined) continue;
        n += 1; if (v === true) on += 1;
      }
      if (n < 3 || on < n * 0.6) { this.onRoad = null; this.joins.roadUnknown = true; }
    }
    // Each end's nearest drivable point of another street, within reach: the joins asked for.
    const asked = [];
    for (const [id, way] of this.ends) {
      const n = this.nodes[id];
      let best = null, bestD = reach;
      const cx = Math.floor(n.x / this.cell), cz = Math.floor(n.z / this.cell);
      for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
        for (const m of this.grid.get(`${cx + i},${cz + j}`) || []) {
          const o = this.nodes[m];
          if (m === id || !o.drive || o.way === way) continue;
          const d = Math.hypot(o.x - n.x, o.z - n.z);
          if (d < bestD && !this.edges[id].some((e) => e.to === m)) { bestD = d; best = m; }
        }
      }
      if (best !== null) asked.push([id, best, bestD]);
    }
    // The shortest first; and with ``strict``, none that only cuts a corner the streets already
    // meet at (reachable by them within twice its length and a few metres more), nor one off the
    // road as drawn that the streets can do without (reachable within JOIN_ROUND_M).
    if (strict) asked.sort((p, q) => p[2] - q[2]);
    for (const [id, best, bestD] of asked) {
      if (this.edges[id].some((e) => e.to === best)) continue;
      if (strict) {
        if (this.reachWithin(id, best, bestD * 2 + 8)) { this.joins.met += 1; continue; }
        if (this.onRoad) {
          const n = this.nodes[id], o = this.nodes[best];
          const off = [0.25, 0.5, 0.75].some((t) => this.onRoad(n.x + (o.x - n.x) * t, n.z + (o.z - n.z) * t) === false);
          if (off && this.reachWithin(id, best, JOIN_ROUND_M)) { this.joins.offRoad += 1; continue; }
        }
      }
      this.joins.made += 1;
      const e = { length: bestD, cls: "residential", drive: true, walk: true, half: 3, lanes: 2, name: null };
      this.edges[id].push({ ...e, to: best });
      this.edges[best].push({ ...e, to: id });
    }
  }
  //: No car is routed through a building (docs/119): a piece of street whose line runs through
  //: one -- a way mapped with few points, its straight line across the block the page has drawn
  //: with houses on it (Toledo Way's 138 m chord; 66 of 1,091 routes at five in the afternoon,
  //: 12-12) -- is not driven. ``inside(x, z)``: in a building's footprint. Its first and last
  //: ``ends_m`` are not looked at (a drive into a garage ends in one), nor a service way, nor a
  //: piece shorter than ``min_m``. The streets that hang together are worked out again after.
  //: And, where the road as drawn is known (``this.onRoad``), none whose line is mostly off it among
  //: the buildings (``off_share`` of it off the road, ``near_m`` or less from a building at
  //: ``near_most`` points or more): a chord across back yards, between the houses, its cars' corners in
  //: their walls (the Marina's west edge, 12-12). Out where nothing is drawn, a street is left as it is.
  closeThroughBuildings(inside, { ends_m = 4, step_m = 2, min_m = 12, most = 2, off_min_m = 25, off_share = 0.5, near_m = 4, near_most = 2 } = {}) {
    if (globalThis.__kerbsideFixes1212 === false || typeof inside !== "function") return 0;
    let closed = 0, offDrawn = 0;
    const touched = new Set(), road = this.onRoad;
    for (let a = 0; a < this.edges.length; a += 1) {
      for (const e of this.edges[a]) {
        if (!e.drive || e.to < a || e.cls === "service" || !(e.length >= min_m)) continue;
        const A = this.nodes[a], B = this.nodes[e.to], L = e.length, ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
        let hits = 0, n = 0, off = 0, near = 0;
        for (let d = ends_m; d <= L - ends_m && hits < most; d += step_m) {
          const x = A.x + ux * d, z = A.z + uz * d;
          if (inside(x, z)) hits += 1;
          if (road && L >= off_min_m) {
            n += 1;
            if (road(x, z) === false) {
              off += 1;
              if (inside(x - uz * near_m, z + ux * near_m) || inside(x + uz * near_m, z - ux * near_m)) near += 1;
            }
          }
        }
        const chord = n > 0 && off / n > off_share && near >= near_most;
        if (hits < most && !chord) continue;
        if (hits < most) offDrawn += 1;
        e.drive = false;
        for (const r of this.edges[e.to]) if (r.to === a) r.drive = false;
        touched.add(a); touched.add(e.to); closed += 1;
      }
    }
    if (closed) {
      for (const n of touched) this.nodes[n].drive = this.edges[n].some((e) => e.drive);
      this.reach = this.largestDriveNetwork();
      this.routes = new Map();
    }
    this.joins.closedInBuildings = closed; this.joins.closedOffDrawn = offDrawn;
    return closed;
  }
  //: Whether node ``b`` is reached from ``a`` by the drivable streets (either way along them)
  //: within ``max`` metres.
  reachWithin(a, b, max) {
    const dist = new Map([[a, 0]]), open = [[0, a]];
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i += 1) if (open[i][0] < open[k][0]) k = i;
      const [d, u] = open[k]; open.splice(k, 1);
      if (u === b) return true;
      if (d > (dist.get(u) ?? Infinity)) continue;
      for (const e of this.edges[u]) {
        if (!e.drive && !(this.edges[e.to] || []).some((r) => r.to === u && r.drive)) continue;
        const nd = d + e.length;
        if (nd > max || nd >= (dist.get(e.to) ?? Infinity)) continue;
        dist.set(e.to, nd); open.push([nd, e.to]);
      }
    }
    return false;
  }
  //: The drivable streets that hang together (either way along one-way streets): cars start and
  //: end only on the largest such network.
  largestDriveNetwork() {
    const seen = new Int32Array(this.nodes.length).fill(-1);
    //: Every drivable node's network (the streets that hang together), by label: a district
    //: seen in pieces (a jump across the map) is more than one.
    this.comp = seen;
    let best = -1, bestSize = 0, label = 0;
    const back = this.nodes.map(() => []);
    for (let a = 0; a < this.edges.length; a += 1) for (const e of this.edges[a]) if (e.drive) back[e.to].push(a);
    for (let s = 0; s < this.nodes.length; s += 1) {
      if (seen[s] >= 0 || !this.nodes[s].drive) continue;
      let size = 0; const stack = [s]; seen[s] = label;
      while (stack.length) {
        const u = stack.pop(); size += 1;
        for (const e of this.edges[u]) if (e.drive && seen[e.to] < 0) { seen[e.to] = label; stack.push(e.to); }
        for (const v of back[u]) if (seen[v] < 0) { seen[v] = label; stack.push(v); }
      }
      if (size > bestSize) { bestSize = size; best = label; }
      label += 1;
    }
    return new Set([...seen.keys()].filter((i) => seen[i] === best));
  }
  node(x, z) {
    const key = `${Math.round(x / this.snap)},${Math.round(z / this.snap)}`;
    let id = this.index.get(key);
    if (id === undefined) {
      id = this.nodes.length;
      this.index.set(key, id);
      this.nodes.push({ x, z, drive: false });
      this.edges.push([]);
      const g = `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
      if (!this.grid.has(g)) this.grid.set(g, []);
      this.grid.get(g).push(id);
    }
    return id;
  }
  addWay(way) {
    if (way.kind === "crossing" && way.pts.length >= 2) this.crosswalks.push(way.pts);
    const street = way.kind === "street";
    const cls = street ? roadClass(way) : "shared";
    const half = street ? Math.max(3, (way.road_m || (way.lanes || 2) * 3.4) / 2) : 0;
    let prev = null, along = 0;
    const tag = way.id ?? (this._ways = (this._ways || 0) + 1);
    way.pts.forEach(([x, z], k) => {
      const id = this.node(x, z);
      if (street) { this.nodes[id].way ??= tag; (this.nodes[id].ways ||= new Set()).add(tag); if (k === 0 || k === way.pts.length - 1) this.ends.push([id, tag]); }
      if (prev !== null && prev !== id) {
        const a = this.nodes[prev], b = this.nodes[id], length = Math.hypot(b.x - a.x, b.z - a.z);
        // (Not a busway -- Van Ness's rapid transit lanes down the middle, OpenStreetMap
        // highway=busway: the city's cars took it as an arterial and queued 18 deep in its one
        // lane, 2026-12-13. Walked along as a street is; never driven.)
        const drives = street && !way.busway;
        const fwd = drives && way.oneway !== -1, back = drives && way.oneway !== 1;
        if (drives) { a.drive = b.drive = true; }
        // Parking on the right of each way of travel (SFMTA's block faces: way.parking_sides, 1
        // the left of the way as drawn, -1 its right): true, false, or null where unknown. Where
        // the census has the block (way.lane_blocks: the page's, block by block, as the paint
        // lays its lanes), that block's sides and the lanes that fit beside them.
        const block = blockAt(way.lane_blocks, along + length / 2);
        const sides = block ? block.sides : Array.isArray(way.parking_sides) ? way.parking_sides : null, lanes = block ? block.lanes : way.lanes || 2;
        // A bike lane on the right of each way of travel (way.bike: the drawn way's right and left).
        const bike = way.bike || null;
        // (Where the page says how wide it draws this piece -- way.halves, point by point -- that
        // is its width: the lanes are laid on the road as drawn. docs/119.)
        const drawn = street && way.halves ? (way.halves[k - 1] + way.halves[k]) / 2 : null;
        const w = drawn > 0 ? Math.max(DRAWN_HALF_MIN_M, drawn) : half;
        // (docs/128: a two-way street the map counts lanes on each way of -- Bay, three east and
        // two west -- has those, not half the total each way: ``lanes`` stays a two-way street's
        // total, twice the lanes this way, as lanePlan halves it. Not where the census's block or
        // the fit beside the parking has its own count.)
        const dir = (n) => (!block && n > 0 && !(way.oneway === 1 || way.oneway === -1) && (Number(way.lanes_fwd) || 0) + (Number(way.lanes_back) || 0) === (way.lanes || 0) ? 2 * n : lanes);
        // The lanes' marked turns, left to right, for each way of travel (turn:lanes: docs/128).
        const tf = street ? way.turn_fwd || (way.oneway === 1 ? way.turn : null) || null : null, tb = street ? way.turn_back || (way.oneway === -1 ? way.turn : null) || null : null;
        this.edges[prev].push({ to: id, length, cls, drive: fwd, walk: true, half: w, drawn: drawn > 0, lanes: dir(Number(way.lanes_fwd) || 0), name: way.name || null, park: sides ? sides.includes(-1) : null, bike: bike ? bike.right || null : null, turns: tf, way: tag });
        this.edges[id].push({ to: prev, length, cls, drive: back, walk: true, half: w, drawn: drawn > 0, lanes: dir(Number(way.lanes_back) || 0), name: way.name || null, park: sides ? sides.includes(1) : null, bike: bike ? bike.left || null : null, turns: tb, way: tag });
        along += length;
      }
      prev = id;
    });
  }
  get size() { return this.nodes.length; }
  nearest(x, z, mode = "walk", reach = 200) {
    // (Kept: the same places are asked for again and again -- every car's spot, every visitor's
    // shop -- and each answer looks through a few hundred squares of the grid.)
    if (this._nearestOf !== this.reach) { this._nearestOf = this.reach; this._nearest = new Map(); }
    const key = `${mode}|${reach}|${x}|${z}`;
    let found = this._nearest.get(key);
    if (found === undefined) {
      found = this.nearestFresh(x, z, mode, reach);
      if (this._nearest.size >= 40000) this._nearest.clear();
      this._nearest.set(key, found);
    }
    return found;
  }
  nearestFresh(x, z, mode = "walk", reach = 200) {
    let best = null, bestD = reach;
    const r = Math.ceil(reach / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) {
      for (const id of this.grid.get(`${cx + i},${cz + j}`) || []) {
        const n = this.nodes[id];
        if (mode === "drive" && (!n.drive || (this.reach && !this.reach.has(id)))) continue;
        if (mode === "kerb" && !n.drive) continue;
        const d = Math.hypot(n.x - x, n.z - z);
        if (d < bestD) { bestD = d; best = id; }
      }
    }
    return best;
  }
  //: The way from node a to node b (A*), as a polyline with each point's distance along it and
  //: the half-width of the street it is on. Cached: a commute is asked for again and again.
  //: The streets' widths made the world's own: each street's half-width from the kerbs as the
  //: page draws them (``kerbAt(x, z, ax, az)`` -> the nearest drawn kerb point), measured either
  //: side of its middle, where both are found and sensible. OpenStreetMap's widths are often a
  //: few metres out from the measured kerbs: the cars parked at those kerbs stood in the lanes,
  //: and the pavement walked was in among them. Returns how many ways it changed.
  calibrate(kerbAt) {
    let changed = 0;
    for (let a = 0; a < this.nodes.length; a += 1) {
      for (const e of this.edges[a]) {
        // (A piece whose drawn width the page gave is already as wide as it is drawn.)
        if (!(e.half > 0) || e.to < a || e.drawn) continue;
        const A = this.nodes[a], B = this.nodes[e.to], L = Math.hypot(B.x - A.x, B.z - A.z);
        if (L < 4) continue;
        const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L, nx = -uz, nz = ux, mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
        const side = (sg) => {
          const k = kerbAt(mx + nx * sg * e.half, mz + nz * sg * e.half, ux, uz);
          if (!k) return null;
          const off = (k.x - mx) * nx * sg + (k.z - mz) * nz * sg, along = Math.abs((k.x - mx) * ux + (k.z - mz) * uz);
          return off > 1.5 && off < 20 && along < L / 2 + 2 ? off : null;
        };
        const l = side(1), r = side(-1);
        if (l === null || r === null || Math.abs(l - r) > 4) continue;
        const half = Math.max(3, (l + r) / 2);
        if (Math.abs(half - e.half) < 0.3) continue;
        e.half = half;
        const back = this.edges[e.to].find((x) => x.to === a);
        if (back) back.half = half;
        changed += 1;
      }
    }
    if (changed) this.routes = new Map();
    return changed;
  }
  route(a, b, mode = "walk") {
    if (a === null || b === null || a === undefined || b === undefined) return null;
    const found = this.search(a, b, mode);
    if (found === LATER) return LATER;
    if (found || (mode !== "drive" && mode !== "bike")) return found;
    // No lawful way there: against a one-way street only for a last few metres (a kerb at the
    // wrong end of one) -- never a block of it. (Cars with no lawful way from where they came
    // in drove the length of Lombard against its traffic: 2026-11-13.)
    const any = this.search(a, b, "drive_any");
    if (any === LATER) return LATER;
    return any && this.wrongWay(any) <= WRONG_WAY_MAX_M ? any : null;
  }
  //: How far a way goes against one-way streets (m).
  wrongWay(route) {
    let m = 0;
    for (let i = 0; i + 1 < route.ids.length; i += 1) {
      const e = this.edges[route.ids[i]]?.find((x) => x.to === route.ids[i + 1]);
      if (e && !e.drive) m += e.length;
    }
    return m;
  }
  //: The junctions, each one junction however many of the graph's nodes it is made of. Streets
  //: drawn as separate ways meet at ends a metre apart, joined by short links, and a slip or a
  //: turn pocket adds more: Chestnut at Fillmore is five nodes within two metres, some of them
  //: "stop signs" and some "lights" -- five rights of way and five boxes at one crossing, where
  //: cars knotted (2026-11-13: of the Marina's 608 junction nodes, 518 pairs stood within a
  //: box of each other). Nodes that are junctions, joined by a link shorter than
  //: JUNCTION_JOIN_M, are one junction, no wider than JUNCTION_SPAN_M: its kind (a light if any
  //: of them is on an arterial), the way its lights are set by, and its members.
  junctions() {
    if (this._junc && this._junc.n === this.nodes.length) return this._junc;
    const n = this.nodes.length, plain = new Array(n).fill(null);
    for (let i = 0; i < n; i += 1) {
      const es = this.edges[i];
      if (!es || es.length < 3) continue;
      const others = new Set();
      for (const e of es) if (e.drive || this.edges[e.to]?.some((r) => r.to === i && r.drive)) others.add(e.to);
      if (others.size >= 3) plain[i] = es.some((e) => e.cls === "arterial" || e.cls === "freeway") ? "signal" : "stop";
    }
    // Shortest links first, so a junction's own nodes join before anything further off.
    const links = [];
    for (let a = 0; a < n; a += 1) if (plain[a]) for (const e of this.edges[a]) if (e.to > a && plain[e.to] && e.length < JUNCTION_JOIN_M) links.push([e.length, a, e.to]);
    links.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    const parent = new Map(), box = new Map();
    const find = (i) => { let r = i; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); return r; };
    const boxOf = (i) => box.get(i) || [this.nodes[i].x, this.nodes[i].z, this.nodes[i].x, this.nodes[i].z];
    for (const [, a, b] of links) {
      const ra = find(a), rb = find(b);
      if (ra === rb) continue;
      const A = boxOf(ra), B = boxOf(rb), M = [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[2], B[2]), Math.max(A[3], B[3])];
      if (Math.hypot(M[2] - M[0], M[3] - M[1]) > JUNCTION_SPAN_M) continue;
      const r = Math.min(ra, rb), o = Math.max(ra, rb);
      parent.set(o, r); parent.set(r, r); box.set(r, M);
    }
    const of = new Array(n).fill(null), groups = new Map();
    for (let i = 0; i < n; i += 1) if (plain[i]) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
    // A street's end a step from the junction (joined to it by a link of a metre or two) is
    // part of it too, though only two ways meet at that node itself.
    for (const members of groups.values()) for (const m of [...members]) for (const e of this.edges[m]) {
      if (e.length < JUNCTION_LINK_M && !plain[e.to] && !members.includes(e.to) && (e.drive || this.edges[e.to].some((q) => q.to === m && q.drive))) { members.push(e.to); plain[e.to] = "link"; }
    }
    for (const [key, members] of groups) {
      const set = new Set(members);
      // The way its lights are set by: an arterial leaving the junction (the first, as before
      // for a junction of one node), else its first way out.
      let e0 = null, from = null, fallback = null;
      for (const m of members) for (const e of this.edges[m]) {
        if (set.has(e.to)) continue;
        if (!fallback) fallback = [m, e];
        if (!e0 && e.cls === "arterial") { e0 = e; from = m; }
      }
      if (!e0 && fallback) { [from, e0] = fallback; }
      const A = e0 ? this.nodes[from] : null, B = e0 ? this.nodes[e0.to] : null;
      const ref = e0 ? Math.atan2(B.x - A.x, B.z - A.z) : 0;
      const both = Boolean(e0 && e0.cls === "arterial" && members.some((m) => this.edges[m].some((e) => !set.has(e.to) && e.cls === "arterial" && e !== e0
        && Math.abs(Math.sin(Math.atan2(this.nodes[e.to].x - this.nodes[m].x, this.nodes[e.to].z - this.nodes[m].z) - ref)) > 0.7)));
      const J = { key, members, kind: members.some((m) => plain[m] === "signal") ? "signal" : "stop", ref, both, main: e0?.cls === "arterial" };
      for (const m of members) of[m] = J;
    }
    return (this._junc = { n, of, count: groups.size });
  }
  //: The cross streets nearest a point, for saying where a place is: ``{ on, cross }`` -- the
  //: street it is on and the nearest named street meeting that one -- or the two streets of the
  //: nearest corner when the point is on no named street (a court in a park); ``cross`` null
  //: when only one named street is in reach; null when none is.
  //:
  //: ``said``: what the place is called. An address names its own street ("2150 Chestnut
  //: Street"), and that street is the one it is on -- not whichever street's centreline is
  //: nearest the middle of its lot, which for a deep lot is the street behind it: the label read
  //: "2150 Chestnut Street at Alhambra St & Francisco St" (2026-11-14).
  crossStreets(x, z, reach = 320, said = "") {
    const near = [], seen = new Map();
    const r = Math.ceil(reach / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) for (const a of this.grid.get(`${cx + i},${cz + j}`) || []) {
      const A = this.nodes[a], d = Math.hypot(A.x - x, A.z - z);
      if (d > reach) continue;
      // The streets that meet here: this node's, and those of the nodes a short link joins it to.
      // A wide street's cross streets stop at its kerbs and are joined to it by a few metres
      // with no name (joinEnds), so no one node has both names: "2242 Lombard Street at Scott St
      // & Greenwich St" was the nearest node that did.
      const set = new Set();
      for (const e of this.edges[a]) {
        if (e.name) set.add(e.name);
        if (e.length <= CORNER_LINK_M) for (const f of this.edges[e.to]) if (f.name) set.add(f.name);
      }
      const names = [...set];
      if (!names.length) continue;
      near.push({ d, names });
      for (const n of names) if (!(seen.get(n) <= d)) seen.set(n, d);
    }
    if (!near.length) return null;
    const named = said ? [...seen].filter(([n]) => saysStreet(said, n)).sort((p, q) => p[1] - q[1])[0]?.[0] : null;
    const on = named || this.streetAt(x, z, 90)?.name || null;
    let best = null, bestD = Infinity;
    for (const { d, names } of near) {
      if (names.length < 2) continue;
      // A corner of the point's own street comes before a nearer corner of two others.
      const own = on && names.includes(on), score = d + (on && !own ? reach : 0);
      if (score < bestD) { bestD = score; best = own ? [on, names.find((n) => n !== on)] : names.slice(0, 2); }
    }
    if (best) return { on: best[0], cross: best[1] };
    const one = on || near.sort((p, q) => p.d - q.d)[0].names[0];
    return one ? { on: one, cross: null } : null;
  }
  //: The street a point is on (a building's own street): the nearest drivable block within
  //: ``reach`` -- its name, class, and whether cars park at its kerb -- or null.
  streetAt(x, z, reach = 70) {
    let best = null, bestD = reach;
    const r = Math.ceil((reach + 120) / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) for (const a of this.grid.get(`${cx + i},${cz + j}`) || []) {
      const A = this.nodes[a];
      for (const e of this.edges[a]) {
        if (e.to < a || !(e.drive || this.edges[e.to].some((q) => q.to === a && q.drive))) continue;
        const B = this.nodes[e.to], d = distToSegment(x, z, A.x, A.z, B.x, B.z);
        if (d < bestD) { bestD = d; best = e; }
      }
    }
    return best ? { name: best.name || null, cls: best.cls, park: best.park ?? null, half: best.half, off: bestD } : null;
  }
  //: The nearest point (x, z) of a drivable street a car can be driven along (in the district's
  //: main network): its way's ends ``a`` and ``b``, the foot of the perpendicular ({x, z}, ``t``
  //: along a to b) and how far off (``off``), and each way's edge -- ``ab`` (a to b) and ``ba``,
  //: null where that way is not driven. Where a car leaves a garage, a rack or a stall it is
  //: driven straight out to this point and on along the street: it was driven straight from its
  //: door to the nearest corner node, up to fifty metres through the houses between (2026-12-11).
  //: (``want``: [tx, tz] -- only a way driven within 60 degrees of that direction, the other way
  //: along the same edge left out: a stall off a lane is entered and left along its lane, docs/135c.)
  nearestDriveEdge(x, z, reach = 60, want = null) {
    let best = null, bestD = reach;
    const r = Math.ceil((reach + 120) / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) for (const a of this.grid.get(`${cx + i},${cz + j}`) || []) {
      if (this.reach && !this.reach.has(a)) continue;
      const A = this.nodes[a];
      for (const e of this.edges[a]) {
        if (e.to < a || !(e.cls && e.half > 0)) continue;
        const back = this.edges[e.to].find((q) => q.to === a) || null;
        if (!e.drive && !back?.drive) continue;
        const B = this.nodes[e.to], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz || 1;
        let ab = e.drive ? e : null, ba = back?.drive ? back : null;
        if (want) { const c = (dx * want[0] + dz * want[1]) / Math.sqrt(L2); if (c < 0.5) ab = null; if (-c < 0.5) ba = null; if (!ab && !ba) continue; }
        const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2)), fx = A.x + dx * t, fz = A.z + dz * t, d = Math.hypot(x - fx, z - fz);
        if (d < bestD) { bestD = d; best = { a, b: e.to, t, x: fx, z: fz, off: d, ab, ba }; }
      }
    }
    return best;
  }
  //: Whether someone living at (x, z) can keep a car at the kerb: on a side street, yes; on a
  //: main one -- an arterial, or a corridor of the rules' weight ``busy`` or more (Lombard,
  //: Van Ness, Chestnut...) -- no: too busy, and its kerb is not for the night. null: no street.
  kerbRoomAt(x, z, busy = 2.5) {
    const st = this.streetAt(x, z);
    if (!st) return null;
    if (st.cls === "arterial" || st.cls === "freeway" || st.park === false) return false;
    return !(((st.name && this.corridor?.get(st.name)) || 0) >= busy);
  }
  //: A one-way street's other half: where a street is drawn as two one-way lines side by side
  //: (each way its own line), how far to the left the line going the other way runs (m), or
  //: null. Each line's lanes were spread over the whole road's width, so the two ways' inner
  //: lanes lay on top of each other and cars met head on (2026-11-13: most of the Marina's
  //: knots, once trips used their lanes). Lanes keep to their own side of the gap (laneOffset).
  twinOf(a, e) {
    if (e._twin !== undefined) return e._twin;
    let best = null;
    const A = this.nodes[a], B = this.nodes[e.to], L = e.length;
    if (L > 0.5 && e.drive && !this.edges[e.to].some((r) => r.to === a && r.drive)) {
      const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L, mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      const c0 = Math.floor((mx - 80) / this.cell), c1 = Math.floor((mx + 80) / this.cell), d0 = Math.floor((mz - 80) / this.cell), d1 = Math.floor((mz + 80) / this.cell);
      for (let i = c0; i <= c1; i += 1) for (let j = d0; j <= d1; j += 1) for (const c of this.grid.get(`${i},${j}`) || []) {
        const C = this.nodes[c];
        for (const f of this.edges[c]) {
          if (!f.drive || f.length < 0.5 || f === e || this.edges[f.to].some((r) => r.to === c && r.drive)) continue;
          const D = this.nodes[f.to], vx = (D.x - C.x) / f.length, vz = (D.z - C.z) / f.length;
          if (ux * vx + uz * vz > -0.85) continue;   // not the other way
          // Beside this block (its middle abreast of the other line), to its left, within the two roads' widths.
          const k = Math.max(0, Math.min(1, ((mx - C.x) * vx + (mz - C.z) * vz) / f.length)), qx = C.x + vx * f.length * k - mx, qz = C.z + vz * f.length * k - mz;
          const off = Math.hypot(qx, qz), left = qx * uz - qz * ux;
          if (off < (e.half || 3) + (f.half || 3) && left > -0.6 && Math.abs(qx * ux + qz * uz) < 3 && (best === null || off < best)) best = off;
        }
      }
    }
    return (e._twin = best);
  }
  //: The other carriageway of a divided street, for those on foot: where the edge from ``a`` is
  //: one line of a street drawn as two one-way lines, {gap, half} -- how far off the line going
  //: the other way runs and its half width -- or null. Wider than twinOf (which is for lanes,
  //: and wants the two roadways touching): the same street by name, abreast and within
  //: MEDIAN_REACH_M, is one street with a median down its middle however wide the median.
  otherCarriageway(a, e) {
    if (e._other !== undefined) return e._other;
    let best = null;
    const A = this.nodes[a], B = this.nodes[e.to], L = e.length;
    if (L > 0.5 && e.drive && !this.edges[e.to].some((r) => r.to === a && r.drive)) {
      const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L, mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      const c0 = Math.floor((mx - 80) / this.cell), c1 = Math.floor((mx + 80) / this.cell), d0 = Math.floor((mz - 80) / this.cell), d1 = Math.floor((mz + 80) / this.cell);
      for (let i = c0; i <= c1; i += 1) for (let j = d0; j <= d1; j += 1) for (const c of this.grid.get(`${i},${j}`) || []) {
        const C = this.nodes[c];
        for (const f of this.edges[c]) {
          if (!f.drive || f.length < 0.5 || f === e || this.edges[f.to].some((r) => r.to === c && r.drive)) continue;
          const D = this.nodes[f.to], vx = (D.x - C.x) / f.length, vz = (D.z - C.z) / f.length;
          if (ux * vx + uz * vz > -0.85) continue;   // not the other way
          const k = Math.max(0, Math.min(1, ((mx - C.x) * vx + (mz - C.z) * vz) / f.length)), qx = C.x + vx * f.length * k - mx, qz = C.z + vz * f.length * k - mz;
          const off = Math.hypot(qx, qz), left = qx * uz - qz * ux;
          const touching = off < (e.half || 3) + (f.half || 3), named = Boolean(e.name) && e.name === f.name && off < MEDIAN_REACH_M;
          if ((touching || named) && left > -0.6 && Math.abs(qx * ux + qz * uz) < 3 && (best === null || off < best.gap)) best = { gap: off, half: f.half || 3 };
        }
      }
    }
    return (e._other = best);
  }
  //: The junction ``node`` is part of (junctions), or null along a street.
  junctionOf(node) { return node >= 0 ? this.junctions().of[node] || null : null; }
  //: Drivers keep to the main streets (rules.json traffic): a way's cost is its time at the
  //: limit times its class's preference, less on a named corridor by its weight.
  setPreferences(traffic) {
    this.prefer = traffic?.class_preference || null;
    this.maneuver = traffic?.maneuvers || null;
    this.corridor = new Map((traffic?.corridors || []).map((c) => [c.name, c.weight]));
    const least = Math.min(1, ...Object.values(this.prefer || {})) / (1 + 0.06 * Math.max(0, ...this.corridor.values()));
    this.leastCost = least;
    this.routes = new Map();
  }
  //: What a block costs a cyclist, in seconds at a rider's pace (2026-12-12): a bike lane or a
  //: track is the cheap way, a quiet street as it is, and a busy street with no lane of its own
  //: (an arterial, four lanes and more) dear -- ridden only where going round is much longer.
  bikeCost(e) {
    const B = BIKE_ROUTE;
    const k = e.bike === "track" ? B.track : e.bike ? B.lane : e.cls === "freeway" ? B.freeway : e.cls === "arterial" ? B.busy : (e.lanes || 2) >= 4 ? B.wide : B.quiet;
    return (e.length / B.speed_ms) * k;
  }
  driveCost(e) {
    const w = (e.name && this.corridor?.get(e.name)) || 0;
    return (e.length / SPEED_MS[e.cls]) * (this.prefer?.[e.cls] ?? 1) / (1 + 0.06 * w);
  }
  //: What driving a piece of street costs more where an island built stands in its kerb lane
  //: (docs/136a): a way drawn through the junction where the island now is -- a piece of Fillmore
  //: across the bus island at Chestnut -- is driven only where nothing else goes (the lanes keep
  //: clear of islands where there is room, laneClearOfIslands; there it has none).
  islandCost(e, n) {
    if (!LANE_ISLANDS || globalThis.__kerbsideLanes1217 === false) return 0;
    if (e._isleGen === LANE_ISLANDS_GEN) return e._isleCost;
    const to = this.nodes[e.to], from = this.nodes[n];
    let cost = 0;
    if (to && from) {
      const L = Math.hypot(to.x - from.x, to.z - from.z), ux = (to.x - from.x) / (L || 1), uz = (to.z - from.z) / (L || 1);
      const off = LANE(e.half, e.cls, e.park ?? null);
      if (islandsBeside(from.x - uz * off, from.z + ux * off, ux, uz, L) >= 2) cost = ISLAND_EDGE_COST_S;
    }
    e._isleGen = LANE_ISLANDS_GEN; e._isleCost = cost;
    return cost;
  }
  //: What a turn at ``n`` costs a driver, in seconds (rules.json traffic.maneuvers, after
  //: Valhalla's costing: a turn with the traffic is cheap, one across it dear, back the way it
  //: came dearest): from the way in (``p`` to ``n``) to the way out (``n`` to ``to``). A bend
  //: along one street is no turn; only where streets meet.
  turnCost(p, n, to, e = null) {
    const M = this.maneuver;
    if (p === undefined || p === null) return 0;
    // (A turn no car can make inside the kerbs as drawn -- turn boxes, surveyTurns -- is not
    // planned: the way goes on and turns at the next block.)
    // (Asked at every corner of every way looked for: the bans are looked up only at the corners
    // that have one, and a corner's own geometry is worked out once -- turnGeometry.)
    if (this.turnBan?.size && this.bannedAt(this.turnBan, n) && this.turnBan.has(`${p}>${n}>${to}`)) return TURN_BOX.ban_s;
    // (A turn the law bans here at this hour -- a sign, a mapped restriction: applyTurnRules.)
    if (this.ruleBanNow?.size && this.bannedAt(this.ruleBanNow, n) && this.ruleBanNow.has(`${p}>${n}>${to}`)) return TURN_BOX.ban_s;
    if (!M) return 0;
    // (Kept on the way out itself, by the way in -- three or four of them -- while the streets and
    // the costs are the same ones.)
    const J0 = this.junctions(), out = e || this.edges[n].find((x) => x.to === to), many = this.edges[n].length;
    if (!out) return this.turnGeometry(p, n, to, M);
    if (out._turnOf !== J0 || out._turnM !== M || out._turnN !== many) { out._turnOf = J0; out._turnM = M; out._turnN = many; out._turnIn = []; out._turnS = []; }
    const k = out._turnIn.indexOf(p);
    if (k >= 0) return out._turnS[k];
    const cost = this.turnGeometry(p, n, to, M);
    out._turnIn.push(p); out._turnS.push(cost);
    return cost;
  }
  //: Whether any ban of ``set`` ("p>n>to") is at node ``n``.
  bannedAt(set, n) {
    this._banNodes ??= new WeakMap();
    let k = this._banNodes.get(set);
    if (!k || k.size !== set.size) { k = { size: set.size, at: new Set() }; for (const t of set) k.at.add(Number(t.split(">")[1])); this._banNodes.set(set, k); }
    return k.at.has(n);
  }
  //: What the turn costs by its shape alone (turnCost, the bans apart).
  turnGeometry(p, n, to, M) {
    // (Back the way it came in the middle of a street is not driven at all -- a car that tried
    // turned and turned in the road: it goes on and comes round by the block. Only at a street's
    // dead end, where there is no going on. 2026-12-13.)
    if (to === p) return this.edges[n].length > 1 ? TURN_BOX.ban_s : M.uturn_s;
    if (this.edges[n].length < 3) return 0;
    // (Within one junction's own short links the turn is counted where it leaves it.)
    const J = this.junctionOf(n);
    if (J && this.junctionOf(to) === J) return 0;
    const P = this.nodes[p], N = this.nodes[n], T = this.nodes[to];
    const ax = N.x - P.x, az = N.z - P.z, bx = T.x - N.x, bz = T.z - N.z, la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    const on = (ax * bx + az * bz) / (la * lb), right = (bx * -az + bz * ax) / (la * lb);
    if (on > 0.82) return M.straight_s;
    // (Doubling back onto another street at one point -- 145 degrees and more -- is a U-turn in
    // all but name: not planned either, where there is any other way.)
    if (on < -0.82) return this.edges[n].length > 2 ? TURN_BOX.ban_s : M.uturn_s;
    return right >= 0 ? M.right_s : M.left_s;
  }
  //: The City's turn law (docs/128: docs/city/turn-rules.json, tools/build_turn_rules.py) laid on
  //: these streets: each rule's junction found by its point (``project(lon, lat)`` -> [x, z]),
  //: each approach by its street's name and the heading it comes in on; a banned move (left,
  //: right, through, u) bans every turn of that kind from that approach (``p>n>to``), at the
  //: hours its sign or relation gives (setRuleClock); and the approach's turn-on-red rule kept
  //: (redTurnOK). Returns what was matched.
  applyTurnRules(rules, project, { reach = 22, headingTol = 50 } = {}) {
    const ban = new Map(), red = new Map(), info = { approaches: 0, matched: 0, unmatched: 0, bans: 0, ban_turns: 0, timed: 0, red: 0, inside_junction: 0 };
    const norm = (s) => String(s || "").toLowerCase().replace(/\b(street|st|avenue|ave|boulevard|blvd)\b\.?/g, "").replace(/\s+/g, " ").trim();
    const compass = (a, b) => ((Math.atan2(b.x - a.x, -(b.z - a.z)) * 180) / Math.PI + 360) % 360;
    const moveOf = (P, N, T) => {
      const ax = N.x - P.x, az = N.z - P.z, bx = T.x - N.x, bz = T.z - N.z, la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const on = (ax * bx + az * bz) / (la * lb), right = (bx * -az + bz * ax) / (la * lb);
      return on > 0.82 ? "through" : on < -0.82 ? "u" : right >= 0 ? "right" : "left";
    };
    for (const J of rules?.junctions || []) {
      const [jx, jz] = project(J.at[0], J.at[1]), near = new Set();
      const r = Math.ceil(reach / this.cell), cx = Math.floor(jx / this.cell), cz = Math.floor(jz / this.cell);
      for (let i = -r; i <= r; i += 1) for (let j = -r; j <= r; j += 1) for (const id of this.grid.get(`${cx + i},${cz + j}`) || []) {
        const o = this.nodes[id];
        if (o.drive && Math.hypot(o.x - jx, o.z - jz) < reach) near.add(id);
      }
      for (const A of J.approaches || []) {
        if (!A.ban && !A.red) continue;
        info.approaches += 1;
        // The way in: p -> n, n in the junction, p further from it, on the street, heading as the rule's.
        const ins = [];
        for (const n of near) for (const e of this.edges[n]) {
          const p = e.to, back = this.edges[p].find((q) => q.to === n);
          if (!back?.drive || near.has(p) && Math.hypot(this.nodes[p].x - jx, this.nodes[p].z - jz) < Math.hypot(this.nodes[n].x - jx, this.nodes[n].z - jz)) continue;
          if (norm(back.name) !== norm(A.street)) continue;
          const dh = Math.abs(((compass(this.nodes[p], this.nodes[n]) - A.heading) % 360 + 540) % 360 - 180);
          if (dh <= headingTol) ins.push([p, n]);
        }
        if (!ins.length) { info.unmatched += 1; continue; }
        info.matched += 1;
        for (const [p, n] of ins) {
          if (A.red) { red.set(`${p}>${n}`, A.red); info.red += 1; }
          for (const b of A.ban || []) {
            info.bans += 1; if (b.when) info.timed += 1;
            for (const e of this.edges[n]) {
              if (!e.drive) continue;
              // (Into the junction's own short link: banned only where every way on from it is that move.)
              let mv = moveOf(this.nodes[p], this.nodes[n], this.nodes[e.to]);
              if (near.has(e.to) && this.edges[e.to].filter((q) => q.drive && q.to !== n).length > 1) {
                const outs = new Set(this.edges[e.to].filter((q) => q.drive && q.to !== n).map((q) => moveOf(this.nodes[p], this.nodes[n], this.nodes[q.to])));
                if (outs.size !== 1) { info.inside_junction += 1; continue; }
                mv = [...outs][0];
              }
              if (mv !== b.move) continue;
              const key = `${p}>${n}>${e.to}`;
              if (!ban.has(key)) { ban.set(key, []); info.ban_turns += 1; }
              ban.get(key).push(b.when || null);
            }
          }
        }
      }
    }
    this.ruleBan = ban; this.redRule = red; this.ruleBanNow = null;
    this.setRuleClock(this.ruleClock || { day: 2, hour: 12 });
    return info;
  }
  //: The day (0 Monday) and hour the turn law is read at: the bans in force then (ruleBanNow);
  //: routes planned again when that changes.
  setRuleClock({ day = 2, hour = 12 } = {}) {
    this.ruleClock = { day, hour };
    if (!this.ruleBan) return;
    const now = new Set();
    // (Each ban's ``when``: null always, else its list of spans.)
    for (const [k, whens] of this.ruleBan) if (whens.some((w) => !w || w.some((span) => ruleInForce(span, day, hour)))) now.add(k);
    const was = this.ruleBanNow;
    this.ruleBanNow = now;
    if (!was || was.size !== now.size || [...now].some((k) => !was.has(k))) this.routes = new Map();
  }
  //: Whether a car stopped at a red light coming in ``p`` -> ``n`` may turn (``move`` "R" or "L")
  //: out by ``a`` -> ``b`` (the junction's last node and the next): as posted (redRule, at the rule clock), else the Vehicle Code -- right on red
  //: after a stop (CVC 21453(b)); left on red only from a one-way street onto a one-way street
  //: (CVC 21453(c)).
  redTurnOK(p, n, move, a = n, b = null) {
    if (move !== "R" && move !== "L") return false;
    const R = this.redRule?.get(`${p}>${n}`)?.[move === "R" ? "right" : "left"], clock = this.ruleClock || { day: 2, hour: 12 };
    if (R && R.allowed === false && (!R.when || R.when.some((w) => ruleInForce(w, clock.day, clock.hour)))) return false;
    if (move === "R") return true;
    const oneway = (a, b) => !this.edges[b]?.find((q) => q.to === a)?.drive;
    return oneway(p, n) && b !== undefined && b !== null && b >= 0 && Boolean(this.edges[a]?.some((q) => q.to === b && q.drive)) && oneway(a, b);
  }
  //: Another way from ``a`` to ``b`` for a driver come from ``from``: the blocks in ``avoid``
  //: ("a>b" -> seconds more) made dear, and not back the way it came. Never kept (it is for now).
  detour(a, b, { from = null, avoid = null } = {}) {
    const found = this.search(a, b, "drive", { from, avoid });
    if (found) return found;
    const any = this.search(a, b, "drive_any", { from, avoid });
    return any && this.wrongWay(any) <= WRONG_WAY_MAX_M ? any : null;
  }
  //: ``ask()`` with its route searches given until ``until`` (performance.now's clock): LATER where one
  //: has more to do, asked again next frame.
  within(until, ask) { this.until = until; try { return ask(); } finally { this.until = null; } }
  //: The number of being at ``e``'s far end come from ``n`` (1 up; two pieces between the same two
  //: nodes are one), given the first time it is asked.
  stateOf(n, e) {
    if (e._stateOf === this) return e._state;
    let k = 0;
    for (const x of this.edges[n]) if (x.to === e.to && x._stateOf === this) { k = x._state; break; }
    if (!k) k = this._states = (this._states || 0) + 1;
    e._stateOf = this; e._state = k;
    return k;
  }
  search(a, b, mode, { from = null, avoid = null } = {}) {
    // (Kept from a node behind too: a visitor's trip is made afresh by every scan of the city, once a
    // second, and its way was looked for afresh each time -- a quarter of a walk's frames, 2026-12-22.)
    const key = from === null ? `${mode}:${a}:${b}` : `${mode}:${a}:${b}<${from}`, keep = !avoid;
    if (keep && this.routes.has(key)) return this.routes.get(key);
    const car = mode !== "walk", bike = mode === "bike";
    const goal = this.nodes[b], speed = bike ? BIKE_ROUTE.speed_ms / BIKE_ROUTE.track : car ? SPEED_MS.freeway / (this.leastCost || 1) : 1;
    // A driver's cost depends on the way it comes into a junction (a turn's cost), so a car's
    // search is over (the node it came from, the node it is at); a walker's over nodes alone.
    // The search's own arrays, kept from one to the next (SearchWork): a walker's place is the node's
    // number, a driver's the piece of street come in by (stateOf). (Maps keyed by the pair were most
    // of the search, and the search most of a walk's late frames, 2026-12-22. The ways are the same.)
    // (``until`` set -- Streets.within: past that moment it stops where it is and is LATER; asked the
    // same again it goes on from there. One at a time: another asked meanwhile waits its turn.)
    const until = car && !avoid ? this.until : null, part = key;
    let going = null;
    if (until && this._part) {
      if (this._part.key === part) going = this._part;
      else if (performance.now() - this._part.at < PART_KEPT_MS) return LATER;
    }
    if (until) this._part = null;
    const W = until ? (this._partWork ??= new SearchWork()) : car ? (this._carWork ??= new SearchWork()) : (this._footWork ??= new SearchWork());
    const open = going ? W.heap : W.begin();
    const first = car && from !== null ? this.edges[from]?.find((x) => x.to === a) : null;
    const k0 = !car ? a : first ? this.stateOf(from, first) : 0;
    if (!going) { W.put(k0, 0, -1, null, from ?? -1); open.push(0, k0, a); }
    let end = a === b ? k0 : null, visited = going?.visited || 0;
    while (open.size && end === null) {
      open.pop(); const f = open.topF, key = open.topP, n = open.topN, p = W.from[key], gn = W.g[key];
      if (n === b) { end = key; break; }
      if (++visited > (car ? 160000 : 40000)) break;
      // (Looked at every 64 places, this one put back for the next time.)
      if (until && (visited & 63) === 0 && performance.now() > until) { open.push(f, key, n); this._part = { key: part, visited, at: performance.now() }; return LATER; }
      if (f > gn + Math.hypot(this.nodes[n].x - goal.x, this.nodes[n].z - goal.z) / speed + 1e-6) continue;   // a staler label
      for (const e of this.edges[n]) {
        if (mode === "drive" || bike ? !e.drive : mode === "drive_any" ? !(e.drive || this.edges[e.to].some((r) => r.to === n && r.drive)) : !e.walk) continue;
        let cost = gn + (bike ? this.bikeCost(e) : car ? this.driveCost(e) + this.islandCost(e, n) : e.length);
        if (car) cost += this.turnCost(p < 0 ? null : p, n, e.to, e);
        // Nor back the way it came by two turns a few metres apart (over a junction's own short
        // link, where neither turn alone is one: the cars that circled at such a corner, 12-13).
        if (car && p >= 0 && this.maneuver) {
          const P = this.nodes[p], N = this.nodes[n], lp = Math.hypot(N.x - P.x, N.z - P.z);
          if (lp < U_PIECE_M) {
            const pk = W.prev[key], pp = pk < 0 ? -1 : W.from[pk];
            if (pp >= 0 && pp !== e.to) {
              const Q = this.nodes[pp], T = this.nodes[e.to], ax = P.x - Q.x, az = P.z - Q.z, bx = T.x - N.x, bz = T.z - N.z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
              if (la > 0.5 && lb > 0.5 && (ax * bx + az * bz) / (la * lb) < -0.6) cost += TURN_BOX.ban_s;
            }
          }
        }
        // (``avoid``: what a stretch costs more just now, in the search's own units -- a jam, a
        // shut road; for a walker, a pavement blocked or crowded: npc-engine.mjs. Infinity: shut.)
        if (avoid) cost += avoid.get(`${n}>${e.to}`) || 0;
        const nk = car ? this.stateOf(n, e) : e.to;
        if (W.met(nk) ? cost < W.g[nk] : cost < Infinity) {   // (Infinity: shut, never taken)
          W.put(nk, cost, key, e, n);
          const m = this.nodes[e.to];
          open.push(cost + Math.hypot(m.x - goal.x, m.z - goal.z) / speed, nk, e.to);
        }
      }
    }
    let route = null;
    if (end !== null) {
      const ids = [b], halves = [], classes = [], parks = [], lanes = [], oneways = [], bikes = [], twins = [], turns = [];
      for (let k = end; k !== k0;) {
        const pk = W.prev[k], e = W.edge[k], p = W.from[k];
        halves.push(e.half); classes.push(e.cls); parks.push(e.park ?? null); ids.push(p);
        lanes.push(e.lanes || 2); oneways.push(!this.edges[e.to].some((r) => r.to === p && r.drive)); bikes.push(e.bike || null);
        twins.push(car ? this.twinOf(p, e) : null); turns.push(e.turns || null);
        k = pk;
      }
      ids.reverse(); halves.reverse(); classes.reverse(); parks.reverse(); lanes.reverse(); oneways.reverse(); bikes.reverse(); twins.reverse(); turns.reverse();
      if (car) {
        // Through a junction made of several nodes the way goes straight from the first of them
        // to the last, as the street does: not round by the short links between them (a jog of a
        // metre or two each, and each a narrow two-lane "street" of its own in the middle of an
        // avenue -- cars swung into one lane there, and met those coming the other way).
        const J = ids.map((id) => this.junctionOf(id));
        const per = [halves, classes, parks, lanes, oneways, bikes, twins, turns];
        for (let i = 0; i + 1 < ids.length;) {
          if (!J[i] || J[i + 1] !== J[i]) { i += 1; continue; }
          let k = i + 1;
          while (k + 1 < ids.length && J[k + 1] === J[i]) k += 1;
          // Edge i (i -> i + 1) stands for the whole run i -> k; it is as the street before it
          // (or, where the way starts in the junction, the street after).
          const from = i > 0 ? i - 1 : k < ids.length - 1 ? k : -1;
          for (const arr of per) { if (from >= 0) arr[i] = arr[from]; arr.splice(i + 1, k - i - 1); }
          ids.splice(i + 1, k - i - 1); J.splice(i + 1, k - i - 1);
          i += 1;
        }
        // A jog: the way runs on past a node and comes back a metre or two to go on (nodes a
        // step apart where a junction's ways meet, a connector's end). Driven, the car pivoted
        // there on the spot, its body swinging out over the kerb -- 354 of 372 "U-turns" in
        // 1,510 sampled Marina drives were these (2026-11-25). The node is left out and the two
        // edges are one (as the longer of them).
        for (let i = 1; i + 1 < ids.length;) {
          const p = this.nodes[ids[i - 1]], q = this.nodes[ids[i]], r = this.nodes[ids[i + 1]];
          const ax = q.x - p.x, az = q.z - p.z, bx = r.x - q.x, bz = r.z - q.z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
          // (Only where it turns back by more than ROUTE_JOG_RAD: the sign was the wrong way round, so
          // any turn of more than 31 degrees beside a piece under ROUTE_JOG_M lost its node -- and
          // along a curve drawn every 3.5 m (Toledo Way, the fillets) node after node went, till the
          // route was one straight chord of up to 400 m over the back yards: the cars "in buildings"
          // in their lane, 12-12. docs/119.)
          const jogCos = globalThis.__kerbsideFixes1212 === false ? -Math.cos(ROUTE_JOG_RAD) : Math.cos(ROUTE_JOG_RAD);
          if (Math.min(la, lb) >= ROUTE_JOG_M || ax * bx + az * bz > jogCos * la * lb) { i += 1; continue; }
          // The node where it turns back goes -- unless it is a junction's (its stop line, its
          // lights and its box are the drivers'): then the short piece's other end, if that is
          // no junction's either; else the jog stays.
          const crossing = (id) => (this.edges[id] || []).filter((e) => e.drive).length > 2;
          const other = la < lb ? i - 1 : i + 1;
          const drop = !crossing(ids[i]) ? i : other > 0 && other < ids.length - 1 && !crossing(ids[other]) ? other : -1;
          if (drop < 0) { i += 1; continue; }
          // (The two edges either side of the node dropped are one, as the longer of them: the
          // one before it, or after it.)
          const keep = drop === i ? (la >= lb ? i - 1 : i) : drop === i - 1 ? drop - 1 : drop;
          for (const arr of per) { arr[drop - 1] = arr[keep]; arr.splice(drop, 1); }
          ids.splice(drop, 1);
          i = Math.max(1, Math.min(i, drop) - 1);
        }
      }
      const pts = ids.map((id) => [this.nodes[id].x, this.nodes[id].z]);
      const s = [0];
      for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      if (car) {
        // A link of a few metres between two streets (a connector drawn through a junction the
        // junctions' own rule does not know) is driven as the street the car comes off: each has
        // a width and a class of its own -- some none at all -- and a car's lane lay four or
        // five metres to one side for a metre or two of it, into whoever was alongside (most of
        // what was still hit on the real Marina, 2026-11-21).
        for (let i = 0; i + 1 < pts.length; i += 1) {
          if (s[i + 1] - s[i] >= ROUTE_LINK_M) continue;
          const from = i > 0 ? i - 1 : s[i + 2] - s[i + 1] >= ROUTE_LINK_M ? i + 1 : -1;
          if (from < 0) continue;
          for (const arr of [halves, classes, parks, lanes]) arr[i] = arr[from];
        }
      }
      route = { pts, s, halves, classes, parks, ids, lanes, oneways, bikes, twins, turns, length: s[s.length - 1], mode: mode === "drive_any" || bike ? "drive" : mode };
    }
    if (!keep) return route;
    if (this.routes.size > 6000) this.routes.delete(this.routes.keys().next().value);
    this.routes.set(key, route);
    return route;
  }
}
//: How far right of a street's middle a car drives (the middle of its lane), from the street's
//: half-width, its class and whether cars park on that side (``park``: the edge's, true / false /
//: null for not known -- parked on where a residential street is not known not to be): clear of
//: the cars parked there, which stand a hand's width off the kerb.
export const LANE_PARKED_M = 3.3;
//: (Beside parked cars on a street under ten metres wide the lane is nearer the middle line, as
//: it is driven: held 1.7 m out it ran through the parked cars' doors -- on a street 8.6 m wide
//: by 0.4 m -- and every car that passed one was held back off it by the last pass, a stutter
//: the length of the block. Still a body's half width and a hand right of the line: 2026-12-12.)
export const LANE_MIN_M = 1.7, LANE_MIN_PARKED_M = 1.15;
//: The drawn city's navigation map (docs/city/drawn-nav.mjs, docs/137a): set once as the district
//: is built (view.mjs buildDistrict), from what the page drew. Where it knows a stretch of a route,
//: the lanes, the bike lane, the parking lane and the walk along it are read from it -- the
//: painted lanes, not offsets worked out from the map's centre line -- and the functions below
//: (laneOffset, laneCount, DRIVE_LANE, BIKE_LANE) answer with them. Off with
//: globalThis.__kerbsideDrawnNav1218 = false (every offset as before).
let DRAWN_NAV_MAP = null, DRAWN_NAV_GEN = 0;
export function setDrawnNav(nav) { DRAWN_NAV_MAP = nav || null; DRAWN_NAV_GEN += 1; return DRAWN_NAV_MAP; }
export const drawnNav = () => (DRAWN_NAV_MAP && globalThis.__kerbsideDrawnNav1218 !== false ? DRAWN_NAV_MAP : null);
export const drawnNavGen = () => (drawnNav() ? DRAWN_NAV_GEN : 0);
//: (The map as made, on or off: for checks from outside, tools/dev/drawn_nav.)
export const drawnNavMap = () => DRAWN_NAV_MAP;
//: Segment ``i`` of ``route`` as drawn (DrawnNav.segment: {lanes (kerb lane first, metres right of
//: the segment's line), w, div, kerb, park, bike, src}), or null where the map does not know it --
//: a stall's way in or out, a garage's drive, a street past what is built. A link of a few metres
//: (a junction's short link) is as the stretch before it.
export function drawnSeg(route, i) {
  const nav = drawnNav();
  if (!nav || !route?.pts || !(i >= 0) || i + 1 >= route.pts.length) return null;
  let memo = route._dn;
  if (!memo || route._dnGen !== DRAWN_NAV_GEN || route._dnPts !== route.pts) { memo = route._dn = []; route._dnAt = []; route._dnGen = DRAWN_NAV_GEN; route._dnPts = route.pts; }
  // (Nothing known is asked again after a while, as the map itself does: a route planned while the
  // region round it was still being built kept the old offsets for good -- a fifth of the cars a
  // run 1-1.5 m off the painted lanes, measured 2026-12-18.)
  if (memo[i] !== undefined && (memo[i] !== null || drawnClock() - route._dnAt[i] < DRAWN_RETRY_MS)) return memo[i];
  route._dnAt[i] = drawnClock();
  const cls = route.classes?.[i];
  if (cls === "stall" || cls === "service") return (memo[i] = null);
  const [ax, az] = route.pts[i], [bx, bz] = route.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
  memo[i] = null;
  // (A link of a few metres between two streets -- a dogleg through an offset junction, a
  // connector -- is driven in the lane of the street the car comes off, as Streets.search gives it
  // that street's width and lanes: read off the link itself, its lane was the cross street's, a
  // step sideways at each end of a 5 m piece, and the cars turned on the spot there.)
  // (Only a piece of a few metres, DRAWN_LINK_M: a 12 m piece after a corner is a street of its own,
  // measured 2026-12-18 -- borrowing the street before it put cars 2 m and more off its lanes.)
  const S = route.s, from = L < DRAWN_LINK_M ? (i > 0 ? i - 1 : S && S[i + 2] - S[i + 1] >= ROUTE_LINK_M ? i + 1 : -1) : -1;
  // (And where the link turns at both its ends -- a jog through an offset junction -- in single file,
  // no further from its middle than half its length: the street's kerb lane, 5.6 m out on a 4.7 m
  // link, folded back on itself round the two corners, two lanes side by side crossed each other's
  // lines, and the cars there stood backing and turning on the spot, measured 2026-12-18 at an
  // arterial's jog. Across it as drivers cut a jog: from its lane on the one street to its lane on
  // the next.)
  if (from >= 0) {
    const near = drawnSeg(route, from);
    if (!near) return (memo[i] = null);
    if (routeTurns(route, i) && routeTurns(route, i + 1)) {
      const l0 = near.lanes[0], most = Math.max(DRAWN_JOG_MIN_M, L / 2 - 0.3);
      return (memo[i] = { ...near, lanes: [Math.sign(l0) * Math.min(Math.abs(l0), most)], bike: null, park: null, bends: null });
    }
    return (memo[i] = near.bends ? { ...near, bends: null } : near);
  }
  const plan = lanePlan(route), ow = route.owLanes ? route.owLanes[i] : route.oneways?.[i];
  let seg = L >= 0.5 ? nav.segment(ax, az, bx, bz, { lanes: plan ? plan.n[i] || 1 : ow ? route.lanes?.[i] || 1 : Math.max(1, Math.floor((route.lanes?.[i] || 2) / 2)), twoWay: !ow }) : null;
  if (!seg && i > 0 && L < ROUTE_LINK_M) seg = drawnSeg(route, i - 1);
  return (memo[i] = seg);
}
//: How far the drawn lane nearest ``off`` on segment ``i`` of ``route`` bends from the segment's
//: own at ``t`` metres along it (the lines laid round an island, a nose): the stations' steps
//: (DrawnNav.segment ``bends``) read between, faded to nothing over the segment's last few metres
//: either end (where its corners take over). 0 where it does not bend, or ``off`` is no drawn lane.
export function drawnBend(route, i, t, off) {
  const seg = drawnSeg(route, i), B = seg?.bends;
  if (!B) return 0;
  let j = 0, bd = Infinity;
  for (let k = 0; k < seg.lanes.length; k += 1) { const g = Math.abs(seg.lanes[k] - off); if (g < bd) { bd = g; j = k; } }
  if (bd > 1.2) return 0;
  let v;
  if (t <= B[0][0]) v = B[0][1][j];
  else if (t >= B[B.length - 1][0]) v = B[B.length - 1][1][j];
  else { let k = 1; while (k < B.length - 1 && B[k][0] < t) k += 1; const [t0, a] = B[k - 1], [t1, b] = B[k], u = (t - t0) / Math.max(1e-6, t1 - t0); v = a[j] + (b[j] - a[j]) * u; }
  const F = DRAWN_BEND_FADE_M, fade = Math.max(0, Math.min(1, t / F, (seg.len - t) / F));
  return (v || 0) * fade;
}
const DRAWN_BEND_FADE_M = 6, DRAWN_LINK_M = 8, DRAWN_JOG_MIN_M = 1.2, DRAWN_RETRY_MS = 15000;
const drawnClock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
//: Whether ``route`` turns at vertex ``v`` by more than TURN_MIN_DEG.
function routeTurns(route, v) {
  const P = route.pts;
  if (!(v > 0 && v < P.length - 1)) return false;
  const ax = P[v][0] - P[v - 1][0], az = P[v][1] - P[v - 1][1], bx = P[v + 1][0] - P[v][0], bz = P[v + 1][1] - P[v][1];
  return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) > (TURN_MIN_DEG * Math.PI) / 180;
}
//: Whether segments ``a`` and ``b`` of ``route`` are drawn the same (their lanes, bike lane and
//: parking lane within 2 cm): no step between them to taper over.
export function drawnSame(route, a, b) {
  const p = drawnSeg(route, a), q = drawnSeg(route, b);
  if (p === q) return true;
  if (!p || !q || p.lanes.length !== q.lanes.length || (p.bike === null) !== (q.bike === null) || (p.park === null) !== (q.park === null)) return false;
  for (let j = 0; j < p.lanes.length; j += 1) if (Math.abs(p.lanes[j] - q.lanes[j]) > 0.02) return false;
  return (p.bike === null || Math.abs(p.bike - q.bike) <= 0.02) && (p.park === null || Math.abs(p.park - q.park) <= 0.02);
}
//: Lane ``k`` of a stretch as drawn (``dseg``), kept clear of the cars parked along its kerb: no
//: nearer the kerb drawn than LANE_PARKED_M where cars park on that side (the parking band drawn,
//: or the map's parking, as LANE has it), the lanes moved in together and none over the middle by
//: less than LANE_MIN_PARKED_M. The paint's lane middle there was 2.3 m from the kerb on some
//: streets -- a car in it went into the doors of the cars parked beside it, swung out a metre
//: round each, and stood "making room" for the ones coming the other way: 2026-12-18, docs/137a.
export function drawnLane(dseg, k, cls = null, park = null) {
  const lane = dseg.lanes[k];
  const parked = dseg.park !== null && dseg.park !== undefined ? true : park === true || (park === null && cls === "residential");
  if (!parked || !Number.isFinite(dseg.kerb)) return lane;
  const over = dseg.lanes[0] - (dseg.kerb - LANE_PARKED_M);
  if (!(over > 0)) return lane;
  return Math.max(lane - over, (dseg.div || 0) + LANE_MIN_PARKED_M + (dseg.lanes.length - 1 - k) * LANE_SPACING_MIN_M);
}
export function LANE(half, cls = null, park = null) {
  // (Into or out of a stall off a lane, docs/135c: the route is the car's own line there.)
  if (cls === "stall") return 0;
  const parked = park === true || (park === null && cls === "residential");
  return parked ? Math.max(LANE_MIN_PARKED_M, half - LANE_PARKED_M) : Math.max(LANE_MIN_M, half - 1.8);
}
//: The lane a car keeps for the turn ahead (rules of the road: a left turn is made from the
//: leftmost lane, a right from the kerb lane). A street's lanes each way are its lanes (one-way)
//: or half of them; within TURN_LOOK_M of a turn of more than TURN_MIN_DEG a car is in the lane
//: for it, and it changes lanes at the block's start, never in the junction. Cars all drove in
//: the kerb lane: on Lombard a car turned left across two lanes from the far right (2026-11-11).
//: On a one-way street of a single lane with cars parked along it, the middle is nobody else's: the lane comes in as far
//: as that to be clear of them. Held 1.15 m right of the middle as on a two-way street, Moulton Street (6.4 m) was
//: driven through its parked cars (docs/172).
function oneWayClear(half, cls, park, i, route, lane) {
  if (!route || cls === "stall" || !(park === true || (park === null && cls === "residential"))) return lane;
  if (!(route.owLanes ? route.owLanes[i] : route.oneways?.[i]) || (route.twins?.[i] ?? null) !== null || (route.lanes?.[i] ?? 1) > 1) return lane;
  return Math.min(lane, Math.max(0, half - LANE_PARKED_M));
}
export const TURN_LOOK_M = 90, TURN_MIN_DEG = 35;
//: A one-way run shorter than this beside a two-way street keeps that street's lanes (lanePlan).
export const ONEWAY_STUB_M = 45;
//: A stretch of a route shorter than this takes its width, class and lanes from the street before it.
export const ROUTE_LINK_M = 14;
export function lanePlan(route) {
  if (route.plan !== undefined) return route.plan;
  const { pts, s } = route;
  if (!route.lanes || pts.length < 3) return (route.plan = null);
  // A short one-way piece between two-way streets (a slip or a stub drawn through a junction) is
  // driven as the street it joins: its lanes spread over its whole width put the second lane
  // 5.6 m to the left for fifteen metres, in the way of what came the other way (Laguna at Bay,
  // 2 of 8 crashes there in three minutes, 2026-11-21).
  const ow = route.oneways.map(Boolean), last = ow.length - 1;
  for (let i = 0; i <= last; i += 1) {
    if (!ow[i]) continue;
    let j = i; while (j < last && ow[j + 1]) j += 1;
    if (s[j + 1] - s[i] < ONEWAY_STUB_M && ((i > 0 && !route.oneways[i - 1]) || (j < last && !route.oneways[j + 1]))) for (let k = i; k <= j; k += 1) ow[k] = false;
    i = j;
  }
  route.owLanes = ow;
  const n = route.lanes.map((l, i) => (ow[i] ? Math.max(1, l) : Math.max(1, Math.floor(l / 2))));
  // The turn at each vertex: -1 left, 1 right, 0 on.
  const turn = new Int8Array(pts.length), sin = Math.sin((TURN_MIN_DEG * Math.PI) / 180);
  for (let v = 1; v < pts.length - 1; v += 1) {
    const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    // The way's right is (-dz, dx): the next leg's share of it is the turn's side and size.
    const right = (bx * -az + bz * ax) / (la * lb), on = (ax * bx + az * bz) / (la * lb);
    if (Math.abs(right) > sin || on < 0) turn[v] = right >= 0 ? 1 : -1;
  }
  // With no turn close ahead, routes spread over the lanes (by where they come from and go to):
  // the cars not driven by the rules (further off) are not all in the kerb lane either.
  const ids = route.ids || [], spread = hash32("lanes", ids[0] ?? 0, ids[ids.length - 1] ?? 0);
  const k = n.map((lanes, i) => {
    if (lanes <= 1) return 0;
    for (let v = i + 1; v < pts.length - 1 && s[v] - s[i + 1] < TURN_LOOK_M; v += 1) if (turn[v]) return turn[v] < 0 ? lanes - 1 : 0;
    return spread % lanes;
  });
  return (route.plan = { n, k, turn });
}
//: Right of a street's middle by ``half``, a car's lane: the kerb lane, or the one the turn
//: ahead takes (``lanePlan``). For alongRoute's side: (half, cls, park, segment, route).
export function DRIVE_LANE(half, cls = null, park = null, i = 0, route = null) {
  // (As drawn: the plan's lane among the lanes painted -- docs/137a.)
  const dseg = route ? drawnSeg(route, i) : null;
  if (dseg) {
    const dplan = lanePlan(route), k = dplan ? Math.max(0, Math.min(dplan.k[i] || 0, dseg.lanes.length - 1)) : 0;
    return laneClearOfIslands(route, i, half, oneWayClear(half, cls, park, i, route, drawnLane(dseg, k, cls, park)));
  }
  const base = oneWayClear(half, cls, park, i, route, LANE(half, cls, park)), plan = route ? lanePlan(route) : null;
  if (!plan) return route ? laneClearOfIslands(route, i, half, base) : base;
  const n = plan.n[i] || 1, k = Math.min(plan.k[i] || 0, n - 1);
  if (n <= 1 || k === 0) return laneClearOfIslands(route, i, half, base);
  // The leftmost lane of a two-way street is beside the middle line; of a one-way, beside the
  // left kerb (clear of the cars parked there) -- or beside the gap to its other half (leftOf).
  const left = leftOf(half, cls, park, i, route);
  if (left >= base) return laneClearOfIslands(route, i, half, base);
  return laneClearOfIslands(route, i, half, base - ((base - left) * k) / (n - 1));
}
//: How far right of the way's line its leftmost lane is: 1.7 m on a two-way street (beside the
//: middle line); on a one-way, at the left kerb -- unless the line going the other way runs just
//: to its left (Streets.twinOf: a street drawn as two one-way lines), when each keeps its own
//: side of the gap between them, the two inner lanes 3.4 m apart as on a two-way street.
export function leftOf(half, cls, park, i, route) {
  let left;
  if (!(route.owLanes ? route.owLanes[i] : route.oneways?.[i])) left = 1.7;
  else {
    const kerb = -LANE(half, cls, park), twin = route.twins?.[i];
    left = twin === null || twin === undefined ? kerb : Math.max(kerb, 1.7 - twin / 2);
  }
  // And clear of a kerb island on the left (docs/98): the islands are where the city's kerbs put
  // them, and the lanes keep off them -- not the other way round.
  const isle = islandReach(route, i, half);
  return isle === null ? left : Math.max(left, isle + ISLAND_LANE_CLEAR_M);
}
//: The page's kerb islands (docs/98, module 15 KB_ISLANDS), for the lanes to keep clear of. A
//: car's middle keeps ISLAND_LANE_CLEAR_M from an island on its left; where the street is then too
//: narrow for its lanes they all keep to the kerb lane (laneOffset), as beside a twin's gap.
export const ISLAND_LANE_CLEAR_M = 1.3;
//: What a piece of street with an island built in its kerb lane costs a driver more, in seconds
//: (Streets.islandCost, docs/136a).
export const ISLAND_EDGE_COST_S = 90;
const ISLAND_LANE_CELL_M = 32;
let LANE_ISLANDS = null, LANE_ISLANDS_NUM = null, LANE_ISLANDS_GEN = 0;
const cellNum = (i, j) => (i + 32768) * 65536 + (j + 32768);
//: ``rings``: [[x, z]...] outlines in the city's x/z. Null or empty clears them.
export function setLaneIslands(rings) {
  LANE_ISLANDS_GEN += 1;
  if (!rings || !rings.length) { LANE_ISLANDS = null; LANE_ISLANDS_NUM = null; return 0; }
  const grid = new Map(), byNum = new Map(), C = ISLAND_LANE_CELL_M;
  let n = 0;
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    // Its edge every metre (a long side read along its length, not only at its corners).
    const pts = [];
    for (let k = 0; k < ring.length; k += 1) {
      const a = ring[k], b = ring[(k + 1) % ring.length], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let s = 0; s < m; s += 1) pts.push([a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m]);
    }
    const isle = { pts, id: n, ring };
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    for (let i = Math.floor(Math.min(...xs) / C); i <= Math.floor(Math.max(...xs) / C); i += 1)
      for (let j = Math.floor(Math.min(...zs) / C); j <= Math.floor(Math.max(...zs) / C); j += 1) {
        const key = `${i},${j}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(isle);
        // (And by a number, for islandAt asked many times a frame.)
        const nk = cellNum(i, j);
        if (!byNum.has(nk)) byNum.set(nk, []);
        byNum.get(nk).push(isle);
      }
    n += 1;
  }
  LANE_ISLANDS = n ? grid : null;
  LANE_ISLANDS_NUM = n ? byNum : null;
  return n;
}
//: How many metres of a line (from (x, z) along (ux, uz) for ``length`` m, read every metre from its
//: first half) are on an island: islandAt at each, the squares with no island passed over.
//: (Asked of every piece of street a route looks at, tens of thousands after a new window: 2026-12-22.)
function islandsBeside(x, z, ux, uz, length) {
  if (!LANE_ISLANDS_NUM) return 0;
  const C = ISLAND_LANE_CELL_M;
  let on = 0, ci = NaN, cj = NaN, some = false;
  for (let d = 0.5; d < length; d += 1) {
    const px = x + ux * d, pz = z + uz * d, i = Math.floor(px / C), j = Math.floor(pz / C);
    if (i !== ci || j !== cj) { ci = i; cj = j; some = LANE_ISLANDS_NUM.has(cellNum(i, j)); }
    if (some && islandAt(px, pz)) on += 1;
  }
  return on;
}
//: Whether (x, z) is on one of the kerb islands (inside its outline), and how many times they have
//: been set -- for a bus's body, which keeps off them (bus-path.mjs).
export function islandAt(x, z) {
  if (!LANE_ISLANDS_NUM) return false;
  const C = ISLAND_LANE_CELL_M, cell = LANE_ISLANDS_NUM.get(cellNum(Math.floor(x / C), Math.floor(z / C)));
  if (!cell) return false;
  for (const isle of cell) {
    const r = isle.ring;
    let bb = isle.box;
    if (!bb) { bb = isle.box = [Infinity, Infinity, -Infinity, -Infinity]; for (const [px, pz] of r) { bb[0] = Math.min(bb[0], px); bb[1] = Math.min(bb[1], pz); bb[2] = Math.max(bb[2], px); bb[3] = Math.max(bb[3], pz); } }
    if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}
export const laneIslandsGen = () => LANE_ISLANDS_GEN;
//: How far right of segment ``i``'s line (metres; negative: left of it) the islands lying along it
//: on its left reach, or null where none does. An island counts where it comes to within half a
//: metre right of the line along the segment (a median, a refuge at its middle); one wholly on the
//: right -- a slip lane's pork chop -- is passed on its left as before.
export function islandReach(route, i, half) {
  if (!LANE_ISLANDS || !route?.pts || i < 0 || i + 1 >= route.pts.length) return null;
  const memo = route._isles || (route._isles = []);
  if (memo[i] !== undefined) return memo[i];
  const [ax, az] = route.pts[i], [bx, bz] = route.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
  if (!(L > 0.5)) return (memo[i] = null);
  const ux = (bx - ax) / L, uz = (bz - az) / L, rx = -uz, rz = ux, reach = (half || 3) + 1, C = ISLAND_LANE_CELL_M;
  const seen = new Set();
  let out = null;
  for (let ci = Math.floor((Math.min(ax, bx) - reach) / C); ci <= Math.floor((Math.max(ax, bx) + reach) / C); ci += 1)
    for (let cj = Math.floor((Math.min(az, bz) - reach) / C); cj <= Math.floor((Math.max(az, bz) + reach) / C); cj += 1) {
      for (const isle of LANE_ISLANDS.get(`${ci},${cj}`) || []) {
        if (seen.has(isle.id)) continue;
        seen.add(isle.id);
        let lo = Infinity, hi = -Infinity;
        for (const [x, z] of isle.pts) {
          const along = (x - ax) * ux + (z - az) * uz, c = (x - ax) * rx + (z - az) * rz;
          if (along < 0 || along > L || Math.abs(c) > reach) continue;
          lo = Math.min(lo, c); hi = Math.max(hi, c);
        }
        if (lo === Infinity || lo > 0.5) continue;
        out = out === null ? hi : Math.max(out, hi);
      }
    }
  return (memo[i] = out);
}
//: The islands lying along segment ``i`` (docs/136a): each one's reach across the segment, as
//: [lo, hi] metres right of its line (negative: left), for every island within the street's half
//: of it -- on either side, or across the line. null where none is. (islandReach reads only the
//: ones on the left, for the leftmost lane; an island built over a street's line -- the bus island
//: at Chestnut and Fillmore, the nose at Bay -- stood in the kerb lane, and the cars drove through
//: it.)
export function islandSpans(route, i, half) {
  if (!LANE_ISLANDS || !route?.pts || i < 0 || i + 1 >= route.pts.length || globalThis.__kerbsideLanes1217 === false) return null;
  const memo = route._spans || (route._spans = []);
  if (memo[i] !== undefined) return memo[i];
  const [ax, az] = route.pts[i], [bx, bz] = route.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
  if (!(L > 0.5)) return (memo[i] = null);
  const ux = (bx - ax) / L, uz = (bz - az) / L, rx = -uz, rz = ux, reach = (half || 3) + 1, C = ISLAND_LANE_CELL_M;
  const seen = new Set(), out = [];
  for (let ci = Math.floor((Math.min(ax, bx) - reach) / C); ci <= Math.floor((Math.max(ax, bx) + reach) / C); ci += 1)
    for (let cj = Math.floor((Math.min(az, bz) - reach) / C); cj <= Math.floor((Math.max(az, bz) + reach) / C); cj += 1) {
      for (const isle of LANE_ISLANDS.get(`${ci},${cj}`) || []) {
        if (seen.has(isle.id)) continue;
        seen.add(isle.id);
        let lo = Infinity, hi = -Infinity;
        for (const [x, z] of isle.pts) {
          const along = (x - ax) * ux + (z - az) * uz, c = (x - ax) * rx + (z - az) * rz;
          if (along < 0 || along > L || Math.abs(c) > reach) continue;
          lo = Math.min(lo, c); hi = Math.max(hi, c);
        }
        if (lo !== Infinity) out.push([lo, hi]);
      }
    }
  return (memo[i] = out.length ? out : null);
}
//: A lane ``off`` metres right of segment ``i``'s line, moved clear of the islands along it
//: (islandSpans): its middle ISLAND_LANE_CLEAR_M off the island's kerb on the side with room -- the
//: nearer, within the street's half (a car's half width in from its edge), and on a two-way street
//: never over the middle line. Where neither side has room it is left as it is.
export function laneClearOfIslands(route, i, half, off) {
  const spans = islandSpans(route, i, half);
  if (!spans) return off;
  const clear = ISLAND_LANE_CLEAR_M, edge = Math.max(0.9, (half || 3) - 0.9);
  const twoWay = !(route.owLanes ? route.owLanes[i] : route.oneways?.[i]);
  for (const [lo, hi] of spans) {
    if (off <= lo - clear || off >= hi + clear) continue;
    const sides = [];
    if (hi + clear <= edge) sides.push(hi + clear);
    if (lo - clear >= (twoWay ? 0.9 : -edge)) sides.push(lo - clear);
    if (!sides.length) continue;
    off = sides.sort((p, q) => Math.abs(p - off) - Math.abs(q - off))[0];
  }
  return off;
}
//: Lane ``j`` of segment ``i`` (0 the kerb lane, n - 1 the leftmost), as metres right of the
//: street's middle: the driving lanes only -- never the parking lane at the kerb (LANE keeps
//: the kerb lane clear of the cars parked there; PARK_LANE in fleet.mjs is where they stand).
export function laneOffset(half, cls, park, i, route, j) {
  // (As drawn: lane j of the lanes painted -- docs/137a.)
  const dseg = route ? drawnSeg(route, i) : null;
  if (dseg) return laneClearOfIslands(route, i, half, oneWayClear(half, cls, park, i, route, drawnLane(dseg, Math.max(0, Math.min(dseg.lanes.length - 1, Math.round(j))), cls, park)));
  const base = oneWayClear(half, cls, park, i, route, LANE(half, cls, park)), n = laneCount(route, i);
  const k = Math.max(0, Math.min(n - 1, Math.round(j)));
  // (Each clear of the islands built along it: laneClearOfIslands, docs/136a.)
  if (n <= 1 || k === 0) return laneClearOfIslands(route, i, half, base);
  const left = leftOf(half, cls, park, i, route);
  // (A street too narrow for its lanes beside its other half: all in the kerb lane.)
  if (left >= base) return laneClearOfIslands(route, i, half, base);
  return laneClearOfIslands(route, i, half, base - ((base - left) * k) / (n - 1));
}
//: How many lanes segment ``i`` has the way the route goes (1 where not known).
export function laneCount(route, i) {
  // (As drawn: as many as are painted this way -- docs/137a.)
  const dseg = route ? drawnSeg(route, i) : null;
  if (dseg) return dseg.lanes.length;
  const plan = route ? lanePlan(route) : null;
  const n = plan ? Math.max(1, plan.n[i] || 1) : 1;
  if (n <= 1) return n;
  // (No more lanes than there is room for a car in each, LANE_SPACING_MIN_M apart: where the
  // map's count left them under a car's width apart, two cars "in their lanes" were on top of each
  // other -- 7% of the samples on the real streets without the page's fit, docs/128.)
  const memo = route._fits || (route._fits = []);
  if (memo[i] !== undefined) return memo[i];
  const half = route.halves?.[i] ?? 0, cls = route.classes?.[i], park = route.parks?.[i] ?? null;
  const span = LANE(half, cls, park) - leftOf(half, cls, park, i, route);
  return (memo[i] = Math.max(1, Math.min(n, 1 + Math.floor(Math.max(0, span) / LANE_SPACING_MIN_M + 1e-9))));
}
export const LANE_SPACING_MIN_M = 2.5;
//: The next turn on ``route`` after segment ``i``: its side (-1 left, 1 right), how far ahead
//: (m, from the segment's end) and how many junctions (blocks) come before it -- 0 when it is
//: at the end of this block. null when the route goes straight on to its end.
export function turnAhead(route, i, isJunction = null) {
  const plan = route ? lanePlan(route) : null;
  if (!plan) return null;
  const { pts, s, ids } = route;
  let blocks = 0;
  for (let v = i + 1; v < pts.length - 1; v += 1) {
    // (A bend where no street meets is no turn: only a junction's.)
    if (plan.turn[v] && (!isJunction || isJunction(ids?.[v] ?? -1))) return { side: plan.turn[v], dist: s[v] - s[i + 1], blocks, vertex: v };
    if (!isJunction || isJunction(ids?.[v] ?? -1)) blocks += 1;
  }
  return null;
}
//: The lane a car takes (``n`` lanes, now in ``cur``): the turn lane, on the block it turns at
//: (or within TURN_LOOK_M of the turn); otherwise the least crowded, leaning towards the lane of
//: the turn to come by WEIGHT x lanes away / (blocks until the turn + 1), and keeping to the
//: lane it is in unless another is clearly better. ``crowd[j]``: the cars in lane j ahead on
//: this block (a lane that is held up -- a bus at its stop -- counts heavy).
export const LANE_CHOICE = { weight: 1.5, stick: 0.75 };
//: (docs/128) ``allowed``: the lanes that may make the move at the end of this block -- the map's
//: marked lanes for it (turnLanesAt), several where several turn together -- of which the car
//: keeps the one it is in, else takes the least crowded, nearest first. ``need``: how far before
//: a turn a car must be making for its lane (pickLane: a lane change's length for each lane to
//: cross, and the solid line before the junction), TURN_LOOK_M where not said.
export function chooseLane({ n, cur = 0, turn = null, crowd = [], allowed = null, need = TURN_LOOK_M }, C = LANE_CHOICE) {
  if (n <= 1) return 0;
  const lawful = Array.isArray(allowed) ? allowed.filter((j) => j >= 0 && j < n) : null;
  if (lawful && lawful.length && lawful.length < n) {
    let best = null, cost = Infinity;
    for (const j of lawful) {
      const c = (crowd[j] || 0) + 0.01 * Math.abs(j - cur) - (j === cur ? C.stick : 0);
      if (c < cost - 1e-9) { cost = c; best = j; }
    }
    return best;
  }
  const want = turn ? (turn.side < 0 ? n - 1 : 0) : null;
  if (turn && (turn.blocks === 0 || turn.dist < need)) return want;
  let best = Math.min(cur, n - 1), cost = Infinity;
  for (let j = 0; j < n; j += 1) {
    let c = crowd[j] || 0;
    if (want !== null) c += (C.weight * Math.abs(j - want)) / (turn.blocks + 1);
    if (j === cur) c -= C.stick;
    if (c < cost - 1e-9) { cost = c; best = j; }
  }
  return best;
}
//: The lanes the map marks (OpenStreetMap turn:lanes, left to right: "left|through|through;right")
//: for a move -- "left", "right" or "through" -- at the end of segment ``i`` of ``route``, as this
//: file counts lanes (0 the kerb lane), or null where the street has no marks, the marks are for
//: another count of lanes than the car has, or none is marked for the move (then the law's lane:
//: the kerb lane for a right turn, the leftmost for a left, CVC 22100). An unmarked lane ("",
//: "none") and a merging one are through lanes.
const TURN_MARK = { left: /^(left|slight_left|sharp_left|reverse)$/, right: /^(right|slight_right|sharp_right)$/, through: /^(through|none|merge_to_left|merge_to_right|slide_left|slide_right|)$/ };
export function parseTurnLanes(tag) {
  if (typeof tag !== "string" || !tag.includes("|") && !/[a-z]/.test(tag)) return null;
  return tag.split("|").map((p) => p.split(";").map((t) => t.trim()));
}
export function turnLanesAt(route, i, move) {
  const marks = parseTurnLanes(route?.turns?.[i]);
  if (!marks || !TURN_MARK[move]) return null;
  const n = laneCount(route, i);
  if (marks.length !== n) return null;
  const out = [];
  marks.forEach((tokens, idx) => { if (tokens.some((t) => TURN_MARK[move].test(t))) out.push(n - 1 - idx); });
  return out.length ? out.sort((a, b) => a - b) : null;
}
//: The move a route makes at the first junction after segment ``i`` (``isJunction``: node id ->
//: whether it is one): {v (its first vertex), side (-1 left, 1 right, 0 through), dist (from the
//: segment's end, m)}, or null where none comes before the end. A junction drawn as several
//: nodes is one: its turn is wherever in it the way bends.
export function moveAhead(route, i, isJunction) {
  const plan = route ? lanePlan(route) : null;
  if (!plan) return null;
  const { pts, s, ids } = route;
  for (let v = i + 1; v < pts.length - 1; v += 1) {
    if (!isJunction(ids?.[v] ?? -1)) { if (plan.turn[v]) return null; continue; }
    let side = 0, at = v;
    for (let k = v; k < pts.length - 1 && s[k] - s[v] <= JUNCTION_SPAN_M; k += 1) if (plan.turn[k] && (k === v || isJunction(ids?.[k] ?? -1))) { side = plan.turn[k]; at = k; break; }
    return { v, side, at, dist: s[v] - s[i + 1] };
  }
  return null;
}
//: The lane a car is in on segment ``v`` after the vertex ``v`` between it and the segment before,
//: from ``lane`` there (docs/128; CVC 22100): a right turn into the kerb lane, a left into the
//: leftmost -- the second of two turning together into the second, and so on -- and straight on in
//: the same lane counted from the kerb (as many as there are).
export function laneInto(route, v, lane) {
  const plan = route ? lanePlan(route) : null;
  const nIn = laneCount(route, v - 1), nOut = laneCount(route, v), j = Math.max(0, Math.min(nIn - 1, lane));
  const side = plan?.turn?.[v] || 0;
  if (side < 0) return Math.max(0, nOut - 1 - (nIn - 1 - j));
  if (side > 0) return Math.min(j, nOut - 1);
  // (On: the leftmost lane of several stays the leftmost where lanes are added or dropped -- the
  // way out of a left turn through a junction's short links into a wider street -- and any other
  // keeps its place from the kerb.)
  return nIn > 1 && j === nIn - 1 ? nOut - 1 : Math.min(j, nOut - 1);
}
//: A bike's line: in the bike lane where the street has one (beside the kerb, or outside the
//: parked cars), at the kerb's edge of the traffic lane where it is shared.
//: Never left of the traffic lane's own line nor past the kerb (2026-12-14, the owner saw one "in
//: the exact middle of the road"): beside parked cars on a street 6.8 m wide the shared line came
//: out at -0.3 m, on the middle line, and at 0 on a 7.4 m one; nothing held it to its side.
export function BIKE_LANE(half, cls = null, park = null, i = 0, route = null) {
  // (One line along a stretch of the same street: docs/134.)
  if (route?.pts && globalThis.__kerbsideBikeStretch1216 !== false) { const line = bikeStretch(route)[i]; if (Number.isFinite(line)) return line; }
  return bikeLineRaw(half, cls, park, i, route);
}
//: A bike's line along each segment of ``route``, held the same along a stretch of one street (the
//: owner, 2026-12-16: "bikes should travel in straight lines -- I saw one going diagonally across
//: the lane"). Its line was the segment's own, and a street's segments do not all say the same of
//: their parking (one says parked, the next nothing): the line stepped 2.6 m between two of them,
//: tapered over 20 m and more -- a long slant across the lane, mid-block. Now a stretch -- the same
//: class, width and bike lane, no corner -- keeps the line of its longest segment; it changes only
//: where the street does, and there as a short move over (``BIKE_STEP``).
export const BIKE_STEP = { per_m: 3, min_m: 3, max_m: 9 };
export function bikeStretch(route) {
  if (route._bikeLine && route._bikeLineN === route.pts.length && route._bikeLineGen === drawnNavGen()) return route._bikeLine;
  const n = Math.max(0, route.pts.length - 1), out = new Float32Array(n), H = route.halves || [], C = route.classes || [], Pk = route.parks || [], B = route.bikes || [], s = route.s;
  let a = 0;
  for (let i = 1; i <= n; i += 1) {
    const breaks = i === n || C[i] !== C[i - 1] || Math.abs((H[i] ?? 0) - (H[i - 1] ?? 0)) > 0.6 || (B[i] ?? null) !== (B[i - 1] ?? null) || vertexBend(route.pts, i) > LANE_TAPER.bend_rad
      // (As drawn: where the bike lane painted, or the lanes, change -- docs/137a.)
      || (drawnNav() !== null && !drawnSame(route, i - 1, i) && Math.abs(bikeLineRaw(H[i] ?? 3.5, C[i] ?? null, Pk[i] ?? null, i, route) - bikeLineRaw(H[i - 1] ?? 3.5, C[i - 1] ?? null, Pk[i - 1] ?? null, i - 1, route)) > 0.3);
    if (!breaks) continue;
    let best = a, bl = -1;
    for (let k = a; k < i; k += 1) { const L = s ? s[k + 1] - s[k] : 1; if (L > bl) { bl = L; best = k; } }
    const line = bikeLineRaw(H[best] ?? 3.5, C[best] ?? null, Pk[best] ?? null, best, route);
    for (let k = a; k < i; k += 1) out[k] = line;
    a = i;
  }
  route._bikeLineN = route.pts.length; route._bikeLineGen = drawnNavGen();
  return (route._bikeLine = out);
}
function bikeLineRaw(half, cls = null, park = null, i = 0, route = null) {
  // (As drawn: the middle of the bike lane painted; where none is, the kerb's side of the kerb
  // lane painted, never past its middle nor within 0.6 m of the kerb -- docs/137a.)
  const dseg = route ? drawnSeg(route, i) : null;
  if (dseg) {
    if (dseg.bike !== null && dseg.bike !== undefined) return dseg.bike;
    return Math.max(dseg.lanes[0], Math.min(dseg.lanes[0] + dseg.w / 2 - 0.75, dseg.kerb - 0.6));
  }
  const lane = route?.bikes?.[i];
  const parked = park === true || (park === null && cls === "residential");
  const raw = lane === "track" ? half - 0.75
    : lane === "lane" ? (parked ? half - LANE_PARKED_M + 0.2 - 0.9 : half - 0.95)
      : (parked ? half - LANE_PARKED_M + 0.2 - 0.6 : half - 1.1);
  // (Held only off the middle -- LANE_MIN_PARKED_M right of it, as a car's lane is at its
  // narrowest; a wider street keeps the line it had, out of the parked cars' doors.)
  return Math.max(raw, Math.min(LANE_MIN_PARKED_M, half - 0.6));
}
//: Where along ``route`` distance ``d`` is: the point, the heading (as a yaw: 0 faces -z), and
//: the point moved ``side`` metres to the right of the way (a lane, a pavement). Off the centre
//: line the corners are rounded: the offset turns with the way over a few metres either side of
//: each bend, so a walker on the pavement or a car in its lane goes round, never across in a jump.
// alongRoute's working points (one call at a time: the side functions never call it back).
const ON_AT = { x: 0, z: 0, yaw: 0, ux: 0, uz: 0 }, ON_P0 = { x: 0, z: 0, yaw: 0, ux: 0, uz: 0 }, ON_P2 = { x: 0, z: 0, yaw: 0, ux: 0, uz: 0 };
const routeSide = (route, side, i) => (typeof side === "function" ? side(route.halves?.[i] ?? 0, route.classes?.[i], route.parks?.[i], i, route) : side);
// Segment i of ``route`` (pts[i] to pts[i+1]) carried on past its ends, offset by ``off``, at dd: into ``out``.
function routeOn(pts, s, i, off, dd, out) {
  const pa = pts[i], pb = pts[i + 1], ax = pa[0], az = pa[1], bx = pb[0], bz = pb[1], len = s[i + 1] - s[i] || 1, t = (dd - s[i]) / len;
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  // Right of travel, with x to the right and z towards the viewer: (-dz, dx).
  out.x = ax + (bx - ax) * t - dz * off; out.z = az + (bz - az) * t + dx * off; out.yaw = Math.atan2(-dx, -dz); out.ux = dx; out.uz = dz;
  return out;
}
//: The straight a vehicle needs either side of a corner to turn through it (m), for a lane-side
//: function's ``lead``: a car's, and a bus's or a lorry's (longer than LONG_VEHICLE_M).
export const TURN_LEAD = { car: 4.5, long: 6.5 }, LONG_VEHICLE_M = 7;
//: A drive's path doubling back (more than ROUTE_JOG_RAD) onto a piece shorter than ROUTE_JOG_M
//: is a jog in the map's nodes, not a turn: Streets.route leaves it out.
// (2.2 rad since 12-13: a 143 degree turn beside a 1.5 m piece -- a kink through a junction at Lombard -- was under 2.6 and driven as laid, a pivot.)
export const ROUTE_JOG_M = 4, ROUTE_JOG_RAD = 2.2;
//: Two turns with a piece shorter than this between them are judged as one (a U-turn made of two).
export const U_PIECE_M = 9;
//: A cyclist's way (Streets.search "bike"): lawful as a car's (one-ways one way, a car's turns),
//: but weighed for a rider -- each block its length at ``speed_ms`` times: ``track`` on a
//: separated track, ``lane`` in a painted lane, ``quiet`` on a street with neither, ``wide`` on
//: one of four lanes and more, ``busy`` on an arterial with no lane of its own (2.4: a way round
//: by a lane up to twice as long is taken instead), ``freeway`` never unless nothing else goes.
export const BIKE_ROUTE = { speed_ms: 4.8, track: 0.6, lane: 0.7, quiet: 1, wide: 1.7, busy: 2.4, freeway: 12 };
export const turnLead = (length) => (length > LONG_VEHICLE_M ? TURN_LEAD.long : TURN_LEAD.car);
export function alongRoute(route, d, side = 0) {
  const pts = route.pts, s = route.s;
  if (pts.length === 1) return { x: pts[0][0], z: pts[0][1], yaw: 0, half: 0 };
  d = Math.max(0, Math.min(route.length, d));
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= d) lo = m; else hi = m; }
  const fn = typeof side === "function";
  // (Through a jog -- a link of a few metres between two turns the opposite ways: one S from its
  // lane on the street before to its lane on the street after, drawn map on: docs/137a.)
  if (fn && DRAWN_NAV_MAP && globalThis.__kerbsideDrawnNav1218 !== false) {
    const J = jogsOf(route);
    for (let k = 0; k < J.length; k += 1) if (d >= J[k].d0 && d <= J[k].d1) return jogOn(route, side, J[k], d, lo);
  }
  // (A vehicle's lane moved over where the street's width or lanes change at a point that is no
  // turn -- a wider block, a lane more or less -- is drifted over on a taper (laneTaper), not
  // stepped across in the metre or two its pieces either side give: 2 m sideways in 3 m,
  // docs/128.)
  const veh = fn && (side.lead > 0 || side.taper) && LANE_TAPER.on;
  const half = route.halves?.[lo] ?? 0;
  let off = veh ? laneTaper(route, side, lo, d) : routeSide(route, side, lo);
  // (A vehicle's lane where the paint bends along the segment -- round an island, to a nose: docs/137a.)
  if (fn && DRAWN_NAV_MAP) off += drawnBend(route, lo, d - s[lo], off);
  const at = routeOn(pts, s, lo, off, d, ON_AT);
  let x = at.x, z = at.z, yaw = at.yaw;
  if (off !== 0 || fn) {
    // The bend nearer d: at the segment's start (lo) or its end (hi), if that is a bend.
    const v = d - s[lo] < s[hi] - d ? lo : hi;
    if (v > 0 && v < s.length - 1) {
      const a = v - 1, b = v;
      let oa = routeSide(route, side, a), ob = routeSide(route, side, b);
      let reach = Math.max(Math.abs(oa), Math.abs(ob)) + 1;
      // A vehicle (``side.lead``: the length of straight it needs either side of a corner, by
      // its size -- TURN_LEAD) begins its turn before the junction, not in the middle of it,
      // as far back as its turn's plan says (planTurn: the radius its lane's gap to the inside
      // kerb allows, tried with its body against both streets' kerbs and replanned if it would
      // go over one).
      const lead = fn ? side.lead || 0 : 0;
      if (lead > 0) {
        const planned = planTurn(route, v, oa, ob, side.bodyLength || (lead > TURN_LEAD.car ? 12 : 4.5), side.bodyWidth || TURN_PLAN.width);
        if (planned > 0) reach = planned;
        else {
          const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
          const cross = ax * bz - az * bx, ang = Math.abs(Math.atan2(cross, ax * bx + az * bz));
          if (ang > 0.35) {
            const o = (oa + ob) / 2, k = Math.min(1, ang / 1.2);
            reach = Math.max(reach, cross * o > 0 ? lead * k + Math.abs(o) : lead * 1.5 * k - Math.abs(o));
          }
        }
      }
      const r = Math.min(reach, (s[v] - s[v - 1]) / 2, (s[v + 1] - s[v]) / 2);
      if (r > 0 && Math.abs(d - s[v]) < r) {
        if (veh) { oa = laneTaper(route, side, v - 1, s[v] - r); ob = laneTaper(route, side, v, s[v] + r); }
        const c = cornerOn(pts, s, v, oa, ob, r, d, ON_CORNER);
        x = c.x; z = c.z; yaw = c.yaw;
      }
    }
  }
  return { x, z, yaw, half, cls: route.classes?.[lo] };
}
const ON_CORNER = { x: 0, z: 0, yaw: 0 };
//: A jog (docs/137a): a link shorter than DRAWN_LINK_M between two turns of more than TURN_MIN_DEG
//: the opposite ways, driven as one S over JOG_REACH_M either side of it. Read as pieces, the
//: lanes of a street whose kerb lane is further out than the link is long went backwards along the
//: link and round again: a 4.7 m jog on an arterial, its kerb lane 5.6 m out, and the cars there
//: backed and turned on the spot (2026-12-18).
export const JOG_REACH_M = 6;
function jogsOf(route) {
  if (route._jogs && route._jogsPts === route.pts) return route._jogs;
  const out = [], P = route.pts, S = route.s, sin = Math.sin((TURN_MIN_DEG * Math.PI) / 180);
  const turnSin = (v) => { const ax = P[v][0] - P[v - 1][0], az = P[v][1] - P[v - 1][1], bx = P[v + 1][0] - P[v][0], bz = P[v + 1][1] - P[v][1]; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; return (ax * bz - az * bx) / (la * lb); };
  for (let v = 1; v + 2 < P.length; v += 1) {
    if (!(S[v + 1] - S[v] < DRAWN_LINK_M) || route.classes?.[v] === "stall") continue;
    const a = turnSin(v), b = turnSin(v + 1);
    if (!(Math.abs(a) > sin && Math.abs(b) > sin && a * b < 0)) continue;
    const R = Math.min(JOG_REACH_M, S[v] - S[v - 1] - 1, S[v + 2] - S[v + 1] - 1);
    if (R < 2 || (out.length && S[v] - R < out[out.length - 1].d1)) continue;
    out.push({ v, d0: S[v] - R, d1: S[v + 1] + R });
  }
  route._jogsPts = route.pts;
  return (route._jogs = out);
}
const JOG_A = { x: 0, z: 0, yaw: 0 }, JOG_B = { x: 0, z: 0, yaw: 0 };
function jogOn(route, side, J, d, lo) {
  const P = route.pts, S = route.s, v = J.v;
  const a = routeOn(P, S, v - 1, routeSide(route, side, v - 1), J.d0, JOG_A), b = routeOn(P, S, v + 1, routeSide(route, side, v + 1), J.d1, JOG_B);
  const D = Math.hypot(b.x - a.x, b.z - a.z), t = (d - J.d0) / (J.d1 - J.d0 || 1), t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const g00 = 6 * t2 - 6 * t, g10 = 3 * t2 - 4 * t + 1, g01 = -6 * t2 + 6 * t, g11 = 3 * t2 - 2 * t;
  const x = h00 * a.x + h10 * D * a.ux + h01 * b.x + h11 * D * b.ux, z = h00 * a.z + h10 * D * a.uz + h01 * b.z + h11 * D * b.uz;
  const vx = g00 * a.x + g10 * D * a.ux + g01 * b.x + g11 * D * b.ux, vz = g00 * a.z + g10 * D * a.uz + g01 * b.z + g11 * D * b.uz;
  return { x, z, yaw: Math.atan2(-vx, -vz), half: route.halves?.[lo] ?? 0, cls: route.classes?.[lo] };
}
//: The taper a vehicle's lane is drifted over where it moves across at a vertex that is no turn
//: (a bend under ``bend_rad``): ``per_m`` metres along for each metre across, ``min_m`` to
//: ``max_m`` (MUTCD's shift taper at 25 mph is about ten to one: docs/128).
export const LANE_TAPER = { on: true, per_m: 8, min_m: 4, max_m: 40, bend_rad: 0.35 };
const vertexBend = (pts, v) => {
  const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
  return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
};
//: A vehicle's offset (side function ``side``) at ``d`` on segment ``lo``: its segment's, eased
//: over the tapers of the gentle vertices within reach either side.
export function laneTaper(route, side, lo, d) {
  const pts = route.pts, s = route.s, T = LANE_TAPER, far = T.max_m / 2;
  let off = routeSide(route, side, lo);
  const tk = taperKinds(route), reach = route._tkR, known = Boolean(side.stepsAt || side.taper || side.pure);
  for (let v = lo; v >= 1 && d - s[v] < far; v -= 1) if (tk[v] && (!known || d - s[v] < reach[v] || (side.stepsAt && side.stepsAt(v, route)))) off += taperAt(route, side, v, d);
  for (let v = lo + 1; v < pts.length - 1 && s[v] - d < far; v += 1) if (tk[v] && (!known || s[v] - d < reach[v] || (side.stepsAt && side.stepsAt(v, route)))) off += taperAt(route, side, v, d);
  return off;
}
// What the taper at vertex v adds at d to the offset of the segment d is on.
// (Each vertex of a route, once: 0 a bend -- or an end -- no taper is laid at; 1 a gentle vertex
// with the same street either side (width, class, parking, lanes, one-way, twin, bike lane, island),
// where only a side function that changes lane there (``side.stepsAt``) can step; 2 a gentle
// vertex where the street changes. And (``route._tkR``) how far either side of it its taper can
// reach: half the taper of the largest step any lane, the bike line or the kerb takes there --
// in the same lane or the lane it leads into (laneInto). Without them every car's every
// alongRoute weighed each vertex 20 m either side through its side function twice: the City's
// traffic ran 2.8 times slower, docs/128.)
export function taperKinds(route) {
  const tkGen = `${LANE_ISLANDS_GEN}:${drawnNavGen()}`;
  if (route._tk && route._tkGen === tkGen) return route._tk;
  const pts = route.pts, n = pts.length, out = new Uint8Array(n), reach = new Float32Array(n), T = LANE_TAPER;
  const H = route.halves || [], C = route.classes || [], Pk = route.parks || [], O = route.owLanes || route.oneways || [], Tw = route.twins || [], B = route.bikes || [];
  for (let v = 1; v < n - 1; v += 1) {
    if (vertexBend(pts, v) > T.bend_rad) continue;
    const a = v - 1, b = v;
    const same = Math.abs((H[a] ?? 0) - (H[b] ?? 0)) < 0.005 && C[a] === C[b] && (Pk[a] ?? null) === (Pk[b] ?? null) && Boolean(O[a]) === Boolean(O[b]) && (Tw[a] ?? null) === (Tw[b] ?? null) && (B[a] ?? null) === (B[b] ?? null)
      && laneCount(route, a) === laneCount(route, b) && islandReach(route, a, H[a]) === islandReach(route, b, H[b])
      // (A lane moved clear of an island on either piece: tapered, as any other step -- docs/136a.)
      && !islandSpans(route, a, H[a]) && !islandSpans(route, b, H[b])
      // (And drawn the same either side: docs/137a.)
      && drawnSame(route, a, b);
    out[v] = same ? 1 : 2;
    if (same) continue;
    const ha = H[a] ?? 0, hb = H[b] ?? 0, ca = C[a], cb = C[b], pa = Pk[a] ?? null, pb = Pk[b] ?? null;
    let step = Math.max(Math.abs(hb - ha), Math.abs(LANE(hb, cb, pb) - LANE(ha, ca, pa)), Math.abs(BIKE_LANE(hb, cb, pb, b, route) - BIKE_LANE(ha, ca, pa, a, route)));
    for (let j = 0, m = Math.max(laneCount(route, a), laneCount(route, b)); j < m; j += 1) {
      const oa = laneOffset(ha, ca, pa, a, route, j);
      step = Math.max(step, Math.abs(laneOffset(hb, cb, pb, b, route, j) - oa), Math.abs(laneOffset(hb, cb, pb, b, route, laneInto(route, v, j)) - oa));
    }
    reach[v] = step < 0.02 ? 0 : Math.max(T.min_m, Math.min(T.max_m, step * T.per_m)) / 2 + 0.01;
  }
  route._tkGen = tkGen; route._tkR = reach;
  return (route._tk = out);
}
function taperAt(route, side, v, d) {
  const pts = route.pts, s = route.s, T = LANE_TAPER;
  if (v < 1 || v >= pts.length - 1) return 0;
  const kind = taperKinds(route)[v];
  if (kind === 0 || (kind === 1 && (side.stepsAt ? !side.stepsAt(v, route) : side.taper || side.pure))) return 0;
  const step = routeSide(route, side, v) - routeSide(route, side, v - 1);
  if (Math.abs(step) < 0.02) return 0;
  const L = side.bike ? Math.max(BIKE_STEP.min_m, Math.min(BIKE_STEP.max_m, Math.abs(step) * BIKE_STEP.per_m)) : Math.max(T.min_m, Math.min(T.max_m, Math.abs(step) * T.per_m)), u = Math.max(0, Math.min(1, (d - s[v]) / L + 0.5));
  return step * (u * u * (3 - 2 * u) - (s[v] <= d ? 1 : 0));
}
//: The point ``d`` along a corner's curve at route vertex ``v`` (legs ``r``, lanes ``oa`` in and
//: ``ob`` out): a curve from r before the corner in the way-in's lane to r after it in the
//: way-out's, bent towards where the two lanes' lines meet -- inside the turn, never out across
//: it. (Blending the two lanes' lines carried past the corner swung a car turning right from a
//: lane far from the middle out to the left first, into the junction's other traffic: 2026-11-11.)
function cornerOn(pts, s, v, oa, ob, r, d, out) {
  const P0 = routeOn(pts, s, v - 1, oa, s[v] - r, ON_P0), P2 = routeOn(pts, s, v, ob, s[v] + r, ON_P2);
  const cr = P0.ux * P2.uz - P0.uz * P2.ux;
  let cx = (P0.x + P2.x) / 2, cz = (P0.z + P2.z) / 2;
  if (Math.abs(cr) > 0.15) {
    const t = ((P2.x - P0.x) * P2.uz - (P2.z - P0.z) * P2.ux) / cr;
    if (t > 0 && t < 2 * r + Math.max(Math.abs(oa), Math.abs(ob))) { cx = P0.x + P0.ux * t; cz = P0.z + P0.uz * t; }
  }
  const u = (d - (s[v] - r)) / (2 * r), m = 1 - u;
  out.x = m * m * P0.x + 2 * m * u * cx + u * u * P2.x; out.z = m * m * P0.z + 2 * m * u * cz + u * u * P2.z;
  const tx = 2 * m * (cx - P0.x) + 2 * u * (P2.x - cx), tz = 2 * m * (cz - P0.z) + 2 * u * (P2.z - cz);
  out.yaw = Math.hypot(tx, tz) > 1e-9 ? Math.atan2(-tx, -tz) : P0.yaw;
  return out;
}

//: How a vehicle's turns are planned (2026-11-25: a car turned over the kerb). The index: a car
//: holds a radius through a corner of the kerb's own radius (kerb_r) plus its lane's gap to the
//: inside kerb, so the sharpness of a turn goes with where it starts and how wide it is -- a turn
//: from a lane further from the kerb is wider and begins earlier, one hugging it is tighter and
//: begins late. The curve's legs follow from that radius and the angle. The planned path is then
//: driven in advance with the body (length x width, every ``step`` m): wherever a corner of it
//: would leave the two streets' carriageways (their kerbs, less ``margin``) the turn is replanned
//: with legs nearer and farther in turn (``tries``) until one clears; if none does, the one over
//: the kerb least. Plans are kept per corner and lane (``route.turnPlans``).
export const TURN_PLAN = { kerb_r: 3.0, margin: 0.15, step: 0.5, width: 1.9, min_leg: 1.5, shift_per_m: 1.5, tries: [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -3, 3, -4, 4] };
export const turnPlanStats = { planned: 0, clear: 0, replanned: 0, over: 0 };
//: The curve legs (m) planned for vertex ``v`` of ``route`` in lanes ``oa``/``ob``, or 0 where
//: there is nothing to plan (no bend, no widths).
export function planTurn(route, v, oa, ob, length = 4.5, width = TURN_PLAN.width) {
  const pts = route.pts, s = route.s, halves = route.halves;
  if (!halves || !(v > 0 && v < pts.length - 1)) return 0;
  const key = v * 1e6 + Math.round(oa * 4 + 400) * 1000 + Math.round(ob * 4 + 400) + (length > LONG_VEHICLE_M ? 0.5 : 0);
  // (Plans made before the kerbs as drawn were known are made again: setCarriageway.)
  if (route.turnPlansGen !== CARRIAGEWAY_GEN) { route.turnPlans = new Map(); route.turnPlansGen = CARRIAGEWAY_GEN; }
  const cache = route.turnPlans || (route.turnPlans = new Map());
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (cache.size > 2000) cache.clear();
  const legs = turnLegs(route, v, oa, ob, length, width);
  cache.set(key, legs);
  return legs;
}
//: The turn's index: legs for a corner turning ``ang`` (rad) with ``gap`` m from the lane to the
//: inside kerb -- the curve's middle lands where an arc of radius kerb_r + gap would.
export function turnIndexLegs(ang, gap, kerbR = TURN_PLAN.kerb_r) {
  const R = kerbR + Math.max(0, gap), h = Math.max(0.05, Math.min(Math.PI - 0.05, ang)) / 2;
  return (2 * R * (1 / Math.cos(h) - 1)) / Math.sin(h);
}
function turnLegs(route, v, oa, ob, length, width) {
  const pts = route.pts, s = route.s, halves = route.halves;
  const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
  const cross = ax * bz - az * bx, ang = Math.abs(Math.atan2(cross, ax * bx + az * bz));
  const ha = halves[v - 1] || 0, hb = halves[v] || 0;
  if (ang <= 0.35 || !(ha > 0) || !(hb > 0)) return 0;
  const sgn = cross > 0 ? 1 : -1;
  // The lane's gap to the inside kerb, on the way in and on the way out (the nearer).
  const gap = Math.min(ha - oa * sgn, hb - ob * sgn) - width / 2;
  const most = Math.min((s[v] - s[v - 1]) / 2, (s[v + 1] - s[v]) / 2);
  // (Where the lane moves across at the corner -- streets of different widths meeting at a
  // bend -- the curve needs room to make the move as well: shift_per_m metres of it per metre.)
  const shift = Math.abs(oa - ob) * TURN_PLAN.shift_per_m;
  // (No tighter than a car can steer: its middle round min_radius_m -- legs of 2 m round a right
  // angle are a 1.8 m radius, a turn on the spot: 2026-12-11.)
  const minLeg = Math.min(most, Math.max(TURN_PLAN.min_leg, turnIndexLegs(ang, TURN_BOX.min_radius_m - TURN_PLAN.kerb_r)));
  const ideal = Math.min(most, Math.max(minLeg, turnIndexLegs(ang, gap), shift));
  turnPlanStats.planned += 1;
  let best = ideal, bestOver = Infinity;
  const tryLegs = (r) => {
    if (r < minLeg - 1e-6 || r > most + 1e-6) return false;
    const over = turnOverKerb(route, v, oa, ob, r, length, width);
    if (over < bestOver - 1e-6) { bestOver = over; best = r; }
    return over === 0;
  };
  let done = false;
  for (let i = 0; i < TURN_PLAN.tries.length && !done; i += 1) done = tryLegs(ideal + TURN_PLAN.tries[i]);
  // Nothing near the index clears: every leg the corner has room for, nearest the index first.
  for (let k = 1; !done && k * TURN_PLAN.step <= most; k += 1) {
    const a = ideal + 4 + k * TURN_PLAN.step, b = ideal - 4 - k * TURN_PLAN.step;
    if (a > most && b < minLeg) break;
    done = tryLegs(a) || tryLegs(b);
  }
  if (bestOver === 0) { turnPlanStats[best === ideal ? "clear" : "replanned"] += 1; }
  else turnPlanStats.over += 1;
  return best;
}
// How far a carriageway point is outside the streets the corner joins: segment i's ribbon
// (its half width, less the margin), carried past its ends by ``ext`` metres.
function outsideRibbon(pts, halves, i, x, z, ext) {
  const p = pts[i], q = pts[i + 1], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
  const a = (x - p[0]) * ux + (z - p[1]) * uz, c = Math.abs(-(x - p[0]) * uz + (z - p[1]) * ux);
  const beyond = a < -ext ? -ext - a : a > L + ext ? a - L - ext : 0;
  return Math.max(beyond, c - ((halves[i] || 0) - TURN_PLAN.margin));
}
//: How far (m, summed over the body's corners) the vehicle's body goes over a kerb driving the
//: corner at ``v`` on legs ``r``: 0 when it keeps to the carriageway all the way round.
export function turnOverKerb(route, v, oa, ob, r, length = 4.5, width = TURN_PLAN.width) {
  const pts = route.pts, s = route.s, halves = route.halves;
  const segs = [v - 2, v - 1, v, v + 1].filter((i) => i >= 0 && i < pts.length - 1);
  const ext = Math.max(halves[v - 1] || 0, halves[v] || 0) + 1;
  // Only what the turn adds: a body corner already outside on the straight lane line (a lane
  // drawn too near the kerb) is not counted against the curve.
  // (And off the carriageway as the page draws it, where it is known: the map's street lines and
  // the measured kerbs the page draws can be a metre or two apart -- setCarriageway.)
  const outside = (x, z) => { let best = Infinity; for (const i of segs) best = Math.min(best, outsideRibbon(pts, halves, i, x, z, ext)); best = Math.max(0, best); return CARRIAGEWAY && CARRIAGEWAY(x, z) === false ? Math.max(best, TURN_BOX.off_m) : best; };
  const fl = length / 2, fw = width / 2, at = { x: 0, z: 0, yaw: 0 };
  let over = 0;
  for (let d = s[v] - r; d <= s[v] + r + 1e-6; d += TURN_PLAN.step) {
    const c = cornerOn(pts, s, v, oa, ob, r, d, at), fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = -fz, rz = fx;
    for (const [f, w] of [[fl, fw], [fl, -fw], [-fl, fw], [-fl, -fw], [0, fw], [0, -fw]]) {
      const px = c.x + fx * f + rx * w, pz = c.z + fz * f + rz * w;
      const o = outside(px, pz);
      if (o > 0) {
        // Against the same corner of the body on the straight lane line here.
        const st = d < s[v] ? routeOn(pts, s, v - 1, oa, d, ON_P0) : routeOn(pts, s, v, ob, d, ON_P2);
        const sx = -Math.sin(st.yaw), sz = -Math.cos(st.yaw);
        const base = outside(st.x + sx * f - sz * w, st.z + sz * f + sx * w);
        if (o > base + 0.05) over += o - base;
      }
    }
  }
  return +over.toFixed(3);
}

// ---- turn boxes: every corner surveyed against the kerbs as drawn ---------------------------------
//: The owner's plan (2026-12-11): survey every corner of the district and, by how many lanes each
//: street has and how sharp the turn is, give each turn its box -- the lane a car must be in, how
//: far before the corner it must be in it (``entry_m``), where the turn begins (``legs`` before
//: the corner's point), how sharp it is (``radius``, ``deg``) and how fast it is taken
//: (``speed``: a_lat round that radius) -- then straighten out into the new street's lane. A turn
//: that no car can make inside the kerbs as drawn (its best plan still over a kerb by more than
//: ``ban_over_m``) where the street goes on straight is *banned*: the way is planned straight on,
//: to turn at the next block (Streets.turnBan, turnCost). ``off_m``: what a body corner off the
//: drawn carriageway counts in turnOverKerb. ``lane_change_m``: the road a lane change takes.
export const TURN_BOX = { min_radius_m: 4.2, leg_m: 40, ban_share_most: 0.15, off_m: 0.3, ban_over_m: 0.6, ban_s: 900, a_lat: 2.2, speed_min: 2.2, speed_max: 4.5, lane_change_m: 30, entry_min_m: 20, straight_deg: 30, slice_ms: 4 };
let CARRIAGEWAY = null, CARRIAGEWAY_GEN = 0;
//: The page's carriageway test ((x, z) -> true on the road as drawn, false off it, null unknown),
//: for the turn plans; plans made before it are dropped with it.
export function setCarriageway(fn) { CARRIAGEWAY = typeof fn === "function" ? fn : null; CARRIAGEWAY_GEN += 1; }
export const carriagewayKnown = () => Boolean(CARRIAGEWAY);
//: The page's carriageway test at (x, z) (true, false, or null where it is not known or not set),
//: and how many times it has been set -- for what is planned against it (bus-path.mjs).
export const carriagewayAt = (x, z) => (CARRIAGEWAY ? CARRIAGEWAY(x, z) : null);
export const carriagewayGen = () => CARRIAGEWAY_GEN;
//: The box for the turn p -> n -> to of ``streets`` (node ids), or null where it is not a turn a car
//: may drive (no such ways, or straight on).
export function turnBox(streets, p, n, to) {
  const E = streets.edges, N = streets.nodes;
  const eIn = E[p]?.find((e) => e.to === n), eOut = E[n]?.find((e) => e.to === to);
  if (!eIn?.drive || !eOut?.drive || to === p) return null;
  // Each way followed out from the corner to leg_m (over the map's shape points and the short
  // links a junction is drawn with), so the turn has the room the street has -- not just the
  // few metres to the next point of the map, which made nearly every turn look impossible.
  const P = wayOut(streets, n, p, TURN_BOX.leg_m), M = N[n], T = wayOut(streets, n, to, TURN_BOX.leg_m);
  const ax = M.x - P.x, az = M.z - P.z, bx = T.x - M.x, bz = T.z - M.z;
  const deg = Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 180 / Math.PI;
  if (Math.abs(deg) < TURN_BOX.straight_deg) return null;
  const back = (a, b) => !E[b]?.find((e) => e.to === a)?.drive;
  const route = { pts: [[P.x, P.z], [M.x, M.z], [T.x, T.z]], s: [0, P.len, P.len + T.len], length: P.len + T.len,
    halves: [eIn.half, eOut.half, eOut.half], classes: [eIn.cls, eOut.cls, eOut.cls], parks: [eIn.park ?? null, eOut.park ?? null, eOut.park ?? null],
    lanes: [eIn.lanes ?? 2, eOut.lanes ?? 2, eOut.lanes ?? 2], oneways: [back(p, n), back(n, to), back(n, to)], ids: [p, n, to], twins: [null, null, null], bikes: [eIn.bike ?? null, eOut.bike ?? null, eOut.bike ?? null] };
  const plan = lanePlan(route);
  const side = deg > 0 ? 1 : -1, nIn = plan ? plan.n[0] : 1, nOut = plan ? plan.n[1] : 1;
  // A right turn from the kerb lane into the kerb lane; a left from the leftmost into the leftmost.
  const jIn = side < 0 ? nIn - 1 : 0, jOut = side < 0 ? nOut - 1 : 0;
  const oa = laneOffset(eIn.half, eIn.cls, eIn.park ?? null, 0, route, jIn), ob = laneOffset(eOut.half, eOut.cls, eOut.park ?? null, 1, route, jOut);
  const legs = planTurn(route, 1, oa, ob), over = legs > 0 ? turnOverKerb(route, 1, oa, ob, legs) : 0;
  // The radius those legs make round the angle (turnIndexLegs, the other way about).
  const h = Math.max(0.05, Math.min(Math.PI - 0.05, Math.abs(deg) * Math.PI / 180)) / 2;
  const radius = legs > 0 ? (legs * Math.sin(h)) / (2 * (1 / Math.cos(h) - 1)) : 0;
  const speed = Math.max(TURN_BOX.speed_min, Math.min(TURN_BOX.speed_max, Math.sqrt(TURN_BOX.a_lat * Math.max(0, radius))));
  // In its lane this far before the corner: room to cross to it from the far lane.
  const cross = Math.max(jIn, nIn - 1 - jIn);
  const entry = TURN_BOX.entry_min_m + TURN_BOX.lane_change_m * cross;
  return { p, n, to, deg: Math.round(deg), side, lanesIn: nIn, lanesOut: nOut, laneIn: jIn, laneOut: jOut, oa: +oa.toFixed(2), ob: +ob.toFixed(2),
    legs: +legs.toFixed(2), radius: +radius.toFixed(1), speed: +speed.toFixed(2), entry_m: Math.round(entry), short: wayOut(streets, n, p, entry + 5).len < entry, over, clear: over === 0 && radius >= TURN_BOX.min_radius_m - 0.3 };
}
//: The point ``want`` metres out from node n along the way that starts n -> m, carried on over
//: nodes where the way only goes on (two ways meet there, or it is within a junction's own short
//: links): {x, z, len} (len short of ``want`` where the way ends or meets a street first).
function wayOut(streets, n, m, want) {
  const N = streets.nodes, E = streets.edges;
  let prev = n, cur = m, len = Math.hypot(N[m].x - N[n].x, N[m].z - N[n].z);
  const J = streets.junctionOf?.(n) || null;
  for (let k = 0; k < 40 && len < want; k += 1) {
    const ways = E[cur].filter((e) => e.to !== prev && (e.drive || E[e.to].some((q) => q.to === cur && q.drive)));
    const inJunction = J && streets.junctionOf?.(cur) === J;
    if (ways.length !== 1 && !(inJunction && ways.length)) break;
    // (Within the junction, on along the way that bends least.)
    let next = ways[0];
    if (ways.length > 1) { const ax = N[cur].x - N[prev].x, az = N[cur].z - N[prev].z; let best = -2; for (const e of ways) { const bx = N[e.to].x - N[cur].x, bz = N[e.to].z - N[cur].z, c = (ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1); if (c > best) { best = c; next = e; } } }
    const step = Math.hypot(N[next.to].x - N[cur].x, N[next.to].z - N[cur].z);
    prev = cur; cur = next.to; len += step;
  }
  if (len <= want) return { x: N[cur].x, z: N[cur].z, len };
  // Back along the last piece to exactly ``want``.
  const back = len - want, d = Math.hypot(N[cur].x - N[prev].x, N[cur].z - N[prev].z) || 1, t = back / d;
  return { x: N[cur].x + (N[prev].x - N[cur].x) * t, z: N[cur].z + (N[prev].z - N[cur].z) * t, len: want };
}
//: Whether at node n, come from p, the street goes on straight (within straight_deg): somewhere
//: for a car to go when the turn is banned.
function straightOn(streets, p, n) {
  const N = streets.nodes, P = N[p], M = N[n], ax = M.x - P.x, az = M.z - P.z;
  return streets.edges[n].some((e) => {
    if (!e.drive || e.to === p) return false;
    const T = N[e.to], bx = T.x - M.x, bz = T.z - M.z;
    return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) < (TURN_BOX.straight_deg * Math.PI) / 180;
  });
}
//: Survey every turn at every junction of ``streets`` (within ``inside(x, z)``, where given), a
//: slice at a time: each call works for up to ``ms`` and returns {done, boxes, stats}. On the last
//: call the turns no car can make are put in streets.turnBan and its routes are planned again.
export function surveyTurns(streets, { inside = null, ms = TURN_BOX.slice_ms } = {}) {
  const S = streets._survey ||= { i: 0, boxes: new Map(), stats: { corners: 0, turns: 0, clear: 0, over: 0, banned: 0, short: 0, ms: 0 }, done: false };
  if (S.done) return S;
  const t0 = performance.now(), N = streets.nodes, E = streets.edges;
  while (S.i < N.length && performance.now() - t0 < ms) {
    const n = S.i; S.i += 1;
    const M = N[n];
    if (!M.drive || (streets.reach && !streets.reach.has(n)) || (inside && !inside(M.x, M.z))) continue;
    if (E[n].filter((e) => e.drive || E[e.to].some((q) => q.to === n && q.drive)).length < 3) continue;
    S.stats.corners += 1;
    for (const ein of E[n]) {
      const p = ein.to;
      if (!E[p].some((e) => e.to === n && e.drive)) continue;
      for (const eout of E[n]) {
        const box = turnBox(streets, p, n, eout.to);
        if (!box) continue;
        S.stats.turns += 1; S.stats[box.clear ? "clear" : "over"] += 1; if (box.short) S.stats.short += 1;
        box.banned = box.over > TURN_BOX.ban_over_m && straightOn(streets, p, n);
        if (box.banned) S.stats.banned += 1;
        S.boxes.set(`${p}>${n}>${eout.to}`, box);
      }
    }
  }
  S.stats.ms += performance.now() - t0;
  if (S.i >= N.length) {
    S.done = true;
    const ban = new Set();
    for (const [k, b] of S.boxes) if (b.banned) ban.add(k);
    // (More than ban_share_most of all turns banned is not the streets: it is the drawing not
    // being there yet, or this survey wrong -- nothing is banned, and it is said.)
    if (ban.size > TURN_BOX.ban_share_most * Math.max(1, S.stats.turns)) { S.stats.refused = ban.size; ban.clear(); for (const b of S.boxes.values()) b.banned = false; S.stats.banned = 0; }
    streets.turnBan = ban;
    if (ban.size) streets.routes = new Map();
  }
  return S;
}
//: The box of the turn at route vertex v (by the route's node ids), where surveyed.
export function routeTurnBox(streets, route, v) {
  const B = streets?._survey?.boxes, ids = route?.ids;
  if (!B || !ids || !(v > 0 && v < ids.length - 1)) return null;
  return B.get(`${ids[v - 1]}>${ids[v]}>${ids[v + 1]}`) || null;
}

// ---- on foot: the pavements and the crosswalks ------------------------------------------------------

//: How far out from a street's kerb a walker keeps (the middle of the pavement), in metres.
export const PAVE_M = 1.6;
//: And never nearer the kerb than this (the kerb stone itself): where a front is drawn less than
//: a step from the kerb the line is still between the two, not in the wall.
export const PAVE_MIN_M = 0.15;
//: The pavement's line beside a street ``half`` wide to its kerb, with ``gap`` metres from the
//: kerb to the nearest wall on that side (Infinity: none near): midway between the kerb and the
//: wall, PAVE_M out at most. A line fixed PAVE_M out ran through every front built within
//: three metres of its kerb (some 290 in the Marina), and the walkers on it had to be pushed
//: back out of the walls a step at a time (2026-11-14).
export function paveOffset(half, gap = Infinity) {
  if (!half) return 0;
  return half + Math.max(PAVE_MIN_M, Math.min(PAVE_M, gap / 2));
}
//: A legal mapped crossing joins the two ends of ONE crosswalk polyline. Endpoints of
//: parallel crosswalks are not interchangeable. Other links must stay on the pavement;
//: the shortest path may therefore use two or three separate crossings round a junction.
//: undefined: no mapped crosswalk here (keep the inferred corner route); null: no legal way.
export function mappedCrosswalkPath(streets, node, from, to) {
  const q = streets?.nodes?.[node];
  if (!q || !streets.crosswalks?.length) return undefined;
  const J = streets.junctionOf(node), members = J?.members || [node], set = new Set(members), arms = [];
  for (const id of members) for (const e of streets.edges[id] || []) {
    if (!(e.half > 0) || set.has(e.to)) continue;
    const a = streets.nodes[id], b = streets.nodes[e.to], L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    arms.push({ x: a.x, z: a.z, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L, half: e.half });
  }
  const reach = Math.max(8, ...arms.map((a) => a.half + PAVE_M)) * 2.5;
  const local = streets.crosswalks.filter((pts) => pts.some((p) => Math.hypot(p[0] - q.x, p[1] - q.z) <= reach));
  if (!local.length) return undefined;
  const points = [from, to], edges = [[], []];
  const link = (a, b, pts, crossing = false) => {
    const length = pts.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
    edges[a].push({ to: b, pts, crossing, length });
    edges[b].push({ to: a, pts: pts.slice().reverse(), crossing, length });
  };
  for (const pts of local) {
    const a = points.length, b = a + 1;
    points.push(pts[0], pts.at(-1)); edges.push([], []);
    link(a, b, pts, true);
  }
  const onPavement = (a, b) => {
    // Test the whole segment against each road arm's strip, rather than only its endpoints.
    // Clip its parameter interval against along >= 0 and -half < lateral < half.
    for (const r of arms) {
      let lo = 0, hi = 1;
      const clip = (v, dv, min, max) => {
        if (Math.abs(dv) < 1e-9) return v >= min && v <= max;
        let x = (min - v) / dv, y = (max - v) / dv;
        if (x > y) [x, y] = [y, x];
        lo = Math.max(lo, x); hi = Math.min(hi, y); return lo <= hi;
      };
      const x = a[0] - r.x, z = a[1] - r.z, dx = b[0] - a[0], dz = b[1] - a[1], half = Math.max(0, r.half - 0.6);
      if (clip(x * r.ux + z * r.uz, dx * r.ux + dz * r.uz, -0.1, Infinity)
          && clip(-x * r.uz + z * r.ux, -dx * r.uz + dz * r.ux, -half, half) && hi - lo > 1e-6) return false;
    }
    return true;
  };
  for (let a = 0; a < points.length; a += 1) for (let b = a + 1; b < points.length; b += 1) {
    if (onPavement(points[a], points[b])) link(a, b, [points[a], points[b]]);
  }
  const dist = points.map(() => Infinity), prev = [], done = new Set(); dist[0] = 0;
  while (done.size < points.length) {
    let a = -1;
    for (let i = 0; i < points.length; i += 1) if (!done.has(i) && (a < 0 || dist[i] < dist[a])) a = i;
    if (a < 0 || !Number.isFinite(dist[a])) return null;
    if (a === 1) break;
    done.add(a);
    for (const e of edges[a]) if (dist[a] + e.length < dist[e.to]) { dist[e.to] = dist[a] + e.length; prev[e.to] = { a, e }; }
  }
  const path = [];
  for (let b = 1; b !== 0;) { const p = prev[b]; path.push(p.e); b = p.a; }
  return path.reverse();
}

//: The way on foot along ``route`` (a walk route from Streets.route): on the pavement, crossing a
//: street only at a junction, along a crosswalk -- the line of the pavement carried across the
//: road, from one corner to the next. A walker keeps to the pavement it is on round a corner it
//: is turning towards; turning away it crosses the street it came along on the near crosswalk;
//: going straight on it crosses the street in front of it. It begins on the side of the street
//: ``from`` is on (a door, a bus stop, a car at the kerb) and ends on ``to``'s side: if that is
//: across the street it crosses at the last junction on the way (the one it ends at, or the one
//: before). It never crosses in the middle of a block, and never cuts across a junction from
//: one corner to the one opposite. (It did both: the walk was the street's middle line moved to
//: the right of the way, which at every left turn ran corner to corner through the junction.)
//: ``offset(half, where)``: how far from the street's middle line the pavement's line is, for a
//: street ``half`` wide to its kerb; ``where`` ({x, z, ux, uz, len, side}) is the stretch and
//: the side (+1 left of its direction as (-uz, ux), -1 the other), for a line that depends on
//: what stands along it (fleet.mjs City.walkOffset: the frontage).
//: Returns a route to walk with no offset (alongRoute(r, d)): {pts, s, length, halves, classes,
//: crossings: [{s0, s1, node, bearing, signal}]} -- each crossing's stretch of the walk, the
//: node, the crossed street's own direction (as atan2(x, z)) and whether a light controls it.
export function pavementRoute(streets, route, { from = null, to = null, side = 1, offset = (h) => (h ? h + PAVE_M : 0) } = {}) {
  if (!route || !route.pts || route.pts.length < 2 || !(route.length > 0.5)) return route ? { ...route, crossings: [] } : null;
  const P = route.pts.map((q) => q.slice()), ids = (route.ids || []).slice(), halves = (route.halves || []).slice();
  // An end on another street than the way's own last (or first) one -- a bus stop round the
  // corner, a door on the side street: the walk goes on round the corner along that street to
  // it, over the street at the corner if it must, not across the corner.
  const fit = (pt, a, b, half) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    const t = (pt[0] - a[0]) * ux + (pt[1] - a[1]) * uz;
    if (t < -0.5 || t > L + 0.5) return Infinity;
    return Math.abs(Math.abs((pt[0] - a[0]) * -uz + (pt[1] - a[1]) * ux) - offset(half));
  };
  const roundCorner = (anchor, k, k2) => {
    const id = ids[k], here = streets?.nodes?.[id];
    if (!anchor || !here) return null;
    const pt = [anchor.x, anchor.z], own = fit(pt, P[k], P[k2], halves[Math.min(k, k2)] ?? 0);
    if (own < 3) return null;
    let best = null, bf = own - 1;
    for (const e of streets.edges[id] || []) {
      if (!(e.half > 0) || e.to === ids[k2]) continue;
      const m = streets.nodes[e.to], f = fit(pt, [here.x, here.z], [m.x, m.z], e.half);
      if (f < bf) { bf = f; best = { e, m }; }
    }
    if (!best) return null;
    const { m } = best, dx = m.x - here.x, dz = m.z - here.z, L = Math.hypot(dx, dz) || 1;
    const t = Math.max(0.5, Math.min(L, ((pt[0] - here.x) * dx + (pt[1] - here.z) * dz) / L));
    return { pt: [here.x + (dx / L) * t, here.z + (dz / L) * t], half: best.e.half };
  };
  const tail = roundCorner(to, P.length - 1, P.length - 2), head = roundCorner(from, 0, 1);
  if (tail) { P.push(tail.pt); ids.push(undefined); halves.push(tail.half); }
  if (head) { P.unshift(head.pt); ids.unshift(undefined); halves.unshift(head.half); }
  //: The side of the stretch from node ``a`` to node ``b`` that faces the street's other
  //: carriageway, where the street is drawn as two one-way lines (Streets.twinOf): {side, gap},
  //: or null. That side has no pavement: between the two lines is the middle of the road -- a
  //: median, a kerbed island -- and nobody walks along it. Its "pavement" is the one past the
  //: other carriageway, ``gap`` further out: the walk keeps to a real pavement, and is on the
  //: island only while it crosses. (Walkers went along the Marina's medians, 2026-11-17.)
  const medianOf = (a, b) => {
    if (a === undefined || b === undefined || !streets?.otherCarriageway || !streets.edges?.[a] || !streets.edges?.[b]) return null;
    const fwd = streets.edges[a].find((e) => e.to === b), back = streets.edges[b].find((e) => e.to === a);
    const tf = fwd ? streets.otherCarriageway(a, fwd) : null;
    if (tf) return { side: -1, gap: tf.gap + tf.half - (fwd.half || 0) };
    const tb = back ? streets.otherCarriageway(b, back) : null;
    return tb ? { side: 1, gap: tb.gap + tb.half - (back.half || 0) } : null;
  };
  const n = P.length, seg = [];
  for (let i = 0; i + 1 < n; i += 1) {
    const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], len = Math.hypot(dx, dz) || 1e-6;
    const u = [dx / len, dz / len];
    const half = halves[i] ?? 0, where = (side) => ({ x: P[i][0], z: P[i][1], ux: u[0], uz: u[1], len, side });
    // The pavement's line on each side of the street: where the buildings stand close to the
    // kerb on one side, that side's line is nearer the kerb (``offset(half, where)``).
    const os = { 1: offset(half, where(1)), [-1]: offset(half, where(-1)) };
    const median = half > 0 ? medianOf(ids[i], ids[i + 1]) : null;
    if (median) os[median.side] = offset(half + median.gap, where(median.side));
    seg.push({ u, nrm: [-u[1], u[0]], o: Math.max(os[1], os[-1]), os, len, half });
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1], cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  // The line of segment i's pavement on side sg, through node point q: [point, dir].
  const line = (i, sg, q = P[i]) => { const o = seg[i].os[sg] ?? seg[i].o; return [[q[0] + seg[i].nrm[0] * sg * o, q[1] + seg[i].nrm[1] * sg * o], seg[i].u]; };
  const meet = (L1, L2, near) => {
    const c = cross(L1[1], L2[1]);
    const lim = 4 * Math.max(3, ...seg.map((g) => g.o));
    if (Math.abs(c) > 0.15) {
      const t = cross([L2[0][0] - L1[0][0], L2[0][1] - L1[0][1]], L2[1]) / c;
      const q = [L1[0][0] + L1[1][0] * t, L1[0][1] + L1[1][1] * t];
      if (Math.hypot(q[0] - near[0], q[1] - near[1]) < lim) return q;
    }
    return [(L1[0][0] + L2[0][0]) / 2, (L1[0][1] + L2[0][1]) / 2];
  };
  //: Where the pavement of segment a meets that of segment b at node point q, on side sg: the
  //: point their lines cross at -- or, the two running on in one line at different distances
  //: from the street (one block's fronts nearer the kerb than the next's), each line's own point
  //: there, so neither block's line is drawn off towards the other's. One point averaged
  //: between them slanted both blocks' lines, and the nearer block's into its fronts.
  const join = (a, b, sg, q) => {
    const La = line(a, sg, q), Lb = line(b, sg, q);
    if (Math.abs(cross(La[1], Lb[1])) > 0.15 || Math.hypot(La[0][0] - Lb[0][0], La[0][1] - Lb[0][1]) < 0.05) return [meet(La, Lb, q)];
    return [La[0], Lb[0]];
  };
  // A junction: three ways or more meet there (streets, not paths).
  const junction = (i) => {
    const id = ids[i];
    if (id === undefined || !streets?.edges?.[id]) return false;
    return new Set(streets.edges[id].filter((e) => e.half > 0).map((e) => e.to)).size >= 3;
  };
  // The streets that meet at node i, as arms out from it.
  const arms = (i) => {
    const id = ids[i], here = streets?.nodes?.[id], out = [];
    if (!here) return out;
    for (const e of streets.edges[id] || []) {
      if (!(e.half > 0)) continue;
      const m = streets.nodes[e.to], L = Math.hypot(m.x - here.x, m.z - here.z) || 1, u = [(m.x - here.x) / L, (m.z - here.z) / L];
      const where = (side) => ({ x: here.x, z: here.z, ux: u[0], uz: u[1], len: L, side });
      const os = { 1: offset(e.half, where(1)), [-1]: offset(e.half, where(-1)) };
      const median = medianOf(id, e.to);
      if (median) os[median.side] = offset(e.half + median.gap, where(median.side));
      out.push({ u, nrm: [-u[1], u[0]], o: Math.max(os[1], os[-1]), os, half: e.half });
    }
    return out;
  };
  // The street across the walker's way at node i (the arm most nearly square to segment a's
  // line); with ``sg``, only if an arm of it reaches out on the walker's side (a T-junction's
  // stem on the other side has nothing to cross).
  const crossStreet = (i, a, sg = 0) => {
    let best = null, bestS = 0.5;
    for (const c of arms(i)) {
      const sq = Math.abs(cross(seg[a].u, c.u));
      if (sq > bestS) { bestS = sq; best = c; }
    }
    if (best && sg && !arms(i).some((c) => Math.abs(cross(seg[a].u, c.u)) > 0.5 && dot(c.u, seg[a].nrm) * sg > 0.5)) return null;
    return best;
  };
  const cline = (c, sg, q) => { const o = c.os?.[sg] ?? c.o; return [[q[0] + c.nrm[0] * sg * o, q[1] + c.nrm[1] * sg * o], c.u]; };
  const signalled = (i) => {
    const es = streets?.edges?.[ids[i]] || [];
    return es.some((e) => e.cls === "arterial" || e.cls === "freeway");
  };
  const sideOf = (pt, i, q) => Math.sign(dot([pt[0] - q[0], pt[1] - q[1]], seg[i].nrm));
  const project = (pt, i, sg, clamp) => {
    const [q0, u] = line(i, sg);
    let t = dot([pt[0] - q0[0], pt[1] - q0[1]], u);
    if (clamp) t = Math.max(0, Math.min(seg[i].len, t));
    return [q0[0] + u[0] * t, q0[1] + u[1] * t];
  };
  const bearing = (u) => Math.atan2(u[0], u[1]);
  const build = (forceAt) => {
    let sg = (from && sideOf([from.x, from.z], 0, P[0])) || side;
    const out = [], marks = [];   // marks: [index in out where a crossing begins, node i, bearing, signal]
    // Over a street at an end node (the place is round the corner, across the street the walk
    // meets there): along this pavement's line, corner to corner.
    const overEnd = (i, a, sg, q, first = null) => {
      const c = junction(i) ? crossStreet(i, a, sg) : null;
      if (!c) return false;
      if (first) out.push(first);
      const ua = seg[a].u;   // the way the walker goes over it, either end
      const sn = dot(c.nrm, ua) < 0 ? 1 : -1;
      const p0 = meet(line(a, sg, q), cline(c, sn, q), q), p1 = meet(line(a, sg, q), cline(c, -sn, q), q);
      marks.push([out.length, i, bearing(c.u), signalled(i)]);
      out.push(p0, p1);
      return true;
    };
    const along = (pt, i) => dot([pt[0] - P[i][0], pt[1] - P[i][1]], seg[i].u);
    // From the door (or the car, the pole) straight out to the pavement, and in again at the end:
    // not slanting off along the kerb through the cars parked there.
    if (from) out.push([from.x, from.z]);
    if (!(from && along([from.x, from.z], 0) < 0 && overEnd(0, 0, sg, P[0], project([from.x, from.z], 0, sg, false)))) out.push(from ? project([from.x, from.z], 0, sg, true) : line(0, sg)[0]);
    for (let i = 1; i < n - 1; i += 1) {
      const a = i - 1, b = i, q = P[i];
      if (!(seg[a].o > 0 && seg[b].o > 0) || !junction(i)) {
        // A bend, or a path joining: round it on the same side.
        out.push(...join(a, b, sg, q));
        continue;
      }
      const ua = seg[a].u, ub = seg[b].u, straight = dot(ua, ub) > 0.9;
      const force = forceAt === i;
      if (straight) {
        const c = force ? crossStreet(i, a) : crossStreet(i, a, sg);
        if (!force || !c) {
          // Straight on: over the street in front, along this pavement's line.
          // (Each block's line is its own: the one before ends on its line and the one after
          // begins on its line, the step between them taken over the street.)
          const ends = join(a, b, sg, q), at0 = ends[0], at1 = ends[ends.length - 1];
          if (c) {
            // From the corner to the corner: off this block's pavement where it meets the
            // crossed street's own pavement line, on at the far one. (Its kerbs taken as its
            // half width out, the walk ran on along the block's line into a crossed street
            // wider than that -- a slip lane, a cycle lane -- before the crossing began.)
            const sn = dot(c.nrm, ua) < 0 ? 1 : -1;
            const reach = c.half + 0.4, far = 4 * Math.max(reach, c.os?.[1] ?? 0, c.os?.[-1] ?? 0);
            let before = meet(line(a, sg, q), cline(c, sn, q), q), after = meet(line(b, sg, q), cline(c, -sn, q), q);
            if (!(dot([at0[0] - before[0], at0[1] - before[1]], ua) > 0.2) || Math.hypot(before[0] - at0[0], before[1] - at0[1]) > far) before = [at0[0] - ua[0] * reach, at0[1] - ua[1] * reach];
            if (!(dot([after[0] - at1[0], after[1] - at1[1]], ub) > 0.2) || Math.hypot(after[0] - at1[0], after[1] - at1[1]) > far) after = [at1[0] + ub[0] * reach, at1[1] + ub[1] * reach];
            marks.push([out.length, i, bearing(c.u), signalled(i)]);
            out.push(before, after);
          } else out.push(...ends);
          continue;
        }
        // Over to the other side here, on the near crosswalk of the street across, and on over
        // that street if it reaches out on the new side.
        const sn = dot(c.nrm, ua) < 0 ? 1 : -1;
        marks.push([out.length, i, bearing(ua), signalled(i)]);
        out.push(meet(line(a, sg, q), cline(c, sn, q), q), meet(line(a, -sg, q), cline(c, sn, q), q));
        sg = -sg;
        if (crossStreet(i, a, sg)) { marks.push([out.length - 1, i, bearing(c.u), signalled(i)]); out.push(meet(line(a, sg, q), cline(c, -sn, q), q)); }
        continue;
      }
      // A turn: to the corner on this side, over the street turned into only if it must, and over
      // the street come along if the new way leads to its other side.
      const sNear = dot(seg[b].nrm, ua) < 0 ? 1 : -1;
      const sb = force ? -sNear : sNear;
      out.push(meet(line(a, sg, q), line(b, sNear, q), q));
      if (sb !== sNear) { marks.push([out.length - 1, i, bearing(ub), signalled(i)]); out.push(meet(line(a, sg, q), line(b, sb, q), q)); }
      if (dot(ub, seg[a].nrm) * sg < -0.3) { marks.push([out.length - 1, i, bearing(ua), signalled(i)]); out.push(meet(line(a, -sg, q), line(b, sb, q), q)); }
      sg = sb;
    }
    const m = n - 2, end = P[n - 1];
    let need = to ? sideOf([to.x, to.z], m, end) || sg : sg, crossedAtEnd = false;
    if (need !== sg && forceAt === undefined && junction(n - 1)) {
      const c = crossStreet(n - 1, m);
      if (c) {
        const sn = dot(c.nrm, seg[m].u) < 0 ? 1 : -1;
        out.push(meet(line(m, sg, end), cline(c, sn, end), end));
        marks.push([out.length - 1, n - 1, bearing(seg[m].u), signalled(n - 1)]);
        out.push(meet(line(m, -sg, end), cline(c, sn, end), end));
        sg = -sg; crossedAtEnd = true;
      }
    }
    if (to && along([to.x, to.z], m) > seg[m].len && overEnd(n - 1, m, sg, end)) out.push(project([to.x, to.z], m, sg, false));
    else out.push(to ? project([to.x, to.z], m, sg, true) : line(m, sg, end)[0]);
    if (to) out.push([to.x, to.z]);
    return { out, marks, sg, need, crossedAtEnd };
  };
  let r = build(undefined);
  if (r.need !== r.sg) {
    // Across at the last junction on the way, then.
    for (let i = n - 2; i >= 1; i -= 1) if (seg[i - 1].o > 0 && seg[i].o > 0 && junction(i)) { r = build(i); break; }
  }
  // (Over the street on the crossing drawn there, where one is drawn near the corner's line: its
  // stretch moved onto the crossing's middle line, its ends with it -- and the walk to it and from
  // it along the pavement's line from the corner, not cut across the junction's mouth: docs/137a.)
  const nav = drawnNav(), cornerBefore = new Map(), cornerAfter = new Map();
  if (nav && typeof nav.crossingShift === "function") {
    const moved = new Set();
    for (const [k] of r.marks) {
      if (k < 1 || k + 1 >= r.out.length || moved.has(k) || moved.has(k + 1)) continue;
      const sh = nav.crossingShift(r.out[k], r.out[k + 1]);
      if (!sh) continue;
      cornerBefore.set(k, r.out[k]); cornerAfter.set(k + 1, r.out[k + 1]);
      r.out[k] = [r.out[k][0] + sh[0], r.out[k][1] + sh[1]]; r.out[k + 1] = [r.out[k + 1][0] + sh[0], r.out[k + 1][1] + sh[1]];
      moved.add(k); moved.add(k + 1);
    }
  }
  // Resolve each crossing through paired mapped endpoints, never by endpoint proximity alone.
  const out = [r.out[0]], marks = [], byStart = new Map(r.marks.map((m) => [m[0], m]));
  let blocked = false;
  for (let k = 0; k + 1 < r.out.length; k += 1) {
    const mark = byStart.get(k);
    const path = mark && mappedCrosswalkPath(streets, ids[mark[1]], r.out[k], r.out[k + 1]);
    if (path === null) { blocked = true; break; } // stay at the kerb when no legal crossing exists
    if (path) {
      for (const e of path) {
        const a = e.pts[0], b = e.pts.at(-1), bearing = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
        if (e.crossing) marks.push([out.length - 1, mark[1], bearing, mark[3], out.length + e.pts.length - 2]);
        out.push(...e.pts.slice(1));
      }
    } else {
      if (mark) marks.push([out.length - 1, ...mark.slice(1)]);
      if (cornerBefore.has(k + 1)) out.push(cornerBefore.get(k + 1));
      out.push(r.out[k + 1]);
      if (cornerAfter.has(k + 1)) out.push(cornerAfter.get(k + 1));
    }
  }
  r.out = out; r.marks = marks;
  // The walk's points, each crossing's stretch along it.
  const pts = [], at = [];   // at[k]: the walk's point out[k] became (a repeat is the one before)
  r.out.forEach((q) => {
    if (!pts.length || Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 0.05) pts.push(q);
    at.push(pts.length - 1);
  });
  const sAt = [0];
  for (let i = 1; i < pts.length; i += 1) sAt.push(sAt[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const sOf = (k) => sAt[at[Math.min(k, at.length - 1)]];
  const crossings = r.marks.map(([k, node, b, signal, end = k + 1]) => ({ s0: sOf(k), s1: sOf(end), node: ids[node], bearing: b, signal }))
    .filter((c) => c.s1 > c.s0 + 0.5);
  if (pts.length < 2) pts.push(pts[0].slice());
  return { pts, s: sAt, length: sAt[sAt.length - 1], halves: pts.map(() => 0), classes: pts.map(() => null), crossings, blocked, side: r.sg, mode: "walk" };
}

// ---- places and jobs ------------------------------------------------------------------------------

export const USE_BY_ARCHETYPE = {
  residential: "residential", generic: "residential", office: "office", restaurant: "restaurant", retail: "retail",
  gas_station: "gas_station", hotel: "hotel", civic: "civic", school: "school", parking: "parking", industrial: "industrial", park: "park",
};
//: A building as a place people live or work: what it is used for and what its shops are.
//: With the rules, a tenant named as a clinic or a gym is one (the map tags neither as a shop).
export function placeFromBuilding(b, streets, R = null) {
  let use = USE_BY_ARCHETYPE[b.archetype || "generic"] || "residential";
  // Each tenant's kinds, its tag told more exactly by its name (core.mjs shopKinds).
  const shops = [];
  for (const s of b.shops || []) for (const kind of (R ? shopKinds(R, s.t, s.n) : [s.t])) if (kind && !shops.includes(kind)) shops.push(kind);
  if (R) {
    if (!shops.length && use !== "residential") for (const kind of tenantKinds(R, b.name)) shops.push(kind);
  }
  // (A grocery that is no supermarket is a corner market: core.mjs groceryScale.)
  const scaled = groceryScale(shops, b, (b.shops || []).map((s) => s.n));
  if (scaled !== shops) shops.splice(0, shops.length, ...scaled);
  if (R) use = useOf(R, use, shops);
  const node = streets.nearest(b.x, b.z, "walk", 120);
  if (node === null) return null;
  const keys = new Set([`use:${use}`, ...shops.map((t) => `shop:${t}`)]);
  // A house with shops at street level is a home upstairs and a workplace below.
  if (shops.length && use === "residential") keys.add("use:retail");
  return { id: b.id, x: b.x, z: b.z, node, use, shops, keys, name: b.name || null, area: b.area || 0, floors: b.floors || 1,
    door: b.door || null, lon: b.lon, lat: b.lat, tag: b.tag || null, inside: shops.length ? b.inside || null : null,
    // (Room at its kerb for a resident's car: a side street's, not a main street's.)
    kerb: use === "residential" || keys.has("use:retail") ? streets.kerbRoomAt?.(b.x, b.z, R?.households?.busy_weight ?? 2.5) ?? null : null };
}

//: For every role, the places that do its work.
export function workplacesByRole(R, places) {
  const out = {};
  for (const [role, spec] of Object.entries(R.jobs.roles)) {
    out[role] = spec.at.includes("home") ? [] : places.filter((p) => spec.at.some((k) => p.keys.has(k)));
  }
  return out;
}

export const FIRST = ["Alex", "Sam", "Maria", "Wei", "Priya", "Jordan", "Luis", "Mei", "Ana", "Omar", "Grace", "Diego", "Hana", "Noah",
  "Fatima", "Kenji", "Rosa", "Theo", "Aisha", "Marco", "Lena", "Jamal", "Sofia", "Ravi", "Elena", "Kai", "Nadia", "Ivan", "Lucy", "Tomas"];
export const LAST = ["Nguyen", "Garcia", "Chen", "Patel", "Kim", "Lopez", "Wong", "Smith", "Singh", "Martinez", "Lee", "Johnson", "Ramirez",
  "Tran", "Brown", "Wu", "Hernandez", "Davis", "Liu", "Flores", "Park", "Silva", "Cohen", "Okafor", "Rossi", "Murphy"];

//: A district's people: each a home, a role at a real workplace for it and their own pace.
//: Roles are dealt by the rules' shares, and only to roles with somewhere to do them.
export function generatePopulation(R, places, { seed = "district", size = 1000 } = {}) {
  const homes = places.filter((p) => p.use === "residential");
  if (!homes.length) return [];
  const work = workplacesByRole(R, places);
  const roles = Object.entries(R.jobs.roles).filter(([role, spec]) => spec.at.includes("home") || work[role].length);
  const total = roles.reduce((s, [, spec]) => s + spec.share, 0);
  const people = [];
  const r = rng(seed, "population");
  // Larger homes house more: a home's chance by its floors.
  const weights = homes.map((h) => Math.max(1, h.floors || 1));
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const homeFor = () => { let x = r() * weightSum; for (let i = 0; i < homes.length; i += 1) { x -= weights[i]; if (x <= 0) return homes[i]; } return homes[homes.length - 1]; };
  for (let i = 0; i < size; i += 1) {
    let x = r() * total, role = roles[0][0];
    for (const [id, spec] of roles) { x -= spec.share; if (x <= 0) { role = id; break; } }
    const spec = R.jobs.roles[role];
    const home = homeFor();
    const places = work[role] || [];
    // The nearer of three: people tend to work within reach of home.
    let workplace = null;
    if (places.length) {
      let best = Infinity;
      for (let k = 0; k < 3; k += 1) {
        const p = places[Math.floor(r() * places.length)];
        const d = Math.hypot(p.x - home.x, p.z - home.z);
        if (d < best) { best = d; workplace = p; }
      }
    }
    const pace = R.routine.walk_speed_ms[0] + r() * (R.routine.walk_speed_ms[1] - R.routine.walk_speed_ms[0]);
    people.push({ id: `npc:${i}`, name: `${pick(r, FIRST)} ${pick(r, LAST)}`, role, title: spec.title, uniform: spec.uniform,
      home: home.id, work: workplace?.id || (spec.at.includes("home") ? home.id : null), shift: Math.floor(r() * Math.max(1, spec.shifts.length)),
      pace, drives: r() < R.routine.drive_share || Boolean(spec.outdoor && /patrol|deliveries|fares|bus|sweep/.test(spec.outdoor)),
      height: 1.58 + r() * 0.3, outdoor: spec.outdoor || null, age: spec.at.includes("use:school") && role === "student" ? 8 + Math.floor(r() * 10) : 20 + Math.floor(r() * 50) });
  }
  return people;
}
export function populationByRole(people) {
  const out = {};
  for (const p of people) out[p.role] = (out[p.role] || 0) + 1;
  return out;
}

//: Whether a role works on this day of the week (0 Sunday) and day number.
export function worksOn(days, weekday, day, offset = 0) {
  switch (days) {
    case "daily": return true;
    case "weekdays": return weekday >= 1 && weekday <= 5;
    case "mon_sat": return weekday >= 1;
    case "tue_sat": return weekday >= 2;
    case "rotating": return (day + offset) % 7 < 5;
    case "every_third": return (day + offset) % 3 === 0;
    case "three_days": return (day + offset) % 7 < 3;
    default: return false;
  }
}

//: One person's day: what they do from midnight to midnight (minutes, and past 1440 for a night
//: shift that runs into tomorrow), each activity at a place or out of doors. Yesterday's night
//: shift is carried into the morning.
export function daySchedule(R, person, day, weekday, places) {
  const key = `${person.id}:${day}`;
  if (person._days?.has(key)) return person._days.get(key);
  const r = rng(person.id, day, "day");
  const spec = R.jobs.roles[person.role];
  const routine = R.routine;
  const out = [];
  const at = (kind, start, end, place, extra = {}) => { if (end > start) out.push({ kind, start, end, place, ...extra }); };
  const shiftFor = (d, wd) => (spec.shifts.length && person.work && worksOn(spec.days, wd, d, hash32(person.id) % 7))
    ? spec.shifts[person.shift % spec.shifts.length].map((h) => h * 60 + Math.round((rng(person.id, d, "late")() - 0.5) * 20)) : null;
  // A shift from yesterday that runs past midnight.
  const yesterday = shiftFor(day - 1, (weekday + 6) % 7);
  let clock = 0;
  if (yesterday && yesterday[1] > 1440) {
    at("work", 0, yesterday[1] - 1440, person.work, { outdoor: person.outdoor });
    clock = yesterday[1] - 1440;
  }
  const shift = shiftFor(day, weekday);
  const sleepEnd = shift ? Math.max(clock + 60, shift[0] - routine.ready_minutes - 25) : 7 * 60 + Math.floor(r() * 150);
  // Asleep at home until it is time to get ready (after a night shift, asleep through the morning).
  const wake = clock > 0 ? Math.min(clock + routine.sleep_hours * 60, shift ? shift[0] - 90 : 15 * 60) : sleepEnd;
  at("sleep", clock, wake, person.home);
  clock = Math.max(clock, wake);
  at("home", clock, clock + routine.ready_minutes, person.home);
  clock += routine.ready_minutes;
  const placeIds = places.map((p) => p.id);
  const errand = (from, until) => {
    if (until - from < 60 || r() > Math.min(0.9, routine.errand_chance * (person.outgoing || 1))) return from;
    const shop = places[Math.floor(r() * places.length)];
    if (!shop || !shop.shops?.length) return from;
    const start = from + 10 + Math.floor(r() * 30);
    at("errand", start, start + 15 + Math.floor(r() * 25), shop.id);
    return start + 40;
  };
  if (shift) {
    const [s, e] = shift;
    clock = errand(clock, s - 30);
    const breakAt = s + R.routine.break_after_hours * 60;
    if (e - s > 6 * 60) {
      at("work", s, breakAt, person.work, { outdoor: person.outdoor });
      at("break", breakAt, breakAt + routine.break_minutes, person.work, { outside: true });
      at("work", breakAt + routine.break_minutes, e, person.work, { outdoor: person.outdoor });
    } else at("work", s, e, person.work, { outdoor: person.outdoor });
    clock = e;
  }
  if (clock < 1440) {
    // After work or through a free day: a meal out, an errand, an evening out, a walk.
    if (r() < routine.meal_out_chance && clock < 21 * 60) {
      const food = places.filter((p) => p.keys.has("shop:restaurant") || p.keys.has("shop:cafe") || p.keys.has("use:restaurant"));
      if (food.length) { const p = food[Math.floor(r() * food.length)]; const start = Math.max(clock + 20, 12 * 60 + Math.floor(r() * 8 * 60)); at("meal", start, start + 50, p.id); clock = Math.max(clock, start + 60); }
    }
    clock = errand(clock, 21 * 60);
    if (r() < Math.min(0.9, routine.stroll_chance * (person.outgoing || 1)) && clock < 20 * 60) {
      const start = clock + 20 + Math.floor(r() * 90);
      at("stroll", start, start + 25 + Math.floor(r() * 35), person.home, { outdoor: "stroll", seed: Math.floor(r() * 1e9) });
      clock = start + 65;
    }
    // A game at one of the parks' courts: the nearest to home of a few (rules.json routine.sport_chance).
    if (r() < Math.min(0.9, (routine.sport_chance || 0) * (person.outgoing || 1)) && clock < 20 * 60 && (person.age || 30) < 70) {
      const courts = places.filter((p) => p.court && !/^basketball/.test(p.court.s));   // (basketball has people of its own: hoops/crowd.mjs)
      if (courts.length) {
        const home = places.find((p) => p.id === person.home) || courts[0];
        let court = null, best = Infinity;
        for (let k = 0; k < 3; k += 1) { const c = courts[Math.floor(r() * courts.length) % courts.length], d = Math.hypot(c.x - home.x, c.z - home.z); if (d < best) { best = d; court = c; } }
        const [m0, m1] = routine.sport_minutes || [40, 90];
        const start = Math.max(clock + 20, 9 * 60 + Math.floor(r() * 9 * 60)), len = m0 + Math.floor(r() * (m1 - m0));
        if (start < 20 * 60) { at("sport", start, start + len, court.id); clock = Math.max(clock, start + len + 10); }
      }
    }
    if (r() < routine.evening_out_chance && clock < 22 * 60) {
      const bars = places.filter((p) => p.keys.has("shop:bar") || p.keys.has("shop:restaurant"));
      if (bars.length) { const p = bars[Math.floor(r() * bars.length)]; const start = Math.max(clock + 30, 19 * 60 + Math.floor(r() * 120)); at("evening", start, start + 90 + Math.floor(r() * 90), p.id); clock = start + 200; }
    }
    at("sleep", Math.min(Math.max(clock + 30, 22 * 60 + Math.floor(r() * 90)), 1500), 1440 + 1, person.home);
  }
  // Activities in order, none overlapping: a later one waits for the one before to end.
  out.sort((a, b) => a.start - b.start);
  for (let i = 1; i < out.length; i += 1) if (out[i].start < out[i - 1].end) { const len = out[i].end - out[i].start; out[i].start = out[i - 1].end; out[i].end = Math.max(out[i].end, out[i].start + Math.min(len, 30)); }
  const result = out.filter((a) => a.end > a.start && placeIds.length);
  person._days ??= new Map();
  if (person._days.size > 3) person._days.delete(person._days.keys().next().value);
  person._days.set(key, result);
  return result;
}

// ---- where everyone is ----------------------------------------------------------------------------

export const TRAFFIC_BY_HOUR = [0.15, 0.1, 0.08, 0.08, 0.12, 0.25, 0.55, 0.9, 1.0, 0.8, 0.65, 0.65, 0.7, 0.65, 0.65, 0.75, 0.9, 1.0, 0.9, 0.7, 0.55, 0.45, 0.35, 0.25];
export const TRAFFIC_MIX = [["economy", 0.3], ["sedan", 0.17], ["sports", 0.01], ["suv", 0.12], ["compact_ev", 0.1], ["pickup", 0.05], ["taxi", 0.08], ["delivery_van", 0.1], ["box_truck", 0.04], ["bus", 0.02], ["patrol", 0.01]];

//: People out on foot by the hour, as a share of the busiest (noon to early evening).
export const WALK_BY_HOUR = [0.08, 0.05, 0.03, 0.03, 0.04, 0.1, 0.25, 0.55, 0.75, 0.7, 0.75, 0.9, 1.0, 1.0, 0.95, 0.9, 0.95, 1.0, 0.95, 0.8, 0.6, 0.45, 0.3, 0.15];
export const CLOTHES = ["#2e4057", "#8d3b3b", "#3f6e4a", "#d9d4c7", "#1f1f24", "#6b4f8a", "#b9773a", "#4b7da8", "#9aa3ab", "#c2405a", "#e3c45c", "#355c5a"];
//: How busy a place is, by the rules' density (docs/city/rules.json): the default, or the busiest
//: hotspot the point (lon, lat) is in. ``kind`` is "walkers" or "traffic".
export function densityAt(R, lon, lat, kind) {
  const D = R.density;
  if (!D) return 1;
  let m = D.default?.[kind] ?? 1;
  for (const h of D.hotspots || []) {
    const [s, w, n, e] = h.bbox;
    if (lat >= s && lat <= n && lon >= w && lon <= e) m = Math.max(m, h[kind] ?? m);
  }
  return m;
}
//: The district in motion: ``at(ms, focus)`` lists the people out of doors and the vehicles on
//: the streets within reach of ``focus``, each where it is at that moment.
export class Crowd {
  constructor(R, streets, places, people, { seed = "district", timeAt, toLonLat = null }) {
    this.R = R; this.streets = streets; this.people = people; this.seed = seed; this.timeAt = timeAt; this.toLonLat = toLonLat;
    this.places = places; this.place = new Map(places.map((p) => [p.id, p]));
    this.nodes = places.length ? places.map((p) => p.node) : [];
    this.driveNodes = streets.nodes.map((n, i) => (n.drive ? i : -1)).filter((i) => i >= 0);
  }
  //: Where person p is at time t (and which way they face): null when indoors.
  personAt(p, t, focus, reach) {
    const day = t.day, minute = t.minute;
    let sched = daySchedule(this.R, p, day, t.weekday, this.places);
    let i = sched.findIndex((a) => minute >= a.start && minute < a.end);
    const travel = (a, b, depart) => {
      const from = this.place.get(a.place), to = this.place.get(b.place);
      if (!from || !to || from === to) return null;
      const drive = p.drives && Math.hypot(to.x - from.x, to.z - from.z) > 700;
      const mode = drive ? "drive" : "walk";
      const s = drive ? this.streets.nearest(from.x, from.z, "drive") : from.node, e = drive ? this.streets.nearest(to.x, to.z, "drive") : to.node;
      // Cheap first: neither end nor the line between them anywhere near the focus.
      if (distToSegment(focus.x, focus.z, from.x, from.z, to.x, to.z) > reach) return { far: true };
      const route = this.streets.route(s, e, mode);
      if (!route) return null;
      const speed = drive ? 9.5 : p.pace;
      const duration = route.length / speed / 60;
      return { route, depart, duration, mode, speed };
    };
    // Between two activities at different places: on the way, if the clock is in the journey.
    for (let k = Math.max(0, i - 1); k < sched.length - 1 && k <= i + 1; k += 1) {
      const a = sched[k], b = sched[k + 1];
      if (a.place === b.place) continue;
      const leg = travel(a, b, a.end);
      if (!leg || leg.far) continue;
      if (minute >= leg.depart && minute < leg.depart + leg.duration) {
        const d = (minute - leg.depart) * 60 * leg.speed;
        const pos = alongRoute(leg.route, d, leg.mode === "drive" ? DRIVE_LANE : (half) => half + 1.6 * (hash32(p.id) % 2 ? 1 : -1));
        return { ...pos, moving: true, mode: leg.mode, activity: `to ${b.kind}` };
      }
    }
    if (i < 0) return null;
    const a = sched[i];
    const place = this.place.get(a.place);
    if (!place) return null;
    if (a.kind === "break" && a.outside) {
      const r = rng(p.id, day, "break");
      return { x: place.x + (place.door?.nx ?? 0) * 2 + (r() - 0.5) * 3, z: place.z + (place.door?.nz ?? 0) * 2 + (r() - 0.5) * 3, yaw: r() * 6.28, moving: false, mode: "walk", activity: "on a break", at: place.door };
    }
    if (a.kind === "stroll" || (a.kind === "work" && a.outdoor)) return this.roaming(p, a, place, t, focus, reach);
    // Inside a shop near you: its staff behind the counter, its customers in front of it.
    if (place.inside && Math.hypot(place.x - focus.x, place.z - focus.z) < INDOOR_REACH_M) return indoorSpot(p, a, place, t);
    return null;
  }
  //: Out of doors at work or for a walk: a loop round the streets near the place, at the role's
  //: pace (a patrol car, a delivery round, a letter carrier's route, a street sweeper's crawl).
  roaming(p, a, place, t, focus, reach) {
    if (Math.hypot(place.x - focus.x, place.z - focus.z) > reach + 1500) return null;
    const leg = Math.floor((t.minute - a.start) / 12);
    const r = rng(p.id, t.day, a.kind, leg);
    const drive = p.drives && a.kind !== "stroll" && !/route/.test(a.outdoor || "") ;
    const mode = drive ? "drive" : "walk";
    const from = drive ? this.streets.nearest(place.x, place.z, "drive") : place.node;
    let to = null;
    for (let k = 0; k < 6 && to === null; k += 1) {
      const ang = r() * Math.PI * 2, dist = (drive ? 500 : 180) * (0.4 + r());
      to = this.streets.nearest(place.x + Math.cos(ang) * dist, place.z + Math.sin(ang) * dist, mode, 120);
    }
    const route = this.streets.route(from, to, mode);
    if (!route || route.length < 5) return null;
    const speed = drive ? (a.outdoor === "sweep" ? 2.2 : 8) : p.pace * (a.kind === "stroll" ? 0.8 : 1);
    const into = (t.minute - a.start - leg * 12) * 60 * speed;
    // Out and back along the same way.
    const d = into % (2 * route.length);
    const forward = d <= route.length;
    const along = forward ? d : 2 * route.length - d;
    const pos = alongRoute(route, along, drive ? (half, cls, park, i) => (forward ? 1 : -1) * DRIVE_LANE(half, cls, park, i, forward ? route : null) : (half) => (forward ? 1 : -1) * (half + 1.6));
    if (!forward) pos.yaw += Math.PI;
    return { ...pos, moving: true, mode, activity: a.kind === "stroll" ? "out for a walk" : `${this.R.jobs.roles[p.role].title.toLowerCase()} at work` };
  }
  //: Through traffic: trips that start in each 400 m square in each half minute, seeded by the
  //: square and the half minute -- so two browsers near each other draw the same cars.
  traffic(t, focus, reach) {
    const out = [];
    if (!this.driveNodes.length) return out;
    const SLOT = 30, CELL = 400;
    const secondsOfDay = t.minute * 60;
    const slot = Math.floor(t.ms / 1000 / SLOT);
    const density = TRAFFIC_BY_HOUR[Math.floor((t.gameMinute ?? t.minute) / 60) % 24];
    const cx = Math.floor(focus.x / CELL), cz = Math.floor(focus.z / CELL), rr = Math.ceil(reach / CELL);
    for (let i = -rr; i <= rr; i += 1) for (let j = -rr; j <= rr; j += 1) {
      const cell = `${cx + i},${cz + j}`;
      const nodes = this.cellDriveNodes(cx + i, cz + j, CELL);
      if (!nodes.length) continue;
      // A trip lasts up to four minutes; the slots that could still have a car on the road.
      for (let back = 0; back < 8; back += 1) {
        const s = slot - back;
        for (const trip of this.trips(cell, s, nodes, density)) {
          const { k, route, model, shade: colourRoll } = trip;
          const elapsed = (t.ms / 1000 - s * SLOT) - k * 3;
          const speedFor = (cls) => SPEED_MS[cls] * (model === "bus" || model === "box_truck" ? 0.75 : 0.85);
          // Distance along with each stretch at its own class's speed.
          let d = 0, left = elapsed;
          for (let q = 1; q < route.pts.length && left > 0; q += 1) {
            const seg = route.s[q] - route.s[q - 1], v = speedFor(route.classes[q - 1]);
            const tt = seg / v;
            if (tt <= left) { d += seg; left -= tt; } else { d += left * v; left = 0; }
          }
          if (elapsed < 0 || d >= route.length) continue;
          const pos = alongRoute(route, d, DRIVE_LANE);
          if (Math.hypot(pos.x - focus.x, pos.z - focus.z) > reach) continue;
          out.push({ id: `car:${cell}:${s}:${k}`, ...pos, model, moving: true, shade: colourRoll, speed: speedFor(pos.cls || "residential"), secondsOfDay });
        }
      }
    }
    return out;
  }
  //: The trips that start in a square in a half minute: decided once, kept a while.
  trips(cell, s, nodes, density) {
    this._trips ??= new Map();
    const key = `${cell}:${s}`;
    let list = this._trips.get(key);
    if (list) return list;
    list = [];
    const r = rng(this.seed, "traffic", cell, s);
    const busy = this.densityOfCell(cell, 400, "traffic");
    const count = Math.floor(density * busy * Math.min(3, nodes.length / 40) + r());
    for (let k = 0; k < count; k += 1) {
      const a = nodes[Math.floor(r() * nodes.length)];
      const ang = r() * Math.PI * 2, dist = 300 + r() * 700;
      const na = this.streets.nodes[a];
      const b = this.streets.nearest(na.x + Math.cos(ang) * dist, na.z + Math.sin(ang) * dist, "drive", 200);
      const roll = r();
      let model = TRAFFIC_MIX[0][0];
      for (let m = 0, acc = 0; m < TRAFFIC_MIX.length; m += 1) { acc += TRAFFIC_MIX[m][1]; if (roll <= acc) { model = TRAFFIC_MIX[m][0]; break; } }
      const shade = r();
      if (b === null || b === a) continue;
      const route = this.streets.route(a, b, "drive");
      if (route) list.push({ k, route, model, shade });
    }
    if (this._trips.size > 4000) this._trips.delete(this._trips.keys().next().value);
    this._trips.set(key, list);
    return list;
  }
  cellDriveNodes(i, j, CELL) {
    this._cells ??= new Map();
    const key = `${i},${j}`;
    let list = this._cells.get(key);
    if (!list) {
      list = this.driveNodes.filter((n) => { const p = this.streets.nodes[n]; return Math.floor(p.x / CELL) === i && Math.floor(p.z / CELL) === j; });
      this._cells.set(key, list);
    }
    return list;
  }
  //: Everyone out of doors and every vehicle within ``reach`` of ``focus`` at ``ms``.
  //: The rules' density over a square (its middle), cached.
  densityOfCell(cell, CELL, kind) {
    if (!this.toLonLat || !this.R.density) return 1;
    this._density ??= new Map();
    const key = `${kind}:${CELL}:${cell}`;
    if (!this._density.has(key)) {
      const [i, j] = cell.split(",").map(Number);
      const [lon, lat] = this.toLonLat((i + 0.5) * CELL, (j + 0.5) * CELL);
      this._density.set(key, densityAt(this.R, lon, lat, kind));
    }
    return this._density.get(key);
  }
  //: Street life: the people on the pavements who are not the district's residents at their
  //: business -- passers-by, shoppers, people out for the air. So many to a 150 m square of
  //: streets by the hour and the place (rules.json density), each walking out and back along a
  //: way of a few hundred metres for ten minutes or so, and seeded by the square and the ten
  //: minutes, so two browsers draw the same people. The residents' own days are too thin on the
  //: ground to fill a street: a thousand of them over five kilometres of city left it empty.
  streetLife(t, focus, reach) {
    const D = this.R.density, out = [];
    if (!D) return out;
    const CELL = 150, GEN = 600, tsec = t.ms / 1000, hour = WALK_BY_HOUR[Math.floor((t.gameMinute ?? t.minute) / 60) % 24];
    const cx = Math.floor(focus.x / CELL), cz = Math.floor(focus.z / CELL), rr = Math.ceil(reach / CELL);
    this._walkers ??= new Map();
    for (let i = -rr; i <= rr; i += 1) for (let j = -rr; j <= rr; j += 1) {
      const ci = cx + i, cj = cz + j;
      if (Math.hypot((ci + 0.5) * CELL - focus.x, (cj + 0.5) * CELL - focus.z) > reach + CELL) continue;
      const nodes = this.cellDriveNodes(ci, cj, CELL);
      if (!nodes.length) continue;
      const cell = `${ci},${cj}`;
      const count = Math.round((D.walkers_per_cell || 0) * this.densityOfCell(cell, CELL, "walkers") * hour * Math.min(1, nodes.length / 10));
      for (let k = 0; k < count; k += 1) {
        // Each walker's ten minutes begin at its own moment, so they do not all change at once.
        const gen = Math.floor((tsec + k * 47) / GEN), key = `${cell}:${k}:${gen}`;
        let w = this._walkers.get(key);
        if (w === undefined) {
          const r = rng(this.seed, "walk", key);
          const a = nodes[Math.floor(r() * nodes.length)], na = this.streets.nodes[a];
          const ang = r() * Math.PI * 2, dist = 120 + r() * 300;
          const b = this.streets.nearest(na.x + Math.cos(ang) * dist, na.z + Math.sin(ang) * dist, "walk", 150);
          const route = b === null || b === a ? null : this.streets.route(a, b, "walk");
          w = route && route.length > 20 ? { key, route, start: gen * GEN - k * 47, phase: r() * route.length * 2, pace: 1.05 + r() * 0.5,
            side: r() < 0.5 ? 1 : -1, person: { id: `walk:${key}`, height: 1.55 + r() * 0.35, pace: 1.05 + r() * 0.5, uniform: CLOTHES[Math.floor(r() * CLOTHES.length)] } } : null;
          if (this._walkers.size > 6000) this._walkers.delete(this._walkers.keys().next().value);
          this._walkers.set(key, w);
        }
        if (!w) continue;
        const pos = this.walkerAt(w, tsec);
        if (Math.hypot(pos.x - focus.x, pos.z - focus.z) > reach) continue;
        out.push({ id: w.person.id, person: w.person, walker: w, ...pos });
      }
    }
    return out;
  }
  //: Where a passer-by is at ``tsec``: out and back along the way, on the pavement.
  walkerAt(w, tsec) {
    const L = w.route.length, d = (w.phase + (tsec - w.start) * w.pace) % (2 * L), forward = d <= L;
    const pos = alongRoute(w.route, forward ? d : 2 * L - d, (half) => (forward ? 1 : -1) * w.side * (half + 1.7));
    if (!forward) pos.yaw += Math.PI;
    return { ...pos, moving: true, mode: "walk", activity: "passing by" };
  }
  at(ms, focus, reach = this.R.routine.visible_radius_m) {
    const t = this.timeAt(ms);
    const people = [], vehicles = [];
    for (const p of this.people) {
      const s = this.personAt(p, t, focus, reach);
      if (!s || Math.hypot(s.x - focus.x, s.z - focus.z) > reach) continue;
      const entry = { id: p.id, person: p, ...s };
      if (s.mode === "drive") vehicles.push({ ...entry, model: p.role === "police" ? "patrol" : p.role === "taxi_driver" ? "taxi" : p.role === "bus_driver" ? "bus" : p.role === "delivery_driver" ? "delivery_van" : p.role === "street_cleaner" ? "box_truck" : "sedan", shade: (hash32(p.id) % 1000) / 1000 });
      else people.push(entry);
    }
    vehicles.push(...this.traffic(t, focus, reach));
    people.push(...this.streetLife(t, focus, Math.min(reach, this.R.density?.walk_radius_m ?? reach)));
    return { time: t, people, vehicles };
  }
}
export const INDOOR_REACH_M = 70;
//: Who works the counter in a shop (the rest are in the back, or not in a shop at all).
export const COUNTER_ROLES = new Set(["barista", "baker", "cook", "server", "bartender", "clerk", "grocer", "pharmacist", "pharmacy_tech",
  "stylist", "teller", "laundry_attendant", "attendant", "housekeeper", "night_auditor", "security_guard"]);
//: Where a shop's counter is: so far in from its front (``inside``: the front's middle, the inward
//: normal, half its width and its depth).
//: How much of a shopper's time inside goes on looking round the shelves, not at the counter.
export const BROWSE_SHARE = 0.6;
//: The pace someone walks about a shop's floor at (m/s).
export const INDOOR_WALK_MS = 1.0;
export function counterLine(inside) {
  const counter = Math.min(Math.max(1.6, inside.depth * 0.42), 3.4);
  return { counter, staff: counter + 0.85, back: Math.min(inside.depth - 0.7, counter + 2.6), front: Math.max(0.8, counter - 1.1), width: Math.max(0.5, inside.half - 0.7) };
}
//: How many customers a shop holds at once. The floor is the building's footprint (one storey of
//: it, ``place.area``), of which SHOP_FLOOR_SHARE is the shop floor -- the rest is the counter,
//: the kitchen, the stock room -- at so many m² a customer by the kind of shop (the building
//: code's occupant loads: about 15 ft² a diner seated, 60 ft² a shopper in a store, 100 ft² a
//: client of a bank, a salon or a clinic), never more than SHOP_CAP_MAX. At least one. People
//: were let in without limit: twenty in a café that seats eight, standing in one another
//: (2026-11-14).
//:
//: What a shop holds and what of it is drawn are two numbers. The drawn shop floor is the strip
//: behind the modelled front -- often one short wall of a large building -- and has places for
//: ``shopSeen`` customers: a lane each, a shoulder's width apart, in as many rows as there is
//: depth before the counter, so nobody stands in anybody. The first rule let in only as many as
//: could be drawn, and a 327 m² convenience store held two: a quarter of the Marina's visits
//: were turned away at the door. The rest of those a shop holds are further in, among the
//: aisles, and not drawn (as the staff beyond the counter's lanes are in the back).
export const SHOP_FLOOR_SHARE = 0.5, SHOP_CAP_MAX = 40, SHOP_LANE_M = 0.6, SHOP_ROW_M = 0.9, SHOP_ROW_GAP_M = 0.45, SHOP_DEFAULT_AREA_M2 = 80;
export const SHOP_M2_PER_PERSON = { food: 1.4, retail: 5.6, service: 9.3 };
const SHOP_SERVICE = new Set(["bank", "barber", "salon", "beauty", "nail_salon", "spa", "clinic", "dentist", "optician", "vet", "pet_grooming",
  "laundry", "dry_cleaner", "staffing", "print_ship", "law_office", "gym"]);
const SHOP_RETAIL = new Set(["auto_parts", "bike", "books", "clothing", "convenience", "deli", "electronics", "phone_store", "florist", "fuel", "gallery", "gifts",
  "grocery", "hardware", "home", "jewelry", "liquor", "pet", "pharmacy", "shoes", "shop", "smoke_shop", "toys", "wine_shop", "supermarket"]);
export function shopGroup(kind) { return SHOP_SERVICE.has(kind) ? "service" : SHOP_RETAIL.has(kind) ? "retail" : "food"; }
//: The lanes a shop's customers keep to (along the front, SHOP_LANE_M apart): their number.
export function shopLanes(inside) {
  if (!inside) return SHOP_CAP_MAX;
  const L = counterLine(inside);
  return Math.max(1, Math.floor((2 * L.width) / SHOP_LANE_M) + 1);
}
export function shopCapacity(place) {
  if (!place) return 0;
  const area = place.area > 0 ? place.area : SHOP_DEFAULT_AREA_M2;
  // A place of several shops: the roomiest kind's load (a deli and café counts as the café).
  const per = Math.min(...(place.shops?.length ? place.shops : ["shop"]).map((k) => SHOP_M2_PER_PERSON[shopGroup(k)]));
  const byFloor = Math.floor((area * SHOP_FLOOR_SHARE) / per);
  return Math.max(1, Math.min(SHOP_CAP_MAX, byFloor));
}
//: The rows of customers the drawn floor has depth for, between the door and the counter.
export function shopRows(inside) {
  if (!inside) return 1;
  const L = counterLine(inside);
  return Math.max(1, Math.floor((L.front + 0.4 - 0.6) / SHOP_ROW_M));
}
//: How many of a shop's customers are drawn: a place each on the floor behind its front.
export function shopSeen(place) {
  if (!place?.inside) return SHOP_CAP_MAX;
  return Math.min(shopCapacity(place), shopLanes(place.inside) * shopRows(place.inside));
}
//: Someone inside a shop: staff along the counter a step at a time (now and then to the back for
//: stock), customers waiting in front of it or at a table. Null for anyone else indoors.
//: ``lane`` ({k, n}): the place on the floor they were given (fleet.mjs City.admit for a
//: customer, the staff's order for staff): they keep to their own lane along the front, moving
//: only toward and away from the counter in it, so two are never in the same spot.
export function indoorSpot(p, a, place, t, lane = null) {
  const I = place.inside, L = counterLine(I);
  const tx = -I.nz, tz = I.nx;   // along the front
  const sec = t.minute * 60, slot = Math.floor(sec / 18);
  const staff = a.kind === "work" && COUNTER_ROLES.has(p.role);
  const customer = (a.kind === "errand" || a.kind === "meal" || a.kind === "evening") && place.shops.length;
  if (!staff && !customer) return null;
  const frame=place.diningFrame, dining=frame?.restaurant;
  if(dining){
    const index=lane?.k ?? hash32(p.id)%12;
    const seat=customer && a.kind!=="errand" ? dining.seats[index] : null;
    const depth=staff ? dining.counterZ+.67+index*.62 : dining.counterZ-.60-index*.64;
    if(!seat && (depth<.45 || depth>dining.depth-.9))return null;
    const pos=seat?frame.at(seat.z,seat.x):frame.at(depth,dining.aisle);
    return {...pos,yaw:Math.atan2(frame.I.nx,frame.I.nz)+(seat?seat.yaw:staff?0:Math.PI),moving:false,mode:"walk",indoors:place.id,
      ...(seat?{gesture:{kind:"sit",f:1}}:{}),activity:seat?"at a table":staff?"behind the counter":"at the counter"};
  }
  const n = lane ? Math.max(1, Math.floor((2 * L.width) / SHOP_LANE_M) + 1) : 0;
  const laneAt = lane ? (n > 1 ? -L.width + ((lane.k % n) * (2 * L.width)) / (n - 1) : 0) : null;
  // A customer's row: with depth for more than one, each keeps to a band of it (the first by
  // the window, the last at the counter), a step clear of the next.
  const rows = lane && customer ? shopRows(I) : 1, row = rows > 1 ? Math.floor(lane.k / n) % rows : 0;
  const lo = 0.6, hi = L.front + 0.4, bandH = (hi - lo) / rows;
  const inRow = (deep) => (rows > 1 ? lo + row * bandH + Math.max(0, Math.min(1, (deep - lo) / (hi - lo))) * (bandH - SHOP_ROW_GAP_M) : deep);
  const spot = (k) => {
    const r = rng(p.id, t.day, k);
    const along = () => (laneAt !== null ? laneAt + (r() - 0.5) * 0.12 : (r() - 0.5) * 2 * L.width);
    if (staff) return r() < 0.15 ? [along(), L.back] : [along(), L.staff];
    if (laneAt !== null) {
      // In their own lane: about the shelves most of the time, then at the counter to pay; or (a
      // meal) at a table toward the window.
      if (a.kind === "errand" && r() < BROWSE_SHARE) return [along(), 0.6 + r() * Math.max(0.2, L.counter - 1.1)];
      return a.kind === "errand" ? [along(), L.front + r() * 0.4] : [along(), 0.7 + r() * Math.max(0.2, L.front - 0.6)];
    }
    // Customers: about the shop floor looking at what is on the shelves most of the time, then at
    // the counter to pay; or (a meal) a table further toward the window.
    if (a.kind === "errand" && r() < BROWSE_SHARE) return [(r() - 0.5) * 2 * L.width, 0.6 + r() * Math.max(0.2, L.counter - 1.1)];
    return a.kind === "errand" ? [(r() - 0.5) * 2 * L.width, L.front + r() * 0.4] : [(r() - 0.5) * 2 * L.width, 0.7 + r() * Math.max(0.2, L.front - 0.6)];
  };
  const [a0, e0] = spot(slot - 1), [a1, e1] = spot(slot);
  const d0 = staff ? e0 : inRow(e0), d1 = staff ? e1 : inRow(e1);
  // (From one spot to the next at a walk, however far: every move took 3.5 s, so a customer
  // crossed a deep shop at a run, sliding. A walk across the floor takes as long as it is.)
  const f = Math.min(1, (sec - slot * 18) / Math.max(1.5, Math.min(16, Math.hypot(a1 - a0, d1 - d0) / INDOOR_WALK_MS)));
  const along = a0 + (a1 - a0) * f, deep = d0 + (d1 - d0) * f;
  const moving = f < 1 && Math.hypot(a1 - a0, d1 - d0) > 0.2;
  // Facing out over the counter (staff), or in toward it (customers).
  const yaw = staff ? Math.atan2(I.nx, I.nz) : Math.atan2(-I.nx, -I.nz);
  const browsing = a.kind === "errand" && d1 < L.front - 0.05;
  return { x: I.x + tx * along + I.nx * deep, z: I.z + tz * along + I.nz * deep, yaw: moving ? Math.atan2(-(tx * (a1 - a0) + I.nx * (d1 - d0)), -(tz * (a1 - a0) + I.nz * (d1 - d0))) : browsing ? (rng(p.id, slot)() < 0.5 ? Math.atan2(-tx, -tz) : Math.atan2(tx, tz)) : yaw,
    moving, mode: "walk", indoors: place.id, activity: staff ? "behind the counter" : browsing ? "looking round the shop" : a.kind === "errand" ? "at the counter" : "at a table" };
}
export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
