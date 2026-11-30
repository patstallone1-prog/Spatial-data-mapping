// Who saw it. A moving violation -- speeding, a carpool lane short of its riders -- is charged
// only where it is seen: in the field of view of one of the map's enforcement cameras (the speed
// cameras view.mjs places along the arterials and draws on their poles), or with a patrol car
// near. The lane or the speedometer alone never fines anyone (rules.json enforcement.witness).
// Pure (tests/city_enforcement.test.mjs).

//: Whether a camera ({x, z, yaw}: it looks along -sin(yaw), -cos(yaw), the way its street runs)
//: has (x, z) in view: within its range and inside its cone.
export function cameraSees(cam, x, z, W) {
  const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz);
  if (d > W.camera_range_m) return false;
  if (d < 1.5) return true;
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  return (dx * fx + dz * fz) / d >= Math.cos((W.camera_fov_deg / 2) * Math.PI / 180);
}

//: Whether a person ``who`` ({x, z, yaw, indoors, down}) saw something done at ``at``: near
//: enough (``range_m``, else the rules' person witness range), looking that way (inside
//: ``fov_deg`` about where they face: -sin(yaw), -cos(yaw)) -- or close enough to hear it
//: (``hear_m``) -- and with no building between (``blocked(ax, az, bx, bz)``: the page's line of
//: sight). Someone indoors, or down, saw nothing. ``victim``: the one it was done to knows,
//: whichever way they faced. A crime with no one who saw it is charged to no one (law.mjs).
const SHORT_M = 0.6;
export function seesIt(R, who, at, { range_m = null, blocked = null, victim = false } = {}) {
  const P = R.enforcement.witness.person;
  if (!who || who.indoors || who.down) return false;
  const dx = at.x - who.x, dz = at.z - who.z, d = Math.hypot(dx, dz);
  if (!(d <= (range_m ?? P.range_m))) return false;
  if (!victim && d > P.hear_m && Number.isFinite(who.yaw)) {
    const fx = -Math.sin(who.yaw), fz = -Math.cos(who.yaw);
    if ((dx * fx + dz * fz) / d < Math.cos((P.fov_deg / 2) * Math.PI / 180)) return false;
  }
  // (Looked at from a little short of it: a window broken, a person against a wall, stand on a
  // building's edge, and the line to the very point would end in its wall.)
  if (d > 1 && typeof blocked === "function" && blocked(who.x, who.z, at.x - (dx / d) * SHORT_M, at.z - (dz / d) * SHORT_M)) return false;
  return true;
}
//: Whether a patrol car or an officer at ``unit`` ({x, z}) saw it: within the police's reach and
//: in plain sight -- an officer looks all round, but not through a building.
export function policeSees(R, unit, at, { blocked = null } = {}) {
  const d = Math.hypot(unit.x - at.x, unit.z - at.z);
  if (!(d <= R.enforcement.witness.police_reach_m)) return false;
  const k = d > 1 ? SHORT_M / d : 0;
  return !(d > 1 && typeof blocked === "function" && blocked(unit.x, unit.z, at.x + (unit.x - at.x) * k, at.z + (unit.z - at.z) * k));
}

//: Who saw a car at ``at`` ({x, z}): the nearest camera with it in view, else a patrol car within
//: reach ({kind: "camera"|"police", id, x, z, d}), else null.
export function witnessOf(R, at, { cameras = [], vehicles = [] } = {}) {
  const W = R.enforcement.witness;
  let best = null;
  for (const c of cameras) {
    if (Math.abs(c.x - at.x) > W.camera_range_m || Math.abs(c.z - at.z) > W.camera_range_m) continue;
    if (!cameraSees(c, at.x, at.z, W)) continue;
    const d = Math.hypot(c.x - at.x, c.z - at.z);
    if (!best || d < best.d) best = { kind: "camera", id: c.id, x: c.x, z: c.z, d };
  }
  if (best) return best;
  for (const v of vehicles) {
    if (v.model !== "patrol" || v.wrecked) continue;
    const d = Math.hypot(v.x - at.x, v.z - at.z);
    if (d <= W.police_reach_m && (!best || d < best.d)) best = { kind: "police", id: v.id, x: v.x, z: v.z, d };
  }
  return best;
}
