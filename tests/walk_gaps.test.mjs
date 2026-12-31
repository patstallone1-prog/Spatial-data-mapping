// The walk's faces meet, or are made to (tools/unreal/walk_gaps.mjs, docs/202).
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeGaps, gapsOf } from "../tools/unreal/walk_gaps.mjs";

const soup = (...quads) => { const s = { at: 0, sizes: [3], names: ["POSITION"], starts: [0], V: [], T: [] }; for (const q of quads) { const n = s.V.length; s.V.push(...q.map((p) => p.slice())); for (let i = 2; i < q.length; i += 1) s.T.push([n, n + i - 1, n + i]); } return s; };
const m = (g) => +(g.wide + g.high).toFixed(2);
test("a long edge beside one with corners on a slope: the gap is counted, and it takes the corners", () => {
  // One quad from x 0 to 2, beyond it four that rise 4 cm in the middle.
  const near = soup([[0, 0, 0], [2, 0, 0], [2, 0, -1], [0, 0, -1]]), y = [0, 0.03, 0.04, 0.03, 0], far = soup(...[0, 1, 2, 3].map((i) => [[i / 2, y[i], 0], [i / 2, 0.02, 1], [i / 2 + 0.5, 0.02, 1], [i / 2 + 0.5, y[i + 1], 0]])), all = [near, far];
  assert.ok(m(gapsOf(all)) > 1.5, `${m(gapsOf(all))} m`); const r = closeGaps(all); assert.equal(r.joints, 3); assert.equal(r.closed_m, 0); assert.equal(m(gapsOf(all)), 0); assert.ok(near.V.some((p) => Math.abs(p[0] - 1) < 1e-9 && Math.abs(p[1] - 0.04) < 1e-9));
});
test("corners a finger apart are drawn together; a wider slit gets a face of the walk under it", () => {
  const slit = (w) => [soup([[0, 0, 0], [2, 0, 0], [2, 0, -1], [0, 0, -1]]), soup([[0, 0.02, w], [0, 0.02, 1], [2, 0.02, 1], [2, 0.02, w]])];
  const thin = slit(0.02); assert.ok(m(gapsOf(thin)) > 1); assert.ok(closeGaps(thin).corners >= 4); assert.equal(m(gapsOf(thin)), 0);
  const wide = slit(0.06); assert.ok(m(gapsOf(wide)) > 1.8); assert.ok(closeGaps(wide).closed_m >= 2); assert.ok(m(gapsOf(wide)) < 0.1, `${m(gapsOf(wide))}`);
});
test("a piece lying on the walk has its rim on it; the walk's own outer edge and a kerb's height are left", () => {
  const ground = soup([[-3, 0, -3], [-3, 0, 3], [3, 0, 3], [3, 0, -3]]), piece = soup([[-1, 0.07, -1], [-1, 0.07, 1], [1, 0.07, 1], [1, 0.07, -1]]), all = [ground, piece]; assert.ok(m(gapsOf(all)) > 7); assert.ok(closeGaps(all).rims >= 4); assert.equal(m(gapsOf(all)), 0); assert.ok(piece.V.every((p) => p[1] < 0.01));
  const steps = [soup([[0, 0, 0], [2, 0, 0], [2, 0, -1], [0, 0, -1]]), soup([[0, 0.15, 0], [0, 0.15, 1], [2, 0.15, 1], [2, 0.15, 0]])], was = JSON.stringify(steps.map((s) => s.V)); closeGaps(steps); assert.equal(JSON.stringify(steps.map((s) => s.V)), was);
});
