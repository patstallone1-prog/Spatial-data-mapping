// The rules every room's seating keeps, and the check that every room is held to: restaurants
// fitted by the city (restaurant-room.mjs), the stored rooms the interior engines fitted
// (src/smc/interiors), the courthouse (courthouse.mjs).
//
//   - Every chair starts facing its table: the middle of its seat's front edge (where a sitter's
//     knees are) is toward the table, within FACING_MAX_DEG. Chairs and tables stay separate
//     things that can be moved; this is only how they are first set out.
//   - No table and no chair has any part in a kitchen.
//   - At least one clear way (CLEAR_PATH_M wide) from the door to every table and to the counter.
//   - No more tables than the kind of place has room for (restaurant-room.mjs SERVICE_TIERS).
//
// Pure: plain numbers in, plain numbers out, for the page, the engines' runs and the tests.
//
// Conventions, as the walker's: (x, z) on the floor, ``yaw`` 0 looks along -z, PI/2 along -x.
// A box is {x, z, w, d, yaw}: its middle, its width along its own x, its depth along its own z,
// turned by yaw (three.js rotation.y).

//: A chair counts as facing its table when its front points within this of the table.
export const FACING_MAX_DEG = 60;
//: A chair is a chair of the table whose edge is within this of its seat's middle.
export const CHAIR_REACH_M = 1.25;
//: The clear way through a room: wide enough for one person and a tray (ADA's 36 in is 0.91 m).
export const CLEAR_PATH_M = 0.9;
//: A chair's seat when nothing else is known.
export const CHAIR_SIZE_M = { w: 0.45, d: 0.45 };

//: The way a chair (or a sitter) at ``yaw`` faces, as a unit vector on the floor.
export const facingOf = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
//: The middle of a chair's seat's front edge.
export function chairFront(chair) {
  const [fx, fz] = facingOf(chair.yaw), half = (chair.d ?? CHAIR_SIZE_M.d) / 2;
  return { x: chair.x + fx * half, z: chair.z + fz * half };
}
//: The four corners of a box, in order round it.
export function boxCorners(b) {
  const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), hw = b.w / 2, hd = b.d / 2;
  // rotation.y by yaw: local (u, v) -> (u cos + v sin, -u sin + v cos)
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [b.x + u * c + v * s, b.z - u * s + v * c]);
}
//: The nearest point of a box (its outline and inside) to (x, z).
export function nearestOnBox(b, x, z) {
  const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), dx = x - b.x, dz = z - b.z;
  const u = Math.max(-b.w / 2, Math.min(b.w / 2, dx * c - dz * s)), v = Math.max(-b.d / 2, Math.min(b.d / 2, dx * s + dz * c));
  return { x: b.x + u * c + v * s, z: b.z - u * s + v * c };
}
//: The table a chair belongs to: its own (``chair.table``, an index) or the nearest within reach.
export function tableOf(chair, tables) {
  if (Number.isInteger(chair.table) && tables[chair.table]) return tables[chair.table];
  let best = null, bestD = CHAIR_REACH_M;
  for (const t of tables) {
    const p = nearestOnBox(t, chair.x, chair.z), d = Math.hypot(p.x - chair.x, p.z - chair.z);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}
//: How far off its table a chair faces, in degrees (0: straight at it), or null with no table.
export function facingError(chair, tables) {
  const t = tableOf(chair, tables);
  if (!t) return null;
  const p = nearestOnBox(t, chair.x, chair.z);
  let dx = p.x - chair.x, dz = p.z - chair.z;
  // A chair already over its table's edge (pushed in): toward the table's middle.
  if (Math.hypot(dx, dz) < 0.05) { dx = t.x - chair.x; dz = t.z - chair.z; }
  const L = Math.hypot(dx, dz) || 1, [fx, fz] = facingOf(chair.yaw);
  return Math.acos(Math.max(-1, Math.min(1, (fx * dx + fz * dz) / L))) * 180 / Math.PI;
}
//: The chairs that do not face their table: [{chair, error}], and those with no table near.
export function chairsFacing(chairs, tables) {
  const backwards = [], alone = [];
  for (const chair of chairs) {
    const e = facingError(chair, tables);
    if (e === null) alone.push(chair);
    else if (e > FACING_MAX_DEG) backwards.push({ chair, error: Math.round(e) });
  }
  return { checked: chairs.length, backwards, alone };
}
//: The yaw a chair at (x, z) takes to face the nearest point of ``table``.
export function yawToward(x, z, table) {
  const p = nearestOnBox(table, x, z);
  let dx = p.x - x, dz = p.z - z;
  if (Math.hypot(dx, dz) < 0.05) { dx = table.x - x; dz = table.z - z; }
  return Math.atan2(-dx, -dz);
}
//: Every chair turned to face its table (a copy; chairs with no table near are left as they are).
export function faceTables(chairs, tables) {
  return chairs.map((chair) => { const t = tableOf(chair, tables); return t ? { ...chair, yaw: yawToward(chair.x, chair.z, t) } : chair; });
}

// ---- polygons ----
export function pointInPolygon(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-12) + xi) inside = !inside;
  }
  return inside;
}
function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
//: Whether any part of a box is inside a polygon (a kitchen): a corner in it, a polygon point in
//: the box, or their outlines crossing.
export function boxTouchesPolygon(b, ring) {
  const corners = boxCorners(b);
  if (corners.some(([x, z]) => pointInPolygon(x, z, ring))) return true;
  if (ring.some(([x, z]) => pointInPolygon(x, z, corners))) return true;
  for (let i = 0; i < 4; i++) for (let j = 0; j + 1 < ring.length; j++) if (segmentsCross(corners[i], corners[(i + 1) % 4], ring[j], ring[j + 1])) return true;
  return false;
}
//: The tables and chairs with any part in a kitchen: [{what, index}].
export function inKitchen({ tables = [], chairs = [], kitchens = [] }) {
  const out = [];
  tables.forEach((t, i) => { if (kitchens.some((k) => boxTouchesPolygon(t, k))) out.push({ what: "table", index: i }); });
  chairs.forEach((c, i) => { const b = { w: CHAIR_SIZE_M.w, d: CHAIR_SIZE_M.d, ...c }; if (kitchens.some((k) => boxTouchesPolygon(b, k))) out.push({ what: "chair", index: i }); });
  return out;
}

