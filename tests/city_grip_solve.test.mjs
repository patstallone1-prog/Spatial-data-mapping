// The wrap solve (docs/city/grip-solve.mjs, docs/130-grip-engine.md): fingers closed onto a
// thing's own shape end on its surface and not inside it; solved once per shape and placement,
// ahead of time for the catalogue, and capped at run time.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { factsOf, gripPlan, shapeFromProfile } from "../docs/city/grip.mjs";
import { SOLVE, createWrapCache, distanceTo, handParts, packWrap, solveWrap, solvedGrip, unpackWrap, wrapHolds, wrapKey } from "../docs/city/grip-solve.mjs";

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const R = load("../docs/city/rules.json"), O = load("../docs/city/objects.json"), D = load("../docs/city/grips.json");
const H = R.handling.grip.hand;
const facts = (sku) => factsOf(R, O, D, sku);

//: Every part of a solved hand against the shape, sampled finer than the solve samples it.
function audit(shape, placement, w) {
  const only = placement.handle && placement.handle !== "stick" ? "bars" : placement.handle === "stick" ? "body" : null;
  const parts = handParts(H, w.wrist, w.f, w.n, w.a, w.g);
  let deepest = Infinity; const tips = [];
  parts.digits.forEach((bones) => {
    let least = Infinity;
    bones.forEach(([p, q], j) => { for (let s = j === 0 ? 2 : 0; s <= 12; s += 1) { const k = s / 12, d = distanceTo(shape, [0, 1, 2].map((c) => p[c] + (q[c] - p[c]) * k), only) - H.finger_r_m; least = Math.min(least, d); } });
    deepest = Math.min(deepest, least); tips.push(least);
  });
  const palm = Math.min(...parts.palm.map((p) => distanceTo(shape, p, only)));
  return { deepest: Math.min(deepest, palm), tips, palm };
}

const SPREAD = ["hammer", "pocket_knife", "jar_salt", "wine_bottle", "storage_box", "ladder", "grocery_tote", "drill", "plate", "toolbox", "mug", "soda", "axe", "brick", "book", "cinder_block", "bucket", "flashlight"];

test("fingers end on the surface and not inside it, for a spread of shapes", () => {
  for (const sku of SPREAD) for (const strength of [20, 70]) {
    const f = facts(sku), shape = shapeFromProfile(f), plan = gripPlan(R, f, { strength });
    assert.equal(plan.ok, true, sku);
    for (const h of plan.hands) {
      const w = solveWrap(shape, h, H), a = audit(shape, h, w);
      assert.ok(a.deepest > -0.0025, `${sku} ${h.rung} ${h.side}: ${(-a.deepest * 1000).toFixed(1)} mm inside`);
      assert.ok(w.inside <= 0.002, `${sku}: the solve's own count`);
      const on = a.tips.filter((d) => d <= SOLVE.touch_m + 0.0015).length;
      if (h.kind === "power" || h.kind === "hook") assert.ok(on >= 3, `${sku} ${h.rung} ${h.kind}: ${on} digits on it (${a.tips.map((d) => (d * 1000).toFixed(0))})`);
      else assert.ok(a.palm <= 0.004 || on >= 1, `${sku} ${h.rung} ${h.kind}: the flat of the hand is on it (${(a.palm * 1000).toFixed(1)} mm)`);
      assert.equal(wrapHolds(w), true, `${sku} ${h.rung}`);
      for (const digit of w.g) for (const th of digit) assert.ok(th >= SOLVE.open_back - 1e-9 && th <= 1.76);
    }
  }
});

test("a fist round a handle: the thumb comes round to meet the fingers", () => {
  for (const sku of ["hammer", "axe", "screwdriver", "wrench"]) {
    const f = facts(sku), plan = gripPlan(R, f, { strength: 60 }), w = solveWrap(shapeFromProfile(f), plan.hands[0], H);
    assert.equal(plan.rung, "handle_1");
    if (sku !== "screwdriver") assert.equal(w.opposed, true, `${sku}: thumb and fingers both on it`);
    assert.ok(w.touching >= 4, sku);
    // The fingers are well closed on something that thin.
    assert.ok(w.g[1][0] + w.g[1][1] > 1.6, `${sku}: middle finger bent ${w.g[1]}`);
  }
  // Round a bottle the fingers are far less closed than round a hammer's handle.
  const b = facts("wine_bottle"), wb = solveWrap(shapeFromProfile(b), gripPlan(R, b, { strength: 20 }).hands[0], H);
  const h = facts("hammer"), wh = solveWrap(shapeFromProfile(h), gripPlan(R, h, { strength: 20 }).hands[0], H);
  const bend = (w) => w.g.slice(0, 4).flat().reduce((a, x) => a + x, 0);
  assert.ok(bend(wb) < bend(wh) - 2, `${bend(wb).toFixed(1)} against ${bend(wh).toFixed(1)}`);
  // A flat hand under a plate stays flat.
  const p = facts("plate"), wp = solveWrap(shapeFromProfile(p), gripPlan(R, p, { strength: 20 }).hands[0], H);
  assert.ok(Math.max(...wp.g.slice(0, 4).flat()) <= 0.4 * 1.75 + 1e-9);
  assert.equal(wp.palm, true);
});

