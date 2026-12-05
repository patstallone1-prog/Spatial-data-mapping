// Hit volumes: the shapes a blow, a thrown thing or a body meets (docs/100, part 1).
//
// What a contact does is decided elsewhere, by laws that are kept as they are: the material
// engine's strike (mechanics.mjs), the bodies law (bodies.mjs), the push on a person
// (hit-reaction.mjs) and the crash (crash.mjs). What they were missing was WHERE the contact is:
//   * a person was an upright circle round their feet, and the zone a fist landed on came from
//     the height it was aimed at, with a roll for the arm;
//   * a car was one box with four zones;
//   * a thing in the street was its middle.
// Here each is its real parts:
//   * a person: 17 parts on their bones (personVolumes);
//   * a car: 29 parts, each damaged on its own (carVolumes);
//   * a thing: one or two parts (objectVolumes).
// A fist is met by the path it moved along since the last frame (sweep), so a fast fist on a slow
// frame cannot pass through a body unseen.
//
// Shapes (all in the world's metres):
//   sphere   { kind: "sphere", c: [x, y, z], r }
//   capsule  { kind: "capsule", a: [x, y, z], b: [x, y, z], r }
//   box      { kind: "box", c: [x, y, z], h: [hx, hy, hz], ax: [[...], [...], [...]] }  (unit axes)
// Pure: no three.js, no clock, no randomness (tests/hit_volumes.test.mjs).

import { CAR_STRIKE } from "./car-strike.mjs";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

//: The law's own numbers.
export const HITS = Object.freeze({
  //: A fist's radius (m): the knuckles' half-width.
  fist_r: 0.045,
  //: The broad phase's cell (m).
  cell_m: 4,
  //: Who is armed (their parts posed and tested): within this of the walker (m), and anything a
  //: moving car may meet this far ahead of it (m).
  reach_m: 2.5, car_ahead_m: 6,
  //: The most of each kind armed at once; past it the one armed longest ago is let go.
  budget: Object.freeze({ person: 8, car: 6, thing: 32 }),
});

// ---------------------------------------------------------------------------------------------
// Distances and the sweep
// ---------------------------------------------------------------------------------------------

//: The nearest point to ``p`` on the segment a-b, and its share t along it.
export function closestOnSegment(p, a, b) {
  const ab = sub(b, a), L2 = dot(ab, ab);
  const t = L2 > 1e-12 ? clamp(dot(sub(p, a), ab) / L2, 0, 1) : 0;
  return { t, q: add(a, mul(ab, t)) };
}

//: The nearest points of two segments (p0-p1 and q0-q1): {s, t, a, b, d}.
export function segmentSegment(p0, p1, q0, q1) {
  const d1 = sub(p1, p0), d2 = sub(q1, q0), r = sub(p0, q0);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const A = add(p0, mul(d1, s)), B = add(q0, mul(d2, t));
  return { s, t, a: A, b: B, d: len(sub(A, B)) };
}

//: A point in a box's own frame.
function toBox(box, p) { const d = sub(p, box.c); return [dot(d, box.ax[0]), dot(d, box.ax[1]), dot(d, box.ax[2])]; }
function fromBox(box, l) { return add(box.c, add(add(mul(box.ax[0], l[0]), mul(box.ax[1], l[1])), mul(box.ax[2], l[2]))); }

//: How far a point is outside a shape (m; less than 0 inside), the nearest point of its surface,
//: and the way out (unit, at the surface).
export function pointDistance(shape, p) {
  if (shape.kind === "sphere") {
    const d = sub(p, shape.c), L = len(d), n = L > 1e-9 ? mul(d, 1 / L) : [0, 1, 0];
    return { d: L - shape.r, q: add(shape.c, mul(n, shape.r)), n };
  }
  if (shape.kind === "capsule") {
    const { q: axis } = closestOnSegment(p, shape.a, shape.b), d = sub(p, axis), L = len(d);
    const n = L > 1e-9 ? mul(d, 1 / L) : norm([shape.b[2] - shape.a[2], 0, shape.a[0] - shape.b[0]]);
    return { d: L - shape.r, q: add(axis, mul(n, shape.r)), n };
  }
  const l = toBox(shape, p), h = shape.h;
  const out = [Math.max(0, Math.abs(l[0]) - h[0]), Math.max(0, Math.abs(l[1]) - h[1]), Math.max(0, Math.abs(l[2]) - h[2])];
  const outside = len(out);
  if (outside > 0) {
    const cl = [clamp(l[0], -h[0], h[0]), clamp(l[1], -h[1], h[1]), clamp(l[2], -h[2], h[2])], q = fromBox(shape, cl);
    return { d: outside, q, n: norm(sub(p, q)) };
  }
  // Inside: out through the nearest face.
  let k = 0, best = Infinity;
  for (let i = 0; i < 3; i += 1) { const m = h[i] - Math.abs(l[i]); if (m < best) { best = m; k = i; } }
  const cl = [...l]; cl[k] = Math.sign(l[k] || 1) * h[k];
  return { d: -best, q: fromBox(shape, cl), n: mul(shape.ax[k], Math.sign(l[k] || 1)) };
}

