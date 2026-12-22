// Moving bodies near the player (docs/89, Part 2, P-1 and P-3): a pushed crate pushes the next,
// a shoved table slides until its friction stops it or a wall does, a bookcase struck high tips.
//
// The solver (Jolt: physics-jolt.mjs, chosen over Rapier in docs/148) only MOVES things. What a meeting
// does to them -- shoved, tipped, rocked, broken -- is still decided by the material laws
// (bodies.mjs walkInto / meet); this carries it out, through everything else in the way.
//
// It is built where something is pushed and torn down when everything in it has come to rest:
//   * fixed: the solids within ``reach_m`` (fences, poles, fixtures held down: their colliders'
//     outlines, as prisms from their foot to their top), the walls there (rooms' partitions and
//     buildings' shells) and the floor;
//   * moving: everything loose there (``movable``), asleep until something touches it;
// at most ``max_static`` and ``max_dynamic`` of each, stepped ``hz`` times a second (sleeping
// bodies cost nothing: measured, 2,000 fixed and 100 moving 0.4-0.8 ms a step, docs/89 2.3).
// When it settles, each thing moved is reported (``onSettle``) for the city to keep it there
// (world-changes.mjs).
//
// Someone standing on a thing is a load on it here too (stand / walkLoad / footing / unload,
// docs/131): their feet are a body of their whole mass resting on it, so their weight bears on it
// and on everything under it through the solver's own contacts -- a stool is kicked along by a
// landing, a thing loaded past its edge goes over, a stack's overhanging box falls and strikes the
// next. A moving thing may be several boxes (``movable.parts``: stand-on.mjs partsOf) so that a
// box with sides is a floor and sides, not a block. While a load is on, the ring is not let go
// (the bodies still sleep, and a sleeping body costs nothing).

export const RING = {
  hz: 30, max_steps: 3, reach_m: 30, max_static: 2000, max_dynamic: 100,
  wall_h_m: 3, wall_t_m: 0.12, gravity: -9.81,
  // A thing at rest: under ``rest_mps`` (and turning under ``rest_rad_s``) for ``settle_ms``.
  // Still going after ``give_up_ms`` it is let go only if nothing in it goes faster than
  // ``creep_mps`` (a thing in the air falls first), or after ``end_ms`` whatever it does.
  rest_mps: 0.04, rest_rad_s: 0.06, settle_ms: 500, give_up_ms: 6000, creep_mps: 0.25, end_ms: 30000,
  // Friction where a thing gives none of its own (timber on timber, a crate on a floor).
  mu: 0.45, restitution: 0.05,
  // A tip: the blow's point this share of its height up.
  tip_at: 0.85,
  // A load (someone stood on a thing): the bodies this near it are woken with it, at most this
  // many; its place on the body is told to the engine again once it has moved this far (m).
  load_wake_m: 3, load_wake_max: 16,
  // Their feet as a body: half sides (m), the grip of soles on what they stand on, the most
  // of a landing's fall the legs pass on as a blow (m/s; the knees take the rest).
  load_feet: [0.13, 0.05, 0.13], load_mu: 0.8, load_land_mps: 1.6,
  // A push given over this long (s: the legs' push, body-moves JUMP.crouch_s), a walk got going
  // over this long, and the most such blows in hand at once.
  // The ground outdoors, as it lies (slopes, kerbs): this far round, by squares of this side; flat
  // (within ``level_m`` where it is felt for) it is one slab.
  ground_m: 7, ground_cell_m: 0.5, level_m: 0.015,
  load_blow_s: 0.2, load_gait_s: 0.4, blows_max: 6,
};

//: The speed that slides a thing ``d`` metres before friction ``mu`` stops it (v^2 = 2 mu g d).
/** A four-cornered outline ([x, z, ...], closed or not) that is a rectangle: its centre, half
 * sides and heading; else null. */
