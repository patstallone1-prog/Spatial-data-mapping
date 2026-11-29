// The city's street trees, second stage: scripts/blender_city_trees.py's files made into the ones
// the page loads (docs/nature/trees/<id>.glb and trees.json; docs/street-trees.mjs draws them).
//
//   node scripts/build_city_trees.mjs --raw build/raw/trees-out --modules build/tools [--bark 512] [--normal 512]
//
// The bark's baked colour and normal go in as WebP at ``--bark`` / ``--normal`` px; the leaf cards
// carry no texture (the page lays the city's own leaf card on them); the geometry is compressed
// (meshopt). Each tree's record: its file, size, faces a tier, the leaf colour, and its source and
// licence (Poly Haven, CC0), written to trees.json and CREDITS.md.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, statSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((out, a, i, all) => (a.startsWith("--") ? [...out, [a.slice(2), all[i + 1]]] : out), []));
for (const k of ["raw", "modules"]) if (!args[k]) throw new Error(`--${k} is needed`);
const RAW = resolve(args.raw), ROOT = resolve(new URL("..", import.meta.url).pathname);
const OUT = join(ROOT, "docs/nature/trees");
const BARK = +(args.bark || 512), NORMAL = +(args.normal || 256);
const need = createRequire(join(resolve(args.modules), "package.json"));
const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS, EXTTextureWebP } = await load("@gltf-transform/extensions");
const { dedup, prune, meshopt } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

//: The three (docs/street-trees.mjs STREET_TREES), each from its Poly Haven model.
const TREES = {
  round: { from: "jacaranda_tree", title: "Jacaranda Tree", authors: "Rico Cilliers (all), Rob Tuytel (guidance)" },
  gnarled: { from: "island_tree_01", title: "Island Tree 01", authors: "Rob Tuytel (scanning, processing), Rico Cilliers (cleanup, processing)" },
  slender: { from: "tree_small_02", title: "Tree Small 02", authors: "Rico Cilliers (all)" },
};

//: The share of a tree's height kept clear of leaves (the lowest cards dropped).
const LIMBED_UP = 0.3;
const tris = (p) => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute("POSITION").getCount()) / 3;
async function smaller(tex, px, normal) {
  const img = sharp(Buffer.from(tex.getImage())).resize(px, px, { fit: "inside" });
  tex.setImage(new Uint8Array(await img.webp({ quality: normal ? 90 : 82 }).toBuffer())).setMimeType("image/webp");
}

