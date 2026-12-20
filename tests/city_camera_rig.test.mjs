// The City view's camera rig (docs/city/camera-rig.mjs, page module 32): presets on a preset
// anchor, a free-look gimbal that holds while you stand and eases back as you move (faster at
// speed), a spring arm that comes in at once and lets out slowly, a switch to a clear preset when
// the arm is held short, and cinematic cuts at speed in the car.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CINEMATIC, PRESETS, RIG, createRig, presetOf, recentreS, springArm } from "../docs/city/camera-rig.mjs";

const run = (rig, frames, s) => { let pose = null; for (let i = 0; i < frames; i += 1) { s.now += 16; pose = rig.step({ dt: 0.016, ...s }); } return pose; };

test("about five presets on foot and five at the wheel, each with a way out when blocked", () => {
  assert.equal(PRESETS.walk.length, 5);
  assert.equal(PRESETS.drive.length, 5);
  for (const list of Object.values(PRESETS)) for (const p of list) {
    assert.ok(p.label && p.name);
    for (const f of p.fallback || []) assert.ok(list.some((q) => q.name === f), `${p.name} -> ${f}`);
  }
  assert.ok(PRESETS.drive.some((p) => p.mount && p.name === "hood") && PRESETS.drive.some((p) => p.mount && p.name === "bumper"));
  assert.equal(presetOf("walk", "nope").name, "close");
  for (const c of Object.values(CINEMATIC)) assert.ok(c.fixed || c.dist > 0);
});

test("the gimbal holds where you put it standing still, and comes back faster the faster you go", () => {
  assert.equal(recentreS(0), Infinity);
  assert.ok(recentreS(1.4) > recentreS(5) && recentreS(5) > recentreS(15));
  assert.ok(recentreS(40) >= RIG.recentreMinS);
  const rig = createRig(), s = { now: 0, mode: "walk", heading: 0, speed: 0, x: 0, z: 0, clear: () => 1 };
  run(rig, 10, s);
  rig.look(1.0, 0.2, s.now);
  let pose = run(rig, 200, s);   // 3 s standing: held
  assert.ok(Math.abs(pose.yaw - 1.0) < 1e-6, `held ${pose.yaw}`);
  // Walking: back toward the preset's angle within a few seconds; at a run, quicker.
  const walk = createRig(), run2 = createRig();
  for (const [r, speed] of [[walk, 1.4], [run2, 6]]) { const q = { ...s, now: 0, speed }; run(r, 5, q); r.look(1.0, 0, q.now); run(r, 120, q); r.out = run(r, 1, q); }
  assert.ok(Math.abs(run2.out.yaw) < Math.abs(walk.out.yaw), `${run2.out.yaw} vs ${walk.out.yaw}`);
  assert.ok(Math.abs(walk.out.yaw) < 0.8);
});

test("the anchor follows the way you face only while you move; V steps the presets", () => {
  const rig = createRig(), s = { now: 0, mode: "walk", heading: 0, speed: 0, x: 0, z: 0, clear: () => 1 };
  run(rig, 5, s);
  s.heading = 1.2;
  let pose = run(rig, 120, s);
  assert.ok(Math.abs(pose.yaw) < 1e-6, "turning on the spot does not swing the view");
  s.speed = 1.4;
  pose = run(rig, 240, s);
  assert.ok(Math.abs(pose.yaw - 1.2) < 0.05, `follows: ${pose.yaw}`);
  assert.equal(rig.next(), "wide");
  pose = run(rig, 200, s);
  assert.ok(Math.abs(pose.dist - presetOf("walk", "wide").dist) < 0.05);
  assert.equal(rig.next(-1), "follow");
});

