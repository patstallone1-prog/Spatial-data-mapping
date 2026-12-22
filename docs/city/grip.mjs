// How a thing is held (docs/130-grip-engine.md). Pure: no three.js, nothing kept between calls.
//
// 1. factsOf: what the thing is to a hand -- its weight and where that weight sits, its working end
//    (a head, a blade, a spout) and the parts no hand goes on, the way it points at rest (down, up,
//    or level with the road), its handles (found in the model's own shape -- grips.json, built by
//    tools/build_grip_data.mjs -- or declared in rules.json handling.grip where a shape cannot
//    tell), its triggers and lids, and what can be done with it.
// 2. gripPlan: the ladder, in order, each rung tried only when the one before cannot hold it at
//    this strength: one hand on a handle, one hand round it, one hand under it (the body balances,
//    never bears), two hands (one on the handle), two hands round it, two hands under it against
//    the chest. Climbing asks for a grip round the top; pushing for level hands on its back. An
//    action (swing, aim, pour, open) may ask for more than carrying does.
// 3. The plan's states: the carry, the action, the keys between them, and the settle after.
//
// The frames. A thing's own ("item") frame is its model's, in metres at catalogue size, the
// origin at the middle of its box, +y up as it stands. The walker's ("body") frame: +z ahead,
// -x its right, +y up, the origin at its feet. A hand is placed by where its palm meets the thing
// (``at``), the way the palm faces (``n``, into the thing), the way its fingers point (``f``) and
// its thumb's side (``a``): a = f x n for a right hand, n x f for a left (as eat-play.mjs).
//
// Everything here is cheap rules; the fingers themselves are closed onto the shape by grip-solve.mjs,
// for the best one or two rungs only.
import { liftKg, physOf, sizeOf, swingOf } from "./handling.mjs";
import { bindingOf, itemScale } from "./objects.mjs";

export const SLICES = Object.freeze({ long: 16, up: 8 });
//: The strengths the build tool solves ahead for (a new player's, and a trained one's).
export const PRECOMPUTE_STRENGTHS = Object.freeze([20, 60]);
export const RUNGS = Object.freeze(["handle_1", "wrap_1", "under_1", "handle_2", "wrap_2", "under_2"]);
export const G = 9.81;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
const s01 = (strength) => clamp(strength ?? 20, 0, 100) / 100;
const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const vec = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
const V = vec;

// ---- quaternions (x, y, z, w), enough for a pose ---------------------------------------------------
export const quat = {
  //: The turn taking the orthonormal pair (a0, b0) to (a1, b1).
  fromBases(a0, b0, a1, b1) {
    const c0 = V.cross(a0, b0), c1 = V.cross(a1, b1);
    // M = [a1 b1 c1] * [a0 b0 c0]^T
    const m = (r, c) => a1[r] * a0[c] + b1[r] * b0[c] + c1[r] * c0[c];
    const m00 = m(0, 0), m11 = m(1, 1), m22 = m(2, 2), tr = m00 + m11 + m22;
    let x, y, z, w;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = s / 4; x = (m(2, 1) - m(1, 2)) / s; y = (m(0, 2) - m(2, 0)) / s; z = (m(1, 0) - m(0, 1)) / s; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m(2, 1) - m(1, 2)) / s; x = s / 4; y = (m(0, 1) + m(1, 0)) / s; z = (m(0, 2) + m(2, 0)) / s; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m(0, 2) - m(2, 0)) / s; x = (m(0, 1) + m(1, 0)) / s; y = s / 4; z = (m(1, 2) + m(2, 1)) / s; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m(1, 0) - m(0, 1)) / s; x = (m(0, 2) + m(2, 0)) / s; y = (m(1, 2) + m(2, 1)) / s; z = s / 4; }
    const l = Math.hypot(x, y, z, w) || 1;
    return [x / l, y / l, z / l, w / l];
  },
  rotate(q, v) {
    const [x, y, z, w] = q, t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
  },
  inverse: (q) => [-q[0], -q[1], -q[2], q[3]],
};
//: A unit vector square to ``d``, as near ``want`` as can be.
const squareTo = (want, d) => { const p = V.sub(want, V.mul(d, V.dot(want, d))); return V.len(p) < 1e-6 ? V.norm(V.cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])) : V.norm(p); };

// ---- 1. the thing's facts -------------------------------------------------------------------------

//: What rules.json handling.grip declares for item ``sku``: its own entry over the first pattern
//: its id matches.
export function declaredOf(R, sku) {
  const Gp = R.handling.grip, out = {};
  for (const [rx, d] of Gp.patterns) if (new RegExp(rx).test(sku)) { Object.assign(out, d); break; }
  return Object.assign(out, Gp.declared[sku] || {});
}

//: The slices of the thing along its longest side, in metres, from its low end: each
//: { t0, t1 (along, from the middle), hu, hv (half-widths across), cu, cv (their centre), round }.
function slicesFor(profile, scale, size, long) {
  const L = size[long], [u, v] = [0, 1, 2].filter((k) => k !== long);
  if (!profile) {
    const n = SLICES.long;
    return Array.from({ length: n }, (_, i) => ({ t0: -L / 2 + (L * i) / n, t1: -L / 2 + (L * (i + 1)) / n, hu: size[u] / 2, hv: size[v] / 2, cu: 0, cv: 0, round: 0 }));
  }
  const k = scale / 1000, mid = (ax) => profile.min[ax] + profile.size[ax] / 2, n = profile.l.length;
  return profile.l.map(([hu, hv, cu, cv, round], i) => ({
    t0: -L / 2 + (L * i) / n, t1: -L / 2 + (L * (i + 1)) / n,
    hu: hu || hv ? Math.max(hu * k, 0.0005) : 0, hv: hu || hv ? Math.max(hv * k, 0.0005) : 0, cu: hu || hv ? (cu - mid(u)) * k : 0, cv: hu || hv ? (cv - mid(v)) * k : 0, round,
  }));
}

