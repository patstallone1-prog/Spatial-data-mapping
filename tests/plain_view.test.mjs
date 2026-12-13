// The plain views (module 32, 2026-12-02): three views, no zoom, nothing else moving the camera.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M32 = read("32-the-magic-camera.js"), M21 = read("21-the-electrical-network-poles-towers.js"), M26 = read("26-rooms-laid-out-as-rooms.js"), M30 = read("30-the-living-city.js");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

function rig(clear = () => true) {
  const state = { dist: 20, pitch: 1.0, yaw: 0, firstPerson: false, explore: false };
  const MAGIC = { yawOff: 0.4, pitchOff: 0.2, goalYaw: 0.4, goalPitch: 0.2, push: 0.1, pushGoal: 0.1, lead: 3, back: 0.2, ahead: 2, preset: {}, distK: 0.5, focusMix: 1, focus: {}, cmGhost: true, shoulder: 0, lift: 0, speed: 1.4, on: true };
  const src = `${cut(M32, "var PLAIN_VIEW = {", "try {")}\n${cut(M32, "function plainViewOn()", "//: Whether the view looks after itself now")}\nreturn { PLAIN_VIEW, plainViewOn, plainViewRound, plainViewStep, plainDodging };`;
  const clock = { t: 0 }, performance = { now: () => clock.t };
  const magicAim = (t) => ({ x: 0, y: 0, z: 0 });
  const magicClear = (aim, dy, dp) => clear(dy, dp);
  const api = new Function("state", "MAGIC", "magicCameraOn", "CM", "cmFade", "performance", "magicAim", "magicClear", src)(state, MAGIC, () => true, undefined, () => {}, performance, magicAim, magicClear);
  state.target = { x: 0, y: 0, z: 0 };
  const step = (dt, ...a) => { clock.t += dt * 1000; api.plainViewStep(dt, ...a); };
  return { state, MAGIC, ...api, plainViewStep: step };
  return { state, MAGIC, ...api };
}

