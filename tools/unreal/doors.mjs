// The street doors, for Unreal (docs/147-unreal-parity.md, "Going indoors").
//
// The page hangs every door's leaf on a hinge (module 24 showDoor) and turns it into the house when
// it is opened. In the tiles the leaf was merged with every other one of its wood, so in Unreal a
// door was a piece of wall. Here each leaf goes out by itself, in its own frame -- its hinge at the
// origin, x along the leaf, y up -- and the tile's doors file (doors/tile_x_z.json) says where each
// is hung, which way it swings, and whether there are rooms behind it.
//
// Nothing here knows three.js or the page: positions are arrays, doors and buildings plain objects.

//: A leaf's own width in its file (m): a made door is one of a few kinds in a few finishes, at any
//: width, so it is one file a kind and finish, and each door says how wide it is.
export const LEAF_W_M = 1;
//: How far a leaf opens and how fast (docs/city/through-door.mjs, module 24): degrees, and a second.
export const SWING = { open_deg: 85.5, per_s: 200 };

//: Which way a leaf turns to go into the house, as Unreal counts its yaw (x east, y south, so x
//: towards z is positive): +1 or -1. ``u`` along the leaf from its hinge, ``n`` into the house.
export function swingSign(u, n) { return u[0] * n[1] - u[1] * n[0] >= 0 ? 1 : -1; }
//: A leaf's yaw, shut, in Unreal's degrees.
export function leafYaw(u) { return Math.atan2(u[1], u[0]) * 180 / Math.PI; }

//: World metres (x, y, z) into a leaf's own frame, as a column-major 4x4 (three's order): hinge
//: ``at`` [x, y, z], ``u`` [ux, uz] along it, divided by ``wide`` along the leaf.
export function intoLeaf(at, u, wide = 1) {
  const [ux, uz] = u, k = 1 / wide;
  return [ux * k, 0, -uz, 0, 0, 1, 0, 0, uz * k, 0, ux, 0,
    -(at[0] * ux + at[2] * uz) * k, -at[1], at[0] * uz - at[2] * ux, 1];
}

//: The key of a made door's leaf: its kind and finish (module 24 woodenDoorLeaf).
export function woodKey(data) {
  return data?.kind && Number.isFinite(data.finish) ? `wood_${data.kind}_${data.finish.toString(16).padStart(6, "0")}` : null;
}

//: The drawn leaves of a designed shop front that are ``door``'s (module 24 frontLeafOf: the one
//: hung nearest the door's middle, facing the street as it does), and its other half where it has
//: two. ``fronts``: [{x, y, z, leaves: userData.doorLeaves}]. Each with its hinge in world metres.
export function frontLeaves(door, fronts, near = 2.5) {
  let best = near, found = null;
  for (const front of fronts) for (const leaf of front.leaves) {
    if (leaf.out[0] * door.nx + leaf.out[1] * door.nz > -0.9) continue;
    const x = front.x + leaf.hinge[0], z = front.z + leaf.hinge[2];
    if (Math.abs((x - door.cx) * door.nx + (z - door.cz) * door.nz) > 1.5) continue;
    const middle = (x + leaf.along[0] * leaf.w / 2 - door.cx) * door.ux + (z + leaf.along[1] * leaf.w / 2 - door.cz) * door.uz;
    if (Math.abs(middle) < best - 0.01) { best = Math.abs(middle); found = { front, leaf }; }
  }
  if (!found) return [];
  const { front, leaf } = found;
  const same = leaf.leaves === 2 ? front.leaves.filter((l) => l.centre === leaf.centre && l.hinge[1] === leaf.hinge[1]
    && Math.hypot(l.hinge[0] - leaf.hinge[0], l.hinge[2] - leaf.hinge[2]) < leaf.width + 0.05) : [leaf];
  return same.map((l) => ({ leaf: l, at: [front.x + l.hinge[0], front.y + l.hinge[1], front.z + l.hinge[2]] }));
}

