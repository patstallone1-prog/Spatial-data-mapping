// Lamps for the cars that have none of their own. The page lights every car by a table of where its
// lamps are (docs/city/vehicles.mjs LAMPS), a thin shell moulded on the body there; Unreal lights the
// parts called `lamp`. The Jeep and the box truck have no such part, the small car only its amber, the
// sports car none in front: they drove dark by night. This makes them the page's shells, as lamps.

import { LAMPS, LAMP_SHELL } from "../../docs/city/vehicles.mjs";
import { LENS } from "./car_lenses.mjs";

//: A tail lamp's own colour: red to the lamps' material (live_city_setup.py LAMP_HLSL).
export const TAIL = [0.43, 0.05, 0.05, 1];
//: Fewer triangles than this are not a car's lamps but a repeater or a badge.
const LEAST = 20;
//: How far from its end a car's lamps are looked for, metres.
const END_M = 0.7;

const at = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i]);
//: A point back through a matrix (column-major, any scale).
function back(m, p) {
  const [a, b, c, , d, e, f, , g, h, i] = m, q = [p[0] - m[12], p[1] - m[13], p[2] - m[14]];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [(A * q[0] + B * q[1] + C * q[2]) / det, ((c * h - b * i) * q[0] + (a * i - c * g) * q[1] + (b * g - a * h) * q[2]) / det, ((b * f - c * e) * q[0] + (c * d - a * f) * q[1] + (a * e - b * d) * q[2]) / det];
}

//: The outermost of ``tris`` at (x, y), seen along the car from its ``end`` (-1 front, +1 back): z, or null.
export function outermost(tris, x, y, end) {
  let best = null;
  for (const [a, b, c] of tris) {
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
    if (best === null || z * end > best * end) best = z;
  }
  return best;
}

//: One lamp's shell on ``tris``: {points, index}, its faces outward; null where the body is not there.
export function shell(tris, [out, up, wide, tall], side, end) {
  const { across, up: rows, lift_m, gap_m } = LAMP_SHELL, points = [], index = [], ids = [];
  for (let r = 0; r <= rows; r += 1) for (let c = 0; c <= across; c += 1) {
    const x = side * out + (c / across - 0.5) * wide, y = up + (r / rows - 0.5) * tall, z = outermost(tris, x, y, end);
    ids.push(z === null ? null : points.push([x, y, z + end * lift_m]) - 1);
  }
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < across; c += 1) {
    const q = [0, 1, across + 2, across + 1].map((k) => ids[r * (across + 1) + c + k]);
    if (q.some((k) => k === null)) continue;
    const z = q.map((k) => points[k][2]);
    if (Math.max(...z) - Math.min(...z) > gap_m) continue;
    const [i, j, k, l] = end > 0 ? q : [q[1], q[0], q[3], q[2]];
    index.push(i, j, k, i, k, l);
  }
  return index.length ? { points, index } : null;
}

//: The lamps a car (facing -z) lacks, put on it: {head, tail}, how many triangles of each.
export function lampsIn(doc, id) {
  const spec = LAMPS[id], made = { head: 0, tail: 0 };
  if (!spec) return made;
  const root = doc.getRoot(), tris = [], v = [], has = { head: 0, tail: 0 };
  let lo = Infinity, hi = -Infinity, host = null, lamp = root.listMaterials().find((m) => m.getName() === "lamp") || null;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const part of mesh.listPrimitives()) {
      const P = part.getAttribute("POSITION"), C = part.getAttribute("COLOR_0"), ix = part.getIndices(), w = [];
      if (!ix) continue;
      for (let i = 0; i < P.getCount(); i += 1) { const q = at(m, P.getElement(i, v)); w.push(q); lo = Math.min(lo, q[2]); hi = Math.max(hi, q[2]); }
      host = host && host.count >= P.getCount() ? host : { mesh, m, part, count: P.getCount() };
      const lit = part.getMaterial()?.getName() === "lamp" && C, c = [];
      for (let k = 0; k + 2 < ix.getCount(); k += 3) {
        const t = [0, 1, 2].map((j) => w[ix.getScalar(k + j)]);
        tris.push(t);
        if (!lit) continue;
        C.getElement(ix.getScalar(k), c);
        // (As LAMP_HLSL tells them: red, amber, or clear.)
        if (c[0] - 3 * Math.max(c[1], c[2]) > 0.06) has.tail += t[0][2] > 0; else if (c[0] - c[2] < 0.2 && Math.max(...c.slice(0, 3)) > 0.3) has.head += t[0][2] < 0;
      }
    }
  }
  if (!host) return made;
  for (const [name, end, colour] of [["head", -1, LENS], ["tail", 1, TAIL]]) {
    if (has[name] >= LEAST) continue;
    const near = tris.filter((t) => t.some((q) => (end < 0 ? q[2] < lo + END_M : q[2] > hi - END_M)));
    // Its own clear covers over the same place take the lamp's colour: they came through the shell in
    // shards, white and red (the GLK's back). (In front an amber one is a turn signal: left.)
    if (name === "tail") coloured(root, spec.tail, end, colour);
    const points = [], index = [];
    for (const side of [-1, 1]) {
      const one = shell(near, spec[name], side, end);
      if (one) { index.push(...one.index.map((i) => i + points.length)); points.push(...one.points); }
    }
    if (!index.length) continue;
    lamp ||= doc.createMaterial("lamp").setRoughnessFactor(0.08).setMetallicFactor(0);
    const buffer = host.part.getIndices().getBuffer(), list = (type, array) => doc.createAccessor().setType(type).setBuffer(buffer).setArray(array);
    const o = back(host.m, [0, 0, 0]), n = back(host.m, [0, 0, end]).map((q, i) => q - o[i]), size = Math.hypot(...n);
    host.mesh.addPrimitive(doc.createPrimitive().setMaterial(lamp).setIndices(list("SCALAR", new Uint32Array(index)))
      .setAttribute("POSITION", list("VEC3", new Float32Array(points.flatMap((p) => back(host.m, p)))))
      .setAttribute("NORMAL", list("VEC3", new Float32Array(points.flatMap(() => n.map((q) => q / size)))))
      .setAttribute("TEXCOORD_0", list("VEC2", new Float32Array(points.length * 2)))
      .setAttribute("COLOR_0", list("VEC4", new Float32Array(points.flatMap(() => colour)))));
    made[name] = index.length / 3;
  }
  return made;
}

//: A car's own lamp triangles where ``spec`` says its lamps are, at that end, given ``colour``.
function coloured(root, [out, up, wide, tall], end, colour) {
  const v = [];
  for (const node of root.listNodes()) for (const part of node.getMesh()?.listPrimitives() || []) {
    const P = part.getAttribute("POSITION"), C = part.getAttribute("COLOR_0"), ix = part.getIndices();
    if (part.getMaterial()?.getName() !== "lamp" || !C || !ix) continue;
    const m = node.getWorldMatrix(), size = C.getElementSize();
    for (let k = 0; k + 2 < ix.getCount(); k += 3) {
      const ids = [0, 1, 2].map((j) => ix.getScalar(k + j)), q = ids.map((i) => at(m, P.getElement(i, v))), mid = [0, 1, 2].map((a) => (q[0][a] + q[1][a] + q[2][a]) / 3);
      if (mid[2] * end < 0 || Math.abs(Math.abs(mid[0]) - out) > wide || Math.abs(mid[1] - up) > tall * 0.75) continue;
      for (const i of ids) C.setElement(i, colour.slice(0, size));
    }
  }
}