//: The first point along the segment p0-p1 (a ball of radius ``r`` swept along it) at which it
//: meets ``shape``: {t (0..1 along it), point (on the shape's surface), normal} or null. A sweep
//: that starts inside meets at t = 0.
export function sweep(shape, p0, p1, r = 0) {
  const L = len(sub(p1, p0));
  const start = pointDistance(shape, p0);
  if (start.d <= r) return { t: 0, point: start.q, normal: start.n };
  if (L < 1e-9) return null;
  // Conservative advancement: step by the distance to the surface less the radius, which can never
  // step past it (every shape here is convex).
  let t = 0;
  for (let i = 0; i < 48; i += 1) {
    const p = lerp(p0, p1, t), g = pointDistance(shape, p);
    if (g.d <= r + 1e-4) return { t, point: g.q, normal: g.n };
    t += (g.d - r) / L;
    if (t > 1) return null;
  }
  return null;
}

//: The first of ``volumes`` the segment meets: {volume, t, point, normal} or null.
//: Where two parts meet at a joint their rounded ends overlap (a pelvis's top and a belly's
//: bottom): a path that meets both within ``JOINT_TIE_M`` of each other is given to the part whose
//: shaft, not its rounded end, is where it touched.
const JOINT_TIE_M = 0.04;
function onShaft(shape, p) {
  if (shape.kind !== "capsule") return true;
  const { t } = closestOnSegment(p, shape.a, shape.b);
  return t > 1e-3 && t < 1 - 1e-3;
}
export function sweepFirst(volumes, p0, p1, r = HITS.fist_r) {
  const L = len(sub(p1, p0)) || 1, hits = [];
  for (const v of volumes) {
    const h = sweep(v.shape, p0, p1, r);
    if (h) hits.push({ volume: v, ...h });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.t - b.t);
  const first = hits[0], tie = hits.filter((h) => (h.t - first.t) * L <= JOINT_TIE_M);
  if (tie.length > 1) {
    const at = lerp(p0, p1, first.t), shaft = tie.find((h) => onShaft(h.volume.shape, at));
    if (shaft) return shaft;
  }
  return first;
}

//: Whether two shapes overlap, and by how much (m): {hit, depth}.
export function overlap(A, B) {
  const axisOf = (s) => (s.kind === "sphere" ? [s.c, s.c] : s.kind === "capsule" ? [s.a, s.b] : null);
  const a = axisOf(A), b = axisOf(B);
  if (a && b) { const g = segmentSegment(a[0], a[1], b[0], b[1]), depth = A.r + B.r - g.d; return { hit: depth > 0, depth }; }
  if (a && !b) { const g = sweep(B, a[0], a[1], A.r); return { hit: Boolean(g), depth: g ? A.r - Math.max(0, pointDistance(B, lerp(a[0], a[1], g.t)).d) : 0 }; }
  if (!a && b) return overlap(B, A);
  // Two boxes: their corners against each other (enough for the coarse things it is asked of).
  for (const [P, Q] of [[A, B], [B, A]]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const corner = fromBox(P, [sx * P.h[0], sy * P.h[1], sz * P.h[2]]);
    const g = pointDistance(Q, corner);
    if (g.d <= 0) return { hit: true, depth: -g.d };
  }
  const g = pointDistance(B, A.c);
  return { hit: g.d <= 0, depth: Math.max(0, -g.d) };
}

// ---------------------------------------------------------------------------------------------
// A person: 17 parts on their bones
// ---------------------------------------------------------------------------------------------

