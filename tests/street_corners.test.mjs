// One corner, one kerb (docs/street-corners.mjs, docs/182).
import test from "node:test";
import assert from "node:assert/strict";
import { CORNER, cornerKerb, cornerWalk, inCorner, kerbLine, onWedge, planCorner } from "../docs/street-corners.mjs";
import { RAMP, rampOf, rampHeight, inConvex } from "../docs/crossing-ramps.mjs";

const turned = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
const corner = (deg, more = {}) => planCorner({ a: { at: [100, 50], dir: turned(9.5), depth: 3.6 }, b: { at: [100, 50], dir: turned(9.5 + deg), depth: 3.0 }, ...more });
const area = (list) => { let s = 0; for (let i = 0; i < list.length; i += 9) s += Math.abs((list[i + 3] - list[i]) * (list[i + 8] - list[i + 2]) - (list[i + 5] - list[i + 2]) * (list[i + 6] - list[i])) / 2; return s; };
const ringArea = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2;

for (const deg of [-90, 90, 60, 120, -45, 145]) test(`a corner of ${deg} degrees is whole: its walk is its ground, its kerb one line`, () => {
  const plan = corner(deg);
  assert.ok(plan, "planned");
  const walk = cornerWalk(plan, { top: () => 0.186 });
  assert.ok(Math.abs(area(walk.walk) - plan.pieces.reduce((s, r) => s + ringArea(r), 0)) < 0.01);
  // Every triangle faces up.
  for (let i = 0; i < walk.walk.length; i += 9) {
    const [ax, , az, bx, , bz, cx, , cz] = walk.walk.slice(i, i + 9);
    assert.ok((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0, "faces up");
  }
  // The kerb goes from one end to the other in steps, never back on itself, turning no more than a side of the turn.
  for (let i = 1; i < plan.path.length; i += 1) {
    const d = Math.hypot(plan.path[i].p[0] - plan.path[i - 1].p[0], plan.path[i].p[1] - plan.path[i - 1].p[1]);
    assert.ok(d > 0.01 && d < 0.8, `a step of ${d}`);
    assert.ok(plan.path[i].n[0] * plan.path[i - 1].n[0] + plan.path[i].n[1] * plan.path[i - 1].n[1] > Math.cos(CORNER.arc_deg * 1.2 * Math.PI / 180));
  }
  // Nothing of the walk is out in the road: each corner is on the pavement's side of both kerb lines.
  for (let i = 0; i < walk.walk.length; i += 3) for (const k of [0, 1])
    assert.ok((walk.walk[i] - plan.K[0]) * plan.into[k][0] + (walk.walk[i + 2] - plan.K[1]) * plan.into[k][1] > 0.1);
  // The kerb faces out and up.
  const kerb = cornerKerb(plan, { top: () => 0.186, road: 0.06, profile: { nose: 0.025, noseSteps: 4, batter: 0.25, face: 0.15 } });
  const P = (i) => kerb.position.slice(i * 3, i * 3 + 3), mid = plan.pieces.flat().reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((v) => v / plan.pieces.flat().length);
  let wrong = 0;
  for (let t = 0; t < kerb.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => P(kerb.index[t + k])), n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    if (Math.hypot(...n) < 1e-9) continue;
    const outward = n[1] + ((a[0] - mid[0]) * n[0] + (a[2] - mid[1]) * n[2]) / Math.hypot(a[0] - mid[0], a[2] - mid[1]);
    if (outward < 0) wrong += 1;
  }
  assert.equal(wrong, 0, "a side of the kerb faces in");
});

