// Standing on things: the rules of it, pure (no three.js, no clock; tests/city_stand_on.test.mjs).
//
// A body (bodies.mjs: a furnishing, a crate, a bench) can be stood on where its REAL shape has a
// level patch a foot fits on. Its shape here is a top height field in its own frame -- for each
// cell of its plan, the height of the highest surface there -- made from its drawn triangles
// (rasterTop) or its parts (fieldOfParts), never its bounding box: a box with high sides and a low
// inside has a floor inside it and thin walls round it, and no lid across its rim. The same field
// gives the moving-body ring its colliders (partsOf), so what the walker stands on and what the
// ring solves are one shape.
//
//   lockOn       a jump made while moving, right next to something: land on its top (the legs'
//                own jump, at most ``lock_add_m`` higher), or catch its edge and climb, or nothing.
//   softSink     how far a pad (a pillow, a cushion, a mattress) gives under a weight, from its
//                material's stiffness (mechanics substances), as far as its thickness lets it.
//   stackState   object by object: what each rests on, what it carries, where the centre of
//                gravity of it and its load falls against its support, and which go over.
//   pushOff      a jump off a body: what the push gives the walker and does to the body.
//
// These decide almost everything; the ring (physics-ring.mjs stand / footing / unload) carries out
// only what they say moves: a light thing kicked back, a tower going over, a stack's overhanging
// box falling and what it strikes.

const G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const STAND = Object.freeze({
  //: The most cells along a body's longer side in its height field, and the most boxes it is
  //: given to the ring as.
  field_n: 14, parts_max: 8,
  //: A surface slopes too much to stand on past this (the normal's y share), and two cells are
  //: one level patch within this height (m).
  up_share: 0.5, level_m: 0.03,
  //: Large enough to be stood on: a disc this wide fits on the patch (m: a foot and a half).
  foot_r_m: 0.13,
  //: A rise no higher than this is stepped onto or off without a jump or a fall (the catalogue's
  //: player.step_height_m).
  step_m: 0.2,
  //: The lock: only while moving at least this fast (m/s), at a thing whose top is this near
  //: (m, more the faster you go), within this of the way you are going (cosine).
  lock_min_mps: 0.5, lock_reach_m: 0.75, lock_reach_per_mps: 0.12, lock_cone: 0.45,
  //: The most the lock may add to the legs' own apex (m), how far the knees tuck the feet up
  //: under the body (climb-route BODY.tuck_m), the room the feet clear an edge by, and the most
  //: forward speed a take-off adds to the pace you had (m/s).
  lock_add_m: 0.08, tuck_m: 0.38, clear_m: 0.04, lock_push_mps: 1.7,
  //: How far onto the top the landing is aimed from its near edge (m).
  inset_m: 0.24,
  //: Catching an edge: within this of it (m), and the hands' reach above the feet standing
  //: (climb-route BODY.standing_reach_m) plus the jump.
  catch_reach_m: 1.0, standing_reach_m: 2.17,
  //: A climber hanging on a face has their weight this far off it (climbing.mjs com_off_m).
  hang_off_m: 0.3,
  //: A pad gives at most this share of its thickness; its damping ratio; both soles' area (m2,
  //: twice the catalogue's person.sole_m2).
  pad_share: 0.7, pad_damping: 0.9, soles_m2: 0.024,
  //: Two things are one on the other when the upper's foot is within this of the lower's top (m).
  rest_m: 0.04,
  //: The legs' push lasts this long (body-moves JUMP.crouch_s), and a landing's blow this long (s).
  push_s: 0.2, land_s: 0.12,
  //: Past this lean a top is slid off (deg: rubber soles hold to about 30 on dry timber).
  slip_deg: 28,
  //: Only bodies this near the walker are woken for a load (m), at most this many.
  live_m: 3, live_max: 16,
  //: The walker's height (m): a thing whose underside is higher than this over the feet is
  //: overhead (a shelter's roof, a canopy), walked under, never a wall.
  head_m: 1.8,
});

// ---- a body's shape: its top height field ---------------------------------------------------------

//: An empty field over ``box`` ([x0, y0, z0, x1, y1, z1] in the body's own frame): { box, nx, nz,
//: dx, dz, h, lo }: ``h`` the highest surface over each cell, ``lo`` the lowest anything drawn in
//: it reaches (a roof alone over a cell: its underside). A cell with nothing over it is NaN.
export function makeField(box, n = STAND.field_n) {
  const w = Math.max(1e-3, box[3] - box[0]), d = Math.max(1e-3, box[5] - box[2]), cell = Math.max(w, d) / n;
  const nx = clamp(Math.round(w / cell), 1, n), nz = clamp(Math.round(d / cell), 1, n);
  const h = new Float32Array(nx * nz).fill(NaN), lo = new Float32Array(nx * nz).fill(NaN);
  return { box: Array.from(box), nx, nz, dx: w / nx, dz: d / nz, h, lo };
}