//: The joints a person's parts are hung from, by their Mixamo names in lower case without the
//: rig's prefix ("hips", "leftforearm"). Where a rig has no spine2, spine1 stands for it.
export const JOINTS = Object.freeze(["hips", "spine", "spine1", "spine2", "neck", "head",
  "leftarm", "leftforearm", "lefthand", "rightarm", "rightforearm", "righthand",
  "leftupleg", "leftleg", "leftfoot", "lefttoebase", "rightupleg", "rightleg", "rightfoot", "righttoebase"]);

//: The 17 parts: the joints each runs between, its radius for someone 1.75 m tall of middling
//: build (m; ``fat`` adds to the trunk's, ``muscle`` to the limbs'), and what it is as a body
//: (hit-reaction.mjs BODY_PARTS: its layers, its bone's breaking force, the zone of the push).
//: Radii from anthropometric girths (head circumference 57 cm; neck 38; chest 100; waist 85;
//: upper arm 31; forearm 26; thigh 55; calf 37: ANSUR II means, roughly).
export const PERSON_PARTS = Object.freeze([
  { part: "head", kind: "sphere", from: "head", up: 0.1, r: 0.1 },
  { part: "neck", kind: "capsule", from: "neck", to: "head", r: 0.06 },
  { part: "chest", kind: "capsule", from: "spine2", to: "neck", r: 0.15, trunk: true, shorten: [0, 0.35] },
  { part: "belly", kind: "capsule", from: "spine", to: "spine2", r: 0.14, trunk: true },
  { part: "pelvis", kind: "capsule", from: "hips", to: "spine", r: 0.15, trunk: true },
  { part: "upperarm_l", kind: "capsule", from: "leftarm", to: "leftforearm", r: 0.05, limb: true },
  { part: "forearm_l", kind: "capsule", from: "leftforearm", to: "lefthand", r: 0.042, limb: true },
  { part: "hand_l", kind: "capsule", from: "lefthand", along: "leftforearm", ahead: 0.09, r: 0.045 },
  { part: "upperarm_r", kind: "capsule", from: "rightarm", to: "rightforearm", r: 0.05, limb: true },
  { part: "forearm_r", kind: "capsule", from: "rightforearm", to: "righthand", r: 0.042, limb: true },
  { part: "hand_r", kind: "capsule", from: "righthand", along: "rightforearm", ahead: 0.09, r: 0.045 },
  { part: "thigh_l", kind: "capsule", from: "leftupleg", to: "leftleg", r: 0.08, limb: true },
  { part: "shin_l", kind: "capsule", from: "leftleg", to: "leftfoot", r: 0.055, limb: true },
  { part: "foot_l", kind: "capsule", from: "leftfoot", to: "lefttoebase", r: 0.045, ahead: 0.14 },
  { part: "thigh_r", kind: "capsule", from: "rightupleg", to: "rightleg", r: 0.08, limb: true },
  { part: "shin_r", kind: "capsule", from: "rightleg", to: "rightfoot", r: 0.055, limb: true },
  { part: "foot_r", kind: "capsule", from: "rightfoot", to: "righttoebase", r: 0.045, ahead: 0.14 },
]);

