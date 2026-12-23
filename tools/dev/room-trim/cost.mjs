// What the stored houses' interiors cost to build (docs/154): draws, triangles, milliseconds.
//   node tools/dev/room-trim/cost.mjs [every nth layout, 12] [another renderer.mjs to compare, from docs/inferred-interiors/]
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as THREE from "../../../docs/vendor/three-0.160.0/three.module.min.js";
import { applyLayoutRules } from "../../../docs/inferred-interiors/layout-rules.mjs";
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => (t[k] = v, true) }), width: 0, height: 0 }) };
const docs = fileURLToPath(new URL("../../../docs/", import.meta.url)), files = [], step = Number(process.argv[2] || 12);
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".json")) files.push(p); } };
for (const d of ["inferred-interiors", "inferred-restaurants", "inferred-residential", "inferred-stores"]) walk(path.join(docs, d));
const { buildInferredHouse } = await import(process.argv[3] ? path.resolve(process.argv[3]) : path.join(docs, "inferred-interiors/renderer.mjs"));
const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
let ms, tris, meshes, trim, failed;
for (let round = 0; round < 2; round += 1) { // (Twice: the first warms the compiler.)
  ms = []; tris = []; meshes = []; trim = []; failed = [];
  for (let i = 0; i < files.length; i += step) {
    let house; try { house = JSON.parse(fs.readFileSync(files[i], "utf8")); } catch { continue; } if (!house.storeys) continue;
    house = applyLayoutRules(house); for (const f of house.storeys) f.objects = [];
    try {
      const t0 = performance.now(), b = buildInferredHouse(THREE, house, { wallHeight: 4.5, exterior: false, ceilings: true, entranceDoors: false }); ms.push(performance.now() - t0);
      let t = 0, m = 0, k = 0; b.group.traverse((o) => { if (!o.isMesh) return; const n = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; t += n; m += 1; if (o.userData?.surface === "room_trim") k += n; });
      tris.push(t); meshes.push(m); trim.push(k);
    } catch (e) { failed.push([path.basename(files[i]), String(e)]); }
  }
}
console.log({ houses: ms.length, failed, draws: median(meshes), triangles: median(tris), trimTriangles: median(trim), buildMs: +median(ms).toFixed(1), slowestMs: +Math.max(...ms).toFixed(1) });
