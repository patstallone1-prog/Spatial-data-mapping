// Every piece in a house stands on, hangs on or hangs from something that can hold it (docs/148).
//
// The interior engine plans with boxes: a lamp stands at the top of its nightstand's box. What is
// drawn is a model stretched to that box, and a model's own top is seldom the top of its box: a
// desk has a raised back, a sofa's seat is not where its box says, a coffee table is a tray with a
// rim. Standing at the box's top, things stood in the air over the wood. Here, once the models
// have come, each piece is set down on what is really drawn beneath it:
//
//   object, seat -- on a piece of furniture: its top is measured from its triangles (heightField)
//                   and the small thing is moved the least that gives it a flat place to stand,
//                   clear of what already stands there, with its middle over its own feet. Where
//                   the furniture has no such place, the thing is left out: nothing hangs in the air.
//   ceiling      -- a lamp's rose meets the ceiling of its own room (the engine hangs every lamp
//                   from 2.62 m, whatever the room's height); a pendant over a table keeps its
//                   height, on a longer cord.
//   wall         -- its back against the wall's drawn face (the engine allows an outside wall
//                   20 cm; the lining it is drawn with stands 8 cm in). The engine hangs pictures along a room's edge, and some edges are open (a
//                   kitchen into a living room): one with no wall behind it goes to the nearest
//                   bare stretch of real wall in its room, or is left out.
//   floor        -- on the floor of its room.
//
// Plain data in, plain data out, so the browser, the Unreal export and the tests do the same.

export const GROUND = {
  cell_m: 0.0125, cells_max: 96,
  // What counts as touching: within this of the highest point under the thing. A cushion sinks in.
  touch_m: 0.012, touch_soft_m: 0.09,
  // How far a thing may be moved to find its place, by steps of; a share of its feet inside the top.
  step_m: 0.05, clear_m: 0.01,
  // A thing's feet: the middle this share of its width and depth (a vase's foot, a lamp's base).
  foot: 0.7,
  // At least this share of its feet's cells must be on the surface.
  bearing: 0.35,
  // And what it touches must reach this share of its half width past its middle, every way.
  lean: 0.3,
  // A pendant: hung this far or more is a cord's length, kept; else the lamp goes up to the ceiling.
  pendant_m: 0.5, cord_max_m: 1.6,
  // A wall counts as behind a thing within this of its back; how far off its face a back hangs.
  wall_m: 0.26, back_m: 0.003,
  // The face of an outside wall, in from the footprint's edge: the shell's lining and a room's
  // paint on it (module 23: INTERIOR_WALL_INSET_M, twice ROOM_SKIN_INSET_M).
  outer_m: 0.088,
};
//: Roles that give (their top is cloth or foam): what lies on them sinks in and may lean.
const SOFT = new Set(["cushion", "teddy_bear"]);
//: Furniture nothing is stood on, whatever a plan says: it could not hold it.
export const CANNOT_HOLD = new Set(["ceiling_lamp", "floor_lamp", "table_lamp", "plant", "plant_small", "curtain", "towel", "mirror", "wall_art", "wall_clock", "clothes_rack", "coat_rack", "closet_rail", "umbrella_stand", "vase", "candle", "guitar", "globe", "shower"]);

