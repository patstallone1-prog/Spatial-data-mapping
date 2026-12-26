// How a vehicle that is not one of the traffic's (fleet.mjs Drivers) gets through it: a police car after
// you, a tow truck, an ambulance. They were driven down the middle of their lane along their way with a
// glance at what was right in front, set down at a corner whenever their way changed, and the street did
// not know of them: two cars in one place, standing and driving (docs/172, 2026-12-25). Here each looks
// along its way at a few lines beside its own, takes the clearest, goes no faster than it can stop, and
// never moves its body into another's.
//
//   into(a, b, dims)               how far two outlines go into each other (m; <= 0 apart)
//   wayFrom(streets, u, to, ...)   a way to ``to`` that begins where the car is and the way it faces
//   along(way, d, lane)            {x, z, yaw} on it (its joining piece first, then the streets)
//   goOn(u, dt, o)                 the car a step on: false where it could not move
// Pure (tests/city_way_through.test.mjs).
import { alongRoute } from "./people.mjs";

export const WAY = {
  touch_m: 0.05,                 // two bodies this far into each other touch (the skin of a car)
  room_m: 0.35,                  // the room it leaves round itself while it plans
  asides_m: [0, -0.9, 0.9, -1.8, 1.8, -2.7, -3.6, -4.5, -5.6, -6.8],   // to its right of its own lane; mostly to its left
  look_s: 2.2, look_least_m: 14, look_most_m: 46, step_m: 2.2,
  swing: 0.34,                   // metres over for a metre on
  plan_s: 0.25,
  brake_ms2: 7, stop_short_m: 1.6,
  back_ms: 1.8, back_after_s: 0.9, back_most_m: 6,
  join_m: 9, uturn_ms: 4,
};

//: ``v``'s outline: its middle, the way it faces, half its length and half its width.
export function outline(v, dims) {
  const [w, , l] = v.size || dims[v.model] || dims.sedan;
  return { x: v.x, z: v.z, h: l / 2, w: w / 2, fx: -Math.sin(v.yaw || 0), fz: -Math.cos(v.yaw || 0) };
}
export function intoBoxes(A, B, room = 0) {
  const dx = B.x - A.x, dz = B.z - A.z, far = A.h + A.w + B.h + B.w + room;
  if (dx > far || dx < -far || dz > far || dz < -far) return -Infinity;
  let least = Infinity;
  for (let k = 0; k < 4; k += 1) {
    const q = k < 2 ? A : B, ux = k & 1 ? -q.fz : q.fx, uz = k & 1 ? q.fx : q.fz;
    const ra = A.h * Math.abs(A.fx * ux + A.fz * uz) + A.w * Math.abs(-A.fz * ux + A.fx * uz), rb = B.h * Math.abs(B.fx * ux + B.fz * uz) + B.w * Math.abs(-B.fz * ux + B.fx * uz);
    const gap = ra + rb + room - Math.abs(dx * ux + dz * uz);
    if (gap < least) least = gap;
    if (least <= 0) return least;
  }
  return least;
}
export const into = (a, b, dims) => intoBoxes(outline(a, dims), outline(b, dims));

const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