const put = (f, i, j, y, low = y) => { if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) return; const k = j * f.nx + i; if (!(f.h[k] >= y)) f.h[k] = y; if (f.lo && !(f.lo[k] <= low)) f.lo[k] = low; };

//: One drawn triangle (corners in the body's frame) put into the field: a face that looks up fills
//: the cells whose middles it covers; every edge marks the cells it runs through (so a wall, a
//: rim or a rail thinner than a cell still stands where it is).
export function rasterTop(f, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const b = f.box, ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
  if (!(nl > 1e-12)) return;
  if (Math.abs(ny) / nl >= STAND.up_share) {
    const i0 = Math.floor((Math.min(ax, bx, cx) - b[0]) / f.dx), i1 = Math.floor((Math.max(ax, bx, cx) - b[0]) / f.dx);
    const j0 = Math.floor((Math.min(az, bz, cz) - b[2]) / f.dz), j1 = Math.floor((Math.max(az, bz, cz) - b[2]) / f.dz);
    const den = ux * vz - uz * vx;
    if (Math.abs(den) > 1e-12) for (let j = Math.max(0, j0); j <= Math.min(f.nz - 1, j1); j += 1) for (let i = Math.max(0, i0); i <= Math.min(f.nx - 1, i1); i += 1) {
      const px = b[0] + (i + 0.5) * f.dx - ax, pz = b[2] + (j + 0.5) * f.dz - az;
      const s = (px * vz - pz * vx) / den, t = (ux * pz - uz * px) / den;
      if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) put(f, i, j, ay + s * uy + t * vy);
    }
  }
  const edge = (x0, y0, z0, x1, y1, z1) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (0.5 * Math.min(f.dx, f.dz))));
    for (let k = 0; k <= n; k += 1) {
      const t = k / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      // (On the body's far edge: its last cell.)
      let i = Math.floor((x - b[0]) / f.dx), j = Math.floor((z - b[2]) / f.dz);
      if (i === f.nx && x <= b[3] + 1e-6) i -= 1;
      if (j === f.nz && z <= b[5] + 1e-6) j -= 1;
      put(f, i, j, y0 + (y1 - y0) * t);
    }
  };
  edge(ax, ay, az, bx, by, bz); edge(bx, by, bz, cx, cy, cz); edge(cx, cy, cz, ax, ay, az);
}

//: A field from a body's parts (boxes in its frame): each cell as high as the highest part over
//: its middle. (The scenarios' and the sheet's bodies; a drawn body's is rasterTop's.)
export function fieldOfParts(box, parts, n = STAND.field_n) {
  const f = makeField(box, n);
  for (let j = 0; j < f.nz; j += 1) for (let i = 0; i < f.nx; i += 1) {
    const x = box[0] + (i + 0.5) * f.dx, z = box[2] + (j + 0.5) * f.dz;
    for (const p of parts) if (x >= p[0] - 1e-9 && x <= p[3] + 1e-9 && z >= p[2] - 1e-9 && z <= p[5] + 1e-9) put(f, i, j, p[4], p[1]);
  }
  return f;
}

//: A body's shape: { box, field? }. Without a field it is its box (a solid block: its top its lid).
export const shapeOf = (box, field = null) => ({ box: Array.from(box), field, _patches: null, _parts: null });

//: ``shape`` drawn ``sx, sy, sz`` times its size (an instance placed scaled): the same field, its
//: cells and heights scaled.
export function scaleShape(shape, sx, sy = sx, sz = sx) {
  const b = shape.box, box = [b[0] * sx, b[1] * sy, b[2] * sz, b[3] * sx, b[4] * sy, b[5] * sz], f = shape.field;
  if (!f) return shapeOf(box);
  const h = new Float32Array(f.h.length), lo = f.lo ? new Float32Array(f.lo.length) : null;
  for (let i = 0; i < h.length; i += 1) { h[i] = f.h[i] * sy; if (lo) lo[i] = f.lo[i] * sy; }
  return shapeOf(box, { box, nx: f.nx, nz: f.nz, dx: f.dx * sx, dz: f.dz * sz, h, lo });
}

//: The height (in the body's frame) of its top at (lx, lz): NaN off it, or where nothing is.
export function topAt(shape, lx, lz) {
  const b = shape.box;
  if (lx < b[0] || lx > b[3] || lz < b[2] || lz > b[5]) return NaN;
  const f = shape.field;
  if (!f) return b[4];
  const i = Math.min(f.nx - 1, Math.floor((lx - b[0]) / f.dx)), j = Math.min(f.nz - 1, Math.floor((lz - b[2]) / f.dz));
  return f.h[j * f.nx + i];
}

