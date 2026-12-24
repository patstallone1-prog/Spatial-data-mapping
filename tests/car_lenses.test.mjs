// Cars have headlamps in Unreal: the clear covers of the models are lamps, not black glass (tools/unreal/car_lenses.mjs).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { COVER, lensesOut } from "../tools/unreal/car_lenses.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

//: A stand-in for the document: a car 4 m long, 1.8 wide, 1.5 high facing -z; quads by their centre.
function car(glass) {
  const made = [];
  const accessor = (type, array) => { const a = { type, array, setType(t) { a.type = t; return a; }, setBuffer() { return a; }, setArray(v) { a.array = v; return a; },
    getCount: () => a.array.length / ({ SCALAR: 1, VEC3: 3, VEC4: 4 })[a.type], getScalar: (i) => a.array[i], getElement: (i, o) => { for (let k = 0; k < 3; k += 1) o[k] = a.array[i * 3 + k]; return o; }, getBuffer: () => null }; return a; };
  const material = (name) => ({ name, getName: () => name, clone: () => material(name), setName(n) { return material(n); } });
  const part = (mat, P, ix) => { const p = { mat, attrs: { POSITION: accessor("VEC3", P) }, ix: accessor("SCALAR", ix), getMaterial: () => p.mat, setMaterial(m) { p.mat = m; return p; }, getAttribute: (n) => p.attrs[n] || null,
    setAttribute(n, a) { p.attrs = { ...p.attrs, [n]: a }; return p; }, getIndices: () => p.ix, setIndices(i) { p.ix = i; return p; }, clone: () => { const c = part(p.mat, P, ix); c.attrs = { ...p.attrs }; return c; } }; return p; };
  const mesh = (parts) => ({ parts, listPrimitives: () => [...parts], addPrimitive(p) { parts.push(p); made.push(p); } });
  const tris = (centres) => { const P = [], ix = []; for (const [x, y, z] of centres) { const n = P.length / 3; P.push(x - 0.02, y, z, x + 0.02, y, z, x, y + 0.02, z); ix.push(n, n + 1, n + 2); } return [P, ix]; };
  const body = mesh([part(material("body"), [-0.9, 0, -2, 0.9, 1.5, 2, 0, 0, 0], [0, 1, 2])]), panes = mesh([part(material("glass"), ...tris(glass))]);
  const doc = { getRoot: () => ({ listNodes: () => [body, panes].map((m) => ({ getMesh: () => m, getWorldMatrix: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] })), listMaterials: () => [material("body"), material("glass")] }), createAccessor: () => accessor("SCALAR", []) };
  return { doc, panes, made };
}
const many = (at) => Array.from({ length: 30 }, (_, i) => [at[0], at[1] + i * 0.001, at[2]]);
const LAMPS = [...many([-0.7, 0.7, -1.9]), ...many([0.7, 0.7, -1.9])], SCREEN = many([0.6, 1.2, -0.8]);

test("the covers over both headlamps become lamps, and the windscreen stays glass", () => {
  const { doc, panes, made } = car([...LAMPS, ...SCREEN]);
  assert.equal(lensesOut(doc), 60);
  assert.equal(made.length, 1);
  assert.equal(made[0].getMaterial().getName(), "lamp");
  assert.equal(made[0].getAttribute("COLOR_0").getCount(), 90 * 3, "a colour for every corner");
  assert.equal(panes.parts[0].getIndices().getCount(), 90, "the windscreen's thirty");
});

test("one side alone, or a corner of a windscreen, is not a lamp", () => {
  assert.equal(lensesOut(car([...many([0.7, 0.7, -1.9]), ...many([0.7, 0.72, -1.9]), ...SCREEN]).doc), 0);
  assert.equal(lensesOut(car([[-0.7, 0.7, -1.9], [0.7, 0.7, -1.9], ...SCREEN]).doc), 0);
  assert.ok(COVER.high < 0.7 && COVER.back < 0.2);
});

test("the foot of a van's windscreen, where covers are, stays glass with the rest of it", () => {
  // One pane: every triangle has a corner on the last one's.
  const side = (x) => Array.from({ length: 90 }, (_, i) => [x + Math.sign(x) * 0.04 * -i * (Math.abs(x) / 3.7), 0.7 + (i < 25 ? 0 : 0.4), i < 25 ? -1.9 : -0.8]);
  const { doc, panes } = car([...side(-0.7), ...side(0.7)]), ix = panes.parts[0].getIndices(), tris = ix.getCount() / 3;
  for (let k = 1; k < tris; k += 1) ix.array[k * 3] = ix.array[k * 3 - 1];
  assert.equal(lensesOut(doc), 0);
});

// (The van's headlamps are modelled as lamps already.)
test("the models the city drives have their covers found", async (t) => {
  const need = createRequire(path.join(ROOT, "tools/unreal/unpack_models.mjs"));
  let core, ext, fns, mesh;
  try { [core, ext, fns, mesh] = await Promise.all(["@gltf-transform/core", "@gltf-transform/extensions", "@gltf-transform/functions", "meshoptimizer"].map((n) => import(need.resolve(n)))); } catch { return t.skip("the exporter's packages are not installed"); }
  await mesh.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": mesh.MeshoptDecoder });
  for (const [name, found] of [["civic", true], ["sonata", true], ["frontier", true], ["glk", true], ["promaster", false], ["e450", false]]) {
    const doc = await io.read(path.join(ROOT, `docs/city/models/cars/${name}-full.glb`));
    await doc.transform(fns.dequantize());
    assert.equal(lensesOut(doc) > 0, found, name);
  }
});
