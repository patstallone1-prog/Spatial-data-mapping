// A car's body in triangles small enough to be bent (docs/city/car-splits.mjs), its wheels as they were: they never are.
import { finerAt, split } from "../../docs/city/car-splits.mjs";

const TYPE = { 1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4" };
//: ``wheels``: the names of the parts that turn; ``long``: the car's length (m). {from, to}: triangles before and after.
export function finer(doc, wheels, long) {
  const longest = finerAt(long), done = { from: 0, to: 0 }, seen = new Set(), turns = new Set(wheels);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh || seen.has(mesh) || turns.has(node.getName()) || turns.has(mesh.getName())) continue; seen.add(mesh);
    const m = node.getWorldMatrix(), scale = Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])) || 1;
    for (const part of mesh.listPrimitives()) {
      const P = part.getAttribute("POSITION"), index = part.getIndices(); if (!P || (part.getMode() ?? 4) !== 4) continue;
      const attrs = {}; for (const name of part.listSemantics()) { const a = part.getAttribute(name), size = a.getElementSize(), array = new Float32Array(a.getCount() * size), v = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, v); for (let k = 0; k < size; k += 1) array[i * size + k] = v[k]; } attrs[name === "POSITION" ? "position" : name === "NORMAL" ? "normal" : name] = { array, size }; }
      const ids = index ? Array.from({ length: index.getCount() }, (_, i) => index.getScalar(i)) : Array.from({ length: P.getCount() }, (_, i) => i), r = split(attrs, ids, (z) => longest(m[14] + m[10] * z) / scale);
      done.from += ids.length / 3; done.to += (r ? r.index.length : ids.length) / 3; if (!r) continue;
      const buffer = P.getBuffer(); for (const [name, a] of Object.entries(r.attrs)) part.setAttribute(name === "position" ? "POSITION" : name === "normal" ? "NORMAL" : name, doc.createAccessor().setType(TYPE[a.size]).setBuffer(buffer).setArray(a.array));
      part.setIndices(doc.createAccessor().setType("SCALAR").setBuffer(buffer).setArray(r.index));
    }
  }
  return done;
}