//: The parts of someone posed at ``joints`` ({name: [x, y, z]} in the world, JOINTS' names):
//: [{part, shape}]. ``height_m``, ``fat`` (0 lean .. 1 heavy) and ``muscle`` (0..1) size them.
//: A part whose joints are missing is left out.
export function personVolumes(joints, { height_m = 1.75, fat = 0.45, muscle = 0.3, owner = null } = {}) {
  const k = height_m / 1.75, J = (n) => joints[n] || (n === "spine2" ? joints.spine1 : n === "spine1" ? joints.spine2 : null);
  const out = [];
  for (const P of PERSON_PARTS) {
    let r = P.r * k;
    if (P.trunk) r *= 0.85 + 0.45 * fat;
    if (P.limb) r *= 0.85 + 0.3 * muscle + 0.15 * fat;
    const a = J(P.from);
    if (!a) continue;
    let shape = null;
    if (P.kind === "sphere") {
      const neck = J("neck"), up = neck ? norm(sub(a, neck)) : [0, 1, 0];
      shape = { kind: "sphere", c: add(a, mul(up, P.up * k)), r };
    } else if (P.along) {
      const back = J(P.along);
      const dir = back ? norm(sub(a, back)) : [0, -1, 0];
      shape = { kind: "capsule", a, b: add(a, mul(dir, P.ahead * k)), r };
    } else {
      let b = J(P.to);
      if (!b && P.ahead) {
        const knee = P.from.startsWith("left") ? J("leftleg") : J("rightleg");
        const down = knee ? norm(sub(a, knee)) : [0, -1, 0];
        // No toe joint: the foot runs ahead of the ankle, the way the shin leans (else forward).
        const flat = [down[0], 0, down[2]];
        b = add(a, mul(len(flat) > 1e-3 ? norm(flat) : [0, 0, 1], P.ahead * k));
      }
      if (!b) continue;
      let A = a, B = b;
      if (P.shorten) { A = lerp(a, b, P.shorten[0]); B = lerp(b, a, P.shorten[1]); }
      // A capsule's ends are rounded by its radius: drawn from joint to joint it would stand out
      // past each joint by r, into the next part's room. Pulled in by half of it.
      // (The trunk's parts run joint to joint: they are one body, and a gap between their shafts
      // left the navel to whichever rounded end reached it.)
      const L = len(sub(B, A)), pull = P.trunk ? 0 : Math.min(r * 0.5, L * 0.3), u = L > 1e-9 ? mul(sub(B, A), 1 / L) : [0, 1, 0];
      shape = { kind: "capsule", a: add(A, mul(u, pull)), b: sub(B, mul(u, pull)), r };
    }
    out.push({ owner, part: P.part, shape });
  }
  return out;
}

//: The parts of a person standing upright at (x, z) facing ``yaw`` (their forward -sin, -cos),
//: from proportions alone: for someone whose bones are not to hand (too far to be armed, or a
//: test). Joint heights as shares of standing height (Drillis and Contini).
export function restJoints(x, z, yaw = 0, height_m = 1.75, y0 = 0) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
  const at = (side, ahead, share) => [x + rx * side * height_m + fx * ahead * height_m, y0 + share * height_m, z + rz * side * height_m + fz * ahead * height_m];
  return {
    hips: at(0, 0, 0.53), spine: at(0, 0, 0.6), spine1: at(0, 0, 0.66), spine2: at(0, 0, 0.72), neck: at(0, 0, 0.87), head: at(0, 0, 0.91),
    leftarm: at(-0.11, 0, 0.82), leftforearm: at(-0.12, 0, 0.63), lefthand: at(-0.12, 0, 0.485),
    rightarm: at(0.11, 0, 0.82), rightforearm: at(0.12, 0, 0.63), righthand: at(0.12, 0, 0.485),
    leftupleg: at(-0.055, 0, 0.5), leftleg: at(-0.055, 0, 0.285), leftfoot: at(-0.055, 0, 0.04), lefttoebase: at(-0.055, 0.08, 0.01),
    rightupleg: at(0.055, 0, 0.5), rightleg: at(0.055, 0, 0.285), rightfoot: at(0.055, 0, 0.04), righttoebase: at(0.055, 0.08, 0.01),
  };
}

//: A person's coarse shape: one capsule from their feet to the top of their head.
export function personCoarse(x, z, height_m = 1.75, y0 = 0, r = 0.3) {
  return { kind: "capsule", a: [x, y0 + r, z], b: [x, y0 + height_m - r * 0.6, z], r };
}

// ---------------------------------------------------------------------------------------------
// A car: 29 parts, each damaged on its own
// ---------------------------------------------------------------------------------------------

//: What each kind of car part is made of: the catalogue form (object-catalogue.json
//: mechanics.forms), and which of the old four zones and panes it belongs to (crash.mjs).
export const CAR_PART_KINDS = Object.freeze({
  bumper: { form: "vehicle.bumper", material: "plastic" },
  panel: { form: "vehicle.body", material: "steel" },
  glass: { form: "vehicle.glass", material: "glass" },
  windscreen: { form: "vehicle.windscreen", material: "glass" },
  lamp: { form: "vehicle.lamp", material: "plastic" },
  mirror: { form: "vehicle.mirror", material: "plastic" },
  tyre: { form: "vehicle.tyre", material: "rubber" },
});