//: The lowest anything of it reaches (in its frame) at (lx, lz): NaN off it. (A field made without
//: lows, and a box: its foot.)
export function lowAt(shape, lx, lz) {
  const b = shape.box;
  if (lx < b[0] || lx > b[3] || lz < b[2] || lz > b[5]) return NaN;
  const f = shape.field;
  if (!f || !f.lo) return b[1];
  const i = Math.min(f.nx - 1, Math.floor((lx - b[0]) / f.dx)), j = Math.min(f.nz - 1, Math.floor((lz - b[2]) / f.dz));
  return f.lo[j * f.nx + i];
}

//: The level patches of a body's top, largest first: { y, x0, z0, x1, z1 (where a foot may be
//: put: the patch less a foot's half width from its edges), cx, cz, area_m2, cells, standable,
//: wall_m (the highest thing beside it above it: the sides of a box round its floor) }.
export function patches(shape) {
  if (shape._patches) return shape._patches;
  const b = shape.box, f = shape.field, out = [];
  if (!f) {
    const r = STAND.foot_r_m, ok = b[3] - b[0] >= 2 * r && b[5] - b[2] >= 2 * r;
    out.push({ y: b[4], x0: b[0] + r, z0: b[2] + r, x1: b[3] - r, z1: b[5] - r, cx: (b[0] + b[3]) / 2, cz: (b[2] + b[5]) / 2, area_m2: (b[3] - b[0]) * (b[5] - b[2]), cells: 1, standable: ok, wall_m: 0 });
    return (shape._patches = out);
  }
  const { nx, nz, h } = f, seen = new Int16Array(nx * nz).fill(-1), stack = [];
  const kx = Math.max(1, Math.ceil(STAND.foot_r_m / f.dx - 0.5)), kz = Math.max(1, Math.ceil(STAND.foot_r_m / f.dz - 0.5));
  for (let s = 0; s < nx * nz; s += 1) {
    if (seen[s] >= 0 || Number.isNaN(h[s])) continue;
    const id = out.length, y0 = h[s]; let sum = 0, cells = 0, wall = 0;
    stack.push(s); seen[s] = id;
    while (stack.length) {
      const k = stack.pop(), i = k % nx, j = (k - i) / nx; sum += h[k]; cells += 1;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, c = j + dj;
        if (a < 0 || c < 0 || a >= nx || c >= nz) continue;
        const q = c * nx + a;
        if (Number.isNaN(h[q])) continue;
        if (Math.abs(h[q] - y0) <= STAND.level_m) { if (seen[q] < 0) { seen[q] = id; stack.push(q); } }
        else if (h[q] - y0 > wall) wall = h[q] - y0;
      }
    }
    out.push({ id, y: sum / cells, cells, area_m2: cells * f.dx * f.dz, wall_m: wall, standable: false, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, cx: 0, cz: 0 });
  }
  // Where a foot fits: a cell with the whole of a foot's reach round it on the same patch (the
  // body's own edge counts as the patch's: a foot may be put at a table's edge).
  const inner = out.map(() => ({ n: 0, sx: 0, sz: 0 }));
  for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
    const id = seen[j * nx + i];
    if (id < 0) continue;
    let fits = true;
    for (let c = j - kz; c <= j + kz && fits; c += 1) for (let a = i - kx; a <= i + kx; a += 1) {
      if (a < 0 || c < 0 || a >= nx || c >= nz) continue;
      if (seen[c * nx + a] !== id) { fits = false; break; }
    }
    if (!fits) continue;
    const p = out[id], x = b[0] + (i + 0.5) * f.dx, z = b[2] + (j + 0.5) * f.dz;
    p.x0 = Math.min(p.x0, x - f.dx / 2); p.x1 = Math.max(p.x1, x + f.dx / 2); p.z0 = Math.min(p.z0, z - f.dz / 2); p.z1 = Math.max(p.z1, z + f.dz / 2);
    inner[id].n += 1; inner[id].sx += x; inner[id].sz += z;
  }
  out.forEach((p, id) => { if (inner[id].n) { p.standable = true; p.cx = inner[id].sx / inner[id].n; p.cz = inner[id].sz / inner[id].n; } });
  out.sort((p, q) => q.area_m2 - p.area_m2);
  return (shape._patches = out);
}