export function rectOf(pts) {
  let n = pts.length / 2;
  if (n === 5 && Math.abs(pts[0] - pts[8]) < 1e-6 && Math.abs(pts[1] - pts[9]) < 1e-6) n = 4;
  if (n !== 4) return null;
  const ax = pts[2] - pts[0], az = pts[3] - pts[1], bx = pts[4] - pts[2], bz = pts[5] - pts[3];
  const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
  if (la < 1e-4 || lb < 1e-4 || Math.abs(ax * bx + az * bz) > 0.02 * la * lb) return null;
  if (Math.hypot(pts[0] + bx - pts[6], pts[1] + bz - pts[7]) > 0.01 * Math.max(la, lb)) return null;
  return { x: (pts[0] + pts[4]) / 2, z: (pts[1] + pts[5]) / 2, hx: la / 2, hz: lb / 2, yaw: Math.atan2(az, ax) };
}

export const slideSpeed = (d, mu = RING.mu) => Math.sqrt(2 * mu * -RING.gravity * Math.max(0, d));
//: The speed at a thing's top (``h`` tall, ``w`` deep the way it is pushed) that just tips it over
//: its edge, with a share to spare: its middle lifted over the edge it turns on.
export const tipSpeed = (h, w, spare = 1.35) => {
  const r = Math.hypot(w / 2, h / 2), lift = r - h / 2;
  // Energy to lift the middle by ``lift``, as a box's turning about its edge (I = m (h^2+w^2)/3).
  const omega = Math.sqrt((2 * -RING.gravity * lift) / ((h * h + w * w) / 3));
  return omega * h * RING.tip_at * spare;
};