//: Item ``sku`` as a hand finds it. ``O``: objects.json; ``data``: grips.json (its ``assets``), or
//: null (every thing is then its catalogue box, and handles are only the declared ones).
export function factsOf(R, O, data, sku) {
  const it = R.items[sku];
  if (!it || it.kg === undefined) return null;
  const Gp = R.handling.grip, H = Gp.hand, ph = physOf(R, sku), D = declaredOf(R, sku);
  const b = O ? bindingOf(O, sku) : null;
  let profile = b?.asset ? data?.assets?.[b.asset] || null : null;
  let size, scale = 1, pistol = null;
  if (profile) { scale = itemScale(O, R, sku, b); size = profile.size.map((mm) => (mm / 1000) * scale); }
  else if (b?.asset && O.assets[b.asset]) { scale = itemScale(O, R, sku, b); size = O.assets[b.asset].dims.map((m) => m * scale); }
  else if (b?.recipe || it.vessel === "plate" || it.vessel === "bowl") { const Lp = Math.max(0.08, ph.length); size = [Lp, Lp * (it.vessel === "bowl" ? 0.4 : 0.22), Lp]; }
  else size = sizeOf(ph);
  size = size.map((s) => Math.max(0.004, s));
  let long = profile ? profile.long : size.indexOf(Math.max(...size));
  if (D.handle === "pistol" && profile && profile.long === 1) {
    // A tool with a grip under its body (a drill): its length is its body's, not the grip's; the
    // grip is the narrow lower part of its height, and its working end the way the body runs on past it.
    const Y = profile.l, n = Y.length, ax = size[0] >= size[2] ? 0 : 2, hi = ax === 0 ? 0 : 1, ci = hi + 2, k = scale / 1000;
    const widest = Math.max(...Y.map((y) => y[hi]));
    let rows = 0; while (rows < n - 2 && Y[rows][hi] <= widest * 0.62) rows += 1;
    if (rows >= 2) {
      const mean = (a, i) => a.reduce((sum, y) => sum + y[i], 0) / a.length, grip = Y.slice(0, rows), body = Y.slice(rows);
      const at = [0, -size[1] / 2 + (rows * size[1]) / n / 2, 0], mid = profile.min[ax] + profile.size[ax] / 2;
      at[ax] = (mean(grip, ci) - mid) * k;
      pistol = { kind: "pistol", from: "model", at, along: 1, span: (rows * size[1]) / n, r: Math.max(0.012, mean(grip, hi === 0 ? 1 : 0) * k), end: Math.sign(mean(body, ci) - mean(grip, ci)) || 1 };
    }
    long = size[0] >= size[2] ? 0 : 2; profile = null;
  }
  const [u, v] = [0, 1, 2].filter((k) => k !== long), L = size[long];
  const S = slicesFor(profile, scale, size, long);
  const area = (s) => (s.round ? Math.PI : 4) * s.hu * s.hv;
  const areas = S.map(area), most = Math.max(...areas, 1e-9);

  // Which parts a hand closes round: thick enough not to be an edge, thin enough for the fingers.
  const [dMin, dMax] = H.handle_d_m;
  const graspable = S.map((s) => 2 * Math.min(s.hu, s.hv) >= dMin && 2 * Math.max(s.hu, s.hv) <= dMax);
  const runs = [];
  for (let i = 0; i < S.length; i += 1) {
    if (!graspable[i]) continue;
    let j = i; while (j + 1 < S.length && graspable[j + 1]) j += 1;
    runs.push({ i, j, t0: S[i].t0, t1: S[j].t1, area: areas.slice(i, j + 1).reduce((a, x) => a + x, 0) / (j - i + 1) });
    i = j;
  }
  // The working end: the declared kind says what it is, the shape says which end it is at. A head
  // or bristles are the bulkier end; a blade, teeth, a tip, the thinner; a spout or lid is the top
  // as it stands. Otherwise the end away from the longest graspable run.
  const half = S.length >> 1, lowBulk = areas.slice(0, half).reduce((a, x) => a + x, 0), highBulk = areas.slice(half).reduce((a, x) => a + x, 0);
  const longRun = runs.slice().sort((p, q) => (q.t1 - q.t0) - (p.t1 - p.t0))[0] || null;
  let end = 0;
  const kind = D.action || (D.lid ? "spout" : null);
  if (kind && pistol) end = pistol.end;
  else if (kind) {
    if (kind === "spout") end = long === 1 ? 1 : highBulk <= lowBulk ? 1 : -1;
    else if (longRun && longRun.t1 - longRun.t0 < L * 0.92) end = (longRun.t0 + longRun.t1) / 2 <= 0 ? 1 : -1;
    else if (["head", "bristles", "canopy", "lens", "jaws", "scoop"].includes(kind)) end = highBulk >= lowBulk ? 1 : -1;
    else end = highBulk <= lowBulk ? 1 : -1;
  }
  // Where no hand goes: the working end itself where it cuts, and anything declared sharp or hot.
  const keepOff = [];
  const share = D.action_share ?? Gp.action_share[kind] ?? 0;
  if (end && share) keepOff.push(end > 0 ? { t0: L / 2 - L * share, t1: L / 2, why: kind } : { t0: -L / 2, t1: -L / 2 + L * share, why: kind });
  if (D.sharp) keepOff.push({ t0: -L / 2, t1: L / 2, why: "sharp", edges: true });
  const off = (t0, t1) => keepOff.some((k) => !k.edges && t0 < k.t1 - 1e-6 && t1 > k.t0 + 1e-6);

  // Handles. From the shape: a run long enough for a palm, clear of the working end, on a thing
  // that has something else to it (a can is all one section: that is a wrap, not a handle).
  const handles = [];
  for (const r of runs) {
    let t0 = r.t0, t1 = r.t1;
    for (const k of keepOff) { if (k.edges) continue; if (k.t0 <= t0 && k.t1 > t0) t0 = Math.min(t1, k.t1); if (k.t1 >= t1 && k.t0 < t1) t1 = Math.max(t0, k.t0); }
    if (t1 - t0 < H.handle_len_m) continue;
    // (Soft things -- food, cloth, a plant -- have no handle unless one is declared: a fish's tail is not one.)
    const distinct = D.handle === "stick" || (ph.rigid && (most >= r.area * 1.8 || Boolean(end && share)));
    if (!distinct) continue;
    // (A spout's own neck is the working end, not a handle.)
    if (kind === "spout" && Math.sign((t0 + t1) / 2) === end && Math.abs((t0 + t1) / 2) > L * 0.2) continue;
    const mid = S.filter((s) => s.t0 >= t0 - 1e-6 && s.t1 <= t1 + 1e-6);
    handles.push({ kind: "stick", from: "model", t0, t1, r: mid.reduce((a, s) => a + Math.max(s.hu, s.hv), 0) / Math.max(1, mid.length) });
  }
  // Over the top: a bar or a loop far thinner than the body below it (a toolbox, a bucket's bail).
  const top = topHandle(profile, scale, size, H);
  if (top && !D.handle && ph.rigid) handles.push(top);
  // Declared, where the shape cannot tell (a ladder's rail is its whole outline; a bag's loops lie flat).
  if (pistol) handles.push(pistol);
  if (D.handle && !handles.some((h) => h.from === "model" && (h.kind === D.handle || h.kind === "pistol"))) {
    const hd = declaredHandle(D.handle, size, long, L, end, H);
    if (hd) handles.push(hd);
  }
  // A tool whose handle the shape did not show (a model too coarse): the half away from its working end.
  if (!handles.length && end && share && ["tool", "hand"].includes(ph.hold) && Math.min(size[u], size[v]) <= H.wrap_max_m * 1.25) {
    const t0 = end > 0 ? -L / 2 : -L / 2 + L * share, t1 = end > 0 ? L / 2 - L * share : L / 2;
    if (t1 - t0 >= H.handle_len_m) handles.push({ kind: "stick", from: "assumed", t0, t1, r: Math.min(size[u], size[v]) / 2 });
  }

  // Where its weight sits: each slice by its section and what it is made of there -- a struck
  // tool's head is steel on a lighter handle.
  const headDense = D.head_density ?? (kind === "head" ? Gp.head_density : 1);
  let m = 0, mt = 0, mu = 0, mv = 0;
  S.forEach((s, i) => {
    const mid = (s.t0 + s.t1) / 2, inHead = end && share && (end > 0 ? mid > L / 2 - L * share : mid < -L / 2 + L * share);
    const w = areas[i] * (inHead ? headDense : 1);
    m += w; mt += w * mid; mu += w * s.cu; mv += w * s.cv;
  });
  const cog = [0, 0, 0];
  if (m > 0) { cog[long] = mt / m; cog[u] = mu / m; cog[v] = mv / m; }
  if (D.cog_low) cog[1] = -size[1] * 0.5 * D.cog_low;

  // How it points at rest: what would spill, wilt or slide off stays up; a long thing lies level
  // with the road; a tool hangs by its handle, its working end down; the rest as it stands.
  const M = R.handling.materials[ph.material] || {};
  const open = Boolean(it.vessel && it.vessel !== "pack" && it.serve !== "pack");
  // Open on top (a plate, a bowl, a dish, a cake): no hand goes over it or round its rim.
  const openTop = Boolean(b?.recipe || it.vessel === "plate" || it.vessel === "bowl" || D.open_top);
  const rest = D.rest || (open || M.spills || ph.material === "plant" || it.vessel === "plate" || it.vessel === "bowl" ? "up"
    : L >= Gp.level_from_m || ph.hold === "shoulder" ? "level"
    : end && handles.length && kind !== "spout" ? "down" : "up");

  const triggers = [];
  if (D.trigger) triggers.push({ kind: D.trigger, finger: D.trigger_finger || "index" });
  const lids = D.lid ? [{ kind: D.lid, end: end || 1 }] : [];
  // What can be done with it.
  const actions = ["carry"];
  if (swingOf(R, sku, 100).ok) actions.push("swing");
  if (D.aim) actions.push("aim");
  if (lids.length) actions.push("open");
  if (D.lid && (M.spills || /liquid|glass|plastic|aluminium/.test(ph.material)) && D.pours !== false) actions.push("pour");
  if (D.work) actions.push(D.work);

  const f = {
    sku, name: ph.name, kg: ph.kg, material: ph.material, legacy: ph.hold, soft: !ph.rigid, fragile: ph.fragile,
    size, long, L, cross: [u, v], scale, asset: b?.asset || null,
    slender: L / Math.max(size[u], size[v], 1e-6), slices: S,
    cog, openTop, action: end ? { kind, end, share } : null, keepOff, off, handles, rest, triggers, lids, actions,
    declared: D, from: { shape: profile ? "model" : "sized", handle: handles[0]?.from || null },
  };
  Object.defineProperty(f, "off", { enumerable: false });
  return f;
}