//: The body as boxes for the ring ([x0, y0, z0, x1, y1, z1] each, from its foot up to its top
//: there), at most ``max``: runs of cells of one height joined. A box with sides is its floor and
//: its walls, not a block.
export function partsOf(shape, max = STAND.parts_max) {
  if (shape._parts) return shape._parts;
  const b = shape.box, f = shape.field;
  if (!f) return (shape._parts = [Array.from(b)]);
  let tol = STAND.level_m, parts = [];
  for (let attempt = 0; attempt < 6; attempt += 1, tol *= 2.5) {
    const { nx, nz, h } = f, used = new Uint8Array(nx * nz); parts = [];
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (used[k] || Number.isNaN(h[k])) continue;
      const y = h[k], same = (q) => !used[q] && Math.abs(h[q] - y) <= tol;
      let i1 = i; while (i1 + 1 < nx && same(j * nx + i1 + 1)) i1 += 1;
      let j1 = j, top = y;
      for (;;) { if (j1 + 1 >= nz) break; let all = true; for (let a = i; a <= i1; a += 1) if (!same((j1 + 1) * nx + a)) { all = false; break; } if (!all) break; j1 += 1; }
      for (let c = j; c <= j1; c += 1) for (let a = i; a <= i1; a += 1) { used[c * nx + a] = 1; top = Math.max(top, h[c * nx + a]); }
      parts.push([b[0] + i * f.dx, b[1], b[2] + j * f.dz, b[0] + (i1 + 1) * f.dx, Math.max(top, b[1] + 0.02), b[2] + (j1 + 1) * f.dz]);
    }
    if (parts.length <= max) break;
  }
  // (Still too many: the largest are kept. A piece dropped is a gap, never a lid.)
  if (parts.length > max) parts = parts.sort((p, q) => (q[3] - q[0]) * (q[5] - q[2]) * (q[4] - q[1]) - (p[3] - p[0]) * (p[5] - p[2]) * (p[4] - p[1])).slice(0, max);
  return (shape._parts = parts);
}

// ---- where a body is ------------------------------------------------------------------------------

//: A pose is { x, y, z, yaw }: the body's own origin in the world, turned about the vertical as
//: three.js turns it (rotation.y). World to its frame and back.
export function toLocal(pose, wx, wz, out = [0, 0]) {
  const c = Math.cos(pose.yaw || 0), s = Math.sin(pose.yaw || 0), dx = wx - pose.x, dz = wz - pose.z;
  out[0] = dx * c - dz * s; out[1] = dx * s + dz * c;
  return out;
}
export function toWorld(pose, lx, lz, out = [0, 0]) {
  const c = Math.cos(pose.yaw || 0), s = Math.sin(pose.yaw || 0);
  out[0] = pose.x + lx * c + lz * s; out[1] = pose.z - lx * s + lz * c;
  return out;
}

//: The world height of the top of ``thing`` ({ pose, shape }) under (wx, wz): NaN off it.
const L2 = [0, 0];
export function surfaceAt(thing, wx, wz) {
  toLocal(thing.pose, wx, wz, L2);
  const y = topAt(thing.shape, L2[0], L2[1]);
  return Number.isNaN(y) ? NaN : thing.pose.y + y;
}

//: What is underfoot at (wx, wz) for feet at ``feet``: the highest top among ``things`` that the
//: feet are on or above (within a step), else null. { y, thing }. ``keep``: the thing the feet are
//: on now -- kept while its top there is as high as any other's but for ``level_m`` (two tops at
//: one height, a bench in a shelter's seat: the one stood on stays the one stood on).
export function underfoot(things, wx, wz, feet, step = STAND.step_m, keep = null) {
  let best = null, kept = NaN;
  for (const t of things) {
    const y = surfaceAt(t, wx, wz);
    if (Number.isNaN(y) || y > feet + step) continue;
    if (t === keep) kept = y;
    if (!best || y > best.y) best = { y, thing: t };
  }
  if (best && keep && best.thing !== keep && kept >= best.y - STAND.level_m) return { y: kept, thing: keep };
  return best;
}

//: Whether a step from where the feet are to (wx, wz) is stopped by something there standing
//: higher than a step above the feet (a box's side from inside it, a taller thing beside) -- and
//: reaching down below the head: a roof overhead is walked under.
export function stepBlocked(things, wx, wz, feet, step = STAND.step_m) {
  for (const t of things) {
    const y = surfaceAt(t, wx, wz);
    if (Number.isNaN(y) || y <= feet + step) continue;
    toLocal(t.pose, wx, wz, L2);
    const low = t.pose.y + lowAt(t.shape, L2[0], L2[1]);
    if (low > feet + STAND.head_m) continue;
    return t;
  }
  return null;
}

// ---- the jump's lock ---------------------------------------------------------------------------------

