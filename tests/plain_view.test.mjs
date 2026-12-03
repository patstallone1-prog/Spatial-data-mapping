// The plain views (module 32, 2026-12-02): three views, no zoom, nothing else moving the camera.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M32 = read("32-the-magic-camera.js"), M21 = read("21-the-electrical-network-poles-towers.js"), M26 = read("26-rooms-laid-out-as-rooms.js"), M30 = read("30-the-living-city.js");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

function rig() {
  const state = { dist: 20, pitch: 1.0, yaw: 0, firstPerson: false, explore: false };
  const MAGIC = { yawOff: 0.4, pitchOff: 0.2, goalYaw: 0.4, goalPitch: 0.2, push: 0.1, pushGoal: 0.1, lead: 3, back: 0.2, ahead: 2, preset: {}, distK: 0.5, focusMix: 1, focus: {}, cmGhost: true, shoulder: 0, lift: 0, speed: 1.4, on: true };
  const src = `${cut(M32, "var PLAIN_VIEW = {", "try {")}\n${cut(M32, "function plainViewOn()", "//: Whether the view looks after itself now")}\nreturn { PLAIN_VIEW, plainViewOn, plainViewRound, plainViewStep };`;
  const api = new Function("state", "MAGIC", "magicCameraOn", "CM", "cmFade", src)(state, MAGIC, () => true, undefined, () => {});
  return { state, MAGIC, ...api };
}

test("on foot the view is over the shoulder, a few feet above the head, at one distance", () => {
  const { state, MAGIC, PLAIN_VIEW, plainViewStep } = rig();
  for (let i = 0; i < 400; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.equal(state.dist, PLAIN_VIEW.walk.dist_m);
  assert.ok(Math.abs(state.pitch - PLAIN_VIEW.walk.pitch) < 0.01, "the look-down comes back while you move");
  assert.ok(MAGIC.shoulder > 0.3 && MAGIC.lift >= 0.9, "over a shoulder, three feet up");
  // The camera's height over the point it follows: the orbit's rise and the lift.
  assert.ok(Math.sin(state.pitch) * state.dist + MAGIC.lift > 1.8);
  for (const key of ["yawOff", "pitchOff", "goalYaw", "goalPitch", "push", "lead", "back"]) assert.equal(MAGIC[key], 0, key);
  assert.equal(MAGIC.distK, 1); assert.equal(MAGIC.ahead, null); assert.equal(MAGIC.cmGhost, false);
});

test("riding, it is further back and higher, down the diagonal; a held view keeps its look-down", () => {
  const { state, MAGIC, PLAIN_VIEW, plainViewStep } = rig();
  for (let i = 0; i < 400; i += 1) plainViewStep(1 / 60, true, true, false);
  assert.equal(state.dist, PLAIN_VIEW.ride.dist_m);
  assert.ok(PLAIN_VIEW.ride.dist_m > 2.5 * PLAIN_VIEW.walk.dist_m && PLAIN_VIEW.ride.pitch > 0.5 && PLAIN_VIEW.ride.pitch < 0.9);
  assert.ok(Math.abs(MAGIC.shoulder) < 0.01);
  state.pitch = 0.1;
  for (let i = 0; i < 100; i += 1) plainViewStep(1 / 60, true, true, true);
  assert.equal(state.pitch, 0.1, "turned by hand: left as set");
  for (let i = 0; i < 100; i += 1) plainViewStep(1 / 60, true, false, false);
  assert.equal(state.pitch, 0.1, "standing: left as set");
});

test("it comes round behind you quicker the faster you go", () => {
  const { MAGIC, PLAIN_VIEW, plainViewRound } = rig();
  MAGIC.speed = 0.2; const slow = plainViewRound();
  MAGIC.speed = 1.4; const walk = plainViewRound();
  MAGIC.speed = 12; const fast = plainViewRound();
  assert.ok(slow < walk && walk < fast);
  assert.equal(slow, PLAIN_VIEW.round_least); assert.equal(fast, PLAIN_VIEW.round_most);
  assert.match(M26, /const round = typeof plainViewRound === "function" \? plainViewRound\(\) : 1;/);
});

test("the cameraman, the rig and the zoom are off under it, and it stops at a wall at once", () => {
  assert.match(M32, /function cameramanOn\(\) \{ return Boolean\(CM\.man\) && CM\.strength !== "off" && !\(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW\.on\); \}/);
  assert.match(M32, /function cameraRigOn\(\) \{ return typeof RC !== "undefined" && Boolean\(RC\) && RC\.on && !\(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW\.on\)/);
  assert.match(M21, /function zoomBy\(factor\) \{\n  \/\/ \(The plain views have no zoom: module 32\.\)\n  if \(typeof plainViewOn === "function" && plainViewOn\(\)\) return;/);
  const step = cut(M32, "function magicCameraStep(dt) {", "//: Where the camera stands turned");
  assert.ok(step.indexOf("if (PLAIN_VIEW.on) {") < step.indexOf("cameraRigStep(dt, t, now, driving)"), "before the rig and the cameraman");
  const pull = cut(M32, "function magicPullIn(wall, full) {", "//: Whether a view set by hand");
  assert.match(pull, /PLAIN_VIEW\.on && wall !== null\) \{ MAGIC\.near = Math\.min\(MAGIC\.near \?\? full, Math\.max\(0\.3, wall\)\); return MAGIC\.near; \}/);
  assert.match(M30, /!dragging && !\(typeof magicViewKept === "function" && magicViewKept\(\)\)\) state\.yaw \+= d/);
  assert.match(M32, /q === "full"/, "the full camera can be had back");
});