const yawAxes = (yaw) => {
  // A car's own frame (crash.mjs): x to its right, z to its rear, y up.
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  return { right: [-fz, 0, fx], up: [0, 1, 0], rear: [-fx, 0, -fz] };
};

//: The parts of a car of ``dims`` [width, height, length] at (x, y0, z) turned ``yaw``, sized from
//: its class (object-catalogue.json mechanics.vehicles.classes: bumper_m, bonnet_edge_m, bonnet_m,
//: glass_from_m, screen_deg, wheelbase_share): [{part, kind, zone, pane, shape, local}]. ``local``
//: is the part's box in the car's own frame ({c, h}), for drawing its damage on the model.
export function carVolumes(car, dims, cls = {}, owner = null) {
  const [w, h, l] = dims, { right, up, rear } = yawAxes(car.yaw || 0), y0 = car.y ?? 0;
  const hw = w / 2, hl = l / 2;
  const bumper = Math.min(cls.bumper_m ?? 0.5, h * 0.4), bonnetEdge = Math.min(cls.bonnet_edge_m ?? 0.75, h * 0.75);
  const bonnetL = Math.min(cls.bonnet_m ?? 0.95, l * 0.3), glassFrom = Math.min(cls.glass_from_m ?? CAR_STRIKE.belt * h, h * 0.8);
  const screen = (cls.screen_deg ?? 30) * Math.PI / 180, wb = (cls.wheelbase_share ?? 0.6) * l;
  const belt = Math.max(glassFrom, CAR_STRIKE.belt * h), roof = CAR_STRIKE.roof * h;
  const endD = 0.16;                                    // a bumper's depth
  const frontZ = -hl, rearZ = hl;
  const bonnetEnd = frontZ + endD + bonnetL;
  // The windscreen leans back from the bonnet's end to the roof at screen_deg from the horizontal.
  const screenRun = Math.max(0.05, (roof - belt) / Math.tan(Math.max(0.1, screen)));
  const cabin0 = Math.min(bonnetEnd + screenRun, hl * 0.2), cabin1 = Math.max(cabin0 + 0.6, CAR_STRIKE.cabin[1] * l);
  const bPillar = (cabin0 + cabin1) / 2;
  const hasBoot = (cls.bonnet_m ?? 0.95) > 0.3 && h < 1.8;
  const out = [];
  const box = (part, kind, zone, pane, c, half, tilt = 0) => {
    // ``tilt``: turned about the car's right axis (a windscreen's lean), radians.
    const cy = Math.cos(tilt), sy = Math.sin(tilt);
    const ax1 = add(mul(up, cy), mul(rear, sy)), ax2 = add(mul(rear, cy), mul(up, -sy));
    const centre = add(add(add([car.x, y0, car.z], mul(right, c[0])), mul(up, c[1])), mul(rear, c[2]));
    out.push({ owner, part, kind, zone, pane, ...CAR_PART_KINDS[kind], local: { c, h: half, tilt }, shape: { kind: "box", c: centre, h: half, ax: [right, ax1, ax2] } });
  };
  // Ends.
  box("bumper_front", "bumper", "front", null, [0, bumper * 0.7, frontZ + endD / 2], [hw - 0.05, bumper * 0.35 + 0.06, endD / 2]);
  box("bumper_rear", "bumper", "rear", null, [0, bumper * 0.7, rearZ - endD / 2], [hw - 0.05, bumper * 0.35 + 0.06, endD / 2]);
  // Lamps at the corners of the ends, above the bumper.
  for (const s of [-1, 1]) {
    const side = s < 0 ? "l" : "r";
    box(`headlamp_${side}`, "lamp", "front", null, [s * (hw - 0.22), Math.min(bonnetEdge - 0.08, bumper + 0.12), frontZ + 0.08], [0.17, 0.07, 0.08]);
    box(`taillamp_${side}`, "lamp", "rear", null, [s * (hw - 0.16), Math.min(belt - 0.12, bumper + 0.25), rearZ - 0.06], [0.12, 0.1, 0.06]);
  }
  // Top: the bonnet, the roof, the boot lid (a van's or a bus's back is a door: its rear panel).
  const top = (y) => Math.max(0.03, Math.min(0.06, h - y));
  box("bonnet", "panel", "front", null, [0, bonnetEdge + 0.02, (frontZ + endD + bonnetEnd) / 2], [hw - 0.08, top(bonnetEdge), (bonnetEnd - frontZ - endD) / 2]);
  box("roof", "panel", "rear", null, [0, h - 0.03, (cabin0 + cabin1) / 2], [hw - 0.12, 0.04, (cabin1 - cabin0) / 2]);
  const rearSpan = rearZ - endD - cabin1;
  if (hasBoot && rearSpan > 0.25) box("boot", "panel", "rear", null, [0, belt + 0.02, (cabin1 + rearZ - endD) / 2], [hw - 0.08, 0.04, rearSpan / 2]);
  else box("boot", "panel", "rear", null, [0, (bumper + roof) / 2, rearZ - endD - 0.03], [hw - 0.08, (roof - bumper) / 2, 0.03]);
  // Glass: the windscreen leaning back over the bonnet's end, the rear window, four side windows.
  const screenLen = Math.hypot(screenRun, roof - belt);
  box("windscreen", "windscreen", "front", "windscreen", [0, (belt + roof) / 2, bonnetEnd + screenRun / 2], [hw - 0.12, screenLen / 2, 0.012], -(Math.PI / 2 - screen));
  if (hasBoot && rearSpan > 0.25) box("rear_window", "glass", "rear", "rear", [0, (belt + roof) / 2, cabin1 - 0.1], [hw - 0.15, (roof - belt) / 2 * 1.1, 0.012], Math.PI / 2 - 0.9);
  else box("rear_window", "glass", "rear", "rear", [0, (belt + roof) / 2, rearZ - endD - 0.02], [hw - 0.15, (roof - belt) / 2, 0.012]);
  const inset = CAR_STRIKE.inset_m;
  for (const s of [-1, 1]) {
    const side = s < 0 ? "l" : "r", zone = s < 0 ? "left" : "right";
    box(`window_front_${side}`, "glass", zone, zone, [s * (hw - inset), (belt + roof) / 2, (cabin0 + bPillar) / 2], [0.012, (roof - belt) / 2, (bPillar - cabin0) / 2 - 0.04]);
    box(`window_rear_${side}`, "glass", zone, zone, [s * (hw - inset), (belt + roof) / 2, (bPillar + cabin1) / 2], [0.012, (roof - belt) / 2, (cabin1 - bPillar) / 2 - 0.04]);
    box(`door_front_${side}`, "panel", zone, null, [s * (hw - 0.04), (0.28 + belt) / 2, (cabin0 + bPillar) / 2], [0.04, (belt - 0.28) / 2, (bPillar - cabin0) / 2]);
    box(`door_rear_${side}`, "panel", zone, null, [s * (hw - 0.04), (0.28 + belt) / 2, (bPillar + cabin1) / 2], [0.04, (belt - 0.28) / 2, (cabin1 - bPillar) / 2]);
    box(`wing_${side}`, "panel", zone, null, [s * (hw - 0.04), (0.3 + bonnetEdge) / 2, (frontZ + endD + cabin0) / 2], [0.04, (bonnetEdge - 0.3) / 2, (cabin0 - frontZ - endD) / 2]);
    box(`quarter_${side}`, "panel", zone, null, [s * (hw - 0.04), (0.3 + belt) / 2, (cabin1 + rearZ - endD) / 2], [0.04, (belt - 0.3) / 2, Math.max(0.05, (rearZ - endD - cabin1) / 2)]);
    box(`mirror_${side}`, "mirror", zone, null, [s * (hw + 0.1), belt + 0.08, cabin0 + 0.12], [0.1, 0.06, 0.04]);
    for (const [end, lz] of [["front", -wb / 2], ["rear", wb / 2]]) {
      const r = clamp(h * 0.21, 0.28, 0.55), c = add(add(add([car.x, y0, car.z], mul(right, s * (hw - 0.13))), mul(up, r)), mul(rear, lz));
      out.push({ owner, part: `wheel_${end}_${side}`, kind: "tyre", zone, pane: null, ...CAR_PART_KINDS.tyre, local: { c: [s * (hw - 0.13), r, lz], h: [0.12, r, r], tilt: 0 },
        shape: { kind: "capsule", a: add(c, mul(right, -0.1)), b: add(c, mul(right, 0.1)), r } });
    }
  }
  return out;
}

