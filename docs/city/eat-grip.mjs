// How food and drink are held (docs/149-carrying-in-the-hand.md), in the grip engine's own terms:
// what eat-play.mjs has taken up -- a bagel off its plate, a mug, a burger -- read as facts, a shape
// and the hands on it, for carry.mjs to carry and to raise to the mouth.
//
// Flat food is held by its edge: the fingers under it, the thumb over the top, the side you bite
// from left clear. Long food lies along one closed
// hand; a burger, a burrito, a banh mi take both. A glass is held round its body, a stemmed one by
// its stem. Pure: no three.js.
//
// The frames: a food's front (+z) is the edge bitten next; raised to the mouth it faces you, so
// your right is its +x. A glass's lip that you drink from is at its +z.
import { profileOfTriangles } from "./grip-shape.mjs";

//: The thickest food held by its edge between fingers and thumb (m).
export const EDGE_MAX_M = 0.056;

//: The slices of a profile (grip-shape.mjs) in the thing's own frame (metres, its own origin).
function shapeOf(profile) {
  const long = profile.long, cross = [0, 1, 2].filter((k) => k !== long), m = 1e-3, lo = profile.min[long] * m, L = profile.size[long] * m, n = profile.l.length;
  return { long, cross, L, mid: lo + L / 2, size: profile.size.map((x) => x * m), min: profile.min.map((x) => x * m), bars: [],
    slices: profile.l.map(([hu, hv, cu, cv, round], i) => ({ t0: lo + (L * i) / n, t1: lo + (L * (i + 1)) / n, hu: hu * m, hv: hv * m, cu: cu * m, cv: cv * m, round })) };
}
//: A vessel's shape from its turned outline (tableware.mjs: [[radius, height], ...]).
export function vesselShape(outer, n = 16) {
  const h = Math.max(...outer.map((p) => p[1])), at = (y) => { let r = 0; for (let i = 1; i < outer.length; i += 1) { const [r0, y0] = outer[i - 1], [r1, y1] = outer[i]; if (y0 !== y1 && (y - y0) * (y - y1) <= 0) r = Math.max(r, r0 + ((r1 - r0) * (y - y0)) / (y1 - y0)); } return r; };
  const w = 2 * Math.max(...outer.map((p) => p[0]));
  return { long: 1, cross: [0, 2], L: h, mid: h / 2, size: [w, h, w], min: [-w / 2, 0, -w / 2], bars: [],
    slices: Array.from({ length: n }, (_, i) => { const r = Math.max(at((h * (i + 0.25)) / n), at((h * (i + 0.75)) / n)); return { t0: (h * i) / n, t1: (h * (i + 1)) / n, hu: r, hv: r, cu: 0, cv: 0, round: 1 }; }) };
}

const facts = (sku, kg, shape, o) => ({ sku, kg, size: shape.size, long: shape.long, cross: shape.cross, L: shape.L, handles: [], soft: true, eaten: true, openTop: false, level: false, ...o });
const planOf = (hands, attitude = "up") => ({ ok: true, rung: hands.length === 2 ? "wrap_2" : hands[0].kind === "clip" ? "under_1" : "wrap_1", passive: { attitude, turn: [0, 1, 0, 0], at: null, hands } });

//: A drink: { facts, shape, plan, rim (the lip drunk from) }. ``spec``: tableware.mjs's vessel.
//: A mug's own handle (at its +x) is on the far side from the palm, between the fingertips and the
//: thumb: held from +x it went through the hand.
export function drinkHold(sku, kg, spec) {
  const shape = vesselShape(spec.outer), h = shape.L, g = spec.grip || { kind: "wrap", at: [0, h * 0.45, 0] };
  // (By the stem where it has one; else round it, below the lip, the whole hand on its side.)
  // (A low cup lower down, the little finger under it: higher, the thumb and a finger close over the rim.)
  const y = g.kind === "stem" ? g.at[1] : Math.max(0.03, Math.min(h * 0.46, h - 0.05));
  const k = spec.handle ? 1 : -1, hand = { side: "R", role: "wrap", kind: "power", at: [0, y, 0], n: [k, 0, 0], a: [0, 1, 0], f: [0, 0, k], t: y, share: 1, handle: null };
  return { facts: facts(sku, kg, shape, { level: true }), shape, plan: planOf([hand]), rim: [0, spec.rim, spec.inner[spec.inner.length - 1][0]] };
}