//: A jump made at ``at`` ({ x, z }), feet at ``feet``, going the way ``dir`` ([dx, dz], a unit) at
//: ``speed`` m/s, by legs that jump ``jump`` ({ height, speed }: handling.mjs jumpOf), among
//: ``things`` ([{ key, pose, shape }]). What it does:
//:   { action: "land", key, to: { x, y, z }, vy, along, t, apex_m, add_m, crouch_m, patch }
//:       a flight under gravity from the legs' own take-off (never more than lock_add_m above
//:       their apex), the feet tucked onto the top, to stand up there out of the crouch;
//:   { action: "catch", key, rise_m, edge: { x, z, nx, nz, u0, u1, depth_m }, top: "stand" | "thin",
//:       far_y }   the edge caught at the top of the jump, for the climbing moves to finish;
//:   { action: "none", reason }.
//: Only what a pure jump reaches is landed on; only what the jump and the arms reach is caught.
//: ``clear(ax, az, bx, bz)``: whether the body may go from the take-off to there (the page's own
//: walls: a building's outline the walker is kept out of on foot is not jumped into either).
export function lockOn({ at, feet, dir, speed, jump, things, body = null, clear = null }) {
  const none = (reason) => ({ action: "none", reason });
  if (!(speed >= STAND.lock_min_mps)) return none("standing still");
  const tuck = body?.tuck_m ?? STAND.tuck_m, armsUp = body?.standing_reach_m ?? STAND.standing_reach_m;
  const h = Math.max(0, jump.height), reach = STAND.lock_reach_m + STAND.lock_reach_per_mps * speed;
  let land = null, grab = null, tooHigh = false, walled = false;
  const P = [0, 0], Q = [0, 0];
  for (const thing of things) {
    toLocal(thing.pose, at.x, at.z, P);
    const cy = Math.cos(thing.pose.yaw || 0), sy = Math.sin(thing.pose.yaw || 0);
    const ldx = dir[0] * cy - dir[1] * sy, ldz = dir[0] * sy + dir[1] * cy;   // the way, in its frame
    const b = thing.shape.box;
    // Where the way in meets the body's edge (for what stands between: a side to clear).
    const ex = clamp(P[0], b[0], b[3]), ez = clamp(P[1], b[2], b[5]);
    for (const p of patches(thing.shape)) {
      if (!p.standable) continue;
      const rise = thing.pose.y + p.y - feet;
      if (rise < 0.05) continue;
      const qx = clamp(P[0], p.x0, p.x1), qz = clamp(P[1], p.z0, p.z1);
      let gx = qx - P[0], gz = qz - P[1]; const gap = Math.hypot(gx, gz);
      if (gap > Math.max(reach, STAND.catch_reach_m)) continue;
      if (gap > 0.15) { gx /= gap; gz /= gap; if (gx * ldx + gz * ldz < STAND.lock_cone) continue; } else { gx = ldx; gz = ldz; }
      // Aimed a little onto it from its near edge, on the way in.
      const inset = Math.min(STAND.inset_m, Math.max(0, (Math.abs(gx) * (p.x1 - p.x0) + Math.abs(gz) * (p.z1 - p.z0)) / 2));
      const lx = clamp(qx + gx * inset, p.x0, p.x1), lz = clamp(qz + gz * inset, p.z0, p.z1);
      // The highest thing on the line in (a box's side): the feet must clear it.
      let wall = rise;
      { const n = 8; for (let k = 0; k <= n; k += 1) { const y = topAt(thing.shape, ex + (lx - ex) * k / n, ez + (lz - ez) * k / n); if (!Number.isNaN(y)) wall = Math.max(wall, thing.pose.y + y - feet); } }
      const need = wall - tuck + STAND.clear_m;   // what the body must rise by for tucked feet to clear it
      const D = Math.hypot(lx - P[0], lz - P[1]);
      if (gap <= reach && need <= h + STAND.lock_add_m) {
        const apex = Math.max(h, need), vy = Math.sqrt(2 * G * apex);
        // Down onto it standing where the jump clears it whole; else at the top of the jump, the
        // knees up, to stand up out of the crouch.
        const whole = apex >= rise + STAND.clear_m && rise > 0;
        const t = whole || rise <= 0 ? (vy + Math.sqrt(Math.max(0, vy * vy - 2 * G * rise))) / G : vy / G + 0.03;
        const along = D / Math.max(t, 0.05);
        const W = toWorld(thing.pose, lx, lz, Q);
        // (Room to stand there: no wall of the page's between, nothing else of the things near
        // standing up through where the body would be.)
        if ((clear && !clear(at.x, at.z, W[0], W[1])) || stepBlocked(things, W[0], W[1], thing.pose.y + p.y)) { walled = true; continue; }
        if (along <= speed + STAND.lock_push_mps) {
          const c = { action: "land", key: thing.key, thing, to: { x: W[0], y: thing.pose.y + p.y, z: W[1] }, vy, along, t, apex_m: apex, add_m: apex - h, crouch_m: whole ? 0 : Math.max(0, rise - apex), rise_m: rise, wall_m: wall, gap_m: gap, patch: p };
          if (!land || c.gap_m < land.gap_m - 1e-6 || (Math.abs(c.gap_m - land.gap_m) <= 1e-6 && c.rise_m > land.rise_m)) land = c;
          continue;
        }
      }
      if (rise > h + STAND.lock_add_m + tuck - STAND.clear_m) tooHigh = true;
    }
    // Its edge on the walker's side, to catch: the top of whatever stands there.
    if (ex === P[0] && ez === P[1]) continue;   // (stood within its plan: nothing to catch from here)
    let nx = P[0] - ex, nz = P[1] - ez; const d = Math.hypot(nx, nz);
    if (d > STAND.catch_reach_m) continue;
    if (Math.abs(nx) >= Math.abs(nz)) { nx = Math.sign(nx); nz = 0; } else { nz = Math.sign(nz); nx = 0; }
    if (-(nx * ldx + nz * ldz) < STAND.lock_cone) continue;
    // (Just inside the edge: the top there.)
    const f = thing.shape.field, ix = f ? f.dx / 2 : 0.01, iz = f ? f.dz / 2 : 0.01;
    const tx = clamp(ex - nx * ix, b[0] + ix, b[3] - ix), tz = clamp(ez - nz * iz, b[2] + iz, b[5] - iz);
    const topY = topAt(thing.shape, tx, tz);
    if (Number.isNaN(topY)) continue;
    const rise = thing.pose.y + topY - feet;
    if (rise < 0.5) continue;
    if (rise > armsUp + h) { tooHigh = true; continue; }
    // What is behind the edge: a top to stand on (mantled), or a thin side (straddled), and how
    // far it runs either way.
    const on = patches(thing.shape).find((p) => p.standable && Math.abs(p.y - topY) <= STAND.level_m && tx >= p.x0 - STAND.foot_r_m - ix && tx <= p.x1 + STAND.foot_r_m + ix && tz >= p.z0 - STAND.foot_r_m - iz && tz <= p.z1 + STAND.foot_r_m + iz);
    let depth = 0, farY = NaN;
    { const stepL = f ? Math.min(f.dx, f.dz) : 0.05; for (let s = stepL / 2; s < 4; s += stepL) { const y = topAt(thing.shape, ex - nx * s, ez - nz * s); if (Number.isNaN(y)) { farY = NaN; break; } if (Math.abs(y - topY) <= STAND.level_m) depth = s + stepL / 2; else { farY = thing.pose.y + y; break; } } }
    const W = toWorld(thing.pose, ex, ez, Q), wnx = nx * cy + nz * sy, wnz = -nx * sy + nz * cy;
    // (Hung on its edge the body is a hang's reach out from it: there must be room for it.)
    if (clear && !clear(at.x, at.z, W[0] + wnx * STAND.hang_off_m, W[1] + wnz * STAND.hang_off_m)) { walled = true; continue; }
    const u0 = nx ? b[2] - ez : b[0] - ex, u1 = nx ? b[5] - ez : b[3] - ex;
    const c = { action: "catch", key: thing.key, thing, rise_m: rise, gap_m: d, top: on ? "stand" : "thin", far_y: farY, edge: { x: W[0], z: W[1], y: thing.pose.y + topY, nx: wnx, nz: wnz, u0, u1, depth_m: Math.max(depth, 0.03) } };
    if (!grab || c.gap_m < grab.gap_m) grab = c;
  }
  if (land && (!grab || land.gap_m <= grab.gap_m + 0.35)) return land;
  if (grab) return grab;
  if (land) return land;
  return none(tooHigh ? "too high" : walled ? "a wall in the way" : "nothing near");
}

