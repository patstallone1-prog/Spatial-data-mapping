// The roads for corner_trial.mjs and edge_audit.py: the page's own, as its corners are planned from (roads.json beside the
// shapes). The page's come from an export that stops there, eleven minutes in:
//
//   node tools/unreal/export_tiles.mjs --only "-7:-3" --street-roads <page roads.json>
//   node tools/dev/trial_roads.mjs <page roads.json> <shapes folder>
//
// (Taken off the road as drawn, before, they were wrong wherever an old corner patch lay on it: a third of the faults
// counted were the copy's own.)
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bulbRings, roadRing } from "../../docs/street-outline.mjs";

const [from, into] = process.argv.slice(2), page = JSON.parse(readFileSync(from)), { roads, nodes, bulbs } = page;
const inside = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
// Each kerb extension as ground, as far in as the roads about it go (the outline works it out for itself).
const bulb_rings = bulbs.flatMap(({ K, sides }) => {
  const near = roads.flatMap((l) => l.slice(1).map((q, i) => [l[i], q])).filter((s) => Math.min(s[0][0], s[1][0]) - 30 < K[0] && Math.max(s[0][0], s[1][0]) + 30 > K[0] && Math.min(s[0][1], s[1][1]) - 30 < K[1] && Math.max(s[0][1], s[1][1]) + 30 > K[1]).map((s) => roadRing(s)).filter(Boolean);
  return bulbRings(K, sides, (x, z) => near.some((r) => inside(x, z, r)));
});
writeFileSync(resolve(into, "roads.json"), JSON.stringify({ ...page, bulb_rings, rings: [] }));
console.log(JSON.stringify({ roads: roads.length, nodes: nodes.length, extensions: bulbs.length, rings: bulb_rings.length }));
