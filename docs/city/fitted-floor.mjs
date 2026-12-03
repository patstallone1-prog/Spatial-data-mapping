// A shop's fitted interior made walkable for its other shoppers (shop-floor.mjs). Walked into, a
// shop is its building's own fitted interior (the inferred-interiors renderer, the trade's fixtures):
// not a room laid out by store-room.mjs, so there is no plan of its fixtures to walk round. What
// stands on its floor is read off the interior as drawn instead -- its walls, its shelves, its
// counters and furniture, every triangle of them between the ankle and the head -- and taken off a
// grid in the shop's frame (view.mjs shopFrame: x across from the front's middle, z in from the
// front). The shelves to walk to are where its stock is drawn; each till's customer stands on the
// side toward the door, its cashier behind it.
//
// Pure (tests/city_fitted_floor.test.mjs): the page reads the interior's triangles and boxes and
// hands them over in the frame's coordinates.

//: ``cell`` the grid's square (m); ``body_m`` how far from anything a body's middle keeps;
//: ``low_m``/``high_m`` the band above the floor a body takes up (a rug below it, a lamp above);
//: ``margin_m`` kept off the frame's own sides; ``tris_most`` the triangles read at most.
export const FITTED = { cell: 0.15, body_m: 0.24, low_m: 0.12, high_m: 1.85, margin_m: 0.25, tris_most: 600000 };

//: An empty grid over the frame's rectangle (``width`` across, ``depth`` in).
export function occupancy(width, depth, cell = FITTED.cell) {
  const nx = Math.max(1, Math.ceil(width / cell)), nz = Math.max(1, Math.ceil(depth / cell));
  return { width, depth, cell, nx, nz, x0: -width / 2, z0: 0, taken: new Uint8Array(nx * nz), marked: 0 };
}

const clampI = (O, i) => Math.max(0, Math.min(O.nx - 1, i));
const clampJ = (O, j) => Math.max(0, Math.min(O.nz - 1, j));

//: Every cell whose middle is within ``r`` of the segment a-b, taken.
export function takeSegment(O, ax, az, bx, bz, r = FITTED.body_m) {
  const lo = (v, o) => Math.floor((v - o) / O.cell);
  const i0 = lo(Math.min(ax, bx) - r, O.x0), i1 = lo(Math.max(ax, bx) + r, O.x0), j0 = lo(Math.min(az, bz) - r, O.z0), j1 = lo(Math.max(az, bz) + r, O.z0);
  if (i1 < 0 || j1 < 0 || i0 >= O.nx || j0 >= O.nz) return;
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, r2 = r * r;
  for (let j = clampJ(O, j0); j <= clampJ(O, j1); j += 1) {
    const cz = O.z0 + (j + 0.5) * O.cell;
    for (let i = clampI(O, i0); i <= clampI(O, i1); i += 1) {
      const k = j * O.nx + i;
      if (O.taken[k]) continue;
      const cx = O.x0 + (i + 0.5) * O.cell;
      const t = L2 > 1e-12 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / L2)) : 0;
      const px = ax + dx * t - cx, pz = az + dz * t - cz;
      if (px * px + pz * pz <= r2) { O.taken[k] = 1; O.marked += 1; }
    }
  }
}

//: A triangle's footprint (its three corners' x, z), taken: inside it, and ``r`` round its edges
//: (a wall's triangles stand on edge: their footprint is a line).
export function takeTriangle(O, ax, az, bx, bz, cx, cz, r = FITTED.body_m) {
  takeSegment(O, ax, az, bx, bz, r); takeSegment(O, bx, bz, cx, cz, r); takeSegment(O, cx, cz, ax, az, r);
  const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  if (Math.abs(area) < O.cell * O.cell * 0.5) return;
  const lo = (v, o) => Math.floor((v - o) / O.cell);
  const i0 = clampI(O, lo(Math.min(ax, bx, cx), O.x0)), i1 = clampI(O, lo(Math.max(ax, bx, cx), O.x0));
  const j0 = clampJ(O, lo(Math.min(az, bz, cz), O.z0)), j1 = clampJ(O, lo(Math.max(az, bz, cz), O.z0));
  const s = Math.sign(area);
  for (let j = j0; j <= j1; j += 1) {
    const pz = O.z0 + (j + 0.5) * O.cell;
    for (let i = i0; i <= i1; i += 1) {
      const k = j * O.nx + i;
      if (O.taken[k]) continue;
      const px = O.x0 + (i + 0.5) * O.cell;
      const e0 = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) * s, e1 = ((cx - bx) * (pz - bz) - (cz - bz) * (px - bx)) * s, e2 = ((ax - cx) * (pz - cz) - (az - cz) * (px - cx)) * s;
      if (e0 >= 0 && e1 >= 0 && e2 >= 0) { O.taken[k] = 1; O.marked += 1; }
    }
  }
}

