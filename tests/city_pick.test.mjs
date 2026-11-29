// A click near several things chooses what was most likely meant (docs/city/pick.mjs): nearest on
// the screen within a generous radius, weighted by reach, by what is in the hand and by what the
// action can do; the ground only when nothing else is near.
import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, PICK, choosePick, pickLabel, pickScore, radiusPx, toScreen } from "../docs/city/pick.mjs";

const c = (kind, sx, sy, over = {}) => ({ kind, sx, sy, rpx: 6, d: 1.2, ok: true, name: kind, ...over });

test("a click that misses every thing by a little still takes the nearest on the screen", () => {
  const cands = [c("take", 500, 300, { name: "Cereal" }), c("take", 560, 300, { name: "Oatmeal" })];
  // 20 px right of the cereal, 40 px left of the oatmeal: the cereal.
  assert.equal(choosePick(cands, 520, 300).best.name, "Cereal");
  assert.equal(choosePick(cands, 545, 300).best.name, "Oatmeal");
  // Inside a thing's outline counts as on it.
  assert.equal(pickScore(c("take", 500, 300, { rpx: 30 }), 520, 300), pickScore(c("take", 500, 300, { rpx: 30 }), 500, 300));
  // Out past the radius: nothing.
  assert.equal(choosePick(cands, 500, 300 + PICK.radius_px + 20).best, null);
});

test("reach weighs in: of two equally near the pointer, the one at hand", () => {
  const near = c("pick_up", 400, 400, { d: 1, name: "near" }), far = c("pick_up", 410, 400, { d: 11, name: "far" });
  assert.equal(choosePick([far, near], 405, 400).best.name, "near");
  // Too far to be meant at all.
  assert.equal(pickScore(c("pick_up", 400, 400, { d: PICK.far_m + 1 }), 400, 400), Infinity);
  // Behind the camera: never.
  assert.equal(pickScore(c("take", 400, 400, { behind: true }), 400, 400), Infinity);
});

test("what is in the hand: carrying, the ground sets it down; empty-handed, there is no set-down", () => {
  const ground = c("set_down", 300, 300, { rpx: 0, d: 2 }), gather = c("gather", 300, 300, { rpx: 0, d: 2 });
  assert.equal(choosePick([ground], 300, 300).best, null);
  assert.equal(choosePick([ground], 300, 300, { held: { carry: true } }).best.kind, "set_down");
  // A thing right by the pointer beats the floor under it; the floor wins only when nothing is near.
  const thing = c("pick_up", 330, 300);
  assert.equal(choosePick([ground, thing], 300, 300, { held: { carry: true } }).best.kind, "pick_up");
  assert.equal(choosePick([ground, c("pick_up", 300 + PICK.radius_px - 2, 300, { rpx: 0 })], 300, 300, { held: { carry: true } }).best.kind, "set_down");
  // A full hand does not gather grass; an empty one does.
  assert.equal(choosePick([gather], 300, 300, { held: { carry: true } }).best, null);
  assert.equal(choosePick([gather], 300, 300).best.kind, "gather");
});

test("an action that cannot be done comes after one that can, nearby", () => {
  const heavy = c("pick_up", 300, 300, { ok: "too heavy" }), light = c("pick_up", 325, 300);
  assert.equal(choosePick([heavy, light], 300, 300).best, light);
  // Alone, it is still chosen (its chip says why not).
  assert.equal(choosePick([heavy], 300, 300).best, heavy);
});

test("kinds stand in order: a product before the shelf board it is on, a thing before a push", () => {
  assert.ok(KINDS.take.weight > KINDS.shelf.weight && KINDS.pick_up.weight > KINDS.push.weight);
  const product = c("take", 300, 300), board = c("shelf", 300, 300, { rpx: 40 });
  assert.equal(choosePick([board, product], 302, 300, { held: { carry: true } }).best, product);
});

test("labels and the screen: a point projected, a size turned to pixels", () => {
  assert.equal(pickLabel(c("take", 0, 0, { name: "Cereal" })), "Take the cereal");
  assert.equal(pickLabel({ kind: "seat", label: "Sit at the window table" }), "Sit at the window table");
  // An identity view-projection: (0, 0) is the middle of the screen, +y up is up the screen.
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const s = toScreen(I, 0, 0.5, 0, 800, 600);
  assert.equal(s.sx, 400); assert.equal(s.sy, 150); assert.equal(s.behind, false);
  // w <= 0 is behind the eye.
  assert.equal(toScreen([...I.slice(0, 15), -1], 0, 0, 0, 800, 600).behind, true);
  // A 0.2 m thing 2 m away under a 60 degree view, 900 px high: about 78 px across its radius.
  assert.ok(Math.abs(radiusPx(0.2, 2, 60, 900) - 77.9) < 0.5);
});

test("an empty place among full ones: a click on the gap puts back, a click on a product takes", () => {
  // Two products either side of the gap, their outlines (40 px) reaching over it.
  const left = c("take", 260, 300, { rpx: 40, d: 0.9 }), right = c("take", 340, 300, { rpx: 40, d: 0.9 });
  const gap = c("shelf", 300, 300, { rpx: 12, d: 0.9, weight: 1.3 });
  assert.equal(choosePick([left, right, gap], 300, 300).best, gap);
  assert.equal(choosePick([left, right, gap], 258, 302).best, left);
});
