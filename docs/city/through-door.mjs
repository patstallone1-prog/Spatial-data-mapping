// Going through a door as a person does (docs/153-through-the-door.md): turn to it, walk up to
// arm's length, stop, take the handle, swing the leaf with the hand on it, walk through, turn back,
// take the handle on the other side and shut it.
//
// Plain numbers only: no page, no figure, nothing drawn. view.mjs gives a frame's time and where
// the walker is, and is told how far to step, which way to face, how far open the leaf is and where
// on it the hand is. One angle for the leaf and the hand, so neither can leave the other. Each
// frame is worked out from where the walker really is -- a wall, a chair or a person may have
// stopped the step -- and from the time that has gone, so it is the same at 4 frames a second as at
// 60. Nothing is allocated a frame.
//
// The door's own frame: ``a`` metres along the leaf's line from the hinge to the latch, ``i``
// metres in through it (0 at the leaf, outdoors negative). ``h`` the way the walker faces: 0 in, pi
// out, and round by the hinge at -pi/2. ``angle`` the leaf's: 0 shut, it swings in.

export const THROUGH = Object.freeze({
  walk_ms: 1.25, slow_ms: 0.7, back_ms: 0.75,      // walking to it and through; the last of the way up; stepping back or round
  turn_rad_s: 4.4,                                  // turning on the spot, in steps (the walker's own step turn)
  stand_out_m: 0.5, stand_in_m: 0.5,                // arm's length from the leaf, going in and coming out
  reach_s: 0.36, let_go_s: 0.24, hold_s: 0.12,
  body_m: 0.25,                                     // the leaf comes no nearer the walker's middle than this
  arm_m: 0.56,                                      // shoulder to handle along the ground: the hand keeps hold within it
  shoulder_m: 0.18,
  swing_rad_s: 2.1, swing_up: 6,                    // the leaf under a hand, and how quickly it gets going (rad/s a second)
  open_rad: 1.49, go_rad: 1.0, take_rad: 1.05,      // wide open; let go of pushing in; let go of pulling
  on_m: 1.5,                                        // and on into the room, once it is shut
  in_m: 1.22, out_m: -0.52,                         // how far in the walker goes before turning back, and how far out
  stall_s: 0.7, room_wait_s: 25, longest_s: 45,
});
const P = THROUGH, PI = Math.PI;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (x) => { x = (x + PI) % (2 * PI); return x < 0 ? x + PI : x - PI; };

//: How near the leaf at ``angle`` comes to (a, i): m, the leaf ``w`` wide from its hinge at (0, 0).
export function leafDistance(w, angle, a, i) {
  const c = Math.cos(angle), s = Math.sin(angle), t = clamp(a * c + i * s, 0, w);
  return Math.hypot(a - c * t, i - s * t);
}