//: What there is to say of a door, and whether it opens (the page's own answers, operateNearestDoor):
//:   opens    there are rooms behind it, and a way cut through the wall
//:   no_rooms the page has no rooms for the building: "Locked: nobody is in"
//:   at_grade the door at the pavement of a house whose floor is a storey up: "No house interior"
//:   shell    an hotel or an office: its room is there to be seen through the glass, and nobody is let in
//:   no_way   rooms, but the wall is not cut for this door (nothing cuts it on the page either)
export function doorState({ atGrade, rooms, cut, shell = false }) {
  return atGrade ? "at_grade" : shell ? "shell" : !rooms ? "no_rooms" : cut ? "opens" : "no_way";
}

const r3 = (v) => Math.round(v * 1000) / 1000;
//: One door for the tile's doors file. ``leaves``: [{key, at: [x, y, z], u: [ux, uz], w, sliding}].
export function doorRow({ id, building, kind, state, door, floorY, leaves }) {
  const n = [door.nx, door.nz], mid = leaves.reduce((m, l) => [m[0] + (l.at[0] + l.u[0] * l.w / 2) / leaves.length, m[1] + (l.at[2] + l.u[1] * l.w / 2) / leaves.length], [0, 0]);
  return {
    id, building: String(building), kind, state,
    at: [r3(mid[0]), r3(leaves[0].at[1]), r3(mid[1])], into: n.map(r3), width: r3(leaves.reduce((w, l) => w + l.w, 0)),
    floor: r3(floorY),
    leaves: leaves.map((l) => ({ leaf: l.key, at: l.at.map(r3), yaw: Math.round(leafYaw(l.u) * 100) / 100, swing: swingSign(l.u, n),
      width: r3(l.w), scale: r3(l.scale ?? 1), ...(l.sliding ? { sliding: true } : {}) })),
  };
}

//: The triangles of a merged front that are not a leaf's: ``parts`` [[mesh, first vertex, count]],
//: ``drawn`` its triangles' vertices in order. Returns {leaf, rest}: lists of first corners.
export function splitLeaf(ranges, corners) {
  const within = (v) => ranges.some(([from, n]) => v >= from && v < from + n);
  const leaf = [], rest = [];
  for (let t = 0; t + 2 < corners.length; t += 3) (within(corners[t]) && within(corners[t + 1]) && within(corners[t + 2]) ? leaf : rest).push(t);
  return { leaf, rest };
}

//: Which pieces of a building's rooms stand in a walker's way and hold them up: the floors, walls,
//: stairs, guards and ceilings -- all but the furniture (so no chair can shut anyone in), the
//: woodwork laid on the walls, the rugs, and the lamps. ``surface``: what the piece is called
//: (its own name or the nearest one over it), ``glows``: it is a lamp's fitting.
const NOT_STRUCTURE = /^(furnishing:|room_trim|interior_window_reveal|interior_wall_paint|canonical_window|glass|window|interior_lamp|detailed_door)/;
export function holdsYou(surface, glows = false) { return !glows && !NOT_STRUCTURE.test(String(surface || "")); }

//: The walls a street door goes through (a shop's own front is cut round its door, but the building's
//: wall behind it was left whole: a sheet of wall 3 cm behind every shop door).
export const WALL = /^(building|house_shell)$/;
//: A wall's triangles with a doorway cut out of them. ``data``: the vertices one after another,
//: ``stride`` numbers each (x, y, z first), three a triangle. ``door``: {at: [x, y, z] the middle of
//: its sill, into: [nx, nz], width, height}. Returns the same, or null where nothing was in the way.
export function cutDoorway(data, stride, { at, into, width, height }, { thick = 0.3 } = {}) {
  const [nx, nz] = into, half = width / 2, v0 = -half, v1 = half, y0 = 0.005, y1 = height;
  const local = (p) => { const x = p[0] - at[0], z = p[2] - at[2]; return [x * nx + z * nz, p[1] - at[1], z * nx - x * nz]; };
  const clip = (poly, axis, line, keepUnder) => {
    const out = [], over = (p) => (local(p)[axis] - line) * (keepUnder ? 1 : -1);
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = over(a), db = over(b);
      if (da <= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push(a.map((v, k) => v + (b[k] - v) * t)); }
    }
    return out;
  };
  const out = [], put = (poly) => { for (let i = 1; i + 1 < poly.length; i += 1) out.push(...poly[0], ...poly[i], ...poly[i + 1]); };
  let cut = false;
  for (let t = 0; t + 3 * stride <= data.length; t += 3 * stride) {
    const tri = [0, 1, 2].map((k) => Array.from(data.subarray ? data.subarray(t + k * stride, t + (k + 1) * stride) : data.slice(t + k * stride, t + (k + 1) * stride)));
    const L = tri.map(local), lo = [0, 1, 2].map((k) => Math.min(...L.map((q) => q[k]))), hi = [0, 1, 2].map((k) => Math.max(...L.map((q) => q[k])));
    const e = [0, 1, 2].map((k) => L[1][k] - L[0][k]), f = [0, 1, 2].map((k) => L[2][k] - L[0][k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], size = Math.hypot(...n) || 1;
    // (Along the front and at it: not the wall round the corner, nor one a room further in.)
    if (lo[0] < -thick || hi[0] > thick || Math.abs(n[0]) / size < 0.7 || hi[2] <= v0 + 1e-4 || lo[2] >= v1 - 1e-4 || hi[1] <= y0 + 1e-4 || lo[1] >= y1 - 1e-4) { out.push(...tri.flat()); continue; }
    cut = true;
    put(clip(tri, 2, v0, true)); put(clip(tri, 2, v1, false));
    const mid = clip(clip(tri, 2, v0, false), 2, v1, true);
    put(clip(mid, 1, y0, true)); put(clip(mid, 1, y1, false));
  }
  return cut ? out : null;
}

