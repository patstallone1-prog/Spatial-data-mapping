// A car's wheel wells for Unreal. Some of the models have nothing behind their wheels: the road beyond showed through both arches at once. Where it does,
// each arch gets a well of its own shape: a dark sheet from the arch's edge inward, all round it, and a back between the two wheels of the axle. (Until
// January 2027 it was one box as wide as the wheel: the tan sedan's rear arches are wider than that, and it looked as if its bumper had been cut away.)

//: How far in from the hubs the back of a well stands, how far past the arch's edge it reaches behind the fender (metres), how many places round
//: it, how many places with nothing behind them make it open, and up to how many tires' radii off an edge is an arch's (the box truck's wheels
//: stand under its floor, in none), and the dark in there.
export const WELL = { in_m: 0.15, over_m: 0.02, round: 40, most: 2.1, free: 25, arch: 1.5, dark: [0.012, 0.012, 0.013, 1] };

const at = (m, v) => [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]);
//: The point of the node that a point of the car is.
function back(m, p) {
  const [a, b, c, , d, e, f, , g, h, i] = m, q = [p[0] - m[12], p[1] - m[13], p[2] - m[14]], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [(q[0] * A + q[1] * B + q[2] * C) / det, (q[0] * (c * h - b * i) + q[1] * (a * i - c * g) + q[2] * (b * g - a * h)) / det, (q[0] * (b * f - c * e) + q[1] * (c * d - a * f) + q[2] * (a * e - b * d)) / det];
}

//: The sheets a line straight across the car meets at (y, z): their places x.
function across(tris, py, pz) {
  const out = [];
  for (const [a, b, c] of tris) {
    if (Math.min(a[1], b[1], c[1]) > py || Math.max(a[1], b[1], c[1]) < py || Math.min(a[2], b[2], c[2]) > pz || Math.max(a[2], b[2], c[2]) < pz) continue;
    const d = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]); if (Math.abs(d) < 1e-12) continue;
    const u = ((py - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (pz - a[2])) / d, v = ((b[1] - a[1]) * (pz - a[2]) - (py - a[1]) * (b[2] - a[2])) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) out.push(a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]));
  }
  return out;
}
//: The edge of an arch round ``hub``, seen from ``side``: [{y, z, x: the fender there}] from one end of it over the top to the other; null where there is none.
//: ``free``: the places between the tire and that edge where a line across meets nothing at all.
export function archOf(tris, [, y, z, r], side, out) {
  const near = tris.filter((t) => t.some((q) => Math.hypot(q[1] - y, q[2] - z) < r * (WELL.most + 1.2))), edge = [], turn = (i) => (i / WELL.round - 0.5) * 4.2; let free = 0;
  for (let i = 0; i <= WELL.round; i += 1) {
    const a = turn(i), dy = Math.cos(a), dz = Math.sin(a); let found = null, seen = 0;
    for (let d = r * 1.02; d < r * WELL.most; d += 0.012) {
      const py = y + dy * d, pz = z + dz * d; if (py < 0.1) break;
      const xs = across(near, py, pz), skin = Math.max(-Infinity, ...xs.map((x) => x * side)); if (skin > out - 0.02) { found = { y: py, z: pz, x: skin, d }; break; }
      if (!xs.length) seen += 1;
    }
    if (found) free += seen; edge.push(found);
  }
  // (From the top down each way, as far as there is an arch: under the sill there is none.)
  const top = WELL.round / 2, run = []; if (!edge[top]) return null;
  for (let i = top; i >= 0 && edge[i]; i -= 1) run.unshift(edge[i]); for (let i = top + 1; i <= WELL.round && edge[i]; i += 1) run.push(edge[i]);
  return { run, free };
}

