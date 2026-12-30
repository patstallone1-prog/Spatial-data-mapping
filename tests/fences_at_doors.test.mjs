// No fence stands across a door's way out (module 23 openFencesAtDoors).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/smc/renderer/page/module/23-pins-1-2-and-3.js", import.meta.url), "utf8");
const from = src.indexOf("const DOOR_WAY ="), to = src.indexOf("window.kerbsideOpenFencesAtDoors", from);
const open = new Function("window", "groups", "footprintById", `${src.slice(from, to)}\nreturn openFencesAtDoors;`)({}, {}, new Map());
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
//: A fence of panels 0.75 m long from (x0, z) to (x1, z), or along z.
function fence(surface, points) {
  const p = [], q = [];
  for (const [ax, az, bx, bz] of points) { const b = p.length / 3; p.push(ax, 0, az, ax, 1, az, bx, 0, bz, bx, 1, bz); q.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  let index = q;
  const attribute = { getX: (i) => p[i * 3], getY: (i) => p[i * 3 + 1], getZ: (i) => p[i * 3 + 2] };
  return { isMesh: true, userData: { surface }, matrixWorld: { elements: I }, left: () => index.length / 6,
    geometry: { attributes: { position: attribute }, getIndex: () => ({ count: index.length, getX: (i) => index[i] }), setIndex: (v) => { index = v; } } };
}
const root = (...m) => ({ traverse: (f) => m.forEach(f) });
//: A door in a wall along x at z = 0, the house beyond it (z > 0): its way out is towards -z.
const door = { cx: 0, cz: 0, nx: 0, nz: 1, width: 1 };
const run = (z) => Array.from({ length: 12 }, (_, i) => [-4.5 + i * 0.75, z, -3.75 + i * 0.75, z]);

test("a fence across the way out opens as wide as the door and a shoulder, and no wider", () => {
  const f = fence("fence:picket", run(-2)), got = open([door], root(f));
  assert.ok(got.pieces > 0); assert.ok(f.left() >= 8 && f.left() <= 10, `${f.left()} of 12 panels left`);
  open([door], root(f)); assert.ok(f.left() >= 8, "asked again, nothing more goes");
});
test("a fence further off, behind the door's wall, or along beside the way stays; so does a court's", () => {
  const far = fence("fence:board", run(-5)), behind = fence("fence:board", run(1)), beside = fence("fence:board", Array.from({ length: 5 }, (_, i) => [1.2, -0.75 * i, 1.2, -0.75 * (i + 1)])), court = fence("fence:court", run(-2));
  open([door], root(far, behind, beside, court));
  assert.deepEqual([far.left(), behind.left(), beside.left(), court.left()], [12, 12, 5, 12]);
});
test("its posts go too, and the others stand", () => {
  const at = [[0, -2], [3, -2]], array = Float32Array.from(at.flatMap(([x, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1])), posts = { isMesh: true, isInstancedMesh: true, count: 2, userData: { surface: "fence:chainlink_post" }, matrixWorld: { elements: I }, instanceMatrix: { array }, geometry: { attributes: { position: {} } } };
  assert.equal(open([door], root(posts)).posts, 1); assert.equal(array[0], 0); assert.equal(array[16], 1); assert.equal(array[12], 0);
});

test("a scrap left alone beside the opening goes with it, a run that goes on stays", () => {
  const scrap = fence("fence:picket", run(-2).filter(([x]) => x > -2.5 && x < 5)), far = fence("fence:picket", [[6, -2, 6.6, -2]]);
  const got = open([door], root(scrap, far));
  assert.ok(got.stubs > 0); assert.equal(far.left(), 1, "a scrap no door opened is not ours");
  assert.ok(scrap.left() >= 3, `the long side stays: ${scrap.left()}`);
});
