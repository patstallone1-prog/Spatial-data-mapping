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
