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
import { panesOf, windowsOf, dressed, barred, leafed, looker, ON_WALL_M } from "./panes.mjs";

//: What each of that world's stuffs is, of the few finishes Kerbside draws. By its word; the first
//: that fits. (Not said here: ``plain``, its colour alone.)
export const FINISH_OF = [
  ["glass", /^(glass|clear|barepane|clearglass|etched|curtain|bays|mirrorsteel)$/],
  ["stained", /^(leaded|stained)$/],
  ["lamp", /^(lampwork|opalglass|lamp|lantern|bulbs?)$/],
  ["dark", /^(dark|hollow)$/],
  ["water", /^(water|fall)$/],
  ["leaf", /^(hedge|hedgetips|vineleaves|leafblade|bloom|straw)$/],
  ["lawn", /^(lawn|turf|grass)$/],
  ["soil", /^(earth|soil|bark|flowerbed)$/],
  ["brick", /^(brick|oldbrick|tuckbrick|brickfloor)$/],
  ["rooftile", /^(pantile)$/],
  ["shingle", /^(slate|shingles?)$/],
  ["roofing", /^(felt)$/],
  ["gravel", /^(gravel|washedpebble)$/],
  ["clay", /^(firedclay|terracotta|clayboard|glazedware)$/],
  ["ashlar", /^(ashlar|fineashlar|granite|limestone)$/],
  ["marble", /^(marble|marbleslab|statue|monolith|classcut)$/],
  ["rubble", /^(menhir|boulder|warrock|limerubble|mortarstone)$/],
  ["stone", /^(stone|stepstone|treadstone|setstone|settslabs|paveslabs|riven)$/],
  ["concrete", /^(concrete|fairface|pavebays|pavepoured|paveface|screed|asphalt|tile)$/],
  ["stucco", /^(plaster|sandstucco|trowelstucco|thrownstucco|paintedstone)$/],
  ["wood", /^(wood|beam|beamend|planks|walnut|log|logend|pickets|coir|showboard)$/],
  ["paint", /^(paint|painted|eggshell|enamel|boards|machinepaint)$/],
  ["cloth", /^(cloth|carpet|paper)$/],
  ["metal", /^(iron|steel|lead|copper|coppertray|zinc|bronze|bronzehide|brass|gold|seamedmetal|flakedsteel|strap|sheet)$/],
];
export const finishOf = (word) => FINISH_OF.find(([, re]) => re.test(word || ""))?.[0] || "plain";
//: That world lays soot, damp and rain marks over a wall as a see-through skin ("clear", its grain
//: six times its size). Drawn solid they are black patches: left out, for the page weathers its own.
export const isStain = (s) => s?.word === "clear" && s.size === 6;
//: The most triangles a building near may have, and far.
export const NEAR_MOST = 150000, FAR_MOST = 12000;
//: Metalness and roughness of each finish, and what shows through (glass is a real pane, dark and
//: smooth: never a picture of a room).
const LOOK = { glass: [0, 0.05], pane: [0, 0.08], stained: [0, 0.2], room: [0, 1], cloth: [0, 0.95], rooftile: [0, 0.85], shingle: [0, 0.85], roofing: [0, 0.95], gravel: [0, 1], ashlar: [0, 0.8], marble: [0, 0.45], rubble: [0, 0.9], paint: [0, 0.6], lamp: [0, 0.3], dark: [0, 1], water: [0, 0.05], metal: [0.45, 0.5], stone: [0, 0.85], brick: [0, 0.9], clay: [0, 0.85], stucco: [0, 0.9], concrete: [0, 0.9], wood: [0, 0.75], leaf: [0, 0.9], lawn: [0, 1], soil: [0, 1], plain: [0, 0.6] };

//: A flat roof is tar and gravel, whatever that world drew it in (Ghirardelli's were laid in brick).
export const ROOF = { over_m: 5, least_m2: 3, col: [0.17, 0.165, 0.155] };

const linear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