test("the spring arm comes in at once and lets out slowly; held short, the rig switches to a clear preset and back", () => {
  let len = 4.6;
  len = springArm(len, 4.6, 1.5, 0.016);
  assert.ok(Math.abs(len - (1.5 - RIG.armMargin)) < 1e-9, `in at once: ${len}`);
  // Out as the owner's Spawn camera glides back: most of the way in about a fifth of a second,
  // never a jump in one frame.
  const out = springArm(1.25, 4.6, Infinity, 0.1);
  assert.ok(out > 1.25 && out < 3.0, `out smoothly: ${out}`);
  const frame = springArm(1.25, 4.6, Infinity, 0.016);
  assert.ok(frame - 1.25 < 0.3, `no jump in a frame: ${frame}`);
  // A wall behind on "follow" (4.6 m back): clear only within 1.5 m; "close" (2.8 m) is clear.
  let wall = true;
  const rig = createRig(), s = { now: 0, mode: "walk", heading: 0, speed: 1.4, x: 0, z: 0, clear: (p) => (!wall ? 1 : p.dist > 3 ? 1.5 / p.dist : 1) };
  let pose = run(rig, 60, s);
  assert.equal(pose.preset, "close", "switched to the clear preset");
  assert.ok(rig.stats.switches >= 1);
  wall = false;
  pose = run(rig, 300, s);
  assert.equal(pose.preset, "follow", "and back once yours is clear");
});

test("at the wheel: fast for a while, a cinematic cut, then back; hood and bumper ride on the car", () => {
  const rig = createRig(), s = { now: 0, mode: "drive", heading: 0, speed: 25, x: 0, z: 0, size: { half: 2.3 }, clear: () => 1 };
  let pose = run(rig, 10, s), cut = null;
  for (let i = 0; i < 400 && !cut; i += 1) { pose = run(rig, 1, s); cut = pose.cut || null; }
  assert.ok(cut, "a cut at speed");
  for (let i = 0; i < 400 && pose.cut; i += 1) pose = run(rig, 1, s);
  assert.ok(!pose.cut, "and back");
  rig.choose("hood");
  pose = run(rig, 2, s);
  assert.ok(pose.mount && pose.mount.up > 1 && pose.mount.half === 2.3);
  assert.ok(rig.cue("crash", s.now));
  assert.equal(run(rig, 1, s).cut, "crane");
});

test("the page runs it: module 32 steps it, places its car views, and leaves first person alone", () => {
  const M32 = fs.readFileSync(new URL("../src/smc/renderer/page/module/32-the-magic-camera.js", import.meta.url), "utf8");
  const M21 = fs.readFileSync(new URL("../src/smc/renderer/page/module/21-the-electrical-network-poles-towers.js", import.meta.url), "utf8");
  const M26 = fs.readFileSync(new URL("../src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js", import.meta.url), "utf8");
  assert.match(M32, /import\(sharedAsset\("city\/camera-rig\.mjs\?rev=__CITY_HASH__"\)\)/);
  assert.match(M32, /if \(typeof cameraRigOn === "function" && cameraRigOn\(\) && state\.dist <= ORBIT_BLOCK_REACH_M \+ 30\) \{ cameraRigStep\(dt, t, now, driving\); return; \}/);
  assert.match(M32, /function cameraRigOn\(\) \{ return typeof RC !== "undefined" && Boolean\(RC\) && RC\.on && !\(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW\.on\) && Boolean\(RC\.rig\) && typeof magicCameraOn === "function" && magicCameraOn\(\); \}/);
  assert.match(M32, /e\.key !== "v" && e\.key !== "V"/);
  // Placed after first person is handled (magicCameraOn is false from the eyes).
  assert.ok(M21.indexOf("cameraRigPlace()") > M21.indexOf("if (state.firstPerson && typeof avatar !== \"undefined\")"));
  assert.match(M26, /!\(typeof cameraRigOn === "function" && cameraRigOn\(\)\)/);
  // Standing still the walk does not place the view: the rig places what it moved itself.
  assert.match(M32, /if \(MAGIC\.speed > RC\.lib\.RIG\.stillMps \|\| typeof placeCamera !== "function"\) return;/);
  assert.match(M32, /if \(CM\.fadeEl\) cmFade\(0\);\n  placeIfStill\(\);\n/);
});