//: A car's coarse shape: its box.
export function carCoarse(car, dims) {
  const [w, h, l] = dims, { right, up, rear } = yawAxes(car.yaw || 0);
  return { kind: "box", c: [car.x, (car.y ?? 0) + h / 2, car.z], h: [w / 2, h / 2, l / 2], ax: [right, up, rear] };
}

//: The old four zones and panes, from the parts (crash.mjs newDamage keeps them): each zone the
//: worst of its parts; a pane broken where any of its glass is.
export function zonesFromParts(parts = {}) {
  const zone = { front: 0, rear: 0, left: 0, right: 0 }, glass = { windscreen: 0, rear: 0, left: 0, right: 0 };
  for (const [name, p] of Object.entries(parts)) {
    const z = p.zone, level = p.level || 0;
    if (z && zone[z] !== undefined && p.material !== "glass") zone[z] = Math.max(zone[z], level);
    if (p.pane && p.broken) glass[p.pane] = 1;
    else if (p.pane && p.cracked && glass[p.pane] < 0.5) glass[p.pane] = 0.5;
    void name;
  }
  return { zone, glass };
}

// ---------------------------------------------------------------------------------------------
// A thing: one or two parts
// ---------------------------------------------------------------------------------------------

//: The parts of a thing at (x, y0, z) turned ``yaw``: the archetype's own (object-catalogue.json
//: archetypes[...].hit: [{part, shape: "box" | "capsule" | "sphere", size: [...], at: [...], form}])
//: or, where it has none, one box of its ``size`` [width, height, depth] standing on the ground.
export function objectVolumes(thing, { hit = null, size = [0.5, 1, 0.5], owner = null } = {}) {
  const { right, up, rear } = yawAxes(thing.yaw || 0), y0 = thing.y ?? 0;
  const at = (l) => add(add(add([thing.x, y0, thing.z], mul(right, l[0])), mul(up, l[1])), mul(rear, l[2]));
  const list = Array.isArray(hit) && hit.length ? hit : [{ part: "body", shape: "box", size, at: [0, size[1] / 2, 0] }];
  return list.slice(0, 2).map((p) => {
    const s = p.size || size, c = at(p.at || [0, s[1] / 2, 0]);
    let shape;
    if (p.shape === "sphere") shape = { kind: "sphere", c, r: s[0] / 2 };
    else if (p.shape === "capsule") { const half = Math.max(0, s[1] / 2 - s[0] / 2); shape = { kind: "capsule", a: sub(c, mul(up, half)), b: add(c, mul(up, half)), r: s[0] / 2 }; }
    else shape = { kind: "box", c, h: [s[0] / 2, s[1] / 2, (s[2] ?? s[0]) / 2], ax: [right, up, rear] };
    return { owner, part: p.part || "body", form: p.form || null, only: p.only || null, shape };
  });
}

