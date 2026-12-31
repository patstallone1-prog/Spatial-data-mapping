// The places everybody in the city knows, for the corner map and the phone's Maps (docs/198-corner-map.md): its
// sights and its parks, by the names the game has for them (docs/heroes.json, docs/sf-corridor-parks.json,
// docs/city/events.mjs), and of the city's own places the big shops, petrol, theatres, libraries and fire stations.
// And which few of them all are shown: chosen so that two nearly as near as each other do not take turns.
import { doorOf, pic, placeLabel } from "./phone-parts.mjs";

//: [id, name, [lon, lat] where you go to be at it, how much it counts (it is shown this many times further off than
//: a corner shop's worth), how near is there (m)]. tests/live_corner_map.test.mjs holds them against the files they are from.
export const SIGHTS = [
  ["palace", "Palace of Fine Arts", [-122.448, 37.8025], 3, 60], ["marina-green", "Marina Green", [-122.4392, 37.8063], 3, 70],
  ["fort-mason", "Fort Mason Center", [-122.4308771, 37.806555], 3, 30], ["ghirardelli", "Ghirardelli Square", [-122.4230351, 37.8062614], 3, 25],
  ["lombard", "Lombard Street", [-122.4188132, 37.8021014], 3, 40], ["maritime", "National Maritime Museum", [-122.4239218, 37.8065117], 2, 25],
  ["aquatic", "Aquatic Park", [-122.4231299, 37.8068932], 2, 40], ["buena-vista", "The Buena Vista", [-122.4206341, 37.8065216], 2, 18],
  ["octagon", "McElroy Octagon House", [-122.4272379, 37.7977831], 1.6, 20], ["haas", "Haas-Lilienthal House", [-122.4247182, 37.7932897], 1.6, 20],
  ["spreckels", "Spreckels Mansion", [-122.4274424, 37.792568], 2, 25], ["whittier", "Whittier Mansion", [-122.4293987, 37.7932242], 1.4, 20],
  ["bourn", "Bourn Mansion", [-122.433103, 37.7941128], 1.4, 20], ["flood", "Flood Mansion", [-122.433952, 37.7944995], 1.6, 25],
  ["doubtfire", "Mrs. Doubtfire House", [-122.4364266, 37.7938995], 1.8, 18], ["atherton", "The Atherton House", [-122.4270666, 37.7898911], 1.4, 18],
  ["sherith", "Temple Sherith Israel", [-122.431938, 37.7892684], 1.4, 25], ["calvary", "Calvary Presbyterian Church", [-122.4346846, 37.7926779], 1.4, 25],
  ["swedenborgian", "Swedenborgian Church", [-122.4460949, 37.7903275], 1.4, 20],
  ["moscone", "Moscone Rec Center", [-122.43308, 37.80203], 2, 60], ["alta-plaza", "Alta Plaza Park", [-122.43761, 37.79089], 2.4, 60],
  ["lafayette", "Lafayette Park", [-122.42759, 37.79133], 2.4, 60], ["francisco", "Francisco Park", [-122.42085, 37.80405], 1.6, 45], ["washington", "Washington Square", [-122.4107, 37.80097], 2.4, 45],
].map(([id, name, at, weight, near]) => ({ id: `sight:${id}`, name, at, weight, near }));

//: What of the city's own places counts: [what it is by, picture, weight]. The first that fits.
const KINDS = [
  [(p) => p.shops?.[0] === "grocery" || (p.shops?.includes("grocery") && p.shops.length === 1), "groceries", 1.5],
  [(p) => p.shops?.includes("fuel"), "cars", 1],
  [(p) => /\bTheat(re|er)$/i.test(p.name || ""), "place", 1.2],
  [(p) => p.use === "civic" && /\bLibrary$/i.test(p.name || ""), "building", 1],
  [(p) => p.use === "civic" && /\bFire Station\b/i.test(p.name || ""), "building", 1],
];

const MADE = new WeakMap();
//: All of them where the page has them, made once a city: [{id, x, z, name, weight, near, icon, tint, kind}].
export function sightsOf(o) {
  const had = o.places && MADE.get(o.places); if (had) return had;
  const out = SIGHTS.map(({ at, ...s }) => ({ ...s, ...(o.toXZ?.(at[0], at[1]) || {}), kind: "sight", ...pic("sight") })).filter((s) => Number.isFinite(s.x));
  for (const p of o.places?.values?.() || []) {
    if (!p.name || /^\d/.test(p.name)) continue;
    const k = KINDS.find(([is]) => is(p)); if (!k) continue;
    out.push({ id: `shop:${p.id}`, ...doorOf(p), name: placeLabel(o.R, p), weight: k[2], near: 0, kind: "place", ...pic(k[1]) });
  }
  if (o.places && o.toXZ) MADE.set(o.places, out);
  return out;
}
export const sightOf = (o, id) => sightsOf(o).find((s) => s.id === id) || null;

//: How far off a place still counts as near you (m), for one of weight 1; two of them are not shown closer together than
//: APART_M; and what is shown already is held on to: another must be nearer by KEEP of the way and KEEP_M more to take its place.
export const NEAR_M = 520, APART_M = 90, KEEP = 0.72, KEEP_M = 25;
//: The ``n`` nearest of a list to ``at``, by how much each counts, those of ``had`` (a set of ids) held on to; clear of ``taken``.
export function steady(list, n, at, had, { most = Infinity, taken = [] } = {}) {
  const scored = [];
  for (const q of list) {
    const d = Math.hypot(q.x - at.x, q.z - at.z) / (q.weight || 1), kept = had.has(q.id);
    if (d < most * (kept ? 1.2 : 1)) scored.push({ q, s: kept ? d * KEEP - KEEP_M : d });
  }
  scored.sort((a, b) => a.s - b.s || (a.q.id < b.q.id ? -1 : 1));
  const out = [];
  for (const { q } of scored) {
    if (out.length >= n) break;
    // (What is yours is never left out for standing beside something: only the city's own keep apart.)
    if ([...taken, ...out].some((t) => t.id === q.id || (!q.mine && Math.hypot(t.x - q.x, t.z - q.z) < APART_M))) continue;
    out.push(q);
  }
  return out;
}
//: The marks of the map, three at most: the one you are being shown the way to, then what is yours, then the city's. Two at most
//: are yours while there is anything of the city's near, so that something changes as you go.
export function chooseMarks({ mine = [], sights = [], goal = null, at, had = new Set(), most = 3 }) {
  const out = goal ? [goal] : [], left = () => most - out.length;
  const own = steady(mine.map((q) => ({ ...q, mine: true })), left(), at, had, { taken: out });
  const city = steady(sights, left(), at, had, { most: NEAR_M, taken: out });
  const isMine = goal && mine.some((q) => q.id === goal.id) ? 1 : 0;
  const share = city.length ? Math.max(0, 2 - isMine) : left();
  out.push(...own.slice(0, share));
  for (const q of steady(sights, left(), at, had, { most: NEAR_M, taken: out })) out.push(q);
  for (const q of own) if (left() > 0 && !out.some((t) => t.id === q.id)) out.push(q);
  return out;
}