//: People live (or lived) behind these: drapes and shades in their windows.
export const HOMES = /^(sfbroadwaymarble|sfdoubtfire|sfoctagon|sfqueenannemuseum|sfeclecticturret|sfsugarpalace|sfredsandstone|sfclinkerbrick|buenavista)$/;
//: Fort Mason's wharf sheds: steel sash of many small panes, which that world drew as one sheet each.
export const SASHED = /^sfmason(p2|p3|stores)$/;
//: A building near, made ready to stand beside Kerbside's own: every pane clear, with something
//: behind it (panes.mjs), and leaves on its hedges. A pane that lies on a wall stays a dark sheet
//: (``pane``), as all of them are far off.
export function touchedUp(by, home, sashed = false) {
  const put = (name, a) => { if (!a.P.length) return; const was = by[name]; by[name] = { P: Float32Array.from([...(was?.P || []), ...a.P]), N: Float32Array.from([...(was?.N || []), ...a.N]), C: Float32Array.from([...(was?.C || []), ...a.C]) }; };
  let windows = [];
  if (by.glass) {
    const g = by.glass, ray = looker(Object.entries(by).filter(([f]) => f !== "glass").map(([, b]) => b.P)), panes = panesOf(g.P, g.N, ray), open = new Set();
    windows = windowsOf(panes);
    for (const w of windows) if (w.free >= ON_WALL_M) for (const t of w.tris) open.add(t);
    const part = (keep) => { const o = { P: [], N: [], C: [] }; for (let t = 0; t < g.P.length / 9; t += 1) if (open.has(t) === keep) for (const k of ["P", "N", "C"]) for (let i = 0; i < 9; i += 1) o[k].push(g[k][t * 9 + i]); return o; };
    const clear = part(true), shut = part(false), behind = dressed(windows, home, sashed);
    // (The bars stand before every sheet, seen through or not.)
    if (sashed) put("paint", barred(windows, g.P));
    delete by.glass; put("glass", clear); put("pane", shut); put("room", behind.room); put("cloth", behind.cloth);
  }
  // (Under its leaves a hedge is shade.)
  if (by.leaf) { const leaves = leafed(by.leaf); by.leaf.C = by.leaf.C.map((v) => v * 0.42); put("leaf", leaves); }
  return windows.length;
}

//: The triangles drawn at a level, by finish: { finish: { P, N, C } } (three corners a triangle).
function drawn(mesh, ops, stuffs, level) {
  const by = {}; let triangles = 0;
  mesh.readDrawn(ops, level, (F, I, many) => {
    const count = {}, finish = stuffs.map((s) => finishOf(s?.word)), col = stuffs.map((s) => (s?.col || [150, 150, 150]).map(linear));
    const stain = stuffs.map(isStain), tarred = (i) => { const [a, b, c] = [0, 1, 2].map((k) => I[i + k] * 11), ux = F[b] - F[a], uz = F[b + 2] - F[a + 2], vx = F[c] - F[a], vz = F[c + 2] - F[a + 2];
      return F[a + 1] > ROOF.over_m && F[a + 4] > 0.97 && Math.abs(ux * vz - uz * vx) / 2 > ROOF.least_m2; };
    const of = (i) => { const s = F[I[i] * 11 + 9] & 1023; return stain[s] ? null : finish[s] === "brick" && tarred(i) ? "roofing" : finish[s] || "plain"; };
    for (let i = 0; i < many; i += 3) { const f = of(i); if (f) count[f] = (count[f] || 0) + 1; }
    for (const f in count) by[f] = { P: new Float32Array(count[f] * 9), N: new Float32Array(count[f] * 9), C: new Float32Array(count[f] * 9), o: 0 };
    for (let i = 0; i < many; i += 3) {
      const f = of(i), b = by[f]; if (!b) continue;
      const stuff = F[I[i] * 11 + 9] & 1023;
      for (let k = 0; k < 3; k += 1) {
        const q = I[i + k] * 11, shade = F[q + 8] <= 1 ? 0.62 + 0.38 * Math.max(0, F[q + 8]) : 1, c = f === "roofing" && finish[stuff] === "brick" ? ROOF.col : col[stuff] || [0.3, 0.3, 0.3];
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
    const bare = near.triangles, windows = touchedUp(near.by, HOMES.test(row.id), SASHED.test(row.id));
    // (Leaves, drapes and recesses are beside the building's own allowance, not out of it.)
    const added = Math.max(0, Object.values(near.by).reduce((k, b) => k + b.P.length / 9, 0) - bare);
    const n = await write(path.join(out, `${row.id}.glb`), row.id, near.by, Math.min(bare, NEAR_MOST) + added, lib);
    const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
    for (const b of Object.values(near.by)) for (let i = 0; i < b.P.length; i += 1) { const a = i % 3; if (b.P[i] < lo[a]) lo[a] = b.P[i]; if (b.P[i] > hi[a]) hi[a] = b.P[i]; }
    const farRaw = drawn(mesh, ops, W.stuffs, 5); if (farRaw.by.glass) { farRaw.by.pane = farRaw.by.glass; delete farRaw.by.glass; }
    const m = await write(path.join(out, `${row.id}-far.glb`), row.id, farRaw.by, FAR_MOST, lib, [0.002, 0.006]);
    const report = { id: row.id, triangles: n, far_triangles: m, level, finishes: Object.keys(near.by).sort(), box: [lo, hi].map((q) => q.map((v) => +v.toFixed(2))),
      kb: Math.round(statSync(path.join(out, `${row.id}.glb`)).size / 1024), far_kb: Math.round(statSync(path.join(out, `${row.id}-far.glb`)).size / 1024), trees: (W.trees || []).length, windows };
    writeFileSync(path.join(out, `${row.id}.json`), JSON.stringify(report));
    console.log(row.id, n, "far", m, `${report.kb} KB + ${report.far_kb} KB`, `${Date.now() - t0} ms`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
