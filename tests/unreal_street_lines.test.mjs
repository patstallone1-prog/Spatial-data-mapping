// Painted lines read back out of the page's merged paint (tools/unreal/street_lines.mjs), for
// Unreal to lay as splines split at each stroke.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linesFrom, strokesFrom } from "../tools/unreal/street_lines.mjs";

const W = 0.05;
//: A stroke as module 06 paintedLine lays it (L0 L1 R0, R0 L1 R1 for each piece), along x.
const painted = (xs, z = 0) => xs.slice(1).flatMap((b, i) => { const a = xs[i];
  return [a, 0, z - W, b, 0, z - W, a, 0, z + W, a, 0, z + W, b, 0, z - W, b, 0, z + W]; });
//: And as module 16 emitFillLines does (a+ a- b-, a+ b- b+).
const filled = (a, b) => [a, 0, W, a, 0, -W, b, 0, -W, a, 0, W, b, 0, -W, b, 0, W];
const colours = (p, rgb) => Float32Array.from({ length: (p.length / 3) * 4 }, (_, i) => (i % 4 === 3 ? 1 : rgb[i % 4]));

test("a line's pieces are one line, whichever way its triangles were laid", () => {
  for (const p of [painted([0, 5, 9, 20]), [...filled(0, 5), ...filled(5, 20)]]) {
    const { strokes, rest } = strokesFrom(Float32Array.from(p), colours(p, [0.7, 0.4, 0.1]));
    assert.equal(strokes.length, 1);
    assert.ok(rest.every((v) => v === 0), "no triangle is left behind, or laid twice");
    const [line] = linesFrom(strokes);
    assert.deepEqual(line.gaps, []);
    assert.equal(line.points[0][0], 0); assert.equal(line.points.at(-1)[0], 20);
    assert.ok(Math.abs(line.width - 0.1) < 1e-3); assert.deepEqual(line.colour, [0.7, 0.4, 0.1]);
  }
});

test("a broken line is one line with its gaps; across a junction it is two", () => {
  const dash = (n) => painted([n * 12.19, n * 12.19 + 3.05]);
  const p = [...dash(0), ...dash(1), ...dash(2), ...painted([60, 63.05])];
  const lines = linesFrom(strokesFrom(Float32Array.from(p)).strokes);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].gaps, [1, 3]);
  assert.equal(lines[0].points.length, 6);
});

test("what is no line stays paint: an arrow's triangles, a wide block", () => {
  const arrow = [0, 0, 0, 1, 0, 0, 0, 0, 1], block = painted([0, 5]).map((v, i) => (i % 3 === 2 ? v * 20 : v));
  const { strokes, rest } = strokesFrom(Float32Array.from([...arrow, ...painted([10, 14]), ...block]));
  assert.equal(strokes.length, 1);
  assert.deepEqual([...rest], [1, 0, 0, 1, 1]);
});

test("the two lines of a double yellow stay two", () => {
  const p = [...painted([0, 30]), ...painted([0, 30], 0.25)];
  assert.equal(linesFrom(strokesFrom(Float32Array.from(p)).strokes).length, 2);
});
