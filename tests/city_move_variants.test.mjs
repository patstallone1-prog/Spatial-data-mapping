// Kimodo's variations of the game's moves (docs/85, docs/city/move-variants.mjs): which take is played
// each time, what is laid under it and how much, and the fidgets people do standing about.
import test from "node:test";
import assert from "node:assert/strict";
import { BLEND, FIDGETS, chooseFidget, chooseTakes, fidgetDue, seeded, underRate, variantTable } from "../docs/city/move-variants.mjs";

const manifest = { targets: { male: { clips: {
  "PunchJab~1": { move: "PunchJab", k: 1, blend: "mix", loops: false, duration_s: 0.8, reach: { hand: "left", at_s: 0.3 } },
  "PunchJab~2": { move: "PunchJab", k: 2, blend: "mix", loops: false, duration_s: 0.9, reach: { hand: "left", at_s: 0.33 } },
  "PunchJab~3": { move: "PunchJab", k: 3, blend: "mix", loops: false, duration_s: 0.7, reach: { hand: "left", at_s: 0.27 } },
  "Walk~1": { move: "Walk", k: 1, blend: "gait", loops: true, duration_s: 1.1 },
  "Walk~2": { move: "Walk", k: 2, blend: "gait", loops: true, duration_s: 1.0 },
  "CPR~1": { move: "CPR", k: 1, blend: "chain", loops: true, duration_s: 3 },
  "Fall~1": { move: "Fall", k: 1, blend: "pick", loops: false, duration_s: 2.4 },
} } } };

test("a move's takes: its own clip first, then Kimodo's in order; a move only the takes have", () => {
  const t = variantTable(manifest, "male", ["PunchJab", "PunchJab~1", "PunchJab~2", "PunchJab~3", "Walk", "Walk~1", "Walk~2", "CPR~1", "Fall~1"]);
  assert.deepEqual(t.PunchJab.takes.map((x) => x.name), ["PunchJab", "PunchJab~1", "PunchJab~2", "PunchJab~3"]);
  assert.equal(t.PunchJab.takes[0].original, true);
  assert.deepEqual(t.CPR.takes.map((x) => x.name), ["CPR~1"]);
  assert.equal(t.Walk.blend, "gait");
  // (A body without the file: nothing.)
  assert.deepEqual(variantTable(manifest, "female", []), {});
  // (Takes the body has not loaded are left out.)
  assert.deepEqual(variantTable(manifest, "male", ["PunchJab", "PunchJab~2"]).PunchJab.takes.map((x) => x.name), ["PunchJab", "PunchJab~2"]);
});

test("never the same take twice running, a second under it at 20-45 %, the tempo within 7 %", () => {
  const t = variantTable(manifest, "male", ["PunchJab", "PunchJab~1", "PunchJab~2", "PunchJab~3"]);
  const rng = seeded("jab");
  let last = null, under = 0;
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const p = chooseTakes(t.PunchJab, rng, last);
    assert.notEqual(p.take, last);
    seen.add(p.take);
    if (p.under) {
      under += 1;
      assert.notEqual(p.under, p.take);
      assert.ok(p.weight >= BLEND.mix.under[0] && p.weight <= BLEND.mix.under[1]);
    }
    assert.ok(p.tempo >= 0.93 && p.tempo <= 1.07);
    last = p.take;
  }
  assert.equal(seen.size, 4, "every take is played");
  assert.ok(under > 300 && under < 380, `a second laid under most plays (${under})`);
});

test("a step cycle never mixes the original's stride with Kimodo's; a fall is played alone", () => {
  const t = variantTable(manifest, "male", ["Walk", "Walk~1", "Walk~2", "Fall", "Fall~1"]);
  const rng = seeded("walk");
  for (let i = 0; i < 200; i += 1) {
    const p = chooseTakes(t.Walk, rng);
    if (p.take === "Walk") assert.equal(p.under, null);
    if (p.under) assert.ok(p.under !== "Walk" && p.weight <= 0.3);
    const f = chooseTakes(t.Fall, rng);
    assert.equal(f.under, null);
  }
});

test("the take under plays at the rate that ends it with the one over it", () => {
  assert.ok(Math.abs(underRate(0.8, 1.2) - 1.5) < 1e-9);
  assert.equal(underRate(0, 1), 1);
});

test("fidgets: only those the body has, weighted, more yawns at night; due 7-22 s", () => {
  const rng = seeded("fidget");
  const counts = {};
  for (let i = 0; i < 3000; i += 1) { const m = chooseFidget(rng, (x) => x !== "TieShoe"); counts[m] = (counts[m] || 0) + 1; }
  assert.equal(counts.TieShoe, undefined);
  assert.ok(counts.ShiftWeight > counts.Yawn * 3);
  const night = {};
  for (let i = 0; i < 3000; i += 1) { const m = chooseFidget(rng, () => true, { night: true }); night[m] = (night[m] || 0) + 1; }
  assert.ok(night.Yawn > (counts.Yawn || 0) * 2);
  assert.equal(chooseFidget(rng, () => false), null);
  for (let i = 0; i < 100; i += 1) { const d = fidgetDue(rng); assert.ok(d >= FIDGETS.after[0] && d <= FIDGETS.after[1]); }
});

test("the same person draws the same takes", () => {
  const a = seeded("npc:7|takes"), b = seeded("npc:7|takes");
  for (let i = 0; i < 10; i += 1) assert.equal(a(), b());
});
