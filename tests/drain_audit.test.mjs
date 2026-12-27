import test from "node:test";
import assert from "node:assert/strict";
import { auditDrains } from "../tools/dev/drain_audit.mjs";
test("each place a drain may not stand is counted, and a good one is not", () => {
  const d = { ramps: [{ kerb: [0, 0], shape: [[-1, 0], [1, 0], [1, 2], [-1, 2]] }], drops: [[30, 0, 0, 1, 1.5, 3]], corners: [{ x: 60, z: 0, turn: 90, island: false }],
    // (A crossing goes over a road that runs along x: its bearing is a quarter turn, along z.)
    crossings: [{ x: 90, z: -5, bearing: Math.PI / 2, length: 10, width: 3.7 }],
    drains: [[0, -0.2], [31, -0.2], [61, -0.2], [91, -0.2], [120, -0.2], [121, -0.2], [150, -0.2]].map(([x, z]) => ({ x, z, form: "curb_grate", kerb: [x, 0, 0, 1] })) };
  const got = auditDrains(d);
  assert.deepEqual([got.drains, got.ramp.length, got.driveway.length, got.turn.length, got.crossing.length, got.pair.length, got.no_kerb.length], [7, 1, 1, 1, 1, 1, 0]);
});
