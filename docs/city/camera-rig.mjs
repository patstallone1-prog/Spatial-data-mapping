// The camera rig (docs/91): the City view's camera as three parts, each carrying the next.
//
//   1. The preset anchor (parent): moves smoothly to the chosen preset -- how far back, how high,
//      to which side, and turned how far from the way you (or your car) face. A car's "hood" and
//      "bumper" presets are mounted on the car itself.
//   2. The free-look gimbal (child): your drag (mouse, finger, right stick) turns it, yaw and
//      pitch, about the anchor. Standing still it stays where you put it; once you move it eases
//      back to the preset's angle, the faster the quicker.
//   3. The camera (grandchild): at the end of the gimbal on a spring arm. Something in the way
//      shortens the arm at once; with room again it lets out slowly. Held short too long, the rig
//      switches itself to the next preset that has a clear view, and back once yours is clear.
//
// At the wheel, going fast for a while, and when something happens (a crash, an arrest), the rig
// may cut to a cinematic shot for a few seconds and then back.
//
// Pure: no three.js. The page (module 32) gives it the subject (where, which way it faces, how
// fast, on foot or driving), the gimbal input, and ``clear(pose)`` -- how much of the arm's length
// is free (0..1) for a pose -- and takes back a pose: {yaw, pitch, dist, lift, side, ahead, mount}.
// First person is not the rig's: it stays as it is.

export const RIG = {
  // The preset anchor's ease (s, the time constant): its distance and pitch, and its turn.
  anchorS: 0.45, anchorYawS: 0.35,
  // The gimbal: free look held when still; once moving and this long after the last input (ms),
  // eased back to the preset's angle with a time constant of recentreMps / speed (s): at a walk
  // (1.4 m/s) about 2 s, running 1 s, at 14 m/s in the car a fifth of a second (floored at minS).
  recentreAfterMs: 900, recentreMps: 2.8, recentreMinS: 0.25, stillMps: 0.3,
  // The gimbal's own limits (rad): pitch about the preset's.
  pitchMin: -0.35, pitchMax: 1.2,
  // The anchor's yaw follows the way you face only while you move, its ease quicker with speed.
  followMps: 1.5,
  // The spring arm: in at once (inS), out slowly (outS); kept this far short of what it meets (m).
  // (Out over about a fifth of a second, as the owner's Spawn camera glides back: e^(-6 dt).)
  armInS: 0.06, armOutS: 0.2, armMargin: 0.22, armMinM: 0.6,
  // Auto-switch: the arm held under this share of its length for this long (ms) and the rig looks
  // for another preset clear at least clearAbove; it keeps that one at least holdMs, and goes back
  // once the chosen preset has been clear for backMs.
  squeezedBelow: 0.5, squeezedMs: 350, clearAbove: 0.9, holdMs: 2500, backMs: 1200,
  // Cinematic cuts at the wheel: over cineMps for cineAfterMs, one of the shots for cineMs, then at
  // least cineGapMs before another. An event's shot is held eventMs.
  cineMps: 17, cineAfterMs: 3500, cineMs: 3200, cineGapMs: 14000, eventMs: 3500,
};

