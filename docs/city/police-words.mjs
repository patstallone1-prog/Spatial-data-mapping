// What the police say as they do it (docs/179): seeing you, telling you to stop, running after you, losing
// you, the wall, the cuffs, the ride. Read off what police.mjs has each of them doing (``units``); the words
// are npc-script.mjs serviceSay("police", moment).
//
// Pure: no page, no clock. step({t, units, chase, locked, car, armed, you, crowd}) -> [{unit, moment, radio}], one at
// most: ``t`` seconds; ``units``: police.units(); ``chase``: police.chase; ``you``: {x, z}; ``car``: you are at the
// wheel; ``armed``: a pistol in your hand; ``crowd``: how many stand by. ``at(unit)``: where it is said from.

//: Between two things said by the police, and between two of the same (s); how near you hear it (m).
const GAP_S = 3.2, SAME_S = { search: 30, letting_go: 20, chase: 9, chase_car: 11, gun: 5, losing: 12, car_ride: 9, radio_chase: 16, bystander: 14, notice: 40 }, HEAR_M = 30, SPEAKER_M = 45;
export const at = (u) => u.officer || u;

export function createPoliceWords() {
  const was = new Map(), said = new Map();
  let last = -Infinity, chased = false, near = null;
  function step({ t, units = [], chase = null, locked = false, car = false, armed = false, hot = false, you, crowd = 0 }) {
    const out = [], far = (u) => Math.hypot(at(u).x - you.x, at(u).z - you.z);
    const say = (u, moment, { force = false, radio = false } = {}) => {
      if (out.length || (!force && t - last < GAP_S) || t - (said.get(moment) ?? -Infinity) < (SAME_S[moment] || 6)) return false;
      said.set(moment, t); last = t; out.push({ unit: u, moment, radio }); return true;
    };
    const on = Boolean(chase?.on), by = units.filter((u) => far(u) < (u.officer ? HEAR_M : SPEAKER_M)).sort((a, b) => far(a) - far(b));
    for (const u of by) {
      const b = was.get(u.id) || {}, step = u.stop?.step || null, cite = u.stop?.outcome === "cite";
      if (u.phase === "check" && b.phase !== "check") say(u, "notice");
      if (u.stop && !b.stop) say(u, u.stop.outcome === "arrest" && !car ? "hands_up" : "stop", { force: true });
      else if (cite && step === "talk" && b.step === "talk" && u.stop.t > 1.4) say(u, "ticket");
      else if (cite && step === "back" && b.step !== "back") say(u, "letting_go", { force: true });
      else if (step === "wall" && b.step === "wall" && u.stop.t > 1.2) say(u, "search");
      else if (step === "cuff" && b.step !== "cuff") say(u, "arrest", { force: true });
      // (``hot``: there is something on you that is not yours, and they have just been through your pockets.)
      else if (step === "escort" && b.step !== "escort" && hot) say(u, "found", { force: true });
      else if (step === "escort" && crowd >= 3) say(u, "bystander");
      else if ((step === "around" || step === "drive_in" || step === "away") && b.step !== step) say(u, "car_ride");
      else if (!u.stop && u.officer && u.phase === "pursuit") {
        if (armed) say(u, "gun", { force: true });
        else if (!b.officer) say(u, "stop", { force: true });
        else if (on && chase.unseen_s > 2.5) say(u, "losing");
        else if (u.officer.run) say(u, far(u) < 4 ? "corner" : "chase");
        else if (locked === false && by.some((q) => q !== u && q.stop)) say(u, "backup");
      } else if (!u.officer && u.phase === "pursuit" && u.siren && car) say(u, "chase_car");
      else if (!u.officer && u.phase === "pursuit" && on && !car && by.some((q) => q.officer)) say(u, "radio_chase", { radio: true });
      else if (!u.officer && u.phase === "search" && b.phase !== "search") say(u, "radio_call", { radio: true });
    }
    // (Lost: said by whoever was nearest when they last had you, out loud and then to the radio.)
    if (on && by.length) near = by[0];
    if (chased && !on && !locked && near && !units.some((u) => u.stop)) { say(near, far(near) < HEAR_M ? "lost" : "radio_lost", { force: true }); near = null; }
    chased = on;
    was.clear(); for (const u of units) was.set(u.id, { phase: u.phase, officer: Boolean(u.officer), stop: Boolean(u.stop), step: u.stop?.step || null });
    return out;
  }
  return { step };
}

//: The ambulance's crew over somebody hurt: to them, and now and then to whoever crowds round. ``crew``:
//: crash-scene.mjs people(). -> {entry, moment} or null.
export function createCrewWords() {
  let last = -Infinity, n = 0;
  return { step({ t, crew = [], you, crowd = 0 }) {
    if (t - last < 7) return null;
    const near = crew.filter((q) => q.work === "treat" && Math.hypot(q.x - you.x, q.z - you.z) < 18);
    if (!near.length) return null;
    last = t; n += 1;
    return { entry: near[n % near.length], moment: crowd >= 3 && n % 3 === 0 ? "bystander" : "patient" };
  } };
}