//: The top of a piece of furniture as drawn: for each cell of its plan, the highest triangle over
//: it. ``triangles``: a flat list of points (x, y, z, ...) three to a triangle, in the piece's own
//: frame (its middle at x = z = 0, its foot at y = 0); ``size`` its box [w, h, d].
export function heightField(triangles, size) {
  const [w, , d] = size, cell = Math.max(GROUND.cell_m, Math.max(w, d) / GROUND.cells_max);
  const nx = Math.max(1, Math.ceil(w / cell)), nz = Math.max(1, Math.ceil(d / cell)), cx = w / nx, cz = d / nz;
  const y = new Float32Array(nx * nz).fill(-Infinity), T = triangles;
  for (let t = 0; t + 8 < T.length; t += 9) {
    const ax = T[t], ay = T[t + 1], az = T[t + 2], bx = T[t + 3], by = T[t + 4], bz = T[t + 5], px = T[t + 6], py = T[t + 7], pz = T[t + 8];
    const den = (bz - pz) * (ax - px) + (px - bx) * (az - pz);
    if (Math.abs(den) < 1e-12) continue;   // (upright: it has no top)
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, px) + w / 2) / cx - 0.5)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, px) + w / 2) / cx - 0.5));
    const k0 = Math.max(0, Math.ceil((Math.min(az, bz, pz) + d / 2) / cz - 0.5)), k1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, pz) + d / 2) / cz - 0.5));
    for (let k = k0; k <= k1; k += 1) {
      const z = (k + 0.5) * cz - d / 2;
      for (let i = i0; i <= i1; i += 1) {
        const x = (i + 0.5) * cx - w / 2;
        const u = ((bz - pz) * (x - px) + (px - bx) * (z - pz)) / den, v = ((pz - az) * (x - px) + (ax - px) * (z - pz)) / den;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        const h = u * ay + v * by + (1 - u - v) * py;
        if (h > y[k * nx + i]) y[k * nx + i] = h;
      }
    }
  }
  return { nx, nz, cx, cz, w, d, y };
}

const DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

//: How a thing would stand with its middle at (x, z) on ``field``: { y, bearing } or null where it
//: would not (off the edge, over a gap, tipping, on what is already there). ``foot`` its feet
//: [half width, half depth], ``turn`` its turn in the field's frame (rad); ``taken`` cells in use.
export function standsAt(field, x, z, foot, turn, { taken = null, touch = GROUND.touch_m, soft = false } = {}) {
  const F = field, c = Math.cos(turn), s = Math.sin(turn), [hw, hd] = foot;
  if (Math.abs(x) > F.w / 2 || Math.abs(z) > F.d / 2) return null;
  const rx = Math.abs(c) * hw + Math.abs(s) * hd, rz = Math.abs(s) * hw + Math.abs(c) * hd;
  const i0 = Math.floor((x - rx + F.w / 2) / F.cx), i1 = Math.floor((x + rx + F.w / 2) / F.cx), k0 = Math.floor((z - rz + F.d / 2) / F.cz), k1 = Math.floor((z + rz + F.d / 2) / F.cz);
  const hs = [], at = [];
  let cells = 0;
  for (let k = k0; k <= k1; k += 1) for (let i = i0; i <= i1; i += 1) {
    const px = (i + 0.5) * F.cx - F.w / 2 - x, pz = (k + 0.5) * F.cz - F.d / 2 - z;
    const u = px * c + pz * s, v = -px * s + pz * c;
    if ((Math.abs(u) > hw || Math.abs(v) > hd) && !(i === Math.floor((x + F.w / 2) / F.cx) && k === Math.floor((z + F.d / 2) / F.cz))) continue;
    cells += 1;
    if (i < 0 || k < 0 || i >= F.nx || k >= F.nz) continue;
    if (taken && taken[k * F.nx + i]) return null;
    const h = F.y[k * F.nx + i];
    if (h > -Infinity) { hs.push(h); at.push(px, pz); }
  }
  if (!hs.length) return null;
  // Hard: on the highest point under it. Soft: sunk in to about the middle of what is under it.
  const top = soft ? [...hs].sort((a, b) => a - b)[Math.floor(hs.length * 0.6)] : Math.max(...hs);
  if (soft && Math.max(...hs) - top > touch * 2) return null;   // (half up on an arm or a back)
  const reach = DIRS.map(() => -Infinity);
  let on = 0;
  for (let n = 0; n < hs.length; n += 1) {
    if (Math.abs(hs[n] - top) > touch) continue;
    on += 1;
    for (let a = 0; a < 8; a += 1) reach[a] = Math.max(reach[a], at[n * 2] * DIRS[a][0] + at[n * 2 + 1] * DIRS[a][1]);
  }
  // Its middle is inside what it touches: every way you lean there is something under it.
  // (Measured to the cells' middles: half a cell short. A cushion may lie over an edge a little.)
  const slack = Math.min(hw, hd) * (soft ? 0 : GROUND.lean) - Math.max(F.cx, F.cz) * 0.75;
  if (on / cells < GROUND.bearing || reach.some((r) => r < slack)) return null;
  return { y: top, bearing: on / cells };
}

