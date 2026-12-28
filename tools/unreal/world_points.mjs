// What the page knows about places, beyond their surfaces, for Unreal: where its street lamps
// shine, where each tree stands, where a person can sit or wait, and the lanes people and cars
// move along. The exporter writes these per tile (extras/tile_<ix>_<iz>.json) and once for the
// world (lanes.json). Nothing is invented: every point is one the page itself draws or routes.

import { archetypeOf } from "./ground_layers.mjs";

/** Interactions that make a catalogued thing a place an NPC goes to and uses (Smart Objects). */
export const SPOT_INTERACTIONS = ["sit", "shelter", "wait", "use", "play"];   // not "read": a sign post is no place to go
/** Families that are never spots, even if they list such an interaction (ground, buildings...). */
const NOT_SPOTS = /^(ground|building|vehicle|interior|vegetation|geology|barrier)\./;
/** A lamp's light: the page's glow is for a sodium-white cobra head (~ 8000 lm LED). */
export const LAMP_LUMENS = 8000;

/** The catalogue interactions that make a surface a spot, or null. */
export function spotFor(surface, catalogue) {
  const archetype = archetypeOf(surface, catalogue);
  if (!archetype || NOT_SPOTS.test(archetype)) return null;
  const uses = (catalogue.archetypes[archetype]?.interactions || []).filter((i) => SPOT_INTERACTIONS.includes(i));
  return uses.length ? { archetype, uses } : null;
}

/** Yaw (degrees, about up) and scale of a world matrix given as a column-major array of 16. */
export function yawScale(e) {
  const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
  // glTF/three: y up; the matrix's x axis projected on the ground plane gives the heading.
  const yaw = Math.atan2(-e[2], e[0]) * 180 / Math.PI;
  return { yaw: +yaw.toFixed(2), sx: +sx.toFixed(4), sy: +sy.toFixed(4), sz: +sz.toFixed(4) };
}

/** A tree from one instance: base (x, y, z), heading, height and crown radius in metres. */
export function treeRecord(e, bbox, kind) {
  const { yaw, sx, sy, sz } = yawScale(e);
  const height = (bbox.max.y - bbox.min.y) * sy;
  const radius = Math.max(bbox.max.x - bbox.min.x, bbox.max.z - bbox.min.z) / 2 * Math.max(sx, sz);
  return [+e[12].toFixed(2), +(e[13] + bbox.min.y * sy).toFixed(3), +e[14].toFixed(2), yaw, +height.toFixed(2), +radius.toFixed(2), kind];
}

//: A place as a key, to a centimetre.
export const placeKey = (x, z) => `${(+x).toFixed(2)}:${(+z).toFixed(2)}`;
//: What a map keyed so holds at a place, or a centimetre beside it (a place read back from a matrix has been rounded once already).
export function heldAt(map, x, z) {
  const here = map.get(placeKey(x, z));
  if (here) return here;
  for (const dx of [0, -0.01, 0.01]) for (const dz of [0, -0.01, 0.01]) { const near = map.get(placeKey(x + dx, z + dz)); if (near) return near; }
  return null;
}
//: What a tree's Quixel form is chosen by (docs/megascans-trees.mjs kindFor, formFor, tintOf): the survey's own fields, and
//: ``clear_m``, the widest crown radius, to a quarter of a metre, that stands clear of the houses there (null: not asked).
export const TREE_FIELDS = ["id", "p", "species", "v", "d", "h", "crown_m", "walk_m", "plot"];
export function treeFacts(tree, clear = null) {
  const out = Object.fromEntries(TREE_FIELDS.filter((k) => tree[k] !== undefined && tree[k] !== null).map((k) => [k, tree[k]]));
  if (clear) { let r = 0; while (r < 12 && clear(r + 0.25)) r += 0.25; out.clear_m = r; }
  return out;
}

/** Lanes from the page's ways, in its local frame (x east, z south, metres). Vehicle lanes are
 *  streets (both directions unless one-way; lanes from the road's width), pedestrian lanes are
 *  sidewalks, paths and crossings, cycle lanes cycleways. Heights are found in Unreal by
 *  tracing down to the imported ground. */
export function lanesFromWays(ways, frame) {
  const toLocal = ([lon, lat]) => [+((lon - frame.mid_lon) * frame.metres_per_lon).toFixed(2),
                                   +(-(lat - frame.mid_lat) * frame.metres_per_lat).toFixed(2)];
  const out = [];
  for (const way of ways) {
    const kind = way.kind;
    const use = kind === "street" || kind === "parking_aisle" ? "vehicle"
      : kind === "sidewalk" || kind === "path" || kind === "crossing" ? "pedestrian"
      : kind === "cycleway" ? "cycle" : null;
    if (!use || !Array.isArray(way.points) || way.points.length < 2) continue;
    const width = use === "vehicle" ? Number(way.road_m) || 7 : Number(way.walk_m) || (use === "cycle" ? 1.8 : 2);
    const lanes = use === "vehicle" ? Math.max(1, Math.min(8, Math.round(width / 3.4))) : 1;
    out.push({ use, kind, name: way.name || null, osm_id: way.osm_id ?? null, width_m: +width.toFixed(2), lanes,
               oneway: way.oneway === true || way.oneway === "yes", points: way.points.map(toLocal) });
  }
  return out;
}
