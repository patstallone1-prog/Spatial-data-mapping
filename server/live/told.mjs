// Which vehicles Unreal is told of, when there are more than it draws (sim.mjs snapshot; the list is LIMITS.vehicles long).
//
//   tell(vehicles, at, limit, before, always) -> {list, to, ids}
//
// Till 30 December 2026 whatever moved came before every parked car more than 40 m off, however far away it was: at two in
// the morning 130 cars on the move, some a kilometre off, filled the list, and the street you stood in had not one car by its
// kerbs. So half the places are kept for either kind, the nearest of each; what one kind has no use for goes to the other.
//
// - ``always`` (ids): what is yours, or has something to do with you, is told of wherever it is.
// - ``before`` (ids of the last time): one told of already holds its place against another a little nearer. A car that pulls out
//   or parks changes its kind where it stands, and does not go out for it.
// - ``to``: how far off the nearest MOVING one is that is not told of; nobody nearer may be left to rest (watch.mjs).

//: A parked car this near you is always told of, a full car park too (but NEAR_MOST: the street has places left).
export const PARKED_BY_YOU_M = 40;
const NEAR_MOST = 0.75;
//: One told of already counts as this much nearer.
const HOLDS = 0.85;

export function tell(vehicles, at, limit, before = null, always = null) {
  if (vehicles.length <= limit) { return { list: [...vehicles].sort((a, b) => order(a, b, at)), to: Infinity, ids: new Set(vehicles.map((v) => v.id)) }; }
  const first = [], parked = [], moving = [];
  for (const v of vehicles) {
    const m = Math.hypot(v.x - at.x, v.z - at.z), q = { v, m, by: before?.has(v.id) ? m * HOLDS : m };
    (always?.has(v.id) ? first : v.parked ? parked : moving).push(q);
  }
  const nearest = (a, b) => a.by - b.by || (a.v.id < b.v.id ? -1 : 1);
  parked.sort(nearest); moving.sort(nearest); first.sort((a, b) => a.m - b.m);
  const own = first.slice(0, limit), room = limit - own.length, beside = parked.reduce((n, q) => n + (q.m <= PARKED_BY_YOU_M), 0);
  const stood = Math.min(parked.length, Math.max(Math.floor(room / 2), room - moving.length, Math.min(beside, Math.floor(room * NEAR_MOST))));
  const goes = Math.min(moving.length, room - stood), left = moving.slice(goes);
  const list = [...own, ...parked.slice(0, stood), ...moving.slice(0, goes)].map((q) => q.v).sort((a, b) => order(a, b, at));
  return { list, to: left.length ? left.reduce((n, q) => Math.min(n, q.m), Infinity) : Infinity, ids: new Set(list.map((v) => v.id)) };
}

const order = (a, b, at) => (a.x - at.x) ** 2 + (a.z - at.z) ** 2 - (b.x - at.x) ** 2 - (b.z - at.z) ** 2 || (a.id < b.id ? -1 : 1);
