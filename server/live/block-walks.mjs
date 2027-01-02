// Nobody crosses where no stripes are painted (docs/226). A way on foot is laid by fleet.mjs paveFor from
// the map's streets; here the ground under it is looked at before anyone sets out on it, and where it
// goes over a street with no stripes under it, it is worked out again: along the sidewalks' own lines
// to the nearest crossing that has some, over that, and on (tools/unreal/block_walks.py laid the lines).
// Where no painted crossing leads, the walk is not made at all.
import { gunzipSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hash32 } from "../../docs/city/people.mjs";
import { LOOK } from "./stripes.mjs";

export const WALKS_SCHEMA = "kerbside.live_block_walks/1";
export const DEFAULT_WALKS = resolve(dirname(fileURLToPath(import.meta.url)), "block-walks.json.gz");
//: ``on_m``: how far a walk's end may be from a sidewalk's line; ``kerb_m``: the same for a point at the kerb; ``wait_m``: what a crossing
//: costs besides its length, so that nobody goes over and back to save a step; ``over_m``: how much of a crossing's line is sidewalk, at
//: either end; ``taste``: people do not all know the one shortest way: to each of them a block, or a side of a street, may be so much longer
//: than it is; ``free_m``: a way this long is anybody's own, however it was planned; ``lane_m``: a driveway's mouth is waited at from so far back; ``side_m``: how far apart two go over one crossing.
export const WALK = Object.freeze({ on_m: 9, kerb_m: 12, wait_m: 12, over_m: 0.7, lane_m: 0.9, side_m: 0.8, cell_m: 16, taste: 0.35, free_m: 120 });

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function readWalks(path, opts) {
  path ??= DEFAULT_WALKS;
  if (!existsSync(path)) return null;
  const doc = JSON.parse(gunzipSync(readFileSync(path)).toString());
  if (doc.schema !== WALKS_SCHEMA) throw new Error(`${path} is not a ${WALKS_SCHEMA} file`);
  return new BlockWalks(doc, opts);
}

