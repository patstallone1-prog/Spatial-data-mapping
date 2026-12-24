// A car's wheel wells for Unreal. Some of the models have nothing behind their wheels: the road beyond
// showed through both arches at once. Where it does, a dark box stands across the car between the two
// wheels of that axle, inside the body, as the well's own back does on a car.

//: How far the box goes past the wheel, its sides in from the hubs (metres), and the dark in there.
export const WELL = { past: 1.12, in_m: 0.15, low: 0.45, dark: [0.012, 0.012, 0.013, 1] };

const at = (m, v) => [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]);
//: The point of the node that a point of the car is.
function back(m, p) {
  const [a, b, c, , d, e, f, , g, h, i] = m, q = [p[0] - m[12], p[1] - m[13], p[2] - m[14]], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [(q[0] * A + q[1] * B + q[2] * C) / det, (q[0] * (c * h - b * i) + q[1] * (a * i - c * g) + q[2] * (b * g - a * h)) / det, (q[0] * (b * f - c * e) + q[1] * (c * d - a * f) + q[2] * (a * e - b * d)) / det];
}

//: Whether a line straight across the car, over the wheel in its arch, meets nothing on the way.
function open(tris, hub, half) {
  const [, y, z, r] = hub;
  for (const turn of [-0.8, -0.5, -0.25, 0, 0.25, 0.5, 0.8]) {
    const py = y + Math.cos(turn) * r * 1.07, pz = z + Math.sin(turn) * r * 1.07; let hit = false;
    for (const [a, b, c] of tris) {
      if (Math.min(a[1], b[1], c[1]) > py || Math.max(a[1], b[1], c[1]) < py || Math.min(a[2], b[2], c[2]) > pz || Math.max(a[2], b[2], c[2]) < pz) continue;
      const d = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]); if (Math.abs(d) < 1e-12) continue;
      const u = ((py - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (pz - a[2])) / d, v = ((b[1] - a[1]) * (pz - a[2]) - (py - a[1]) * (b[2] - a[2])) / d;
      if (u >= 0 && v >= 0 && u + v <= 1 && Math.abs(a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0])) < half) { hit = true; break; }
    }
    if (!hit) return true;
  }
  return false;
}

//: A hub's radius is its rim's; the tyre reaches the ground, so its own is the hub's height.
const whole = ([x, y, z, r]) => [x, y, z, Math.max(r, y)];
//: ``hubs``: [[x, y, z, radius], ...] of a car's wheels; both back ones are one, in the middle (x 0:
//: car_wheels.mjs), and stand as far out as the front ones. How many axles got their wells.
export function wellsIn(doc, hubs) {
  const root = doc.getRoot(), tris = [], v = [];
  let body = null;
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue;
    const m = node.getWorldMatrix();
    for (const part of node.getMesh().listPrimitives()) {
      const P = part.getAttribute("POSITION"), ix = part.getIndices(), w = Array.from({ length: P.getCount() }, (_, i) => at(m, P.getElement(i, v)));
      if (/^(body|paint)$/.test(part.getMaterial()?.getName()) && P.getCount() > (body?.many || 0)) body = { node, part, many: P.getCount(), m: [...m] };
      for (let k = 0; ix && k + 2 < ix.getCount(); k += 3) tris.push([0, 1, 2].map((j) => w[ix.getScalar(k + j)]));
    }
  }
  if (!body) return 0;
  const axles = [], out = Math.min(...hubs.map((h) => Math.abs(h[0])).filter((x) => x > 0.3));
  if (!Number.isFinite(out)) return 0;
  for (const hub of hubs.map(whole)) { const with_ = axles.find((a) => Math.abs(a[0][2] - hub[2]) < 0.4); if (with_) with_.push(hub); else axles.push([hub]); }
  const points = [], ids = [];
  let made = 0;
  for (const axle of axles) {
    const x = out - WELL.in_m, [, y, z, r] = axle[0];
    if (!open(tris, axle[0], out + 0.2)) continue;
    const n = points.length;
    for (const px of [-x, x]) for (const py of [y - r * WELL.low, y + r * WELL.past]) for (const pz of [z - r * WELL.past, z + r * WELL.past]) points.push(back(body.m, [px, py, pz]));
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [2, 3, 7, 6], [0, 4, 5, 1], [0, 2, 6, 4], [1, 5, 7, 3]]) ids.push(n + a, n + b, n + c, n + a, n + c, n + d);
    made += 1;
  }
  if (!made) return 0;
  // (Corners of its own a face, so each is lit flat.)
  const P = [], N = [], C = [];
  for (let k = 0; k < ids.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => points[ids[k + j]]), e = b.map((q, i) => q - a[i]), f = c.map((q, i) => q - a[i]);
    const x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...x) || 1;
    for (const q of [a, b, c]) { P.push(...q); N.push(...x.map((t) => t / l)); C.push(...WELL.dark); }
  }
  const buffer = body.part.getIndices().getBuffer(), acc = (type, array) => doc.createAccessor().setType(type).setBuffer(buffer).setArray(array);
  const material = root.listMaterials().find((m) => m.getName() === "trim-black") || body.part.getMaterial().clone().setName("trim-black");
  body.node.getMesh().addPrimitive(doc.createPrimitive().setMaterial(material).setAttribute("POSITION", acc("VEC3", new Float32Array(P))).setAttribute("NORMAL", acc("VEC3", new Float32Array(N)))
    .setAttribute("COLOR_0", acc("VEC4", new Float32Array(C))).setIndices(acc("SCALAR", Uint32Array.from({ length: P.length / 3 }, (_, i) => i))));
  return made;
}
