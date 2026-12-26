// The courts' basket and ball as Unreal's meshes (docs/181-unreal-basketball.md).
//
//   node tools/unreal/hoops_models.mjs <out dir>
//
// The page's own (docs/city/hoops/hardware.mjs, draw.mjs), metres, y up. The basket's colours are at its points
// there; here they are one of eight (hoops_setup.py STEEL_HLSL has them) by the picture's u, and how worn it is
// by its v, for Unreal's importer has its own mind about points' colours. The ring's middle is over nought and
// the board toward +x.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import * as THREE from "three";
import { BALL_R } from "../../docs/city/hoops/ball.mjs";
import { loadCity } from "../../server/city/http.mjs";
import { frameOf } from "../../server/live/district.mjs";
import { courtsOf } from "../../server/live/hoops.mjs";
import { hoopGeometry } from "../../docs/city/hoops/hardware.mjs";

const out = process.argv[2]; if (!out) throw new Error("node tools/unreal/hoops_models.mjs <out dir>");
mkdirSync(out, { recursive: true });
const io = new NodeIO(), palette = [], said = {};
async function put(name, g, uv) {
  const doc = new Document(), buffer = doc.createBuffer(), acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer), P = g.attributes.position.array, I = g.index ? [...g.index.array] : [...Array(P.length / 3).keys()];
  const prim = doc.createPrimitive().setAttribute("POSITION", acc("VEC3", new Float32Array(P))).setAttribute("NORMAL", acc("VEC3", new Float32Array(g.attributes.normal.array))).setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(uv))).setIndices(acc("SCALAR", new Uint32Array(I))).setMaterial(doc.createMaterial(name));
  doc.createScene().addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  writeFileSync(resolve(out, `${name}.glb`), await io.writeBinary(doc)); said[name] = I.length / 3;
}
const basket = hoopGeometry(THREE, { near: true }), C = basket.attributes.color.array, W = basket.attributes.kbWear.array, uv = [];
for (let i = 0; i < W.length; i += 1) { const c = [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]].map((v) => Math.round(v * 1000) / 1000), key = c.join(); let n = palette.findIndex((p) => p.join() === key); if (n < 0) n = palette.push(c) - 1; if (n > 7) throw new Error("more than eight colours"); uv.push((n + 0.5) / 8, W[i]); }
await put("SM_Basket", basket, uv);
const ball = new THREE.SphereGeometry(BALL_R, 64, 40), T = ball.attributes.uv.array; for (let i = 1; i < T.length; i += 2) T[i] = 1 - T[i];
await put("SM_Ball", ball, T);
// Where the map's courts are (cm, Unreal's way round): hoops_old_baskets.py takes the baskets of an earlier export out there.
const courts = courtsOf([], frameOf(loadCity().canon.projection)).map((c) => ({ x: c.x * 100, y: c.z * 100, yaw: (-c.a * 180) / Math.PI, l: c.l * 100, ends: c.s === "basketball" ? [-1, 1] : [-1] }));
writeFileSync(resolve(out, "courts.json"), JSON.stringify(courts));
writeFileSync(resolve(out, "models.json"), JSON.stringify({ schema: "kerbside.unreal_hoops/1", palette, triangles: said }, null, 1)); console.log(JSON.stringify({ palette, said }));
