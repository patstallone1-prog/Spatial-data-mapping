// Room for new squares of the city in the far city that stands: what of its pieces lies on them is cut away, exactly at their
// lines (docs/188-unreal-far-city-and-bay.md). Only pieces that change are written; no page is asked again.
//
//   node tools/unreal/far_open.mjs "<ix:iz;...>" <out folder> <far city folder> [more folders ...]
//        [--houses edge-houses.json]   the new squares' houses that stand over their outer line, whole: the far halves go too
//        [--whole far_house]           every piece of that sort is written, changed or not (for KERBSIDE_FAR_ONLY=far_house)
// A later folder takes the place of an earlier one for the sorts it has, as it did in the map (shore, then edge houses).
// Laid by far_city_setup.py with KERBSIDE_FAR_ONLY=listed.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Piece, TILE_M, glb, outsideBuilt } from "./far_city.mjs";
import { edgeIndex } from "./far_edge.mjs";
import { readGlb } from "./far_shore.mjs";

const sort = (file) => file.split("_").slice(0, 2).join("_");
//: The pieces that stand: { file: { row, folder } }.
export function standing(folders) {
  const out = new Map();
  for (const folder of folders) {
    const { pieces } = JSON.parse(fs.readFileSync(path.join(folder, "far_city.json"))), sorts = new Set(pieces.map((p) => sort(p.file)));
    for (const file of [...out.keys()]) if (sorts.has(sort(file))) out.delete(file);
    for (const row of pieces) out.set(row.file, { row, folder });
  }
  return out;
}
//: A piece's triangles without what lies on the squares (`open`: a Set of "ix:iz") or is one of the houses' own: null where nothing does.
export function opened(triangles, open, isHouse = () => false) {
  let cut = 0; const kept = [];
  for (const t of triangles) {
    if (isHouse(t)) { cut += 1; continue; }
    const rest = outsideBuilt(t, open);
    if (rest.length === 1 && rest[0] === t) kept.push(t); else { cut += 1; kept.push(...rest); }
  }
  return cut ? { kept, cut } : null;
}

function main(list, out, folders, { houses, whole }) {
  const open = new Set(list.split(";").filter(Boolean)), rows = [], gone = [], own = houses ? edgeIndex(((d) => d.houses || d)(JSON.parse(fs.readFileSync(houses)))) : () => null; let cut = 0, first = null;
  if (![...open].every((t) => /^-?\d+:-?\d+$/.test(t)) || !open.size) throw new Error(`squares, please: ${list}`);
  if (folders.some((f) => path.resolve(f) === path.resolve(out))) throw new Error("not over the pieces that stand");
  fs.mkdirSync(out, { recursive: true });
  for (const { row, folder } of standing(folders).values()) {
    first ||= JSON.parse(fs.readFileSync(path.join(folders[0], "far_city.json")));
    // (The sheet of sea has no colour of a shore: cut like the rest, where a new square lies on it.)
    const m = readGlb(fs.readFileSync(path.join(folder, row.file))), got = opened(m.triangles, open, row.material === "far_house" ? own : undefined);
    if (!got && row.material !== whole) continue;
    cut += got?.cut || 0; const piece = new Piece(); for (const t of got ? got.kept : m.triangles) piece.add(t);
    if (!piece.I.length) { gone.push(path.basename(row.file, ".glb")); continue; }
    const bytes = glb(piece, row.origin, path.basename(row.file, ".glb"), row.material);
    fs.writeFileSync(path.join(out, row.file), bytes); rows.push({ ...row, triangles: piece.I.length / 3, bytes: bytes.length });
  }
  const facade = folders.map((f) => path.join(f, "facade.png")).filter((f) => fs.existsSync(f)).pop(); if (facade) fs.copyFileSync(facade, path.join(out, "facade.png"));
  fs.writeFileSync(path.join(out, "far_city.json"), JSON.stringify({ ...first, tile_m: TILE_M, tiles: [...new Set([...first.tiles, ...open])], counts: {}, pieces: rows, gone, triangles: rows.reduce((n, r) => n + r.triangles, 0), bytes: rows.reduce((n, r) => n + r.bytes, 0) }, null, 1));
  console.log(JSON.stringify({ squares: open.size, pieces: rows.length, gone, triangles_cut: cut }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), take = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; }, how = { houses: take("--houses"), whole: take("--whole") }, [list, out, ...folders] = args;
  if (!folders.length) { console.error('far_open.mjs "<ix:iz;...>" <out folder> <far city folder> [...]'); process.exit(2); }
  main(list, out, folders, how);
}
