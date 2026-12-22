// Standing on things, the page's side (docs/131): what is near enough to be stood on and what its
// real top is, the walker on a top (walked about on with the arrows, held by its edges' drop and
// its sides' height), a pad giving underfoot, the thing borne on by the moving-body ring when the
// rules say it will not simply hold, and stepping off. The rules are stand-on.mjs (pure); the
// flights, the catch and the climb are climb-play.mjs's, which asks this where the tops are.
//
// What can be stood on: the fixtures and furniture round you (holders: object-catalogue.mjs) and
// the street's instanced things (a bench, a planter, a bin), each by its drawn shape -- its top
// height field, made once per kind of thing from its triangles and kept (``SHAPES_MAX`` kinds).
// Merged runs (fences, walls) are the climbing's own.
//
// Cost: the things gathered are the proximity's own list (within its 6 m), looked through again
// only when you have moved ``REFRESH_M`` or ``REFRESH_MS`` have gone by, at most ``NEAR_MAX`` kept
// and one new shape made a look; on foot with nothing near, a look is a loop over that list and
// nothing more. Nothing is made per frame: the entries, their poses and the ring's thing are
// written over.

import { isPartOfRoom } from "./world-changes.mjs";
import { STAND, lockOn, makeField, needsRing, partsOf, pushOff, rasterTop, scaleShape, shapeOf, sinkStep, softSink, stackState, stepBlocked, underfoot } from "./stand-on.mjs";

const G = 9.81;
export const STAND_PLAY = Object.freeze({
  REFRESH_M: 0.4, REFRESH_MS: 400, NEAR_MAX: 24, SHAPES_MAX: 64, TRIS_MAX: 60000,
  //: On a top: the walk's pace and the turn's (m/s, rad/s), and how upright a thing must stand
  //: to be stood on at all (its up's y).
  walk_mps: 1.25, back_mps: 0.7, turn_rad_s: 2.4, upright: 0.94,
  //: Standing up out of a landing's crouch: this long, and longer the deeper (s, s per m).
  rise_s: 0.22, rise_s_per_m: 0.9,
  //: A thing going along the floor faster than this under someone stood still on it has gone from
  //: under them (m/s).
  shot_mps: 1.1,
  //: ... and is shot back by their legs as they go: to this many times its own speed, the other way,
  //: less one (it stops, and a little over).
  shot_back: 1.5,
  //: Stacks are looked at no oftener than this (ms), and one counts as going over when its centre
  //: of gravity is this far past its support (m).
  stack_every_ms: 2000, stack_over_m: 0.03,
  //: Landing on a thing at least this share of your own weight, the legs brake the run along the
  //: ground to this share of it as they plant.
  plant_kg_share: 0.25, plant_share: 0.5,
  //: Standing up at the top of a climb (s).
  stand_up_s: 0.7,
});