function topHandle(profile, scale, size, H) {
  const Y = profile ? (profile.long === 1 ? profile.l : profile.y) : null;
  if (!Y) return null;
  const k = scale / 1000, n = Y.length, areas = Y.map(([a, b]) => a * b), body = Math.max(...areas);
  // The top slices: far less section than the body, one way no thicker than a hand closes round.
  let i = n - 1, rows = 0;
  while (i >= n / 2 && areas[i] > 0 && areas[i] <= body * 0.15 && 2 * Math.min(Y[i][0], Y[i][1]) * k <= H.bar_d_m) { rows += 1; i -= 1; }
  if (!rows || rows * (size[1] / n) < 0.012) return null;
  const top = Y[n - 1], [ua, va] = [0, 2];   // the cross axes of a slice across height are x and z
  const along = top[0] >= top[1] ? ua : va, span = 2 * Math.max(top[0], top[1]) * k;
  if (span < H.palm_w_m * 0.6) return null;   // a knob or a neck, not a bar
  if (profile.long === 1) return null;        // (a thing taller than wide with a thin top: a stick's own end)
  const midAx = (ax) => profile.min[ax] + profile.size[ax] / 2;
  const c = [0, size[1] / 2 - (rows * size[1]) / n / 2, 0];
  c[0] = (top[2] - midAx(0)) * k; c[2] = (top[3] - midAx(2)) * k;
  return { kind: "bar_top", from: "model", at: c, along, span, r: Math.min(top[0], top[1]) * k };
}

function declaredHandle(kind, size, long, L, end, H) {
  const [u, v] = [0, 1, 2].filter((k) => k !== long);
  if (kind === "bar_top" || kind === "loop_top") {
    const along = size[0] >= size[2] ? 0 : 2;
    return { kind, from: "declared", at: [0, size[1] / 2 + (kind === "loop_top" ? 0.03 : -0.012), 0], along, span: Math.min(size[along], 0.16), r: 0.011, free: kind === "loop_top" };
  }
  if (kind === "rail") {
    // A long open frame (a ladder): one rail, at the middle of its length.
    const side = size[u] >= size[v] ? u : v, at = [0, 0, 0];
    at[side] = size[side] / 2 - 0.02;
    return { kind: "rail", from: "declared", t0: -L / 2, t1: L / 2, r: 0.02, offset: at };
  }
  if (kind === "pistol") {
    // A grip under the body, square to its length, behind its middle (a drill).
    const at = [0, 0, 0];
    at[long] = -(end || 1) * L * 0.18; at[1] = long === 1 ? 0 : -size[1] * 0.2;
    return { kind: "pistol", from: "declared", at, along: 1, span: Math.max(0.07, size[1] * 0.55), r: 0.02 };
  }
  if (kind === "side_loop") {
    const at = [0, 0, 0]; at[size[0] >= size[2] ? 0 : 2] = Math.max(size[0], size[2]) / 2 - 0.012;
    return { kind: "side_loop", from: "declared", at, along: 1, span: Math.min(0.08, size[1] * 0.7), r: 0.008 };
  }
  if (kind === "stick") return { kind: "stick", from: "declared", t0: end > 0 ? -L / 2 : -L / 2 + L * 0.4, t1: end > 0 ? L / 2 - L * 0.4 : L / 2, r: Math.min(size[u], size[v]) / 2 };
  return null;
}

//: The thing's shape for the wrap solve: its slices in its own frame.
export function shapeFromProfile(facts) {
  return { long: facts.long, cross: facts.cross, L: facts.L, size: facts.size, slices: facts.slices, bars: facts.handles.filter((h) => h.at || h.offset).map((h) => (h.at ? { at: h.at, along: h.along, span: h.span, r: h.r } : { at: h.offset, along: facts.long, span: facts.L, r: h.r })) };
}
//: The slice at ``t`` along the longest side.
export function sliceAt(facts, t) {
  const S = facts.slices, i = clamp(Math.floor(((t + facts.L / 2) / facts.L) * S.length), 0, S.length - 1);
  return S[i];
}

// ---- 2. the ladder --------------------------------------------------------------------------------

//: What one body can do at ``strength``: the grip of a hand (N), a wrist's turning (N m), the
//: squeeze of two arms (N), a push (N), a one-arm steady hold out ahead (kg), a one-hand swing (kg).
export function bodyOf(R, strength) {
  const F = R.handling.grip.force, s = s01(strength);
  return { strength: clamp(strength ?? 20, 0, 100), lift_kg: liftKg(R, strength), grip_n: lerp(...F.grip_n, s), wrist_nm: lerp(...F.wrist_nm, s), squeeze_n: lerp(...F.squeeze_n, s),
    push_n: lerp(...F.push_n, s), aim_kg: lerp(...F.aim_kg, s), swing_kg: lerp(...F.swing_one_hand_kg, s) };
}
const muOf = (R, material) => R.handling.grip.mu[material] ?? R.handling.grip.mu.default;