mkdirSync(OUT, { recursive: true });
const indexAt = join(OUT, "trees.json");
const index = existsSync(indexAt) ? JSON.parse(readFileSync(indexAt, "utf8")) : { basis: "", trees: {} };
index.basis = "Poly Haven CC0 models made by scripts/blender_city_trees.py (bark decimated, unwrapped and baked: colour and normal; leaves as cards on the crown's filled cells) and scripts/build_city_trees.mjs; drawn by docs/street-trees.mjs";
for (const [id, T] of Object.entries(TREES)) {
  const glb = join(RAW, `${id}.glb`), rep = join(RAW, `${id}.json`);
  if (!existsSync(glb)) { console.log(id, "not made yet"); continue; }
  const report = JSON.parse(readFileSync(rep, "utf8"));
  const doc = await io.read(glb), root = doc.getRoot();
  for (const mat of root.listMaterials()) {
    if (/leaves/.test(mat.getName())) {
      // (The page's leaf card is laid on the cards: nothing of the file's.)
      mat.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setAlphaMode("MASK").setDoubleSided(true);
    } else {
      mat.setMetallicFactor(0).setRoughnessFactor(0.92).setMetallicRoughnessTexture(null);
      if (mat.getBaseColorTexture()) await smaller(mat.getBaseColorTexture(), BARK, false);
      if (mat.getNormalTexture()) await smaller(mat.getNormalTexture(), NORMAL, true);
    }
  }
  // The cards' colours made here: the tree's green (the report's ``leaf_colour``, linear) a card
  // at a time, each a little lighter or darker, the lower ones darker (Blender's export of its
  // corner colours came out pale).
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    if (!/leaves/.test(prim.getMaterial()?.getName() || "")) continue;
    const P = prim.getAttribute("POSITION"), n = P.getCount(), col = new Float32Array(n * 3), p = [0, 0, 0];
    let top = 0;
    for (let i = 0; i < n; i += 1) { P.getElement(i, p); top = Math.max(top, p[1]); }
    for (let i = 0; i < n; i += 4) {
      P.getElement(i, p);
      const h = Math.sin((i + 1) * 12.9898) * 43758.5453, shade = 0.8 + 0.3 * (h - Math.floor(h)) - 0.15 * (1 - p[1] / (top || 1));
      for (let k = i; k < Math.min(n, i + 4); k += 1) for (let c = 0; c < 3; c += 1) col[k * 3 + c] = report.leaf_colour[c] * shade;
    }
    // Limbed up as a street tree is (San Francisco keeps 8 ft clear over the walk, Public Works
    // Code 805): no card under LIMBED_UP of the height, whatever the tree grew as in the open.
    const I = prim.getIndices(), keep = [], a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
    for (let t = 0; t < I.getCount(); t += 3) {
      P.getElement(I.getScalar(t), a); P.getElement(I.getScalar(t + 1), b); P.getElement(I.getScalar(t + 2), c);
      if ((a[1] + b[1] + c[1]) / 3 >= top * LIMBED_UP) keep.push(I.getScalar(t), I.getScalar(t + 1), I.getScalar(t + 2));
    }
    prim.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(keep)).setBuffer(P.getBuffer()));
    prim.setAttribute("COLOR_1", null);
    prim.setAttribute("COLOR_0", doc.createAccessor().setType("VEC3").setArray(col).setBuffer(P.getBuffer()));
  }
  const tiers = {};
  for (const node of root.listNodes()) {
    const tier = node.getName();
    if (tier !== "near" && tier !== "far") continue;
    const parts = {};
    for (const child of node.listChildren()) for (const p of child.getMesh()?.listPrimitives() || []) parts[/leaves/.test(child.getName()) ? "cards" : "bark"] = (parts[/leaves/.test(child.getName()) ? "cards" : "bark"] || 0) + tris(p);
    tiers[tier] = { ...parts, triangles: (parts.bark || 0) + (parts.cards || 0) };
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(dedup(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = `${id}.glb`;
  await io.write(join(OUT, file), doc);
  const bytes = statSync(join(OUT, file)).size;
  index.trees[id] = {
    file, bytes, provider: "Poly Haven", source: `https://polyhaven.com/a/${T.from}`, title: T.title, authors: T.authors, license: "CC0-1.0",
    model_height_m: +report.height_m.toFixed(2), crown_radius_m: +report.radius_m.toFixed(2), leaf_colour: report.leaf_colour.map((x) => +x.toFixed(4)),
    tiers, textures: { bark_px: BARK, normal_px: NORMAL, format: "webp" }, cells_m: +report.cell_m.toFixed(3), from_faces: report.faces,
  };
  console.log(id, `${(bytes / 1024).toFixed(1)} KB`, JSON.stringify(tiers));
}
writeFileSync(indexAt, `${JSON.stringify(index, null, 1)}\n`);
const credits = ["# Street trees: credits", "", "Three Poly Haven models, each CC0 (public domain dedication: https://polyhaven.com/license), made into the city's",
  "street trees by scripts/blender_city_trees.py and scripts/build_city_trees.mjs (bark baked onto a low trunk, leaves as cards).", "",
  "| File | Model | Authors | Licence | Source |", "|---|---|---|---|---|",
  ...Object.entries(index.trees).map(([id, t]) => `| ${t.file} | ${t.title} | ${t.authors || "Poly Haven"} | CC0 1.0 | ${t.source} |`), ""];
writeFileSync(join(OUT, "CREDITS.md"), credits.join("\n"));
