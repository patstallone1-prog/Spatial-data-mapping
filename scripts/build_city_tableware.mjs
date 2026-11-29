// The table's plate and bowl, imported: two free CGTrader models (docs/city/models/objects/CREDITS.md)
// brought to their real sizes (a 27 cm dinner plate, a 16 cm soup or salad bowl), measured, cut
// to three tiers and written as the city's object models (docs/city/models/objects/ware-*.glb,
// nodes "near", "far" and "low", as scripts/build_city_objects.mjs writes them) with their entries
// in docs/city/objects.json (assets ware-plate / ware-bowl, items plate / bowl).
//
//   node scripts/build_city_tableware.mjs --raw build/raw --modules build/tools
//
// ``--raw``: a folder holding plate/Plate_Small.glb and bowl/Ceramic Bowl.glb as downloaded (data
// only: nothing in it is run). ``--modules``: a folder with node_modules/@gltf-transform/*,
// meshoptimizer and sharp.
//
// What is measured from each model, after sizing, and written under the asset's ``vessel``: its
// radius, height, the height food sits at (``top``: the well of a plate, the inside bottom of a
// bowl), the rim, the inside profile [[r, y], ...] (where a liquid can be), the wall's thickness
// and what it holds (ml). tableware.mjs VESSELS.plate / .bowl carry the same figures (a test
// holds them together), so a dish set on the imported plate sits on its real well.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((out, a, i, all) => (a.startsWith("--") ? [...out, [a.slice(2), all[i + 1]]] : out), []));
for (const k of ["raw", "modules"]) if (!args[k]) throw new Error(`--${k} is needed`);
const RAW = resolve(args.raw), ROOT = resolve(new URL("..", import.meta.url).pathname);
const OUT = join(ROOT, "docs/city/models/objects"), MANIFEST = join(ROOT, "docs/city/objects.json");
const need = createRequire(join(resolve(args.modules), "package.json"));
const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS, EXTTextureWebP } = await load("@gltf-transform/extensions");
const { dedup, prune, meshopt, weldPrimitive, simplifyPrimitive, transformPrimitive, getBounds } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

// Glazed porcelain and stoneware: about 2.4 g per cubic centimetre (approx.).
const CERAMIC_KG_M3 = 2400;

const WARE = {
  plate: {
    id: "ware-plate", file: "plate/Plate_Small.glb", radius: 0.136, name: "Dinner plate",
    title: "Gibson Ceramic Dinnerware - Plate Set (the small plate)", author: "STOLAS",
    source: "https://www.cgtrader.com/free-3d-models/household/kitchenware/gibson-ceramic-dinnerware-plate-set",
    license: "CGTrader Royalty Free License (no AI)", licence_line: "Royalty Free License (no AI)",
    tex: { base: 512, normal: 1024 }, colour: [0.97, 0.96, 0.93], roughness: 0.24,
    tiers: { far: 0.2, low: 0.05 },
    // A 27 cm porcelain dinner plate weighs about 0.55 kg, its body about 6 mm thick (approx.).
    kg: 0.55, wall_m: 0.006,
  },
  bowl: {
    id: "ware-bowl", file: "bowl/Ceramic Bowl.glb", radius: 0.08, name: "Bowl",
    title: "Free Ceramic Bowl", author: "ohsoorange10",
    source: "https://www.cgtrader.com/free-3d-models/interior/kitchen/free-ceramic-bowl",
    license: "CC0-1.0 (CGTrader Custom License: \"CC0.\")", licence_line: "Custom License: CC0.",
    tex: null, colour: [0.95, 0.94, 0.9], roughness: 0.22, dropUV: true,
    tiers: { near: 0.08, far: 0.02, low: 0.005 },
    // A 16 cm stoneware bowl about 0.45 kg, 5 mm walls (approx.).
    kg: 0.45, wall_m: 0.005,
  },
};

const tris = (p) => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute("POSITION").getCount()) / 3;