//: A food in the hand: ``tris`` its triangles in its own frame; ``two``: it takes both hands.
//: Returns { facts, shape, plan }.
export function foodHold(sku, kg, tris, two = false) {
  const p = profileOfTriangles(tris), shape = shapeOf(p), [sx, sy, sz] = shape.size, c = shape.min.map((m, k) => m + shape.size[k] / 2);
  const f = facts(sku, kg, shape, {});
  if (two) {
    // A hand each side of it, toward the back, clear of the end that is bitten.
    const z = c[2] - Math.min(sz * 0.18, Math.max(0, sz / 2 - 0.045)), s = shape.long === 2 ? shape.slices.find((q) => z >= q.t0 && z <= q.t1) : null;
    const hw = s ? s.hu : sx / 2, cx = s ? s.cu : c[0];
    const hand = (side, k) => ({ side, role: "wrap", kind: "clamp", at: [cx + k * hw, c[1] - sy * 0.08, z], n: [-k, 0, 0], a: [0, 0.5, 0.866], f: null, share: 0.5, handle: null });
    // (The fingers up and away from you round its far side, the thumbs toward you.)
    const hands = [hand("R", 1), hand("L", -1)];
    for (const h of hands) h.f = h.side === "R" ? cross(h.n, h.a) : cross(h.a, h.n);
    return { facts: f, shape, plan: planOf(hands) };
  }
  if (sy > EDGE_MAX_M || (sx < 0.07 && sy > 0.025)) {
    // Thick: a hand round it from its right, along its length.
    const up = 0.8, z = c[2] - Math.max(0, sz / 2 - 0.06), n = [-Math.cos(up), Math.sin(up), 0], a = [0, 0, -1];
    return { facts: f, shape, plan: planOf([{ side: "R", role: "wrap", kind: "power", at: [c[0], c[1], z], n, a, f: cross(n, a), share: 1, handle: null }]) };
  }
  // Flat: by an edge, the front (what is bitten) clear. The edge is the one on your left as the front
  // faces you: carried, the food is turned about to where the hand likes it; raised, it comes over
  // on its edge with the palm toward you and the thumb below, as food does -- held from your right it
  // came up with the hand wrung palm out (the solve's cost was five times this one's).
  const e = edgeOf(shape, c, [-1, 0, 0]), n = [0, 1, 0], fw = [1, 0, 0];
  return { facts: f, shape, plan: planOf([{ side: "R", role: "under", kind: "clip", at: [e[0], c[1] - sy / 2, e[2]], n, f: fw, a: cross(fw, n), share: 1, handle: null }]) };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
//: Where the outline of a flat shape is, going out from its middle ``c`` along ``d``.
function edgeOf(shape, c, d) {
  let r = 0;
  const [u, v] = shape.cross, L = shape.long;
  for (let s = 0.005; s < 0.4; s += 0.003) {
    const p = [c[0] + d[0] * s, c[1], c[2] + d[2] * s], q = shape.slices.find((x) => p[L] >= x.t0 && p[L] <= x.t1);
    if (!q || !(q.hu > 0)) break;
    const w = u === 1 ? v : u, hw = u === 1 ? q.hv : q.hu, cw = u === 1 ? q.cv : q.cu;
    if (Math.abs(p[w] - cw) > hw) break;
    r = s;
  }
  return [c[0] + d[0] * r, c[1], c[2] + d[2] * r];
}
