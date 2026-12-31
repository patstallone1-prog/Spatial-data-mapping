// `X` as the player in Unreal has it: a punch, or a swing of what is in the hand, at whoever or whatever is in
// front (docs/city/view.mjs swingKey; the blow's rules are handling.mjs swingOf, glass.mjs, car-strike.mjs and the
// world's strike_person / strike_vehicle). It always makes a sound: play test, 29 December 2026, "x was not working
// to punch or swing anything".
import { CAR_STRIKE, carBlow, carGap } from "../../docs/city/car-strike.mjs";
import { implementFor } from "../../docs/city/glass.mjs";
import { swingOf } from "../../docs/city/handling.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";

//: How far off a person, a window and a car's side are struck (m), with the fist and with something in it.
const PERSON_M = [1.5, 1.8], THING_M = [1.1, 1.6], FRONT = 0.35, LANDS_MS = 260;
//: The nearest there is to a swing through the air among the sounds (docs/city/sounds.json has none of its own): a soft brush.
export const MISS = "step_grass";

//: ``air``: Unreal has looked, and there is nobody in reach of a blow (play-fight.mjs): only things are.
export async function swing(play, { air = false } = {}) {
  const P = play, R = P.R, p = P.self(), G = P.crime.glass, busy = P.hold || P.car.active || P.courtroom.active || P.crime.work.busyHands();
  if (busy) return { ok: false, error: "not now" };
  const hand = G.hand(), strength = p?.vitals?.strength ?? 50, sw = swingOf(R, hand, strength), k = hand ? 1 : 0;
  if (!sw.ok) { P.notify(`${sw.reason.split(". ")[0].replace(/\.$/, "")}. Hold Q to throw it.`); P.sounds.hear(MISS, P.at, { db: -10 }); return { ok: false, error: "it does not swing" }; }
  const at = P.at, fx = -Math.sin(at.yaw || 0), fz = -Math.cos(at.yaw || 0); let who = null, bd = PERSON_M[k];
  if (!air) for (const q of P.people) { const dx = q.x - at.x, dz = q.z - at.z, d = Math.hypot(dx, dz); if (!q.down && d < bd && (dx * fx + dz * fz) / Math.max(d, 0.01) > FRONT) { who = q; bd = d; } }
  if (who) return { ...(await P.punch(who.id)), hit: "person" };
  const spec = R.tools.kinds[sw.kind] || R.tools.kinds.fists, [lo, hi] = R.tools.strength_scale, joules = sw.joules ?? spec.energy_j * (lo + (hi - lo) * Math.max(0, Math.min(100, strength)) / 100);
  const lands = () => new Promise((r) => setTimeout(r, P.random === Math.random ? LANDS_MS : 0)), reach = THING_M[k];
  // A window at the height the hand comes in, or lower.
  for (const up of [1.4, 1]) {
    const from = { x: at.x, y: (at.y || 0) + up, z: at.z }, h = G.panes.hit(from, { x: at.x + fx * reach, y: from.y, z: at.z + fz * reach }), o = h && G.of(h.pane.id)?.state === "broken" ? G.of(h.pane.id).hole : null;
    if (!h || (o && h.u > o.u0 && h.u < o.u1 && h.v > o.v0 && h.v < o.v1)) continue;
    await lands(); const r = await G.struck(h.pane, { item: hand, joules, u: h.u, v: h.v }); return { ok: true, hit: "glass", outcome: r.outcome, pane: h.pane.id };
  }
  // A car that stands: its side window with something in the hand, its bodywork with the fist.
  let car = null, cd = reach;
  for (const v of P.live.vehicles || []) {
    if (Math.abs(v.x - at.x) > 8 || Math.abs(v.z - at.z) > 8 || Math.abs(v.speed || 0) > 1 || P.taken?.has(v.id)) continue;
    const dims = VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan, g = carGap(v, dims, at.x, at.z, (CAR_STRIKE.belt + CAR_STRIKE.roof) / 2 * dims[1]), L = Math.hypot(g.x - at.x, g.z - at.z) || 0.01;
    if (g.gap < cd && ((g.x - at.x) * fx + (g.z - at.z) * fz) / L > FRONT) { cd = g.gap; car = { v, g }; }
  }
  if (car) {
    const { v, g } = car, key = `${v.id}:${g.pane || g.zone}`, prior = (P.paneBlows ||= new Map()).get(key) || null; let r = null; await lands();
    try { r = carBlow(G.M, { tool: hand ? implementFor(G.M, hand, R.items[hand]?.kg || 1) : G.M.tool("fist"), joules, part: g, prior, forms: G.forms }); } catch (e) { P.log(`a blow on a car: ${e.message}`); }
    if (r && !r.broke) P.paneBlows.set(key, r.body); else P.paneBlows.delete(key);
    P.sounds.hear(r?.broke ? "glass" : "metal", { x: g.x, z: g.z }, r?.broke ? {} : { db: -8 });
    const owner = v.vehicle?.owner || null, name = owner ? P.live.roster.people.get(owner)?.name || null : null, s = await P.send("strike_vehicle", { vehicle: { id: v.id, plate: v.plate || null, x: v.x, z: v.z, yaw: v.yaw, parked: Boolean(v.parked), owner, ownerName: name }, part: { part: g.part, pane: g.pane, zone: g.zone, bias: g.bias, at: g.at }, broke: Boolean(r?.broke) });
    if (!s.ok) { P.notify(s.error); return { ok: true, hit: "car" }; }
    if (s.offence) P.police.crime(s.offence, { x: v.x, z: v.z }, { plate: v.plate, alarm: s.offence.alarm, victim: owner ? { id: owner, name } : null, unseenVictim: Boolean(owner) });
    P.notify(`${r?.broke ? "The car's window breaks." : hand ? "You hit the car: a dent." : "You hit the car. It holds."}${s.hurt ? ` That hurt: -${s.hurt} health.` : ""}`); await P.fresh?.(); return { ok: true, hit: "car", broke: Boolean(r?.broke) };
  }
  if (!air) return P.punch();
  P.sounds.hear(MISS, at, { db: -4 }); P.bar.did("swing", at); return { ok: true, missed: true };
}
