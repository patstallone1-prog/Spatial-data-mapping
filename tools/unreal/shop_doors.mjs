// The shop doors that open in the Unreal city, for the live city's list of jobs (server/live/jobs.mjs):
//   node tools/unreal/shop_doors.mjs [--homes] <export dir> [<export dir> ...]
// --homes: the homes' own front doors instead (server/live/home-doors.json; serve.mjs homeDoor).
// Each is a folder with doors/tile_x_z.json in it, as the exporter writes them (doors.mjs); a later one's tile
// takes an earlier one's place. Only the doors marked "opens" have a room you can walk into: the rest are drawn shut.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OUT = fileURLToPath(new URL("../../server/live/shop-doors.json", import.meta.url)), HOMES = fileURLToPath(new URL("../../server/live/home-doors.json", import.meta.url));
//: {building: [[x, z, into x, into z], ...]} (the page's metres) of one tile's rows.
export function openShops(rows, kind = "shop") {
  const out = {}, r = (v, k = 100) => Math.round(v * k) / k + 0;
  for (const d of rows || []) if (d.kind === kind && d.state === "opens") (out[d.building] ||= []).push([r(d.at[0]), r(d.at[2]), r(d.into[0], 1000), r(d.into[1], 1000)]);
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const homes = process.argv.includes("--homes"), kind = homes ? "home" : "shop", tiles = new Map();
  for (const dir of process.argv.slice(2).filter((a) => a !== "--homes")) { const at = resolve(dir, "doors"); if (existsSync(at)) for (const f of readdirSync(at)) if (/^tile_.*\.json$/.test(f)) tiles.set(f.slice(5, -5).replace("_", ":"), openShops(JSON.parse(readFileSync(resolve(at, f), "utf8")).doors, kind)); }
  const built = JSON.parse(readFileSync(new URL("./city-tiles.json", import.meta.url), "utf8")), shops = {};
  for (const t of built) for (const [id, doors] of Object.entries(tiles.get(t) || {})) (shops[id] ||= []).push(...doors);
  writeFileSync(homes ? HOMES : OUT, `${JSON.stringify({ schema: `kerbside.${kind}_doors/1`, tiles: built.filter((t) => tiles.has(t)), [`${kind}s`]: shops }).replace(/(\]\],)/g, "$1\n")}\n`);
  console.log(`${Object.keys(shops).length} ${kind}s that open, ${built.filter((t) => !tiles.has(t)).join(" ") || "no tile"} without a doors file`);
}
