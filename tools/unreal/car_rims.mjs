// Whole wheels for the cars whose own are torn. The GLK's and the Sonata's came thinned out till their rims had eight corners and their tires gaps and
// shards (the downloads they were made of are not kept), so for Unreal they get a clean one of another of our cars: the same wheel on all four places,
// as wide and as high as what was there, its rim bright metal.
import { MeshoptSimplifier } from "meshoptimizer";

//: Whose wheel (live_models.json) each gets.
export const RIMS = { glk: { of: "porsche" }, sonata: { of: "cuore" } };
//: The most triangles one wheel keeps, how far it may be thinned for that (a share of its size), and the rim's color.
const MOST = 9000, OFF = 0.004, BRIGHT = [0.62, 0.63, 0.65, 1];

const boxOf = (points, pick = () => true) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const p of points) if (pick(p)) for (let i = 0; i < 3; i += 1) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } return { lo, hi }; };
const wheel = (doc, name) => doc.getRoot().listNodes().find((n) => n.getName() === name);
//: A wheel's corners and triangles: {P, N: [[x, y, z]...], ids}.
function read(node) {
  const P = [], N = [], ids = [];
  for (const part of node.getMesh().listPrimitives()) { const a = part.getAttribute("POSITION"), b = part.getAttribute("NORMAL"), ix = part.getIndices(), at = P.length; for (let i = 0; i < a.getCount(); i += 1) { P.push([...a.getElement(i, [])]); N.push(b ? [...b.getElement(i, [])] : [0, 0, 0]); } for (let k = 0; k < ix.getCount(); k += 1) ids.push(at + ix.getScalar(k)); }
  return { P, N, ids };
}
//: A donor's front left wheel about its own hub, its radius 1 and its outer face at x 0, inward +x 1 at its inner face.
export async function rimOf(doc, hub) {
  await MeshoptSimplifier.ready;
  const { P, N, ids } = read(wheel(doc, "wheel_front_left")), { lo, hi } = boxOf(P), r = (hi[1] - lo[1]) / 2, wide = hi[0] - lo[0];
  let list = new Uint32Array(ids); const flat = new Float32Array(P.flat());
  if (list.length / 3 > MOST) [list] = MeshoptSimplifier.simplify(list, flat, 3, MOST * 3, OFF, []);
  const Q = P.map(([x, y, z]) => [(x - lo[0]) / wide, (y - (lo[1] + hi[1]) / 2) / r, (z - hub[2]) / r]), far = Q.map((q) => Math.hypot(q[1], q[2]));
  // (Rim up to where the fewest triangles of its outer side lie across: there the rubber begins, and a ring cut anywhere else has teeth.)
  let share = 0.7, least = Infinity; for (let s = 0.62; s < 0.84; s += 0.005) { let cut = 0; for (let k = 0; k < list.length; k += 3) { const t = [far[list[k]], far[list[k + 1]], far[list[k + 2]]]; if (Math.min(...t) < s - 1e-4 && Math.max(...t) > s + 1e-4) cut += (Math.max(...t) - s) * (s - Math.min(...t)); } if (cut < least) { least = cut; share = s; } }
  return { P: Q, N, ids: [...list], grow: [wide, r], share };
}
//: ``doc``'s wheels (wheelsOut) in the shape of ``rim``. ``at``: its hubs. How many triangles.
export function rimsIn(doc, at, rim) {
  const root = doc.getRoot(), material = (name, like, rough, metal) => root.listMaterials().find((m) => m.getName() === name) || doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(metal), metal = material("metal", null, 0.3, 1), tyre = material("tyre", null, 0.9, 0); let many = 0;
  // (It stands on the street and turns about its hub: as high as that is. Its width is the old one's, but for what stuck out of that.)
  const left = boxOf(read(wheel(doc, "wheel_front_left")).P), wide = Math.min(0.27, Math.max(0.19, left.hi[0] - left.lo[0])), outer = Math.abs(left.lo[0]);
  for (const name of ["wheel_front_left", "wheel_front_right", "wheel_rear"]) {
    const node = wheel(doc, name), hub = at[name]; if (!node || !hub) continue; const mesh = node.getMesh(), buffer = root.listBuffers()[0], old = mesh.listPrimitives(), R = hub[1], parts = new Map([[metal, { p: [], n: [] }], [tyre, { p: [], n: [] }]]);
    for (const side of name === "wheel_rear" ? [-1, 1] : [name === "wheel_front_left" ? -1 : 1]) for (let k = 0; k < rim.ids.length; k += 3) {
      const c = [0, 1, 2].map((j) => rim.ids[k + j]), far = Math.hypot(...[1, 2].map((i) => (rim.P[c[0]][i] + rim.P[c[1]][i] + rim.P[c[2]][i]) / 3)), to = parts.get(far < rim.share ? metal : tyre);
      for (const i of c) {
        // (The right one is the left one turned half round, not its mirror: the same side out, no sheet inside out.)
        const [x, y, z] = rim.P[i], [a, b, d] = rim.N[i], n = [a / rim.grow[0] / (wide || 1), b / R, d / R], l = Math.hypot(...n) || 1;
        to.p.push(side * (outer - x * wide), R + y * R, hub[2] - side * z * R); to.n.push((-side * n[0]) / l, n[1] / l, (-side * n[2]) / l);
      }
      many += 1;
    }
    for (const part of old) { mesh.removePrimitive(part); part.dispose(); }
    hub[3] = Math.round(R * 1000) / 1000;   // (what it rolls on)
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    for (const [mat, { p, n }] of parts) {
      const count = p.length / 3, acc = (type, array) => doc.createAccessor().setType(type).setBuffer(buffer).setArray(array), colour = mat === metal ? BRIGHT : [0.022, 0.022, 0.023, 1];
      if (count) mesh.addPrimitive(doc.createPrimitive().setMaterial(mat).setAttribute("POSITION", acc("VEC3", new Float32Array(p))).setAttribute("NORMAL", acc("VEC3", new Float32Array(n))).setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(count * 2)))
        .setAttribute("COLOR_0", acc("VEC4", new Float32Array(Array.from({ length: count }, () => colour).flat()))).setIndices(acc("SCALAR", Uint32Array.from({ length: count }, (_, i) => i))));
    }
  }
  return many;
}