//: How the thing sits in the body's frame for ``attitude`` ("down", "up", "level", "forward",
//: "tipped", "overhead"): the turn (a quaternion) from its own frame.
export function attitudeTurn(facts, attitude) {
  const Lx = V.mul(AX[facts.long], facts.action?.end || 1), U = AX[facts.cross[0]], Vv = AX[facts.cross[1]];
  const flat = facts.size[facts.cross[0]] >= facts.size[facts.cross[1]] ? U : Vv;   // its wider side
  const thin = flat === U ? Vv : U;
  const dn = Math.PI * (55 / 180);
  // (The pair taken: the long side, and the side that should face the body's left -- a hammer's
  // flat cheeks, a saw's blade, lie against the leg.)
  if (attitude === "up") return facts.long === 1 ? quat.fromBases(AX[1], AX[2], [0, facts.action?.end === -1 ? -1 : 1, 0], [0, 0, 1]) : [0, 0, 0, 1];
  if (attitude === "level") return facts.long === 1 ? quat.fromBases(Lx, thin, [0, 0, 1], [1, 0, 0]) : quat.fromBases(Lx, AX[1], [0, 0, 1], [0, 1, 0]);
  const side = facts.long === 1 ? thin : (facts.cross.includes(1) ? AX[facts.cross.find((k) => k !== 1)] : thin);
  if (attitude === "down") return quat.fromBases(Lx, side, [0, -Math.sin(dn), Math.cos(dn)], [1, 0, 0]);
  if (attitude === "forward") return quat.fromBases(Lx, side, [0, 0, 1], [1, 0, 0]);
  if (attitude === "tipped") return quat.fromBases(Lx, side, V.norm([0, -0.35, 1]), [1, 0, 0]);
  if (attitude === "raised") return quat.fromBases(Lx, side, V.norm([0, 1, -0.25]), [1, 0, 0]);
  if (attitude === "hang") return quat.fromBases(Lx, side, [0, -1, 0], [1, 0, 0]);
  return [0, 0, 0, 1];
}

//: A hand on the thing, in the thing's frame. ``nb`` / ``ab``: the way the palm faces and the
//: thumb's side wanted in the body's frame (turned into the thing's by ``q``); a bar is held
//: along ``bar`` (the thumb's side follows it), anything else as asked.
//: What counts as thin and flat to a hand closing round it (m): a phone is 73 mm by 8.
const SLAB = Object.freeze({ thick_m: 0.022, wide_m: [0.05, 0.095] });

function place(facts, q, side, role, kind, at, { nb, ab, bar = null, snap = false, t = null, share = 1, rung, handle = null }) {
  const inv = quat.inverse(q);
  let n = quat.rotate(inv, nb), a;
  if (bar) {
    a = V.dot(bar, quat.rotate(inv, ab)) >= 0 ? bar : V.mul(bar, -1);
    n = squareTo(n, a);
    if (snap) {   // flat-sided: the palm on a face, not across a corner
      const cands = [0, 1, 2].map((k) => AX[k]).filter((x) => Math.abs(V.dot(x, a)) < 0.5);
      let best = n, bd = -2;
      for (const c of cands) for (const s of [1, -1]) { const d = V.dot(V.mul(c, s), n); if (d > bd) { bd = d; best = V.mul(c, s); } }
      n = squareTo(best, a);
    }
  } else a = squareTo(quat.rotate(inv, ab), n);
  const f = side === "R" ? V.cross(n, a) : V.cross(a, n);
  const r3 = (x) => x.map((c) => Math.round(c * 1e4) / 1e4);
  return { side, role, kind, rung, at: r3(at), n: r3(V.norm(n)), a: r3(V.norm(a)), f: r3(V.norm(f)), t, share, handle };
}

//: The point of the thing's middle line at ``t`` along its longest side.
function lineAt(facts, t) {
  const s = sliceAt(facts, t), p = [0, 0, 0];
  p[facts.long] = t; p[facts.cross[0]] = s.cu; p[facts.cross[1]] = s.cv;
  return p;
}

