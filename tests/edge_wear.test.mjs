// Chipped and cracked corners (docs/169-edge-wear.md): only where a building's corner is bare and out of doors.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Solid, STRIPS, bareEdges, joined, strips, stripOf, wearAt, wearTile, writeGlb, meshesOf, HOST, LEAST_M } from "../tools/unreal/edge_wear.mjs";

const quad = (s, a, b, c, d, tag = null) => { s.add(a, b, c, tag); s.add(a, c, d, tag); };
//: A house 6 m by 8 and 5 high, its walls render, its roof tar; ``roof`` false: open to the sky.
function house(solid, { x = 0, z = 0, w = 6, d = 8, h = 5, tag = { strip: "render", house: "x" } } = {}) {
  const [x1, z1] = [x + w, z + d];
  quad(solid, [x, 0, z], [x1, 0, z], [x1, h, z], [x, h, z], tag); quad(solid, [x, 0, z1], [x1, 0, z1], [x1, h, z1], [x, h, z1], tag);
  quad(solid, [x, 0, z], [x, 0, z1], [x, h, z1], [x, h, z], tag); quad(solid, [x1, 0, z], [x1, 0, z1], [x1, h, z1], [x1, h, z], tag);
  quad(solid, [x, h, z], [x1, h, z], [x1, h, z1], [x, h, z1]); quad(solid, [x, 0, z], [x1, 0, z], [x1, 0, z1], [x, 0, z1]);
}
const long = (e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]);
const upright = (e) => Math.abs(e.b[1] - e.a[1]) > 1;