//: A hub's radius is its rim's; the tyre reaches the ground, so its own is the hub's height.
const whole = ([x, y, z, r]) => [x, y, z, Math.max(r, y)];
//: Every triangle of the car in its own frame.
export function sheetsOf(root) {
  const tris = [], v = [];
  for (const node of root.listNodes()) for (const part of node.getMesh()?.listPrimitives() || []) {
    const m = node.getWorldMatrix(), P = part.getAttribute("POSITION"), ix = part.getIndices(), w = Array.from({ length: P.getCount() }, (_, i) => at(m, P.getElement(i, v)));
    for (let k = 0; ix && k + 2 < ix.getCount(); k += 3) tris.push([0, 1, 2].map((j) => w[ix.getScalar(k + j)]));
  }
  return tris;
}
export const axlesOf = (hubs) => { const axles = []; for (const hub of hubs.map(whole)) { const w = axles.find((a) => Math.abs(a[0][2] - hub[2]) < 0.4); if (w) w.push(hub); else axles.push([hub]); } return axles; };
//: How far out a car's wheels stand.
export const standOut = (hubs) => Math.min(...hubs.map((h) => Math.abs(h[0])).filter((x) => x > 0.3));
//: What else stands in those wells (the Sonata's engine, all in white) is as dark as they are; the fender itself and its edge stay.
function blacken(root, wells) {
  const v = [];
  for (const node of root.listNodes()) { if (/^wheel_/.test(node.getName())) continue; for (const part of node.getMesh()?.listPrimitives() || []) {
    const P = part.getAttribute("POSITION"), C = part.getAttribute("COLOR_0"), m = node.getWorldMatrix(); if (!C) continue;
    for (let i = 0; i < P.getCount(); i += 1) {
      const [x, y, z] = at(m, P.getElement(i, v)); for (const w of wells) { if (x * w.side < 0.3) continue; const a = Math.atan2(z - w.z, y - w.y), d = Math.hypot(y - w.y, z - w.z), p = w.arch.run.reduce((b, q) => { const e = Math.abs(Math.atan2(q.z - w.z, q.y - w.y) - a); return e < b.e ? { e, q } : b; }, { e: 0.15, q: null }).q; if (p && d < p.d - 0.01 && x * w.side < p.x - 0.03) C.setElement(i, WELL.dark.slice(0, C.getElementSize())); }
    }
  } }
}
//: ``hubs``: [[x, y, z, radius], ...] of a car's wheels; both back ones are one, in the middle (x 0:
//: car_wheels.mjs), and stand as far out as the front ones. How many axles got their wells.
export function wellsIn(doc, hubs) {
  const root = doc.getRoot(), tris = sheetsOf(root), out = standOut(hubs); if (!Number.isFinite(out)) return 0;
  let body = null;
  for (const node of root.listNodes()) for (const part of node.getMesh()?.listPrimitives() || []) {
    const many = part.getAttribute("POSITION").getCount(); if (/^(body|paint)$/.test(part.getMaterial()?.getName()) && part.getIndices() && many > (body?.many || 0)) body = { node, part, many, m: [...node.getWorldMatrix()] };
  }
  if (!body) return 0;
  const points = [], ids = [], dark = []; let made = 0;
  const axles = axlesOf(hubs).map((axle) => ({ axle, arches: [-1, 1].map((side) => [side, archOf(tris, axle[0], side, out)]) })), round = ({ axle, arches }) => arches.every(([, a]) => a && Math.max(...a.run.map((p) => p.d)) < WELL.arch * axle[0][3]);
  // (A car open at one axle has no wells at all: what shows in its other arches is its engine, in white.)
  if (!axles.some((q) => round(q) && q.arches.some(([, a]) => a.free > WELL.free))) return 0;
  for (const { axle, arches } of axles.filter(round)) {
    const [, y, z] = axle[0], x = out - WELL.in_m;
    for (const [side, arch] of arches) {
      if (!arch || arch.run.length < 8) continue;
      // (A little past the edge, behind the fender: no slit between them.)
      const n = points.length, rim = arch.run.map((p) => { const k = (p.d + WELL.over_m) / p.d; return [p.x, y + (p.y - y) * k, z + (p.z - z) * k]; });
      for (const [px, py, pz] of rim) points.push([side * Math.max(x, px - 0.02), py, pz], [side * x, py, pz]);
      const hub = points.push([side * x, y, z]) - 1, last = rim.length - 1;
      for (let i = 0; i < last; i += 1) { const a = n + 2 * i; ids.push(a, a + 1, a + 3, a, a + 3, a + 2, hub, a + 1, a + 3); }
      ids.push(hub, n + 2 * last + 1, n + 1);
    }
    made += 1; dark.push(...arches.map(([side, arch]) => ({ side, arch, y, z })));
  }
  if (!made) return 0;
  blacken(root, dark);
  // (Corners of its own a face, so each is lit flat; and each face twice, to be seen from either side.)
  const P = [], N = [], C = [];
  for (let k = 0; k < ids.length; k += 3) for (const order of [[0, 1, 2], [0, 2, 1]]) {
    const [a, b, c] = order.map((j) => back(body.m, points[ids[k + j]])), e = b.map((q, i) => q - a[i]), f = c.map((q, i) => q - a[i]);
    const way = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...way) || 1;
    for (const q of [a, b, c]) { P.push(...q); N.push(...way.map((t) => t / l)); C.push(...WELL.dark); }
  }
  const buffer = body.part.getIndices().getBuffer(), acc = (type, array) => doc.createAccessor().setType(type).setBuffer(buffer).setArray(array);
  const material = root.listMaterials().find((m) => m.getName() === "trim-black") || body.part.getMaterial().clone().setName("trim-black");
  body.node.getMesh().addPrimitive(doc.createPrimitive().setMaterial(material).setAttribute("POSITION", acc("VEC3", new Float32Array(P))).setAttribute("NORMAL", acc("VEC3", new Float32Array(N)))
    .setAttribute("COLOR_0", acc("VEC4", new Float32Array(C))).setIndices(acc("SCALAR", Uint32Array.from({ length: P.length / 3 }, (_, i) => i))));
  return made;
}