test("on foot the view is over the shoulder, well above the head, far enough back to see the street ahead", () => {
  const { state, MAGIC, PLAIN_VIEW, plainViewStep } = rig();
  for (let i = 0; i < 400; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.equal(state.dist, PLAIN_VIEW.walk.dist_m);
  assert.ok(Math.abs(state.pitch - PLAIN_VIEW.walk.pitch) < 0.01, "the look-down comes back while you move");
  assert.ok(MAGIC.shoulder > 0.3 && MAGIC.lift >= 1.5, "over a shoulder, well up");
  // (The owner, 2026-12-03: "only a sliver of space, not even enough to see oncoming cars".)
  assert.ok(state.dist >= 6 && Math.sin(state.pitch) * state.dist + MAGIC.lift > 3.2, "back and up");
  // Looking at your chest, not your feet: up the street rather than down onto the pavement.
  assert.ok(MAGIC.aimUp > 1.2, `aim raised ${MAGIC.aimUp}`);
  const down = Math.atan2(Math.sin(state.pitch) * state.dist + MAGIC.lift - MAGIC.aimUp, Math.cos(state.pitch) * state.dist);
  assert.ok(down < 0.42, `looks along the street, ${down.toFixed(2)} rad down`);
  assert.ok(Math.abs(MAGIC.lead - PLAIN_VIEW.walk.lead_m) < 0.05, "looking ahead of you as you walk");
  for (const key of ["yawOff", "pitchOff", "goalYaw", "goalPitch", "push", "back"]) assert.ok(Math.abs(MAGIC[key]) < 1e-3, key);
  assert.equal(MAGIC.distK, 1); assert.equal(MAGIC.ahead, null); assert.equal(MAGIC.cmGhost, false);
});

test("at the wheel of a car: close behind and nearly level, aimed over the car so it sits low in the frame", () => {
  const { state, MAGIC, PLAIN_VIEW, plainViewStep } = rig();
  for (let i = 0; i < 600; i += 1) plainViewStep(1 / 60, "drive", true, false);
  const D = PLAIN_VIEW.drive;
  assert.equal(state.dist, D.dist_m);
  assert.ok(Math.abs(state.pitch - D.pitch) < 0.01, "the look-down eased to the driving view's");
  assert.ok(D.pitch < 0.25 && D.pitch < PLAIN_VIEW.walk.pitch, "flatter than the view on foot");
  assert.ok(D.dist_m < PLAIN_VIEW.ride.dist_m && D.dist_m > 6, "nearer than the riding view, the whole car in frame");
  // The aim is above the roof: the car is below the middle of the frame.
  assert.ok(Math.abs(MAGIC.aimUp - D.aim_up_m) < 0.01 && D.aim_up_m >= 2);
  // Held turned by hand, the look-down is left as set.
  state.pitch = 0.6; plainViewStep(1 / 60, "drive", true, true);
  assert.equal(state.pitch, 0.6);
  assert.match(M32, /if \(typeof city\.car === "function" && city\.car\(\)\?\.active\) return "drive";/);
});

test("riding, it is further back and higher, down the diagonal; a held view keeps its look-down", () => {
  const { state, MAGIC, PLAIN_VIEW, plainViewStep } = rig();
  for (let i = 0; i < 400; i += 1) plainViewStep(1 / 60, true, true, false);
  assert.equal(state.dist, PLAIN_VIEW.ride.dist_m);
  assert.ok(PLAIN_VIEW.ride.dist_m > 2 * PLAIN_VIEW.walk.dist_m && PLAIN_VIEW.ride.pitch >= 0.45 && PLAIN_VIEW.ride.pitch < 0.9);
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

test("the cameraman and the rig are off under it, the zoom is kept as set, and it stops at a wall at once", () => {
  assert.match(M32, /function cameramanOn\(\) \{ return Boolean\(CM\.man\) && CM\.strength !== "off" && !\(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW\.on\); \}/);
  assert.match(M32, /function cameraRigOn\(\) \{ return typeof RC !== "undefined" && Boolean\(RC\) && RC\.on && !\(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW\.on\)/);
  // (2026-12-04: the zoom is back, in as far as before: plainZoom keeps the distance set.)
  assert.match(M21, /function zoomBy\(factor\) \{\n  \/\/ \(The plain views keep the distance you zoom to: module 32 plainZoom\.\)\n  if \(typeof plainViewOn === "function" && plainViewOn\(\)\) \{ if \(!state\.firstPerson\) \{ plainZoom\(/);
  assert.match(M32, /const want = PLAIN_ZOOM\[key\] \?\? V\.dist_m;/);
  const step = cut(M32, "function magicCameraStep(dt) {", "//: Where the camera stands turned");
  assert.ok(step.indexOf("if (PLAIN_VIEW.on) {") < step.indexOf("cameraRigStep(dt, t, now, driving)"), "before the rig and the cameraman");
  const pull = cut(M32, "function magicPullIn(wall, full) {", "//: Whether a view set by hand");
  // At the wall this frame, not latched at the nearest it has been.
  assert.match(pull, /PLAIN_VIEW\.on\) \{ MAGIC\.near = wall === null \? null : Math\.max\(0\.3, Math\.min\(full, wall\)\); return MAGIC\.near; \}/);
  // Never the walker's eyes under the plain views: over the walker instead; and its own house front
  // stops the view past a doorway's recess.
  assert.match(M21, /if \(magic && typeof plainViewOn === "function" && plainViewOn\(\)\) \{\n    if \(pulledTo !== null && pulledTo < PLAIN_OVERHEAD_UNDER_M/);
  assert.match(M21, /return hit\.way !== home \|\| \(strict && Math\.hypot\(x - target\.x, z - target\.z\) > ORBIT_HOME_RECESS_M\);/);
  assert.match(M30, /!dragging && !\(typeof magicViewKept === "function" && magicViewKept\(\)\)\) \{ const next = state\.yaw \+ d/);
  assert.match(M32, /q === "full"/, "the full camera can be had back");
});

test("a wall behind you: the view swings round to your side, not into your eyes; back behind once clear", () => {
  let wall = true;
  // Blocked from behind and a little round; clear from beside you (a quarter turn or more), and from above only higher than that.
  const { MAGIC, plainViewStep, plainDodging } = rig((dy, dp) => !wall || Math.abs(dy) >= 1.1);
  for (let i = 0; i < 12; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.ok(plainDodging(), "swinging");
  for (let i = 0; i < 120; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.ok(Math.abs(MAGIC.goalYaw) >= 1.1 && Math.abs(MAGIC.goalYaw) < 1.3 && MAGIC.goalPitch === 0, `to the side (${MAGIC.goalYaw})`);
  assert.ok(Math.abs(MAGIC.yawOff - MAGIC.goalYaw) < 0.05 && !plainDodging());
  const side = Math.sign(MAGIC.goalYaw);
  for (let i = 0; i < 60; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.equal(Math.sign(MAGIC.goalYaw), side, "no hunting from side to side");
  wall = false;
  for (let i = 0; i < 120; i += 1) plainViewStep(1 / 60, false, true, false);
  assert.ok(Math.abs(MAGIC.yawOff) < 0.02, "back behind you");
  assert.match(M21, /pulledTo < PLAIN_OVERHEAD_UNDER_M && !\(typeof plainDodging === "function" && plainDodging\(\)\)/);
});

test("a turn toward a wall slows as it nears it and stops at it; away from it is free (2026-12-04)", () => {
  const src = `${cut(M32, "var WALL_TURN = {", "function plainViewDodge() {")}\nreturn { wallTurnStep, WALL_TURN };`;
  // A wall: the room left at yaw y is 3 (1 - y) m -- it meets the camera at y = 1 rad.
  let room = (yaw) => 3 * (1 - yaw);
  const state = { yaw: 0, firstPerson: false, indoors: false, target: {} };
  const api = new Function("state", "MAGIC", "plainViewOn", "magicAim", "magicCameraAt", "orbitBlockedAt", "THREE", `${src.replace("function plainWallRoom(yaw) {", "function plainWallRoom(yaw) { return room(yaw);")}`.replace("return { wallTurnStep", "var room = arguments[7]; return { wallTurnStep"))(state, {}, () => true, null, null, null, undefined, (y) => room(y));
  const { wallTurnStep, WALL_TURN } = api;
  // Far from it: the whole turn.
  assert.ok(Math.abs(wallTurnStep(-3, -2.9) - -2.9) < 1e-9);
  // Close: a fraction of it, the closer the smaller.
  const near = wallTurnStep(0.6, 0.65) - 0.6, nearer = wallTurnStep(0.85, 0.9) - 0.85;
  assert.ok(near > 0 && near < 0.05 && nearer > 0 && nearer < near, `${near} ${nearer}`);
  // At it: held at that angle; turned back the other way: free.
  assert.equal(wallTurnStep(0.99, 1.1), 0.99);
  assert.ok(Math.abs(wallTurnStep(0.99, 0.8) - 0.8) < 1e-9);
  assert.ok(WALL_TURN.feel_m > 1);
  // Wired to the drag and to the view coming round behind you.
  assert.match(M21, /state\.yaw = typeof wallTurnStep === "function" && !state\.firstPerson \? wallTurnStep\(state\.yaw, state\.yaw - dx \* 0\.006\)/);
  assert.match(M26, /state\.yaw = typeof wallTurnStep === "function" \? wallTurnStep\(state\.yaw, next\) : next;/);
  assert.match(M21, /var ORBIT_WALL_GAP_M = 0\.75;/);
});
