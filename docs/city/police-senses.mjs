// What a police officer hears and sees of you, how sure that makes them, and how they look for you once you are out of sight
// (docs/172; numbers in rules.json ``law.senses``). Nobody is told where you are: police.mjs asks these of each officer, and
// goes by the answers. Pure, seeded (tests/city_police_senses.test.mjs).
//
//   stepNoise(R, speed)                   the noise of your feet: {kind, reach}
//   hears(R, ear, noise, {walls, seed})   {x, z (about), loud} | null
//   sees(R, eye, you, {light, clear})     0..1: how well
//   knows(R, report, you)                 0..1: whether that is who was reported
//   lineClear(a, b, {building, tall})     nothing between: a building, or a parked van or bus
//   mindOf() / mindStep(R, M, dt, now)    one officer's suspicion 0..1 and what it has them do
//   hidesNear(...) / huntOf(...) / huntStep(R, H, dt, at)   one officer looking where you were last seen
//
// Ahead of a yaw is (-sin, -cos), as everywhere in the city.

const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (a, b) => Math.atan2(-(b.x - a.x), -(b.z - a.z));
export const turned = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// ---- a) hearing --------------------------------------------------------------------------------
//: Feet: creeping, walking, running, louder the faster. ``reach``: how far off it can just be heard (m).
export function stepNoise(R, speed) {
  const N = R.law.senses.noise, v = Math.abs(speed || 0); if (v < 0.2) return null;
  const pts = N.steps; let i = 1; while (i < pts.length - 1 && pts[i][0] < v) i += 1;
  const [a, ra] = pts[i - 1], [b, rb] = pts[i], reach = ra + (rb - ra) * clamp((v - a) / (b - a));
  return { kind: v < N.creep_ms ? "creep" : v < N.run_ms ? "walk" : "run", reach };
}
//: A car: its engine, and its tyres when it is thrown about (``slip`` 0..1).
export function carNoise(R, speed, slip = 0) { const N = R.law.senses.noise; return { kind: slip > 0.3 ? "tyres" : "engine", reach: Math.max(N.engine[0] + (N.engine[1] - N.engine[0]) * clamp(Math.abs(speed) / 25), slip > 0.3 ? N.tyres * slip : 0) }; }
//: Where it seemed to come from: roughly, the further and fainter the worse. ``walls``: a building between.
export function hears(R, ear, noise, { walls = false, seed = 0 } = {}) {
  const H = R.law.senses.hearing, reach = noise.reach * (walls ? H.wall_k : 1) * (ear.car ? H.car_k : 1), d = dist(ear, noise); if (!(d < reach)) return null;
  const loud = 1 - d / reach, off = d * H.off_k * (1 - 0.6 * loud), a = hash(`${seed}:${ear.id}:a`) * Math.PI * 2, r = off * Math.sqrt(hash(`${seed}:${ear.id}:r`));
  return { x: noise.x + Math.cos(a) * r, z: noise.z + Math.sin(a) * r, loud, off, kind: noise.kind };
}

// ---- b) sight ----------------------------------------------------------------------------------
//: ``you``: {x, z, speed, driving, crouched, crowd (people within a few steps)}. ``light``: "day", "lamp" or "dark", where you are.
//: ``clear``: the line between is free. 1 is a good look, right in front of them.
export function sees(R, eye, you, { light = "day", clear = true } = {}) {
  const V = R.law.senses.sight, d = dist(eye, you); if (!clear) return 0;
  const reach = V.reach_m[light] * (you.driving ? V.car_k : 1); if (d >= reach) return 0;
  const off = Math.abs(turned(eye.yaw || 0, yawTo(eye, you))) * 180 / Math.PI, side = off <= V.sharp_deg ? 1 : off >= V.edge_deg ? 0 : 1 - (1 - V.edge_k) * (off - V.sharp_deg) / (V.edge_deg - V.sharp_deg);
  const angle = d < V.beside_m ? Math.max(side, V.beside_k) : side; if (!angle) return 0;
  const v = Math.abs(you.speed || 0), going = you.driving ? 1 : v > R.law.senses.noise.run_ms ? V.running_k : v < 0.2 ? V.still_k : 1;
  return clamp(angle * (1 - (d / reach) ** V.fade) * going * (you.crouched && !you.driving ? V.crouched_k : 1) * (you.driving ? 1 : 1 - Math.min(V.crowd_most, V.crowd_each * (you.crowd || 0))));
}
//: ``building(ax, az, bx, bz)``: whether one stands between. ``tall``: vans and buses [{x, z, yaw, length, width}].
export function lineClear(a, b, { building = null, tall = [] } = {}) {
  if (building?.(a.x, a.z, b.x, b.z)) return false;
  for (const v of tall) {
    if (Math.hypot(v.x - a.x, v.z - a.z) > dist(a, b) + 8) continue;
    const s = Math.sin(v.yaw || 0), c = Math.cos(v.yaw || 0), to = (p) => [(p.x - v.x) * c - (p.z - v.z) * s, -(p.x - v.x) * s - (p.z - v.z) * c], [ax, ay] = to(a), [bx, by] = to(b);
    let lo = 0, hi = 1; for (const [p, q, h] of [[ax, bx, v.width / 2], [ay, by, v.length / 2]]) { const e = q - p; if (Math.abs(e) < 1e-9) { if (Math.abs(p) > h) { lo = 2; break; } continue; } const t0 = (-h - p) / e, t1 = (h - p) / e; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1)); }
    if (lo < hi) return false;
  }
  return true;
}
//: ``report``: {clothes, build}, as it was called in; what is not in it says nothing.
export function knows(R, report, you) {
  if (!report) return 0; const K = R.law.senses.knows;
  return (report.clothes && you.clothes && report.clothes !== you.clothes ? K.other_clothes : 1) * (report.build && you.build && report.build !== you.build ? K.other_build : 1);
}