//: The presets: five on foot, five at the wheel, in the order V steps through them. dist (m back
//: along the arm), pitch (rad above level), yaw (rad round from behind), side (m to the right),
//: lift (m up), ahead (m the aim leads you by). ``mount``: on the car itself, looking ahead
//: (``at``: m forward of its middle as a share of its half length, ``up`` m over the ground).
//: ``fallback``: the presets to switch to when this one is blocked, in order.
export const PRESETS = {
  walk: [
    { name: "close", label: "Over the shoulder", dist: 2.8, pitch: 0.14, side: 0.55, lift: 0.1, ahead: 1.5, fallback: ["follow", "high"] },
    { name: "follow", label: "Follow", dist: 4.6, pitch: 0.3, fallback: ["close", "high"] },
    { name: "wide", label: "Wide", dist: 8.5, pitch: 0.38, fallback: ["follow", "high", "close"] },
    { name: "high", label: "High", dist: 13, pitch: 0.95, fallback: ["follow", "close"] },
    { name: "low", label: "Low", dist: 5, pitch: -0.04, lift: -0.45, ahead: 2.5, fallback: ["close", "follow"] },
  ],
  drive: [
    { name: "chase", label: "Chase", dist: 7, pitch: 0.2, ahead: 4, fallback: ["chase_far", "high"] },
    { name: "chase_far", label: "Chase far", dist: 13, pitch: 0.44, ahead: 6, fallback: ["chase", "high"] },
    { name: "high", label: "High", dist: 22, pitch: 0.85, ahead: 4, fallback: ["chase_far", "chase"] },
    { name: "hood", label: "Hood", mount: { at: 0.35, up: 1.32 }, fallback: [] },
    { name: "bumper", label: "Bumper", mount: { at: 1.05, up: 0.55 }, fallback: [] },
  ],
};
//: The cinematic shots: from beside the car low down, from the wheel arch, a roadside camera the car
//: passes (``fixed``: stood in the world, not carried), and from above and behind.
export const CINEMATIC = {
  side: { dist: 6, pitch: 0.06, yaw: 1.35, lift: -0.4, ahead: 1 },
  wheel: { dist: 3.2, pitch: 0.02, yaw: 2.4, lift: -0.75, ahead: 0 },
  flyby: { fixed: true, lead: 32, sideM: 5.5, up: 1.2 },
  crane: { dist: 16, pitch: 0.75, yaw: 0.6, ahead: 2 },
};
//: Which cinematic shot an event asks for.
const EVENT_SHOT = { crash: "crane", arrest: "side", fight: null, arrive: null };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (v, goal, dt, tau) => v + (goal - v) * (1 - Math.exp(-dt / Math.max(1e-3, tau)));
const easeAngle = (v, goal, dt, tau) => v + wrap(goal - v) * (1 - Math.exp(-dt / Math.max(1e-3, tau)));
const NUM = ["dist", "pitch", "side", "lift", "ahead"];
const full = (p) => ({ dist: 4.6, pitch: 0.3, yaw: 0, side: 0, lift: 0, ahead: 0, ...p });

//: The preset named ``name`` for ``mode`` (or its first).
export function presetOf(mode, name) {
  const list = PRESETS[mode === "drive" ? "drive" : "walk"];
  return list.find((p) => p.name === name) || list[0];
}
//: How fast the gimbal comes back to the preset's angle at ``speed`` m/s: the time constant (s),
//: or Infinity standing still (held where you put it).
export function recentreS(speed, T = RIG) {
  if (!(speed > T.stillMps)) return Infinity;
  return Math.max(T.recentreMinS, T.recentreMps / speed);
}
//: The spring arm one frame: ``len`` now, ``want`` the length asked for, ``free`` how far it could
//: reach before what it meets (m, or Infinity). In at once, out slowly.
export function springArm(len, want, free, dt, T = RIG) {
  const room = Number.isFinite(free) ? Math.max(T.armMinM, free - T.armMargin) : Infinity;
  const goal = Math.min(want, room);
  if (!Number.isFinite(len)) return goal;
  // In: at once, so the camera is never inside what it meets (armInS only softens a tiny step in).
  if (goal < len) return len - goal < 0.05 ? ease(len, goal, dt, T.armInS) : goal;
  return Math.min(goal, ease(len, goal, dt, T.armOutS));
}