//: A box standing on the floor (its corners' x, z in order round it), taken with ``r`` round it.
export function takeQuad(O, pts, r = FITTED.body_m) {
  takeTriangle(O, pts[0], pts[1], pts[2], pts[3], pts[4], pts[5], r);
  takeTriangle(O, pts[0], pts[1], pts[4], pts[5], pts[6], pts[7], r);
}

//: Whether a body's middle can be at (x, z): on the grid, off its sides, and nothing there.
export function freeAt(O, x, z) {
  const m = FITTED.margin_m;
  if (x < O.x0 + m || x > O.x0 + O.width - m || z < O.z0 + 0.12 || z > O.z0 + O.depth - m) return false;
  const i = Math.floor((x - O.x0) / O.cell), j = Math.floor((z - O.z0) / O.cell);
  if (i < 0 || j < 0 || i >= O.nx || j >= O.nz) return false;
  return !O.taken[j * O.nx + i];
}

//: The plan shop-floor.mjs walks (its NavGrid is made from ``canWalkFitted``): the frame's size,
//: the door's place across the front, and the grid. ``shelves`` filled in from the stock as it comes.
export function fittedPlan({ width, depth, doorX = 0, grocery = false, occ }) {
  return { width, depth, doorX, grocery, fixtures: [], shelves: [], occ, fitted: true };
}
export const canWalkFitted = (plan, x, z) => freeAt(plan.occ, x, z);

//: The shelves to walk up to, from where the stock is drawn: ``items`` [{key, x, z}] in the frame
//: (each ``key`` one stretch of shelf). Each: its middle, the way along it, how deep, and the side
//: a body can stand at (``yaw``: standing at x - sin(yaw) * k, z - cos(yaw) * k, facing yaw + PI,
//: as store-room.mjs's shelves are). ``free(x, z)``: the grid's.
export function shelvesOf(items, free) {
  const by = new Map();
  for (const it of items) { if (!by.has(it.key)) by.set(it.key, []); by.get(it.key).push(it); }
  const out = [];
  for (const [key, list] of by) {
    let mx = 0, mz = 0;
    for (const p of list) { mx += p.x; mz += p.z; }
    mx /= list.length; mz /= list.length;
    // The way along it (the items' spread), across it the way to stand.
    let sxx = 0, szz = 0, sxz = 0;
    for (const p of list) { const dx = p.x - mx, dz = p.z - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang), nx = -az, nz = ax;
    let across = 0, along = 0;
    for (const p of list) { const dx = p.x - mx, dz = p.z - mz; across = Math.max(across, Math.abs(dx * nx + dz * nz)); along = Math.max(along, Math.abs(dx * ax + dz * az)); }
    const deep = Math.max(0.35, Math.min(1.1, across * 2 + 0.3)), k = deep / 2 + 0.45;
    // The open side (or both: a gondola faced both ways -- the side toward the door, then the other).
    const sides = [[nx, nz], [-nx, -nz]].filter(([x, z]) => free(mx + x * k, mz + z * k)).sort((a, b) => (mz + a[1] * k) - (mz + b[1] * k));
    if (!sides.length) continue;
    const [fx, fz] = sides[0];
    out.push({ key, x: mx, z: mz, yaw: Math.atan2(-fx, -fz), deep, w: along * 2 + 0.3, section: "fitted" });
  }
  return out;
}

//: Where a till's customer stands and its cashier: the open place nearest it on the side toward
//: the door (``doorZ``), and the cashier opposite them across it.
export function tillPlaces(tx, tz, free, doorZ = 0) {
  let best = null, bs = Infinity;
  for (let r = 0.5; r <= 2.6; r += 0.15) {
    for (let a = 0; a < 32; a += 1) {
      const t = (a / 32) * Math.PI * 2, x = tx + Math.sin(t) * r, z = tz + Math.cos(t) * r;
      if (!free(x, z)) continue;
      const score = r + (z > tz && tz > doorZ ? 0.7 : 0);
      if (score < bs) { bs = score; best = { x, z }; }
    }
    if (best && r > bs) break;
  }
  if (!best) return null;
  const dx = best.x - tx, dz = best.z - tz, d = Math.hypot(dx, dz) || 1;
  return { shopper: best, cashier: { x: tx - (dx / d) * 0.75, z: tz - (dz / d) * 0.75 }, back: { x: dx / d, z: dz / d } };
}
