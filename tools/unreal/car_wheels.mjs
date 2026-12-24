// A car's wheels as parts of their own, and where its number plates go, for Unreal
// (tools/unreal/unpack_models.mjs). The page turns a car's wheels in its shader, by a hub told to
// each corner (docs/city/vehicles.mjs wheelRig); Unreal turns whole parts (AKerbsideLiveCity
// RollWheels), so the same wheels, found the same way, are cut out of the parts they came in:
// `wheel_rear` (an axle: both roll about one line), `wheel_front_left`, `wheel_front_right` (each
// steers about its own middle). Each is written in the model's own frame, with only its own corners:
// its middle is its hub.
import * as THREE from "three";
import { vehicleLampAnchors, wheelRig } from "../../docs/city/vehicles.mjs";

//: Each part of the file: its node's place, and its geometry in the model's frame.
function partsOf(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const part of mesh.listPrimitives()) {
      const at = part.getAttribute("POSITION"), index = part.getIndices();
      if (!at || !index) continue;
      const geometry = new THREE.BufferGeometry(), points = new Float32Array(at.getCount() * 3), v = new THREE.Vector3(), e = [];
      for (let i = 0; i < at.getCount(); i += 1) { at.getElement(i, e); v.fromArray(e).applyMatrix4(m).toArray(points, i * 3); }
      geometry.setAttribute("position", new THREE.BufferAttribute(points, 3));
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index.getArray()), 1));
      const name = part.getMaterial()?.getName() || "";
      out.push({ name, glass: name === "glass", geometry, part, mesh, node, matrix: m });
    }
  }
  return out;
}

/** What a car is before its parts are sorted: which wheel each corner is on (by the accessor its
 *  corners are in, which the sorted parts share), and its plates: [x, y, z, 1 at the front] metres. */
export function readCar(doc, id, dims) {
  const parts = partsOf(doc), rig = wheelRig(parts), hubs = new Map();
  if (rig) for (const p of parts) { const h = p.geometry.getAttribute("kWheel"); if (h) hubs.set(p.part.getAttribute("POSITION"), h.array); }
  let plates = [];
  try {
    const at = new THREE.Vector3();
    plates = (vehicleLampAnchors(THREE, parts.map((p) => p.geometry), dims, id).plates || [])
      .map((p) => { at.setFromMatrixPosition(p.matrix); return [at.x, at.y, at.z, p.head ? 1 : 0].map((q) => Math.round(q * 1000) / 1000); });
  } catch { /* (a body its lamps are not read off has no plate either) */ }
  return { rig, hubs, plates };
}

const WHEEL = (x, front) => (front ? (x < 0 ? "wheel_front_left" : "wheel_front_right") : "wheel_rear");

/** The wheels cut out of the parts of ``doc`` into meshes of their own: { triangles, at: { its name:
 *  [hub x, y, z, radius] } }, metres. */
export function wheelsOut(doc, { rig, hubs }) {
  if (!rig) return { triangles: 0, at: {} };
  const root = doc.getRoot(), scene = root.listScenes()[0], wheels = new Map();
  let moved = 0;
  const at = {};
  for (const { part, mesh, node, matrix } of partsOf(doc)) {
    const hub = hubs.get(part.getAttribute("POSITION")), index = part.getIndices();
    if (!hub) continue;
    const rest = [], lists = new Map();
    for (let k = 0; k + 2 < index.getCount(); k += 3) {
      const ids = [index.getScalar(k), index.getScalar(k + 1), index.getScalar(k + 2)];
      if (ids.some((i) => !hub[i * 4 + 3])) { rest.push(...ids); continue; }
      const h = ids[0] * 4, name = WHEEL(hub[h], hub[h + 3] === 2);
      at[name] ||= [name === "wheel_rear" ? 0 : hub[h], hub[h + 1], hub[h + 2], rig.discs.find((d) => d.cz === hub[h + 2] || Math.abs(d.cz - hub[h + 2]) < 1e-4)?.radius || rig.radius].map((q) => Math.round(q * 1000) / 1000);
      if (!lists.has(name)) lists.set(name, []);
      lists.get(name).push(...ids);
    }
    if (!lists.size) continue;
    const turn = new THREE.Matrix3().getNormalMatrix(matrix), v = new THREE.Vector3(), e = [];
    for (const [name, ids] of lists) {
      const own = [...new Set(ids)], place = new Map(own.map((i, k) => [i, k])), made = doc.createPrimitive().setMaterial(part.getMaterial());
      for (const semantic of part.listSemantics()) {
        const from = part.getAttribute(semantic), size = from.getElementSize(), to = new Float32Array(own.length * size);
        own.forEach((i, k) => {
          from.getElement(i, e);
          if (semantic === "POSITION") v.fromArray(e).applyMatrix4(matrix).toArray(e);
          else if (semantic === "NORMAL") v.fromArray(e).applyMatrix3(turn).normalize().toArray(e);
          for (let c = 0; c < size; c += 1) to[k * size + c] = e[c];
        });
        made.setAttribute(semantic, doc.createAccessor().setType(from.getType()).setBuffer(from.getBuffer()).setArray(to));
      }
      made.setIndices(doc.createAccessor().setType("SCALAR").setBuffer(index.getBuffer()).setArray(new Uint32Array(ids.map((i) => place.get(i)))));
      if (!wheels.has(name)) { const w = doc.createMesh(name); wheels.set(name, w); scene.addChild(doc.createNode(name).setMesh(w)); }
      wheels.get(name).addPrimitive(made); moved += ids.length / 3;
    }
    if (rest.length) part.setIndices(doc.createAccessor().setType("SCALAR").setBuffer(index.getBuffer()).setArray(new Uint32Array(rest)));
    else { mesh.removePrimitive(part); part.dispose(); if (!mesh.listPrimitives().length) { node.setMesh(null); mesh.dispose(); if (!node.listChildren().length) node.dispose(); } }
  }
  return { triangles: moved, at };
}