//: The nearest place to (x, z) where a thing stands: { x, z, y, moved_m } or null. ``want`` the
//: height it was planned at (a seat has a back and arms higher up: the level nearest the plan's).
export function findPlace(field, x, z, foot, turn, opt = {}) {
  let best = null;
  const reach = Math.hypot(field.w, field.d), step = GROUND.step_m;
  for (let r = 0; r <= Math.ceil(reach / step); r += 1) {
    const d = r * step;
    if (best && d >= best.cost) break;
    const n = r === 0 ? 1 : Math.max(8, Math.round(2 * Math.PI * r));
    for (let a = 0; a < n; a += 1) {
      const px = x + (r ? Math.cos((a * 2 * Math.PI) / n) * d : 0), pz = z + (r ? Math.sin((a * 2 * Math.PI) / n) * d : 0);
      const got = standsAt(field, px, pz, foot, turn, opt);
      if (!got) continue;
      const cost = d + (opt.want === undefined ? 0 : Math.abs(got.y - opt.want) * (opt.soft ? 1.5 : 0.25));
      if (!best || cost < best.cost - 1e-9) best = { x: px, z: pz, y: got.y, moved_m: d, cost };
    }
  }
  return best;
}

function take(field, taken, x, z, foot, turn) {
  const c = Math.cos(turn), s = Math.sin(turn), hw = foot[0] + GROUND.clear_m, hd = foot[1] + GROUND.clear_m;
  for (let k = 0; k < field.nz; k += 1) for (let i = 0; i < field.nx; i += 1) {
    const px = (i + 0.5) * field.cx - field.w / 2 - x, pz = (k + 0.5) * field.cz - field.d / 2 - z;
    if (Math.abs(px * c + pz * s) <= hw && Math.abs(-px * s + pz * c) <= hd) taken[k * field.nx + i] = 1;
  }
}

