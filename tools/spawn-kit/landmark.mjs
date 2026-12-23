// Writes the owner's Spawn landmarks (the Bay Area world's landmarks/ files: a building told in
// that world's own drawing words) as glTF Kerbside and Unreal can read. Usage:
//
//   node tools/spawn-kit/landmark.mjs <world dir> <rows.json> <out dir> [id ...]
//
// Each shape is run through the world's own writer (landmarks/kit.js) and triangle maker
// (landmarks/mesh.js readDrawn), and what is drawn is written in metres in the landmark's frame:
// x to the right and y up as one stands before its front, its front to +z, y 0 the ground there.
// One primitive a finish (FINISH_OF): the building's own colours as vertex colours, and no
// pictures -- none of that world's are taken. The page lays Kerbside's own brick, stone, stucco,
// wood and metal over each finish (module 25d), and the Unreal export carries them.
//
// <id>.glb is the building near, <id>-far.glb a plainer one for a distance.
import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

//: What each of that world's stuffs is, of the few finishes Kerbside draws. By its word; the first
//: that fits. (Not said here: ``plain``, its colour alone.)
export const FINISH_OF = [
  ["glass", /^(glass|clear|barepane|clearglass|leaded|etched|stained|curtain|bays|mirrorsteel)$/],
  ["lamp", /^(lampwork|opalglass|lamp|lantern|bulbs?)$/],
  ["dark", /^(dark|hollow)$/],
  ["water", /^(water|fall)$/],
  ["leaf", /^(hedge|hedgetips|vineleaves|leafblade|bloom|flowerbed|straw)$/],
  ["lawn", /^(lawn|turf|grass)$/],
  ["soil", /^(earth|soil|bark)$/],
  ["brick", /^(brick|oldbrick|tuckbrick|brickfloor)$/],
  ["clay", /^(firedclay|terracotta|pantile|clayboard|glazedware)$/],
  ["stone", /^(stone|ashlar|fineashlar|granite|limestone|marble|marbleslab|monolith|menhir|boulder|warrock|limerubble|mortarstone|stepstone|treadstone|setstone|settslabs|statue|paveslabs|riven|classcut|slate)$/],
  ["concrete", /^(concrete|fairface|pavebays|pavepoured|paveface|screed|asphalt|gravel|washedpebble|tile)$/],
  ["stucco", /^(plaster|sandstucco|trowelstucco|thrownstucco|paintedstone|eggshell|felt)$/],
  ["wood", /^(wood|beam|beamend|boards|planks|shingles?|walnut|log|logend|pickets|coir|showboard)$/],
  ["metal", /^(iron|steel|lead|copper|coppertray|zinc|bronze|bronzehide|brass|gold|seamedmetal|flakedsteel|machinepaint|strap|sheet)$/],
];
export const finishOf = (word) => FINISH_OF.find(([, re]) => re.test(word || ""))?.[0] || "plain";
//: That world lays soot, damp and rain marks over a wall as a see-through skin ("clear", its grain
//: six times its size). Drawn solid they are black patches: left out, for the page weathers its own.
export const isStain = (s) => s?.word === "clear" && s.size === 6;
//: The most triangles a building near may have, and far.
export const NEAR_MOST = 150000, FAR_MOST = 12000;
//: Metalness and roughness of each finish, and what shows through (glass is a real pane, dark and
//: smooth: never a picture of a room).
const LOOK = { glass: [0, 0.08], lamp: [0, 0.3], dark: [0, 1], water: [0, 0.05], metal: [0.45, 0.5], stone: [0, 0.85], brick: [0, 0.9], clay: [0, 0.85], stucco: [0, 0.9], concrete: [0, 0.9], wood: [0, 0.75], leaf: [0, 0.9], lawn: [0, 1], soil: [0, 1], plain: [0, 0.6] };

const linear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

//: The triangles drawn at a level, by finish: { finish: { P, N, C } } (three corners a triangle).
function drawn(mesh, ops, stuffs, level) {
  const by = {}; let triangles = 0;
  mesh.readDrawn(ops, level, (F, I, many) => {
    const count = {}, finish = stuffs.map((s) => finishOf(s?.word)), col = stuffs.map((s) => (s?.col || [150, 150, 150]).map(linear));
    const stain = stuffs.map(isStain), of = (i) => { const s = F[I[i] * 11 + 9] & 1023; return stain[s] ? null : finish[s] || "plain"; };
    for (let i = 0; i < many; i += 3) { const f = of(i); if (f) count[f] = (count[f] || 0) + 1; }
    for (const f in count) by[f] = { P: new Float32Array(count[f] * 9), N: new Float32Array(count[f] * 9), C: new Float32Array(count[f] * 9), o: 0 };
    for (let i = 0; i < many; i += 3) {
      const b = by[of(i)]; if (!b) continue;
      const stuff = F[I[i] * 11 + 9] & 1023;
      for (let k = 0; k < 3; k += 1) {
        const q = I[i + k] * 11, shade = F[q + 8] <= 1 ? 0.62 + 0.38 * Math.max(0, F[q + 8]) : 1, c = col[stuff] || [0.3, 0.3, 0.3];
        for (let a = 0; a < 3; a += 1) { b.P[b.o + a] = F[q + a]; b.N[b.o + a] = F[q + 3 + a]; b.C[b.o + a] = c[a] * shade; }
        b.o += 3;
      }
    }
    triangles = Object.values(count).reduce((n, v) => n + v, 0);
  });
  return { by, triangles };
}