//: A ring for the page. ``solver`` (physics-jolt.mjs); ``THREE``; ``solids(x, z, r)`` the solids near (x, z):
//: [{ key, pts: [x, z, ...] its outline, low, high, movable? }] where ``movable`` is
//: { object (the holder), box [x0, y0, z0, x1, y1, z1] in its own frame, kg, mu }; ``walls(x, z)``
//: [[ax, az, bx, bz], ...]; ``ground(x, z)`` the floor's height; ``onSettle([{ key, object,
//: moved_m, tilt_deg, pose }])``.
export function createPhysicsRing(solver, THREE, { solids, walls = () => [], ground, onSettle = () => {} }) {
  let world = null, centre = null, acc = 0, quiet = 0, born = 0;
  const bodies = new Map();   // key -> { body (its ``owner`` this record), thing, start: {x, y, z}, up0 }
  const stats = { builds: 0, steps: 0, settled: 0, fixed: 0, moving: 0, ms: 0 };
  const V = new THREE.Vector3(), Q = new THREE.Quaternion(), PQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), SC = new THREE.Vector3();

  function addMoving(key, m) {
    if (bodies.has(key) || bodies.size >= RING.max_dynamic) return bodies.get(key) || null;
    const o = m.object, b = m.box;
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(V, Q, new THREE.Vector3());
    // One box, or its parts (a floor and sides): its mass shared among them by their volume.
    const body = world.moving({ x: V.x, y: V.y, z: V.z, q: Q, boxes: Array.isArray(m.parts) && m.parts.length ? m.parts : [b], kg: Math.max(0.5, m.kg || 10),
      mu: m.mu ?? RING.mu, e: RING.restitution, awake: Boolean(m.awake) });
    const rec = { body, key, thing: m, start: { x: V.x, y: V.y, z: V.z }, up0: UP.clone().applyQuaternion(Q) };
    bodies.set(key, rec); body.owner = rec;
    stats.moving = bodies.size;
    return rec;
  }

  //: The ground: one slab where it is level; else its own shape near, and a slab under the lowest of
  //: it beyond.
  function layGround(x, z, gy) {
    const N = Math.round(RING.ground_m / RING.ground_cell_m), n = 2 * N + 1, at = (i, k) => ground(x + (i - N) * RING.ground_cell_m, z + (k - N) * RING.ground_cell_m);
    let level = true;
    for (const [i, k] of [[N, N], [0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1], [N, 0], [0, N], [n - 1, N], [N, n - 1], [N + 2, N], [N - 2, N], [N, N + 2], [N, N - 2]]) { const y = at(i, k); if (Number.isFinite(y) && Math.abs(y - gy) > RING.level_m) { level = false; break; } }
    let low = gy;
    if (!level) {
      const verts = new Float32Array(n * n * 3), tris = [];
      for (let k = 0; k < n; k += 1) for (let i = 0; i < n; i += 1) {
        const y = at(i, k), v = (k * n + i) * 3;
        verts[v] = x + (i - N) * RING.ground_cell_m; verts[v + 1] = Number.isFinite(y) ? y : gy; verts[v + 2] = z + (k - N) * RING.ground_cell_m;
        low = Math.min(low, verts[v + 1]);
        if (i + 1 < n && k + 1 < n) { const a = k * n + i; tris.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
      }
      world.fixedMesh(verts, tris, RING.mu);
      low -= 0.05;
    }
    world.fixedBox(x, low - 0.5, z, RING.reach_m + 4, 0.5, RING.reach_m + 4, null, RING.mu);
  }

  function build(x, z, keep) {
    world = solver.open(RING.gravity);
    centre = { x, z }; acc = 0; quiet = 0; born = performance.now();
    bodies.clear(); stats.builds += 1; stats.fixed = 0;
    const gy = Number.isFinite(keep?.floor) ? keep.floor : ground(x, z);
    layGround(x, z, gy);
    // (Past ``max_static`` the nearest are kept: a far fence gives way to the bench beside you.)
    let near = solids(x, z, RING.reach_m) || [];
    if (near.length > RING.max_static) {
      const d = (s) => s.movable || !s.pts ? -1 : Math.hypot(s.pts[0] - x, s.pts[1] - z);
      near = near.map((s) => [d(s), s]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    }
    for (const s of near) {
      if (s.movable) { addMoving(s.key, s.movable); continue; }
      // A fixture whose own shape is known (its shelves, its sides, a table's top): those boxes.
      if (s.parts?.length && s.object && stats.fixed + s.parts.length <= RING.max_static) {
        s.object.updateWorldMatrix(true, false); s.object.matrixWorld.decompose(V, Q, SC);
        for (const p of s.parts) {
          LV.set(((p[0] + p[3]) / 2) * SC.x, ((p[1] + p[4]) / 2) * SC.y, ((p[2] + p[5]) / 2) * SC.z).applyQuaternion(Q).add(V);
          world.fixedBox(LV.x, LV.y, LV.z, Math.max(0.005, Math.abs(((p[3] - p[0]) / 2) * SC.x)), Math.max(0.005, Math.abs(((p[4] - p[1]) / 2) * SC.y)), Math.max(0.005, Math.abs(((p[5] - p[2]) / 2) * SC.z)), Q, RING.mu);
          stats.fixed += 1;
        }
        continue;
      }
      if (stats.fixed >= RING.max_static || !s.pts || s.pts.length < 6) continue;
      const lo = Number.isFinite(s.low) ? s.low : gy, hi = Number.isFinite(s.high) ? s.high : gy + 1.2;
      // A rectangle (most outlines: a bench, a bin, a fixture) is a turned box, seven times
      // cheaper to make than a hull; any other outline is its hull.
      const box = rectOf(s.pts);
      if (box) {
        Q.setFromAxisAngle(UP, -box.yaw);
        const h = Math.max(hi, lo + 0.05) - lo;
        world.fixedBox(box.x, lo + h / 2, box.z, box.hx, h / 2, box.hz, Q, RING.mu);
        stats.fixed += 1;
        continue;
      }
      const pts = new Float32Array((s.pts.length / 2) * 6);
      for (let i = 0, j = 0; i < s.pts.length; i += 2) { pts[j++] = s.pts[i]; pts[j++] = lo; pts[j++] = s.pts[i + 1]; pts[j++] = s.pts[i]; pts[j++] = Math.max(hi, lo + 0.05); pts[j++] = s.pts[i + 1]; }
      if (world.fixedHull(pts, RING.mu)) stats.fixed += 1;
    }
    for (const [ax, az, bx, bz] of walls(x, z) || []) {
      if (stats.fixed >= RING.max_static) break;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const yaw = Math.atan2(bz - az, bx - ax);
      Q.setFromAxisAngle(UP, -yaw);
      world.fixedBox((ax + bx) / 2, gy + RING.wall_h_m / 2, (az + bz) / 2, L / 2 + RING.wall_t_m / 2, RING.wall_h_m / 2, RING.wall_t_m / 2, Q, RING.mu);
      stats.fixed += 1;
    }
    if (keep) addMoving(keep.key, keep.movable);
    world.ready();
  }

  // ---- a load: someone stood on (or hung from) a moving thing -------------------------------------
  // Stood on a thing they are a body of their own here: their feet, of their whole mass, kept
  // upright, resting on it by the solver's own contact. Their weight bears on it where they stand
  // and through it on all under it; a landing is that body arriving; what holds them to it along
  // the ground is friction and no more (a stool is kicked from under a running landing, it does
  // not carry them off). Hung on a thing's side (a climber) they are their weight at that point.
  let load = null;   // { key, kg, body (the feet) | hang: { rec, lx, ly, lz }, want: null | [vx, vz] }
  const LV = new THREE.Vector3(), LQ = new THREE.Quaternion(), FOOT = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, up: 1, key: null, hung: false };
  const FEET = RING.load_feet;
  function dropLoad() {
    if (!load) return;
    if (world && load.body) world.remove(load.body);
    load = null;
  }
  //: What the feet are on now: a moving thing's record, "fixed" (the floor, a thing held down), or
  //: null (nothing: in the air). Asked of the solver's own contacts.
  function feetOn() {
    const t = load?.body ? world.touching(load.body) : null;
    return t?.owner ?? t;
  }
  // A blow given over a little time (a push-off, the legs getting a walk going): a body's whole
  // momentum given a light thing in one step drives it into the floor. At most ``blows_max`` at once.
  const blows = [];
  function blow(rec, x, y, z, ix, iy, iz, seconds = RING.load_blow_s) {
    if (!rec || blows.length >= RING.blows_max || !(ix || iy || iz)) return;
    const { t, q } = world.read(rec.body), n = Math.max(1, Math.round(seconds * RING.hz));
    LV.set(x - t.x, y - t.y, z - t.z).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w).invert());
    blows.push({ rec, lx: LV.x, ly: LV.y, lz: LV.z, ix: ix / n, iy: iy / n, iz: iz / n, n, gait: seconds === RING.load_gait_s });
  }
  function stepBlows() {
    for (let i = blows.length - 1; i >= 0; i -= 1) {
      const B = blows[i], b = B.rec.body, { t, q } = world.read(b);
      // (A stride's push ends when the feet have left the thing: stepped off it, or fallen.)
      if (B.gait && (!load?.body || load.on !== B.rec)) { blows.splice(i, 1); continue; }
      LV.set(B.lx, B.ly, B.lz).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w));
      world.impulse(b, B.ix, B.iy, B.iz, t.x + LV.x, t.y + LV.y, t.z + LV.z);
      if ((B.n -= 1) <= 0) blows.splice(i, 1);
    }
  }

  function teardown() {
    load = null; blows.length = 0;
    const out = [];
    for (const [key, r] of bodies) {
      const { t, q } = world.read(r.body);
      const moved = Math.hypot(t.x - r.start.x, t.z - r.start.z);
      const up = UP.clone().applyQuaternion(Q.set(q.x, q.y, q.z, q.w));
      const tilt = (Math.acos(Math.max(-1, Math.min(1, up.dot(r.up0)))) * 180) / Math.PI;
      if (r.dropped || moved > 0.01 || tilt > 2) out.push({ key, dropped: Boolean(r.dropped), object: r.thing.object, start: r.start, moved_m: moved, tilt_deg: tilt, pose: { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w } });
    }
    world.close(); world = null; bodies.clear(); stats.moving = 0; stats.settled += 1;
    if (out.length) onSettle(out);
  }

  //: Where each moving thing now is, put on its holder (in its parent's frame).
  function sync() {
    for (const r of bodies.values()) {
      if (world.asleep(r.body)) continue;
      const o = r.thing.object;
      if (!o.parent) continue;
      const { t, q } = world.read(r.body);
      V.set(t.x, t.y, t.z); o.parent.worldToLocal(V); o.position.copy(V);
      o.parent.getWorldQuaternion(PQ);
      o.quaternion.copy(PQ.invert().multiply(Q.set(q.x, q.y, q.z, q.w)));
      o.updateMatrixWorld(true);
    }
  }

  return {
    stats,
    get active() { return Boolean(world); },
    //: ``thing`` ({ key, x, z, floor?, movable }) pushed the way (ux, uz): slid at ``speed`` (m/s), or, with
    //: ``tip``, struck high enough to go over. Everything else there wakes when it is touched.
    push(thing, { ux, uz, speed = 0, tip = false } = {}) {
      if (!thing?.movable?.object) return false;
      if (!world || Math.hypot(thing.x - centre.x, thing.z - centre.z) > RING.reach_m / 2) { if (world) teardown(); build(thing.x, thing.z, thing); }
      const rec = bodies.get(thing.key) || addMoving(thing.key, thing.movable);
      if (!rec) return false;
      const kg = rec.body.kg;
      world.wake(rec.body);
      if (tip) {
        const b = thing.movable.box, h = b[4] - b[1], w = Math.abs(ux) > Math.abs(uz) ? b[3] - b[0] : b[5] - b[2];
        const top = world.read(rec.body).t, v = tipSpeed(h, w);
        world.impulse(rec.body, ux * kg * v * 0.5, 0, uz * kg * v * 0.5, top.x, top.y + b[1] + h * RING.tip_at, top.z);
      } else world.impulse(rec.body, ux * kg * speed, 0, uz * kg * speed);
      quiet = 0;
      return true;
    },
    //: ``thing`` (as push's; its holder already where it is let go) let go of, going (vx, vy, vz) m/s
    //: and turning (wx, wy, wz) rad/s: it falls, meets what is there and comes to rest on it.
    //: ``onSettle`` then says where, as for anything else.
    release(thing, { v = [0, 0, 0], w = [0, 0, 0] } = {}) {
      if (!thing?.movable?.object) return false;
      if (!world || Math.hypot(thing.x - centre.x, thing.z - centre.z) > RING.ground_m - 2) {
        // (Busy somewhere else, with someone stood on a thing or things still falling: asked again when it is not.)
        if (world && (load || quiet < RING.settle_ms / 2)) return false;
        if (world) teardown();
        build(thing.x, thing.z, null);
      }
      const rec = addMoving(thing.key, { ...thing.movable, awake: true });
      if (!rec) return false;
      rec.dropped = true;
      world.speed(rec.body, v[0], v[1], v[2]); world.turn(rec.body, w[0], w[1], w[2]);
      quiet = 0; born = performance.now();
      return true;
    },
    //: Someone of ``kg`` come to stand on ``thing`` (as push's) with their feet at the world point
    //: (x, y, z), arriving at (vx, vy, vz) m/s: the ring built round it if it is not, the things
    //: near woken (they bear on one another from here), and their feet put there as a body.
    //: ``hang``: hung on its side instead (a climber, their weight out from its face at that point).
    //: False where it cannot be.
    stand(thing, { kg = 75, x, y, z, vx = 0, vy = 0, vz = 0, hang = false } = {}) {
      if (!thing?.movable?.object) return false;
      dropLoad();
      if (!world || Math.hypot(thing.x - centre.x, thing.z - centre.z) > RING.reach_m / 2) { if (world) teardown(); build(thing.x, thing.z, thing); }
      const rec = bodies.get(thing.key) || addMoving(thing.key, thing.movable);
      if (!rec) return false;
      // Those near enough to be under it, on it or beside it: awake to take their part.
      let woken = 0;
      for (const r of bodies.values()) {
        if (woken >= RING.load_wake_max) break;
        const { t } = world.read(r.body);
        if (Math.hypot(t.x - x, t.z - z) <= RING.load_wake_m) { world.wake(r.body); woken += 1; }
      }
      if (hang) {
        const { t, q } = world.read(rec.body);
        LV.set(x - t.x, y - t.y, z - t.z).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w).invert());
        load = { key: thing.key, kg, body: null, hang: { rec, lx: LV.x, ly: LV.y, lz: LV.z }, want: null };
      } else {
        const fall = Math.max(vy, -RING.load_land_mps);
        const body = world.moving({ x, y: y + FEET[1] + 0.004, z, boxes: [[-FEET[0], -FEET[1], -FEET[2], FEET[0], FEET[1], FEET[2]]], kg, mu: RING.load_mu, awake: true, upright: true, v: [vx, fall, vz] });
        load = { key: thing.key, kg, body, hang: null, want: null, on: rec };
      }
      quiet = 0; born = performance.now();
      return true;
    },
    //: The feet walked at (vx, vz) m/s over what they stand on (null: left to stand, carried by
    //: whatever is under them).
    //: (Walking, a foot is set down and stood on, not dragged: the soles do not rub the thing
    //: along. What the thing feels is the legs getting the walk going, or stopping it: that change
    //: of the walker's momentum, the other way, over a stride.)
    walkLoad(vx, vz) {
      if (!load || !load.body) return;
      const was = load.want, now = vx === null || vx === undefined ? null : [vx, vz];
      const dx = (now ? now[0] : 0) - (was ? was[0] : 0), dz = (now ? now[1] : 0) - (was ? was[1] : 0);
      if (Boolean(was) !== Boolean(now)) {
        world.grip(load.body, now ? 0 : RING.load_mu);
        if (!now) { const { v } = world.read(load.body), u = load.on?.body ? world.read(load.on.body).v : null; world.speed(load.body, u ? u.x : 0, v.y, u ? u.z : 0); }
      }
      if (Math.hypot(dx, dz) > 0.2 && load.on?.body) { const f = this.footing(); blow(load.on, f.x, f.y, f.z, -load.kg * dx, 0, -load.kg * dz, RING.load_gait_s); }
      load.want = now;
    },
    //: Where the feet now are in the world, how fast they are going, and how upright the thing
    //: they came to stand on is (``up``: 1 level, 0 on its side); null with no load.
    //: (One object, written over each time: nothing is made per frame.)
    footing() {
      if (!load || !world) return null;
      const rec = bodies.get(load.key);
      FOOT.key = load.key; FOOT.hung = Boolean(load.hang); FOOT.up = 1;
      if (rec) { const { q } = world.read(rec.body); FOOT.up = LV.set(0, 1, 0).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w)).dot(rec.up0); }
      if (load.hang) {
        const H = load.hang, { t, q, v } = world.read(H.rec.body);
        LV.set(H.lx, H.ly, H.lz).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w));
        FOOT.x = t.x + LV.x; FOOT.y = t.y + LV.y; FOOT.z = t.z + LV.z; FOOT.vx = v.x; FOOT.vy = v.y; FOOT.vz = v.z;
        return FOOT;
      }
      const { t, v } = world.read(load.body);
      FOOT.x = t.x; FOOT.y = t.y - FEET[1]; FOOT.z = t.z; FOOT.vx = v.x; FOOT.vy = v.y; FOOT.vz = v.z;
      // What they are on as of the last step: a moving thing (its key), "fixed", or null (the air).
      FOOT.on = load.on?.key ?? load.on ?? null;
      if (load.on?.body) { const { q } = world.read(load.on.body); FOOT.up = LV.set(0, 1, 0).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w)).dot(load.on.up0); FOOT.key = load.on.key; }
      return FOOT;
    },
    //: The load gone (stepped off, fallen, or jumped: ``ix, iy, iz`` the push's blow, N s, on
    //: ``key`` -- the thing pushed off from -- where the feet were). Once all is at rest again the
    //: ring is let go as ever.
    unload({ ix = 0, iy = 0, iz = 0, key = null } = {}) {
      if (!load) return false;
      const f = world ? this.footing() : null, at = f ? { x: f.x, y: f.y, z: f.z } : null, rec = key ? bodies.get(key) : load.on?.body ? load.on : load.hang ? load.hang.rec : null;
      dropLoad();
      // (What friction left of the push, at once: it slides to rest on the floor's friction from here.)
      if (at && rec) blow(rec, at.x, at.y, at.z, ix, iy, iz, 0);
      quiet = 0; born = performance.now();
      return true;
    },
    //: The thing stood on (or hung from) now: its key; null with no load, or with the feet off it.
    get loaded() { return !load ? null : load.hang ? load.key : load.on?.key ?? null; },
    get hasLoad() { return Boolean(load); },
    //: The things within ``r`` of (x, z) woken (built round there if nothing is): a thing put on a
    //: stack, or a stack someone has leant on, finds its own rest -- one too far over the edge of
    //: what it rests on falls by itself, and what it strikes is pushed. ``things``: the movables to
    //: be sure of ([{ key, x, z, movable }]).
    wake(x, z, r = RING.load_wake_m, things = []) {
      if (!world || Math.hypot(x - centre.x, z - centre.z) > RING.reach_m / 2) { if (world) teardown(); build(x, z, null); }
      for (const t of things) if (t?.movable?.object && !bodies.has(t.key)) addMoving(t.key, t.movable);
      let n = 0;
      for (const rec of bodies.values()) { const { t } = world.read(rec.body); if (Math.hypot(t.x - x, t.z - z) <= r && n < RING.load_wake_max) { world.wake(rec.body); n += 1; } }
      quiet = 0; born = performance.now();
      return n;
    },
    //: How far ``key`` has leant from how it stood when the ring took it up (deg); null if it is not in it.
    tiltOf(key) {
      const r = bodies.get(key);
      if (!r) return null;
      const { q } = world.read(r.body), up = LV.set(0, 1, 0).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w));
      return (Math.acos(Math.max(-1, Math.min(1, up.dot(r.up0)))) * 180) / Math.PI;
    },
    //: A frame on (``dt`` s): stepped at its own rate, the moved things put where they are, and the
    //: whole let go once everything has come to rest.
    step(dt) {
      if (!world) return;
      const t0 = performance.now();
      acc = Math.min(acc + dt, RING.max_steps / RING.hz);
      while (acc >= 1 / RING.hz) {
        if (load?.hang) {
          // A climber's weight, at where they hang: no more than keeps it going down with them, for
          // they fall no faster than anything does (all of it, on a light thing, flung it across the room).
          const H = load.hang, b = H.rec.body, { t, q } = world.read(b);
          LV.set(H.lx, H.ly, H.lz).applyQuaternion(LQ.set(q.x, q.y, q.z, q.w));
          H.fall = (H.fall || 0) - RING.gravity / RING.hz;
          const down = b.v.y + b.w.z * LV.x - b.w.x * LV.z, share = (load.kg * b.kg) / (load.kg + b.kg);
          world.impulse(b, 0, -Math.max(0, Math.min((load.kg * -RING.gravity) / RING.hz, (down + H.fall) * share)), 0, t.x + LV.x, t.y + LV.y, t.z + LV.z);
        } else if (load?.want) { const { v } = world.read(load.body); world.speed(load.body, load.want[0], v.y, load.want[1]); }
        if (blows.length) stepBlows();
        world.step(1 / RING.hz); acc -= 1 / RING.hz; stats.steps += 1;
        if (load?.body) load.on = feetOn();
      }
      sync();
      let moving = false, fast = 0;
      for (const r of bodies.values()) {
        if (world.asleep(r.body)) continue;
        const { v, w } = world.read(r.body), mps = Math.hypot(v.x, v.y, v.z);
        fast = Math.max(fast, mps);
        if (mps > RING.rest_mps || Math.hypot(w.x, w.y, w.z) > RING.rest_rad_s) moving = true;
      }
      quiet = moving || blows.length ? 0 : quiet + dt * 1000;
      // (Stood on: kept, however still -- its bodies sleep under the load, and wake with it.)
      if (load) { stats.ms = performance.now() - t0; return; }
      const age = performance.now() - born;
      if (quiet >= RING.settle_ms || (age > RING.give_up_ms && fast < RING.creep_mps) || age > RING.end_ms) teardown();
      stats.ms = performance.now() - t0;
    },
    //: Let go of everything now (a scene cut, leaving the building).
    clear() { if (world) { dropLoad(); teardown(); } },
  };
}
