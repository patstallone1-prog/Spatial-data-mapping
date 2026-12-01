// Moving bodies near the player (docs/89, Part 2, P-1 and P-3): a pushed crate pushes the next,
// a shoved table slides until its friction stops it or a wall does, a bookcase struck high tips.
//
// Rapier (docs/vendor/rapier3d-compat-0.14.0.mjs, Apache-2.0) only MOVES things. What a meeting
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

export const RING = {
  hz: 30, max_steps: 3, reach_m: 30, max_static: 2000, max_dynamic: 100,
  wall_h_m: 3, wall_t_m: 0.12, gravity: -9.81,
  // A thing at rest: under ``rest_mps`` (and turning under ``rest_rad_s``) for ``settle_ms``.
  rest_mps: 0.04, rest_rad_s: 0.06, settle_ms: 500, give_up_ms: 6000,
  // Friction where a thing gives none of its own (timber on timber, a crate on a floor).
  mu: 0.45, restitution: 0.05,
  // A tip: the blow's point this share of its height up.
  tip_at: 0.85,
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

let rapier = null, loading = null;
//: Rapier, loaded once (its WebAssembly is inlined: one file).
export async function loadRapier(url) {
  if (rapier) return rapier;
  loading ||= import(url).then(async (m) => { const R = m.default || m; await R.init(); rapier = R; return R; });
  return loading;
}

//: A ring for the page. ``R`` Rapier; ``THREE``; ``solids(x, z, r)`` the solids near (x, z):
//: [{ key, pts: [x, z, ...] its outline, low, high, movable? }] where ``movable`` is
//: { object (the holder), box [x0, y0, z0, x1, y1, z1] in its own frame, kg, mu }; ``walls(x, z)``
//: [[ax, az, bx, bz], ...]; ``ground(x, z)`` the floor's height; ``onSettle([{ key, object,
//: moved_m, tilt_deg, pose }])``.
export function createPhysicsRing(R, THREE, { solids, walls = () => [], ground, onSettle = () => {} }) {
  let world = null, centre = null, acc = 0, quiet = 0, born = 0;
  const bodies = new Map();   // key -> { body, thing, start: {x, y, z}, up0 }
  const stats = { builds: 0, steps: 0, settled: 0, fixed: 0, moving: 0, ms: 0 };
  const V = new THREE.Vector3(), Q = new THREE.Quaternion(), PQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

  function addMoving(key, m) {
    if (bodies.has(key) || bodies.size >= RING.max_dynamic) return bodies.get(key) || null;
    const o = m.object, b = m.box;
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(V, Q, new THREE.Vector3());
    const desc = R.RigidBodyDesc.dynamic().setTranslation(V.x, V.y, V.z).setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }).setCanSleep(true).setCcdEnabled(true);
    const body = world.createRigidBody(desc);
    const hx = Math.max(0.03, (b[3] - b[0]) / 2), hy = Math.max(0.03, (b[4] - b[1]) / 2), hz = Math.max(0.03, (b[5] - b[2]) / 2);
    world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2)
      .setMass(Math.max(0.5, m.kg || 10)).setFriction(m.mu ?? RING.mu).setRestitution(RING.restitution), body);
    body.sleep();
    const rec = { body, thing: m, start: { x: V.x, y: V.y, z: V.z }, up0: UP.clone().applyQuaternion(Q) };
    bodies.set(key, rec);
    stats.moving = bodies.size;
    return rec;
  }

  function build(x, z, keep) {
    world = new R.World({ x: 0, y: RING.gravity, z: 0 });
    world.timestep = 1 / RING.hz;
    centre = { x, z }; acc = 0; quiet = 0; born = performance.now();
    bodies.clear(); stats.builds += 1; stats.fixed = 0;
    const gy = Number.isFinite(keep?.floor) ? keep.floor : ground(x, z);
    world.createCollider(R.ColliderDesc.cuboid(RING.reach_m + 4, 0.1, RING.reach_m + 4).setTranslation(x, gy - 0.1, z).setFriction(RING.mu));
    // (Past ``max_static`` the nearest are kept: a far fence gives way to the bench beside you.)
    let near = solids(x, z, RING.reach_m) || [];
    if (near.length > RING.max_static) {
      const d = (s) => s.movable || !s.pts ? -1 : Math.hypot(s.pts[0] - x, s.pts[1] - z);
      near = near.map((s) => [d(s), s]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    }
    for (const s of near) {
      if (s.movable) { addMoving(s.key, s.movable); continue; }
      if (stats.fixed >= RING.max_static || !s.pts || s.pts.length < 6) continue;
      const lo = Number.isFinite(s.low) ? s.low : gy, hi = Number.isFinite(s.high) ? s.high : gy + 1.2;
      // A rectangle (most outlines: a bench, a bin, a fixture) is a turned box, seven times
      // cheaper to make than a hull; any other outline is its hull.
      const box = rectOf(s.pts);
      if (box) {
        Q.setFromAxisAngle(UP, -box.yaw);
        const h = Math.max(hi, lo + 0.05) - lo;
        world.createCollider(R.ColliderDesc.cuboid(box.hx, h / 2, box.hz).setTranslation(box.x, lo + h / 2, box.z)
          .setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }).setFriction(RING.mu));
        stats.fixed += 1;
        continue;
      }
      const pts = new Float32Array((s.pts.length / 2) * 6);
      for (let i = 0, j = 0; i < s.pts.length; i += 2) { pts[j++] = s.pts[i]; pts[j++] = lo; pts[j++] = s.pts[i + 1]; pts[j++] = s.pts[i]; pts[j++] = Math.max(hi, lo + 0.05); pts[j++] = s.pts[i + 1]; }
      const desc = R.ColliderDesc.convexHull(pts);
      if (desc) { world.createCollider(desc.setFriction(RING.mu)); stats.fixed += 1; }
    }
    for (const [ax, az, bx, bz] of walls(x, z) || []) {
      if (stats.fixed >= RING.max_static) break;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const yaw = Math.atan2(bz - az, bx - ax);
      Q.setFromAxisAngle(UP, -yaw);
      world.createCollider(R.ColliderDesc.cuboid(L / 2 + RING.wall_t_m / 2, RING.wall_h_m / 2, RING.wall_t_m / 2)
        .setTranslation((ax + bx) / 2, gy + RING.wall_h_m / 2, (az + bz) / 2).setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }).setFriction(RING.mu));
      stats.fixed += 1;
    }
    if (keep) addMoving(keep.key, keep.movable);
  }

  function teardown() {
    const out = [];
    for (const [key, r] of bodies) {
      const t = r.body.translation(), q = r.body.rotation();
      const moved = Math.hypot(t.x - r.start.x, t.z - r.start.z);
      const up = UP.clone().applyQuaternion(Q.set(q.x, q.y, q.z, q.w));
      const tilt = (Math.acos(Math.max(-1, Math.min(1, up.dot(r.up0)))) * 180) / Math.PI;
      if (moved > 0.01 || tilt > 2) out.push({ key, object: r.thing.object, start: r.start, moved_m: moved, tilt_deg: tilt, pose: { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w } });
    }
    world.free?.(); world = null; bodies.clear(); stats.moving = 0; stats.settled += 1;
    if (out.length) onSettle(out);
  }

  //: Where each moving thing now is, put on its holder (in its parent's frame).
  function sync() {
    for (const r of bodies.values()) {
      if (r.body.isSleeping()) continue;
      const o = r.thing.object;
      if (!o.parent) continue;
      const t = r.body.translation(), q = r.body.rotation();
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
      const kg = rec.body.mass();
      rec.body.wakeUp();
      if (tip) {
        const b = thing.movable.box, h = b[4] - b[1], w = Math.abs(ux) > Math.abs(uz) ? b[3] - b[0] : b[5] - b[2];
        const top = rec.body.translation(), v = tipSpeed(h, w);
        rec.body.applyImpulseAtPoint({ x: ux * kg * v * 0.5, y: 0, z: uz * kg * v * 0.5 }, { x: top.x, y: top.y + b[1] + h * RING.tip_at, z: top.z }, true);
      } else rec.body.applyImpulse({ x: ux * kg * speed, y: 0, z: uz * kg * speed }, true);
      quiet = 0;
      return true;
    },
    //: A frame on (``dt`` s): stepped at its own rate, the moved things put where they are, and the
    //: whole let go once everything has come to rest.
    step(dt) {
      if (!world) return;
      const t0 = performance.now();
      acc = Math.min(acc + dt, RING.max_steps / RING.hz);
      while (acc >= 1 / RING.hz) { world.step(); acc -= 1 / RING.hz; stats.steps += 1; }
      sync();
      let moving = false;
      for (const r of bodies.values()) {
        if (r.body.isSleeping()) continue;
        const v = r.body.linvel(), w = r.body.angvel();
        if (Math.hypot(v.x, v.y, v.z) > RING.rest_mps || Math.hypot(w.x, w.y, w.z) > RING.rest_rad_s) { moving = true; break; }
      }
      quiet = moving ? 0 : quiet + dt * 1000;
      if (quiet >= RING.settle_ms || performance.now() - born > RING.give_up_ms) teardown();
      stats.ms = performance.now() - t0;
    },
    //: Let go of everything now (a scene cut, leaving the building).
    clear() { if (world) teardown(); },
  };
}
