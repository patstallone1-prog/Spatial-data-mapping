// Writes a piece from the owner's Spawn world to glTF, in metres, through Kerbside's own builder
// (builder.mjs). Usage:
//
//   node export.mjs <world dir> <piece> '<thing json>' <lod> <size x,y,z> <out.glb> [surfaces dir] [texture scale]
//
// e.g. node export.mjs ~/spawn/game-1 civic '{"kind":"call"}' 0 0.84,2.26,0.72 phone.glb surfaces 3
//
// The piece is copied beside a builder shim (its "lib/mesh" import pointed at builder.mjs), run, and
// its buckets written: one primitive per bucket, vertex colours, normals smoothed to the bucket's
// crease angle, printed textures drawn again at ``texture scale`` times their size (so the
// lettering is sharp at arm's length), PBR surfaces mapped by box projection at their own repeat.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const [world, piece, thingJson, lodArg, sizeArg, out, surfacesDir = "", scaleArg = "3", nodeModules = process.env.SPAWN_KIT_MODULES] = process.argv.slice(2);
const require = createRequire(path.join(nodeModules || here, "x.js"));
const { createCanvas } = require("@napi-rs/canvas");
const THREE = require("three");
const { mergeVertices, toCreasedNormals } = await import(pathToFileURL(require.resolve("three/examples/jsm/utils/BufferGeometryUtils.js")).href);
const { Document, NodeIO } = require("@gltf-transform/core");
const sharp = require("sharp");

// Printed textures: an OffscreenCanvas of the size the piece asks for, drawn at ``scale`` times.
const SCALE = Number(scaleArg) || 1;
globalThis.OffscreenCanvas = class {
  constructor(w, h) {
    this.width = w; this.height = h;
    this.real = createCanvas(Math.round(w * SCALE), Math.round(h * SCALE));
    this.ctx = this.real.getContext("2d");
    this.ctx.scale(SCALE, SCALE);
  }
  getContext() { return this.ctx; }
};

