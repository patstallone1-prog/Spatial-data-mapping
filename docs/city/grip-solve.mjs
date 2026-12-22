// The wrap solve (docs/130-grip-engine.md): a hand closed onto a thing's own shape so that its
// palm and fingers touch the surface and none of it is inside. Pure, and the one costly step of
// the grip engine -- about a millisecond -- so it runs only for the placements grip.mjs ranked
// best, once per (shape, placement), ahead of time for the catalogue (tools/build_grip_data.mjs
// -> grips.json) and lazily, cached and capped (createWrapCache), for the rest.
//
// The thing: its slices (grip.mjs shapeFromProfile) -- along its longest side, the half-widths
// and centre of its surface, round or square -- joined into one solid; a bar handle is its own
// capsule. The hand: a palm and five digits of three bones (rules.json handling.grip.hand), each
// joint bent from the knuckle out until that bone, or one beyond it, meets the surface.
import { vec as V, gripPlan, shapeFromProfile } from "./grip.mjs";

const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
//: The steps a joint closes by (rad), the bisections that refine the touch, and what counts as
//: touching (m). The work is bounded: 5 digits x 3 joints x (range / step + refine) tests.
export const SOLVE = Object.freeze({ step: 0.06, refine: 6, touch_m: 0.002, skin_m: 0.0005, open_back: -0.3, samples: 4, thumb_round_m: 0.045, thin_m: 0.02, back_m: Object.freeze([0, 0.008, 0.014, 0.02, 0.026]) });

//: The solid a shape's slices make: between the middles of two like slices the section runs
//: straight from one to the other; a step (a stem into a shade, a shaft into a head) stays a step.
function piecesOf(shape) {
  if (shape._pieces) return shape._pieces;
  const S = shape.slices, n = S.length, out = [], full = (s) => s.hu > 0 && s.hv > 0;
  const like = (A, B) => full(A) && full(B) && Math.max(A.hu, B.hu) <= 1.6 * Math.min(A.hu, B.hu) && Math.max(A.hv, B.hv) <= 1.6 * Math.min(A.hv, B.hv);
  for (let i = 0; i < n; i += 1) {
    const s = S[i];
    if (!full(s)) continue;
    const mid = (s.t0 + s.t1) / 2, before = i > 0 && like(S[i - 1], s), after = i + 1 < n && like(s, S[i + 1]);
    if (!before) out.push({ t0: s.t0, t1: mid, A: s, B: s });
    if (after) out.push({ t0: mid, t1: (S[i + 1].t0 + S[i + 1].t1) / 2, A: s, B: S[i + 1] });
    else out.push({ t0: mid, t1: s.t1, A: s, B: s });
  }
  Object.defineProperty(shape, "_pieces", { value: out, enumerable: false });
  return out;
}

//: How far ``p`` (in the thing's frame) is from the surface of ``shape``: under 0 inside.
export function distanceTo(shape, p, only = null) {
  let d = Infinity;
  if (only !== "bars") {
    const [u, v] = shape.cross, t = p[shape.long], pu = p[u], pv = p[v];
    for (const P of piecesOf(shape)) {
      const dt = t < P.t0 ? P.t0 - t : t > P.t1 ? t - P.t1 : 0;
      if (dt >= d) continue;
      const A = P.A, B = P.B, k = A === B ? 0 : clamp((t - P.t0) / (P.t1 - P.t0), 0, 1);
      const hu = A.hu + (B.hu - A.hu) * k, hv = A.hv + (B.hv - A.hv) * k, a = pu - (A.cu + (B.cu - A.cu) * k), b = pv - (A.cv + (B.cv - A.cv) * k);
      let d2;
      if ((k < 0.5 ? A : B).round) { const r = Math.hypot(a / hu, b / hv), m = Math.hypot(a, b); d2 = r > 1e-9 ? m * (1 - 1 / r) : -Math.min(hu, hv); }
      else { const qa = Math.abs(a) - hu, qb = Math.abs(b) - hv; d2 = Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0); }
      const here = dt > 0 || d2 > 0 ? Math.hypot(dt, Math.max(d2, 0)) : d2;
      if (here < d) d = here;
    }
    // (Inside: no deeper than its nearer end.)
    if (d < 0) d = Math.max(d, Math.abs(t - (shape.mid || 0)) - shape.L / 2);
  }
  if (only !== "body") for (const bar of shape.bars || []) {
    const ax = bar.axis || AX[bar.along], h = bar.span / 2, rel = V.sub(p, bar.at), s = clamp(V.dot(rel, ax), -h, h);
    d = Math.min(d, V.len(V.sub(rel, V.mul(ax, s))) - bar.r);
  }
  return d;
}

