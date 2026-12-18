// The lanes' paint aligned to itself where ways meet (module 15 kbAlignPaintLines, docs/137c): a
// step at a segment join is closed on a taper, a short piece from a junction to the join is moved
// over whole, a mid-block gap's sideways move is eased either side, and nothing is done across a
// junction, over an island or between lines of different kinds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- paint aligned (pure; tests/paint_align.test.mjs) ----");
const b = M15.indexOf("//: ---- paint aligned end ----");
assert.ok(a > 0 && b > a, "the alignment block is marked");
const K = new Function(`${M15.slice(a, b)}\nreturn { KB_ALIGN, kbAlignPaintLines };`)();

const line = (x0, x1, z, kind = "lane", fam = "white", step = 2) => {
  const pts = [];
  const n = Math.max(1, Math.round(Math.abs(x1 - x0) / step));
  for (let k = 0; k <= n; k += 1) pts.push([x0 + ((x1 - x0) * k) / n, z]);
  return { pts, kind, fam };
};
const near = (p, q, tol = 1e-6) => Math.abs(p - q) <= tol;
const zAt = (L, x) => {
  for (let i = 1; i < L.pts.length; i += 1) {
    const [ax, az] = L.pts[i - 1], [bx, bz] = L.pts[i];
    if ((x - ax) * (x - bx) <= 0 && ax !== bx) return az + ((bz - az) * (x - ax)) / (bx - ax);
  }
  return null;
};

test("a step at a join is closed: the ends meet halfway, each on a taper", () => {
  const A = line(0, 60, 0), B = line(60, 120, 0.6);
  const st = K.kbAlignPaintLines([A, B]);
  assert.equal(st.pairs, 1);
  assert.equal(st.tapered, 1);
  const ea = A.pts[A.pts.length - 1], sb = B.pts[0];
  assert.ok(near(ea[1], 0.3, 1e-6) && near(sb[1], 0.3, 1e-6), `ends at ${ea[1]} and ${sb[1]}`);
  assert.ok(near(ea[0], sb[0], 1e-6), "they meet");
  // The taper: 10 along for each across -- half the step (0.3 m) over 3 m each side; further back
  // the lines are where they were.
  assert.equal(zAt(A, 50), 0);
  assert.equal(zAt(B, 70), 0.6);
  // Eased: monotone, no overshoot.
  let last = -1;
  for (let x = 55; x <= 60; x += 0.5) { const z = zAt(A, x); assert.ok(z >= last - 1e-9 && z <= 0.3 + 1e-9); last = z; }
});

test("a step under the snap is joined without a taper", () => {
  const A = line(0, 30, 0), B = line(30.4, 60, 0.03);
  const st = K.kbAlignPaintLines([A, B]);
  assert.equal(st.snapped, 1);
  const ea = A.pts[A.pts.length - 1], sb = B.pts[0];
  assert.ok(near(ea[0], sb[0], 1e-6) && near(ea[1], sb[1], 1e-6), "joined");
  assert.equal(A.pts[A.pts.length - 2][1], 0, "only the end moved");
});

test("an overlap at a join is cut back to the meeting point", () => {
  const A = line(0, 64, 0), B = line(60, 120, 0.5);
  K.kbAlignPaintLines([A, B]);
  const ea = A.pts[A.pts.length - 1], sb = B.pts[0];
  assert.ok(near(ea[0], 62, 1e-6) && near(sb[0], 62, 1e-6), `${ea[0]} ${sb[0]}`);
});

test("a short piece from a junction to the join moves over whole", () => {
  // A junction at x < 0: the 12 m piece from it to the join takes the long line's offset.
  const junctionAt = (x) => x < -1;
  const A = line(0, 12, 0.8), B = line(12, 100, 0);
  const st = K.kbAlignPaintLines([A, B], junctionAt);
  assert.equal(st.shifted, 1);
  assert.ok(A.pts.every(([, z]) => near(z, 0, 1e-9)), "the piece moved over");
  assert.ok(B.pts.every(([, z]) => near(z, 0, 1e-9)), "the long line kept");
});

test("not over the roadway's edge when moved whole: tapered instead", () => {
  const junctionAt = (x) => x < -1;
  const A = line(0, 12, 0.8), B = line(12, 100, 0);
  const st = K.kbAlignPaintLines([A, B], junctionAt, (x, z) => z > 0.5 || x > 12.5);
  assert.equal(st.shifted, 0);
  assert.equal(st.tapered, 1);
});