// ---------------------------------------------------------------------------------------------
// Who is armed: the broad phase and the budget
// ---------------------------------------------------------------------------------------------

//: The hit world: every thing's coarse shape in a grid of ``cell`` metres, and the detailed parts
//: of only those an interest reaches (the walker's reach, a blow's path, a fight, a car's way
//: ahead), posed when first asked for in a frame and kept for that frame.
//:   put(id, {kind, x, z, coarse, pose})   a thing and how to pose its parts (pose() -> volumes)
//:   drop(id)
//:   frame(n, interests)                    each frame: interests [{x, z, r, kinds?, ids?}]
//:   parts(id)                              its posed parts if it is armed, else null
//:   near(x, z, r, kinds?)                  ids whose coarse shape reaches within r
//:   sweep(p0, p1, r, {kinds, ids, skip})   the first part of any armed thing the path meets
export function createHitWorld({ cell = HITS.cell_m, budget = HITS.budget } = {}) {
  const things = new Map(), grid = new Map();
  const key = (ix, iz) => ix * 73856093 ^ iz * 19349663;
  const cellsOf = (t) => { const r = t.r || 1, out = []; for (let ix = Math.floor((t.x - r) / cell); ix <= Math.floor((t.x + r) / cell); ix += 1) for (let iz = Math.floor((t.z - r) / cell); iz <= Math.floor((t.z + r) / cell); iz += 1) out.push(key(ix, iz)); return out; };
  let frameNo = 0;
  const armed = new Map();        // id -> armed at frame
  const stats = { things: 0, armed: 0, posed: 0, dropped: 0 };
  function unindex(t) { for (const k of t.cells || []) { const s = grid.get(k); if (s) { s.delete(t.id); if (!s.size) grid.delete(k); } } t.cells = null; }
  function index(t) { t.cells = cellsOf(t); for (const k of t.cells) { let s = grid.get(k); if (!s) grid.set(k, s = new Set()); s.add(t.id); } }
  function put(id, { kind, x, z, r = 1, coarse = null, pose = null, data = null }) {
    let t = things.get(id);
    if (!t) { t = { id, kind }; things.set(id, t); }
    const moved = t.cells && (Math.floor((t.x - t.r) / cell) !== Math.floor((x - r) / cell) || Math.floor((t.z - t.r) / cell) !== Math.floor((z - r) / cell)
      || Math.floor((t.x + t.r) / cell) !== Math.floor((x + r) / cell) || Math.floor((t.z + t.r) / cell) !== Math.floor((z + r) / cell));
    Object.assign(t, { kind, x, z, r, coarse, pose, data });
    if (!t.cells || moved) { unindex(t); index(t); }
    stats.things = things.size;
    return t;
  }
  function drop(id) { const t = things.get(id); if (!t) return; unindex(t); things.delete(id); armed.delete(id); stats.things = things.size; }
  function near(x, z, r, kinds = null) {
    const out = new Set();
    for (let ix = Math.floor((x - r) / cell); ix <= Math.floor((x + r) / cell); ix += 1) for (let iz = Math.floor((z - r) / cell); iz <= Math.floor((z + r) / cell); iz += 1) {
      const s = grid.get(key(ix, iz)); if (!s) continue;
      for (const id of s) {
        const t = things.get(id);
        if (!t || (kinds && !kinds.includes(t.kind))) continue;
        if (Math.hypot(t.x - x, t.z - z) <= r + t.r) out.add(id);
      }
    }
    return [...out];
  }
  function frame(n, interests = []) {
    frameNo = n;
    const want = new Map();
    for (const I of interests) for (const id of I.ids || near(I.x, I.z, I.r, I.kinds || null)) {
      const t = things.get(id); if (!t) continue;
      const d = I.ids ? 0 : Math.hypot(t.x - I.x, t.z - I.z);
      if (!want.has(id) || d < want.get(id)) want.set(id, d);
    }
    // Within each kind's budget, nearest first; those let go drop their parts.
    const byKind = new Map();
    for (const [id, d] of want) { const k = things.get(id).kind; if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push([id, d]); }
    const keep = new Set();
    for (const [k, list] of byKind) { list.sort((a, b) => a[1] - b[1]); for (const [id] of list.slice(0, budget[k] ?? 8)) keep.add(id); }
    for (const id of armed.keys()) if (!keep.has(id)) { armed.delete(id); stats.dropped += 1; const t = things.get(id); if (t) t.posed = null; }
    for (const id of keep) if (!armed.has(id)) armed.set(id, n);
    stats.armed = armed.size;
  }
  function parts(id) {
    if (!armed.has(id)) return null;
    const t = things.get(id);
    if (!t?.pose) return null;
    if (!t.posed || t.posedAt !== frameNo) { t.posed = t.pose(t) || []; t.posedAt = frameNo; stats.posed += 1; }
    return t.posed;
  }
  function sweepWorld(p0, p1, r = HITS.fist_r, { kinds = null, ids = null, skip = null } = {}) {
    const mid = [(p0[0] + p1[0]) / 2, (p0[2] + p1[2]) / 2], reach = len(sub(p1, p0)) / 2 + r + 0.5;
    const list = ids || near(mid[0], mid[1], reach, kinds);
    let best = null;
    for (const id of list) {
      if (skip && skip === id) continue;
      const t = things.get(id); if (!t) continue;
      // Coarse first: a path that misses the whole of it misses its parts.
      if (t.coarse && !sweep(t.coarse, p0, p1, r)) continue;
      const P = parts(id) || [];
      const h = sweepFirst(P, p0, p1, r);
      if (h && (!best || h.t < best.t)) best = { id, thing: t, ...h };
    }
    return best;
  }
  return { put, drop, near, frame, parts, sweep: sweepWorld, armed: () => [...armed.keys()], get: (id) => things.get(id), stats: () => ({ ...stats, frame: frameNo }) };
}
