// The ground under the road (module 16b, docs/111): the bands are where they say, and an end's
// cap covers the carriageway test's whole round end.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M = readFileSync(new URL("../src/smc/renderer/page/module/16b-the-ground-under-the-road.js", import.meta.url), "utf8");
const a = M.indexOf("//: ---- under-road geometry (pure) ----"), b = M.indexOf("//: ---- under-road geometry end ----");
assert.ok(a > 0 && b > a, "the pure geometry block is marked");
const K = new Function(`${M.slice(a, b)}\nreturn { underRoadEdges, underRoadSink, underRoadQuad, underRoadFan };`)();

const inTri = (p, a, b, c) => {
  const d = (u, v, w) => (u[0] - w[0]) * (v[1] - w[1]) - (v[0] - w[0]) * (u[1] - w[1]);
  const d1 = d(p, a, b), d2 = d(p, b, c), d3 = d(p, c, a);
  return !((d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9) && (d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9));
};
const covered = (sink, p) => {
  const P = (i) => [sink.position[i * 3], sink.position[i * 3 + 2]];
  for (let t = 0; t < sink.index.length; t += 3) if (inTri(p, P(sink.index[t]), P(sink.index[t + 1]), P(sink.index[t + 2]))) return true;
  return false;
};

test("a band's edges stand off the path by its offset, mitred at a bend", () => {
  const path = [[0, 0], [10, 0], [10, 10]];
  const left = K.underRoadEdges(path, () => 2), right = K.underRoadEdges(path, () => -2);
  assert.deepEqual(left[0].map((v) => +v.toFixed(6)), [0, 2]);
  assert.deepEqual(right[0].map((v) => +v.toFixed(6)), [0, -2]);
  // The corner's mitre: on the bisector, 2 / cos(45 deg) out.
  assert.ok(Math.abs(Math.hypot(left[1][0] - 10, left[1][1]) - 2 * Math.SQRT2) < 1e-6);
});

test("the quads between the edges cover the whole band, the bend's outside too", () => {
  const path = [[0, 0], [10, 0], [10, 10]], s = K.underRoadSink();
  const L = K.underRoadEdges(path, () => 2), R = K.underRoadEdges(path, () => -2);
  for (let i = 1; i < path.length; i += 1) K.underRoadQuad(s, R[i - 1], R[i], L[i], L[i - 1], 0.03);
  for (const p of [[5, 1.9], [5, -1.9], [11.9, -1.9], [8.1, 1.9], [11.5, 5], [8.5, 9]]) assert.ok(covered(s, p), `covers ${p}`);
  assert.ok(!covered(s, [5, 2.5]));
});

test("an end's cap reaches the carriageway test's round end everywhere", () => {
  const steps = 12, r = 4.25, s = K.underRoadSink();
  K.underRoadFan(s, 0, 0, r / Math.cos(Math.PI / (2 * steps)), 0, 0.005, steps);
  for (let k = 0; k <= 36; k += 1) {
    const a = -Math.PI / 2 + Math.PI * k / 36;
    assert.ok(covered(s, [Math.cos(a) * r * 0.999, Math.sin(a) * r * 0.999]), `rim at ${(a * 180 / Math.PI).toFixed(0)} deg`);
  }
});

test("the sweep asks the attached region, not the page round it", () => {
  const sweep = readFileSync(new URL("../tools/dev/gap_audit/sweep.js", import.meta.url), "utf8");
  assert.match(sweep, /activeGuest/);
  assert.match(sweep, /GW\.kerbsideGapAudit\(/);
  assert.match(M, /window\.kerbsideGapAudit = async/);
});
