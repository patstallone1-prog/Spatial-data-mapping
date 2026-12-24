// A car's headlamps for Unreal. The models' lamps sit behind clear covers that are of the same part as
// the windows, and a window in Unreal is dark and not seen through (live_city_setup.py PARTS): no car
// had headlamps by night, and black eyes by day. The covers are taken out of the glass and made the
// lamps: pale by day, lit by night, over whatever is modelled behind them.

//: Where a cover is: this far back from the front (share of the length), out from the middle (share of
//: half the width), and between these heights (share of the height). The windscreen is above and behind.
export const COVER = { back: 0.16, out: 0.45, low: 0.3, high: 0.6 };
//: Fewer triangles than this are the corner of a windscreen (the ambulance's).
const LEAST = 40;
//: A clear lens over a reflector, by day.
export const LENS = [0.5, 0.52, 0.55, 1];

//: A pane is a cover when this much of it is where covers are (the civic's: 0.89). The foot of a van's
//: windscreen is there too (0.2 of it), and its corners shone by night.
const WHOLE = 0.5;
//: Which pane a corner belongs to: the corners joined by triangles, those at one place as one.
function panesOf(index, w) {
  const up = w.map((_, i) => i), top = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, first = new Map();
  w.forEach((q, i) => { const key = q.map((c) => Math.round(c * 2000)).join(); if (first.has(key)) up[top(i)] = top(first.get(key)); else first.set(key, i); });
  for (let k = 0; k + 2 < index.getCount(); k += 3) for (const j of [1, 2]) up[top(index.getScalar(k + j))] = top(index.getScalar(k));
  return top;
}

const at = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];

//: The covers of a car facing -z moved out of `glass` into `lamp`; how many triangles.
export function lensesOut(doc) {
  const root = doc.getRoot(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], v = [];
  const parts = [];
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue;
    const m = node.getWorldMatrix();
    for (const part of node.getMesh().listPrimitives()) {
      const P = part.getAttribute("POSITION"), w = [];
      for (let i = 0; i < P.getCount(); i += 1) { const q = at(m, P.getElement(i, v)); w.push(q); for (let k = 0; k < 3; k += 1) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
      parts.push({ mesh: node.getMesh(), part, w });
    }
  }
  const long = hi[2] - lo[2], half = (hi[0] - lo[0]) / 2, mid = (hi[0] + lo[0]) / 2, tall = hi[1] - lo[1];
  const covers = ([x, y, z]) => z < lo[2] + COVER.back * long && Math.abs(x - mid) > COVER.out * half && y > lo[1] + COVER.low * tall && y < lo[1] + COVER.high * tall;
  let moved = 0, lamp = root.listMaterials().find((m) => m.getName() === "lamp") || null;
  for (const { mesh, part, w } of parts) {
    const index = part.getIndices();
    if (part.getMaterial()?.getName() !== "glass" || !index) continue;
    const out = [], rest = [], pane = panesOf(index, w), all = new Map(), within = new Map(), found = [];
    for (let k = 0; k + 2 < index.getCount(); k += 3) {
      const ids = [0, 1, 2].map((j) => index.getScalar(k + j)), of = pane(ids[0]);
      const is = covers([0, 1, 2].map((q) => (w[ids[0]][q] + w[ids[1]][q] + w[ids[2]][q]) / 3));
      found.push([ids, of]);
      all.set(of, (all.get(of) || 0) + 1);
      if (is) within.set(of, (within.get(of) || 0) + 1);
    }
    for (const [ids, of] of found) ((within.get(of) || 0) >= WHOLE * all.get(of) ? out : rest).push(...ids);
    if (out.length < 3 * LEAST || !rest.length) continue;
    // Both sides or neither: one alone is something else (a wiper's arm, a mirror).
    const sides = new Set(out.map((i) => Math.sign(w[i][0] - mid)));
    if (sides.size < 2) continue;
    lamp ||= part.getMaterial().clone().setName("lamp");
    const buffer = index.getBuffer(), list = (ids) => doc.createAccessor().setType("SCALAR").setBuffer(buffer).setArray(new Uint32Array(ids));
    // (The glass has no colours of its own; the lamps' material reads them.)
    const own = doc.createAccessor().setType("VEC4").setBuffer(buffer).setArray(new Float32Array(w.length * 4).map((_, i) => LENS[i % 4]));
    mesh.addPrimitive(part.clone().setAttribute("COLOR_0", own).setIndices(list(out)).setMaterial(lamp));
    part.setIndices(list(rest));
    moved += out.length / 3;
  }
  return moved;
}
