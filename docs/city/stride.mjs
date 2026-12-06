// Nobody walks backwards or sideways: the body drawn for a person near you faces the way it steps,
// and steps only the way it faces.
//
// Where a person is comes from their day (people.mjs, fleet.mjs) and the view's own nudges -- a
// step aside for someone, round you, clear of a car. Any of those can move a person against the
// way they face for a moment: a crossing that doubles back, a walker brought back to their way
// after a detour, two stepping apart. Drawn as given, that is a walk backwards.
//
// So each one drawn near you has a body of their own that follows where they are (``strideStep``):
// it turns toward the way it has to go -- no quicker than a person turns at that speed (a wider
// turn the faster they go), and on the spot once nearly stopped -- and moves only along the way
// it faces, slowing while it turns. Wanting to go back the way they came, a person stops, turns
// round and goes. The body is never more than ``snap_m`` from where the person is: further (a
// teleport, someone just come into view) it is put there.

//: The numbers (m, s, rad).
export const STRIDE = {
  pivot_rad_s: 5.5,       // turning on the spot, nearly stopped: half a turn in about 0.6 s
  pivot_below_ms: 0.35,   // ... below this speed
  radius_m: 0.3,          // the tightest turn walking (m), and how much wider a metre a second
  radius_per_ms: 0.35,    // (a walk at 1.35 m/s turns on 0.77 m; a run at 3.5 on 1.5 m)
  min_turn_rad_s: 1.2,    // never turning slower than this while going
  accel: 5,               // how quickly speed follows what is wanted (1/s)
  catch_up: 0.4,          // up to this share faster than their pace while behind where they are
                          // (it was 1.0: a walk drawn at twice walking pace, the legs a walk's)
  catch_up_m: 1.2,        // ... reached this far behind
  top_ms: 4.5,
  snap_m: 4,              // further than this from where they are: put there
  still_m: 0.04,          // nearer than this: arrived
  // (2026-12-02: the shaking, the loops and the gliding.)
  start_m: 0.3,           // standing, a body sets off only once its person is this far from it
  shuffle_m: 0.45,        // a standing person's place this near is a step where they stand: no turn
  shuffle_ms: 0.5,        // ... taken at this speed
  moving_on_ms: 0.3,      // "moving" (the walk, not the stand) from this speed
  moving_off_ms: 0.12,    // ... until under this
  moving_hold_s: 0.25,    // ... and for at least this long each way
  face_dead_rad: 0.12,    // standing, a facing asked for within this of the body's is the body's
  face_rad_s: 3.2,        // standing, turning to a facing asked for
  bounce_m: 0.06,         // walked into a wall or a car: back by this, and stopped
  blocked_wait_s: 0.8,    // ... for this long before the way is tried again
  // (2026-12-05: no circling, by rule.) A body that has turned this much while walking without
  // once facing its place stops and turns on the spot until it does, then goes: so the most it
  // can ever walk of a circle round a place is this arc.
  orbit_rad: 2.6,         // five sixths of a half turn
  orbit_face_rad: 0.25,   // "faces it": within this
};

const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
//: The way a yaw faces (0 faces -z, as the city's people and cars do).
const fwd = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];

