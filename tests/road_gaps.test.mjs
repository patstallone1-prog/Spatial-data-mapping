// No bare ground in the roadway (module 18, roadGapCells): a small patch of nothing shut in by
// roadway is a gap; ground that carries on out of the street, or is shut in by pavement alone, is not.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M18 = readFileSync(new URL("../src/smc/renderer/page/module/18-inside-the-parks-playgrounds-dog.js", import.meta.url), "utf8");
const a = M18.indexOf("function roadGapCells"), b = M18.indexOf("function fillRoadwayGaps");
assert.ok(a > 0 && b > a);
const roadGapCells = new Function(`${M18.slice(a, b)}\nreturn roadGapCells;`)();
const grid = (rows) => { const W = rows[0].length, H = rows.length, s = new Uint8Array(W * H); rows.forEach((r, y) => [...r].forEach((ch, x) => { s[y * W + x] = ch === "." ? 1 : ch === "#" ? 2 : 0; })); return [s, W, H]; };

test("a hole in the roadway is a gap; so is a slot between roadway and an island", () => {
  const [s, W, H] = grid([
    "..........",
    "...  .....",
    "...  .##..",
    "...... #..",
    "..........",
  ]);
  const gaps = roadGapCells(s, W, H, 100, 0.3);
  assert.equal(gaps.length, 2);
  assert.deepEqual(gaps.map((g) => g.length).sort(), [1, 4]);
});

test("open ground that reaches the edge, or is too big, or lies in pavement alone, is left", () => {
  const [s, W, H] = grid([
    ".....   ..",
    ".....   ..",
    "..........",
    ".####.....",
    ".# ##.....",
    ".####.....",
  ]);
  assert.equal(roadGapCells(s, W, H, 100, 0.3).length, 0);
  const [s2, W2, H2] = grid(["......", ".    .", ".    .", "......"]);
  assert.equal(roadGapCells(s2, W2, H2, 4, 0.3).length, 0, "bigger than the most");
  assert.equal(roadGapCells(s2, W2, H2, 8, 0.3).length, 1);
});

test("the gaps are filled before the street's shapes are settled and merged", () => {
  assert.ok(M18.indexOf("try { fillRoadwayGaps(); }") < M18.indexOf("try { settleStreetShapes(); }"));
  assert.match(M18, /addMerged\("junction:box", mesh, "road"\);\n  return roadGapStats;/);
});