//: ---- a way that begins at the car ----------------------------------------------------------
//: The piece of street under the car, the way it faces: {from, to, e, k (how far along, 0..1)}.
export function pieceUnder(S, u, reach = 60) {
  if (!S?.edges || !S.nodes) return null;
  const fx = -Math.sin(u.yaw || 0), fz = -Math.cos(u.yaw || 0), seen = new Set(); let best = null;
  const look = (a) => {
    if (seen.has(a)) return; seen.add(a);
    const p = S.nodes[a]; for (const e of S.edges[a]) {
      const q = S.nodes[e.to], ux = q.x - p.x, uz = q.z - p.z, L = Math.hypot(ux, uz); if (L < 0.5) continue;
      const on = (ux * fx + uz * fz) / L, back = S.edges[e.to].some((r) => r.to === a && r.drive); if (!(e.drive || back)) continue;
      const k = Math.max(0, Math.min(1, ((u.x - p.x) * ux + (u.z - p.z) * uz) / (L * L))), off = Math.hypot(u.x - p.x - ux * k, u.z - p.z - uz * k);
      // (The one it is on and faces along; against a one-way street only where there is no other.)
      const s = off + (on < 0.2 ? 30 : 0) + (e.drive ? 0 : 12); if (!best || s < best.s) best = { s, from: a, to: e.to, e, k, off, on };
    }
  };
  const a = S.nearest(u.x, u.z, "drive", reach + 160); if (a === null || a === undefined) return null;
  look(a); for (const e of S.edges[a]) { look(e.to); for (const f of S.edges[e.to]) look(f.to); }
  return best && best.off < reach ? best : null;
}
//: A way from where the car is, facing as it does, to ``goal`` (a node). ``turnRound``: it may turn about
//: here if that is much the shorter. {route, lead, length} or null; read with ``along``.
export function wayFrom(S, u, goal, { lane, turnRound = true } = {}) {
  if (!S?.edges || !S.search || goal === null || goal === undefined) return null;
  const P = pieceUnder(S, u); if (!P) return null;
  const find = (start, from) => (start === goal ? S.search(start, goal, "drive", {}) : S.search(start, goal, "drive", { from }) || S.route(start, goal, "drive"));
  const cand = [], a = S.nodes[P.from], b = S.nodes[P.to], L = Math.hypot(b.x - a.x, b.z - a.z), px = a.x + (b.x - a.x) * P.k, pz = a.z + (b.z - a.z) * P.k;
  const first = (start, from, e, more) => { const r = find(start, from); if (!r || !r.pts) return; const n = S.nodes[start], m = Math.hypot(n.x - px, n.z - pz); cand.push({ r, e, m, n, cost: m + r.length + more }); };
  first(P.to, P.from, P.e, 0);
  const back = S.edges[P.to].find((q) => q.to === P.from);
  if (turnRound && back && (back.drive || !P.e.drive) && Math.abs(u.v || 0) < WAY.uturn_ms) first(P.from, P.to, back, 45);
  if (!cand.length) return null;
  cand.sort((x, y) => x.cost - y.cost);
  const { r, e, m } = cand[0], one = (key, v) => (r[key] ? [v, ...r[key]] : r[key]);
  // (Right at the corner: the way is the streets' own. Else from the car's own place on its block.)
  const route = m < 1.5 && r.pts.length > 1 ? r : { ...r, pts: [[px, pz], ...r.pts], s: [0, ...r.s.map((s) => s + m)], halves: one("halves", e.half ?? 3), classes: one("classes", e.cls ?? "residential"), ids: one("ids", -1), parks: one("parks", e.park ?? null), lanes: one("lanes", e.lanes ?? 2), oneways: one("oneways", !back?.drive), bikes: one("bikes", e.bike ?? null), twins: one("twins", e.twin ?? null), length: r.length + m };
  if (!(route.length > 0.5)) return null;
  return joined(route, u, lane);
}
//: ``route`` begun from where the car is: a bend from its own place and heading to the route's a few metres on.
export function joined(route, u, lane) {
  const at0 = alongRoute(route, Math.min(route.length, 0.01), lane), off = Math.hypot(at0.x - u.x, at0.z - u.z), about = Math.abs(turn(u.yaw || 0, at0.yaw));
  const at = Math.min(route.length, Math.max(WAY.join_m * (about > 1.6 ? 0.7 : 1), off * 1.6, Math.abs(u.v || 0) * 0.8)), p1 = alongRoute(route, at, lane), D = Math.hypot(p1.x - u.x, p1.z - u.z);
  const k = Math.max(D, about > 1.6 ? 9 : 0) * (about > 1.6 ? 1.5 : 1), y0 = u.yaw || 0, ax = -Math.sin(y0) * k, az = -Math.cos(y0) * k, bx = -Math.sin(p1.yaw) * k, bz = -Math.cos(p1.yaw) * k, n = 16;
  const pts = [], s = [0];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
    pts.push([h0 * u.x + h1 * ax + h2 * p1.x + h3 * bx, h0 * u.z + h1 * az + h2 * p1.z + h3 * bz]);
    if (i) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return { route, lead: { pts, s, len: s[n], at, y0, y1: p1.yaw }, length: s[n] + route.length - at, stopAt: route.stopAt === undefined ? undefined : route.stopAt - at + s[n] };
}
export function along(way, d, lane = 0, on = alongRoute) {
  if (!way.lead) return on(way.route || way, d, lane);
  const L = way.lead; if (d >= L.len) return on(way.route, d - L.len + L.at, lane);
  d = Math.max(0, d); let i = 1; while (i < L.s.length - 1 && L.s[i] < d) i += 1;
  const a = L.pts[i - 1], b = L.pts[i], g = L.s[i] - L.s[i - 1] || 1, k = (d - L.s[i - 1]) / g, yaw = (j) => (j <= 0 ? L.y0 : j >= L.pts.length - 1 ? L.y1 : Math.atan2(-(L.pts[j + 1][0] - L.pts[j - 1][0]), -(L.pts[j + 1][1] - L.pts[j - 1][1])));
  const y0 = yaw(i - 1); return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, yaw: y0 + turn(y0, yaw(i)) * k };
}