//: How much a thumb's bend turns with its lean (``g.lean``): see handParts, and carry.mjs wrapDirections.
export const THUMB_ROUND = 1.1;

//: The hand's parts for a wrist at ``w`` with fingers along ``f``, palm facing ``n`` and thumb
//: side ``a``, its joints bent by ``g`` ([index, middle, ring, pinky, thumb] x 3 rad): the bones
//: as [from, to] pairs per digit, and the palm's face points.
export function handParts(H, w, f, n, a, g, just = -1) {
  const base = (df, da, dn = 0) => V.add(V.add(V.add(w, V.mul(f, df)), V.mul(a, da)), V.mul(n, dn));
  const digits = [];
  const names = ["index", "middle", "ring", "pinky"], spread = [0.36, 0.12, -0.12, -0.36];
  // (``H.bases``: where this figure's own knuckles are, [along f, along a, along n] -- carry.mjs
  // handOf. Without them, the hand of rules.json.)
  const root = (name, df, da) => { const b = H.bases?.[name]; return b ? base(b[0], b[1], b[2]) : base(df, da, 0); };
  for (let k = 0; k < 4; k += 1) {
    if (just >= 0 && just !== k) { digits.push(null); continue; }
    let at = root(names[k], H.palm_l_m, spread[k] * H.palm_w_m), th = 0;
    const bones = [];
    for (let j = 0; j < 3; j += 1) {
      th += g[k][j];
      const d = V.add(V.mul(f, Math.cos(th)), V.mul(n, Math.sin(th))), to = V.add(at, V.mul(d, H.fingers[names[k]][j]));
      bones.push([at, to]); at = to;
    }
    digits.push(bones);
  }
  if (just >= 0 && just !== 4) return { digits, palm: null };
  // The thumb: from the heel of the palm on its own side. Its first joint brings it round from
  // beside the palm (at rest) to stand in front of it, opposite the fingers; the two beyond bend
  // it on over toward them, so that it closes on a bar from the other side.
  const d0 = V.norm(V.add(V.add(V.mul(a, 0.62), V.mul(f, 0.75)), V.mul(n, 0.12)));
  // (``g.lean``: how far that stand leans back toward the wrist, round the near side of a thick thing.)
  const dOpp = V.norm(V.add(V.add(V.mul(n, 0.85), V.mul(f, 0.35 - (g.lean || 0))), V.mul(a, 0.1)));
  const k0 = clamp(g[4][0] / H.thumb_max[0], -0.3, 1);
  const d1 = V.norm(V.add(V.mul(d0, 1 - k0), V.mul(dOpp, k0)));
  // (Leaned back, it bends on round the thing, not back the way it came: ``THUMB_ROUND``.)
  const ev = V.add(f, V.mul(n, -0.6 + THUMB_ROUND * (g.lean || 0))), e1 = V.norm(V.sub(ev, V.mul(d1, V.dot(ev, d1))));
  let at = root("thumb", H.palm_l_m * 0.22, H.palm_w_m * 0.46), th = 0;
  const thumb = [];
  for (let j = 0; j < 3; j += 1) {
    if (j) th += g[4][j];
    const d = V.add(V.mul(d1, Math.cos(th)), V.mul(e1, Math.sin(th))), to = V.add(at, V.mul(d, H.fingers.thumb[j]));
    thumb.push([at, to]); at = to;
  }
  digits.push(thumb);
  if (just >= 0) return { digits, palm: null };
  const palm = [];
  for (const df of [0.25, 0.55, 0.85]) for (const da of [-0.4, 0, 0.4]) palm.push(base(H.palm_l_m * df, H.palm_w_m * da, H.palm_t_m / 2));
  return { digits, palm };
}

//: The least clearance of a digit's bones from ``j`` outward (m; under 0: through the surface).
function clearance(shape, bones, j, r, only) {
  let least = Infinity;
  for (let b = j; b < bones.length; b += 1) {
    const [p, q] = bones[b];
    for (let s = b === j ? 1 : 0; s <= SOLVE.samples; s += 1) {
      const k = s / SOLVE.samples, d = distanceTo(shape, [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k], only) - r;
      if (d < least) least = d;
    }
  }
  return least;
}

