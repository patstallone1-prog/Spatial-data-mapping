// The panel the kitchen's walls, floor and ceiling are of (docs/212): the shops' own stone floor (docs/178,
// docs/interior-assets/spawn/trades/floor-stone.glb) as a plain glb. It lies there compressed in ways the importer does not read.
//
//     node tools/unreal/kitchen_panel.mjs        -> unreal/assets/kitchen/wall.glb
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshoptDecoder } from "../../docs/vendor/three-0.160.0/examples/jsm/libs/meshopt_decoder.module.js";

const root = new URL("../../", import.meta.url).pathname, from = "docs/interior-assets/spawn/trades/floor-stone.glb";
const data = execFileSync("git", ["show", `HEAD:${from}`], { cwd: root, maxBuffer: 1 << 26 }), size = data.readUInt32LE(12), doc = JSON.parse(data.subarray(20, 20 + size)), blob = data.subarray(28 + size);
await MeshoptDecoder.ready;
const view = (i) => {
  const v = doc.bufferViews[i], x = v.extensions?.EXT_meshopt_compression; if (!x) return { bytes: blob.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), step: v.byteStride };
  const out = new Uint8Array(x.count * x.byteStride); MeshoptDecoder.decodeGltfBuffer(out, x.count, x.byteStride, blob.subarray(x.byteOffset || 0, (x.byteOffset || 0) + x.byteLength), x.mode, x.filter); return { bytes: out, step: x.byteStride };
};
const KIND = { 5120: ["getInt8", 1, 127], 5121: ["getUint8", 1, 255], 5122: ["getInt16", 2, 32767], 5123: ["getUint16", 2, 65535], 5125: ["getUint32", 4, 1], 5126: ["getFloat32", 4, 1] };
const read = (i) => {
  const a = doc.accessors[i], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], [get, wide, most] = KIND[a.componentType], v = view(a.bufferView), d = new DataView(v.bytes.buffer, v.bytes.byteOffset, v.bytes.byteLength), step = v.step || n * wide;
  return Array.from({ length: a.count }, (_, k) => Array.from({ length: n }, (_, c) => { const x = d[get]((a.byteOffset || 0) + k * step + c * wide, true); return a.normalized ? Math.max(-1, x / most) : x; }));
};
const part = doc.meshes[0].primitives[0], t = doc.nodes[0].translation || [0, 0, 0], s = doc.nodes[0].scale || [1, 1, 1], pos = read(part.attributes.POSITION).map((p) => p.map((x, k) => x * s[k] + t[k]));
const nor = read(part.attributes.NORMAL).map((n) => n.slice(0, 3)), M = doc.materials[0].pbrMetallicRoughness, uvX = M.baseColorTexture.extensions?.KHR_texture_transform, uv = read(part.attributes.TEXCOORD_0).map(([u, v]) => [u * (uvX?.scale?.[0] ?? 1) + (uvX?.offset?.[0] ?? 0), v * (uvX?.scale?.[1] ?? 1) + (uvX?.offset?.[1] ?? 0)]), ind = read(part.indices).flat();
const into = mkdtempSync(join(tmpdir(), "panel-")); let picture;
try { writeFileSync(join(into, "a.webp"), view(doc.images[0].bufferView).bytes); execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", join(into, "a.webp"), "--out", join(into, "a.jpg")], { stdio: "ignore" }); picture = readFileSync(join(into, "a.jpg")); } finally { rmSync(into, { recursive: true }); }
const bufs = [Buffer.from(new Float32Array(pos.flat()).buffer), Buffer.from(new Float32Array(nor.flat()).buffer), Buffer.from(new Float32Array(uv.flat()).buffer), Buffer.from(new Uint32Array(ind).buffer), picture], views = [], parts = []; let at = 0;
for (const b of bufs) { views.push({ buffer: 0, byteOffset: at, byteLength: b.length }); const pad = Buffer.alloc((4 - (b.length % 4)) % 4); parts.push(b, pad); at += b.length + pad.length; }
const ends = (f) => [0, 1, 2].map((k) => f(...pos.map((p) => p[k])));
const out = { asset: { version: "2.0", generator: "kitchen_panel.mjs" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "wall", mesh: 0 }], meshes: [{ name: "wall", primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  materials: [{ name: "stone", doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.55 } }], textures: [{ source: 0, sampler: 0 }], samplers: [{ wrapS: 10497, wrapT: 10497 }], images: [{ name: "stone", mimeType: "image/jpeg", bufferView: 4 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: pos.length, type: "VEC3", min: ends(Math.min), max: ends(Math.max) }, { bufferView: 1, componentType: 5126, count: nor.length, type: "VEC3" }, { bufferView: 2, componentType: 5126, count: uv.length, type: "VEC2" }, { bufferView: 3, componentType: 5125, count: ind.length, type: "SCALAR" }], bufferViews: views, buffers: [{ byteLength: at }] };
let head = Buffer.from(JSON.stringify(out)); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]); const H = Buffer.alloc(20), B = Buffer.alloc(8);
H.write("glTF"); H.writeUInt32LE(2, 4); H.writeUInt32LE(28 + head.length + at, 8); H.writeUInt32LE(head.length, 12); H.write("JSON", 16); B.writeUInt32LE(at, 0); B.write("BIN\0", 4);
writeFileSync(join(root, "unreal/assets/kitchen/wall.glb"), Buffer.concat([H, head, B, ...parts])); console.log({ pos, nor, uv, ind, kb: Math.round((28 + head.length + at) / 1024) });