test("the shape is the model's own: thin where it is thin, clear outside it", () => {
  const f = facts("hammer"), shape = shapeFromProfile(f), end = f.action.end;
  // On the handle's middle line: inside. A hand's width off it, beside the handle: outside; beside the head: nearer.
  const at = (t, u) => { const p = [0, 0, 0]; p[f.long] = t; p[f.cross[0]] = u; return distanceTo(shape, p); };
  assert.ok(at(-end * 0.08, -0.005) < 0);
  assert.ok(at(-end * 0.08, 0.04) > 0.015);
  assert.ok(at(end * (f.L / 2 - 0.01), 0.04) < at(-end * 0.08, 0.04) - 0.01, "the head reaches further out than the handle");
  assert.ok(at(f.L / 2 + 0.05, 0) > 0.045 && at(-f.L / 2 - 0.05, 0) > 0.045, "clear past both ends");
  // A bar handle is its own capsule.
  const t = facts("toolbox"), ts = shapeFromProfile(t), bar = ts.bars[0];
  assert.ok(bar && Math.abs(distanceTo(ts, [bar.at[0], bar.at[1] + bar.r, bar.at[2]], "bars")) < 1e-9);
});

test("stored: the catalogue's grips are solved ahead, and read back the same", () => {
  const cache = createWrapCache(H, D.wraps, { cap: 96, perFrame: 0 });   // (nothing may be solved here)
  let n = 0;
  for (const sku of Object.keys(R.items)) {
    const f = facts(sku);
    if (!f) continue;
    for (const strength of [20, 60]) {
      const got = solvedGrip(R, f, cache, { strength });
      if (!got.plan.ok) continue;
      assert.ok(!got.pending, `${sku} at strength ${strength}: its wrap is not in grips.json (node tools/build_grip_data.mjs)`);
      assert.ok(!got.poor, sku);
      n += 1;
    }
  }
  assert.ok(n > 700);
  assert.equal(cache.stats.solved, 0);
  // Packed and unpacked: the same hand to a tenth of a millimetre and a hundredth of a radian.
  const f = facts("hammer"), h = gripPlan(R, f, { strength: 20 }).hands[0], fresh = solveWrap(shapeFromProfile(f), h, H), back = unpackWrap(packWrap(fresh), h.side, h.kind);
  for (let k = 0; k < 3; k += 1) assert.ok(Math.abs(fresh.wrist[k] - back.wrist[k]) <= 6e-5);
  for (let k = 0; k < 5; k += 1) for (let j = 0; j < 3; j += 1) assert.ok(Math.abs(fresh.g[k][j] - back.g[k][j]) <= 0.0051);
  assert.equal(back.touching, fresh.touching); assert.equal(back.opposed, fresh.opposed);
  const stored = unpackWrap(D.wraps[wrapKey(f, h)], h.side, h.kind);
  assert.deepEqual([...stored.g], [...back.g], "grips.json is current for the hammer");
  // Things of one model and size share a wrap: every spice jar is one solve.
  const a = facts("jar_cumin"), b = facts("jar_paprika");
  assert.equal(wrapKey(a, gripPlan(R, a, { strength: 20 }).hands[0]), wrapKey(b, gripPlan(R, b, { strength: 20 }).hands[0]));
});

test("at run time: one solve a frame, a bounded cache, the rest waits", () => {
  const cache = createWrapCache(H, {}, { cap: 4, perFrame: 1 });
  const skus = ["hammer", "axe", "wrench", "wine_bottle", "jar_salt", "soda", "brick"];
  const one = (sku) => { const f = facts(sku); return solvedGrip(R, f, cache, { strength: 20 }); };
  assert.ok(one("hammer").wraps, "the first is solved at once");
  assert.equal(one("axe").pending, true, "the second, in the same frame, waits");
  assert.equal(cache.stats.deferred, 1);
  cache.frame();
  assert.ok(one("axe").wraps);
  assert.ok(one("hammer").wraps, "what is cached costs nothing");
  for (const sku of skus) { cache.frame(); one(sku); }
  assert.ok(cache.size <= 4, `kept ${cache.size}`);
  assert.ok(cache.stats.evicted >= 2);
  // The fallback: at most two rungs are ever solved for one thing.
  const all = createWrapCache(H, {}, { cap: 999, perFrame: 999 });
  for (const sku of Object.keys(R.items)) {
    const f = facts(sku);
    if (!f) continue;
    const before = all.stats.solved, got = solvedGrip(R, f, all, { strength: 20 });
    if (got.plan.ok) assert.ok(all.stats.solved - before <= 4, `${sku}: ${all.stats.solved - before} solves`);   // (two rungs of at most two hands)
  }
  // What it costs (a millisecond or so each; never near a frame's worth on average).
  assert.ok(all.stats.ms / all.stats.solved < 8, `mean ${(all.stats.ms / all.stats.solved).toFixed(2)} ms`);
  console.log(`# wrap solves: ${all.stats.solved}, mean ${(all.stats.ms / all.stats.solved).toFixed(2)} ms, worst ${all.stats.worst_ms.toFixed(2)} ms`);
});
