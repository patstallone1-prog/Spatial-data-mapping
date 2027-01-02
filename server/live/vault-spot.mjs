// Where the door of your vault stands in a home (docs/222-inventory-and-vault.md). A plan names one spot for it (``vault``: a
// metre of inner wall in a corner nothing else wants, free in front; docs/230-homes.md), and that is where it goes. A plan
// from before has none: then a metre of wall is looked for that is free before it, in the least of the rooms first.
//
//   vaultSpots(house) -> [{x, z, nx, nz, rise, wide, storey, room}]   best first, in the house's own frame (x east, z north):
//            the middle of the wall's face, n out of the wall into the room, ``rise`` its floor over the entrance's
import { stairLandings } from "../../docs/inferred-interiors/layout-rules.mjs";
import { cornersOf, entranceOf, inRing, ringOf, walkWay } from "./home-plan.mjs";

export const WIDE_M = 1.0, FREE_M = 1.1;
//: How much a room would miss the corner: the vault is an odd corner's.
const MISSED = { closet: 0, utility: 1, garage: 1, hallway: 2, stair: 3, office: 4, kitchen: 6, dining: 6, bedroom: 6, living: 7, family: 7, primary_bedroom: 7 }, NOT = new Set(["toilet", "full_bathroom", "bathroom"]);
const STEP_M = 0.25, MOST = 6;

const along = (ring) => ring.slice(0, -1).map((a, i) => [a, ring[i + 1]]);
const cuts = ([a, b], [c, d]) => { const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return s(a, b, c) * s(a, b, d) < -1e-9 && s(c, d, a) * s(c, d, b) < -1e-9; };
const over = (a, b) => a.some(([x, z]) => inRing(x, z, b)) || b.some(([x, z]) => inRing(x, z, a)) || along(a).some((e) => along(b).some((f) => cuts(e, f)));
const closed = (r) => [...r, r[0]];

//: The ground before a door there that stays empty.
function before({ x, z, nx, nz }, wide = WIDE_M) { const at = (u, v) => [x - nz * u + nx * v, z + nx * u + nz * v], h = wide / 2 - 0.02; return { at, h, free: closed([at(-h, 0.04), at(h, 0.04), at(h, FREE_M), at(-h, FREE_M)]) }; }
//: Whether a piece of furniture would stand in front of it (home-editor.mjs: nothing is put there). A rug may lie there.
export const inFront = (o, spot) => Boolean(o) && o.size_m[1] > 0.12 && over(closed(cornersOf(o, 0.02)), before(spot, spot.wide).free);
//: Whether a door with its free ground before it can stand there: nothing on the floor or the wall, no way through, no stairs, all in
//: one room. ``taken``: the stairs and their landings on that floor, as rings.
export function isFree(storey, spot, ring, taken = []) {
  const { at, h, free } = before(spot); if (taken.some((r) => over(r, free))) return false;
  if (!free.every(([p, q]) => inRing(p, q, ring))) return false;
  for (const o of storey.objects || []) if (o.size_m?.[1] > 0.12 && o.position_m[1] - (storey.elevation_m || 0) < 2.2 && over(closed(cornersOf(o, 0.02)), free)) return false;
  for (const o of storey.openings || []) { const c = o.segment?.coordinates; if (!c) continue; const e = [c[0], c.at(-1)], way = o.clearance?.coordinates?.[0]; if (e.some(([p, q]) => inRing(p, q, free)) || along(free).some((f) => cuts(f, e)) || distance(e, at(-h, 0), at(h, 0)) < 0.15 || (way?.length > 3 && over(way, free))) return false; }
  for (const hole of storey.slab_holes || []) { const r = ringOf(hole); if (r.length > 3 && over(r, free)) return false; }
  return true;
}
const toSegment = ([px, pz], [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
const distance = ([a, b], c, d) => (cuts([a, b], [c, d]) ? 0 : Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b)));

//: The stairs of a house on one floor, and what is kept free at their ends.
export const stairsOn = (house, s, lands = stairLandings(house)) => [...(house.stairs || []).filter((q) => (q.from_level === s.level || q.to_level === s.level) && q.footprint).map((q) => ringOf(q.footprint)), ...lands.filter((l) => l.level === s.level).map((l) => closed([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [l.centre[0] + a * l.hu * l.u[0] + b * l.hv * l.v[0], l.centre[1] + a * l.hu * l.u[1] + b * l.hv * l.v[1]])))].filter((r) => r.length > 3);

export function vaultSpots(house) {
  const storeys = house?.storeys || []; if (!storeys.length) return []; const door = entranceOf(house), ground = door?.storey || storeys[0], rise = (s) => (s.elevation_m || 0) - (ground.elevation_m || 0);
  const v = house.vault; if (v?.a && v?.b && v?.normal) { const s = storeys.find((q) => q.level === v.storey) || ground; return [{ x: (v.a[0] + v.b[0]) / 2, z: (v.a[1] + v.b[1]) / 2, nx: v.normal[0], nz: v.normal[1], rise: Number.isFinite(v.elevation_m) ? v.elevation_m - (ground.elevation_m || 0) : rise(s), wide: Math.hypot(v.b[0] - v.a[0], v.b[1] - v.a[1]), storey: s.level, room: v.room, named: true }]; }
  const out = [], lands = stairLandings(house);
  for (const s of storeys) { const taken = stairsOn(house, s, lands); for (const w of s.walls || []) {
    const c = w.segment?.coordinates || [];
    for (let i = 0; i + 1 < c.length; i += 1) {
      const [a, b] = [c[i], c[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < WIDE_M + 0.05) continue; const t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      for (const side of [1, -1]) {
        const nx = -t[1] * side, nz = t[0] * side, half = (w.thickness_m || 0.1) / 2;
        for (let u = WIDE_M / 2 + 0.02; u <= L - WIDE_M / 2 - 0.02 + 1e-9; u += STEP_M) {
          const x = a[0] + t[0] * u + nx * half, z = a[1] + t[1] * u + nz * half, room = (s.rooms || []).find((r) => !NOT.has(r.kind) && inRing(x + nx * 0.4, z + nz * 0.4, ringOf(r.polygon))); if (!room) continue;
          const spot = { x, z, nx, nz, rise: rise(s), wide: WIDE_M, storey: s.level, room: room.id }; if (!isFree(s, spot, ringOf(room.polygon), taken)) continue;
          // (On the floor one comes in at, in a small room, at an inner wall, and by its corner.)
          spot.cost = (MISSED[room.kind] ?? 5) + (s === ground ? 0 : 3) + ((w.rooms || []).length > 1 ? 0 : 1) + Math.min(2, Math.min(u, L - u) - WIDE_M / 2); out.push(spot);
        }
      }
    }
  } }
  out.sort((p, q) => p.cost - q.cost); const best = [], shut = new Set(), from = door && [door.x + door.nx * 0.5, door.z + door.nz * 0.5];
  for (const q of out) {
    if (best.length >= MOST) break; if (best.some((o) => o.storey === q.storey && Math.hypot(o.x - q.x, o.z - q.z) < 1.5) || shut.has(q.room)) continue;
    // (On the floor of the street door it is walked to. A room nobody gets into has no second try.)
    if (from && q.storey === ground.level) { const to = [q.x + q.nx * 0.6, q.z + q.nz * 0.6], end = walkWay(ground, from, to)?.at(-1); if (!end || Math.hypot(end[0] - to[0], end[1] - to[1]) > 0.4) { shut.add(q.room); continue; } }
    best.push(q);
  }
  return best;
}
