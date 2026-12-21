// The house furnishings of the owner's Spawn world (its ridge houses' beds, settees, chairs,
// tables, shelves, desks, cabinets, lamps, pictures and rugs), each written as its own model for
// Kerbside's inferred rooms: near (lod 0) and far (lod 2), compressed for the web, measured, and
// listed with the role each fills in docs/interior-assets/spawn/home-kit.mjs.
//
//   SPAWN_KIT_MODULES=<node_modules dir> node home.mjs <world dir> <surfaces dir> <repo docs dir> [only]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BED_SCALE = [0.68, 0.77, 0.86, 0.94];
//: name, role, the kerbhome thing ({what, style, v, w}), and options (keepX: metres either side).
export const HOME = [
  // Beds, the four kits' sizes, in the four finishes; the nightstands drawn with them are cut off
  // (Kerbside places its own).
  ...[[0, 0], [1, 1], [2, 2], [3, 3], [0, 2], [1, 3], [2, 0], [3, 1]].map(([v, style], k) =>
    [`bed-${k}`, "bed", { what: 0, style, v }, { keepX: 1.17 * BED_SCALE[v] }]),
  // (The settee seats one cushion a metre of ``w``: two seats, a sofa of 2.4 m.)
  ...[[0, 0], [1, 1], [2, 0], [3, 1], [0, 1], [2, 1]].map(([style, v], k) =>
    [`sofa-${k}`, "sofa", { what: 1, style, v, w: 2 }]),
  ...[0, 1, 2, 3].map((style) => [`chair-${style}`, "dining_chair", { what: 2, style }]),
  ...[[0, 1.6], [1, 2.08], [2, 1.6], [3, 2.08], [0, 2.08], [2, 2.08]].map(([style, w], k) =>
    [`table-${k}`, "dining_table", { what: 3, style, w }]),
  ...[0, 1].map((v) => [`coffee-table-${v}`, "coffee_table", { what: 4, v }]),
  ...[[0, 0], [1, 1], [2, 2], [3, 3]].map(([v, style], k) => [`shelf-${k}`, "bookshelf", { what: 5, style, v }]),
  ["fridge", "refrigerator", { what: 8 }],
  ...[[0, 1.2], [1, 1.4], [2, 1.4]].map(([style, w], k) => [`desk-${k}`, "desk", { what: 9, style, w }]),
  ...[0, 1].map((style) => [`bureau-${style}`, "desk", { what: 17, style }]),
  ...[[0, 0.9], [1, 0.9], [0, 1.2]].map(([v, w], k) => [`dresser-${k}`, "dresser", { what: 11, v, w }]),
  ["sideboard-0", "sideboard", { what: 11, v: 0, w: 1.6 }],
  ["sideboard-1", "tv_stand", { what: 11, v: 1, w: 1.6 }],
  ...[0, 1].map((v) => [`nightstand-${v}`, "nightstand", { what: 12, v }]),
  ["table-lamp", "table_lamp", { what: 13 }],
  ...[0, 1, 2, 3].map((v) => [`picture-${v}`, "wall_art", { what: 14, v }]),
  ...[0, 1, 2, 3].map((v) => [`rug-${v}`, "rug", { what: 15, v, w: 2.2 }]),
  ["washer", "washing_machine", { what: 16 }],
  ...[0, 1].map((style) => [`pendant-${style}`, "ceiling_lamp", { what: 18, style }]),
];

const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (main) {
  const [world, surfaces, docs, only] = process.argv.slice(2);
  const modules = process.env.SPAWN_KIT_MODULES || "";
  const require = createRequire(path.join(modules, "x.js"));
  const { NodeIO } = require("@gltf-transform/core");
  const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
  const { MeshoptDecoder } = require("meshoptimizer");
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const gltf = path.join(modules, ".bin", "gltf-transform");
  const dir = path.join(docs, "interior-assets/spawn/home");
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "kit-home-"));
  const run = (thing, lod, out, opts) => JSON.parse(execFileSync("node", [path.join(here, "export.mjs"), world, "kerbhome",
    JSON.stringify(thing), String(lod), "8,4,8", out, surfaces, "3", modules],
    { env: { ...process.env, SPAWN_KIT_KEEP_X: opts.keepX ?? "" }, maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n").pop());
  const web = (raw, out, px) => execFileSync(gltf, ["optimize", raw, out, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", String(px),
    "--simplify", "false", "--instance", "false", "--flatten", "false", "--join", "true", "--weld", "true"], { stdio: "pipe" });
  async function bounds(file) {
    const doc = await io.read(file), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let tris = 0;
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh(); if (!mesh) continue;
      const m = node.getWorldMatrix();
      for (const p of mesh.listPrimitives()) {
        const a = p.getAttribute("POSITION");
        tris += (p.getIndices()?.getCount() ?? a.getCount()) / 3;
        for (let i = 0; i < a.getCount(); i++) {
          const [x, y, z] = a.getElement(i, []);
          const v = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
          for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], v[j]); hi[j] = Math.max(hi[j], v[j]); }
        }
      }
    }
    return { lo, hi, tris };
  }
  const index = [];
  for (const [name, role, thing, opts = {}] of HOME) {
    if (only && !name.startsWith(only)) continue;
    try {
      run(thing, 0, path.join(tmp, "near.glb"), opts);
      run(thing, 2, path.join(tmp, "far.glb"), opts);
      web(path.join(tmp, "near.glb"), path.join(dir, `${name}.glb`), 1024);
      web(path.join(tmp, "far.glb"), path.join(dir, `${name}-far.glb`), 256);
      const b = await bounds(path.join(dir, `${name}.glb`)), f = await bounds(path.join(dir, `${name}-far.glb`));
      const r = (v) => Math.round(v * 1000) / 1000;
      index.push({ id: `spawn_home_${name.replace(/-/g, "_")}`, role, model: `spawn/home/${name}.glb`, far_model: `spawn/home/${name}-far.glb`,
        dimensions_m: [r(b.hi[0] - b.lo[0]), r(b.hi[1] - b.lo[1]), r(b.hi[2] - b.lo[2])], bounds_m: [b.lo.map(r), b.hi.map(r)],
        triangles: b.tris, far_triangles: f.tris, thing, bytes: fs.statSync(path.join(dir, `${name}.glb`)).size });
      console.log(name, role, index.at(-1).dimensions_m.join("x"), b.tris, f.tris);
    } catch (error) {
      console.log(name, "FAILED", String(error.stderr || error.message).split("\n").slice(0, 3).join(" | "));
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  // (A run of some pieces keeps the others' entries, in the list's order.)
  const kitFile = path.join(docs, "interior-assets/spawn/home-kit.mjs");
  if (only && fs.existsSync(kitFile)) {
    const { HOME_KIT } = await import(pathToFileURL(kitFile).href + "?" + Date.now());
    const done = new Map(index.map((e) => [e.id, e])), order = HOME.map(([name]) => `spawn_home_${name.replace(/-/g, "_")}`);
    const old = new Map(HOME_KIT.map((e) => [e.id, e]));
    index.splice(0, index.length, ...order.map((id) => done.get(id) || old.get(id)).filter(Boolean));
  }
  const header = "// The owner's Spawn world's house furnishings, one model a piece, written by tools/spawn-kit/home.mjs.\n" +
    "// Owner's content (Spawn's terms assign what is made there to its owner); none of Spawn's library.\n";
  fs.writeFileSync(path.join(docs, "interior-assets/spawn/home-kit.mjs"), header + "export const HOME_KIT = " + JSON.stringify(index, null, 1) + ";\n");
  console.log(index.length, "pieces");
}
