// Where the Unreal player starts: right outside their home's front door, their back to it, as on the
// page (view.mjs homeSpot; docs/city/homes-panels.mjs outsideDoor, which this repeats: that module
// is the page's and reads its document).
//
//     node server/live/serve.mjs --home      prints {"x", "z", "yaw", "building"} (page metres), or null
//
// The importer asks it for the map's own start (tools/unreal/setup_world.py), so the city opens there
// before the sidecar has said a word; while playing, the sidecar says it (serve.mjs homeSpot).

//: How far out from the door they are stood (m): clear of its leaf and its step.
export const OUTSIDE_M = 1.7;
//: The spot right outside ``door`` ({x, z, nx, nz}: n is the way in), facing the street.
export function outsideDoor(door) {
  if (!door || ![door.x, door.z, door.nx, door.nz].every(Number.isFinite)) return null;
  return { x: door.x - door.nx * OUTSIDE_M, z: door.z - door.nz * OUTSIDE_M, yaw: Math.atan2(-door.nx, -door.nz) + Math.PI };
}

// ---- whose door opens ----------------------------------------------------------------------------
//: Homes with something worth breaking in for, and the lock on them (rules.json crime.break_in.locks): building -> "good".
//: None now (the owner, 30 December 2026: every home just opens; "keep the code in case hero homes are added with
//: valuables"). A building put in here has the whole break-in again: the question, the bar, the alarm, the case.
export const HOMES_WITH_VALUABLES = new Map();
//: The homes whose street door does not simply open to you: {building: "player" | "break_in"}. "player": another real
//: player lives there (the world's own list of players; the city's own people are not in it): nobody goes in while it
//: is shut. Yours is never among them, nor a building you share with one.
export function shutHomes({ world = null, me = null, mine = null, special = HOMES_WITH_VALUABLES } = {}) {
  const out = {};
  for (const b of special.keys()) out[String(b)] = "break_in";
  for (const p of world?.players?.values?.() || []) if (p.home?.building !== undefined && p.home?.building !== null && p.id !== me?.id) out[String(p.home.building)] = "player";
  for (const b of [mine, me?.home?.building]) if (b !== undefined && b !== null) delete out[String(b)];
  return out;
}