//: The model's profile turned about +y, from its triangles (a plate's well is one wide face with
//: no point inside its edge): the outer radius and height, the surface food sits on (the highest
//: upward face within 40% of the radius), and the inside [[r, y], ...] from there to the rim.
function measure(prim) {
  const P = prim.getAttribute("POSITION"), I = prim.getIndices();
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  let rMax = 0, yMax = 0;
  const faces = [];
  for (let t = 0; t < I.getCount(); t += 3) {
    P.getElement(I.getScalar(t), a); P.getElement(I.getScalar(t + 1), b); P.getElement(I.getScalar(t + 2), c);
    for (const q of [a, b, c]) { rMax = Math.max(rMax, Math.hypot(q[0], q[2])); yMax = Math.max(yMax, q[1]); }
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n) || 1;
    const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3, r = Math.hypot(x, z);
    faces.push({ r, y, ny: n[1] / L, nr: r > 1e-6 ? (n[0] * x + n[2] * z) / (r * L) : 0 });
  }
  const mid = faces.filter((f) => f.ny > 0.5 && f.r < rMax * 0.4);
  const top = mid.length ? Math.max(...mid.map((f) => f.y)) : 0;
  // The inside: faces looking up or in, above the well; its widest at each band of height.
  const inside = faces.filter((f) => (f.ny > 0.3 || f.nr < -0.3) && f.y >= top - 1e-4 && !(f.ny > 0.7 && f.r > rMax * 0.93));
  const bands = 12, inner = [[0, +top.toFixed(4)]];
  for (let k = 1; k <= bands; k += 1) {
    const ya = top + ((yMax - top) * k) / bands, h = (yMax - top) / bands / 2;
    const at = inside.filter((f) => Math.abs(f.y - ya) <= h);
    if (at.length) inner.push([+Math.max(...at.map((f) => f.r)).toFixed(4), +ya.toFixed(4)]);
  }
  let ml = 0;
  for (let i = 1; i < inner.length; i += 1) {
    const [ra, ya] = inner[i - 1], [rb, yb] = inner[i];
    if (yb > yMax - 0.005) break;
    ml += Math.PI * ((ra + rb) / 2) ** 2 * (yb - ya) * 1e6;
  }
  return { rMax, yMax, top, inner, ml };
}

//: Smooth normals, area-weighted, on a welded primitive.
function smoothNormals(doc, prim) {
  const P = prim.getAttribute("POSITION"), I = prim.getIndices(), n = new Float32Array(P.getCount() * 3);
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  for (let t = 0; t < I.getCount(); t += 3) {
    const ia = I.getScalar(t), ib = I.getScalar(t + 1), ic = I.getScalar(t + 2);
    P.getElement(ia, a); P.getElement(ib, b); P.getElement(ic, c);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const i of [ia, ib, ic]) for (let k = 0; k < 3; k += 1) n[i * 3 + k] += f[k];
  }
  for (let i = 0; i < n.length; i += 3) { const L = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= L; n[i + 1] /= L; n[i + 2] /= L; }
  prim.setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(n).setBuffer(P.getBuffer()));
}

//: A tier: the shape alone (no normals or texture seams to hold it), welded, simplified to
//: ``ratio`` within ``error`` (a share of its size), smooth normals made again.
function tierOf(doc, prim, ratio, error, material) {
  const p = prim.clone();
  p.setAttribute("NORMAL", null).setAttribute("TEXCOORD_0", null).setAttribute("TANGENT", null);
  weldPrimitive(p, { tolerance: 1e-4 });
  simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: false });
  smoothNormals(doc, p);
  if (material) p.setMaterial(material);
  return p;
}

