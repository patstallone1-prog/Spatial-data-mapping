// The far city's halves of houses that now stand whole in a built square, taken out of its pieces.
//
//   node tools/unreal/far_edge.mjs <far city folder> <edge-houses.json> <out folder>
//        edge-houses.json: [{ id, square, ring: [[x, z], ...] }] in the page's metres; writes every
//        far_house piece (they are taken up together: KERBSIDE_FAR_ONLY=far_house) and a far_city.json of them

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Piece, glb, within } from "./far_city.mjs";
import { readGlb } from "./far_shore.mjs";

//: How far past its outline a house is whole in its own square (roof, sills).
export const REACH_M = 1.2;

export const toRing = (x, z, ring) => {
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, az] = ring[j], ux = ring[i][0] - ax, uz = ring[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * ux, z - az - t * uz));
  }
  return d;
};
//: Whether a triangle is the house's own: every corner in its outline or within REACH_M of it. (A neighbour's walls run on past that.)
export const isOf = (tri, ring, reach = REACH_M) => tri.every((v) => within(v[0], v[2], ring) || toRing(v[0], v[2], ring) <= reach);

export function edgeIndex(houses, cell = 50) {
  const at = new Map();
  for (const h of houses) {
    const xs = h.ring.map((p) => p[0]), zs = h.ring.map((p) => p[1]);
    for (let i = Math.floor((Math.min(...xs) - 2) / cell); i <= Math.floor((Math.max(...xs) + 2) / cell); i += 1) for (let j = Math.floor((Math.min(...zs) - 2) / cell); j <= Math.floor((Math.max(...zs) + 2) / cell); j += 1) { const k = `${i}:${j}`; if (!at.has(k)) at.set(k, []); at.get(k).push(h); }
  }
  return (tri) => (at.get(`${Math.floor(tri[0][0] / cell)}:${Math.floor(tri[0][2] / cell)}`) || []).find((h) => isOf(tri, h.ring));
}

function main(from, list, out) {
  const said = JSON.parse(fs.readFileSync(list)), houses = Array.isArray(said) ? said : said.houses, was = JSON.parse(fs.readFileSync(path.join(from, "far_city.json"))), find = edgeIndex(houses), rows = [], hit = new Map(), other = {};
  fs.mkdirSync(out, { recursive: true });
  for (const row of was.pieces) {
    if (row.material !== "far_house" && row.material !== "far_plain") continue;
    const m = readGlb(fs.readFileSync(path.join(from, row.file))), piece = new Piece();
    for (const t of m.triangles) {
      const h = find(t);
      if (h && row.material === "far_house") { hit.set(h.id, (hit.get(h.id) || 0) + 1); continue; }
      // (A plain block in a house's place would stand double too: counted, to be known.)
      if (h && Math.max(...t.map((v) => v[1])) - Math.min(...t.map((v) => v[1])) > 2.5) other[row.file] = (other[row.file] || 0) + 1;
      if (row.material === "far_house") piece.add(t);
    }
    if (row.material !== "far_house" || !piece.I.length) continue;
    const bytes = glb(piece, row.origin, path.basename(row.file, ".glb"), row.material);
    fs.writeFileSync(path.join(out, row.file), bytes); rows.push({ ...row, triangles: piece.I.length / 3, bytes: bytes.length });
  }
  if (fs.existsSync(path.join(from, "facade.png"))) fs.copyFileSync(path.join(from, "facade.png"), path.join(out, "facade.png"));
  fs.writeFileSync(path.join(out, "far_city.json"), JSON.stringify({ ...was, counts: {}, pieces: rows, triangles: rows.reduce((n, r) => n + r.triangles, 0), bytes: rows.reduce((n, r) => n + r.bytes, 0) }, null, 1));
  console.log(JSON.stringify({ houses: houses.length, with_a_far_half: hit.size, triangles_cut: [...hit.values()].reduce((a, b) => a + b, 0), pieces: rows.length, plain_blocks_in_their_place: other }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const [from, list, out] = process.argv.slice(2); if (!out) { console.error("far_edge.mjs <far city folder> <edge-houses.json> <out folder>"); process.exit(2); } main(from, list, out); }