// ---- c) suspicion ------------------------------------------------------------------------------
export const LEVELS = ["calm", "curious", "suspicious", "certain"];
export function levelOf(R, s) { const S = R.law.senses.suspicion; return s >= 1 ? "certain" : s >= S.suspicious ? "suspicious" : s >= S.curious ? "curious" : "calm"; }
export function mindOf() { return { s: 0, level: "calm", at: null, quiet: 0, t: 0, since: 0, step: null, why: null, told: new Set() }; }
//: A moment on. ``heard``: what of ``hears`` got to them; ``seen``: 0..1; ``you``: {x, z, speed}, read only where ``seen`` is
//: over nothing; ``known``: 0..1 (``knows``), 0 while nobody has reported you; ``me``: {x, z, yaw}.
//: What they do about it: {level, turn (a yaw to face), look (standing and looking), glance, go ({x, z}), arrived}.
export function mindStep(R, M, dt, { heard = [], seen = 0, you = null, known = 0, me }) {
  const S = R.law.senses.suspicion, was = M.level; M.t += dt; let felt = false;
  const up = (by, most, at, why) => { if (M.s < most) { M.s = Math.min(most, M.s + by); felt = true; } else if (M.s >= S.curious) felt = true; if (at && (felt || !M.at)) { M.at = { x: at.x, z: at.z }; M.why = why; } };
  for (const h of heard) {
    // (Whoever is looked for is listened for: then a run is somebody to go to, and a walk something to look at.)
    const K = (known > 0 && S.looked_for[h.kind]) || S.sounds[h.kind]; if (!K) continue;
    up(K.steady ? K.add * dt * (0.4 + 0.6 * h.loud) : K.add * (0.5 + 0.5 * h.loud), K.most, h, h.kind);
  }
  if (seen > 0 && known > 0) up(S.sure_s * seen * known * dt, 1, you, "seen");
  // (Nobody reported: someone running past is looked at, and that is all. Whoever walks by is nothing.)
  else if (seen > 0 && Math.abs(you.speed || 0) > R.law.senses.noise.run_ms && !you.driving) up(S.runner.add * seen * dt, S.runner.most, you, "running");
  if (felt) M.quiet = 0; else { M.quiet += dt; if (M.quiet > S.hold_s) M.s = Math.max(0, M.s - S.sink_s * dt); }
  // (Down a step only when well under it: not to and fro on the line.)
  let to = levelOf(R, M.s); if (LEVELS.indexOf(to) < LEVELS.indexOf(was) && levelOf(R, M.s + S.slack) === was) to = was;
  if (to !== was) { M.level = to; M.since = M.t; if (LEVELS.indexOf(to) > LEVELS.indexOf(was)) M.step = to === "calm" ? null : { do: "glance", t: 0 }; else if (to === "calm") { M.step = null; M.at = null; } }
  return doing(R, M, dt, me);
}
function doing(R, M, dt, me) {
  const S = R.law.senses.suspicion, out = { level: M.level, turn: null, look: false, glance: false, go: null, arrived: false }, q = M.step; if (!q || !M.at || M.level === "certain") return out;
  q.t += dt; const d = dist(me, M.at), face = yawTo(me, M.at);
  if (q.do === "glance") {
    if (q.t < S.react_s) return out;   // (a moment before it sinks in)
    out.turn = face; out.glance = true;
    if (q.t > S.react_s + S.glance_s) M.step = M.level === "suspicious" ? { do: "go", t: 0 } : null;
    return out;
  }
  if (q.do === "go") { if (d > S.near_m && q.t < S.go_most_s) { out.go = { x: M.at.x, z: M.at.z }; return out; } M.step = { do: "check", t: 0, yaw: me.yaw || 0 }; }
  // Stood where it came from: to the one side, the other, behind. Nothing: it was nothing.
  const k = M.step, i = Math.floor(k.t / S.check_s); out.arrived = true; out.look = true; if (k !== q) return { ...out, turn: k.yaw };
  if (i >= LOOKS.length) { M.s = Math.min(M.s, S.curious * 0.6); M.level = "calm"; M.step = null; M.at = null; return { ...out, level: "calm", look: false }; }
  out.turn = k.yaw + LOOKS[i]; return out;
}
const LOOKS = [Math.PI / 2, -Math.PI / 2, Math.PI];