export function createThroughDoor() {
  // What a frame is told: ``da``, ``di`` the step (m), ``h`` the facing, ``angle`` the leaf, ``hold``
  // 0..1 the hand on it, ``side`` which face (-1 the street's, 1 the room's), ``hand`` which hand
  // ("R", "L" or "elbow"), ``phase``, ``going`` false once done; ``ended`` why.
  const out = { da: 0, di: 0, h: 0, angle: 0, hold: 0, side: -1, hand: "R", phase: null, going: false, ended: null, turning: false, pace: 0 };
  const D = { w: 0.9, r: 0.81, latchRight: true, dir: 1, sliding: false, free: "both", minI: -9 };
  const way = [0, 0, 0, 0, 0, 0, 0, 0];   // the way to it, (a, i) pairs
  let ways = 0, at = 0, t = 0, all = 0, stall = 0, spin = 0, wantA = 0, wantI = 0, wasA = 0, wasI = 0, asked = 0, first = true;

  //: How far in they go before they turn back: clear of the leaf's swing.
  const inTo = () => Math.max(P.in_m, D.w + 0.3);
  //: The line they walk through on: the middle of the way left beside an open leaf, near enough to
  //: a wide one to reach it.
  const midA = () => Math.min(D.w * 0.55, 0.56);
  const phase = (name) => { out.phase = name; t = 0; stall = 0; };
  //: The hand for this part of it: ``latch`` the one on the latch's side as the walker faces
  //: (``inward`` or out), else the hinge's; the other where that one is holding something.
  function handFor(latch, inward) {
    const right = (D.latchRight === inward) === latch, want = right ? "R" : "L";
    return D.free === "none" ? "elbow" : D.free === "both" || D.free === want ? want : D.free;
  }
  //: Start: ``door`` {w, r (the handle from the hinge), latchRight (seen going in), sliding, before
  //: (points to pass on the way up to it, [a, i, ...])}, ``dir`` 1 in or -1 out, ``free`` the hands with
  //: nothing in them, the leaf's ``angle`` now and the walker's facing ``h``.
  function begin(door, dir, { free = "both", angle = 0, h = 0 } = {}) {
    D.w = door.w; D.r = door.r ?? door.w - 0.09; D.latchRight = door.latchRight !== false; D.dir = dir; D.sliding = Boolean(door.sliding); D.free = free;
    ways = 0;
    if (door.before) for (let k = 0; k + 1 < door.before.length && ways < 3; k += 2) { way[2 * ways] = door.before[k]; way[2 * ways + 1] = door.before[k + 1]; ways += 1; }
    way[2 * ways] = dir > 0 ? midA() : D.w - 0.16; way[2 * ways + 1] = dir > 0 ? -P.stand_out_m : P.stand_in_m; ways += 1;
    // (Open already: nothing to take hold of, straight through it.)
    if (angle > P.go_rad || D.sliding) { way[2 * ways - 2] = midA(); if (dir < 0) way[2 * ways - 1] = 0.9; }
    at = 0; all = 0; spin = 0; first = true; asked = 0;
    out.da = out.di = 0; out.h = h; out.angle = angle; out.hold = 0; out.side = -dir; out.hand = handFor(true, dir > 0);
    out.going = true; out.ended = null; out.turning = false; out.pace = 0;
    phase("go");
    return out;
  }
  function end(why) { out.going = false; out.ended = why; out.da = out.di = 0; out.turning = false; out.pace = 0; return out; }

  //: Turned toward ``to`` this frame (by the hinge or by the latch: ``by`` -1 or 1, else the short way
  //: round); how far is left.
  function face(to, dt, by = 0, rate = P.turn_rad_s) {
    let d = wrap(to - out.h);
    if (by && Math.abs(d) > 0.35 && Math.sign(d) !== by) d += 2 * PI * by;
    const step = Math.min(Math.abs(d), rate * dt);
    out.h = wrap(out.h + Math.sign(d) * step);
    if (step > 0.02) out.turning = true;
    return Math.abs(d) - step;
  }
  //: A step toward (a, i) at ``speed``, no further than it; how far is left.
  function step(a, i, toA, toI, speed, dt) {
    const x = toA - a, y = toI - i, d = Math.hypot(x, y), s = Math.min(d, speed * dt);
    if (d > 1e-6) { out.da = (x / d) * s; out.di = (y / d) * s; }
    out.pace = s / Math.max(dt, 1e-3);
    return d;
  }
  //: Whether the hand can be on the handle with the leaf at ``angle`` and the walker at (a, i).
  function handleFrom(a, i, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), off = 0.05 * out.side;
    const right = out.hand === "L" ? -1 : 1, k = P.shoulder_m * right * (D.latchRight ? 1 : -1);
    // (The right shoulder, facing in with the latch on the right, is toward the latch.)
    const sa = a + k * Math.cos(out.h), si = i - k * Math.sin(out.h);
    return Math.hypot(D.r * c - s * off - sa, D.r * s + c * off - si);
  }
  //: The leaf swung toward ``to``: gently away, no quicker than ``most``, held where the next bit of it
  //: would come at the walker, or (``held``) out of the hand's reach. Whether it moved.
  function swing(to, dt, a, i, most = P.swing_rad_s, held = true) {
    const way1 = Math.sign(to - out.angle);
    if (!way1) { spin = 0; return true; }
    spin = Math.min(most, spin + P.swing_up * dt);
    // (Slowing as it comes to: a leaf is not let slam.)
    const left = Math.abs(to - out.angle), by = Math.min(left, Math.min(spin, 0.35 + left * 5) * dt);
    for (let k = 0; k < 4; k += 1) {
      const next = out.angle + way1 * by * (1 - k / 4), d = leafDistance(D.w, next, a, i), now = leafDistance(D.w, out.angle, a, i);
      if (d < P.body_m && d < now - 1e-6) continue;
      if (held && D.free !== "none" && handleFrom(a, i, next) > P.arm_m + 0.06 && handleFrom(a, i, next) > handleFrom(a, i, out.angle)) continue;
      out.angle = next; return true;
    }
    spin = 0;
    return false;
  }
  //: Whether the leaf swings clear of (a, i) for the next ``by`` rad of its opening.
  function roomFor(a, i, by) {
    for (let k = 0; k <= 4; k += 1) if (leafDistance(D.w, Math.min(P.open_rad, out.angle + (by * k) / 4), a, i) < P.body_m + 0.03) return false;
    return true;
  }
  const holdTo = (v, dt, s) => { out.hold = v > out.hold ? Math.min(v, out.hold + dt / s) : Math.max(v, out.hold - dt / s); return out.hold === v; };

  //: One frame: ``dt`` s, the walker at (a, i) facing ``h`` (as the last frame left it, or as it was
  //: turned since), ``ready`` whether there is somewhere to stand past the door.
  function frame(dt, a, i, ready = true) {
    if (!out.going) return out;
    dt = clamp(dt, 0, 0.25); t += dt; all += dt;
    out.turning = false;
    // Stopped by something: what the last frame asked for and what came of it.
    if (!first && asked > 0.004) { const got = (a - wasA) * wantA + (i - wasI) * wantI; stall = got < asked * asked * 0.35 ? stall + dt : 0; } else if (!asked) stall = 0;
    first = false; out.da = out.di = 0; out.pace = 0;
    if (all > P.longest_s) return end("late");
    if (D.dir > 0) goIn(dt, a, i, ready); else goOut(dt, a, i);
    wasA = a; wasI = i; wantA = out.da; wantI = out.di; asked = Math.hypot(out.da, out.di);
    return out;
  }
  //: Up to the door by its way (``way``): turned to it first, then walked, the turn eased as they go.
  //: True once there; ends it where the way is blocked too far off to reach.
  function comeUp(dt, a, i) {
    const toA = way[2 * at], toI = way[2 * at + 1], last = at === ways - 1, d = Math.hypot(toA - a, toI - i);
    if (d < (last ? 0.05 : 0.16) || (stall > P.stall_s && last && d < 0.42)) { if (last) return true; at += 1; stall = 0; return false; }
    if (stall > P.stall_s * 1.6) { end("blocked"); return false; }
    // (A last hand's breadth is a step where they stand, not a turn away from the door.)
    if (last && d < 0.22) { face(D.dir > 0 ? 0 : PI, dt); step(a, i, toA, toI, P.slow_ms * 0.7, dt); return false; }
    const left = face(Math.atan2(toA - a, toI - i), dt);
    if (left > 0.7) return false;
    step(a, i, toA, toI, (last && d < 0.45 ? P.slow_ms : P.walk_ms) * Math.max(0.35, Math.cos(left)), dt);
    return false;
  }
  function goIn(dt, a, i, ready) {
    const mid = midA();
    switch (out.phase) {
      case "go":
        if (D.sliding && i > -1.5) swing(P.open_rad, dt, -9, -9, 3, false);
        if (comeUp(dt, a, i)) phase("face");
        return;
      case "face":
        if (face(0, dt) < 0.04) phase(out.angle > P.go_rad || D.sliding ? "wait" : "reach");
        return;
      case "reach":
        if (holdTo(1, dt, P.reach_s)) { phase("push"); spin = 0; }
        return;
      case "push": {
        // The leaf goes ahead of them, the hand on it; they follow it in as it makes room.
        const moved = swing(P.open_rad, dt, a, i);
        if (ready) {
          let to = i;
          for (let k = 1; k <= 6; k += 1) { const n = i + (P.walk_ms * dt * k) / 6; if (leafDistance(D.w, out.angle, a, n) < P.body_m + 0.03) break; to = n; }
          if (to > i) step(a, i, a + clamp(mid - a, -0.2 * dt, 0.2 * dt), to, P.walk_ms, dt);
        }
        if (out.angle >= P.go_rad || (!moved && !ready) || t > 4) phase(ready && out.angle > 0.5 ? "through" : "wait");
        return;
      }
      case "wait":
        // At the open door until there is a room to walk into.
        holdTo(0, dt, P.let_go_s); swing(P.open_rad, dt, a, i, 1.9, false);
        if (ready && out.angle >= P.go_rad) phase("through"); else if (t > P.room_wait_s) end("no rooms");
        return;
      case "through": {
        // (Pushed off, the leaf goes on by itself to stand open.)
        holdTo(0, dt, P.let_go_s); swing(P.open_rad, dt, a, i, 1.9, false);
        face(Math.atan2(mid - a, Math.max(0.5, inTo() + 0.6 - i)), dt);
        const d = step(a, i, midA() - 0.07, inTo(), P.walk_ms, dt);
        if (d < 0.06 || (stall > P.stall_s && i > 0.7)) { phase(D.sliding ? "slide" : "back"); return; }
        if (stall > P.stall_s * 2) end("blocked");
        return;
      }
      case "slide": if (swing(0, dt, -9, -9, 3, false) && out.angle < 0.01) end("through"); return;
      case "back": {
        // Round by the leaf to face the door, the hand coming to the room's side of it on the way.
        out.side = 1; out.hand = handFor(false, false);
        const left = face(PI, dt, -1);
        if (left < 1.1) holdTo(1, dt, P.reach_s);
        if (left < 0.05 && out.hold === 1) { phase("shut"); spin = 0; }
        return;
      }
      case "shut": shutFrom(dt, a, i, 1); return;
      default: leaveIt(dt, 0, a, i);
    }
  }
  //: The leaf shut from ``side`` of it (1 the room, -1 the street): the walker steps up with it as it
  //: closes, the hand on it all the way.
  function shutFrom(dt, a, i, side) {
    // Where to stand for the leaf as it is: at the tip's end of its swing, and in to the latch with it.
    const k = clamp(1 - out.angle / 1.2, 0, 1), toA = midA() - 0.07 + (D.w * 0.72 - midA() + 0.07) * k;
    let toI = side > 0 ? 0.44 : P.out_m;
    if (side > 0) while (toI < inTo() && leafDistance(D.w, Math.max(0, out.angle - 0.22), toA, toI) < P.body_m + 0.04) toI += 0.04;
    face(side > 0 ? PI + 0.25 * (1 - k) : 0, dt);
    if (Math.hypot(toA - a, toI - i) > 0.03) step(a, i, toA, toI, 0.95, dt);
    const moved = swing(0, dt, a, i, P.swing_rad_s * 0.85);
    if (!moved && (stall > P.stall_s || t > 4)) {
      // Something keeps them from stepping up to it (a chair, a narrow hall): it is pushed to and
      // goes on by itself if they are out of its way, else it is left standing.
      if (leafDistance(D.w, out.angle * 0.5, a, i) > 0.12) { swing(0, dt, -9, -9, 1.9, false); holdTo(0, dt, P.let_go_s); } else { end("left open"); return; }
    }
    if (out.angle < 0.004) { out.angle = 0; phase("settle"); }
  }
  //: Shut: the hand comes off it, and they turn to go on their way (``h``).
  function leaveIt(dt, h, a, i) {
    if (t < P.hold_s) return;
    const off = holdTo(0, dt, P.let_go_s);
    if (out.hold >= 0.6) return;
    const left = face(h, dt, 1);
    // (In a room, a step or two on from the door: no nose against it, and room behind for the view.)
    const more = D.dir > 0 && P.on_m - i > 0.04 && stall < 0.3;
    if (more && left < 0.6) step(a, i, midA(), P.on_m, P.walk_ms * Math.max(0.4, Math.cos(left)), dt);
    if (!more && left < 0.03 && off) end("through");
  }
  function goOut(dt, a, i) {
    const mid = midA();
    switch (out.phase) {
      case "go":
        if (D.sliding && i < 1.7) swing(P.open_rad, dt, -9, -9, 3, false);
        if (comeUp(dt, a, i)) phase("face");
        return;
      case "face":
        if (face(PI, dt) < 0.04) phase(out.angle > P.go_rad || D.sliding ? "out" : "reach");
        return;
      case "reach":
        if (holdTo(1, dt, P.reach_s)) { phase("pull"); spin = 0; }
        return;
      case "pull": {
        // Drawn in toward them, they step back out of its way as it comes.
        const toA = D.w * 0.86 - 0.14 * Math.min(1, out.angle);
        let toI = P.stand_in_m;
        while (toI < D.w + 0.4 && !roomFor(toA, toI, 0.6)) toI += 0.04;
        if (toI > i + 0.02) step(a, i, toA, toI, P.back_ms, dt);
        face(PI, dt);
        let moved = swing(P.open_rad, dt, a, i, P.swing_rad_s * 0.8);
        // (No room behind to step back into: it is drawn past them, close.)
        if (!moved && (stall > P.stall_s * 0.6 || t > 3)) { out.angle = Math.min(P.open_rad, out.angle + 1.2 * dt); moved = true; }
        if (out.angle >= P.take_rad || (!moved && out.angle > 0.75 && roomFor(a, i, 0.6))) phase("out");
        return;
      }
      case "out": {
        // Let go of, it swings on by itself to stand open; past its edge, the other hand takes the
        // street's side of it as they go by.
        if (out.side === 1) { if (holdTo(0, dt, P.let_go_s)) { out.side = -1; out.hand = handFor(false, false); } }
        swing(P.open_rad, dt, a, i, 1.9, false);
        face(PI, dt);
        const clear = leafDistance(D.w, out.angle, mid, i) > P.body_m - 0.02 || out.angle > 1.3;
        if (clear) step(a, i, mid, 0.32, P.walk_ms * 0.85, dt);
        else if (!roomFor(a, i, 0.5)) { step(a, i, a, i + 0.2, P.back_ms, dt); if (t > 2) out.angle = Math.min(P.open_rad, out.angle + 1.2 * dt); }
        if (!D.sliding && out.side === -1 && i < 0.95) holdTo(handleFrom(a, i, out.angle) < P.arm_m + 0.04 ? 1 : 0, dt, P.reach_s * 0.8);
        if (i < 0.36) phase(D.sliding ? "clear" : "draw");
        else if (stall > P.stall_s * 2) end("blocked");
        return;
      }
      case "clear": {
        const d = step(a, i, mid, -1.1, P.walk_ms, dt); face(PI, dt);
        if (d < 0.06 || stall > P.stall_s) phase("slide");
        return;
      }
      case "slide": if (swing(0, dt, -9, -9, 3, false) && out.angle < 0.01) end("through"); return;
      case "draw": {
        // Out over the sill, turning round by the hinge to the leaf drawn after them.
        holdTo(handleFrom(a, i, out.angle) < P.arm_m + 0.08 ? 1 : 0, dt, P.reach_s * 0.8);
        const k = clamp((0.4 - i) / 0.75, 0, 1);
        face(PI + PI * k, dt, k > 0.02 ? 1 : 0);
        const d = step(a, i, mid + 0.06 * k, P.out_m, P.back_ms, dt);
        // As far shut as leaves them room.
        let to = P.open_rad;
        while (to > 0.1 && leafDistance(D.w, to - 0.05, a, i) >= P.body_m + 0.03 && (i < 0.1 || handleFrom(a, i, to) > P.arm_m)) to -= 0.05;
        if (to < out.angle) swing(to, dt, a, i, P.swing_rad_s, false);
        if ((d < 0.05 || (stall > P.stall_s && i < -0.2)) && Math.abs(wrap(out.h)) < 0.25) { phase("shut"); spin = 0; }
        else if (stall > P.stall_s * 2) end("blocked");
        return;
      }
      case "shut": shutFrom(dt, a, i, -1); return;
      default: leaveIt(dt, PI, a, i);
    }
  }
  //: Where on the leaf the hand is, in the door's frame: [a, i] from the hinge, into ``into``.
  function handleAt(into) {
    const c = Math.cos(out.angle), s = Math.sin(out.angle), off = 0.05 * out.side;
    into[0] = D.r * c - s * off; into[1] = D.r * s + c * off;
    return into;
  }
  //: Whether the leaf can swing shut from here with the walker at (a, i): for one let go half way.
  const swingsClear = (a, i) => { for (let k = 0; k <= 6; k += 1) if (leafDistance(D.w, (out.angle * k) / 6, a, i) < P.body_m) return false; return true; };
  return { out, begin, frame, handleAt, handleFrom, swingsClear, end, get dir() { return D.dir; }, get w() { return D.w; } };
}