//: The heights a jump reaches from where the feet are (m above them), for legs that jump
//: ``height``: the legs' own apex, the most a lock makes it, the highest top landed on, and the
//: highest edge caught.
export const jumpReach = (height, body = null) => ({ apex_m: height, locked_apex_m: height + STAND.lock_add_m,
  land_m: height + STAND.lock_add_m + (body?.tuck_m ?? STAND.tuck_m) - STAND.clear_m, catch_m: height + (body?.standing_reach_m ?? STAND.standing_reach_m) });

// ---- soft things ---------------------------------------------------------------------------------------

//: A pad ``pad_m`` thick of a stuff of stiffness ``modulus_pa`` under ``load_n`` on both soles:
//: it gives like a spring under a flat punch, k = 2 E* a (as bodies.mjs drop beds a thing into a
//: soft floor), as far as ``pad_share`` of its thickness. { k_n_m, depth_m, most_m, bottomed }.
export function softSink({ load_n, modulus_pa, nu = 0.3, pad_m, area_m2 = STAND.soles_m2 }) {
  const a = Math.sqrt(area_m2 / Math.PI), k = (2 * modulus_pa / (1 - nu * nu)) * a, most = STAND.pad_share * pad_m;
  const d = load_n / k;
  return { k_n_m: k, depth_m: Math.min(d, most), most_m: most, bottomed: d >= most };
}