const rad = (deg) => (deg * Math.PI) / 180;
//: Where every piece of a storey goes, worked out from what is drawn: a list of
//: { id, at: [x, y, z] } to move, { id, drop: true, why } to leave out, { id, cord_m } to hang on a
//: cord. ``trianglesOf(id)`` a piece's own triangles (null: not drawn, its box stands for it).
//: ``windows`` the house's (envelope.windows: { edge, u, w, v, h }); ``outer_m`` GROUND's, where the
//: outside walls are drawn otherwise.
export function* groundStorey(floor, trianglesOf, { windows = [], outer_m = GROUND.outer_m } = {}) {
  const faces = wallFaces(floor, windows, outer_m);
  const objects = floor.objects || [], byId = new Map(objects.map((o) => [o.id, o]));
  const ceiling = floor.elevation_m + floor.height_m - 0.15;
  const at = new Map(objects.map((o) => [o.id, [...o.position_m]])), gone = new Set();
  const held = new Map(), hung = [], loose = [];
  for (const o of objects) {
    const kind = o.support?.kind;
    if (kind === "ceiling") {
      const [w, h] = o.size_m, gap = ceiling - (o.position_m[1] + h);
      if (Math.abs(gap) < 0.005) continue;
      if (h >= GROUND.pendant_m && gap > 0 && gap <= GROUND.cord_max_m) yield { id: o.id, cord_m: gap, w };
      else yield { id: o.id, at: [o.position_m[0], ceiling - h, o.position_m[2]] };
    } else if (kind === "wall") {
      const to = againstWall(faces, o);
      if (!to) { loose.push(o); continue; }
      hung.push({ ...o, position_m: to });
      if (Math.hypot(to[0] - o.position_m[0], to[2] - o.position_m[2]) > 0.002) yield { id: o.id, at: to };
    } else if (kind === "object" || kind === "seat") {
      if (!held.has(o.support.id)) held.set(o.support.id, []);
      held.get(o.support.id).push(o);
    }
  }
  for (const o of loose) {
    const to = rehang(floor, o, hung, faces);
    if (!to) { gone.add(o.id); yield { id: o.id, drop: true, why: "no wall to hang it on" }; continue; }
    hung.push({ ...o, position_m: to.at, rotation_deg: to.rotation_deg });
    yield { id: o.id, at: to.at, rotation_deg: to.rotation_deg, moved_m: Math.hypot(to.at[0] - o.position_m[0], to.at[2] - o.position_m[2]) };
  }
  // Each piece of furniture before what stands on it (a mug on a book on a table).
  const done = new Set(), order = [];
  const visit = (id, depth = 0) => { if (done.has(id) || depth > 6) return; done.add(id); const o = byId.get(id); if (o && held.has(o.support?.id) && byId.has(o.support.id)) visit(o.support.id, depth + 1); order.push(id); };
  for (const id of held.keys()) visit(id);
  for (const id of order) {
    const S = byId.get(id), things = held.get(id);
    if (!things) continue;
    if (!S || gone.has(id) || CANNOT_HOLD.has(S.role)) {
      for (const o of things) { gone.add(o.id); yield { id: o.id, drop: true, why: S ? `${S.role} cannot hold it` : "nothing under it" }; }
      continue;
    }
    // (Not drawn as a model: its box's own top.)
    const tri = trianglesOf(id), [sw, sh, sd] = S.size_m, X = sw / 2, Z = sd / 2;
    const flat = heightField(tri?.length ? tri : [-X, sh, -Z, X, sh, -Z, X, sh, Z, -X, sh, -Z, X, sh, Z, -X, sh, Z], S.size_m);
    const taken = new Uint8Array(flat.nx * flat.nz), sp = at.get(id), a = rad(S.rotation_deg || 0), c = Math.cos(a), s = Math.sin(a);
    // (The biggest first: a television has fewer places it can stand than a mug.)
    for (const o of [...things].sort((p, q) => q.size_m[0] * q.size_m[2] - p.size_m[0] * p.size_m[2] || (p.id < q.id ? -1 : 1))) {
      const soft = SOFT.has(o.role), dx = o.position_m[0] - S.position_m[0], dz = o.position_m[2] - S.position_m[2];
      const x = dx * c + dz * s, z = -dx * s + dz * c, turn = rad((o.rotation_deg || 0) - (S.rotation_deg || 0));
      const foot = [Math.max(0.01, (o.size_m[0] * GROUND.foot) / 2), Math.max(0.01, (o.size_m[2] * GROUND.foot) / 2)];
      const got = findPlace(flat, x, z, foot, turn, { taken, soft, touch: soft ? GROUND.touch_soft_m : GROUND.touch_m, want: o.position_m[1] - S.position_m[1] });
      if (!got) { gone.add(o.id); yield { id: o.id, drop: true, why: `no flat place on the ${S.role}` }; continue; }
      if (!soft) take(flat, taken, got.x, got.z, foot, turn);
      const to = [sp[0] + got.x * c - got.z * s, sp[1] + got.y, sp[2] + got.x * s + got.z * c];
      at.set(o.id, to);
      if (Math.hypot(to[0] - o.position_m[0], to[1] - o.position_m[1], to[2] - o.position_m[2]) > 0.002) yield { id: o.id, at: to, moved_m: got.moved_m };
    }
    yield null;   // (a good place to stop for this frame)
  }
}

