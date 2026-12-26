// The shops' clothes rails, fitting room, folded clothes, mirror and parcels (docs/city/models/store/,
// drawn by docs/city/store-kit.mjs), put together from the parts of models the project already has and
// two of Poly Haven's. Nothing is modelled here: a rail is the steel shelf without its middle boards,
// one of its own tubes across it; a fitting room is a hospital screen's curtained panels stood round a
// mirror; folded clothes are the folded linen of the owner's own linen shelf.
//
//   node tools/dev/build_store_pieces.mjs <folder with Poly Haven's 1k ornate_mirror_01/ and cardboard_box_01/>
//
// Writes the GLBs and pieces.json (sizes, sources, licences).
import { statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, THREE, modelLoader } from "./raster.mjs";

const need = createRequire(resolve(ROOT, "tools/unreal/package.json")), pkg = (n) => import(pathToFileURL(need.resolve(n)).href);
const { Document, NodeIO } = await pkg("@gltf-transform/core"), { ALL_EXTENSIONS } = await pkg("@gltf-transform/extensions"), { dedup, prune, simplify, weld } = await pkg("@gltf-transform/functions");
const { MeshoptSimplifier } = await pkg("meshoptimizer"); await MeshoptSimplifier.ready;
const load = modelLoader(), SRC = resolve(process.argv[2]), OUT = resolve(ROOT, "docs/city/models/store"), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

//: A model's loose parts: [{box, tris: [[x, y, z, nx, ny, nz, u, v, r, g, b] x 3], mat}], joined by place.
async function parts(path) {
  const g = (await load(path)).scene, out = []; g.updateMatrixWorld(true);
  g.traverse((o) => {
    if (!o.isMesh) return;
    const A = o.geometry.attributes, ix = o.geometry.index, n = ix ? ix.count : A.position.count, N = new THREE.Matrix3().getNormalMatrix(o.matrixWorld), v = new THREE.Vector3(), up = new Map();
    const find = (k) => { while (up.get(k) !== k) k = up.get(k); return k; };
    const corner = (k) => { const i = ix ? ix.getX(k) : k; v.fromBufferAttribute(A.position, i).applyMatrix4(o.matrixWorld); const p = v.toArray(); if (A.normal) v.fromBufferAttribute(A.normal, i).applyMatrix3(N).normalize(); else v.set(0, 0, 0);
      return [...p, ...v.toArray(), A.uv ? A.uv.getX(i) : 0, A.uv ? A.uv.getY(i) : 0, ...(A.color ? [A.color.getX(i), A.color.getY(i), A.color.getZ(i)] : [1, 1, 1])]; };
    const key = (c) => c.slice(0, 3).map((q) => q.toFixed(3)).join(), tris = [];
    for (let k = 0; k < n; k += 3) {
      const t = [0, 1, 2].map((q) => corner(k + q));
      if (!A.normal) { const e = [1, 2].map((q) => new THREE.Vector3(...t[q].slice(0, 3)).sub(new THREE.Vector3(...t[0].slice(0, 3)))), f = e[0].cross(e[1]).normalize().toArray(); for (const c of t) c.splice(3, 3, ...f); }
      const ks = t.map(key); for (const q of ks) if (!up.has(q)) up.set(q, q);
      up.set(find(ks[0]), find(ks[1])); up.set(find(ks[2]), find(ks[1])); tris.push([t, ks[0]]);
    }
    const by = new Map();
    for (const [t, k] of tris) { const r = find(k), e = by.get(r) || by.set(r, { tris: [], box: new THREE.Box3(), mat: o.material }).get(r); e.tris.push(t); for (const c of t) e.box.expandByPoint(v.set(c[0], c[1], c[2])); }
    out.push(...by.values());
  });
  return out;
}
//: Parts moved by a matrix (scale, turn, place) as new parts; ``look``: {colour, name} their new material.
const put = (list, m, look = null) => {
  const N = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
  return list.map((p) => ({ mat: p.mat, look: look || p.look, tris: p.tris.map((t) => t.map((c) => [...v.set(c[0], c[1], c[2]).applyMatrix4(m).toArray(), ...v.set(c[3], c[4], c[5]).applyMatrix3(N).normalize().toArray(), ...c.slice(6)])) }));
};
const at = (x, y, z, yaw = 0, s = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(...s));

