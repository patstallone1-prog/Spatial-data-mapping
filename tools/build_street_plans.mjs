// docs/street-plans/: the kerb corners worked out ahead for every junction of the page (docs/184), so that a player's
// page reads them. From an export that stops once they are planned, some twenty minutes, in two steps:
//
//   node --max-old-space-size=8000 tools/unreal/export_tiles.mjs --out <scratch> --only "-7:-3" --no-store --no-rooms --ground-only --street-plans <rows.json>
//   node tools/build_street_plans.mjs <rows.json>
//
// tests/street_plans.test.mjs fails when the streets or the rules have changed and this was not run again.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLANS, tileOf } from "../docs/street-plans.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest("hex").slice(0, 16); };
const between = (text, a, b) => { const i = text.indexOf(a), j = text.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`no ${a}`); return text.slice(i, j); };
//: The code without its whole lines of comment: a rule told otherwise is the same rule, and twenty minutes to make again.
export const codeOf = (text) => text.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
/** What the plans hang on, told apart: the streets of the map, and the rules they are worked out by. */
export function madeFrom(root = ROOT) {
  const text = (f) => readFileSync(resolve(root, f), "utf8"), ways = JSON.parse(text("docs/sf-corridor-3d.json")).ways.filter((w) => w.kind === "street");
  const module19 = text("src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js");
  return { streets: sha(...ways.map((w) => JSON.stringify(w))), rules: sha(...[text("docs/street-outline.mjs"), text("docs/crossing-ramps.mjs"), text("docs/turning-lanes.mjs"), between(module19, "function streetRoads()", "//: The strip between a street's walk"), between(module19, "function* planStreetCornersSteps", "//: The height of the walk at (x, z)")].map(codeOf)) };
}
/** Rows ([packSpot]) as files under ``into``, the old ones gone. Returns the index. */
export function writePlans(rows, into, made) {
  const tiles = new Map();
  for (const row of rows) { const t = tileOf(...row.at); if (!tiles.has(t)) tiles.set(t, []); tiles.get(t).push(row); }
  mkdirSync(into, { recursive: true });
  for (const f of readdirSync(into)) if (/^-?\d+_-?\d+\.json$/.test(f)) rmSync(resolve(into, f));
  const index = { schema: PLANS.schema, made_from: made, junctions: rows.length, tiles: {} };
  for (const [t, list] of [...tiles].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const text = JSON.stringify({ rows: list });
    writeFileSync(resolve(into, `${t}.json`), text);
    index.tiles[t] = { junctions: list.length, bytes: text.length, sha: sha(text) };
  }
  writeFileSync(resolve(into, "index.json"), `${JSON.stringify(index, null, 1)}\n`);
  return index;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from, into = resolve(ROOT, "docs/street-plans")] = process.argv.slice(2), index = writePlans(JSON.parse(readFileSync(from)), into, madeFrom()), sizes = Object.values(index.tiles).map((t) => t.bytes).sort((a, b) => a - b);
  console.log(`${index.junctions} junctions in ${sizes.length} files, ${(sizes.reduce((s, v) => s + v, 0) / 1e6).toFixed(1)} MB; the largest ${(sizes.at(-1) / 1e3).toFixed(0)} kB`);
}
