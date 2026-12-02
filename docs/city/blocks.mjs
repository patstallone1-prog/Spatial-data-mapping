// Each block's own day: what is on it decides when it is busy. A block of restaurants fills at
// lunch and again at dinner, a bar street late, a school's at the bell (in at eight, out at three),
// offices at the rush hours and lunch, a park in the daylight (more at the weekend), a stop at the
// commute, homes in the morning and evening -- in proportion to how much of each the block and the
// blocks round it hold (the census-counted residents, the real tenants), not one curve and a
// "busy area" multiplier for everywhere.
//
// Blocks are ~100 m squares of longitude and latitude (``cellOf``). The fingerprints are built
// once from the city's record (tools/build_city_blocks.mjs -> docs/city/blocks.json: the same for
// every browser and the server); the page and the fleet read them (``attachBlocks``). Where a home
// has no fingerprint (another region), the rules' density and hotspots are used as before.
// Pure (tests/city_blocks.test.mjs).

//: The squares: so many degrees of longitude and latitude (about 100 m each at 37.8 N).
export const CELL = { lon: 0.00114, lat: 0.0009 };
export const cellOf = (lon, lat) => `${Math.floor(lon / CELL.lon)},${Math.floor(lat / CELL.lat)}`;

//: What a place adds to its block, by its keys: one count of the first that applies.
export function categoryOf(keys, curveByKind = {}) {
  const has = (k) => (keys.has ? keys.has(k) : keys.includes(k));
  const list = keys.has ? [...keys] : keys;
  if (has("use:school")) return "school";
  if (has("use:park")) return "park";
  const shops = list.filter((k) => k.startsWith("shop:")).map((k) => k.slice(5));
  if (shops.some((s) => curveByKind[s] === "night")) return "night";
  if (shops.some((s) => s === "cafe" || s === "bakery")) return "cafe";
  if (shops.some((s) => curveByKind[s] === "food") || has("use:restaurant")) return "food";
  if (shops.some((s) => curveByKind[s] === "grocery")) return "grocery";
  if (has("use:office")) return "office";
  if (has("use:hotel")) return "hotel";
  if (shops.length) return "retail";
  if (has("use:civic")) return "civic";
  return null;
}

//: Each kind of thing's day: how many people it brings to the street, by the hour (0-1 shapes;
//: the shops' are the rules' business.hour_curves). School: in at 7:45-8:30, out at 2:45-3:30, a
//: few after; offices: the rush hours and lunch; a park: the daylight; a stop: the commute; homes:
//: out in the morning, back and out again in the evening.
export const SHAPES = {
  school: [0, 0, 0, 0, 0, 0, 0, 0.35, 1, 0.15, 0.08, 0.1, 0.15, 0.1, 0.25, 1, 0.45, 0.15, 0.05, 0, 0, 0, 0, 0],
  office: [0, 0, 0, 0, 0, 0, 0.05, 0.4, 0.9, 0.4, 0.25, 0.45, 0.8, 0.5, 0.3, 0.3, 0.45, 0.85, 0.55, 0.2, 0.08, 0.03, 0, 0],
  park: [0, 0, 0, 0, 0, 0.03, 0.15, 0.35, 0.45, 0.55, 0.7, 0.8, 0.9, 0.95, 1, 1, 0.95, 0.85, 0.65, 0.35, 0.12, 0.04, 0, 0],
  hotel: [0.1, 0.05, 0.02, 0.02, 0.02, 0.05, 0.2, 0.5, 0.7, 0.6, 0.5, 0.5, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2],
  civic: [0, 0, 0, 0, 0, 0, 0.02, 0.1, 0.5, 0.8, 0.9, 0.9, 0.8, 0.9, 0.9, 0.8, 0.6, 0.3, 0.1, 0.05, 0, 0, 0, 0],
  transit: [0.03, 0.02, 0.01, 0.01, 0.02, 0.1, 0.35, 0.85, 1, 0.6, 0.4, 0.4, 0.45, 0.45, 0.45, 0.55, 0.75, 1, 0.85, 0.5, 0.35, 0.25, 0.15, 0.08],
  home: [0.02, 0.01, 0.01, 0.01, 0.02, 0.05, 0.2, 0.6, 0.85, 0.5, 0.35, 0.35, 0.4, 0.35, 0.35, 0.4, 0.5, 0.75, 0.9, 0.75, 0.5, 0.3, 0.12, 0.05],
};
//: How many people one of each brings at its busiest hour, against a household's one (a rough
//: scale: a restaurant fills a dozen seats, a school its hundreds at the bell, a stop its riders).
export const PULL = { food: 12, cafe: 10, night: 14, grocery: 16, retail: 6, office: 10, school: 60, park: 25, hotel: 8, civic: 8, transit: 6, home: 0.35 };
//: Which shape a category's day has.
const shapeOf = (R, cat) => SHAPES[cat] || R.business.hour_curves[{ food: "food", cafe: "food", night: "night", grocery: "grocery", retail: "retail" }[cat]] || SHAPES.home;