//: The grip of item ``facts`` for a body of ``strength``. ``movement``: "walk" (or "stand"),
//: "climb_up", "climb_down", "push". ``action``: "carry", or one of facts.actions.
//: Returns { ok, rung, hands: [placements], tried: [{rung, ok, why}], passive, active, transition,
//: margin, shape, cheap } or { ok: false, reason, tried }.
export function gripPlan(R, facts, { strength = 20, movement = "walk", action = "carry", skip = [] } = {}) {
  const Gp = R.handling.grip, H = Gp.hand, B = bodyOf(R, strength), W = facts.kg * G, mu = muOf(R, facts.material);
  const tried = [], L = facts.L, tc = facts.cog[facts.long];
  const climbing = movement === "climb_up" || movement === "climb_down";
  // (Climbing, a thing hangs from the hand below it -- unless it must stay up, which it still must.)
  const attitude = movement === "push" ? "up" : climbing ? (facts.rest === "up" ? "up" : "hang") : facts.rest;
  let q = attitudeTurn(facts, attitude);
  const Lx = AX[facts.long], sign = facts.action?.end || 1;
  // The lever of the weight on a wrist holding it at ``t``: how far off the grip it sits, level.
  const leverOf = (t, att = attitude) => Math.abs(tc - t) * (att === "down" ? Math.cos(Math.PI * 55 / 180) : att === "level" || att === "forward" || att === "tipped" ? 1 : att === "hang" ? 0 : facts.long === 1 ? 0.08 : 1);
  // (Round it: thin enough one way for the thumb to meet the fingers, and no wider the other
  // than the fingers reach from the palm.)
  const wrappable = (s) => 2 * Math.min(s.hu, s.hv) <= H.wrap_max_m && 2 * Math.max(s.hu, s.hv) <= H.wrap_reach_m && Math.min(s.hu, s.hv) > 0;
  const enclose = (s) => clamp(1.25 - (2 * Math.min(s.hu, s.hv)) / (H.wrap_max_m * 1.25), 0.45, 1);
  const stick = facts.handles.find((h) => h.kind === "stick" || h.kind === "rail") || null;
  const bar = facts.handles.find((h) => h.at) || null;
  const handle = movement === "push" ? null : bar && (!stick || bar.from === "declared" || facts.long !== 1 && bar.kind !== "pistol") && bar.kind !== "pistol" ? bar : stick || bar;
  // (Hung from a bar or a loop over its top: turned so the bar runs the way you walk, as the
  // curled fingers of a hanging hand lie.)
  if (handle?.at && (handle.kind === "bar_top" || handle.kind === "loop_top") && attitude === "up" && handle.along === 0) q = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  const inward = (side) => [side === "R" ? 1 : -1, 0, 0];   // the palm of a hand at your side faces your leg
  const fail = (rung, why) => { tried.push({ rung, ok: false, why }); return null; };
  const pass = (rung, hands, extra = {}) => { tried.push({ rung, ok: true }); return { rung, hands, ...extra }; };
  const armOK = (rung, kg = facts.kg) => kg <= B.lift_kg * Gp.ladder[rung].share + 1e-9;
  const tooHeavy = (rung) => `${facts.kg} kg is more than this grip carries at strength ${Math.round(B.strength)} (${(B.lift_kg * Gp.ladder[rung].share).toFixed(1)} kg)`;

  //: A hand on a handle: on a stick at the place nearest the weight (least for the wrist to do);
  //: on a bar across the top, at its middle.
  function onHandle(side, h, rung, { t = null, share = 1, att = attitude } = {}) {
    if (h.at) {
      const barAx = AX[h.along];
      // From above for a bar over the top (the fingers hooked under it); from behind for a pistol grip.
      // A bar over the top lies in the curled fingers of a hanging hand: the palm toward your
      // leg, the fingers down and round under it, the thumb ahead. A pistol grip from behind.
      const hung = h.kind === "bar_top" || h.kind === "loop_top";
      const hand = hung ? place(facts, q, side, "handle", "hook", h.at, { nb: inward(side), ab: [0, 0, 1], bar: barAx, share, rung, handle: h.kind })
        : place(facts, [0, 0, 0, 1], side, "handle", "power", h.at, { nb: squareTo(V.mul(Lx, sign), barAx), ab: [0, 1, 0], bar: barAx, share, rung, handle: h.kind });
      return { hand, lever: Math.hypot(h.at[0] - facts.cog[0], h.at[2] - facts.cog[2]) * (h.kind === "pistol" ? 1 : 0.15), hook: h.kind !== "pistol", r: h.r };
    }
    // (The whole fist on the handle, and a little clear of what the handle carries.)
    const half = Math.min(H.palm_w_m + 0.02, h.t1 - h.t0) / 2, tg = clamp(t ?? tc, h.t0 + half, h.t1 - half), s = sliceAt(facts, tg);
    const at = h.offset ? V.add(lineAt(facts, tg), h.offset) : lineAt(facts, tg);
    // The thumb's side toward the working end; with none, toward the end with less beyond the handle.
    const beyond = (t) => (Math.abs(t) >= L / 2 - 1e-6 ? 0 : (() => { const x = sliceAt(facts, t); return x.hu * x.hv; })());
    const thumbTo = facts.action ? sign : beyond(h.t1 + 1e-4) <= beyond(h.t0 - 1e-4) ? 1 : -1;
    const hand = place(facts, q, side, "handle", "power", at, { nb: inward(side), ab: quat.rotate(q, V.mul(Lx, thumbTo)), bar: Lx, snap: !s.round && !h.offset, t: tg, share, rung, handle: h.kind });
    // (Held upright, or hanging from a hand above the weight, the load runs along the handle: friction.)
    return { hand, lever: leverOf(tg, att), hook: att === "level" || att === "forward", r: h.r, slice: s };
  }
  const holdsBy = (g, share = 1) => (g.hook ? B.grip_n * Gp.force.hook : 2 * mu * B.grip_n * (g.slice ? enclose(g.slice) : 1) * (facts.action && !g.hook ? Gp.force.stop : 1)) >= W * share;

  //: Where one hand closes round it: the wrappable place nearest the weight, off every keep-off.
  function wrapAt(prefer = tc, { top = false } = {}) {
    const half = H.palm_w_m / 2;
    let best = null;
    const S = facts.slices;
    for (let i = 0; i < S.length; i += 1) {
      const s = S[i];
      if (!wrappable(s)) continue;
      const t = clamp(prefer, s.t0, s.t1);
      // (The whole hand on what it can close round: not half on a part too thick for it.)
      if (L > H.palm_w_m && S.some((x) => x.hu > 0 && x.t0 < t + half * 0.8 && x.t1 > t - half * 0.8 && !wrappable(x))) continue;
      if (facts.off(t - Math.min(half, L / 2) * 0.6, t + Math.min(half, L / 2) * 0.6)) continue;
      const d = Math.abs(t - prefer) + (top ? 0 : 0);
      if (!best || d < best.d) best = { t, s, d };
    }
    return best;
  }
  function wrapHand(side, w, rung, opt = {}) {
    // The palm from the hand's own side; but a thin flat thing (a phone, a card, a bar of chocolate) lies
    // with its back along the palm, the fingers round one edge of it and the thumb round the other: from
    // its side the hand closed past it, on nothing.
    const [hu, hv] = [w.s.hu, w.s.hv], thin = !w.s.round && 2 * Math.min(hu, hv) < SLAB.thick_m && 2 * Math.max(hu, hv) > SLAB.wide_m[0] && 2 * Math.max(hu, hv) < SLAB.wide_m[1];
    if (thin && !opt.nb) opt = { ...opt, nb: quat.rotate(q, AX[facts.cross[hu < hv ? 0 : 1]]) };
    return place(facts, q, side, opt.role || "wrap", opt.kind || "power", lineAt(facts, w.t), { nb: opt.nb || inward(side), ab: quat.rotate(q, V.mul(Lx, sign)), bar: Lx, snap: !w.s.round, t: w.t, share: opt.share ?? 1, rung });
  }
  //: A flat hand under it (palm up), under the weight; ``dx`` to one side of it (body's left +).
  function underHand(side, rung, dx = 0, share = 1, dz = 0) {
    const inv = quat.inverse(q), down = quat.rotate(inv, [0, -1, 0]), across = dz ? quat.rotate(inv, [0, 0, 1]) : quat.rotate(inv, [1, 0, 0]);
    if (dz) dx = dz;
    // The thing's lowest point under its weight, as it is held.
    const reach = Math.abs(down[0]) * facts.size[0] / 2 + Math.abs(down[1]) * facts.size[1] / 2 + Math.abs(down[2]) * facts.size[2] / 2;
    const along = V.dot(facts.cog, down);
    const at = V.add(V.add(facts.cog, V.mul(down, reach - along)), V.mul(across, dx));
    // (One hand: the fingers ahead. Two: each from its own side, the fingers toward the other.)
    const ab = dx ? [0, 0, 1] : [side === "R" ? -1 : 1, 0, 0];
    return place(facts, q, side, "under", "platform", at, { nb: [0, 1, 0], ab, share, rung, t: at[facts.long] });
  }
  const sharp = facts.keepOff.some((k) => k.edges);
  const bodyAx = (ax) => quat.rotate(q, AX[ax]);
  const extent = (dirB) => [0, 1, 2].reduce((sum, ax) => sum + Math.abs(V.dot(bodyAx(ax), dirB)) * facts.size[ax], 0);
  const wide = extent([1, 0, 0]), deep = extent([0, 0, 1]), tall = extent([0, 1, 0]);
  //: One hand hanging at your side holds it where the walk has the hand: does it then reach the
  //: ground? (How far it hangs below the palm, as held.) A step ladder held by its rail at the side
  //: stood on edge through the pavement in the page, 12-14.
  const drags = (hand) => quat.rotate(q, hand.at)[1] + tall / 2 > (Gp.side_grip_m ?? 0.74) - (Gp.ground_clear_m ?? 0.05);
  const dragsWhy = () => `at your side it would drag on the ground (it hangs ${Math.round(tall * 100)} cm)`;

  const rungs = {
    handle_1() {
      if (!handle) return fail("handle_1", "no handle");
      if (!armOK("handle_1")) return fail("handle_1", tooHeavy("handle_1"));
      const g = onHandle("R", handle, "handle_1");
      if (!holdsBy(g)) return fail("handle_1", "it would slip from one hand");
      if (W * g.lever > B.wrist_nm) return fail("handle_1", `its weight sits ${(g.lever * 100).toFixed(0)} cm off the hand: too much for one wrist`);
      if (!climbing && !handle.at && drags(g.hand)) return fail("handle_1", dragsWhy());
      return pass("handle_1", [g.hand], { margin: Math.min(B.wrist_nm / Math.max(1e-6, W * g.lever), (B.lift_kg * Gp.ladder.handle_1.share) / facts.kg) });
    },
    wrap_1() {
      if (sharp) return fail("wrap_1", "its edges cut: no hand closes round it");
      if (facts.openTop && facts.long !== 1) return fail("wrap_1", "open on top: a hand round it would be in it");
      if (!armOK("wrap_1")) return fail("wrap_1", tooHeavy("wrap_1"));
      const w = wrapAt();
      if (!w) return fail("wrap_1", "too thick for one hand to close round");
      if (2 * mu * B.grip_n * enclose(w.s) < W) return fail("wrap_1", "it would slip from one hand");
      const lever = leverOf(w.t);
      if (W * lever > B.wrist_nm) return fail("wrap_1", `its weight sits ${(lever * 100).toFixed(0)} cm off the hand: too much for one wrist`);
      const wh = wrapHand("R", w, "wrap_1");
      if (!climbing && drags(wh)) return fail("wrap_1", dragsWhy());
      return pass("wrap_1", [wh], { margin: Math.min((2 * mu * B.grip_n * enclose(w.s)) / W, (B.lift_kg * Gp.ladder.wrap_1.share) / facts.kg) });
    },
    under_1() {
      if (climbing) return fail("under_1", "nothing balances on a hand while climbing");
      if (!armOK("under_1")) return fail("under_1", tooHeavy("under_1"));
      if (Math.max(wide, deep) > Gp.under_1_max_m) return fail("under_1", "too wide to balance on one hand");
      if (tall > Gp.under_1_tall_m && tall > 2.2 * Math.min(wide, deep)) return fail("under_1", "too tall to balance on one hand");
      return pass("under_1", [underHand("R", "under_1")], { margin: (B.lift_kg * Gp.ladder.under_1.share) / facts.kg, balanced: Math.max(wide, deep) > H.palm_w_m * 2.2 });
    },
    handle_2() {
      if (!handle) return fail("handle_2", "no handle");
      if (climbing) return fail("handle_2", "a hand is needed to climb");
      if (!armOK("handle_2")) return fail("handle_2", tooHeavy("handle_2"));
      const g = onHandle("R", handle, "handle_2", { share: 0.5 });
      // The other hand where it lifts most: past the weight from the first, closed right round
      // it where it can be, never on a part no hand goes on.
      let other = null;
      if (handle.at) other = underHand("L", "handle_2", 0, 0.5);
      else {
        const tg = g.hand.t, far = tc + (tc - tg), want = Math.abs(far - tg) < H.palm_w_m * 1.2 ? tg + Math.sign((tc - tg) || sign) * H.palm_w_m * 1.2 : far;
        const w = wrapAt(clamp(want, -L / 2 + H.palm_w_m / 2, L / 2 - H.palm_w_m / 2));
        if (w && Math.abs(w.t - tg) >= H.palm_w_m * 0.9) other = wrapHand("L", w, "handle_2", { role: "assist", share: 0.5 });
        else if (!sharp && !facts.off(-L / 2, L / 2)) other = underHand("L", "handle_2", 0, 0.5);
      }
      if (!other) return fail("handle_2", "nowhere safe for the second hand");
      other.role = "assist";
      return pass("handle_2", [g.hand, other], { margin: (B.lift_kg * Gp.ladder.handle_2.share) / facts.kg });
    },
    wrap_2() {
      if (climbing) return fail("wrap_2", "a hand is needed to climb");
      if (sharp) return fail("wrap_2", "its edges cut");
      if (!armOK("wrap_2")) return fail("wrap_2", tooHeavy("wrap_2"));
      if (wide > Gp.arm_span_m) return fail("wrap_2", "wider than the arms reach round");
      if (2 * mu * B.squeeze_n < W) return fail("wrap_2", "it would slip from between the hands");
      // A hand on each side, the palms facing, the thumbs up.
      const inv = quat.inverse(q), hands = ["R", "L"].map((side) => {
        const out = side === "R" ? [-1, 0, 0] : [1, 0, 0], d = quat.rotate(inv, out);
        const reach = [0, 1, 2].reduce((sum, ax) => sum + Math.abs(d[ax]) * facts.size[ax] / 2, 0);
        const at = V.add(facts.cog, V.mul(d, reach - V.dot(facts.cog, d)));
        return place(facts, q, side, "wrap", "clamp", at, { nb: V.mul(out, -1), ab: [0, 1, 0], share: 0.5, rung: "wrap_2", t: at[facts.long] });
      });
      if (hands.some((h) => facts.off(h.t - 0.02, h.t + 0.02))) return fail("wrap_2", "the hands would lie on its working end");
      return pass("wrap_2", hands, { margin: Math.min((2 * mu * B.squeeze_n) / W, (B.lift_kg * Gp.ladder.wrap_2.share) / facts.kg) });
    },
    under_2() {
      if (climbing) return fail("under_2", "a hand is needed to climb");
      if (!armOK("under_2")) return fail("under_2", tooHeavy("under_2"));
      // (A long thing level with the road: at your side, a hand under it behind its middle and one ahead.)
      if (attitude === "level" && deep > 1) { const dz = clamp(deep * 0.14, 0.16, 0.3); return pass("under_2", [underHand("R", "under_2", 0, 0.5, -dz), underHand("L", "under_2", 0, 0.5, dz)], { margin: B.lift_kg / facts.kg, side: true }); }
      const dx = clamp(wide * 0.3, 0.06, 0.28);
      return pass("under_2", [underHand("R", "under_2", -dx, 0.5), underHand("L", "under_2", dx, 0.5)], { margin: B.lift_kg / facts.kg, chest: true });
    },
    //: Climbing: one hand round its top, the thing hanging below it clear of the knees.
    top_1() {
      if (!armOK("wrap_1")) return fail("top_1", tooHeavy("wrap_1"));
      if (bar && bar.kind !== "pistol") { const g = onHandle("R", bar, "top_1"); if (holdsBy(g)) return pass("top_1", [g.hand], { margin: (B.grip_n * Gp.force.hook) / W }); }
      if (sharp) return fail("top_1", "its edges cut");
      if (attitude === "up" && facts.long !== 1) return fail("top_1", "it must stay level: there is no top to hang it by");
      const topT = (attitude === "up" ? 1 : -sign) * (L / 2 - H.palm_w_m * 0.6);
      const w = wrapAt(topT, { top: true });
      if (!w || Math.abs(w.t - topT) > L * 0.3 + 0.03) return fail("top_1", "its top is too thick for one hand to close round");
      if (2 * mu * B.grip_n * enclose(w.s) * (facts.action ? Gp.force.stop : 1) < W) return fail("top_1", "it would slip from the hand");
      return pass("top_1", [wrapHand("R", w, "top_1", { role: "top" })], { margin: (2 * mu * B.grip_n * enclose(w.s)) / W });
    },
    //: Pushing: both hands level on its back, the thing on the ground taking its own weight.
    push_2() {
      const ground = Gp.push_mu, need = ground * W;
      if (need > B.push_n) return fail("push_2", `it takes ${Math.round(need)} N to slide; you push ${Math.round(B.push_n)} N`);
      const inv = quat.inverse(q), back = quat.rotate(inv, [0, 0, -1]), reach = [0, 1, 2].reduce((sum, ax) => sum + Math.abs(back[ax]) * facts.size[ax] / 2, 0);
      const up = quat.rotate(inv, [0, 1, 0]), across = quat.rotate(inv, [1, 0, 0]);
      const h = clamp(Gp.push_height_m, 0.1, tall - 0.04) - tall / 2, dx = clamp(wide * 0.3, 0.08, 0.25);
      const hands = ["R", "L"].map((side) => place(facts, q, side, "push", "press", V.add(V.add(V.mul(back, reach), V.mul(up, h)), V.mul(across, side === "R" ? -dx : dx)),
        { nb: [0, 0, 1], ab: [side === "R" ? 1 : -1, 0, 0], share: 0.5, rung: "push_2", t: null }));
      return pass("push_2", hands, { margin: B.push_n / Math.max(1e-6, need), grounded: true });
    },
  };

  if (facts.kg > B.lift_kg && movement !== "push") {
    // (The same answer, in the same words, as handling.mjs canLift: the one "too heavy" path.)
    return { ok: false, sku: facts.sku, tried, tooHeavy: true, reason: `${facts.name} (${facts.kg} kg) is too heavy for you to lift: you can lift ${Math.round(B.lift_kg)} kg (strength ${Math.round(B.strength)}).` };
  }
  const order = movement === "push" ? ["push_2"] : climbing ? ["top_1", "handle_1", "wrap_1"] : RUNGS;
  let chosen = null;
  const alternates = [];
  for (const r of order) {
    // (A rung the wrap solve found no hold on: grip-solve.mjs solvedGrip.)
    if (skip.includes(r)) { tried.push({ rung: r, ok: false, why: "the fingers found no hold there" }); continue; }
    const got = rungs[r]();
    if (!got) continue;
    if (!chosen) chosen = got; else { alternates.push(got); break; }   // (the next that holds: the solve's fallback)
  }
  if (!chosen) {
    const why = climbing ? `The ${facts.name.toLowerCase()} takes both hands: you cannot climb with it.` : movement === "push" ? `The ${facts.name.toLowerCase()} will not slide for you: ${tried[0]?.why}.` : `There is no way to hold the ${facts.name.toLowerCase()}: ${tried.map((t) => t.why).join("; ")}.`;
    return { ok: false, sku: facts.sku, tried, reason: why };
  }

  // ---- 3. the states ------------------------------------------------------------------------------
  const two = chosen.hands.length === 2;
  const carryAt = chosen.grounded ? [0, tall / 2, 0.42 + deep / 2]
    : chosen.side ? [-(0.16 + Math.min(0.3, wide / 2)), 0.92, 0.08]
    : chosen.chest ? [0, 1.02 + Math.min(0.12, tall * 0.2), 0.14 + deep / 2]
    // (A long thing level at your side: its near face clear of the hip, 0.16 m out.)
    : two ? (facts.rest === "level" && L > 1 ? [-(0.16 + Math.max(0.08, Math.min(0.35, wide / 2))), 0.86, 0.12] : [0, 1.05, 0.14 + deep / 2])
    : chosen.rung === "under_1" ? [-0.2, 1.02, 0.28] : null;
  const passive = { attitude, turn: q, lead: carryAt ? "object" : "wrist", at: carryAt, hands: chosen.hands, firm: clamp(1 / (chosen.margin || 1), 0.25, 1), chest: Boolean(chosen.chest), balanced: Boolean(chosen.balanced) };
  const plan = {
    ok: true, sku: facts.sku, rung: chosen.rung, movement, action, strength: B.strength, hands: chosen.hands, tried, alternates,
    passive, active: null, transition: null, margin: chosen.margin,
    // Its shape as carried, for what it runs into: a rod along its longest side, in its own frame.
    shape: { a: V.mul(Lx, -L / 2), b: V.mul(Lx, L / 2), r: Math.min(0.3, Math.max(facts.size[facts.cross[0]], facts.size[facts.cross[1]]) / 2), reach: L / 2 },
    // For a figure too far to solve fingers for: the old hold kind and one curl.
    // ("hang": the arm as the walk has it, straight down -- a tool by its handle, a bag by its loops.)
    cheap: { hold: two ? "two_hands" : chosen.hands[0].kind === "platform" ? "hand" : chosen.hands[0].kind === "hook" || attitude === "down" || attitude === "hang" ? "hang" : "hand", curl: chosen.hands[0].kind === "platform" ? 0.15 : chosen.hands[0].kind === "clamp" ? 0.3 : 0.8 },
  };
  if (action !== "carry") {
    const act = actionState(R, facts, plan, B, { q, onHandle, wrapAt, wrapHand, underHand, handle: stick || handle, holdsBy, mu, leverOf });
    if (!act.ok) return { ok: false, sku: facts.sku, tried, reason: act.reason, carry: plan };
    plan.active = act.active; plan.transition = act.transition;
  }
  return plan;
}

