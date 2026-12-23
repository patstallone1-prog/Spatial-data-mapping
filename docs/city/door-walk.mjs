// The walker taken through a door by the city, on their own feet (docs/153-through-the-door.md).
//
// through-door.mjs says, frame by frame, how a person goes through one; the page has the door (its
// leaf, its rooms: module 24 doorPassage) and the walker (its walls, its legs). This joins them: the
// step it asks for is walked by the page's own walker, stopped by what stops anyone; the leaf is put
// at its angle and the hand put on that leaf in the same frame. Nobody is moved but by a step.
import { activeFigure } from "./climb-pose.mjs";
import { createArms } from "./carry.mjs";
import { createThroughDoor } from "./through-door.mjs";

//: Where the view goes while the leaf is shut behind them, from the way through (rad, round by the
//: hinge as they turn): far enough to see the door and the hand on it, short of right round.
const LOOK_BACK_RAD = 2.1;
//: And round either way where a wall stands close there: tried from there on (rad further round), the
//: first with room behind the walker for the view (m).
const LOOK_TRY = Object.freeze([0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2, -1.7, 1.7, -2.3, 2.3, Math.PI]), LOOK_ROOM_M = 1.9;
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

//: ``ctx`` the page's (view.mjs); ``free()`` the hands with nothing in them ("both", "R", "L",
//: "none"); ``curl(bone, k)`` closes a hand; ``elbow(k)`` poses an elbow put to the door; ``stopped()``
//: whether something else has the body.
export function createDoorWalk({ THREE, ctx, me, free, curl, elbow, stopped }) {
  const T = createThroughDoor(), arms = createArms(THREE, () => ctx.avatar);
  const V = () => new THREE.Vector3(), to = V(), fingers = V(), thumb = V(), hand2 = [0, 0], keys = new Set();
  let P = null, O = null, crossed = false, shown = 0, lastR = 0, lastHand = "R", rests = null, looked = null, lookYaw = 0, letGoAt = -1e9, was = null;

  const inOf = (x, z) => (x - P.x) * P.nx + (z - P.z) * P.nz, alongOf = (x, z) => (x - P.x) * P.ux + (z - P.z) * P.uz;
  const overSill = (a, i) => a > -0.35 && a < P.w + 0.35 && (O.dir > 0 ? i > 0.05 : i < -0.05);
  //: The avatar's own turn (atan2 of the way it faces) for a facing ``h`` in the door's frame.
  const turnOf = (h) => { const s = Math.sin(h), c = Math.cos(h); return Math.atan2(P.ux * s + P.nx * c, P.uz * s + P.nz * c); };
  const facing = () => { const r = ctx.avatar.rotation.y, x = Math.sin(r), z = Math.cos(r); return Math.atan2(x * P.ux + z * P.uz, x * P.nx + z * P.nz); };

  //: Start through ``p`` (the page's passage): ``o`` { dir (1 in, -1 out), mover(dx, dz) (the page's own
  //: walk unless given), held (the arrows down now: they do not stop it until let go), own (the
  //: city's own room is behind it), crossed() once over the sill, done(why) at the end }.
  function start(p, o = {}) {
    if (P || !p || stopped()) return false;
    P = p; O = o; crossed = false; shown = 0; looked = null;
    keys.clear(); if (o.held) for (const k of o.held) keys.add(k);
    const m = ctx.moveActive?.(); if (m) ctx.stopMove?.(m);
    P.begin(); P.cityRoom(Boolean(o.own));
    if (o.dir > 0 && !o.own) P.ask();
    const at = me();
    T.begin({ w: P.w, r: P.r, latchRight: -P.nz * P.ux + P.nx * P.uz > 0, sliding: Boolean(P.sliding), before: o.dir > 0 ? P.before : null },
      o.dir, { free: free(), angle: P.angle || 0, h: facing() });
    lastR = ctx.avatar.rotation.y;
    // (Already past where it would stop, it may be over the sill as it starts.)
    // -- in the doorway, that is: beside it, level with a wall that stands forward of it, they are outside.
    crossed = overSill(alongOf(at.x, at.z), inOf(at.x, at.z));
    return true;
  }
  //: One frame of it (the page's walker step runs it): whether the walker's legs are this's.
  function step(dt) {
    if (!P) return false;
    if (stopped()) { let_go("stopped"); return false; }
    const at = me(), a = alongOf(at.x, at.z), i = inOf(at.x, at.z), out = T.out;
    // (Put somewhere else on the way there -- a journey, an arrest -- it is not walked back to.)
    if (Math.abs(a) > 22 || Math.abs(i) > 22) { let_go("elsewhere"); return false; }
    T.frame(dt, a, i, O.own || O.dir < 0 || P.ready());
    if (!out.going) { finish(out.ended); return true; }
    const dx = P.ux * out.da + P.nx * out.di, dz = P.uz * out.da + P.nz * out.di, gone = Math.hypot(dx, dz);
    if (gone > 1e-5) (O.mover || ctx.moveWalker)(dx, dz);
    if (out.angle !== P.angle) { P.angle = out.angle; P.drive(out.angle); }
    const r = turnOf(out.h), by = wrap(r - lastR); lastR = r;
    // (Forward or back, by the way they face; a turn on the spot is stepped round.)
    const ahead = gone > 1e-5 ? (dx * Math.sin(r) + dz * Math.cos(r)) / gone : 0, speed = gone > 1e-5 ? out.pace * (ahead < -0.35 ? -1 : 1) : 0;
    ctx.doorStep(speed, r, !speed && out.turning ? (by < 0 ? 1 : -1) : 0);
    const now = me(), i1 = inOf(now.x, now.z);
    if (!crossed && overSill(alongOf(now.x, now.z), i1)) { crossed = true; O.crossed?.(); if (!P) return true; }
    look(dt);
    return true;
  }
  //: The view: behind them on the way through; round to the door while they shut it; and on again.
  function look(dt) {
    const ph = T.out.phase, back = O.dir > 0 ? ph === "back" || ph === "shut" : ph === "draw" || ph === "shut";
    // (Asked once for each part of it: where the view goes, and whether it has room there.)
    const part = `${back}:${crossed}:${ph === "settle"}`;
    if (looked !== part) {
      looked = part;
      const on = O.dir > 0 ? 0 : Math.PI, want = turnOf(on + (back ? (O.dir > 0 ? -LOOK_BACK_RAD : LOOK_BACK_RAD) : 0)) + Math.PI;
      let best = -1; lookYaw = want;
      if (ctx.viewRoom && ph !== "settle") for (const by of LOOK_TRY) {
        const room = ctx.viewRoom(want + by);
        if (room === null) { lookYaw = want; if (crossed) looked = null; break; }   // (not in the room's view yet: asked again)
        if (room > best + 0.3) { best = room; lookYaw = want + by; }
        if (room >= LOOK_ROOM_M) break;
      }
    }
    ctx.followYaw?.(lookYaw, dt * (back ? 0.75 : 0.9));
  }
  function finish(why) {
    const p = P, o = O;
    was = { why, crossed, phase: T.out.phase };
    // Shut behind them; or left as it stands where they were stopped part way.
    p.finish(why === "through" ? false : p.angle > 0.2 && !(T.out.phase === "shut" && T.swingsClear(alongOf(me().x, me().z), inOf(me().x, me().z))));
    P = null; O = null; letGoAt = why === "through" ? -1e9 : performance.now();
    ctx.doorStep(0, ctx.avatar.rotation.y, 0);
    o.done?.(why, crossed);
  }
  //: Stopped part way -- an arrow pressed, a car, an arrest: the walker is theirs again where they
  //: stand, and the leaf swings on, shut or open, out of the way.
  function let_go(why = "you") { if (!P) return; T.end(why); finish(why); }

  //: The hand on the leaf, over whatever the legs' clip has the arms doing: after the pose, each frame.
  function pose(dt) {
    const out = T.out, want = P ? out.hold : 0;
    shown = P ? want : Math.max(0, shown - dt / 0.2);   // (let go of: it falls back to the side)
    if (P) lastHand = out.hand;
    if (shown <= 0.001) return;
    const k = shown * shown * (3 - 2 * shown);
    if (lastHand === "elbow") { elbow(k); return; }
    const fig = activeFigure(ctx.avatar), rest = arms.restOf(fig, lastHand);
    if (!rest || !P && !rests) return;
    if (P) {
      rests = P; T.handleAt(hand2);
      const c = Math.cos(out.angle), s = Math.sin(out.angle), side = out.side;
      // To the leaf from the side of it they are on, the thumb up and over toward its hinge.
      const fa = s * side, fi = -c * side;
      fingers.set(P.ux * fa + P.nx * fi, -0.12, P.uz * fa + P.nz * fi).normalize();
      thumb.set(-(P.ux * c + P.nx * s) * 0.45, 0.9, -(P.uz * c + P.nz * s) * 0.45);
      to.set(P.x + P.ux * hand2[0] + P.nx * hand2[1], P.y + P.handleY, P.z + P.uz * hand2[0] + P.nz * hand2[1]).addScaledVector(fingers, -0.095);
    }
    arms.set(rest, to, fingers, thumb, 0.4, k);
    curl(rest.B.hand, 0.75 * k);
  }
  //: Whether the arrows in ``held`` are only those that were down when it began: they carry on.
  function keepsGoing(held) {
    if (!P) return false;
    for (const k of keys) if (!held.has(k)) keys.delete(k);
    for (const k of held) if (!keys.has(k)) return false;
    return true;
  }
  return { start, step, pose, keepsGoing, cancel: let_go, get on() { return Boolean(P); },
    //: Whether you stopped it just now: the leaf is still swinging out of your way.
    get justStopped() { return performance.now() - letGoAt < 1500; }, get phase() { return P ? T.out.phase : null; }, get passage() { return P; },
    //: How the last one ended: {why, crossed, phase}.
    get last() { return was; },
    //: For checks from outside: what it is doing, in numbers.
    report: () => (P ? { ...T.out, a: +alongOf(me().x, me().z).toFixed(3), i: +inOf(me().x, me().z).toFixed(3), joints: { ...arms.joints } } : null) };
}