//: The fingerprints of a district: ``places`` ({lon, lat, keys}), ``residents`` (home id -> real
//: residents, the ledger) and ``stops`` ({lon, lat, routes}: transit calling). Each block is
//: itself and the eight round it (a corner shop is the next block's too). Returns {cell: {n:
//: counts, residents, curve[24] (people the block draws, by the hour), tags, peak}}.
export function fingerprints(R, { places = [], residents = new Map(), stops = [] }) {
  const raw = new Map();
  const at = (lon, lat) => { const k = cellOf(lon, lat); if (!raw.has(k)) raw.set(k, { n: {}, residents: 0 }); return raw.get(k); };
  for (const p of places) {
    if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
    const c = at(p.lon, p.lat);
    const cat = categoryOf(p.keys || [], R.business.curve_by_kind);
    if (cat) c.n[cat] = (c.n[cat] || 0) + 1;
    const res = residents.get?.(String(p.id)) ?? residents[p.id];
    if (res) c.residents += res;
  }
  for (const s of stops) if (Number.isFinite(s.lon)) { const c = at(s.lon, s.lat); c.n.transit = (c.n.transit || 0) + (s.routes || 1); }
  const out = {};
  for (const key of raw.keys()) {
    const [i, j] = key.split(",").map(Number), n = {}, here = raw.get(key);
    let res = 0;
    for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) {
      const c = raw.get(`${i + di},${j + dj}`);
      if (!c) continue;
      // (The block itself in full, its neighbours by half.)
      const w = di === 0 && dj === 0 ? 1 : 0.5;
      for (const [k, v] of Object.entries(c.n)) n[k] = (n[k] || 0) + v * w;
      res += c.residents * w;
    }
    const curve = new Array(24).fill(0);
    for (const [cat, v] of Object.entries(n)) { const s = shapeOf(R, cat); for (let h = 0; h < 24; h += 1) curve[h] += v * PULL[cat] * s[h]; }
    for (let h = 0; h < 24; h += 1) curve[h] += res * PULL.home * SHAPES.home[h];
    out[key] = { n: Object.fromEntries(Object.entries(here.n).map(([k, v]) => [k, Math.round(v * 10) / 10])), residents: Math.round(here.residents),
      around: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Math.round(v * 10) / 10])), around_residents: Math.round(res),
      curve: curve.map((x) => Math.round(x * 10) / 10), tags: tagsOf(here.n, n, here.residents), peak: peakOf(curve) };
  }
  return out;
}
//: What a block is, in a word or three: of what is ON it (``here``), what draws the most people
//: over its day -- the neighbours' only weighing in -- and a school always (its bell is the
//: block's day); "residential" where homes outdraw the rest or there is nothing else.
export function tagsOf(here, around, residents) {
  const score = (n, cat) => (n[cat] || 0) * (PULL[cat] || 1) * (cat === "night" ? 0.8 : 1);
  const groups = { dining: ["food", "cafe"], nightlife: ["night"], shopping: ["retail", "grocery"], offices: ["office"], park: ["park"], transit: ["transit"], hotels: ["hotel"], civic: ["civic"] };
  const day = {};
  for (const [tag, cats] of Object.entries(groups)) if (cats.some((c) => here[c] > 0)) day[tag] = cats.reduce((s, c) => s + score(here, c) + 0.25 * score(around, c), 0);
  const homes = residents * PULL.home;
  const sorted = Object.entries(day).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const out = sorted.filter(([, v], i) => i === 0 || v >= sorted[0][1] * 0.35).slice(0, 3).map(([k]) => k);
  if (here.school > 0) out.unshift("school");
  if (!out.length || homes > (sorted[0]?.[1] || 0)) out.push("residential");
  return [...new Set(out)].slice(0, 3);
}
//: The block's busiest stretch: [from, to] hours where it is within a fifth of its top.
export function peakOf(curve) {
  const top = Math.max(...curve);
  if (!(top > 0)) return null;
  const h = curve.indexOf(top);
  let a = h, b = h;
  while (a > 0 && curve[a - 1] >= top * 0.8) a -= 1;
  while (b < 23 && curve[b + 1] >= top * 0.8) b += 1;
  return [a, b + 1];
}