//: The action's own pose and the way into it. The hands of the carry stay where they are unless
//: the action needs them elsewhere (a swing from the handle's end; a second hand to aim, to open).
function actionState(R, facts, plan, B, K) {
  const Gp = R.handling.grip, H = Gp.hand, action = plan.action, L = facts.L, sign = facts.action?.end || 1, W = facts.kg * G;
  if (!facts.actions.includes(action)) return { ok: false, reason: `The ${facts.name.toLowerCase()} does not ${action}.` };
  const T = Gp.transition, first = plan.hands[0];
  const keys = (dur, shift, firm) => ({ dur_s: dur, settle_s: T.settle_s, keys: [{ t: 0, grip: "passive", firm: plan.passive.firm }, ...(shift ? [{ t: T.shift_at, grip: "shift", firm: Math.min(1, firm) }] : []), { t: 1, grip: "active", firm: Math.min(1, firm) }] });
  if (action === "swing") {
    const sw = swingOf(R, facts.sku, B.strength);
    if (!sw.ok) return { ok: false, reason: sw.reason };
    const h = K.handle && !K.handle.at ? K.handle : null;
    // From the handle's far end (the longest lever), or where it is held if it has no handle.
    const half = H.palm_w_m / 2, tEnd = h ? (sign > 0 ? h.t0 + half : h.t1 - half) : first.t ?? 0;
    const lever = Math.abs((sign * L) / 2 - tEnd), reach = 0.62 + lever;
    // What the swing asks of the grip: the thing's own weight and its pull outward at the blow.
    const joules = sw.joules ?? (Gp.force.swing_j[0] + (Gp.force.swing_j[1] - Gp.force.swing_j[0]) * (B.strength / 100));
    const v = Math.sqrt((2 * joules) / Math.max(0.05, facts.kg)), pull = (facts.kg * v * v) / reach + W;
    const one = 2 * K.mu * B.grip_n * Gp.force.stop;
    const hands2 = Boolean(facts.declared.swing_hands === 2 || facts.kg > B.swing_kg || pull > one);
    const g = h ? K.onHandle("R", h, plan.rung, { t: tEnd, att: "forward", share: hands2 ? 0.5 : 1 }).hand : { ...first };
    const hands = [g];
    if (hands2) {
      if (!h) return { ok: false, reason: `The ${facts.name.toLowerCase()}: too much to swing with one hand, and nowhere for the other.` };
      const t2 = tEnd + sign * Math.min(H.palm_w_m * 1.15, Math.max(0, (h.t1 - h.t0) - H.palm_w_m));
      if (facts.off(t2 - half, t2 + half) || Math.abs(t2 - tEnd) < H.palm_w_m * 0.9) return { ok: false, reason: `The ${facts.name.toLowerCase()}: its handle is too short for both hands.` };
      const g2 = K.onHandle("L", h, plan.rung, { t: t2, att: "forward", share: 0.5 }).hand; g2.role = "assist";
      hands.push(g2);
    }
    const firm = pull / (one * (hands2 ? 2 : 1));
    return { ok: true, active: { action, attitude: "hand", lead: "hand", hands, needs: hands.length, firm: clamp(firm, 0.5, 1), pull_n: pull, speed_mps: v, shifted: Math.abs((first.t ?? tEnd) - tEnd) > 0.01 }, transition: keys(T.swing_s, true, firm) };
  }
  if (action === "aim") {
    const q = attitudeTurn(facts, "forward"), lever = K.leverOf(first.t ?? 0, "forward");
    // Held out and steady: more than carrying asks.
    const hands2 = facts.kg > B.aim_kg || W * lever > B.wrist_nm * Gp.fine_margin;
    const hands = [first];
    if (hands2) { const s = placeSupport(facts, q, first); if (!s) return { ok: false, reason: `The ${facts.name.toLowerCase()}: too heavy to hold out with one hand, and nowhere for the other.` }; hands.push(s); }
    return { ok: true, active: { action, attitude: "forward", turn: q, lead: "object", at: hands2 ? [-0.06, 1.3, 0.42] : [-0.2, 1.28, 0.5], hands, needs: hands.length, firm: 0.7, trigger: facts.triggers[0] || null }, transition: keys(T.aim_s, false, 0.7) };
  }
  if (action === "pour" || action === "open") {
    const q = attitudeTurn(facts, action === "pour" ? "tipped" : "up");
    const hands = [first];
    if (action === "open") {
      // One hand holds it, the other turns the lid: both, though one carries it.
      if (plan.hands.length > 1) return { ok: false, reason: `Both hands are holding the ${facts.name.toLowerCase()}: set it down to open it.` };
      const end = facts.lids[0].end, tl = end * (L / 2), at = [0, 0, 0]; at[facts.long] = tl;
      const s = sliceAt(facts, tl - end * 1e-4); at[facts.cross[0]] = s.cu; at[facts.cross[1]] = s.cv;
      const lid = place(facts, [0, 0, 0, 1], "L", "lid", "pinch", at, { nb: V.mul(AX[facts.long], -end), ab: AX[facts.cross[0]], share: 0, rung: plan.rung, t: tl });
      hands.push(lid);
    }
    return { ok: true, active: { action, attitude: action === "pour" ? "tipped" : "up", turn: q, lead: "object", at: action === "pour" ? [-0.16, 1.12, 0.4] : [0, 1.08, 0.3], hands, needs: hands.length, firm: 0.6, lid: facts.lids[0] || null }, transition: keys(T.pour_s, false, 0.6) };
  }
  // A tool's own work (sweep, dig, cut): both hands on the handle, the working end down ahead.
  const h = K.handle && !K.handle.at ? K.handle : null;
  if (!h) return { ok: false, reason: `The ${facts.name.toLowerCase()} has no handle to work it by.` };
  const q = attitudeTurn(facts, "down"), half = H.palm_w_m / 2;
  const t1 = sign > 0 ? h.t0 + half : h.t1 - half, t2 = clamp(t1 + sign * Math.max(H.palm_w_m * 1.2, (h.t1 - h.t0) * 0.5), h.t0 + half, h.t1 - half);
  const hands = [K.onHandle("R", h, plan.rung, { t: t1, att: "down", share: 0.5 }).hand];
  if ((facts.declared.work_hands ?? 2) === 2 && Math.abs(t2 - t1) >= H.palm_w_m * 0.9) { const g2 = K.onHandle("L", h, plan.rung, { t: t2, att: "down", share: 0.5 }).hand; g2.role = "assist"; hands.push(g2); }
  return { ok: true, active: { action, attitude: "down", turn: q, lead: "object", at: [-0.05, 0.95, 0.42], hands, needs: hands.length, firm: 0.75 }, transition: keys(T.work_s, true, 0.75) };
}

