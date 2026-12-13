// Buses, cabs and other vehicles that keep their own timetable or route, as part of the traffic.
//
// The cars of the city are driven by fleet.mjs ``Drivers``. A route bus is placed by its timetable
// (transit.mjs busesAt) and a hailed cab by a distance along its route: neither looked at anything,
// and both drove through whatever was in the lane (the owner, 2026-12-13: "they are literally
// driving through other cars"). Here is what they look at now: the nearest thing in their lane
// ahead, and the light at the junction they are coming to. Pure: no three.js, no page.

//: How it follows: the room it stands behind another (m, bumper to bumper), the time it keeps to
//: the one ahead (s), how far ahead it looks (m), how wide its lane is (m from its own line), and
//: how long it stands for the same thing before it is let on (s) and for how long (s) -- two
//: facing each other in one lane would stand for ever.
export const SERVICE = { stand_m: 2.6, headway_s: 1.4, look_m: 42, lane_m: 1.7, signal_lane_m: 7, past_line_m: 1.5, stuck_s: 30, free_s: 7 };

//: What is in the way of a vehicle at ``here`` {x, z, yaw} of ``length`` m: the clear road to the
//: nearest of ``others`` in its lane ahead ({id, x, z, length, parked}; itself, by ``id``, and
//: parked cars left out), and to the stop line of a light against it (``signals``: {x, z, line,
//: light(bearing)} -- the junction's place, its stop line's distance before it, and the light a
//: vehicle on that bearing sees). {gap (m; Infinity: nothing), why, by}.
export function wayAhead(here, length, others, signals = [], id = null, S = SERVICE) {
  const fx = -Math.sin(here.yaw), fz = -Math.cos(here.yaw);
  let gap = Infinity, why = null, by = null;
  for (const o of others) {
    if (!o || o.id === id || o.parked) continue;
    const dx = o.x - here.x, dz = o.z - here.z;
    if (Math.abs(dx) > S.look_m || Math.abs(dz) > S.look_m) continue;
    const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
    if (fwd <= 0 || lat > S.lane_m) continue;
    const g = fwd - length / 2 - (o.length || 4.5) / 2;
    if (g < gap) { gap = g; why = "the car ahead"; by = o.id ?? null; }
  }
  if (signals.length) {
    const bearing = Math.atan2(fx, fz);
    for (const s of signals) {
      const dx = s.x - here.x, dz = s.z - here.z;
      if (Math.abs(dx) > S.look_m + 20 || Math.abs(dz) > S.look_m + 20) continue;
      const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      if (fwd <= 0 || lat > S.signal_lane_m) continue;
      // Its nose to the stop line; past the line by more than a little, it is in the junction and goes on.
      const g = fwd - s.line - length / 2;
      if (g < -S.past_line_m || g >= gap) continue;
      const light = s.light(bearing);
      if (light === "green") continue;
      // (Amber: on through if it could not stop in the room left.)
      if (light === "amber" && g < 6) continue;
      gap = Math.max(0, g) + S.stand_m; why = `${light} light`; by = null;
    }
  }
  return { gap, why, by };
}

//: The speed it may go with ``gap`` m clear ahead, of ``cruise`` m/s: stood ``stand_m`` short,
//: closing no faster than its headway allows.
export function paceFor(gap, cruise, S = SERVICE) {
  if (!(gap < Infinity)) return cruise;
  return Math.max(0, Math.min(cruise, (gap - S.stand_m) / S.headway_s));
}

//: A timetabled bus cannot be slowed, only run late: how much later (s) it runs after ``dt`` s
//: with ``pace`` m/s allowed of the ``speed`` m/s its timetable has it at.
export function lagFor(pace, speed, dt) {
  if (!(speed > 0.05)) return 0;
  return dt * (1 - Math.max(0, Math.min(1, pace / speed)));
}

//: Stood for the same reason too long (two facing each other in a lane, a car that will not
//: move): let on for a while. ``mem``: {t (s stood), free (s left free)}; true if it goes anyway.
export function letOn(mem, stood, dt, lights, S = SERVICE) {
  if (mem.free > 0) { mem.free -= dt; mem.t = 0; return true; }
  // (A light is waited out however long.)
  mem.t = stood && !lights ? (mem.t || 0) + dt : 0;
  if (mem.t > S.stuck_s) { mem.t = 0; mem.free = S.free_s; return true; }
  return false;
}