// Stage the world's .js files with lib/mesh pointed at the builder.
const stage = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "spawn-kit-"));
fs.copyFileSync(path.join(here, "builder.mjs"), path.join(stage, "builder.mjs"));
// (Kerbside's own glue pieces, pieces/*.js, stand beside the world's files: they call its furniture.)
const pieceDir = path.join(here, "pieces");
const sources = [...fs.readdirSync(world).map((f) => [world, f]), ...(fs.existsSync(pieceDir) ? fs.readdirSync(pieceDir).map((f) => [pieceDir, f]) : [])];
for (const [dir, f] of sources) {
  if (!f.endsWith(".js")) continue;
  let s = fs.readFileSync(path.join(dir, f), "utf8");
  s = s.replace(/from\s*(['"])lib\/mesh\1/g, "from './builder.mjs'").replace(/from\s*(['"])lib\/[^'"]+\1/g, "from './builder.mjs'");
  fs.writeFileSync(path.join(stage, f.replace(/\.js$/, ".mjs")), s.replace(/from\s*(['"])\.\/([\w-]+)\.js\1/g, "from './$2.mjs'").replace(/import\s*(['"])\.\/([\w-]+)\.js\1/g, "import './$2.mjs'"));
}
const mod = await import(pathToFileURL(path.join(stage, `${piece}.mjs`)).href);
const m = { buckets: [], vertex() {}, instance() {} };
const thing = { [piece]: JSON.parse(thingJson || "{}") };
mod.mesh(m, Number(lodArg) || 0, thing);
const size = sizeArg.split(",").map(Number);

// --- write ---------------------------------------------------------------------------------------
const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene(piece), root = doc.createNode(piece);
scene.addChild(root);
const textureCache = new Map();
async function png(name) {
  if (textureCache.has(name)) return textureCache.get(name);
  let tex = null;
  const t = mod.textures?.[name];
  if (t?.source?.real) {
    const image = t.source.real.toBuffer("image/png");
    tex = doc.createTexture(name).setImage(image).setMimeType("image/png");
  }
  textureCache.set(name, tex);
  return tex;
}
const surfaceCache = new Map();
async function surfaceSet(name) {
  if (surfaceCache.has(name)) return surfaceCache.get(name);
  const dir = surfacesDir && path.join(surfacesDir, name);
  let set = null;
  if (dir && fs.existsSync(path.join(dir, "basecolor.png"))) {
    const tex = (label, image) => doc.createTexture(`${name}-${label}`).setImage(image).setMimeType("image/png");
    const file = (f) => path.join(dir, f);
    // glTF reads roughness from green and metalness from blue: pack the two greys so.
    let orm = null;
    if (fs.existsSync(file("roughness.png"))) {
      const rough = await sharp(file("roughness.png")).greyscale().raw().toBuffer({ resolveWithObject: true });
      const metal = fs.existsSync(file("metalness.png")) ? await sharp(file("metalness.png")).greyscale().resize(rough.info.width, rough.info.height).raw().toBuffer() : null;
      const px = Buffer.alloc(rough.info.width * rough.info.height * 3);
      for (let i = 0; i < rough.info.width * rough.info.height; i++) { px[i * 3] = 255; px[i * 3 + 1] = rough.data[i * rough.info.channels]; px[i * 3 + 2] = metal ? metal[i] : 255; }
      orm = tex("orm", await sharp(px, { raw: { width: rough.info.width, height: rough.info.height, channels: 3 } }).png().toBuffer());
    }
    set = { color: tex("basecolor", fs.readFileSync(file("basecolor.png"))), normal: fs.existsSync(file("normal.png")) ? tex("normal", fs.readFileSync(file("normal.png"))) : null, rough: orm, metal: fs.existsSync(file("metalness.png")) };
  } else console.warn(`spawn-kit: no surface set "${name}" (drawn in its colour)`);
  surfaceCache.set(name, set);
  return set;
}
// Keep only what lies under a height (the tree pit without its tree): SPAWN_KIT_CLIP_Y, in metres.
const clipY = process.env.SPAWN_KIT_CLIP_Y ? Number(process.env.SPAWN_KIT_CLIP_Y) : null;
if (clipY !== null) for (const b of m.buckets) {
  const P = [], U = [], C = [];
  for (let t = 0; t < b.positions.length / 9; t++) {
    let high = -Infinity;
    for (let k = 0; k < 3; k++) high = Math.max(high, (b.positions[t * 9 + k * 3 + 1] + 0.5) * size[1]);
    if (high > clipY) continue;
    P.push(...b.positions.slice(t * 9, t * 9 + 9)); U.push(...b.uvs.slice(t * 6, t * 6 + 6)); C.push(...b.colors.slice(t * 9, t * 9 + 9));
  }
  b.positions = P; b.uvs = U; b.colors = C;
}
// Keep only what lies within a half-width of the middle (a bed without the nightstands drawn with
// it: Kerbside places its own): SPAWN_KIT_KEEP_X, in metres, by each triangle's middle.
const keepX = process.env.SPAWN_KIT_KEEP_X ? Number(process.env.SPAWN_KIT_KEEP_X) : null;
if (keepX !== null) for (const b of m.buckets) {
  const P = [], U = [], C = [];
  for (let t = 0; t < b.positions.length / 9; t++) {
    const mid = (b.positions[t * 9] + b.positions[t * 9 + 3] + b.positions[t * 9 + 6]) / 3 * size[0];
    if (Math.abs(mid) > keepX) continue;
    P.push(...b.positions.slice(t * 9, t * 9 + 9)); U.push(...b.uvs.slice(t * 6, t * 6 + 6)); C.push(...b.colors.slice(t * 9, t * 9 + 9));
  }
  b.positions = P; b.uvs = U; b.colors = C;
}
m.buckets = m.buckets.filter((b) => b.positions.length);
let triangles = 0;
for (const b of m.buckets) {
  let geo = new THREE.BufferGeometry();
  const pos = new Float32Array(b.positions);
  // Spawn's mesh spans -0.5..0.5 of the thing's size; Kerbside's models stand on their origin.
  for (let i = 0; i < pos.length; i += 3) { pos[i] *= size[0]; pos[i + 1] = (pos[i + 1] + 0.5) * size[1]; pos[i + 2] *= size[2]; }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(b.colors), 3));
  let uv = new Float32Array(b.uvs);
  if (b.surface) {
    // Box projection at the surface's repeat (metres), by each triangle's facing.
    uv = new Float32Array(pos.length / 3 * 2);
    const a = new THREE.Vector3(), bb = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.length / 9; i++) {
      a.fromArray(pos, i * 9); bb.fromArray(pos, i * 9 + 3); c.fromArray(pos, i * 9 + 6);
      n.subVectors(bb, a).cross(c.clone().sub(a));
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      for (let k = 0; k < 3; k++) {
        const x = pos[i * 9 + k * 3], y = pos[i * 9 + k * 3 + 1], z = pos[i * 9 + k * 3 + 2];
        const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
        uv[(i * 3 + k) * 2] = u / b.meters; uv[(i * 3 + k) * 2 + 1] = v / b.meters;
      }
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  // Spawn draws both sides and lights the side seen: the normals here follow the winding, and the
  // material is two-sided.
  geo = b.smooth > 0 ? toCreasedNormals(geo, b.smooth) : (geo.computeVertexNormals(), geo);
  geo = mergeVertices(geo, 1e-5);
  triangles += geo.index.count / 3;
  const acc = (arr, type) => doc.createAccessor().setArray(arr).setType(type).setBuffer(buffer);
  const prim = doc.createPrimitive()
    .setAttribute("POSITION", acc(geo.attributes.position.array, "VEC3"))
    .setAttribute("NORMAL", acc(geo.attributes.normal.array, "VEC3"))
    .setAttribute("COLOR_0", acc(geo.attributes.color.array, "VEC3"))
    .setIndices(acc(new Uint32Array(geo.index.array), "SCALAR"));
  const textured = b.texture || b.surface;
  if (textured) prim.setAttribute("TEXCOORD_0", acc(geo.attributes.uv.array, "VEC2"));
  const mat = doc.createMaterial(b.texture === "diodeGrid" ? `signal-lamp:${Math.round(b.roughness * 4)}` : b.texture || b.surface || "").setDoubleSided(true).setRoughnessFactor(b.roughness).setMetallicFactor(b.metalness);
  if (b.emissive) mat.setEmissiveFactor(b.emissive.slice(0, 3).map((v) => Math.min(1, v * Math.min(1, b.emissive[3]))));
  if (b.opacity < 1) mat.setAlphaMode("BLEND").setBaseColorFactor([1, 1, 1, b.opacity]);
  if (b.texture) { const t = await png(b.texture); if (t) mat.setBaseColorTexture(t).setAlphaMode("MASK").setAlphaCutoff(0.5); }
  if (b.surface) {
    const set = await surfaceSet(b.surface);
    if (set?.color) mat.setBaseColorTexture(set.color);
    if (set?.normal) mat.setNormalTexture(set.normal);
    if (set?.rough) { mat.setMetallicRoughnessTexture(set.rough).setRoughnessFactor(1); if (set.metal) mat.setMetallicFactor(1); }
  }
  const node = doc.createNode().setMesh(doc.createMesh().addPrimitive(prim.setMaterial(mat)));
  root.addChild(node);
}
await new NodeIO().write(out, doc);
fs.rmSync(stage, { recursive: true, force: true });
console.log(JSON.stringify({ piece, thing: thing[piece], lod: Number(lodArg) || 0, buckets: m.buckets.length, triangles, out }));