// ---- d) losing you -----------------------------------------------------------------------------
//: Where somebody could be out of sight within ``reach_m`` of ``last``: the doorways, and what a building or a van hides from there.
//: ``open(x, z)``: somewhere one can stand. The nearest first, no two within a few steps of each other.
export function hidesNear(R, last, { clear, open = () => true, doors = [] } = {}) {
  const H = R.law.senses.hunt, all = doors.filter((q) => dist(q, last) < H.hides_m).map((q) => ({ x: q.x, z: q.z, d: dist(q, last) - 2, door: true }));
  for (let r = 3; r <= H.hides_m; r += 3) for (let k = 0; k < 12; k += 1) { const a = k * Math.PI / 6 + r, p = { x: last.x + Math.cos(a) * r, z: last.z + Math.sin(a) * r, d: r }; if (open(p.x, p.z) && !clear(last, p)) all.push(p); }
  const out = []; for (const p of all.sort((a, b) => a.d - b.d)) if (out.length < H.hides && !out.some((q) => dist(p, q) < H.apart_m)) out.push(p); return out;
}
//: ``last``: {x, z, yaw (the way you were going), speed}: as they last had it. ``hides``: hidesNear; ``corners``: next corners, best first.
export function huntOf(R, last, { hides = [], corners = [] } = {}) {
  const H = R.law.senses.hunt, on = (last.speed || 0) > 1 ? H.on_m : 0, x = last.x - Math.sin(last.yaw || 0) * on, z = last.z - Math.cos(last.yaw || 0) * on;
  return { last: { ...last }, steps: [{ do: "run", to: { x: last.x, z: last.z } }, ...(on ? [{ do: "run", to: { x, z }, on: true }] : []), { do: "look" }, ...hides.map((q) => ({ do: "check", to: { x: q.x, z: q.z } })), ...corners.map((q) => ({ do: "sweep", to: { x: q.x, z: q.z } }))], i: 0, t: 0 };
}
//: {do, go, run, turn, look} for the officer at ``at`` {x, z, yaw}; ``clear(a, b)``: a place he can see into need not be walked to. null: looked everywhere.
export function huntStep(R, H, dt, at, { clear = null } = {}) {
  const C = R.law.senses.hunt;
  for (;;) {
    const q = H.steps[H.i]; if (!q) return null; H.t += dt; const next = () => { H.i += 1; H.t = 0; H.yaw = null; dt = 0; };
    if (q.do === "look") { H.yaw ??= H.last.yaw ?? at.yaw ?? 0; const i = Math.floor(H.t / C.look_s); if (i >= LOOKS.length) { next(); continue; } return { do: "look", go: null, run: false, look: true, turn: H.yaw + LOOKS[i] }; }
    const d = dist(at, q.to), there = d < 1.2 || (q.do !== "run" && d < C.into_m && clear?.(at, q.to));
    if (!there && H.t < C.step_most_s) return { do: q.do, go: q.to, run: q.do === "run", look: false, turn: null };
    if (q.do !== "run" && there && (H.stood = (H.stood || 0) + dt) < C.peer_s) return { do: q.do, go: null, run: false, look: true, turn: yawTo(at, q.to) };
    H.stood = 0; next();
  }
}