export class BlockWalks {
  //: ``stripes``: stripes.mjs; ``onRoad(x, z)``: true, false, or null where nobody has drawn the ground; ``streets``: people.mjs Streets, for the lights.
  constructor(doc, { stripes, onRoad, streets = null, inWall = null }) {
    this.inWall = inWall;
    this.stripes = stripes; this.onRoad = onRoad; this.streets = streets;
    this.stats = { looked: 0, kept: 0, changed: 0, nowhere: 0, longer_m: 0 };
    this.lanes = new Map(Object.entries(doc.lanes || {}).map(([k, text]) => [k, Buffer.from(text, "base64")])); this.r = doc.r || 0.5;
    const pairs = (xz) => Array.from({ length: xz.length / 2 }, (_, i) => [xz[i * 2] / 100, xz[i * 2 + 1] / 100]);
    this.rings = doc.rings.map((q, id) => {
      const p = pairs(q.xz), n = p.length, s = [0];
      for (let i = 1; i < n; i += 1) s.push(s[i - 1] + dist(p[i - 1], p[i]));
      // Toward the houses at each point: square to the line, between the two pieces that meet there.
      const normal = p.map((_, i) => {
        const a = p[q.closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = p[q.closed ? (i + 1) % n : Math.min(n - 1, i + 1)], L = dist(a, b) || 1;
        return [(-(b[1] - a[1]) / L) * q.in, ((b[0] - a[0]) / L) * q.in];
      });
      return { id, p, s, normal, a: q.a.map((v) => v / 100), b: q.b.map((v) => v / 100), closed: Boolean(q.closed), length: s[n - 1] + (q.closed ? dist(p[n - 1], p[0]) : 0), nodes: [] };
    });
    // Where a line is left for a crossing (or another line of its block), and from there where to.
    this.nodes = []; this.ties = [];
    const node = (on) => {
      const ring = this.rings[on[0]], s = ring.s[on[1]];
      let q = ring.nodes.find((k) => this.nodes[k].s === s);
      if (q === undefined) { q = this.nodes.length; this.nodes.push({ ring: on[0], s, to: [] }); ring.nodes.push(q); }
      return q;
    };
    const free = () => { this.nodes.push({ ring: -1, s: 0, to: [] }); return this.nodes.length - 1; };
    const join = (a, b, pts, over) => {
      const t = this.ties.length, m = pts.slice(1).reduce((d, q, i) => d + dist(q, pts[i]), 0);
      this.ties.push({ pts, over, m }); this.nodes[a].to.push({ node: b, tie: t, way: 1, cost: m + (over ? WALK.wait_m : 0) }); this.nodes[b].to.push({ node: a, tie: t, way: -1, cost: m + (over ? WALK.wait_m : 0) });
    };
    const ends = doc.ties.map((t) => {
      const pts = pairs(t.xz), at = [t.from, t.to].map((on) => (on ? node(on) : free()));
      join(at[0], at[1], pts, t.over || null);
      return [[at[0], pts[0]], [at[1], pts[pts.length - 1]]];
    });
    // (Over an island from one crossing's end to another's: both told as [crossing, end].)
    for (const [[t, e], [t2, e2]] of doc.islands || []) { const [a, p] = ends[t][e], [b, q] = ends[t2][e2]; join(a, b, [p, q], null); }
    for (const [a, b] of doc.steps || []) join(node(a), node(b), [this.rings[a[0]].p[a[1]], this.rings[b[0]].p[b[1]]], null);
    for (const ring of this.rings) {
      ring.nodes.sort((a, b) => this.nodes[a].s - this.nodes[b].s);
      ring.nodes.forEach((a, i) => {
        const b = ring.nodes[i + 1] ?? (ring.closed && ring.nodes.length > 1 ? ring.nodes[0] : undefined);
        if (b === undefined) return;
        const m = this.nodes[b].s - this.nodes[a].s, L = m > 0 ? m : m + ring.length;
        this.nodes[a].to.push({ node: b, way: 1, cost: L }); this.nodes[b].to.push({ node: a, way: -1, cost: L });
      });
    }
    // The lines' pieces by where they are.
    this.grid = new Map();
    for (const ring of this.rings) for (let i = 0; i < ring.p.length - (ring.closed ? 0 : 1); i += 1) {
      const a = ring.p[i], b = ring.p[(i + 1) % ring.p.length], C = WALK.cell_m;
      for (let u = Math.floor(Math.min(a[0], b[0]) / C); u <= Math.floor(Math.max(a[0], b[0]) / C); u += 1) for (let v = Math.floor(Math.min(a[1], b[1]) / C); v <= Math.floor(Math.max(a[1], b[1]) / C); v += 1) {
        const k = (u + 32768) * 65536 + v + 32768;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push([ring, i]);
      }
    }
  }
  //: Whether (x, z) is a street's roadway: not a driveway's, nor a parking lot's. Null where nobody has drawn the ground.
  street(x, z) {
    const road = this.onRoad(x, z);
    return road === true ? !this.lane(x, z) : road;
  }
  lane(x, z) {
    const i = Math.floor(x / 250), j = Math.floor(z / 250), bits = this.lanes.get(`${i}:${j}`);
    if (!bits) return false;
    const k = Math.floor((z - j * 250) / this.r) * (250 / this.r) + Math.floor((x - i * 250) / this.r);
    return Boolean(bits[k >> 3] & (1 << (k & 7)));
  }

  //: The nearest point of a sidewalk's line to ``p`` that can be walked to from it: {ring, s, at, m}, or null.
  on(p, reach) {
    const C = WALK.cell_m, n = Math.ceil(reach / C), u = Math.floor(p[0] / C), v = Math.floor(p[1] / C), found = new Map();
    for (let i = u - n; i <= u + n; i += 1) for (let j = v - n; j <= v + n; j += 1) for (const [ring, k] of this.grid.get((i + 32768) * 65536 + j + 32768) || []) {
      const a = ring.p[k], b = ring.p[(k + 1) % ring.p.length], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)), at = lerp(a, b, t), m = dist(p, at), was = found.get(ring.id);
      if (m <= reach && (!was || m < was.m)) found.set(ring.id, { ring: ring.id, s: ring.s[k] + Math.sqrt(L2) * t, at, m });
    }
    // (Out of a car by the curb one is in the street already: the sidewalk beside it.)
    const most = this.street(p[0], p[1]) === true ? LOOK.bare_m : 1;
    let spare = null;                                                // (only through a house: a door in a court)
    for (const q of [...found.values()].sort((a, b) => a.m - b.m)) if (this.stripes.bare([p, q.at], (x, z) => this.street(x, z)) < most) { if (this.through([p, q.at]) <= 2) return q; spare ??= q; }
    return spare;
  }

  //: The shortest way from ``a`` to ``b`` (``on``'s): its legs [{ring, from, to, way} | {tie, way}], or null where no painted crossing leads there.
  legs(a, b, who = null) {
    // (Hundreds of ways between the same few shops were one line along one curb, 28 people on 50 m. docs/226.)
    const dear = who === null ? () => 1 : (kind, id) => 1 + WALK.taste * ((hash32(who, kind, id) % 1000) / 999);
    const ringDear = new Map(), of = (ring) => { let v = ringDear.get(ring); if (v === undefined) ringDear.set(ring, v = dear("ring", ring)); return v; };
    const round = (ring, s, t, way) => { const m = (t - s) * way; return m >= -1e-9 ? m : this.rings[ring].closed ? m + this.rings[ring].length : Infinity; };
    const best = new Map(), from = new Map(), open = [];      // (a small heap: [cost, node])
    const push = (c, k) => { let i = open.push([c, k]) - 1; while (i > 0) { const up = (i - 1) >> 1; if (open[up][0] <= open[i][0]) break; [open[up], open[i]] = [open[i], open[up]]; i = up; } };
    const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { let k = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < open.length && open[c][0] < open[k][0]) k = c; if (k === i) break; [open[k], open[i]] = [open[i], open[k]]; i = k; } } return top; };
    const reach = (k, c, how) => { if (c < (best.get(k) ?? Infinity)) { best.set(k, c); from.set(k, how); push(c, k); } };
    //: The next place the line is left at, either way from ``q``.
    const beside = (q) => { const out = []; for (const way of [1, -1]) { let k = null, m = Infinity; for (const n of this.rings[q.ring].nodes) { const d = round(q.ring, q.s, this.nodes[n].s, way); if (d < m) { m = d; k = n; } } if (k !== null) out.push({ node: k, way, m }); } return out; };
    let end = null, most = Infinity;
    if (a.ring === b.ring) for (const way of [1, -1]) { const m = round(a.ring, a.s, b.s, way); if (m * of(a.ring) < most) { most = m * of(a.ring); end = { legs: [{ ring: a.ring, from: a.s, to: b.s, way }] }; } }
    for (const q of beside(a)) reach(q.node, q.m * of(a.ring), { leg: { ring: a.ring, from: a.s, to: this.nodes[q.node].s, way: q.way } });
    const last = new Map(beside(b).map((q) => [q.node, { ring: b.ring, from: this.nodes[q.node].s, to: b.s, way: -q.way, m: q.m * of(b.ring) }]));
    while (open.length) {
      const [c, k] = pop();
      if (c >= most) break;
      if (c > best.get(k)) continue;
      const fin = last.get(k);
      if (fin && c + fin.m < most) { most = c + fin.m; end = { at: k, fin }; }
      for (const e of this.nodes[k].to) reach(e.node, c + e.cost * (e.tie === undefined ? of(this.nodes[k].ring) : 1), { was: k, leg: e.tie === undefined ? { ring: this.nodes[k].ring, from: this.nodes[k].s, to: this.nodes[e.node].s, way: e.way } : { tie: e.tie, way: e.way } });
    }
    if (!end) return null;
    if (end.legs) return end.legs;
    const legs = [end.fin];
    for (let k = end.at; k !== undefined;) { const q = from.get(k); legs.unshift(q.leg); k = q.was; }
    return legs.filter((l) => l.tie !== undefined || Math.abs(l.from - l.to) > 1e-6);
  }

  //: The points along ``legs``, kept to ``k`` (0 the street's side of the sidewalk, 1 the houses'), and where on them each crossing is.
  path(legs, k) {
    const pts = [], over = [], put = (q) => { if (!pts.length || dist(q, pts[pts.length - 1]) > 0.05) pts.push(q); };
    for (const leg of legs) {
      if (leg.tie !== undefined) {
        const t = this.ties[leg.tie], p = leg.way > 0 ? t.pts : t.pts.slice().reverse();
        if (!t.over) { p.forEach(put); continue; }
        const L = dist(p[0], p[1]) || 1, off = (k - 0.5) * 2 * WALK.side_m, n = [-(p[1][1] - p[0][1]) / L, (p[1][0] - p[0][0]) / L];
        put([p[0][0] + n[0] * off, p[0][1] + n[1] * off]); over.push({ tie: t, from: pts.length - 1 }); put([p[1][0] + n[0] * off, p[1][1] + n[1] * off]);
        continue;
      }
      const R = this.rings[leg.ring], n = R.p.length, at = (i) => { const m = R.a[i] + R.b[i], o = m > 0 ? -R.a[i] + m * k : 0; return [R.p[i][0] + R.normal[i][0] * o, R.p[i][1] + R.normal[i][1] * o]; };
      const between = (s) => { let i = R.s.length - 1; while (i > 0 && R.s[i] > s + 1e-9) i -= 1; const j = (i + 1) % n, L = (i + 1 < n ? R.s[i + 1] : R.length) - R.s[i] || 1; return lerp(at(i), at(R.closed || i + 1 < n ? j : i), Math.max(0, Math.min(1, (s - R.s[i]) / L))); };
      put(between(leg.from));
      const gone = (i) => { const m = (R.s[i] - leg.from) * leg.way; return m > 1e-6 ? m : R.closed ? m + R.length : -1; }, whole = ((leg.to - leg.from) * leg.way + (R.closed ? R.length : 0)) % R.length || Math.abs(leg.to - leg.from);
      R.s.map((_, i) => [gone(i), i]).filter(([m]) => m > 0 && m < whole - 1e-6).sort((a, b) => a[0] - b[0]).forEach(([, i]) => put(at(i)));
      put(between(leg.to));
    }
    return { pts, over };
  }

  //: The junction whose light a crossing goes by: {node, bearing, signal}, as people.mjs pavementRoute says it.
  light(tie, a, b) {
    if (tie.node === undefined) {
      tie.node = null;
      const S = this.streets, x = (tie.pts[0][0] + tie.pts[1][0]) / 2, z = (tie.pts[0][1] + tie.pts[1][1]) / 2;
      let near = 30;
      for (let i = 0; i < (S?.nodes.length || 0); i += 1) {
        const q = S.nodes[i], d = Math.hypot(q.x - x, q.z - z);
        if (d < near && new Set((S.edges[i] || []).filter((e) => e.half > 0).map((e) => e.to)).size >= 3) { near = d; tie.node = i; }
      }
      tie.signal = tie.node !== null && S.edges[tie.node].some((e) => e.cls === "arterial" || e.cls === "freeway");
    }
    return { node: tie.node ?? undefined, bearing: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), signal: Boolean(tie.signal) };
  }

  //: How much of a way lies in houses (m): from a door a step or two, never round a corner through the building.
  through(pts) {
    if (!this.inWall) return 0;
    let m = 0;
    for (let i = 1; i < pts.length; i += 1) { const L = dist(pts[i - 1], pts[i]), n = Math.ceil(L / 0.5); for (let j = 0; j < n; j += 1) { const q = lerp(pts[i - 1], pts[i], (j + 0.5) / n); if (this.inWall(q[0], q[1])) m += L / n; } }
    return m;
  }
  took(pave, out) { this.stats.changed += 1; this.stats.longer_m += out.length - pave.length; return out; }

  //: Where along a way somebody is out of their own building, and where in at the other end: {from, to} (m). A door that lies in a court
  //: behind the house is gone to through the house: in at the front, and not seen walking through the rooms.
  outside(pave) {
    const P = pave.pts, S = pave.s, L = pave.length, out = { from: 0, to: L }, END = 30, LEAST = 5;
    if (!this.inWall || P.length < 2) return out;
    const at = (d) => { let i = 0; while (i + 2 < P.length && S[i + 1] < d) i += 1; return lerp(P[i], P[i + 1], Math.max(0, Math.min(1, (d - S[i]) / (S[i + 1] - S[i] || 1)))); };
    for (const back of [false, true]) {
      let m = 0, deep = 0;
      for (let d = 0; d <= Math.min(END, L / 2); d += 0.5) { const q = at(back ? L - d : d); if (this.inWall(q[0], q[1])) { m += 0.5; deep = d; } }
      if (m >= LEAST) { if (back) out.to = L - deep; else out.from = deep; }
    }
    return out;
  }
  //: The longest piece of street (not driveway) a way goes over without stripes (m).
  bare(pts) { return this.stripes.bare(pts, (x, z) => this.street(x, z)); }

  //: ``pave`` (fleet.mjs paveFor: {pts, s, length, crossings}) as it may be walked: itself where there are stripes under it wherever it
  //: crosses a street; else worked out again by the painted crossings; else {...pave, nowhere: true}. ``k``: whereabouts on the sidewalk they keep (0..1).
  //: ``from``, ``to``: where the way is drawn in from and to (fleet.mjs walkEnds: a parked car, a stop's pole), which may lie across a street from it.
  mend(pave, { k = 0.5, from = null, to = null, who = null } = {}) {
    const whole = this.withEnds(pave, from, to);
    if (whole === pave) return this.mended(pave, k, who);
    const out = this.mended(whole, k, who);
    return out === whole ? pave : out;
  }
  withEnds(pave, from, to) {
    const P = pave?.pts;
    if (!P?.length) return pave;
    const off = (a, q) => (a && Number.isFinite(a.x) ? dist([a.x, a.z], q) : 0), A = off(from, P[0]) > LOOK.side_m, B = off(to, P[P.length - 1]) > LOOK.side_m && !pave.blocked;
    if (!A && !B) return pave;
    const pts = [...(A ? [[from.x, from.z]] : []), ...P, ...(B ? [[to.x, to.z]] : [])], s = [0];
    for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + dist(pts[i - 1], pts[i]));
    const on = A ? s[1] : 0;
    return { ...pave, pts, s, length: s[s.length - 1], halves: pts.map(() => 0), classes: pts.map(() => null), crossings: (pave.crossings || []).map((c) => ({ ...c, s0: c.s0 + on, s1: c.s1 + on })) };
  }
  mended(pave, k, who = null) {
    if (!pave?.pts || pave.pts.length < 2 || !(pave.length > 1)) return pave;
    this.stats.looked += 1;
    const street = (x, z) => this.street(x, z), P = pave.pts, S = pave.s;
    // (Planned closer than it is held to: they step aside for each other on it.)
    const own = this.stripes.bare(P, street);
    if (own <= LOOK.plan_m && !(who !== null && pave.length > WALK.free_m)) { this.stats.kept += 1; return pave; }
    const at = (d) => { let i = 0; while (i + 2 < P.length && S[i + 1] < d) i += 1; return lerp(P[i], P[i + 1], Math.max(0, Math.min(1, (d - S[i]) / (S[i + 1] - S[i] || 1)))); };
    // Every stretch of street on it, and whether there are stripes all the way.
    const runs = [], step = LOOK.step_m, n = Math.ceil(pave.length / step);
    for (let i = 0, run = null; i <= n; i += 1) {
      const d = Math.min(pave.length, i * step), q = at(d);
      if (street(q[0], q[1]) !== true) { run = null; continue; }
      if (!run) runs.push(run = { a: d, b: d, bare: 0, worst: 0 });
      run.b = d; run.bare = this.stripes.near(q[0], q[1]) === false ? run.bare + step : 0; run.worst = Math.max(run.worst, run.bare);
    }
    const bad = runs.filter((r) => r.worst > LOOK.plan_m);
    const free = !bad.length;                                          // (nothing wrong with it: only their own way instead)
    if (free) bad.push({ a: Infinity, b: -Infinity });
    // From the sidewalk by the door to the one they are going to; where an end is off any sidewalk's line (a park, a pier), from the
    // kerb before the first street they may not cross so, and to the one after the last.
    const head = P.length > 2 && S[1] < bad[0].a ? S[1] : 0, tail = P.length > 2 && S[P.length - 2] > bad[bad.length - 1].b ? S[P.length - 2] : pave.length;
    const ends = [[[head, WALK.on_m]], [[tail, WALK.on_m]]], [first, final] = free ? ends : [[...ends[0], [Math.max(0, bad[0].a - 1), WALK.kerb_m]], [...ends[1], [Math.min(pave.length, bad[bad.length - 1].b + 1), WALK.kerb_m]]];
    let walls = null, spare = null;
    for (const [d0, r0] of first) {
      const a = this.on(at(d0), r0);
      if (!a) continue;
      for (const [d1, r1] of final) {
        const b = this.on(at(d1), r1), legs = b && this.legs(a, b, who);
        if (!legs) continue;
        const out = this.joined(pave, d0, d1, legs, k, at);
        if (this.bare(out.pts) > LOOK.bare_m || (free && out.length > pave.length * (1 + WALK.taste))) continue;
        if (this.through(out.pts) > (walls ??= this.through(P)) + 1) { spare ??= out; continue; }
        return this.took(pave, out);
      }
    }
    if (own <= LOOK.bare_m) { this.stats.kept += 1; return pave; }
    if (spare) return this.took(pave, spare);
    this.stats.nowhere += 1;
    return { ...pave, nowhere: true };
  }

  //: ``pave`` with what is between ``d0`` and ``d1`` along it gone by ``legs`` instead.
  joined(pave, d0, d1, legs, k, at) {
    const P = pave.pts, S = pave.s, mid = this.path(legs, k), pts = [], put = (q) => { if (!pts.length || dist(q, pts[pts.length - 1]) > 0.05) pts.push(q); return pts.length - 1; };
    // (The point they came on to the sidewalk at is the new line's own, unless it was on the way already.)
    for (let i = 0; i < P.length; i += 1) if (S[i] < d0 - 0.05) put(P[i]);
    if (d0 > 0 && !S.includes(d0)) put(at(d0)); else if (d0 === 0) put(P[0]);
    const where = mid.pts.map(put);
    const on = pts.length;
    if (d1 < pave.length && !S.includes(d1)) put(at(d1));
    for (let i = 0; i < P.length; i += 1) if (S[i] > d1 + 0.05) put(P[i]);
    if (d1 >= pave.length) put(P[P.length - 1]);
    const s = [0];
    for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + dist(pts[i - 1], pts[i]));
    const length = s[s.length - 1], shift = length - pave.length, crossings = (pave.crossings || []).filter((c) => c.s1 <= d0 + 0.5);
    for (const { tie, from } of mid.over) {
      const i = where[from], a = pts[i], b = pts[i + 1];
      if (!b) continue;
      const pad = Math.min(WALK.over_m, (s[i + 1] - s[i]) / 4);
      crossings.push({ s0: s[i] + pad, s1: s[i + 1] - pad, ...this.light(tie, a, b), striped: tie.over });
    }
    for (const c of pave.crossings || []) if (c.s0 >= d1 - 0.5) crossings.push({ ...c, s0: c.s0 + shift, s1: c.s1 + shift });
    // A driveway's mouth is looked into, and walked over without stopping.
    for (let i = where[0] ?? 0; i + 1 < on; i += 1) {
      const L = s[i + 1] - s[i], n = Math.max(1, Math.ceil(L / LOOK.step_m));
      for (let j = 0, run = null; j <= n; j += 1) {
        const q = lerp(pts[i], pts[i + 1], j / n), d = s[i] + (L * j) / n, lane = this.onRoad(q[0], q[1]) === true && this.lane(q[0], q[1]);
        if (lane) run = run || [d, d]; if (lane) run[1] = d;
        if (run && (!lane || j === n)) {
          const was = crossings[crossings.length - 1], s0 = Math.max(0, run[0] - WALK.lane_m), s1 = Math.min(length, run[1] + WALK.lane_m);
          if (was?.lane && was.s1 > s0 - 0.5) was.s1 = s1; else if (run[1] - run[0] > 0.9 && !crossings.some((c) => c.s0 < s1 && c.s1 > s0)) crossings.push({ s0, s1, node: undefined, bearing: Math.atan2(-(pts[i + 1][1] - pts[i][1]), pts[i + 1][0] - pts[i][0]), signal: false, path: true, lane: true });
          run = null;
        }
      }
    }
    crossings.sort((a, b) => a.s0 - b.s0);
    return { ...pave, pts, s, length, halves: pts.map(() => 0), classes: pts.map(() => null), crossings, blocked: false, striped: true };
  }
}