//: An opening through a room's wall behind a street door (m): its width and height, and how far before the door (a
//: room's wall may run through its porch) and behind it one is looked for.
export const INNER_WAY = { width: 0.84, height: 2.05, before: 0.8, deep: 1.5, thick: 0.16, casing: 0.06 };
/**
 * The plain walls that stand across a street door's way in, as doorways for cutDoorway: the rooms were laid out not knowing
 * where the front door is, and one house in eleven had a wall there and could not be gone into. ``tris``: the rooms'
 * structure, nine numbers a triangle; ``door``: {x, y, z, nx, nz}. Empty where nothing is in the way, or something no
 * doorway goes through: a stair, a wall end on.
 */
export function waysIn(tris, { x, y, z, nx, nz }, W = INNER_WAY) {
  // (What a walker down the middle of it would touch: a wall that leaves the way open stays as it is.)
  const half = 0.26, box = [[-W.before, W.deep], [0.25, 1.9], [-half, half]], at = [];
  for (let t = 0; t + 9 <= tris.length; t += 9) {
    let poly = [0, 3, 6].map((k) => { const a = tris[t + k] - x, b = tris[t + k + 2] - z; return [a * nx + b * nz, tris[t + k + 1] - y, b * nx - a * nz]; });
    const e = [0, 1, 2].map((k) => poly[1][k] - poly[0][k]), f = [0, 1, 2].map((k) => poly[2][k] - poly[0][k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], size = Math.hypot(...n);
    if (size < 1e-9) continue;
    for (const [axis, ends] of box.entries()) for (const [line, way] of [[ends[0], 1], [ends[1], -1]]) {
      const next = [], over = (p) => (p[axis] - line) * way;
      for (let i = 0; i < poly.length; i += 1) { const a = poly[i], b = poly[(i + 1) % poly.length], da = over(a), db = over(b); if (da >= 0) next.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) next.push(a.map((v, k) => v + (b[k] - v) * da / (da - db))); }
      poly = next;
    }
    const wide = (k) => (poly.length ? Math.max(...poly.map((p) => p[k])) - Math.min(...poly.map((p) => p[k])) : 0);
    if (poly.length < 3 || Math.max(wide(0), wide(1), wide(2)) < 0.03) continue;
    // (Only what faces the door, or the wall's own thickness, is a wall one can cut through.)
    if (Math.abs(n[0]) / size < 0.7) { if (wide(0) > W.thick) return []; continue; }
    at.push(poly.reduce((a, p) => a + p[0], 0) / poly.length);
  }
  const walls = [];
  for (const d of at.sort((a, b) => a - b)) { const last = walls.at(-1); if (last && d - last[0] <= W.thick) last[1] = d; else walls.push([d, d]); }
  // (More than two behind one another are a stair's risers.)
  if (walls.length > 2) return [];
  return walls.map(([a, b]) => ({ at: [x + nx * (a + b) / 2, y, z + nz * (a + b) / 2], into: [nx, nz], width: W.width, height: W.height, deep: b - a }));
}