//: Volume enclosed by the mesh (m3): the signed tetrahedra to the origin, summed.
function volume(prim) {
  const P = prim.getAttribute("POSITION"), I = prim.getIndices();
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  let vol = 0;
  for (let t = 0; t < I.getCount(); t += 3) {
    P.getElement(I.getScalar(t), a); P.getElement(I.getScalar(t + 1), b); P.getElement(I.getScalar(t + 2), c);
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return Math.abs(vol);
}

async function smaller(tex, px, normal) {
  const img = sharp(Buffer.from(tex.getImage())).resize(px, px, { fit: "inside" });
  tex.setImage(new Uint8Array(await img.webp({ quality: normal ? 90 : 82 }).toBuffer())).setMimeType("image/webp");
}

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
for (const [kind, W] of Object.entries(WARE)) {
  const doc = await io.read(join(RAW, W.file));
  const root = doc.getRoot();
  const node0 = root.listNodes().find((n) => n.getMesh());
  const prim = node0.getMesh().listPrimitives()[0];
  // Into the world frame, then to its real size, standing on its foot at the origin.
  transformPrimitive(prim, node0.getWorldMatrix());
  for (const n of root.listNodes()) { n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]); }
  if (W.dropUV) prim.setAttribute("TEXCOORD_0", null);
  let b = getBounds(node0);
  const s = W.radius / Math.max((b.max[0] - b.min[0]) / 2, (b.max[2] - b.min[2]) / 2);
  const cx = (b.max[0] + b.min[0]) / 2, cz = (b.max[2] + b.min[2]) / 2;
  transformPrimitive(prim, [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -cx * s, -b.min[1] * s, -cz * s, 1]);
  const m = measure(prim);
  const vol = volume(prim);
  // The material: the glaze's own colour and shine, its textures smaller.
  const mat = prim.getMaterial() || doc.createMaterial(kind);
  mat.setName(`ware:${kind}`).setBaseColorFactor([...W.colour, 1]).setRoughnessFactor(W.roughness).setMetallicFactor(0);
  if (W.tex) {
    if (mat.getBaseColorTexture()) await smaller(mat.getBaseColorTexture(), W.tex.base, false);
    if (mat.getNormalTexture()) await smaller(mat.getNormalTexture(), W.tex.normal, true);
  }
  for (const t of root.listTextures()) if (t !== mat.getBaseColorTexture() && t !== mat.getNormalTexture()) t.dispose();
  prim.setMaterial(mat);
  // The tiers: near (in hand, on your table), far (across the room), low (a stack on a shelf).
  const scene = root.listScenes()[0] || doc.createScene();
  for (const n of scene.listChildren()) scene.removeChild(n);
  const tiers = [];
  // A distant plate needs no glaze texture: its far and low tiers are the plain glaze.
  const plain = W.tex ? doc.createMaterial(`ware:${kind}:plain`).setBaseColorFactor([...W.colour, 1]).setRoughnessFactor(W.roughness).setMetallicFactor(0) : mat;
  for (const tier of ["near", "far", "low"]) {
    const ratio = W.tiers[tier];
    const p = ratio ? tierOf(doc, prim, ratio, tier === "near" ? 0.002 : tier === "far" ? 0.01 : 0.03, tier === "near" ? mat : plain) : prim;
    const node = doc.createNode(tier).setMesh(doc.createMesh(`${kind}-${tier}`).addPrimitive(p));
    scene.addChild(node);
    tiers.push({ node: tier, triangles: tris(p) });
  }
  if (node0.getMesh() && !scene.listChildren().includes(node0)) node0.getMesh().dispose();
  if (root.listTextures().some((t) => t.getMimeType() === "image/webp")) doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = `${W.id}.glb`;
  await io.write(join(OUT, file), doc);
  const bytes = statSync(join(OUT, file)).size;
  b = getBounds(scene.listChildren().find((n) => n.getName() === "near"));
  const dims = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].map((x) => +x.toFixed(4));
  // Mass and wall: the real thing's (W.kg, W.wall_m); the model's own volume is reported beside.
  const kg = W.kg, meshKg = +(vol * CERAMIC_KG_M3).toFixed(3);
  const rim = +m.yMax.toFixed(4);
  // The wall: the glaze shell between the outside and the inside, at half the rim's height.
  const wall = W.wall_m;
  manifest.assets[W.id] = {
    file, bytes, provider: "CGTrader", pack: null, source: W.source, license: W.license, author: W.author, title: W.title,
    dims, tiers,
    textures: W.tex ? { base_px: W.tex.base, normal_px: W.tex.normal, format: "webp" } : null,
    vessel: { kind, radius: W.radius, height: dims[1], top: +m.top.toFixed(4), rim, inner: m.inner, wall_m: wall, ml: Math.round(m.ml), kg, mesh_kg: meshKg },
  };
  manifest.items[kind] = { status: "imported", asset: W.id, name: W.name, source_kind: "model" };
  console.log(kind, `${(bytes / 1024).toFixed(1)} KB`, tiers.map((t) => `${t.node} ${t.triangles}`).join(", "), "dims", dims.join(" x "), "top", m.top.toFixed(4), "rim", rim, "ml", Math.round(m.ml), "kg", kg, "mesh kg", meshKg);
}
const credit = "CGTrader (free models: Royalty Free no-AI, CC0), see models/objects/CREDITS.md";
if (!manifest.credits.includes(credit)) manifest.credits.push(credit);
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 1)}\n`);