//: A second hand under the fore part of a thing held out (aiming): palm up, ahead of the first.
function placeSupport(facts, q, first) {
  const inv = quat.inverse(q), sign = facts.action?.end || 1, L = facts.L;
  let t = clamp((first.t ?? first.at[facts.long]) + sign * Math.max(0.09, L * 0.3), -L / 2 + 0.03, L / 2 - 0.03);
  // (Short of the working end: under the body just behind it.)
  for (const k of facts.keepOff) if (!k.edges && t + 0.03 > k.t0 && t - 0.03 < k.t1) t = sign > 0 ? k.t0 - 0.035 : k.t1 + 0.035;
  if (facts.off(t - 0.03, t + 0.03) || Math.abs(t - (first.t ?? first.at[facts.long])) < 0.05) return null;
  const s = sliceAt(facts, t), down = quat.rotate(inv, [0, -1, 0]), at = [0, 0, 0];
  at[facts.long] = t; at[facts.cross[0]] = s.cu; at[facts.cross[1]] = s.cv;
  const reach = Math.abs(down[facts.cross[0]]) * s.hu + Math.abs(down[facts.cross[1]]) * s.hv;
  return place(facts, q, "L", "assist", "platform", V.add(at, V.mul(down, reach)), { nb: [0, 1, 0], ab: [1, 0, 0], share: 0.4, rung: first.rung, t });
}

