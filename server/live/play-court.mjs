// The courtroom in Unreal (docs/201-court.md): what the page's hearing (docs/city/court-session.mjs) asks of a
// place, answered from the live city. Who is there are the city's own people: those it was done to are the very
// ones, in their own bodies and clothes, taken out of the street while they are here (in court nobody of the
// street is shown: play.mjs shownPeople) and back in their day afterwards; everyone else is a resident with the
// afternoon off, dressed for the part. Nobody is made up.
//
//   courtPeople(play)     the session's ``api``: harmed, resident, say, hush, sitting, askLeave
//   courtAct(q)           the captured move somebody makes now, by its name: moves.json's where the game has it
//   courtTold(play)       what Unreal is told: the building's place, your chair, its doors and its lamps
import { existsSync, readFileSync } from "node:fs";
import { COURT_PLAN } from "../../docs/city/courthouse.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { ask } from "./choices.mjs";

const MOVES = new URL("moves.json", import.meta.url);
let known = null;
//: The moves there are (the fight helper's library, tools/moves): none of them, before it is joined.
const has = (id) => { if (!known) { try { known = new Set(existsSync(MOVES) ? Object.keys(JSON.parse(readFileSync(MOVES, "utf8")).moves || {}) : []); } catch { known = new Set(); } } return known.has(id); };
//: A name nobody knows shows nobody moving: then it is what there was before.
const BEFORE = { SitDown: null, StandUp: null, WitnessRises: "StandUp", SpeakUp: "Talk", Argue: "Talk", WitnessSpeaks: null };
export function courtAct(q, knows = has) {
  let id = q.want; while (id && id in BEFORE && !knows(id)) id = BEFORE[id];
  return id || (q.gesture?.kind === "sit" ? "Sit" : null);
}

//: How high what they sit on in court is (m; courthouse.mjs: a chair's seat is .42 to .52, a pew's .42 to .48), and the moves for it.
//: The gallery's pews are the public's, the witnesses' who wait, and the harmed's behind the first of them.
export const COURT_CHAIR_H = 0.52, COURT_PEW_H = 0.48;
export const courtSeat = (id) => (/^court:(public|witness):|^court:harmed:[1-9]/.test(String(id)) ? { h: COURT_PEW_H, kind: "bench" } : { h: COURT_CHAIR_H, kind: "chair" });

const FOR = { judge: (p) => p.age >= 45, bailiff: (p) => p.age >= 25 && p.age < 60, prosecution: (p) => p.age >= 28 && p.age < 65, defence: (p) => p.age >= 28 && p.age < 70 };
export function courtPeople(play) {
  let pool = null, of = null;
  return {
    //: Those of ``list`` the city still knows, as they are.
    harmed: (list) => { const R = play.live.roster; pool = null; of = new Set(list.map((q) => String(q.id))); return list.flatMap((q) => { const person = R.people.get(q.id) || null; if (!person) return []; play.reacting.delete(q.id); return [{ ...q, name: person.name || q.name, person }]; }); },
    //: What somebody goes by in the city, there or not.
    nameOf: (id) => play.live.roster.people.get(id)?.name || null,
    resident: (role) => {
      const seed = play.court ? `${Math.round(play.court.x)}|${Math.floor(play.now() / 3_600_000)}` : "";
      pool ||= [...play.live.roster.people.values()].filter((p) => (p.age ?? 0) >= 18 && !of?.has(String(p.id)) && !play.downs.has(p.id)).map((p) => [hash32(seed, String(p.id), "court"), p]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);
      const i = Math.max(0, pool.findIndex(FOR[role] || (() => true))); return pool.splice(i, 1)[0] || null;
    },
    say: (id, person, line, at) => play.bar.tell(id, id === "!you" ? play.you() : person, line, id === "!you" ? play.at : { id, ...at }, { quiet: true, db: 72 })?.took ?? null,
    hush: (id) => play.bar.hush(id),
    sitting: () => (play.asks.seat?.court ? { x: play.asks.seat.x, z: play.asks.seat.z } : null),
    askLeave: ({ title, lines, leave }) => ask(play, { id: "court_leave", title, lines, options: [{ id: "leave", word: "Leave", run: () => { leave(); return { ok: true }; } }], leave: "Stay" }).ok,
  };
}

//: The doors that open, on the plan ({x0, z0, x1, z1}: the opening): two leaves where it is wide. The street doors are
//: how you leave (no leaf of ours: they ask), the cell is barred, the hall is an arch. The bar's gate is one of them.
export const courtDoors = () => [...COURT_PLAN.doors.filter((d) => !d.open && !d.bars), COURT_PLAN.gate].map((d, i) => {
  const wide = Math.max(d.x1 - d.x0, d.z1 - d.z0), across = d.z1 - d.z0 > d.x1 - d.x0, x = (d.x0 + d.x1) / 2, z = (d.z0 + d.z1) / 2;
  return { id: `court:${i}`, x, z, across, wide, leaves: wide > 1.7 ? 2 : 1, high: d.high || 2.446, gate: Boolean(d.gate) };
});
//: A lamp under the ceiling every few metres of each room.
export function courtLamps() {
  const out = [];
  for (const r of COURT_PLAN.rooms) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, nx = Math.max(1, Math.round(w / 7)), nz = Math.max(1, Math.round(d / 7));
    for (let i = 0; i < nx; i += 1) for (let k = 0; k < nz; k += 1) out.push({ x: r.x0 + (i + 0.5) * w / nx, z: r.z0 + (k + 0.5) * d / nz, y: r.h - 0.6, r: Math.max(w / nx, d / nz) });
  }
  return out;
}
//: The courtroom's soft light in Unreal, over the well and over the pews: what its lamps' light off the walls and the
//: floor comes to (lux in the middle, less towards ``r``), for the engine's own is missing on a slow machine, and for a while on any (docs/201).
export const courtFills = () => [{ x: 14.6, y: 4.8, z: 25, lux: 30, r: 17 }, { x: 6.2, y: 4.8, z: 25, lux: 30, r: 17 }];
export function courtTold(play) { return play.court ? { ...play.court, chair: play.courtroom.chair, doors: courtDoors(), lamps: courtLamps(), fills: courtFills() } : null; }
