// Someone struck by a car, by where across its front it struck them (crash.mjs struckBy,
// struckPose; the owner, 2026-12-01: "reactive to how the car strikes"): square in the middle, on
// straight ahead; off centre, out to that side and turned about by it, more the faster; carried on
// the bonnet no further across than the bonnet reaches.
import test from "node:test";
import assert from "node:assert/strict";
import { struckBy, struckPose } from "../docs/city/crash.mjs";

const hit = (speed, offset) => struckBy({ speed, offset, car: [1.84, 1.45, 4.9], vehicle: { bonnet_edge_m: 0.75, bonnet_m: 1.15, kg: 1500 }, person: { height_m: 1.75, kg: 75 }, seed: 1 });

test("off centre they go out to that side, turned by the blow; square on, straight ahead", () => {
  const mid = hit(13, 0), right = hit(13, 0.6), left = hit(13, -0.6);
  assert.ok(Math.abs(mid.spin) < 1e-9 && Math.abs(mid.lateral_m) < 0.5, "square on: on along the car's way");
  assert.ok(right.lateral_m > 1 && left.lateral_m < -1, "out the side the blow landed on");
  assert.ok(Math.abs(right.lateral_m + left.lateral_m) < 1e-9 && Math.abs(right.spin + left.spin) < 1e-9, "the one the mirror of the other");
  assert.ok(right.spin < -0.3, "struck on the car's right: turned to the right");
  assert.ok(Math.abs(hit(18, 0.6).spin) > Math.abs(hit(9, 0.6).spin), "harder, the faster");
  const end = struckPose(right, right.t.end);
  assert.ok(Math.abs(end.across - right.lateral_m) < 0.05 && Math.abs(end.turn - right.spin) < 0.05, "where they come to rest");
});

test("on the bonnet they stay over it; the rest of the way aside is flown and slid", () => {
  const p = hit(13, 0.6), t2 = p.t.a + p.t.b;
  for (let age = 0; age < t2; age += 0.02) {
    const q = struckPose(p, age);
    if (q.carried) assert.ok(Math.abs(q.across) <= p.half_w - 0.35 + 1e-9, `at ${age.toFixed(2)} s, ${q.across.toFixed(2)} m across`);
  }
  // No jump as they leave it.
  const a = struckPose(p, t2 - 1e-3), b = struckPose(p, t2 + 1e-3);
  assert.ok(Math.abs(a.across - b.across) < 0.02);
});