const record = { schema: "kerbside.store_pieces/1", note: "Shop furniture put together from the parts of other models: tools/dev/build_store_pieces.mjs. Used by docs/city/store-kit.mjs.", models: {} };
async function write(id, list, { sources, license, most = 0 }) {
  const doc = new Document(), buffer = doc.createBuffer(), mesh = doc.createMesh(id), mats = new Map(), groups = new Map();
  for (const p of list) { const k = p.mat.uuid + (p.look?.name || ""); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  for (const [k, ps] of groups) {
    const { mat, look } = ps[0], corners = ps.flatMap((p) => p.tris.flat());
    const acc = (type, from, size) => doc.createAccessor().setType(type).setArray(Float32Array.from(corners.flatMap((c) => c.slice(from, from + size)))).setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute("POSITION", acc("VEC3", 0, 3)).setAttribute("NORMAL", acc("VEC3", 3, 3)).setAttribute("TEXCOORD_0", acc("VEC2", 6, 2));
    if (corners.some((c) => c[8] !== 1 || c[9] !== 1 || c[10] !== 1)) prim.setAttribute("COLOR_0", acc("VEC3", 8, 3));
    if (!mats.has(k)) {
      const m = doc.createMaterial(look?.name || mat.name || id), c = look?.colour ? new THREE.Color(look.colour) : mat.color;
      m.setBaseColorFactor([c.r, c.g, c.b, 1]).setRoughnessFactor(look?.rough ?? 0.75).setMetallicFactor(look?.metal ?? 0).setDoubleSided(Boolean(look?.both));
      if (mat.map?.image?.toBuffer && !look?.plain) m.setBaseColorTexture(doc.createTexture(`${id}-${mats.size}`).setMimeType("image/jpeg").setImage(new Uint8Array(mat.map.image.toBuffer("image/jpeg", 85))));
      mats.set(k, m);
    }
    prim.setMaterial(mats.get(k)); mesh.addPrimitive(prim);
  }
  doc.createScene().addChild(doc.createNode(id).setMesh(mesh));
  await doc.transform(weld(), dedup());
  const count = () => mesh.listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  if (most && count() > most) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: most / count(), error: 0.004 }));
  await doc.transform(prune());
  const file = resolve(OUT, `${id}.glb`); await io.write(file, doc);
  const size = new THREE.Box3(); for (const p of list) for (const t of p.tris) for (const c of t) size.expandByPoint(new THREE.Vector3(c[0], c[1], c[2]));
  record.models[id] = { file: `${id}.glb`, size_m: size.getSize(new THREE.Vector3()).toArray().map((x) => +x.toFixed(3)), triangles: count(), bytes: statSync(file).size, license, sources };
  console.log(id, JSON.stringify(record.models[id]).slice(0, 160), size.min.toArray().map((x) => x.toFixed(2)).join());
}

const near = (a, b) => Math.abs(a - b) < 0.02;
// ---- rails: the steel shelf's two ends, its top and bottom boards, and one of its own tubes across ----
const shelf = await parts("city/models/store/wall-shelf.glb"), STEEL = "Poly Haven, Steel Frame Shelves 01 (James Ray Cock), https://polyhaven.com/a/steel_frame_shelves_01, by way of docs/city/models/store/wall-shelf.glb";
const ends = shelf.filter((p) => p.box.max.y > 2 && p.box.min.y < 0.1), level = (y0, y1) => shelf.filter((p) => p.box.min.y > y0 && p.box.max.y < y1), tube = shelf.filter((p) => near(p.box.min.y, 1.61) && p.box.min.z > 0.2);
if (ends.length !== 2 || tube.length !== 1) throw new Error("the steel shelf is not the one this was written for");
// (The hanging bar, its middle 1.62 m up, runs from one end's cross tube to the other's.)
const bar = put(tube, at(0, 0, -(tube[0].box.min.z + tube[0].box.max.z) / 2));
await write("wall-rail", [...ends, ...level(0.05, 0.2), ...level(2.05, 2.2), ...bar], { sources: [STEEL], license: "CC0-1.0" });
//: Free-standing: the same ends lower, a tube at the top and two at the foot.
const LOW = 1.62 / 2.1, foot = level(0.05, 0.2).filter((p) => p.box.max.z - p.box.min.z < 0.1), top = level(2.05, 2.2).filter((p) => p.box.min.z > 0.2);
await write("floor-rail", [...put([...ends, ...foot], at(0, 0, 0, 0, [1, LOW, 1])), ...put(top, at(0, 1.62 - (top[0].box.min.y + top[0].box.max.y) / 2, -(top[0].box.min.z + top[0].box.max.z) / 2))], { sources: [STEEL], license: "CC0-1.0" });