//: The pad a frame on: ``s`` { d, v } (how far in, how fast) under ``load_n`` of a weight ``kg``.
export function sinkStep(s, load_n, k, most, kg, dt) {
  const c = 2 * STAND.pad_damping * Math.sqrt(k * kg), n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
  for (let i = 0; i < n; i += 1) {
    s.v += ((load_n - k * s.d - c * s.v) / kg) * h; s.d += s.v * h;
    if (s.d >= most) { s.d = most; if (s.v > 0) s.v = 0; }
    if (s.d <= 0) { s.d = 0; if (s.v < 0 && load_n <= 0) s.v = 0; }
  }
  return s;
}

// ---- stability: object by object ------------------------------------------------------------------------

const corners = (t) => { const c = Math.cos(t.yaw || 0), s = Math.sin(t.yaw || 0), out = []; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push([t.x + a * t.hx * c + b * t.hz * s, t.z - a * t.hx * s + b * t.hz * c]); return out; };
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const areaOf = (P) => { let a = 0; for (let i = 0; i < P.length; i += 1) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
//: The part of the convex ``S`` inside the convex ``C`` (Sutherland-Hodgman).
function clip(S, C) {
  let out = S; const sign = Math.sign(areaOf(C)) || 1;
  for (let i = 0; i < C.length && out.length; i += 1) {
    const a = C[i], b = C[(i + 1) % C.length], src = out; out = [];
    for (let k = 0; k < src.length; k += 1) {
      const p = src[k], q = src[(k + 1) % src.length], dp = sign * cross(a, b, p), dq = sign * cross(a, b, q);
      if (dp >= 0) out.push(p);
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
  }
  return out;
}
function hull(P) {
  if (P.length < 3) return P.slice();
  const pts = P.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-12) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i -= 1) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 1e-12) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
//: How far inside the convex ``P`` the point is (m; negative: that far outside it).
function inside(P, x, z) {
  if (P.length < 3) { if (!P.length) return -Infinity; let d = Infinity; for (const p of P) d = Math.min(d, Math.hypot(p[0] - x, p[1] - z)); return -d; }
  const sign = Math.sign(areaOf(P)) || 1; let m = Infinity;
  for (let i = 0; i < P.length; i += 1) { const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; m = Math.min(m, (sign * cross(a, b, [x, z])) / L); }
  return m;
}

//: Each thing's footing, object by object. ``things``: [{ key, kg, x, z (the middle of its foot),
//: hx, hz (its half sides), yaw, base, top (world heights of its foot and its top), cx, cz (its
//: own centre of gravity, where it is not its middle) }]; ``load``: { kg, x, z, key (the thing it
//: is on) } or null; ``ground``: the floor's height. For each: { on: [keys] (what it rests on;
//: empty: the floor, or nothing), carried_kg (itself and all on it), cog: [x, z] (of that),
//: support: the polygon it bears on, margin_m (how far inside it the centre of gravity falls;
//: negative: outside, it goes over), stable, way: [x, z] (which way it goes) }.
//: ``held_aloft``: see below. A thing whose own load falls outside what it rests on goes by itself,
//: whatever those under it do; one under an overhanging load goes with all it carries.
export function stackState(things, load = null, ground = null, { held_aloft = false } = {}) {
  const floor = ground ?? Math.min(...things.map((t) => t.base));
  const by = new Map(), order = things.slice().sort((a, b) => b.base - a.base);
  for (const t of things) by.set(t.key, { key: t.key, thing: t, on: [], shares: [], bears: [], kg: t.kg, mx: t.kg * (t.cx ?? t.x), mz: t.kg * (t.cz ?? t.z), support: [], poly: corners(t), carried_kg: 0, cog: [0, 0], margin_m: 0, stable: true, way: [0, 0], floating: false });
  for (const t of things) {
    const r = by.get(t.key); let pts = [], total = 0;
    for (const u of things) {
      if (u === t || Math.abs(t.base - u.top) > STAND.rest_m) continue;
      const ov = clip(r.poly, by.get(u.key).poly), a = Math.abs(areaOf(ov));
      if (a < 1e-5) continue;
      let ox = 0, oz = 0; for (const q of ov) { ox += q[0]; oz += q[1]; }
      r.on.push(u.key); r.shares.push(a); r.bears.push([ox / ov.length, oz / ov.length]); total += a; pts = pts.concat(ov);
    }
    if (r.on.length) { r.support = hull(pts); r.shares = r.shares.map((a) => a / total); }
    else if (t.base <= floor + STAND.rest_m) r.support = r.poly;
    // (``held_aloft``: a thing with nothing seen under it is taken as held by what is not in the
    // list -- a cushion on a sofa's seat, below the sofa's top -- rather than as in the air.)
    else if (held_aloft) r.support = r.poly;
    else r.floating = true;
  }
  if (load && by.has(load.key)) { const r = by.get(load.key); r.kg += load.kg; r.mx += load.kg * load.x; r.mz += load.kg * load.z; }
  // From the top down: each passes what it carries to what it rests on.
  for (const t of order) {
    const r = by.get(t.key);
    r.carried_kg = r.kg; r.cog = [r.mx / r.kg, r.mz / r.kg];
    // (On one thing: borne where its centre of gravity falls. On several: each bears its share
    // where it is under it.)
    r.on.forEach((k, i) => { const u = by.get(k), s = r.shares[i], one = r.on.length === 1; u.kg += r.kg * s; u.mx += r.kg * s * (one ? r.cog[0] : r.bears[i][0]); u.mz += r.kg * s * (one ? r.cog[1] : r.bears[i][1]); });
  }
  const unstable = [];
  for (const t of things.slice().sort((a, b) => a.base - b.base)) {
    const r = by.get(t.key);
    r.margin_m = r.floating ? -Infinity : inside(r.support, r.cog[0], r.cog[1]);
    r.stable = r.margin_m >= 0;
    if (!r.stable) {
      let sx = 0, sz = 0; for (const p of r.support) { sx += p[0]; sz += p[1]; }
      const n = r.support.length || 1, wx = r.cog[0] - sx / n, wz = r.cog[1] - sz / n, L = Math.hypot(wx, wz) || 1;
      r.way = [wx / L, wz / L]; unstable.push(t.key);
    }
  }
  let margin = Infinity; for (const r of by.values()) margin = Math.min(margin, r.margin_m);
  return { by, unstable, stable: unstable.length === 0, margin_m: margin };
}