//: Every face a thing can hang on: { a, b, off, h, holes }: a line, how far off it the face is
//: (either side of an inner wall; the inside of an outside one), and the windows in it.
export function wallFaces(floor, windows = [], outer_m = GROUND.outer_m) {
  const out = [];
  for (const w of floor.walls || []) {
    const l = w.segment?.coordinates || [];
    for (let i = 0; i + 1 < l.length; i += 1) out.push({ a: l[i], b: l[i + 1], off: (w.thickness_m || 0.1) / 2, h: w.height_m || 2.4, holes: [] });
  }
  const ring = floor.footprint?.coordinates?.[0] || [];
  for (let i = 0; i + 1 < ring.length; i += 1) out.push({ a: ring[i], b: ring[i + 1], off: outer_m, h: floor.height_m, outer: true,
    holes: windows.filter((o) => o.edge === i).map((o) => [o.u, o.v, o.u + o.w, o.v + o.h]) });
  return out;
}
function awayFrom(px, pz, p, q) {
  const dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((px - p[0]) * dx + (pz - p[1]) * dz) / L2));
  return Math.hypot(px - p[0] - dx * k, pz - p[1] - dz * k);
}
//: Where a hung thing's middle is with its back on the face behind it, or null: no wall there.
//: (It looks along (-sin a, cos a); its back is the other way.)
export function againstWall(faces, o) {
  const a = rad(o.rotation_deg || 0), fx = -Math.sin(a), fz = Math.cos(a), [x, y, z] = o.position_m, half = (o.size_m[2] || 0) / 2;
  let best = null;
  for (const W of faces) {
    const dx = W.b[0] - W.a[0], dz = W.b[1] - W.a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
    if (Math.abs(fx * nx + fz * nz) < 0.96) continue;
    const u = ((x - W.a[0]) * dx + (z - W.a[1]) * dz) / L, d = Math.abs((x - W.a[0]) * nx + (z - W.a[1]) * nz);
    if (u < 0 || u > L) continue;
    const gap = d - W.off - half;
    // (The wall is behind it, not before it.)
    if (((x - W.a[0]) * nx + (z - W.a[1]) * nz) * (fx * nx + fz * nz) < 0) continue;
    if (gap < -0.1 || gap > GROUND.wall_m || (best && Math.abs(gap) >= Math.abs(best.gap))) continue;
    best = { gap };
  }
  return best && [x - fx * (best.gap - GROUND.back_m), y, z - fz * (best.gap - GROUND.back_m)];
}
//: The nearest bare stretch of a wall of a hung thing's own room: { at, rotation_deg } or
//: null. Clear of doors and windows, of what already hangs there and of tall furniture standing against it.
export function rehang(floor, o, hung = [], faces = wallFaces(floor)) {
  const room = (floor.rooms || []).find((r) => r.id === o.room_id), ring = room?.polygon?.coordinates?.[0];
  if (!ring) return null;
  const [w, h, d] = o.size_m, [x0, y0, z0] = o.position_m, y = y0;
  const inRoom = (x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const doors = (floor.openings || []).map((p) => p.segment?.coordinates).filter((c) => c?.length > 1);
  const inWay = [...hung, ...(floor.objects || []).filter((q) => q !== o && q.support?.kind !== "wall" && q.support?.kind !== "ceiling" && q.support?.kind !== "floor_cover")]
    .filter((q) => q.position_m[1] < y + h + 0.03 && q.position_m[1] + q.size_m[1] > y - 0.03);
  let best = null;
  for (const W of faces) {
    const dx = W.b[0] - W.a[0], dz = W.b[1] - W.a[1], L = Math.hypot(dx, dz);
    if (L < w + 0.2 || W.h < y + h - floor.elevation_m) continue;
    const ux = dx / L, uz = dz / L, n = Math.floor((L - w - 0.2) / 0.15);
    for (const side of [1, -1]) {
      const nx = -uz * side, nz = ux * side, off = W.off + d / 2 + GROUND.back_m;
      for (let i = 0; i <= n; i += 1) {
        const u = w / 2 + 0.1 + (n ? (i * (L - w - 0.2)) / n : (L - w - 0.2) / 2), x = W.a[0] + ux * u + nx * off, z = W.a[1] + uz * u + nz * off;
        const far = Math.hypot(x - x0, z - z0);
        if (best && far >= best.far) continue;
        if (W.holes.some(([u0, v0, u1, v1]) => u + w / 2 + 0.08 > u0 && u - w / 2 - 0.08 < u1 && y + h > v0 - 0.05 && y < v1 + 0.05)) continue;
        // (Its whole width in the room, a hand's breadth out from the wall.)
        const ends = [-w / 2, 0, w / 2].map((e) => [x + ux * e + nx * 0.18, z + uz * e + nz * 0.18]);
        if (!ends.every(([a, b]) => inRoom(a, b))) continue;
        if (doors.some((c) => awayFrom((c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2, [x - ux * w / 2, z - uz * w / 2], [x + ux * w / 2, z + uz * w / 2]) < Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 2 + 0.12)) continue;
        if (inWay.some((q) => Math.hypot(q.position_m[0] - x, q.position_m[2] - z) < w / 2 + Math.max(q.size_m[0], q.size_m[2]) / 2 + 0.05)) continue;
        best = { far, at: [x, y, z], rotation_deg: (Math.atan2(-nx, nz) * 180) / Math.PI };
      }
    }
  }
  return best;
}
