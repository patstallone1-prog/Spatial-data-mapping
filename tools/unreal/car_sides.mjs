// The sheets of a car that are seen from behind. Unreal draws a sheet from its front only, but for the painted body (live_city_setup.py: two-sided), and
// some of the models have their mirrored parts inside out: the sports car's right wheels, the GLK's right tires and the sheet behind its mirror were
// gone, and one saw into them (the owner, 2 January 2027: cars look deformed). Here the car is looked at from all round; a triangle that shows its back
// and not its front is turned over, one that shows both gets a second sheet.
//
// Pure but for the document it is given (tests/car_whole.test.mjs).

//: The painted body is drawn from both sides.
export const TWO_SIDED = /^(body|paint)$/;
const SIZE = 640, LEAST = 2, ROUND = 20, HIGH = [-0.08, 0.3, 0.9];

//: From which the car is looked at: unit ways from it to the eye.
export const eyes = (round = ROUND) => HIGH.flatMap((h) => Array.from({ length: round }, (_, i) => { const a = ((i + 0.5) / round) * 2 * Math.PI, l = Math.hypot(1, h); return [Math.cos(a) / l, h / l, Math.sin(a) / l]; }));
//: For each triangle of ``P`` (nine numbers each) how many places it is seen at from its front and from its back: {front, back}.
//: ``near``: places to look at closely as well, {at, wide (m), ways}.
export function seenFrom(P, near = [], size = SIZE, round = ROUND) {
  const n = P.length / 9, front = new Uint32Array(n), back = new Uint32Array(n), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const all = { at: lo.map((v, i) => (v + hi[i]) / 2), wide: Math.hypot(...hi.map((v, i) => v - lo[i])), ways: eyes(round) }, depth = new Float32Array(size * size), id = new Int32Array(size * size);
  for (const { at: mid, wide, ways } of [all, ...near]) for (const f of ways) {
    const k = size / wide;
    const l = Math.hypot(f[0], f[2]), r = [f[2] / l, 0, -f[0] / l], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]]; depth.fill(-Infinity); id.fill(-1);
    for (let t = 0; t < n; t += 1) {
      const s = []; for (let j = 0; j < 3; j += 1) { const x = P[t * 9 + j * 3] - mid[0], y = P[t * 9 + j * 3 + 1] - mid[1], z = P[t * 9 + j * 3 + 2] - mid[2]; s.push(size / 2 + k * (x * r[0] + z * r[2]), size / 2 + k * (x * u[0] + y * u[1] + z * u[2]), x * f[0] + y * f[1] + z * f[2]); }
      const area = (s[3] - s[0]) * (s[7] - s[1]) - (s[6] - s[0]) * (s[4] - s[1]); if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(s[0], s[3], s[6]))), x1 = Math.min(size - 1, Math.floor(Math.max(s[0], s[3], s[6]))), y0 = Math.max(0, Math.floor(Math.min(s[1], s[4], s[7]))), y1 = Math.min(size - 1, Math.floor(Math.max(s[1], s[4], s[7])));
      for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
        const b = ((x + 0.5 - s[0]) * (s[7] - s[1]) - (s[6] - s[0]) * (y + 0.5 - s[1])) / area, c = ((s[3] - s[0]) * (y + 0.5 - s[1]) - (x + 0.5 - s[0]) * (s[4] - s[1])) / area; if (b < 0 || c < 0 || b + c > 1) continue;
        const d = (1 - b - c) * s[2] + b * s[5] + c * s[8] - (area > 0 ? 0 : 0.003), o = y * size + x;   // (of two sheets in one place the one that faces this way is seen)
        if (d > depth[o]) { depth[o] = d; id[o] = area > 0 ? t + 1 : -t - 2; }
      }
    }
    for (const q of id) if (q > 0) front[q - 1] += 1; else if (q < -1) back[-q - 2] += 1;
  }
  return { front, back };
}
//: Every triangle of the document in the car's frame: {P, of: [[part, the first of its three places in the index]...]}.
export function allOf(doc) {
  const P = [], of = [], v = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue; const m = node.getWorldMatrix(), turned = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
    for (const part of mesh.listPrimitives()) {
      const at = part.getAttribute("POSITION"), ix = part.getIndices(); if (!ix) continue;
      for (let k = 0; k + 2 < ix.getCount(); k += 3) { for (const j of turned ? [0, 2, 1] : [0, 1, 2]) { at.getElement(ix.getScalar(k + j), v); for (let c = 0; c < 3; c += 1) P.push(m[c] * v[0] + m[4 + c] * v[1] + m[8 + c] * v[2] + m[12 + c]); } of.push([part, k]); }
    }
  }
  return { P: new Float32Array(P), of };
}
//: Which piece each triangle is of: one part's that share corners.
export function piecesOf(P, of) {
  const up = new Int32Array(of.length).map((_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, first = new Map(), parts = new Map();
  for (let t = 0; t < of.length; t += 1) { if (!parts.has(of[t][0])) parts.set(of[t][0], parts.size); for (let j = 0; j < 3; j += 1) { const o = t * 9 + j * 3, key = `${parts.get(of[t][0])},${Math.round(P[o] * 2e4)},${Math.round(P[o + 1] * 2e4)},${Math.round(P[o + 2] * 2e4)}`, had = first.get(key); if (had === undefined) first.set(key, t); else up[root(t)] = root(had); } }
  return Array.from(up, (_, i) => root(i));
}
//: {turned, doubled}: how many triangles.
//: ``hubs``: of its wheels [x, y, z, radius] (the back axle's in the middle, x 0), which are looked at closely from outside, through their spokes.
export const closely = (hubs, out) => hubs.flatMap(([x, y, z, r]) => (Math.abs(x) > 0.3 ? [Math.sign(x)] : [-1, 1]).map((side) => ({ at: [side * out, y, z], wide: Math.max(y, r) * 2.9, ways: [-0.9, -0.45, 0, 0.45, 0.9].flatMap((t) => [-0.3, 0.03, 0.35].map((h) => { const l = Math.hypot(1, h, t); return [side / l, h / l, t / l]; })) })));
//: Looked at again after that: what was turned over may have stood before another sheet's back. Then only second sheets are added.
export function facesOut(doc, hubs = []) {
  const done = onePass(doc, hubs, true); done.doubled += onePass(doc, hubs, false).doubled;
  return done;
}
function onePass(doc, hubs, turns) {
  const out = Math.min(0.9, ...hubs.map((h) => Math.abs(h[0])).filter((x) => x > 0.3)), { P, of } = allOf(doc), { front, back } = seenFrom(P, closely(hubs, out)), done = { turned: 0, doubled: 0 }, jobs = new Map();
  // (A piece -- what hangs together by its corners -- that is inside out is so altogether, the small ones of it as well that nobody was seen to look at:
  // the sports car's right wheels are of 48,000.)
  const piece = piecesOf(P, of), F = new Map(), B = new Map(); for (const [t, p] of piece.entries()) { F.set(p, (F.get(p) || 0) + front[t]); B.set(p, (B.get(p) || 0) + back[t]); }
  for (const [t, [part, k]] of of.entries()) {
    const whole = turns && B.get(piece[t]) > LEAST && B.get(piece[t]) > 4 * F.get(piece[t]); if (whole && back[t] < LEAST && front[t] < LEAST && !TWO_SIDED.test(part.getMaterial()?.getName() || "")) { if (!jobs.has(part)) jobs.set(part, { turn: new Set(), twice: [] }); jobs.get(part).turn.add(k); continue; }
    if (TWO_SIDED.test(part.getMaterial()?.getName() || "") || back[t] < LEAST) continue;
    if (!jobs.has(part)) jobs.set(part, { turn: new Set(), twice: [] }); if (turns && front[t] * 4 < back[t]) jobs.get(part).turn.add(k); else jobs.get(part).twice.push(k);
  }
  for (const [part, { turn, twice }] of jobs) {
    const ix = part.getIndices(), at = part.getAttribute("POSITION"), N = part.getAttribute("NORMAL"), keep = [], add = [], from = [], n0 = at.getCount(), a = [], b = [], c = [], n = [];
    for (let k = 0; k + 2 < ix.getCount(); k += 3) if (!turn.has(k)) keep.push(ix.getScalar(k), ix.getScalar(k + 1), ix.getScalar(k + 2));
    for (const k of [...turn, ...twice]) { for (const j of [0, 2, 1]) { add.push(n0 + from.length); from.push(ix.getScalar(k + j)); } }
    const buffer = at.getBuffer();
    for (const name of part.listSemantics()) {
      const was = part.getAttribute(name), size = was.getElementSize(), array = new Float32Array((n0 + from.length) * size), v = []; for (let i = 0; i < n0 + from.length; i += 1) { was.getElement(i < n0 ? i : from[i - n0], v); for (let q = 0; q < size; q += 1) array[i * size + q] = v[q]; }
      // (Their corners' own ways to look: with the sheet, whichever way they were.)
      if (name === "NORMAL" && N) for (let t = 0; t < from.length; t += 3) { at.getElement(from[t], a); at.getElement(from[t + 1], b); at.getElement(from[t + 2], c); const e = [0, 1, 2].map((q) => b[q] - a[q]), f = [0, 1, 2].map((q) => c[q] - a[q]), g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        for (let j = 0; j < 3; j += 1) { N.getElement(from[t + j], n); if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) for (let q = 0; q < 3; q += 1) array[(n0 + t + j) * 3 + q] *= -1; } }
      part.setAttribute(name, doc.createAccessor().setType(was.getType()).setBuffer(buffer).setArray(array));
    }
    part.setIndices(doc.createAccessor().setType("SCALAR").setBuffer(buffer).setArray(new Uint32Array([...keep, ...add]))); done.turned += turn.size; done.doubled += twice.length;
  }
  return done;
}