//: The record (docs/city/blocks.json) put where the rules are, once: with each block's
//: ``amenity`` -- how much of the district's errands, meals and evenings are within a block or
//: two (its shops, cafés, restaurants, bars, near) -- as a rank 0..1 among the blocks people live on.
export function attachBlocks(R, json) {
  const cells = json?.cells ? new Map(Object.entries(json.cells)) : null;
  if (cells) {
    const score = (c) => (c.around.food || 0) + (c.around.cafe || 0) + (c.around.night || 0) + (c.around.grocery || 0) * 1.5 + (c.around.retail || 0) * 0.6 + (c.around.park || 0) * 0.5;
    const lived = [...cells.values()].filter((c) => c.residents > 0).map(score).sort((a, b) => a - b);
    for (const c of cells.values()) {
      const s = score(c);
      let lo = 0, hi = lived.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (lived[m] < s) lo = m + 1; else hi = m; }
      c.amenity = lived.length ? lo / lived.length : 0.5;
    }
  }
  Object.defineProperty(R, "blocks", { value: cells ? Object.freeze({ cells, basis: json.basis || "" }) : null, enumerable: false, configurable: true });
  return R.blocks;
}
//: The block at a longitude and latitude, or null where there is no fingerprint.
export function blockAt(R, lon, lat) {
  if (!R?.blocks || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return R.blocks.cells.get(cellOf(lon, lat)) || null;
}
//: How readily a resident of the block goes out (rules.json density.block_outgoing [lo, hi]): by
//: how much there is to go out to within a block or two -- a flat over Chestnut Street's cafés
//: more than a house on a quiet street by the water. Null without a fingerprint.
export function outgoingOf(R, block) {
  const O = R.density?.block_outgoing;
  if (!block || !O || !Number.isFinite(block.amenity)) return null;
  return O[0] + (O[1] - O[0]) * block.amenity;
}
//: How strongly a place draws a visitor at ``hour``: its kind's day (the shops' hour curves, the
//: shapes here) at that hour, times how many it holds. 0 for a place nobody visits.
export function drawAt(R, place, hour) {
  const cat = categoryOf(place.keys || [], R.business.curve_by_kind);
  if (!cat || cat === "school" || cat === "park") return 0;
  return shapeOf(R, cat)[Math.floor(hour) % 24] * (PULL[cat] || 1);
}
//: The block in words for the people panel: "dining and shopping; busiest 12:00-14:00".
export function describeBlock(block) {
  if (!block) return "";
  const pk = block.peak ? `; busiest ${String(block.peak[0]).padStart(2, "0")}:00–${String(block.peak[1] % 24).padStart(2, "0")}:00` : "";
  return `${block.tags.join(", ")}${pk}`;
}