export function createRig(T = RIG) {
  const rig = {
    mode: "walk",
    chosen: { walk: "follow", drive: "chase_far" },
    auto: null, autoAt: -1e9, squeezedSince: null, clearSince: null,
    anchor: null, anchorYaw: null,
    gimbal: { yaw: 0, pitch: 0 }, inputAt: -1e9,
    // Your zoom (the wheel, a pinch): a share of the preset's distance, kept until you change preset.
    zoom: 1,
    arm: Infinity,
    cine: null, fastSince: null, cineEndedAt: -1e9, cineNo: 0,
    stats: { switches: 0, backs: 0, cuts: 0, events: 0 },
  };
  //: The preset in use: one the rig switched to while yours is blocked, or yours.
  const current = () => presetOf(rig.mode, rig.auto || rig.chosen[rig.mode]);
  //: V: the next preset (or the one before), chosen by you; it is kept for this mode.
  rig.next = (step = 1) => {
    const list = PRESETS[rig.mode];
    const i = list.findIndex((p) => p.name === rig.chosen[rig.mode]);
    rig.chosen[rig.mode] = list[(i + step + list.length) % list.length].name;
    rig.auto = null; rig.squeezedSince = null; rig.clearSince = null;
    rig.gimbal.yaw = 0; rig.gimbal.pitch = 0; rig.zoom = 1;
    return rig.chosen[rig.mode];
  };
  //: Zoomed by ``k`` (the distance times k), within reason.
  rig.zoomBy = (k) => { if (Number.isFinite(k) && k > 0) rig.zoom = clamp(rig.zoom * k, 0.35, 12); return rig.zoom; };
  rig.choose = (name) => { if (PRESETS[rig.mode].some((p) => p.name === name)) { rig.chosen[rig.mode] = name; rig.auto = null; } return rig.chosen[rig.mode]; };
  //: Your drag or stick: the gimbal turned by (dYaw, dPitch), and the time of it.
  rig.look = (dYaw, dPitch, now) => {
    rig.gimbal.yaw = wrap(rig.gimbal.yaw + dYaw);
    const P = current();
    rig.gimbal.pitch = clamp(rig.gimbal.pitch + dPitch, T.pitchMin - (P.pitch || 0), T.pitchMax - (P.pitch || 0));
    rig.inputAt = now;
  };
  //: Something happened worth a shot (a crash, an arrest).
  rig.cue = (event, now) => {
    const shot = EVENT_SHOT[event];
    if (!shot || rig.mode !== "drive" && event !== "crash") return false;
    rig.cine = { shot, until: now + T.eventMs, at: null, event }; rig.stats.events += 1;
    return true;
  };
  //: One frame. ``s``: {now, dt, mode, heading (rad: the way the subject faces, in the view's yaw
  //: terms -- the camera behind it sits at heading), speed (m/s), x, z, clear(pose) -> 0..1 share
  //: of the arm free, size: {half} the car's half length}. Returns the pose to place.
  rig.step = (s) => {
    const { now, dt } = s;
    if (s.mode !== rig.mode) {
      rig.mode = s.mode; rig.auto = null; rig.squeezedSince = null; rig.clearSince = null; rig.cine = null;
      rig.gimbal.yaw = 0; rig.gimbal.pitch = 0; rig.anchorYaw = null; rig.zoom = 1;
    }
    // ---- Cinematic cuts (at the wheel, fast for a while; or an event's shot) ----
    if (rig.mode === "drive") {
      if (s.speed > T.cineMps) rig.fastSince ??= now; else rig.fastSince = null;
      if (!rig.cine && rig.fastSince !== null && now - rig.fastSince > T.cineAfterMs && now - rig.cineEndedAt > T.cineGapMs && now - rig.inputAt > 4000 && !current().mount) {
        const order = ["side", "flyby", "wheel", "crane"];
        const shot = order[rig.cineNo % order.length];
        rig.cineNo += 1;
        rig.cine = { shot, until: now + T.cineMs, at: null };
        rig.stats.cuts += 1;
      }
      if (rig.cine && (now > rig.cine.until || (s.speed < T.cineMps * 0.5 && !rig.cine.event) || now - rig.inputAt < 200)) { rig.cine = null; rig.cineEndedAt = now; }
    } else if (rig.cine && now > rig.cine.until) { rig.cine = null; rig.cineEndedAt = now; }
    if (rig.cine) {
      const C = CINEMATIC[rig.cine.shot];
      if (C.fixed) {
        // A camera stood beside the road ahead, the car driving past it: placed once.
        if (!rig.cine.at) {
          const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading), rx = Math.cos(s.heading), rz = -Math.sin(s.heading);
          rig.cine.at = { x: s.x + fx * C.lead + rx * C.sideM, z: s.z + fz * C.lead + rz * C.sideM, up: C.up };
        }
        return { cut: rig.cine.shot, fixed: rig.cine.at, yaw: s.heading, pitch: 0, dist: 0, side: 0, lift: 0, ahead: 0 };
      }
      const yaw = s.heading + (rig.cineNo % 2 ? C.yaw : -C.yaw);
      return { cut: rig.cine.shot, ...full(C), yaw };
    }
    // ---- 1. The preset anchor ----
    const P = full(current());
    P.dist *= rig.zoom;
    if (!rig.anchor) rig.anchor = Object.fromEntries(NUM.map((k) => [k, P[k]]));
    const moving = s.speed > T.stillMps;
    const goalYaw = s.heading + (P.yaw || 0);
    if (rig.anchorYaw === null) rig.anchorYaw = goalYaw;
    // It follows the way you face while you move -- the faster you go the closer -- and stays
    // put while you stand.
    if (moving) rig.anchorYaw = easeAngle(rig.anchorYaw, goalYaw, dt, T.anchorYawS * clamp(T.followMps / s.speed, 0.25, 3));
    for (const k of NUM) rig.anchor[k] = ease(rig.anchor[k], P[k], dt, T.anchorS);
    // ---- 2. The gimbal: held standing, eased home moving ----
    const tau = now - rig.inputAt < T.recentreAfterMs ? Infinity : recentreS(s.speed, T);
    if (Number.isFinite(tau)) {
      const k = 1 - Math.exp(-dt / tau);
      rig.gimbal.yaw -= rig.gimbal.yaw * k; rig.gimbal.pitch -= rig.gimbal.pitch * k;
    }
    const pose = {
      preset: P.name, auto: Boolean(rig.auto),
      yaw: wrap(rig.anchorYaw + rig.gimbal.yaw),
      pitch: clamp(rig.anchor.pitch + rig.gimbal.pitch, T.pitchMin, T.pitchMax),
      dist: rig.anchor.dist, side: rig.anchor.side, lift: rig.anchor.lift, ahead: rig.anchor.ahead,
      mount: P.mount ? { ...P.mount, half: s.size?.half || 2.3 } : null,
    };
    if (pose.mount) { rig.arm = 0; return pose; }
    // ---- 3. The camera on its spring arm ----
    const share = typeof s.clear === "function" ? clamp(s.clear(pose), 0, 1) : 1;
    const free = share >= 0.999 ? Infinity : share * pose.dist;
    rig.arm = springArm(rig.arm, pose.dist, free, dt, T);
    pose.arm = rig.arm;
    // ---- The auto-switch ----
    if (typeof s.clear === "function") {
      const squeezed = rig.arm < pose.dist * T.squeezedBelow;
      if (squeezed) rig.squeezedSince ??= now; else rig.squeezedSince = null;
      if (rig.squeezedSince !== null && now - rig.squeezedSince > T.squeezedMs && now - rig.autoAt > T.holdMs * 0.5) {
        for (const name of current().fallback || []) {
          const Q = full(presetOf(rig.mode, name)); Q.dist *= rig.zoom;
          const trial = { ...pose, preset: name, pitch: clamp(Q.pitch + rig.gimbal.pitch, T.pitchMin, T.pitchMax), dist: Q.dist, side: Q.side, lift: Q.lift, ahead: Q.ahead, yaw: wrap(rig.anchorYaw + rig.gimbal.yaw) };
          if (s.clear(trial) >= T.clearAbove) {
            rig.auto = name === rig.chosen[rig.mode] ? null : name; rig.autoAt = now; rig.squeezedSince = null; rig.stats.switches += 1;
            break;
          }
        }
      }
      // Back to yours once it has been clear a while (and the switched-to one held long enough).
      if (rig.auto && now - rig.autoAt > T.holdMs) {
        const Y = full(presetOf(rig.mode, rig.chosen[rig.mode])); Y.dist *= rig.zoom;
        const mine = { ...pose, preset: Y.name, pitch: clamp(Y.pitch + rig.gimbal.pitch, T.pitchMin, T.pitchMax), dist: Y.dist, side: Y.side, lift: Y.lift, ahead: Y.ahead };
        if (s.clear(mine) >= T.clearAbove) { rig.clearSince ??= now; if (now - rig.clearSince > T.backMs) { rig.auto = null; rig.clearSince = null; rig.autoAt = now; rig.stats.backs += 1; } }
        else rig.clearSince = null;
      }
    }
    return pose;
  };
  rig.current = current;
  return rig;
}