// ---- the clear way through ----
//: Which tables (and whether the counter) can be reached from the door along a way at least
//: CLEAR_PATH_M wide: a walk over a fine grid of the room's floor, every cell kept half the
//: width clear of the room's walls and of every table, chair and fixture. ``room``: {ring (the
//: floor's outline), door: {x, z}, tables, chairs, fixtures (boxes that are not tables), counter
//: (a box, or null)}. Returns {reached: [table indices], unreached: [...], counter: bool|null}.
export function clearWays({ ring, door, tables = [], chairs = [], fixtures = [], counter = null, cell = 0.1, width = CLEAR_PATH_M }) {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), z0 = Math.min(...zs), nx = Math.ceil((Math.max(...xs) - x0) / cell) + 1, nz = Math.ceil((Math.max(...zs) - z0) / cell) + 1;
  const r = width / 2, obstacles = [...tables, ...chairs.map((c) => ({ w: CHAIR_SIZE_M.w, d: CHAIR_SIZE_M.d, ...c })), ...fixtures, ...(counter ? [counter] : [])];
  const X = (i) => x0 + i * cell, Z = (j) => z0 + j * cell;
  const clampI = (v) => Math.max(0, Math.min(nx - 1, v)), clampJ = (v) => Math.max(0, Math.min(nz - 1, v));
  // Each cell: on the floor and at least half the way's width from every wall and every thing.
  const free = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (pointInPolygon(X(i), Z(j), ring)) free[i * nz + j] = 1;
  const closed = ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ? [...ring, ring[0]] : ring;
  for (let e = 0; e + 1 < closed.length; e++) {
    const [ax, az] = closed[e], [bx, bz] = closed[e + 1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
    for (let i = clampI(Math.floor((Math.min(ax, bx) - r - x0) / cell)); i <= clampI(Math.ceil((Math.max(ax, bx) + r - x0) / cell)); i++)
      for (let j = clampJ(Math.floor((Math.min(az, bz) - r - z0) / cell)); j <= clampJ(Math.ceil((Math.max(az, bz) + r - z0) / cell)); j++) {
        const x = X(i), z = Z(j), t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        if (Math.hypot(x - ax - ex * t, z - az - ez * t) < r) free[i * nz + j] = 0;
      }
  }
  const around = (b, pad, visit) => {
    const ext = Math.hypot(b.w, b.d) / 2 + pad;
    for (let i = clampI(Math.floor((b.x - ext - x0) / cell)); i <= clampI(Math.ceil((b.x + ext - x0) / cell)); i++)
      for (let j = clampJ(Math.floor((b.z - ext - z0) / cell)); j <= clampJ(Math.ceil((b.z + ext - z0) / cell)); j++) {
        const p = nearestOnBox(b, X(i), Z(j));
        if (Math.hypot(p.x - X(i), p.z - Z(j)) <= pad && visit(i * nz + j)) return true;
      }
    return false;
  };
  for (const b of obstacles) around(b, r - 1e-9, (k) => { free[k] = 0; return false; });
  // From the free cell nearest the door (a door is in a wall: the way starts just inside it).
  const seen = new Uint8Array(nx * nz), queue = [];
  let start = -1, startD = Infinity;
  for (let k = 0; k < free.length; k++) if (free[k]) {
    const d = Math.hypot(X(Math.floor(k / nz)) - door.x, Z(k % nz) - door.z);
    if (d < startD) { startD = d; start = k; }
  }
  const started = start >= 0 && startD <= r + 0.9;
  if (started) { seen[start] = 1; queue.push(start); }
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h], i = Math.floor(k / nz), j = k % nz;
    if (i + 1 < nx && free[k + nz] && !seen[k + nz]) { seen[k + nz] = 1; queue.push(k + nz); }
    if (i > 0 && free[k - nz] && !seen[k - nz]) { seen[k - nz] = 1; queue.push(k - nz); }
    if (j + 1 < nz && free[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; queue.push(k + 1); }
    if (j > 0 && free[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; queue.push(k - 1); }
  }
  // A thing is reached when a reached cell is within an arm's reach of its edge (the way's half
  // width and half a metre: standing beside it, or at a booth's open end).
  const reach = r + 0.5;
  const reachedBox = (b) => around(b, reach, (k) => seen[k] === 1);
  const reached = [], unreached = [];
  tables.forEach((t, i) => (reachedBox(t) ? reached : unreached).push(i));
  return { reached, unreached, counter: counter ? reachedBox(counter) : null, start: started };
}