//: ---- through whatever is in the street ------------------------------------------------------
//: What is round a car, as boxes with the way each goes: ``list`` [{id, x, z, yaw, model | size, speed}].
export function round(u, list, dims, reach = 60) {
  const out = [];
  for (const q of list) { if (q.id === u.id || Math.abs(q.x - u.x) > reach || Math.abs(q.z - u.z) > reach) continue; const b = outline(q, dims), v = q.speed || 0; b.id = q.id; b.vx = b.fx * v; b.vz = b.fz * v; b.v = v; out.push(b); }
  return out;
}
const beside = (p, a, slant = 0) => ({ x: p.x + Math.cos(p.yaw) * a, z: p.z - Math.sin(p.yaw) * a, yaw: p.yaw - slant });
//: How far into anything a pose of ``u`` goes, and what.
export function deepest(u, pose, near, dims, room = 0, t = 0) {
  const A = outline({ ...pose, model: u.model, size: u.size }, dims); let worst = -Infinity, who = null;
  for (const b of near) { const B = t > 0 && b.v > 0.3 ? { ...b, x: b.x + b.vx * t, z: b.z + b.vz * t } : b, g = intoBoxes(A, B, room); if (g > worst) { worst = g; who = b; } }
  return { worst, who };
}
//: One step along. ``u``: {id, x, z, yaw, d, v, aside, model, size}. ``poseAt(d)``: the middle of its line there;
//: ``want``: how fast it would go; ``near`` from ``round``; ``ends``: how far it may go (d); ``onRoad(x, z)`` keeps
//: its line off the pavement where the ground is known. Sets x, z, yaw, d, v, aside. True where it moved or had no wish to.
export function goOn(u, dt, { poseAt, want, near, dims, ends = Infinity, onRoad = null, accel = 5 }) {
  const W = WAY, here = { x: u.x, z: u.z, yaw: u.yaw }, now = deepest(u, here, near, dims).worst, bodyW = (u.size || dims[u.model] || dims.sedan)[0];
  u.aside ??= 0; u.free ??= Infinity;
  if ((u.planned = (u.planned ?? 0) - dt) <= 0) {
    u.planned = W.plan_s; const look = Math.min(ends - u.d, Math.max(W.look_least_m, Math.min(W.look_most_m, Math.max(u.v, want * 0.5) * W.look_s))); let best = null;
    for (const a of [u.goAside ?? 0, ...W.asides_m]) {
      let free = look, lead = 0, who = null, off = 0;
      for (let m = W.step_m; m <= look + 0.01; m += W.step_m) {
        const s = Math.sign(a - u.aside) * Math.min(Math.abs(a - u.aside), m * W.swing), p = beside(poseAt(u.d + m), u.aside + s), t = Math.min(2.5, m / Math.max(3, u.v));
        const hit = deepest(u, p, near, dims, W.room_m, t);
        // (What it is already up against and draws away from is no wall.)
        if (hit.worst > 0 && !(m < 5 && now > -W.room_m && deepest(u, p, near, dims, 0, 0).worst < now)) { free = Math.max(0, m - W.step_m); who = hit.who; lead = Math.max(0, who.vx * -Math.sin(p.yaw) + who.vz * -Math.cos(p.yaw)); break; }
        if (onRoad && off < 3) { const w = bodyW / 2 - 0.3; if (!onRoad(p.x + Math.cos(p.yaw) * w, p.z - Math.sin(p.yaw) * w) || !onRoad(p.x - Math.cos(p.yaw) * w, p.z + Math.sin(p.yaw) * w)) off += 1; }
      }
      const score = Math.min(free + lead * 1.5, look) - 1.1 * Math.abs(a) - 0.6 * Math.abs(a - u.aside) - off * 7;
      if (!best || score > best.score + 0.4) best = { a, free, lead, score, who, look };
    }
    u.goAside = best.a; u.free = best.who ? best.free : Infinity; u.lead = best.lead; u.inWay = best.who?.id ?? null;
  } else if (u.free < Infinity) u.free = Math.max(0, u.free - Math.max(0, u.v - (u.lead || 0)) * dt);
  const can = u.free === Infinity ? Infinity : (u.lead || 0) + Math.sqrt(2 * W.brake_ms2 * 0.7 * Math.max(0, u.free - W.stop_short_m));
  const goal = Math.max(0, Math.min(want, can));
  // Shut in, stood: back a little for the room to come round.
  if (u.backing > 0) {
    const st = Math.min(u.backing, W.back_ms * dt), d1 = u.d - st, p = beside(poseAt(d1), u.aside), g = deepest(u, p, near, dims).worst;
    if (d1 > 0 && (g <= W.touch_m || g < now - 1e-4)) { Object.assign(u, { x: p.x, z: p.z, yaw: p.yaw, d: d1, v: 0, reversing: true }); u.backing -= st; if (!(u.backing > 0.01)) { u.backing = 0; u.planned = 0; } return true; }
    u.backing = 0;
  }
  u.reversing = false;
  u.v += Math.max(-9 * dt, Math.min(accel * dt, goal - u.v)); if (u.v < 0) u.v = 0;
  const st = Math.min(u.v * dt, Math.max(0, ends - u.d));
  if (st > 1e-5) {
    const over = Math.max(-W.swing * st, Math.min(W.swing * st, (u.goAside ?? 0) - u.aside)), slant = Math.atan2(over, st);
    u.slant = (u.slant || 0) + Math.max(-1.2 * dt, Math.min(1.2 * dt, slant - (u.slant || 0)));
    for (const [d1, a1, sl] of [[u.d + st, u.aside + over, u.slant], [u.d + st, u.aside, u.slant * 0.5], [u.d + st * 0.3, u.aside + over * 0.3, u.slant]]) {
      const p = beside(poseAt(d1), a1, sl), g = deepest(u, p, near, dims).worst;
      if (g > W.touch_m && !(g < now - 1e-4)) continue;
      Object.assign(u, { x: p.x, z: p.z, yaw: p.yaw, d: d1, aside: a1, shut: 0 }); return true;
    }
    u.v = 0;
  }
  if (want < 0.3 || ends - u.d < 0.3) { u.shut = 0; return true; }
  u.shut = (u.shut || 0) + dt;
  if (u.shut > W.back_after_s && !((u.backs = u.backs || 0) > 3 && u.shut < 4)) { u.backing = W.back_most_m * (0.4 + 0.2 * (u.backs % 4)); u.backs += 1; u.shut = 0; }
  return false;
}
