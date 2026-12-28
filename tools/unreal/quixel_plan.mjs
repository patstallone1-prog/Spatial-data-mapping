// Which Quixel tree each tree of an export is in Unreal, and how it stands (docs/189-megascans-trees.md):
//
//   node tools/unreal/quixel_plan.mjs <trees.json> <export folder> [<export folder> ...]
//
// The choice is the page's own (docs/megascans-trees.mjs: the nearest species, the form nearest its height, the slim
// crown on a narrow sidewalk or beside a house), made from what the exporter wrote of each tree. Written beside each
// export's extras as trees/tile_<ix>_<iz>.json, which quixel_trees.py plants.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drawnHeight, kindFor, labelOf, partsOf, tintOf } from "../../docs/megascans-trees.mjs";

//: A grove's square (m): the city's streaming squares (cells.mjs CELL_M, streaming_setup.py CELL_CM).
export const CELL_M = 125;
//: How far under the ground a trunk starts (m), so that none hangs on a slope.
export const SINK_M = 0.03;

//: What a tree that is in no survey is called.
export const UNSURVEYED = "Tree(s) :: not in the survey";

//: One tree of an export's extras ([x, base y, z, yaw, height, radius, kind, facts, ground y where it has no facts]) as Unreal stands it.
export function standing(row, set) {
  const [x, y, z, yaw, high, , , told, under] = row;
  // (A tree the page stands that is in no survey: by its height alone, and said to be so.)
  const facts = told || (high > 0 ? { id: `${x}:${z}`, p: [x, z], species: UNSURVEYED, h: high, ground_y: under } : null);
  if (!facts) return null;
  const clear = facts.clear_m === undefined ? null : (r) => r <= facts.clear_m, kind = kindFor(facts, set, { clear });
  if (!kind) return null;
  const { kit, form } = partsOf(kind), L = labelOf(facts, kind, set), scale = drawnHeight(facts) / set.index.kits[kit].forms[form].height_m;
  return { kind, x, y: +((facts.ground_y ?? y) - SINK_M).toFixed(3), z, yaw, scale: +scale.toFixed(4), tint: tintOf(facts).map((v) => +v.toFixed(3)),
    species: L.common ? `${L.species} (${L.common})` : L.species, quixel: `${L.quixel} (${L.quixel_species}), ${form}`, id: L.id };
}
//: A tile's trees by square and by shape: { cells: { "cx:cz": { kind: [tree...] } }, left: how many could not be told }.
export function planTile(trees, set) {
  const cells = {}; let left = 0;
  for (const row of trees) {
    const t = standing(row, set);
    if (!t) { left += 1; continue; }
    const c = cells[`${Math.floor(t.x / CELL_M)}:${Math.floor(t.z / CELL_M)}`] ||= {};
    (c[t.kind] ||= []).push([t.x, t.y, t.z, t.yaw, t.scale, ...t.tint, t.species, t.quixel, t.id]);
  }
  return { schema: "kerbside.grove/1", units: "metres, y up; yaw degrees about up; tint linear", cell_m: CELL_M, trees: "x, y, z, yaw, scale, red, green, blue, species, drawn as, the city's id", cells, left };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [index, ...exports] = process.argv.slice(2), set = { index: JSON.parse(readFileSync(index, "utf8")) }, count = {}; let all = 0, left = 0;
  for (const from of exports) {
    const manifest = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
    mkdirSync(join(from, "trees"), { recursive: true });
    for (const tile of manifest.tiles) {
      const trees = tile.extras ? JSON.parse(readFileSync(join(from, tile.extras.file), "utf8")).trees || [] : [], plan = planTile(trees, set);
      writeFileSync(join(from, "trees", `tile_${tile.ix}_${tile.iz}.json`), JSON.stringify(plan));
      all += trees.length; left += plan.left;
      for (const c of Object.values(plan.cells)) for (const [kind, list] of Object.entries(c)) count[kind] = (count[kind] || 0) + list.length;
    }
  }
  console.log(`${all} trees, ${left} left as they were, ${Object.keys(count).length} shapes in use; ${JSON.stringify(Object.entries(count).reduce((o, [k, n]) => { const kit = k.split(":")[1]; o[kit] = (o[kit] || 0) + n; return o; }, {}))}`);
}
