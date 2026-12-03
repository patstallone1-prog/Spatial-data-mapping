// The City's blocks' fingerprints (docs/city/blocks.mjs): from the server's record of the district's
// places (server/city/canon/marina.json), each home's real residents (fleet.mjs occupancyOf, by its
// census tract: docs/city/neighbourhoods.json) and the bus stops (docs/city/muni-routes.json).
// Writes docs/city/blocks.json. Run again when any of those change:
//
//     node tools/build_city_blocks.mjs
import { readFileSync, writeFileSync } from "node:fs";

import { CELL, fingerprints } from "../docs/city/blocks.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { occupancyOf } from "../docs/city/fleet.mjs";
import { attachNeighbourhoods, tractAt } from "../docs/city/neighbourhoods.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const R = loadRules(read("../docs/city/rules.json"));
attachNeighbourhoods(R, read("../docs/city/neighbourhoods.json"));
const canon = read("../server/city/canon/marina.json");
const places = canon.places.map((p) => ({ ...p, keys: new Set(p.keys || []) }));
const residents = new Map();
for (const p of places) if (p.use === "residential") residents.set(String(p.id), occupancyOf(R, p, tractAt(R, p.lon, p.lat)).residents);
// A stop counts once for each line and way calling at it.
const stops = new Map();
for (const line of read("../docs/city/muni-routes.json").lines) for (const s of line.stops || []) {
  const k = s.id ?? `${s.lat},${s.lon}`;
  if (!stops.has(k)) stops.set(k, { lon: s.lon, lat: s.lat, routes: 0 });
  stops.get(k).routes += 1;
}
const cells = fingerprints(R, { places, residents, stops: [...stops.values()] });
const out = {
  schema: "kerbside.city_blocks/1",
  basis: "Each ~100 m block's own day (docs/city/blocks.mjs): what is on it and round it -- the real tenants by kind, schools, parks, " +
    "offices, hotels, bus lines calling, and the census-counted residents -- each with its day's shape, summed to the people the block draws by the hour. " +
    "From server/city/canon/marina.json, docs/city/neighbourhoods.json and docs/city/muni-routes.json (tools/build_city_blocks.mjs).",
  cell: CELL,
  cells,
};
writeFileSync(new URL("../docs/city/blocks.json", import.meta.url), JSON.stringify(out) + "\n");
const tags = {};
for (const c of Object.values(cells)) for (const t of c.tags) tags[t] = (tags[t] || 0) + 1;
console.log(`${Object.keys(cells).length} blocks; tagged ${JSON.stringify(tags)}`);