test("the turn makes way for a crossing's pad, and the bit of road outside it is road", () => {
  const plan = corner(90), into = [plan.into[0][0] + plan.into[1][0], plan.into[0][1] + plan.into[1][1]], at = (s) => [plan.K[0] + into[0] * s, plan.K[1] + into[1] * s];
  assert.equal(plan.radius, 3);
  assert.ok(onWedge(plan, ...at(0.3)) && !onWedge(plan, ...at(1.2)) && !onWedge(plan, ...at(-0.1)));
  const pad = [at(0.7), at(0.9), at(1.2), at(1)], tight = corner(90, { pads: [pad] });
  assert.ok(tight.radius < 3 && pad.every(([x, z]) => !onWedge(tight, x, z)));
  assert.ok(inCorner(plan, ...at(1.5)) && !inCorner(plan, ...at(-1)));
  // A pad at the very point leaves no turn, and says so.
  const said = {};
  assert.equal(planCorner({ a: { at: [0, 0], dir: [1, 0], depth: 3 }, b: { at: [0, 0], dir: [0, 1], depth: 3 }, pads: [[[0.05, 0.05], [1, 0.05], [1, 1], [0.05, 1]]] }, CORNER, said), null);
  assert.equal(said.why, "no room to turn");
});

test("a ramp is cut into the corner along its own outline, level with the road at its foot", () => {
  const pad = { corners: [[3, 0.18], [4.2, 0.18], [4.2, 0.78], [3, 0.78]], outX: 0, outZ: 1, acrossX: 1, acrossZ: 0, width: 1.2, depth: 0.6 };
  const ramp = rampOf(pad, (x, z) => z > 0 && z < 3.6);
  const plan = planCorner({ a: { at: [0, 0], dir: [1, 0], depth: 3.6, run: 6 }, b: { at: [0, 0], dir: [0, 1], depth: 3.6 }, pads: [pad.corners] });
  const top = (x, z) => rampHeight(ramp, x, z, 0.186, 0.062) ?? 0.186, fine = (x0, z0, x1, z1) => ramp.shape.some(([x, z]) => x > x0 - 2 && x < x1 + 2 && z > z0 - 2 && z < z1 + 2);
  const { walk, ramp: let_ } = cornerWalk(plan, { top, shapes: [ramp], fine });
  assert.ok(let_.length > 0);
  for (let i = 0; i < let_.length; i += 9) assert.ok(inConvex((let_[i] + let_[i + 3] + let_[i + 6]) / 3, (let_[i + 2] + let_[i + 5] + let_[i + 8]) / 3, ramp.shape, 1e-4));
  for (let i = 0; i < walk.length; i += 9) assert.ok(!inConvex((walk[i] + walk[i + 3] + walk[i + 6]) / 3, (walk[i + 2] + walk[i + 5] + walk[i + 8]) / 3, ramp.shape, -1e-4));
  // (No step where the two meet: an edge's height is the same from both sides.)
  const kerb = cornerKerb(plan, { top, road: 0.06, profile: { nose: 0.025, noseSteps: 4, batter: 0.25, face: 0.15 }, fine });
  const low = [], high = [];
  for (let i = 0; i < kerb.position.length; i += 3) { const [x, y, z] = kerb.position.slice(i, i + 3); if (Math.abs(z - 0.1524) < 1e-6 && x > 3 && x < 4.2) low.push(y); if (Math.abs(z - 0.1524) < 1e-6 && x > 5.3) high.push(y); }
  assert.ok(low.length && low.every((y) => y < 0.07) && high.length && high.every((y) => y === 0.186));
});

test("a kerb's line is read past a step in it, and not made up where it bends", () => {
  const straight = Array.from({ length: 20 }, (_, i) => [i * 0.5, 2 + 0.02 * Math.sin(i)]);
  assert.ok(Math.abs(kerbLine(straight, [1, 0]).dir[1]) < 0.02);
  const step = straight.map(([x, z], i) => [x, i > 16 ? z + 2 : z]);
  assert.ok(kerbLine(step, [1, 0]).off <= 0.12);
  assert.equal(kerbLine(Array.from({ length: 20 }, (_, i) => [Math.cos(i / 8) * 6, Math.sin(i / 8) * 6]), [0, 1]), null);
  assert.equal(kerbLine([null, null, [0, 0]], [1, 0]), null);
  assert.ok(RAMP.kerb_out_m > 0);
});