//: Close a hand onto ``shape`` at ``placement`` (grip.mjs: { side, kind, at, n, a, f, handle }).
//: Returns { wrist, f, n, a (the hand's frame in the thing's), g (15 joint angles), touching (how
//: many digits end on the surface), palm (whether the palm is on it), inside (the deepest any
//: part is through it, m), opposed (the thumb and two fingers both on it), tests (distance tests made) }.
export function solveWrap(shape, placement, H) {
  if (placement.kind !== "clip") {
    let w = closeHand(shape, placement, H);
    // (A phone fills the hand from side to side: the hand drawn back a little, till its thumb has
    // room to come round the near edge onto the face.)
    if (w.thin && !w.opposed) for (const back of SOLVE.back_m) { const v = closeHand(shape, placement, H, [null, 0, back]); if (v.opposed && v.inside < 0.001) { w = v; break; } }
    return w;
  }
  let best = null;
  for (const hold of CLIP.holds) {
    const w = closeHand(shape, placement, H, hold);
    if (w.opposed && w.inside < 0.001) return w;
    if (!best || w.touching - w.inside * 1000 > best.touching - best.inside * 1000) best = w;
  }
  return best;
}
function closeHand(shape, placement, H, hold = null) {
  const { n, a, f, kind } = placement, r = H.finger_r_m;
  // A hand on a bar handle closes on the bar alone (the slices of the body are its hull there).
  const only = placement.handle && placement.handle !== "stick" ? "bars" : placement.handle === "stick" ? "body" : null;
  let tests = 0;
  const dist = (p) => { tests += 1; return distanceTo(shape, p, only); };
  // The palm in from outside along its facing until it meets the surface.
  const reach = Math.max(...shape.size) + 0.2;
  // (By its edge, "clip": ``at`` is on the edge; the palm comes up under it a little way in.)
  const clip = kind === "clip", from = clip ? V.add(placement.at, V.mul(f, CLIP.in_m)) : placement.at;
  let pc = V.sub(from, V.mul(n, reach)), met = false;
  for (let i = 0; i < 64; i += 1) {
    const d = dist(pc);
    if (d <= SOLVE.skin_m) { met = true; break; }
    if (V.dot(V.sub(pc, from), n) > reach) break;
    pc = V.add(pc, V.mul(n, Math.max(d * 0.9, 0.0004)));
  }
  if (!met) pc = from.slice();
  // Where on the palm the thing sits: across the finger roots for a bar held or hooked, the
  // middle of the palm for a thing lying on it or pressed.
  // (A thin bar lies across the finger roots; a thick thing fills the palm.)
  let thick = 0;
  if (kind === "power") for (thick = 0.004; thick < 0.12 && dist(V.add(pc, V.mul(n, thick))) < 0; thick += 0.004);
  const seat = kind === "power" ? 0.78 - 0.26 * clamp((thick / 2 - 0.012) / 0.028, 0, 1) : kind === "hook" ? 0.98 : kind === "pinch" ? 0.9 : clip ? hold[0] : 0.5;
  let wrist = V.sub(V.sub(pc, V.mul(n, H.palm_t_m / 2)), V.mul(f, H.palm_l_m * seat + (clip ? CLIP.in_m : 0)));
  if (clip) wrist = V.sub(wrist, V.mul(a, hold[1]));
  else if (hold) wrist = V.sub(wrist, V.mul(f, hold[2]));
  const g = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  // The palm's whole face clear of the surface: backed off the little it takes.
  for (let i = 0; i < 40; i += 1) {
    const { palm } = handParts(H, wrist, f, n, a, g);
    let deep = 0;
    for (const p of palm) deep = Math.min(deep, dist(p));
    // (A figure's own knuckles, where it has them lower or higher than the plain hand's: out of it too.)
    if (H.bases) for (const k of ["index", "middle", "ring", "pinky", "thumb"]) { const b = H.bases[k]; deep = Math.min(deep, dist(V.add(V.add(V.add(wrist, V.mul(f, b[0])), V.mul(a, b[1])), V.mul(n, b[2]))) - r * (k === "thumb" && kind === "power" ? 1.6 : 0.9)); }
    if (deep >= -SOLVE.skin_m) break;
    wrist = V.sub(wrist, V.mul(n, Math.min(0.004, -deep)));
  }
  const limits = (k) => (k === 4 ? H.thumb_max : H.flex_max);
  // A flat hand (under a thing, on its side, on its back) closes only as far as the surface lets it.
  const most = kind === "platform" || kind === "press" ? 0.4 : kind === "clamp" ? 0.6 : 1;
  const ends = [0, 0, 0, 0, 0];
  for (let k = 0; k < 5; k += 1) {
    const lim = limits(k);
    let stood = false, over = 0;
    // Over the edge of a flat thing: the thumb brought down from in front of the palm as far as it
    // goes clear of it, then closed on the other face from there. (Raised from beside the palm, it
    // was clear at once, under the thing, and closed on its underside: a bagel lay on an open hand.)
    if (k === 4 && (clip || hold)) {
      for (let u = 1; u > -0.001; u -= 0.1) {
        g[4][0] = lim[0] * u; tests += 3 * (SOLVE.samples + 1);
        const T = handParts(H, wrist, f, n, a, g, 4).digits[4];
        const clear = clearance(shape, T, 0, r, only) >= 0 && V.dot(V.sub(T[2][1], pc), n) > r;
        if (clear) { stood = true; over = u; } else if (stood) break;
      }
      g[4][0] = stood ? lim[0] * over : 0;
    }
    if (k === 4 && !stood && !clip && ((kind === "power" && thick > SOLVE.thumb_round_m) || clearance(shape, handParts(H, wrist, f, n, a, g, 4).digits[4], 0, r, only) < 0)) {
      // The thumb at rest is through it (a thick handle fills the palm), or the thing is too thick
      // for it to come over the fingers (a glass: it goes round the near side): stood in front of the
      // palm instead, leaning back as far as it takes to be clear, and bent on over from there.
      let top = -Infinity, best = 0;
      for (const lean of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]) {
        g.lean = lean; g[4][0] = lim[0];
        tests += 3 * (SOLVE.samples + 1);
        const c = clearance(shape, handParts(H, wrist, f, n, a, g, 4).digits[4], 0, r, only);
        if (c > top) { top = c; best = lean; }
        if (c >= 0) { stood = true; break; }
      }
      // (Clear nowhere: the best of them, unless beside the palm is better.)
      if (!stood) { g.lean = 0; g[4][0] = 0; if (clearance(shape, handParts(H, wrist, f, n, a, g, 4).digits[4], 0, r, only) < top) { g.lean = best; g[4][0] = lim[0]; stood = true; } }
    }
    if (k < 4) {
      // A finger: all three joints close together; the bone that meets the surface stops its own
      // joint and those before it, and the ones beyond close on round the thing.
      const bones = () => handParts(H, wrist, f, n, a, g, k).digits[k];
      const through = (from) => { const B = bones(); for (let b = from; b < 3; b += 1) { tests += SOLVE.samples + 1; if (clearance(shape, [B[b]], 0, r, only) < 0) return b; } return -1; };
      const top = lim.map((x) => x * most);
      if (through(0) >= 0) { let th = 0; while (th > SOLVE.open_back && through(0) >= 0) { th -= SOLVE.step / 2; g[k][0] = th; } }
      let frozen = through(0) >= 0 ? 2 : -1;
      for (let guard = 0; frozen < 2 && guard < 200; guard += 1) {
        const was = g[k].slice(), room = [0, 1, 2].map((j) => (j > frozen ? Math.max(0, top[j] - was[j]) : 0));
        if (Math.max(...room) < 1e-6) break;
        const move = (d) => { for (let j = frozen + 1; j < 3; j += 1) g[k][j] = was[j] + Math.min(room[j], d); };
        move(SOLVE.step);
        let hit = through(frozen + 1);
        if (hit < 0) continue;
        let lo = 0, hi = SOLVE.step;
        for (let i = 0; i < SOLVE.refine; i += 1) { const mid = (lo + hi) / 2; move(mid); const h2 = through(frozen + 1); if (h2 >= 0) { hi = mid; hit = h2; } else lo = mid; }
        move(lo);
        frozen = Math.max(frozen, hit);
      }
      ends[k] = clearance(shape, bones(), 0, r, only);
      continue;
    }
    for (let j = stood ? 1 : 0; j < 3; j += 1) {
      const at = (th) => { g[k][j] = th; return clearance(shape, handParts(H, wrist, f, n, a, g, k).digits[k], j, r, only); };
      const top = lim[j] * most;
      let lo = 0, c0 = at(0);
      tests += (3 - j) * (SOLVE.samples + 1);
      let from = SOLVE.step;
      if (c0 < 0) {
        // Through it already. Closed on until it is clear (a thumb laid along a stem into what
        // the stem carries) and closed from there; else opened back (a finger across a bulge).
        let clear = null;
        for (let th = SOLVE.step; th <= top + 1e-9; th += SOLVE.step) { tests += (3 - j) * (SOLVE.samples + 1); if (at(th) >= 0) { clear = th; break; } }
        if (clear === null) {
          let th = 0;
          c0 = at(0);
          while (th > SOLVE.open_back && c0 < 0) { th -= SOLVE.step / 2; c0 = at(th); tests += (3 - j) * (SOLVE.samples + 1); }
          g[k][j] = th;
          continue;
        }
        lo = clear; from = clear + SOLVE.step;
      }
      let hi = null;
      for (let th = from; th <= top + 1e-9; th += SOLVE.step) {
        tests += (3 - j) * (SOLVE.samples + 1);
        if (at(th) < 0) { hi = th; break; }
        lo = th;
      }
      if (hi === null) { g[k][j] = Math.min(top, lo); continue; }
      for (let i = 0; i < SOLVE.refine; i += 1) { const mid = (lo + hi) / 2; tests += (3 - j) * (SOLVE.samples + 1); if (at(mid) < 0) hi = mid; else lo = mid; }
      g[k][j] = lo;
    }
    ends[k] = clearance(shape, handParts(H, wrist, f, n, a, g, k).digits[k], 0, r, only);
    // (A thumb that closed on nothing rests a little bent, not hooked in the air.)
    if (k === 4 && ends[4] > SOLVE.touch_m && g[4][1] >= lim[1] * most - 1e-6) { g[4][1] = 0.25; g[4][2] = 0.25; ends[4] = clearance(shape, handParts(H, wrist, f, n, a, g, 4).digits[4], 0, r, only); if (ends[4] < 0) { g[4][1] = 0; g[4][2] = 0; ends[4] = clearance(shape, handParts(H, wrist, f, n, a, g, 4).digits[4], 0, r, only); } }
  }
  // What came of it.
  const parts = handParts(H, wrist, f, n, a, g);
  let inside = 0, palmGap = Infinity;
  for (const p of parts.palm) { const d = dist(p); palmGap = Math.min(palmGap, d); inside = Math.max(inside, -d); }
  for (let k = 0; k < 5; k += 1) inside = Math.max(inside, -ends[k]);
  const on = ends.map((d) => d <= SOLVE.touch_m);
  const touching = on.filter(Boolean).length;
  return { side: placement.side, kind, wrist, f, n, a, g, touching, on, palm: palmGap <= SOLVE.touch_m * 1.5, inside: Math.max(0, inside), opposed: on[4] && (!clip || g[4][0] > 0) && on.slice(0, 4).filter(Boolean).length >= 2, thin: kind === "power" && thick < SOLVE.thin_m, tests };
}