//: Whether the ring must carry out a load on ``key``: null (the rules settle it: it holds, and
//: nothing moves), or why -- "unstable" (something's centre of gravity is outside its support),
//: "near the edge" (within ``edge_m`` of it: a step tips it), "light" (the landing or the push
//: slides it). ``vh``: the walker's speed along the ground as they land or push off (m/s).
export function needsRing(state, { key, kg, vh = 0, mu = 0.45, edge_m = 0.04 }) {
  if (!state.stable) return "unstable";
  if (state.margin_m < edge_m) return "near the edge";
  const r = state.by.get(key);
  if (!r) return null;
  // The blow along the ground against what the floor's friction gives back in its time.
  const under = r.carried_kg;
  if (kg * vh > mu * under * G * STAND.land_s) return "light";
  return null;
}

// ---- pushing off ---------------------------------------------------------------------------------------

//: A jump of take-off velocity ``v`` ([vx, vy, vz], what the legs would give off firm ground) by
//: a walker of ``kg`` off a body of ``thing_kg`` held to the floor by friction ``mu`` (Infinity
//: for a thing held down), on a pad that gives ``give_m`` more under the push (0: rigid), the legs
//: pushing through ``push_m``. What the push is against decides what it gives:
//: { walker: [vx, vy, vz] (what they leave with), impulse: [x, y, z] (what is left to the body
//: along the ground once the floor's friction has taken its part over the push, N s: given it by
//: the ring, where it then slides to rest on that friction), down_ns (what went down into it),
//: back_ns, slid }.
export function pushOff({ kg, v, thing_kg, mu = 0.45, give_m = 0, push_m = 0.39 }) {
  const vh = Math.hypot(v[0], v[2]);
  // Up: the work the pad takes is lost to the jump (it gives back about a third).
  const lost = clamp(0.7 * give_m / Math.max(0.05, push_m), 0, 0.85), vy = v[1] * Math.sqrt(1 - lost);
  // Down on the body: the walker's weight for as long as they push, and the push itself.
  const down = kg * G * STAND.push_s + kg * vy;
  // Along: the floor's friction on the body is what the push is against; past it the body goes
  // the other way and the two share the rest.
  const need = kg * vh, hold = Number.isFinite(mu) ? mu * (thing_kg * G * STAND.push_s + down) : Infinity;
  let got = need, back = 0;
  if (need > hold && need > 0) { const slip = need - hold; back = slip * thing_kg / (thing_kg + kg); got = hold + back; }
  const s = vh > 1e-9 ? got / need : 0;
  const ux = vh > 1e-9 ? v[0] / vh : 0, uz = vh > 1e-9 ? v[2] / vh : 0;
  return { walker: [v[0] * s, vy, v[2] * s], impulse: [-ux * back || 0, 0, -uz * back || 0], down_ns: down, back_ns: back, slid: back > 1e-6, lost_share: lost };
}
