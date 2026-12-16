// A shop's stand-in (docs/134, 2026-12-16): one to every shop, who keeps it when none of its own
// staff is in. They have no day of their own -- no home, no walk, nothing followed -- and are only
// ever drawn in their shop: out of the back room and over to the counter once the last of the
// shop's own has gone, and back into it when one of them comes in. The shop pays them as it pays
// its own (enterprise.mjs ``hourOf`` with ``standIn``: the going rate for its first role, for every
// open hour nobody else is on), and they work as well as one of its own of middling skill.
//
// The shop's hours are the shop's: its own staff keep to them (routines.mjs fitShift). The
// stand-in is the one there outside them, so a player finds every shop kept.
import { counterLine, hash32 } from "./people.mjs";

export const STAND_IN = {
  // How long none of its own has been seen at work before the stand-in comes out (a moment, so
  // one between two places in the frame's sweep does not bring them out).
  gone_s: 2,
  // Their walk from the back room to the counter, and back (m/s).
  walk_ms: 1.0,
  // Forgotten once their shop has been out of reach this long: the next look finds them as the
  // hours since have them (at the counter if none of the shop's own is in), not walking out again.
  forget_s: 45,
  // Their skill, for the shop's books: one of its own of middling skill.
  skill: 0.5,
};

const NAMES_F = ["Maya", "Priya", "Ana", "Rosa", "Jess", "Nina", "Lena", "Chloe", "Grace", "Ines"];
const NAMES_M = ["Luis", "Sam", "Kenji", "Omar", "Theo", "Marco", "Ravi", "Diego", "Noah", "Felix"];

//: The stand-in of ``place``: always the same person for the same shop (by its id).
export function standInPerson(place, role = "clerk") {
  const h = hash32(String(place.id), "stand-in"), female = h % 2 === 0;
  const first = (female ? NAMES_F : NAMES_M)[(h >>> 1) % 10];
  const initial = "ABCDEFGHJKLMNPRSTW"[(h >>> 5) % 18];
  return { id: `standin:${place.id}`, name: `${first} ${initial}.`, sex: female ? "female" : "male", age: 20 + ((h >>> 9) % 35), role, work: place.id, title: "Stand-in", pace: 1.2, standIn: true };
}

//: Where in ``place`` the stand-in is at ``u`` (0 the back-room door, 1 their place behind the
//: counter), and which way they face. Null for a place with no inside to stand in.
export function standInSpot(place, u, walking = 0) {
  const I = place?.inside;
  if (!I) return null;
  const tx = -I.nz, tz = I.nx;
  const dining = place.diningFrame?.restaurant;
  let a0, d0, a1, d1;
  if (dining) {
    a0 = 0; d0 = Math.max(dining.counterZ + 0.9, dining.depth - 0.9); a1 = 0; d1 = dining.counterZ + 0.67;
    const p0 = place.diningFrame.at(d0, dining.aisle), p1 = place.diningFrame.at(d1, dining.aisle);
    const x = p0.x + (p1.x - p0.x) * u, z = p0.z + (p1.z - p0.z) * u;
    const yaw = walking ? Math.atan2(-(p1.x - p0.x) * walking, -(p1.z - p0.z) * walking) : Math.atan2(I.nx, I.nz);
    return { x, z, yaw, moving: Boolean(walking), mode: "walk", indoors: place.id, activity: walking ? (walking > 0 ? "coming to the counter" : "going to the back") : "behind the counter" };
  }
  const L = counterLine(I);
  // From the back room's door, at one end of the back, to the middle of the counter.
  a0 = L.width * 0.8; d0 = L.back; a1 = 0; d1 = L.staff;
  const along = a0 + (a1 - a0) * u, deep = d0 + (d1 - d0) * u;
  const dx = tx * (a1 - a0) + I.nx * (d1 - d0), dz = tz * (a1 - a0) + I.nz * (d1 - d0);
  const yaw = walking ? Math.atan2(-dx * walking, -dz * walking) : Math.atan2(I.nx, I.nz);
  return { x: I.x + tx * along + I.nx * deep, z: I.z + tz * along + I.nz * deep, yaw, moving: Boolean(walking), mode: "walk", indoors: place.id,
    activity: walking ? (walking > 0 ? "coming to the counter" : "going to the back") : "behind the counter" };
}
//: How far the stand-in walks between the back room and the counter in ``place`` (m).
export function standInWalk(place) {
  const a = standInSpot(place, 0), b = standInSpot(place, 1);
  return a && b ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
}

//: Every shop's stand-in, as their shops are looked at. ``step(place, ownIn, now)`` each frame for
//: each shop near you: ``ownIn``, whether any of its own staff is in it at work now; ``now`` in
//: seconds. Returns where its stand-in is ({phase, u, walking}) or null when they are not out.
export class StandIns {
  constructor(P = STAND_IN) { this.P = P; this.at = new Map(); this.tally = { came: 0, went: 0, found: 0 }; }
  step(place, ownIn, now) {
    const P = this.P, id = String(place.id);
    let s = this.at.get(id);
    if (!s || now - s.seen > P.forget_s) {
      s = { phase: "off", u: 0, t: now, first: now, lastOwn: ownIn ? now : -Infinity, seen: now };
      this.at.set(id, s);
    }
    const dt = Math.max(0, Math.min(1, now - s.seen));
    s.seen = now;
    if (ownIn) s.lastOwn = now;
    const walk = Math.max(0.5, standInWalk(place)), du = (P.walk_ms * dt) / walk;
    const goneFor = now - Math.max(s.lastOwn, s.first);
    if (s.phase === "off" && !ownIn && goneFor >= P.gone_s) {
      // (First looked at with nobody of its own in: they have been at the counter all along.)
      if (s.lastOwn === -Infinity && now - s.first < P.gone_s + 0.5) { s.phase = "at"; s.u = 1; this.tally.found += 1; }
      else { s.phase = "coming"; s.u = 0; this.tally.came += 1; }
    } else if ((s.phase === "coming" || s.phase === "at") && ownIn) { s.phase = "going"; this.tally.went += 1; }
    if (s.phase === "coming") { s.u = Math.min(1, s.u + du); if (s.u >= 1) s.phase = "at"; }
    else if (s.phase === "going") { s.u = Math.max(0, s.u - du); if (s.u <= 0) s.phase = "off"; }
    if (s.phase === "off") return null;
    return { phase: s.phase, u: s.u, walking: s.phase === "coming" ? 1 : s.phase === "going" ? -1 : 0 };
  }
  //: Forget shops not looked at for a while (a few hundred at most are kept).
  sweep(now) { if (this.at.size > 300) for (const [id, s] of this.at) if (now - s.seen > this.P.forget_s) this.at.delete(id); }
}