test("a house's four corners and its roof's edge wear, on the outside, both faces of an upright corner", () => {
  const s = new Solid(); house(s); const found = joined(bareEdges(s));
  const up = found.filter(upright), top = found.filter((e) => !upright(e) && e.a[1] > 4.9);
  assert.equal(up.length, 8, "two faces at each of four corners"); assert.equal(top.length, 4, "the walls' tops: the tar roof itself is not render");
  for (const e of up) assert.ok(Math.abs(long(e) - 5) < 0.5);
  for (const e of found) { // the strip looks away from the middle of the house, and lies on it
    const m = e.a.map((v, k) => (v + e.b[k]) / 2), away = [m[0] - 3, 0, m[2] - 4]; assert.ok(e.out[0] * away[0] + e.out[2] * away[2] > 0);
    assert.ok(e.into[0] * away[0] + e.into[1] * (m[1] - 2.5) + e.into[2] * away[2] < 0.01);
  }
});
test("a corner behind a corner board, a moulding or a gutter is left alone", () => {
  const s = new Solid(); house(s);
  // A corner board 10 cm wide round the corner at 0, 0, two centimetres proud.
  quad(s, [-0.02, 0, -0.02], [0.1, 0, -0.02], [0.1, 5, -0.02], [-0.02, 5, -0.02]); quad(s, [-0.02, 0, -0.02], [-0.02, 0, 0.1], [-0.02, 5, 0.1], [-0.02, 5, -0.02]);
  const up = joined(bareEdges(s)).filter(upright); assert.equal(up.length, 6); assert.ok(!up.some((e) => Math.hypot(e.a[0], e.a[2]) < 0.1));
});
test("a wall that carries on, an inside corner and a room's corners have no edge to break", () => {
  const s = new Solid(), tag = { strip: "render", house: "x" };
  quad(s, [0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0], tag); quad(s, [4, 0, 0], [8, 0, 0], [8, 3, 0], [4, 3, 0], tag);
  assert.equal(joined(bareEdges(s)).filter((e) => Math.abs(e.a[0] - 4) < 0.1).length, 0, "two panels of one wall");
  // Two houses wall to wall: no light gets to where they meet.
  const t = new Solid(); house(t); house(t, { x: 6.03 }); assert.equal(joined(bareEdges(t)).filter((e) => upright(e) && Math.abs(e.a[0] - 6) < 0.1 && Math.abs(e.out[0]) > 0.9).length, 0);
});
test("the strips lie a hair off the wall, face out, and stay inside their row of the picture", () => {
  const s = new Solid(); house(s, { tag: { strip: "brick", house: "x" } }); const found = joined(bareEdges(s)), g = strips(found, s, () => 0), row = STRIPS.indexOf("brick");
  assert.ok(g.I.length > 0);
  for (let i = 0; i < g.UV.length; i += 2) assert.ok(g.UV[i + 1] > row / STRIPS.length && g.UV[i + 1] < (row + 1) / STRIPS.length);
  for (let t = 0; t < g.I.length; t += 3) {
    const p = [0, 1, 2].map((k) => g.P.slice(g.I[t + k] * 3, g.I[t + k] * 3 + 3)), n = g.N.slice(g.I[t] * 3, g.I[t] * 3 + 3), u = p[1].map((v, k) => v - p[0][k]), v = p[2].map((q, k) => q - p[0][k]);
    assert.ok((u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] > 0, "wound the way it faces");
  }
  for (let i = 0; i < g.P.length; i += 3) assert.ok(s.near(g.P.slice(i, i + 3), 0.004).length > 0, "on the wall");
});
test("most houses are kept, a few are ragged, and a corner is worst at its foot", () => {
  const all = Array.from({ length: 400 }, (_, i) => wearAt([0, 3, 0], i / 400, { up: true, foot: 0 }));
  assert.ok(all.every((v) => v >= 0.05 && v <= 0.95)); const mean = all.reduce((a, b) => a + b) / 400; assert.ok(mean > 0.2 && mean < 0.45, `mean ${mean}`);
  const bad = all.filter((v) => v > 0.6).length / 400; assert.ok(bad > 0.03 && bad < 0.2, `${bad} ragged`);
  assert.ok(wearAt([0, 0.1, 0], 0.3, { up: true, foot: 0 }) > wearAt([0, 0.1, 0], 0.3, { up: true, foot: -9 }));
});
test("a wall wears as what it is built of; shingles and tar do not", () => {
  const skin = (pattern, kind) => ({ relief: pattern && { pattern }, near: kind && { kind } });
  assert.equal(stripOf(skin("ph-stucco-fine", "stucco")), "render"); assert.equal(stripOf(skin("ph-brick-red")), "brick"); assert.equal(stripOf(skin("ph-stone-ashlar")), "concrete");
  assert.equal(stripOf(skin("lap-wide", "painted-wood")), "paint"); assert.equal(stripOf(skin("shingle")), null); assert.equal(stripOf(skin(null, "roof-gravel")), null); assert.equal(stripOf(null), null);
  assert.ok(HOST.test("hero:stucco") && !HOST.test("hero:glass") && !HOST.test("kerb") && !HOST.test("window_frame"));
});
test("a tile's file is read, and its strips written by squares a renderer can leave out", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "edge-")), s = new Solid(); house(s); house(s, { x: 60 });
  const P = Float32Array.from(s.P), n = P.length / 3, I = Uint32Array.from({ length: n }, (_, i) => i), bin = Buffer.concat([Buffer.from(P.buffer), Buffer.from(I.buffer)]);
  const j = JSON.stringify({ asset: { version: "2.0" }, nodes: [{ mesh: 0, extras: { surface: "house_shell", material_key: "house_shell|ffffff" } }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ name: "house_shell__kb00000001x" }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.byteLength }, { buffer: 0, byteOffset: P.byteLength, byteLength: I.byteLength }], accessors: [{ bufferView: 0, componentType: 5126, count: n, type: "VEC3" }, { bufferView: 1, componentType: 5125, count: n, type: "SCALAR" }] }).padEnd(4);
  const js = j + " ".repeat((4 - j.length % 4) % 4), h = Buffer.alloc(20), b = Buffer.alloc(8); h.write("glTF"); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + bin.length, 8); h.writeUInt32LE(js.length, 12); h.write("JSON", 16); b.writeUInt32LE(bin.length, 0); b.write("BIN\0", 4);
  const file = path.join(dir, "tile_0_0.glb"); writeFileSync(file, Buffer.concat([h, Buffer.from(js), b, bin]));
  const got = wearTile(file, { "00000001": { relief: { pattern: "ph-stucco-fine" } } }); assert.ok(got.edges.length >= 16 && got.cells.length >= 2, `${got.edges.length} corners in ${got.cells.length} squares`);
  assert.ok(got.edges.every((e) => long(e) >= LEAST_M));
  const out = path.join(dir, "out.glb"); writeGlb(out, got.cells); const raw = readFileSync(out), o = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)));
  assert.equal(o.meshes.length, got.cells.length); assert.equal(raw.readUInt32LE(8), raw.length); assert.ok(o.meshes.every((m) => "COLOR_0" in m.primitives[0].attributes));
  mkdirSync(path.join(dir, "x")); assert.equal([...meshesOf(file, /^kerb$/)].length, 0);
});