test("a gap mid-block: both sides eased to meet across it; not closed", () => {
  const A = line(0, 40, 0), B = line(48, 90, 1.0);
  const st = K.kbAlignPaintLines([A, B]);
  assert.equal(st.tapered, 1);
  assert.ok(near(A.pts[A.pts.length - 1][1], 0.5) && near(B.pts[0][1], 0.5));
  assert.ok(near(A.pts[A.pts.length - 1][0], 40) && near(B.pts[0][0], 48), "the gap is kept");
});

test("across a junction, over an island, between kinds: left alone", () => {
  const junction = K.kbAlignPaintLines([line(0, 40, 0), line(56, 90, 1.0)], (x) => x > 45 && x < 50);
  assert.equal(junction.pairs, 0);
  assert.equal(junction.across, 1);
  const A = line(0, 40, 0), B = line(56, 90, 1.0);
  assert.equal(K.kbAlignPaintLines([A, B], () => false, (x) => !(x > 45 && x < 50)).pairs, 0);
  assert.deepEqual(A.pts[A.pts.length - 1], [40, 0]);
  assert.equal(K.kbAlignPaintLines([line(0, 40, 0), line(40, 90, 0.6, "edge")]).pairs, 0);
  // Two lanes apart (3 m): another line, not this one moved.
  assert.equal(K.kbAlignPaintLines([line(0, 40, 0), line(40, 90, 3.0)]).pairs, 0);
});

test("a double yellow's two lines keep their order through a join", () => {
  const ys = [line(0, 40, 0.1, "centre", "yellow"), line(0, 40, -0.1, "centre", "yellow"),
    line(40, 80, 0.3, "centre", "yellow"), line(40, 80, 0.1, "centre", "yellow")];
  K.kbAlignPaintLines(ys);
  const endA = ys[0].pts[ys[0].pts.length - 1][1], endB = ys[1].pts[ys[1].pts.length - 1][1];
  assert.ok(endA > endB, "the left line stays left");
  assert.ok(near(endA - endB, 0.2, 1e-6), "and the pair 0.2 m apart");
});

test("a fixed line (a transition's taper) takes the end it starts at", () => {
  const A = line(0, 40, 0), T = { pts: [[40, 0], [50, 1]], kind: "transition", fam: "white", fixed: true }, B = line(50, 90, 1);
  const st = K.kbAlignPaintLines([A, T, B]);
  assert.equal(st.pairs, 0);
  assert.deepEqual(T.pts, [[40, 0], [50, 1]]);
});

test("a piece left under a metre is dropped", () => {
  const S = line(0, 0.6, 0);
  const st = K.kbAlignPaintLines([S, line(10, 40, 3)]);
  assert.equal(st.stubs, 1);
  assert.equal(S.drop, true);
});

const E = new Function(`${M15.slice(a, b)}\nreturn { KB_END_AT_BAR, kbEndAtStopLine };`)();
test("a line's end is set at the stop line before the crosswalk ahead", () => {
  // A crosswalk from x = 50 to 54; the road everywhere.
  const crossingAt = (x) => x >= 50 && x <= 54, road = () => true;
  // Short of it: carried on to 1.65 m before it.
  const short = E.kbEndAtStopLine([[0, 0], [44, 0]], false, crossingAt, road);
  assert.ok(near(short[short.length - 1][0], 48.35, 0.2), `${short[short.length - 1][0]}`);
  // Into it (to 50.5): cut back to the same place.
  const into = E.kbEndAtStopLine([[0, 0], [50.5, 0]], false, crossingAt, road);
  assert.ok(near(into[into.length - 1][0], 48.35, 0.2), `${into[into.length - 1][0]}`);
  // From the start, the line running away from it: the same, mirrored.
  const back = E.kbEndAtStopLine([[45, 0], [10, 0]], true, crossingAt, road);
  assert.ok(near(back[0][0], 48.35, 0.2), `${back[0][0]}`);
  // Already there: unchanged.
  const there = [[0, 0], [48.3, 0]];
  assert.equal(E.kbEndAtStopLine(there, false, crossingAt, road), there);
});

test("not carried on over a cross street, an island or too far", () => {
  const crossingAt = (x) => x >= 50 && x <= 54;
  const line = [[0, 0], [40, 0]];
  assert.equal(E.kbEndAtStopLine(line, false, crossingAt, (x) => x < 45), line);
  // Nothing ahead within reach.
  assert.equal(E.kbEndAtStopLine([[0, 0], [20, 0]], false, crossingAt, () => true).length, 2);
});
