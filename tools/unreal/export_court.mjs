// The courthouse a hearing is held in, as Unreal's meshes (docs/167-unreal-systems.md).
//
//   node tools/unreal/export_court.mjs <out dir>
//
// The page builds it (docs/city/courthouse.mjs buildCourthouse) under where you stood when your case
// is called; Unreal stands the same building in the same place (AKerbsidePlay::ReadCourt). One file a
// material -- court_00.glb and on -- its plan's frame kept: metres, x east, z south, the floor at 0.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { Document, NodeIO } from "@gltf-transform/core";
import * as THREE from "three";
import { buildCourthouse } from "../../docs/city/courthouse.mjs";

const out = process.argv[2];
if (!out) throw new Error("node tools/unreal/export_court.mjs <out dir>");
globalThis.document = { createElement: (tag) => { if (tag !== "canvas") throw new Error(tag); return createCanvas(8, 8); } };
const { group } = buildCourthouse(THREE, { judge: "" });
group.updateMatrixWorld(true);
const by = new Map();
group.traverse((o) => { if (o.isMesh && o.visible && o.geometry?.attributes?.position) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!by.has(m)) by.set(m, []); by.get(m).push(o); } });
mkdirSync(out, { recursive: true });
const io = new NodeIO(), parts = [], linear = (c) => [c.r, c.g, c.b, 1];
for (const [m, meshes] of by) {
  // (A pane of nothing but a view of the street, or clear glass: left open.)
  if (m.transparent && (m.opacity ?? 1) < 0.5) continue;
  const P = [], N = [], T = [], I = [], v = new THREE.Vector3();
  for (const o of meshes) {
    const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, rep = m.map?.repeat;
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k += 1) {
      const world = o.matrixWorld.clone(), at = P.length / 3;
      if (o.isInstancedMesh) { const own = new THREE.Matrix4(); o.getMatrixAt(k, own); world.multiply(own); }
      const turn = new THREE.Matrix3().getNormalMatrix(world);
      for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(world); P.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize(); N.push(v.x, v.y, v.z);
        T.push((t ? t.getX(i) : 0) * (rep?.x ?? 1), 1 - (t ? t.getY(i) : 0) * (rep?.y ?? 1));
      }
      const index = g.index ? [...g.index.array] : Array.from({ length: p.count }, (_, i) => i);
      for (const i of index) I.push(at + i);
    }
  }
  const doc = new Document(), buffer = doc.createBuffer(), name = `court_${String(parts.length).padStart(2, "0")}`;
  const put = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const flat = Boolean(m.isMeshBasicMaterial), mat = doc.createMaterial(name).setBaseColorFactor(linear(m.color)).setRoughnessFactor(m.roughness ?? 0.6).setMetallicFactor(m.metalness ?? 0).setDoubleSided(m.side === THREE.DoubleSide);
  if (m.map?.image) mat.setBaseColorTexture(doc.createTexture(name).setMimeType("image/png").setImage(new Uint8Array(m.map.image.toBuffer("image/png"))));
  if (flat && !m.map) mat.setEmissiveFactor(linear(m.color).slice(0, 3));
  const prim = doc.createPrimitive().setAttribute("POSITION", put("VEC3", new Float32Array(P))).setAttribute("NORMAL", put("VEC3", new Float32Array(N))).setAttribute("TEXCOORD_0", put("VEC2", new Float32Array(T))).setIndices(put("SCALAR", new Uint32Array(I))).setMaterial(mat);
  doc.createScene().addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  writeFileSync(resolve(out, `${name}.glb`), await io.writeBinary(doc));
  parts.push({ name, triangles: I.length / 3, picture: Boolean(m.map), lit: flat });
}
writeFileSync(resolve(out, "court.json"), JSON.stringify({ schema: "kerbside.unreal_court/1", parts }, null, 1));
console.log(JSON.stringify({ parts: parts.length, triangles: parts.reduce((s, p) => s + p.triangles, 0) }));
