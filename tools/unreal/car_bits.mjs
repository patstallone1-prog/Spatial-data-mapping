// Small things of a car's model that are not as the car is (2 January 2027, seen in Unreal's pictures): taken off it, or made black. By whole pieces (what
// hangs together by its corners) that lie in a box of the car's frame (m; both sides of it).
import { allOf, piecesOf } from "./car_sides.mjs";

//: {out: taken off; black: as rubber and black plastic are}, each [least, most] of [how far out, up, along].
export const BITS = {
  porsche: { out: [[[0.33, 1.29, -0.02], [0.52, 1.38, 0.14]]] },     // two police marker lamps on its roof, one red
  sonata: { black: [[[0.62, 1.08, 0.98], [0.8, 1.36, 1.24]]] },      // the bar between the rear door's two panes: polished metal, it stood in the window as a pale triangle
};
//: {out, black}: how many triangles.
export function bitsRight(doc, id, B = BITS[id]) {
  const done = { out: 0, black: 0 }; if (!B) return done;
  const { P, of } = allOf(doc), piece = piecesOf(P, of), G = new Map(), root = doc.getRoot();
  for (const [t, p] of piece.entries()) { if (!G.has(p)) G.set(p, { lo: [9, 9, 9], hi: [0, -9, -9] }); const g = G.get(p); for (let j = 0; j < 9; j += 1) { const k = j % 3, q = k ? P[t * 9 + j] : Math.abs(P[t * 9 + j]); g.lo[k] = Math.min(g.lo[k], q); g.hi[k] = Math.max(g.hi[k], q); } }
  const jobs = new Map();
  for (const what of ["out", "black"]) for (const [lo, hi] of B[what] || []) for (const [t, p] of piece.entries()) {
    const g = G.get(p), [part, k] = of[t]; if (![0, 1, 2].every((i) => g.lo[i] >= lo[i] && g.hi[i] <= hi[i]) || (what === "black" && !/^(trim|metal)$/.test(part.getMaterial()?.getName() || ""))) continue;
    if (!jobs.has(part)) jobs.set(part, { out: new Set(), black: new Set() }); jobs.get(part)[what].add(k);
  }
  for (const [part, job] of jobs) {
    const ix = part.getIndices(), keep = [], black = [];
    for (let k = 0; k + 2 < ix.getCount(); k += 3) if (job.out.has(k)) done.out += 1; else (job.black.has(k) ? black : keep).push(ix.getScalar(k), ix.getScalar(k + 1), ix.getScalar(k + 2));
    const list = (ids) => doc.createAccessor().setType("SCALAR").setBuffer(ix.getBuffer()).setArray(new Uint32Array(ids)), mesh = root.listMeshes().find((m) => m.listPrimitives().includes(part));
    if (black.length) { done.black += black.length / 3; const as = root.listMaterials().find((m) => m.getName() === "trim-black") || part.getMaterial().clone().setName("trim-black"), made = part.clone().setIndices(list(black)).setMaterial(as), C = made.getAttribute("COLOR_0");
      if (C) { const n = C.getElementSize(), a = new Float32Array(C.getCount() * n).map((_, i) => (i % n === 3 ? 1 : 0.012)); made.setAttribute("COLOR_0", doc.createAccessor().setType(C.getType()).setBuffer(ix.getBuffer()).setArray(a)); } mesh.addPrimitive(made); }
    if (keep.length) part.setIndices(list(keep)); else mesh.removePrimitive(part);
  }
  return done;
}
