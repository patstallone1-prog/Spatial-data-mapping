#!/usr/bin/env node
// Every piece of furniture there is, kind by kind, to choose from by eye: node tools/interiors/shelf_sheet.mjs --out DIR [kind ...]
// KB_LOOK_PIECES: the folder tools/unreal/home_pieces.mjs made; KB_SHELF: another list (abo_pieces.mjs writes one).
import fs from "node:fs";
import path from "node:path";
import { openPage, ROOT, writeJpeg } from "./page_run.mjs";
const args = process.argv.slice(2), out = args.splice(args.indexOf("--out"), 2)[1], all = process.env.KB_SHELF ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.KB_SHELF))).map(([id, p]) => [id, { ...p, mesh: id }])) : JSON.parse(fs.readFileSync(path.join(ROOT, "tools/unreal/home-pieces.json"))).pieces, { run, close } = await openPage("inferred-interiors/shelf.html");
fs.mkdirSync(out, { recursive: true });
const groups = new Map(); for (const [id, p] of Object.entries(all)) { if (args.length && !args.includes(p.kind)) continue; if (!groups.has(p.kind)) groups.set(p.kind, []); groups.get(p.kind).push([id, p]); }
const cells = [];
try {
  for (const [kind, list] of groups) for (const [id, p] of list) {
    let q = {}; try { q = await run(`picture('/pieces/${p.mesh}.glb')`); } catch { /* not there */ }
    cells.push({ jpg: q.jpg, a: `${kind} ${id.replace("objaverse:", "").slice(0, 22)}`, b: `${p.size.map((v) => v.toFixed(2)).join("x")} t${q.t ?? "-"}${p.hidden ? " HIDDEN" : ""}` });
  }
  cells.sort((a, b) => (a.a < b.a ? -1 : 1));
  for (let i = 0; i < cells.length; i += 64) { const f = path.join(out, `shelf-${String(i / 64).padStart(2, "0")}.jpg`); writeJpeg(f, await run(`sheet(${JSON.stringify(cells.slice(i, i + 64))},8)`)); console.log(f); }
} finally { await close(); }
