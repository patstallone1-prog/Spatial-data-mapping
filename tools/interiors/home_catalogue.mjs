// The new homes' pieces for the home editor (docs/230-homes.md): tools/unreal/home-pieces-2.json from the furnisher's own list.
//
//   node tools/interiors/home_catalogue.mjs
//
// What is built in (kitchen cabinets, lamps on the ceiling, house numbers) is listed too, so that it is drawn and found, but not offered.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { meshName } from "./home_rooms.mjs";

const HERE = new URL("../../", import.meta.url), P = JSON.parse(readFileSync(new URL("src/smc/interiors/homes/pieces.json", HERE), "utf8"));
//: As the plan names them (furnish.py record), and kinds the old list has no word for.
export const KIND = { sectional: "sofa", single_bed: "bed" };
export const KINDS = { console_table: "Console table", desk_lamp: "Desk lamp", floor_mirror: "Standing mirror", runner: "Runner", planter: "Planter", bar_cart: "Bar cart", kitchen_cart: "Kitchen cart", kids_table: "Children's table", kids_desk: "Children's desk",
  kids_chair: "Children's chair", bath_cabinet: "Bathroom cabinet", wall_shelf: "Wall shelf", bean_bag: "Bean bag", shoe_cabinet: "Shoe cabinet", bath_mat: "Bath mat" };
const COLORS = [["white", 245, 244, 240], ["cream", 226, 214, 190], ["beige", 200, 184, 158], ["light gray", 190, 190, 188], ["gray", 130, 130, 130], ["dark gray", 72, 73, 76], ["black", 28, 28, 30], ["light wood", 196, 156, 108], ["oak", 160, 116, 72],
  ["walnut", 100, 66, 44], ["dark brown", 60, 40, 30], ["red", 160, 44, 40], ["rust", 168, 92, 60], ["orange", 205, 120, 50], ["mustard", 200, 160, 70], ["green", 88, 120, 84], ["sage", 150, 166, 142], ["teal", 50, 112, 116], ["blue", 62, 92, 140], ["navy", 36, 48, 78], ["light blue", 150, 178, 200], ["pink", 214, 160, 156]];
export function colorName(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(hex || "#888888").slice(i, i + 2), 16));
  return COLORS.map(([n, x, y, z]) => [n, (r - x) ** 2 * 0.6 + (g - y) ** 2 + (b - z) ** 2 * 0.5]).sort((p, q) => p[1] - q[1])[0][0];
}
export function catalogue(pieces, kinds) {
  const out = {}, said = new Map();
  for (const [id, p] of Object.entries(pieces)) {
    const kind = KIND[p.role] || p.role, word = kinds[kind] || KINDS[kind] || kind.replace(/_/g, " "), c = colorName(p.color);
    let name = `${c[0].toUpperCase()}${c.slice(1)} ${p.role === "sectional" ? "corner sofa" : p.role === "single_bed" ? "single bed" : word.toLowerCase()}`;
    const n = (said.get(name) || 0) + 1; said.set(name, n); if (n > 1) name += ` ${n}`;
    out[id] = { kind, name, size: p.size, mesh: meshName(id).replace(/^SM_/, ""), model: `/store/homes/2/${p.file}`, own: 2, ...(kinds[kind] || KINDS[kind] ? {} : { hidden: true }) };
  }
  return { v: 2, kinds: KINDS, pieces: out };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const old = JSON.parse(readFileSync(new URL("tools/unreal/home-pieces.json", HERE), "utf8")), got = catalogue(P, old.kinds);
  const rows = Object.entries(got.pieces).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  writeFileSync(new URL("tools/unreal/home-pieces-2.json", HERE), `{\n  "v": 2,\n  "kinds": ${JSON.stringify(got.kinds)},\n  "pieces": {\n${rows.join(",\n")}\n  }\n}\n`);
  console.log(`${rows.length} pieces, ${Object.values(got.pieces).filter((p) => !p.hidden).length} to choose from`);
}
