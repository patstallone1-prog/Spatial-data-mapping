// Which way the traffic runs, hour by hour: the city's drives of a day as planned (fleet.mjs),
// each a way across the district (east or west, north or south) and in or out of it. A street with
// a rush has a main direction; this says how much of the traffic goes the other way. Read only:
// tests/city_tide.test.mjs holds the least of them to rules.json density.commuters.against_min.

//: The pairs of ways a drive can go. ``edge``: into the district or out of it.
export const WAYS = { edge: ["in", "out"], across: ["east", "west"], along: ["north", "south"] };

//: One drive's ways: {edge, across, along}, each null where it goes neither (a drive across the
//: map's own middle has no edge way; one more north than east has no ``across``).
export function waysOf(from, to, { gateFrom = false, gateTo = false } = {}) {
  const dx = to.x - from.x, dz = to.z - from.z, flat = Math.abs(dx) >= Math.abs(dz);
  return { edge: gateFrom === gateTo ? null : gateFrom ? "in" : "out",
    across: flat && dx ? (dx > 0 ? "east" : "west") : null, along: !flat && dz ? (dz > 0 ? "south" : "north") : null };
}

//: The day's drives of ``people`` by the hour they set off in: 24 of {in, out, east, ...} counts.
//: ``toGame``: a leg's minute as the game's (clock.mjs), where the day was planned on another clock.
export function tideOf(city, people, t, { toGame = (m) => m, where = null } = {}) {
  const hours = Array.from({ length: 24 }, () => ({ in: 0, out: 0, east: 0, west: 0, north: 0, south: 0, drives: 0 }));
  const at = (id) => (typeof id === "number" ? city.streets.nodes[id] : city.roster.places.get(id));
  for (const p of people) {
    for (const s of city.planOf(p, t).drives) {
      if (s.kind !== "go" || s.unseen || s.cab) continue;
      const A = at(s.from), B = at(s.to);
      if (!A || !B || (where && !where(A, B, s, p))) continue;
      const h = hours[((Math.floor(toGame(s.t0) / 60) % 24) + 24) % 24], w = waysOf(A, B, { gateFrom: typeof s.from === "number", gateTo: typeof s.to === "number" });
      h.drives += 1;
      for (const k of Object.keys(WAYS)) if (w[k]) h[w[k]] += 1;
    }
  }
  return hours;
}

//: The share of ``hours`` (a run of them added together) that goes against the main direction of
//: each pair of ways, and how many drives that is out of: {edge: {share, main, n}, ...}.
export function against(hours) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(WAYS)) {
    const x = hours.reduce((s, h) => s + h[a], 0), y = hours.reduce((s, h) => s + h[b], 0), n = x + y;
    out[k] = { share: n ? Math.min(x, y) / n : null, main: x >= y ? a : b, n };
  }
  return out;
}