// ---- a mirror and a fitting room ----
const MIRROR = "Poly Haven, Ornate Mirror 01, https://polyhaven.com/a/ornate_mirror_01";
const glass = await parts(resolve(SRC, "ornate_mirror_01/ornate_mirror_01.gltf")), whole = (list) => list.reduce((b, p) => b.union(p.box), new THREE.Box3());
const gb = whole(glass), K = 1.5 / (gb.max.y - gb.min.y);
//: The mirror hung on what is behind it: its back at z 0, its face to -z.
const mirror = put(put(glass, at(-(gb.min.x + gb.max.x) / 2, -gb.min.y, -gb.min.z)), at(0, 0, 0, Math.PI, [K, K, K]));
await write("mirror", mirror, { sources: [MIRROR], license: "CC0-1.0", most: 1500 });
const screen = await parts("interior-assets/business-lowpoly/medical-privacy-screen.glb"), SCREEN = "Grab3D, Cozy Hospital & Medical Kit, privacy screen, https://grab3d.com/kits/cozy-hospital-medical/, by way of docs/interior-assets/business-lowpoly/medical-privacy-screen.glb";
// (The middle panel: its frame and its pleated cloth, off its castors; not the red mark on its top bar.)
const middle = screen.filter((p) => { const c = p.box.getCenter(new THREE.Vector3()); return Math.abs(c.x + 0.005) < 0.305 && p.box.min.y > 0.05 && p.box.max.y - p.box.min.y > 0.01 && !(p.box.min.y > 1.69 && p.box.max.x - p.box.min.x < 0.2); });
// (The cloth a shop's: a warm grey for a ward's green, its painted folds kept.)
{
  const im = middle[0].mat.map.image, g = im.getContext("2d"), d = g.getImageData(0, 0, im.width, im.height);
  for (let i = 0; i < d.data.length; i += 4) { const [r, gr, b] = d.data.slice(i, i + 3); if (gr < r + 12) continue; const l = Math.min(1, (0.3 * r + 0.6 * gr + 0.1 * b) / 190); d.data[i] = 205 * l; d.data[i + 1] = 188 * l; d.data[i + 2] = 172 * l; }
  g.putImageData(d, 0, 0);
}
const mb = whole(middle), mw = mb.max.x - mb.min.x, up = 2.05 / (mb.max.y - mb.min.y), SIDE = 1.2, wide = SIDE / 2 / mw;
const panel = put(middle, at(-(mb.min.x + mb.max.x) / 2, -mb.min.y, -(mb.min.z + mb.max.z) / 2));
const stand = (x, z, yaw, w = wide) => put(panel, at(x, 0, z, yaw, [w, up, 1]));
await write("fitting", [
  ...[-1, 1].flatMap((s) => [-1, 1].flatMap((k) => stand(s * SIDE / 2, k * SIDE / 4, Math.PI / 2))),
  // (Its own curtain, drawn back to one side: half the way in is open.)
  ...stand(-SIDE / 4, -SIDE / 2, 0), ...put(mirror, at(0, 0.35, SIDE / 2 + 0.03)),
], { sources: [SCREEN, MIRROR], license: "CC0-1.0", most: 14000 });

// ---- folded clothes and parcels ----
const linen = await parts("interior-assets/spawn/home/shelf-2.glb"), LINEN = "the owner's own Spawn world, linen shelf, by way of docs/interior-assets/spawn/home/shelf-2.glb";
const fold = linen.filter((p) => p.box.max.x - p.box.min.x > 0.5 && p.box.max.x - p.box.min.x < 0.65 && p.box.min.y > 0.1 && p.box.max.y < 0.43), fb = whole(fold);
if (fold.length !== 3) throw new Error(`${fold.length} folded things`);
// (As big as folded jumpers; white, so each stack is given its shop's colours.)
const pile = [0, 1, 2, 3, 4].flatMap((i) => { const one = fold[1], b = one.box, turn = i % 2 ? Math.PI : 0; return put([one], at(0, 0.044 * i, 0, turn, [0.5, 0.42, 0.95]).multiply(at(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2)), { name: "folded cloth", colour: "#ffffff", rough: 0.95 }); });
await write("folded", pile.map((p) => ({ ...p, tris: p.tris.map((t) => t.map((c) => [...c.slice(0, 8), 1, 1, 1])) })), { sources: [LINEN], license: "owner's content" });
const carton = await parts(resolve(SRC, "cardboard_box_01/cardboard_box_01.gltf")), cb = whole(carton);
await write("carton", put(carton, at(-(cb.min.x + cb.max.x) / 2, -cb.min.y, -(cb.min.z + cb.max.z) / 2)), { sources: ["Poly Haven, Cardboard Box 01, https://polyhaven.com/a/cardboard_box_01"], license: "CC0-1.0", most: 1500 });
writeFileSync(resolve(OUT, "pieces.json"), `${JSON.stringify(record, null, 1)}\n`);