//: The floor area (m²) of a polygon.
export function polygonArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; a += x0 * z1 - x1 * z0; }
  return Math.abs(a) / 2;
}

//: Every rule above, for one room: {chairs: chairsFacing, kitchen: inKitchen, ways: clearWays,
//: density: {tables, seats, area, maxTables, maxSeats, over}}. ``limits``: {table_m2, seat_m2}.
export function checkRoom(room, limits = null) {
  const out = { chairs: chairsFacing(room.chairs || [], room.tables || []), kitchen: inKitchen(room) };
  if (room.ring && room.door) out.ways = clearWays(room);
  if (limits && room.diningArea > 0) {
    const tables = (room.tables || []).length, seats = room.seats ?? (room.chairs || []).length;
    const maxTables = Math.floor(room.diningArea / limits.table_m2), maxSeats = Math.floor(room.diningArea / limits.seat_m2);
    out.density = { tables, seats, area: Math.round(room.diningArea * 10) / 10, maxTables, maxSeats, over: tables > Math.max(1, maxTables) || seats > Math.max(4, maxSeats) };
  }
  out.ok = !out.chairs.backwards.length && !out.kitchen.length && (!out.ways || (!out.ways.unreached.length && out.ways.counter !== false)) && !out.density?.over;
  return out;
}
