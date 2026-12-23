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
//:   no_way   rooms, but the wall is not cut for this door (nothing cuts it on the page either)
export function doorState({ atGrade, rooms, cut }) {
  return atGrade ? "at_grade" : !rooms ? "no_rooms" : cut ? "opens" : "no_way";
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