//: One frame of a body ``st`` ({x, z, yaw, v} or null, the first time) following ``e`` ({x, z,
//: yaw, moving, speed}: where the person is and the way they face standing still) over ``dt`` s.
//: Returns the body (``st`` changed, or a new one). ``pace``: the person's own walking speed.
export function strideStep(st, e, dt, pace = 1.35, P = STRIDE, open = null) {
  if (!st || !(dt > 0) || dt > 0.5 || Math.hypot(e.x - st.x, e.z - st.z) > P.snap_m) {
    const v = e.moving ? (e.speed ?? pace) : 0;
    return { x: e.x, z: e.z, yaw: e.yaw ?? 0, v, going: v > 0, moving: v > 0, since: 0 };
  }
  const dx = e.x - st.x, dz = e.z - st.z, d = Math.hypot(dx, dz);
  // Setting off and arriving are two distances, not one: a person whose place wanders a hand's
  // width round where their body stands -- held at a kerb, stepping apart from someone, their day
  // a few centimetres on -- had the body turn to walk each wander, half a turn a second, and
  // turn back: everyone standing shook (the owner, 2026-12-02; 71 turns back in 127 frames).
  const was = Boolean(st.going);
  const going = was ? d > P.still_m : d > P.start_m;
  // A place a step away from a body at rest is a step where it stands, facing as it was (the
  // walk's own turn comes once the place is further off than a step).
  const shuffle = going && d <= P.shuffle_m && !e.moving && (st.shuffling || !was);
  st.shuffling = shuffle;
  st.going = going;
  let want = going && !shuffle ? Math.atan2(-dx, -dz) : (e.yaw ?? st.yaw);
  if (!going && Math.abs(wrap(want - st.yaw)) < P.face_dead_rad) want = st.yaw;
  // The turn: on the spot when nearly stopped, else round a radius that widens with speed.
  const turn = !going ? P.face_rad_s : st.v < P.pivot_below_ms ? P.pivot_rad_s : Math.max(P.min_turn_rad_s, st.v / (P.radius_m + P.radius_per_ms * st.v));
  let diff = wrap(want - st.yaw);
  // No circling: the turning done while walking is counted until the place is nearer; past the
  // arc allowed, the body stops and turns where it stands (one way, until it faces the place).
  // (Counted from when it last faced its place: a body turning toward a place faces it within
  // half a turn; one going round a place never does.)
  if (!going || shuffle) { st.arc = 0; st.pivot = false; }
  else if (Math.abs(diff) < P.orbit_face_rad) st.arc = 0;
  if (going && !shuffle && !st.pivot && (st.arc || 0) > P.orbit_rad) { st.pivot = true; st.pivotDir = diff >= 0 ? 1 : -1; }
  if (st.pivot) {
    if (Math.abs(diff) < P.orbit_face_rad) { st.pivot = false; st.arc = 0; }
    // (The same way round all the way: a place dead behind does not have them swing left, then right.)
    else if (Math.sign(diff) !== st.pivotDir && Math.abs(diff) > 2.6) diff = st.pivotDir * (2 * Math.PI - Math.abs(diff));
  }
  const step = (st.pivot ? P.pivot_rad_s : turn) * dt, turned = Math.max(-step, Math.min(step, diff));
  st.yaw = wrap(st.yaw + turned);
  if (going && !shuffle && !st.pivot && st.v > 0.1) st.arc = (st.arc || 0) + Math.abs(turned);
  // Speed: their pace (a little more while behind), less the more they still have to turn --
  // nothing at all while what they want is behind them.
  const left = wrap(want - st.yaw), facing = Math.max(0, Math.cos(left));
  const own = Math.max(0.6, e.speed ?? pace);
  // (Never round and round a place inside the turn they are making: within two turning radii
  // of it they slow to the speed that turn can reach it at -- a body going at a run toward a
  // place beside it circled it, a few strides a lap, 2026-12-02.)
  const reach = 2 * (P.radius_m + P.radius_per_ms * st.v);
  const near = d < reach && Math.abs(left) > 0.5 ? Math.max(0.15, d / reach) : 1;
  let wantV = going ? Math.min(P.top_ms, own * (1 + P.catch_up * Math.min(1, d / P.catch_up_m))) * facing * facing * near : 0;
  if (shuffle) wantV = Math.min(P.shuffle_ms, d / Math.max(dt, 1e-3));
  if (st.pivot) { wantV = 0; st.v = 0; }
  // (Stopped at a wall or a car: stood a moment before trying the way again.)
  if (st.wait > 0) { st.wait -= dt; wantV = 0; st.v = 0; }
  st.v += (wantV - st.v) * Math.min(1, dt * P.accel);
  if (st.v < 0.01) st.v = 0;
  // Along the way it faces (a shuffle: straight to the place), never past where they are.
  let fx, fz, move;
  if (shuffle) { fx = dx / d; fz = dz / d; move = Math.min(st.v * dt, d); }
  else { [fx, fz] = fwd(st.yaw); move = Math.max(0, Math.min(st.v * dt, dx * fx + dz * fz)); }
  const nx = st.x + fx * move, nz = st.z + fz * move;
  // Not into a wall or a car (``open(x, z)``: false in one): along it where one way is clear,
  // else a step back off it, stopped -- nobody walks through a house or a parked car.
  if (move > 0 && open && !open(nx, nz) && open(st.x, st.z)) {
    // (Along it only where that is somewhere: square on to a wall there is no way along.)
    const least = move * 0.2;
    if (Math.abs(nx - st.x) > least && open(nx, st.z)) st.x = nx;
    else if (Math.abs(nz - st.z) > least && open(st.x, nz)) st.z = nz;
    else {
      // (Back a step off it the first time; stood there after, not knocking at it.)
      const fresh = !(Math.hypot(st.x - (st.hitX ?? Infinity), st.z - (st.hitZ ?? Infinity)) < 0.3);
      if (fresh) { st.x -= fx * P.bounce_m; st.z -= fz * P.bounce_m; if (!open(st.x, st.z)) { st.x += fx * P.bounce_m; st.z += fz * P.bounce_m; } st.hitX = st.x; st.hitZ = st.z; }
      st.v = 0; st.blocked = true; st.wait = P.blocked_wait_s;
    }
  } else { st.x = nx; st.z = nz; if (move > 0) st.blocked = false; }
  // Walking or standing, held a moment each way: at the edge of "moving" the walk and the stand
  // swapped every frame, which is a body shaking where it stands.
  st.since = (st.since || 0) + dt;
  const now = st.moving ? st.v > P.moving_off_ms : st.v > P.moving_on_ms;
  if (now !== Boolean(st.moving) && st.since >= P.moving_hold_s) { st.moving = now; st.since = 0; }
  return st;
}

//: The bodies of everyone drawn near you, by id: ``follow(entry, dt, pace)`` moves ``entry`` to
//: its body (where it is drawn, the way it faces, how fast it is going); ``sweep(now)`` lets go of
//: those not seen for a while.
export function strideBodies(P = STRIDE) {
  const bodies = new Map();
  return {
    follow(e, now, dt, pace, open = null) {
      const st = strideStep(bodies.get(e.id), e, dt, pace, P, open);
      st.seen = now;
      bodies.set(e.id, st);
      e.x = st.x; e.z = st.z; e.yaw = st.yaw;
      // (The pace their legs go at is the body's own; walking is held a moment each way.)
      e.speed = st.v; e.moving = Boolean(st.moving);
      return st;
    },
    forget(id) { bodies.delete(id); },
    sweep(now, ms = 3000) { for (const [id, st] of bodies) if (now - st.seen > ms) bodies.delete(id); },
    get size() { return bodies.size; },
  };
}