//: Whether a wrap is good enough to be used: nothing through the surface, and the hand on it.
export function wrapHolds(w, kind = w.kind) {
  if (w.inside > 0.002) return false;
  if (kind === "platform" || kind === "press" || kind === "clamp") return w.palm || w.touching >= 1;
  return w.touching >= 2 || (w.palm && w.touching >= 1);
}

//: How a thing is held by its edge ("clip": a bagel, a slice, a newspaper): how far in from the edge
//: the palm meets it, and where on the palm that is (its share of the way to the knuckles).
//: ``holds``: the ways tried, each [that share, how far toward the thumb the thing lies (m)], until one
//: has the thumb down on it.
export const CLIP = Object.freeze({ in_m: 0.01, holds: [[0.62, 0], [0.55, 0.012], [0.7, 0.012], [0.7, 0.024], [0.86, 0.012], [0.86, 0.024], [0.45, 0], [0.86, 0]] });

// ---- stored ---------------------------------------------------------------------------------------

function hash32(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
//: The key a solved wrap is stored under: the shape (a model at a size, or a box), and the hand's
//: place on it. Things of one model and size share their wraps (every spice jar).
export function wrapKey(facts, p) {
  const shape = facts.asset ? `${facts.asset}@${facts.scale.toFixed(4)}` : `box:${facts.size.map((s) => s.toFixed(3)).join("x")}`;
  const r = (x, k) => x.map((c) => Math.round(c * k)).join(",");
  const s = `${shape}|${p.side}|${p.kind}|${p.handle || ""}|${r(p.at, 1000)}|${r(p.n, 100)}|${r(p.a, 100)}`;
  return hash32(s, 2166136261).toString(36) + hash32(s, 40503).toString(36);
}
//: A wrap as stored (integers: tenths of a millimetre, thousandths, hundredths of a radian).
export function packWrap(w) {
  return [w.wrist.map((c) => Math.round(c * 1e4)), w.n.map((c) => Math.round(c * 1000)), w.a.map((c) => Math.round(c * 1000)), [...w.g.flat(), w.g.lean || 0].map((c) => Math.round(c * 100)), w.touching + (w.palm ? 8 : 0) + (w.opposed ? 16 : 0)];
}
export function unpackWrap(rec, side, kind = "power") {
  const [wr, n0, a0, g0, flags] = rec, n = V.norm(n0.map((c) => c / 1000)), a = V.norm(a0.map((c) => c / 1000));
  const g = [0, 1, 2, 3, 4].map((k) => g0.slice(k * 3, k * 3 + 3).map((c) => c / 100));
  g.lean = (g0[15] || 0) / 100;
  return { side, kind, wrist: wr.map((c) => c / 1e4), n, a, f: side === "R" ? V.cross(n, a) : V.cross(a, n), g, touching: flags & 7, palm: Boolean(flags & 8), opposed: Boolean(flags & 16), inside: 0, stored: true };
}

//: The wraps in use: those solved ahead (``stored``: grips.json wraps) and those solved here, at
//: most ``cap`` of them kept (the least lately used let go), at most ``perFrame`` solved between
//: two calls of ``frame()``; one over that is put off (null now, solved on a later frame).
export function createWrapCache(H, stored = {}, { cap = 96, perFrame = 1 } = {}) {
  const live = new Map(), stats = { stored: 0, solved: 0, deferred: 0, evicted: 0, ms: 0, worst_ms: 0 };
  let budget = perFrame;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  return {
    stats,
    get size() { return live.size; },
    frame() { budget = perFrame; },
    //: The wrap of ``placement`` on ``facts`` (``shape``: its shapeFromProfile), or null if it must wait.
    get(facts, shape, placement, { force = false } = {}) {
      const key = wrapKey(facts, placement);
      let w = live.get(key);
      if (w) { live.delete(key); live.set(key, w); return w; }
      if (stored[key]) { w = unpackWrap(stored[key], placement.side, placement.kind); stats.stored += 1; }
      else {
        if (budget <= 0 && !force) { stats.deferred += 1; return null; }
        budget -= 1;
        const t0 = now();
        w = solveWrap(shape, placement, H);
        const ms = now() - t0;
        stats.solved += 1; stats.ms += ms; stats.worst_ms = Math.max(stats.worst_ms, ms);
      }
      live.set(key, w);
      if (live.size > cap) { live.delete(live.keys().next().value); stats.evicted += 1; }
      return w;
    },
  };
}

//: The grip of ``facts`` with its hands solved: the ladder's best rung, and, if the fingers find
//: no hold there, the next that holds -- never a third (the cost rule: the precise solve is for
//: the best one or two). Returns { plan, wraps: { passive: [...], active: [...] | null }, poor }
//: -- or { plan, pending: true } when a solve had to wait for a later frame, or { plan } refused.
export function solvedGrip(R, facts, cache, opts = {}, { force = false } = {}) {
  if (!facts._shape) Object.defineProperty(facts, "_shape", { value: shapeFromProfile(facts), enumerable: false });
  const shape = facts._shape;
  let plan = gripPlan(R, facts, opts);
  for (let attempt = 0; plan.ok && attempt < 2; attempt += 1) {
    const passive = plan.passive.hands.map((h) => cache.get(facts, shape, h, { force }));
    const active = plan.active ? plan.active.hands.map((h) => cache.get(facts, shape, h, { force })) : null;
    if (passive.includes(null) || active?.includes(null)) return { plan, pending: true };
    const poor = passive.some((w) => !wrapHolds(w));
    if (!poor || attempt === 1) return { plan, wraps: { passive, active }, poor };
    const next = gripPlan(R, facts, { ...opts, skip: [...(opts.skip || []), plan.rung] });
    if (!next.ok) return { plan, wraps: { passive, active }, poor };
    plan = next;
  }
  return { plan };
}