async function write(file, id, by, most, lib, errors = [0.0008, 0.003, 0.01, 0.03]) {
  const { Document, NodeIO, functions, MeshoptEncoder, MeshoptSimplifier, extensions } = lib;
  const doc = new Document(), buffer = doc.createBuffer(), root = doc.createNode(id); doc.createScene(id).addChild(root);
  for (const [f, b] of Object.entries(by)) {
    const acc = (a) => doc.createAccessor().setArray(a).setType("VEC3").setBuffer(buffer);
    const mat = doc.createMaterial(`hero:${f}`).setMetallicFactor(LOOK[f][0]).setRoughnessFactor(LOOK[f][1]).setDoubleSided(true);
    if (f === "lamp") mat.setEmissiveFactor([0.9, 0.78, 0.55]);
    root.addChild(doc.createNode(f).setMesh(doc.createMesh(f).addPrimitive(doc.createPrimitive().setMaterial(mat)
      .setAttribute("POSITION", acc(b.P)).setAttribute("NORMAL", acc(b.N)).setAttribute("COLOR_0", acc(b.C)))));
  }
  const count = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), 0);
  await doc.transform(functions.weld());
  let now = count();
  for (const error of errors) {
    if (now <= most * 1.05) break;
    await doc.transform(functions.simplify({ simplifier: MeshoptSimplifier, ratio: most / now, error, lockBorder: false })); now = count();
  }
  await doc.transform(functions.prune(), functions.reorder({ encoder: MeshoptEncoder }), functions.quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeColor: 8 }));
  doc.createExtension(extensions.EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: extensions.EXTMeshoptCompression.EncoderMethod.FILTER });
  await new NodeIO().registerExtensions(extensions.ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder }).write(file, doc);
  return Math.round(now);
}

async function main() {
  const [world, rowsFile, out, ...only] = process.argv.slice(2);
  const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.SPAWN_KIT_MODULES || path.join(here, "../unreal/node_modules"), "x.js"));
  const get = async (name) => import(pathToFileURL(require.resolve(name)).href);
  const { Document, NodeIO } = await get("@gltf-transform/core"), functions = await get("@gltf-transform/functions"), extensions = await get("@gltf-transform/extensions");
  const { MeshoptEncoder, MeshoptSimplifier } = await get("meshoptimizer"); await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
  const lib = { Document, NodeIO, functions, extensions, MeshoptEncoder, MeshoptSimplifier };
  const from = (f) => import(pathToFileURL(path.join(world, f)).href);
  const kit = await from("landmarks/kit.js"), mesh = await from("landmarks/mesh.js");
  mkdirSync(out, { recursive: true });
  for (const row of JSON.parse(readFileSync(rowsFile, "utf8"))) {
    if (only.length ? !only.includes(row.id) : !row.take) continue;
    const t0 = Date.now(), M = await from(`landmarks/namerica/${row.module}.js`);
    const shape = row.call ? (g) => M[row.call](g, ...(row.args || [])) : M.default, W = kit.written(shape, {}), ops = mesh.readOps(W.F);
    let near = drawn(mesh, ops, W.stuffs, 3), level = 3;
    if (near.triangles > NEAR_MOST * 1.6) { near = drawn(mesh, ops, W.stuffs, 4); level = 4; }
    const n = await write(path.join(out, `${row.id}.glb`), row.id, near.by, NEAR_MOST, lib);
    const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
    for (const b of Object.values(near.by)) for (let i = 0; i < b.P.length; i += 1) { const a = i % 3; if (b.P[i] < lo[a]) lo[a] = b.P[i]; if (b.P[i] > hi[a]) hi[a] = b.P[i]; }
    const farRaw = drawn(mesh, ops, W.stuffs, 5), m = await write(path.join(out, `${row.id}-far.glb`), row.id, farRaw.by, FAR_MOST, lib, [0.002, 0.006]);
    const report = { id: row.id, triangles: n, far_triangles: m, level, finishes: Object.keys(near.by).sort(), box: [lo, hi].map((q) => q.map((v) => +v.toFixed(2))),
      kb: Math.round(statSync(path.join(out, `${row.id}.glb`)).size / 1024), far_kb: Math.round(statSync(path.join(out, `${row.id}-far.glb`)).size / 1024), trees: (W.trees || []).length };
    writeFileSync(path.join(out, `${row.id}.json`), JSON.stringify(report));
    console.log(row.id, n, "far", m, `${report.kb} KB + ${report.far_kb} KB`, `${Date.now() - t0} ms`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