//: Whether the grip keeps the thing through a jolt of ``accel`` (m/s^2, on top of gravity): a
//: blow taken, a fall. False: it is let go (the page's drop).
export function holdsThrough(plan, accel) {
  if (!plan?.ok) return false;
  return plan.margin * G >= G + Math.max(0, accel) * (plan.hands.length === 2 ? 0.6 : 1);
}

//: Which figures get the solved fingers: the player, and anyone within ``near_m`` or in the same
//: room; the rest the plan's cheap pose. ``solved``: how many near figures already have them.
export function tierOf(R, { player = false, dist = Infinity, sameRoom = false, solved = 0 } = {}) {
  const C = R.handling.grip.caps;
  if (player) return "solved";
  if ((sameRoom || dist <= C.near_m) && solved < C.near_figures) return "solved";
  return "cheap";
}

//: The grip a player needs to hold ``sku`` at all: { ok, reason } in canLift's own words when not.
export function canGrip(R, O, data, sku, strength, opt = {}) {
  const facts = factsOf(R, O, data, sku);
  if (!facts) return { ok: false, reason: "There is nothing to hold." };
  const plan = gripPlan(R, facts, { strength, ...opt });
  return plan.ok ? { ok: true, rung: plan.rung, hands: plan.hands.length } : { ok: false, reason: plan.reason, tooHeavy: Boolean(plan.tooHeavy) };
}