export function createStandPlay({ THREE, ctx, notify = () => {}, law = () => null, ring = () => null, climber = () => ({ kg: 75 }), things = null }) {
  const P = STAND_PLAY;
  const near = [], byKey = new Map();      // the things near: entries kept and written over
  const shapes = new Map();                // a kind of thing -> its shape (at most SHAPES_MAX)
  const holderShape = new WeakMap();       // a holder -> { n, shape }
  const stats = { looks: 0, shapes: 0, near: 0, ring: 0, lands: 0, stacks: 0, ms: 0 };
  let lookAt = null, lookT = -Infinity, on = null;
  const M4 = new THREE.Matrix4(), I4 = new THREE.Matrix4(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), Q4 = new THREE.Quaternion();
  const pads = [];                          // pads coming back up after being stood on (at most 4)

  const me = () => ctx.avatar.position;
  const feetY = () => me().y - ctx.standY;

  // ---- shapes ----------------------------------------------------------------------------------

  //: The top height field of what is drawn under ``root`` (meshes, in ``inv``'s frame) over ``box``.
  function fieldOf(root, inv, box, only = null) {
    const f = makeField(box);
    let tris = 0, ok = true;
    const one = (mesh) => {
      const g = mesh.geometry, pos = g?.getAttribute?.("position");
      if (!pos || !ok) return;
      const idx = g.index, n = idx ? idx.count : pos.count;
      tris += n / 3;
      if (tris > P.TRIS_MAX) { ok = false; return; }
      M4.multiplyMatrices(inv, mesh.matrixWorld);
      const e = M4.elements, c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let t = 0; t + 2 < n; t += 3) {
        for (let k = 0; k < 3; k += 1) {
          const j = idx ? idx.getX(t + k) : t + k, x = pos.getX(j), y = pos.getY(j), z = pos.getZ(j);
          c[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; c[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; c[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
        rasterTop(f, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8]);
      }
    };
    if (only) one(only); else root.traverse((o) => { if (o.isMesh && o.visible !== false) one(o); });
    // (Too much to go through, or nothing drawn: its box, a block.)
    return ok && tris > 0 ? f : null;
  }
  const keep = (key, shape) => { if (shapes.size >= P.SHAPES_MAX) shapes.delete(shapes.keys().next().value); shapes.set(key, shape); stats.shapes += 1; return shape; };

  //: A holder's shape (a fixture, a piece of furniture): by what kind it is and what is drawn in it.
  function shapeOfHolder(o, box, surface, budget) {
    const was = holderShape.get(o), n = countUnder(o);
    if (was && was.n === n) return was.shape;
    const key = `${surface}|${box.map((v) => Math.round(v * 50)).join(",")}|${n}`;
    let shape = shapes.get(key);
    if (!shape) {
      if (budget.left <= 0) return null;
      budget.left -= 1;
      o.updateWorldMatrix(true, true);
      shape = keep(key, shapeOf(box, fieldOf(o, I4.copy(o.matrixWorld).invert(), box)));
    }
    holderShape.set(o, { n, shape });
    return shape;
  }
  function countUnder(o) { let n = 0; o.traverse((c) => { if (c.isMesh) n += (c.geometry?.index?.count || c.geometry?.getAttribute?.("position")?.count || 0); }); return n; }

  //: An instanced thing's shape: its geometry's (once), at the size its instance is drawn.
  function shapeOfInstance(o, sx, sy, sz, budget) {
    const g = o.geometry, key = `${g.uuid}|${Math.round(sx * 50)}|${Math.round(sy * 50)}|${Math.round(sz * 50)}`;
    let shape = shapes.get(key);
    if (shape) return shape;
    let base = shapes.get(g.uuid);
    if (!base) {
      if (budget.left <= 0) return null;
      budget.left -= 1;
      g.boundingBox || g.computeBoundingBox();
      const bb = g.boundingBox, box = [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z];
      // (In the geometry's own frame: the mesh's matrix undone, so only the instance places it.)
      o.updateWorldMatrix(true, false);
      base = keep(g.uuid, shapeOf(box, fieldOf(o, I4.copy(o.matrixWorld).invert(), box, o)));
    }
    return Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01 && Math.abs(sz - 1) < 0.01 ? base : keep(key, scaleShape(base, sx, sy, sz));
  }

  // ---- what is near ------------------------------------------------------------------------------

  const entry = (key) => { let t = byKey.get(key); if (!t) { t = { key, pose: { x: 0, y: 0, z: 0, yaw: 0 }, shape: null, object: null, i: -1, box: null, surface: null, movable: false, body: undefined, seen: 0 }; byKey.set(key, t); } return t; };

  //: Where a holder stands now (it may have been pushed, or be moving in the ring).
  function poseHolder(t) {
    const o = t.object; o.updateWorldMatrix(true, false);
    const e = o.matrixWorld.elements;
    t.pose.x = e[12]; t.pose.y = e[13]; t.pose.z = e[14]; t.pose.yaw = Math.atan2(e[8], e[10]); t.up = e[5] / (Math.hypot(e[4], e[5], e[6]) || 1);
  }

  //: Look again at what is near (the proximity's own list): at most NEAR_MAX, nearest first as
  //: it gives them.
  function look(force = false) {
    const at = me(), now = performance.now();
    if (!force && lookAt && Math.hypot(at.x - lookAt.x, at.z - lookAt.z) < P.REFRESH_M && now - lookT < P.REFRESH_MS) { for (const t of near) if (t.object && t.i < 0) poseHolder(t); return near; }
    const t0 = now;
    lookAt = lookAt || { x: 0, z: 0 }; lookAt.x = at.x; lookAt.z = at.z; lookT = now; stats.looks += 1;
    near.length = 0;
    if (things) { for (const t of things()) near.push(t); stats.near = near.length; return near; }
    const list = ctx.objects?.()?.gathered?.();
    if (!list) return near;
    const budget = { left: 1 }, feet = feetY(), stamp = stats.looks;
    for (const e of list) {
      if (near.length >= P.NEAR_MAX) break;
      const c = e.c, o = c.o;
      if (!c.solid || !o?.parent || e.high - feet > STAND.standing_reach_m + 1 || e.high < feet - 3) continue;
      if (c.holder) {
        const t = entry(o.uuid);
        t.object = o; t.i = -1; t.box = c.holder; t.surface = c.surface;
        poseHolder(t);
        if (t.up < P.upright) continue;                       // (lying over: not stood on)
        t.shape = shapeOfHolder(o, c.holder, c.surface, budget);
        if (!t.shape) continue;
        if (t.body === undefined) { try { t.body = law()?.body(c.surface, { size_m: [c.holder[3] - c.holder[0], c.holder[4] - c.holder[1], c.holder[5] - c.holder[2]], ...(o.userData?.body || {}) }) ?? undefined; } catch { t.body = null; } }
        const kind = t.body?.hold?.kind;
        t.movable = Boolean(t.body && !t.body.wall && !isPartOfRoom(o) && (kind === "loose" || kind === "wheeled"));
        t.seen = stamp; near.push(t);
      } else if (o.isInstancedMesh && e.i >= 0 && c.a?.collision?.shape !== "trunk") {
        o.getMatrixAt(e.i, M4); M4.premultiply(o.matrixWorld); M4.decompose(V, Q4, S3);
        const el = M4.elements, up = el[5] / (S3.y || 1), yaw = Math.atan2(el[8], el[10]);
        if (up < P.upright) continue;
        const t = entry(`${o.uuid}:${e.i}`);
        t.object = o; t.i = e.i; t.surface = c.surface; t.movable = false; t.up = up;
        t.shape = shapeOfInstance(o, S3.x, S3.y, S3.z, budget);
        if (!t.shape) continue;
        t.pose.x = V.x; t.pose.y = V.y; t.pose.z = V.z; t.pose.yaw = yaw;
        t.seen = stamp; near.push(t);
      }
    }
    if (byKey.size > 4 * P.NEAR_MAX) for (const [k, t] of byKey) if (t.seen !== stamp && t !== on?.thing) byKey.delete(k);
    stats.near = near.length;
    checkStacks(now);
    stats.ms = performance.now() - t0;
    return near;
  }

  // ---- the ring's thing, and the stack round it --------------------------------------------------

  //: What a thing weighs with what is in it (a loaded bookcase is not its carcass).
  const kgOf = (t) => (t.body?.kg ?? 10) + (t.body?.contents_kg || 0);
  const RT = { key: null, x: 0, z: 0, floor: 0, movable: { object: null, box: null, kg: 10, parts: null } };
  function ringThing(t) {
    RT.key = t.key; RT.x = t.pose.x; RT.z = t.pose.z; RT.floor = t.pose.y + t.box[1];
    RT.movable.object = t.object; RT.movable.box = t.box; RT.movable.kg = kgOf(t); RT.movable.parts = partsOf(t.shape);
    return RT;
  }
  //: The parts a holder is given to the ring as (view.mjs ringSolids): its real shape where it is
  //: known, else nothing (its one box).
  //: (``box``, ``surface``: given, one not looked at yet is looked at now.)
  function partsFor(o, box = null, surface = "") { const s = holderShape.get(o)?.shape || (box ? shapeOfHolder(o, box, surface, { left: 1 }) : null); return s && s.field ? partsOf(s) : undefined; }

  //: The movable things near as stackState's (each with its foot and its top), reused.
  const STK = [];
  function stackNear() {
    let n = 0;
    for (const t of near) {
      if (!t.movable || !t.box) continue;
      const s = STK[n] || (STK[n] = {}), b = t.box, c = Math.cos(t.pose.yaw), sn = Math.sin(t.pose.yaw), lx = (b[0] + b[3]) / 2, lz = (b[2] + b[5]) / 2;
      s.key = t.key; s.kg = kgOf(t); s.x = t.pose.x + lx * c + lz * sn; s.z = t.pose.z - lx * sn + lz * c; s.hx = (b[3] - b[0]) / 2; s.hz = (b[5] - b[2]) / 2; s.yaw = t.pose.yaw; s.base = t.pose.y + b[1]; s.top = t.pose.y + b[4];
      n += 1;
    }
    STK.length = n;
    return STK;
  }
  const LOAD = { kg: 75, x: 0, z: 0, key: null }, ALOFT = { held_aloft: true };
  //: A stack near that will not stand by itself (something put too far over the edge of what it
  //: rests on): asked of the rules each look where anything rests on anything, and where one is
  //: clearly past its edge the ring is woken there to let it fall (once a thing, and no oftener
  //: than every ``stack_every_ms``).
  const fallen = new Set(); let stackT = -Infinity;
  function checkStacks(now) {
    if (now - stackT < P.stack_every_ms || on) return;
    const stack = stackNear();
    let raised = false;
    for (const a of stack) { for (const b of stack) if (a !== b && Math.abs(a.base - b.top) <= STAND.rest_m && Math.hypot(a.x - b.x, a.z - b.z) < a.hx + a.hz + b.hx + b.hz) { raised = true; break; } if (raised) break; }
    if (!raised) return;
    const st = stackState(stack, null, ctx.floorY?.() ?? undefined, ALOFT);
    for (const key of st.unstable) {
      const r = st.by.get(key);
      if (r.margin_m > -P.stack_over_m || fallen.has(key)) continue;
      const R = ring();
      if (!R) return;   // (the engine is still coming: asked again next look)
      if (fallen.size >= 64) fallen.clear();
      fallen.add(key); stackT = now; stats.stacks += 1;
      R.wake(r.thing.x, r.thing.z);
      return;
    }
  }
  //: Why the ring must carry out a weight at (x, z) on ``t`` (needsRing's), or null: it holds.
  function wants(t, x, z, vh) {
    if (!t.movable) return null;
    const who = climber();
    LOAD.kg = (who.kg ?? 75) + (who.load_kg ?? 0); LOAD.x = x; LOAD.z = z; LOAD.key = t.key;
    const stack = stackNear();
    if (!stack.length) return null;
    return needsRing(stackState(stack, LOAD, ctx.floorY?.() ?? undefined, ALOFT), { key: t.key, kg: LOAD.kg, vh, mu: 0.45 });
  }

  // ---- asked by the jump (climb-play.mjs) ---------------------------------------------------------

  //: What a jump made here, going ``dir`` at ``speed``, does among what is near (stand-on lockOn).
  //: Never into the page's walls: where the walk would be kept out of (a building's outline, the
  //: page then pulls a walker inside it back out to the street), no jump lands either.
  const clear = (ax, az, bx, bz) => !ctx.wallsStop?.(ax, az, bx, bz);
  function lock(dir, speed, jump, body = null) {
    look();
    if (!near.length) return null;
    const at = me();
    return lockOn({ at, feet: feetY(), dir, speed, jump, things: near, body, clear });
  }
  //: The top under (x, z) that feet at ``feet`` are on or over: { y, thing } or null.
  function surface(x, z, feet, step = 0.02) { look(); return near.length ? underfoot(near, x, z, feet, step) : null; }
  //: Whether something near stands in the way of feet at ``feet`` going to (x, z).
  function blocked(x, z, feet, step = 0.02) { return near.length ? stepBlocked(near, x, z, feet, step) : null; }

  //: Come down on ``thing`` at (x, y, z) going (vx, vy, vz): stood on it from here. ``crouch_m``:
  //: the knees still up under you (a jump that met it at its top). ``up_s``: stood up over that
  //: long instead (the top of a climb). ``hold_up``: Up is still held from the climb -- it walks
  //: only once let go and pressed again (held on from a climb it walked straight off the far side).
  function land(thing, x, y, z, vx = 0, vy = 0, vz = 0, { crouch_m = 0, up_s = 0, hold_up = false } = {}) {
    const who = climber(), kg = (who.kg ?? 75) + (who.load_kg ?? 0);
    on = { thing, x, z, y, yaw: ctx.avatar.rotation.y, mode: "still", sink: { d: 0, v: Math.min(2, Math.max(0, -vy)) }, pad: null, crouch: crouch_m, crouch0: crouch_m, rise_s: up_s || P.rise_s + P.rise_s_per_m * crouch_m, kg, air: 0, checkedAt: null, holdUp: hold_up };
    stats.lands += 1;
    const pad = thing.body?.pad;
    if (pad) { const s = softSink({ load_n: kg * G, modulus_pa: pad.modulus_pa, nu: pad.nu, pad_m: pad.thick_m }); on.pad = { k: s.k_n_m, most: s.most_m, h: thing.box ? thing.box[4] - thing.box[1] : pad.thick_m }; }
    if (ctx.hasMove?.("JumpLanding") && !up_s && Math.abs(vy) > 0.8) ctx.playMove?.("JumpLanding", { fade: 0.06, out: 0.22, speed: 1.2, exact: true });
    if (up_s && ctx.hasMove?.("StandUp")) { const d = ctx.moveDuration?.("StandUp") || 1; ctx.playMove?.("StandUp", { fade: 0.12, out: 0.2, speed: d / up_s }); }
    const why = wants(thing, x, z, Math.hypot(vx, vz));
    if (why) toRing(vx, vy, vz, why);
    place();
    return true;
  }

  //: The thing borne on by the ring from here (the rules do not settle it): the feet a body on it.
  function toRing(vx, vy, vz, why) {
    const r = ring(), t = on.thing;
    if (!r || !t.movable) return false;
    // (On a thing with some weight to it the legs plant and brake the landing's run; a light
    // thing takes all of it, and goes.)
    const run = kgOf(t) >= P.plant_kg_share * on.kg ? P.plant_share : 1;
    if (!r.stand(ringThing(t), { kg: on.kg, x: on.x, y: on.y, z: on.z, vx: vx * run, vy, vz: vz * run })) return false;
    on.mode = "ring"; on.why = why; on.air = 0; stats.ring += 1;
    return true;
  }

  //: Hung on ``thing``'s side to climb it (a catch): whether it holds, by the rules; where it
  //: does not, the ring pulls it over and the catch is lost. { holds, why }.
  function hang(thing, x, y, z, nx, nz) {
    if (!thing.movable) return { holds: true };
    look();
    const who = climber(), kg = (who.kg ?? 75) + (who.load_kg ?? 0), hx = x + nx * STAND.hang_off_m, hz = z + nz * STAND.hang_off_m;
    LOAD.kg = kg; LOAD.x = hx; LOAD.z = hz; LOAD.key = thing.key;
    const st = stackState(stackNear(), LOAD, ctx.floorY?.() ?? undefined, ALOFT);
    if (st.stable) return { holds: true, margin_m: st.margin_m };
    const r = ring();
    if (r && r.stand(ringThing(thing), { kg, x: hx, y, z: hz, hang: true })) { stats.ring += 1; pulling = { t: 0 }; }
    return { holds: false, why: "unstable" };
  }
  let pulling = null;   // a thing coming over under a catch: the weight let go of it a moment on

  // ---- on a top ----------------------------------------------------------------------------------

  function place() {
    const O = on, sunk = O.sink.d, y = O.y - sunk - O.crouch;
    ctx.placeAvatar(O.x, y, O.z, O.yaw);
    // A pad drawn pressed down under you (its holder squashed by what it has given).
    if (O.pad && O.thing.object && O.thing.i < 0) O.thing.object.scale.y = Math.max(0.2, (O.pad.h - sunk) / O.pad.h);
  }

  //: Off the thing: its pad left to come back up, the ring told.
  function leave(blow = null) {
    const O = on;
    if (!O) return;
    if (O.pad && O.thing.object && O.sink.d > 0.002 && pads.length < 4) pads.push({ o: O.thing.object, s: { d: O.sink.d, v: 0 }, k: O.pad.k, most: O.pad.most, h: O.pad.h });
    else if (O.pad && O.thing.object) O.thing.object.scale.y = 1;
    const r = ring();
    if (O.mode === "ring" && r?.hasLoad) r.unload(blow ? { ix: blow[0], iy: blow[1], iz: blow[2] } : undefined);
    else if (blow && O.thing.movable && r && Math.hypot(blow[0], blow[2]) > 1) {
      // (Stood on by the rules alone, and now kicked: the ring takes the thing up for its slide.)
      r.push(ringThing(O.thing), { ux: blow[0] / Math.hypot(blow[0], blow[2]), uz: blow[2] / Math.hypot(blow[0], blow[2]), speed: Math.hypot(blow[0], blow[2]) / Math.max(1, kgOf(O.thing)) });
    }
    on = null;
  }

  //: One frame stood on a thing. ``held``: the keys down. ``fly``: climb-play's, to fall or be
  //: thrown ({ x, y, z, vx, vy, vz }). False once no longer on it.
  function step(dt, held, fly) {
    const O = on;
    if (!O) return false;
    look();
    const t = O.thing;
    if (t.object && t.i < 0) poseHolder(t);
    // Up out of the landing's crouch (or the climb's last move).
    if (O.crouch > 0) O.crouch = Math.max(0, O.crouch - (O.crouch0 / Math.max(0.05, O.rise_s)) * dt);
    if (O.pad) sinkStep(O.sink, O.kg * G, O.pad.k, O.pad.most, O.kg, Math.min(dt, 0.05));
    const turn = (held.has("ArrowLeft") ? 1 : 0) - (held.has("ArrowRight") ? 1 : 0);
    O.yaw += turn * P.turn_rad_s * dt;
    if (O.holdUp && !held.has("ArrowUp")) O.holdUp = false;
    const go = O.crouch > 0.05 ? 0 : held.has("ArrowUp") && !O.holdUp ? P.walk_mps : held.has("ArrowDown") ? -P.back_mps : 0;
    const fx = Math.sin(O.yaw), fz = Math.cos(O.yaw);
    let moved = 0;
    if (O.mode === "ring") {
      const r = ring(), f = r?.footing();
      if (!f) { on = null; if (O.pad && t.object) t.object.scale.y = 1; fly({ x: O.x, y: O.y, z: O.z, vx: 0, vy: 0, vz: 0 }); return false; }
      O.air = f.on === null ? O.air + dt : 0;
      // (Kicked along the floor from under a landing, faster than anyone rides a thing: off it.)
      O.shot = !go && f.on !== "fixed" && Math.hypot(f.vx, f.vz) > P.shot_mps ? (O.shot || 0) + dt : 0;
      const slid = f.up < Math.cos((STAND.slip_deg * Math.PI) / 180) || O.shot > 0.1;
      // Off it: fallen from it (nothing under the feet, or going down fast), or it has leant
      // too far to be stood on. The fall is the jump's own from here.
      if (O.air > 0.2 || (f.on === null && f.vy < -1.8) || slid) {
        const vx = f.vx, vy = Math.min(0, f.vy), vz = f.vz, x = f.x, y = f.y, z = f.z;
        // (Gone from under them: their legs shoot it back as they go on, or they would come down on it again.)
        const back = slid && t.movable ? -kgOf(t) * P.shot_back : 0;
        leave(back ? [vx * back, 0, vz * back] : null);
        if (slid) notify("It goes from under you.");
        fly({ x, y, z, vx, vy, vz });
        return false;
      }
      // Down on the floor beside it (stepped off its low edge): on foot again.
      if (f.on === "fixed" && f.y <= ctx.groundAt(f.x, f.z) + STAND.step_m * 0.5) { const x = f.x, z = f.z; leave(); ctx.moveAvatarTo(x, z); return false; }
      r.walkLoad(go ? fx * go : null, go ? fz * go : null);
      moved = go ? Math.abs(go) * dt : 0;
      O.x = f.x; O.y = f.y; O.z = f.z;
      // (Stepped onto another thing in the ring: that is what is stood on now.)
      if (f.on && f.on !== "fixed" && f.on !== t.key && byKey.has(f.on)) O.thing = byKey.get(f.on);
    } else if (go) {
      const nx = O.x + fx * go * dt, nz = O.z + fz * go * dt, feet = O.y;
      const wall = ctx.wallsStop?.(O.x, O.z, nx, nz) || stepBlocked(near, nx, nz, feet);
      if (!wall) {
        const s = underfoot(near, nx, nz, feet, STAND.step_m, O.thing);
        if (s && s.y >= feet - STAND.step_m) {
          O.x = nx; O.z = nz; O.y = s.y; moved = Math.abs(go) * dt;
          if (s.thing !== t) { O.thing = s.thing; O.checkedAt = null; }
        } else {
          const g = ctx.groundAt(nx, nz);
          if (g >= feet - STAND.step_m) { leave(); ctx.moveAvatarTo(nx, nz); return false; }   // a step down to the ground
          // Off its edge: a fall, under the jump's own gravity, to whatever is below.
          leave();
          fly({ x: nx, y: feet, z: nz, vx: fx * go, vy: 0, vz: fz * go });
          return false;
        }
      }
      // Moved on a thing that can move: asked again of the rules (a step toward its edge).
      const T = O.thing;
      if (T.movable && (!O.checkedAt || Math.hypot(O.x - O.checkedAt[0], O.z - O.checkedAt[1]) > 0.05)) {
        O.checkedAt = O.checkedAt || [0, 0]; O.checkedAt[0] = O.x; O.checkedAt[1] = O.z;
        const why = wants(T, O.x, O.z, 0);
        if (why) toRing(fx * go, 0, fz * go, why);
      }
    } else {
      // Stood still on a thing that has gone from under you (pushed away, taken): a fall.
      const s = underfoot(near, O.x, O.z, O.y + 0.02, STAND.step_m, O.thing);
      if (!s || s.y < O.y - STAND.step_m) {
        const g = ctx.groundAt(O.x, O.z), x = O.x, y = O.y, z = O.z;
        leave();
        if (g >= y - STAND.step_m) ctx.moveAvatarTo(x, z); else fly({ x, y, z, vx: 0, vy: 0, vz: 0 });
        return false;
      }
      O.y = s.y;
      if (s.thing !== O.thing) { O.thing = s.thing; O.checkedAt = null; }
    }
    place();
    ctx.animateWalk?.(moved, fx * Math.sign(go || 1), fz * Math.sign(go || 1));
    return true;
  }

  //: A jump off what is stood on, the legs giving ``j`` ({ height, speed }) and ``along`` m/s the
  //: way faced: what the push gives ({ x, y, z, vx, vy, vz } to fly with), the thing given the rest.
  function jumpOff(j, along) {
    const O = on, t = O.thing, fx = Math.sin(O.yaw), fz = Math.cos(O.yaw);
    const fixed = !t.movable, give = O.pad ? Math.max(0, Math.min(O.pad.most, (O.kg * G * 2) / O.pad.k) - O.sink.d) : 0;
    const p = pushOff({ kg: O.kg, v: [fx * along, j.speed, fz * along], thing_kg: fixed ? 1e6 : kgOf(t), mu: fixed ? Infinity : 0.45, give_m: give });
    const out = { x: O.x, y: O.y - O.sink.d, z: O.z, vx: p.walker[0], vy: p.walker[1], vz: p.walker[2], slid: p.slid };
    leave(p.slid ? p.impulse : null);
    return out;
  }

  //: Each frame, whatever the walker is doing: pads coming back up; a thing pulled over let go of.
  function tick(dt) {
    for (let i = pads.length - 1; i >= 0; i -= 1) {
      const p = pads[i];
      sinkStep(p.s, 0, p.k, p.most, 6, Math.min(dt, 0.05));
      if (!p.o.parent || p.s.d < 0.002) { p.o.scale.y = 1; pads.splice(i, 1); } else p.o.scale.y = Math.max(0.2, (p.h - p.s.d) / p.h);
    }
    // (On foot: a look now and then, so a stack someone has built is seen.)
    if (!on && performance.now() - lookT > P.stack_every_ms) look();
    if (pulling) { pulling.t += dt; const r = ring(), f = r?.footing(); if (!f || pulling.t > 1.2 || f.up < 0.8) { if (r?.hasLoad && !on) r.unload(); pulling = null; } }
  }

  return {
    stats, look, lock, surface, blocked, land, step, jumpOff, hang, tick, partsFor,
    //: Look at what is near now and let any stack that cannot stand find its rest (a thing just put down).
    settle() { stackT = -Infinity; look(true); },
    get on() { return Boolean(on); },
    //: What is stood on: { key, surface, mode ("still": held by the rules; "ring": borne on by the
    //: ring), y, sink_m, crouch } or null.
    get state() { return on ? { key: on.thing.key, surface: on.thing.surface, mode: on.mode, why: on.why || null, x: on.x, y: on.y, z: on.z, sink_m: on.sink.d, crouch: on.crouch } : null; },
    //: The knees' tuck for the pose (0 to 1): up out of a landing's crouch.
    get tuck() { return on && on.crouch > 0 ? Math.min(1, on.crouch / STAND.tuck_m) : 0; },
    near: () => near,
    reset() { if (on) leave(); pulling = null; },
  };
}
