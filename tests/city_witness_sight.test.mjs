// Who saw it (docs/city/enforcement.mjs seesIt, policeSees): a crime is reported only by someone
// who could see it -- near, looking that way or near enough to hear, no building between -- and a
// punch lands only where the fist gets to (view.mjs). A punch thrown at the air beside a shop
// window was struck at the window and fined as vandalism by anyone within 25 m.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { policeSees, seesIt } from "../docs/city/enforcement.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)));
const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
const police = readFileSync(new URL("../docs/city/police.mjs", import.meta.url), "utf8");
// (yaw 0 faces -z: ahead is (-sin yaw, -cos yaw).)
const at = { x: 0, z: 0 };

test("a person sees what is in front of them, not behind, unless near enough to hear it", () => {
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: 0 }, at), true);                 // facing it, 10 m
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: Math.PI }, at), false);          // back to it
  assert.equal(seesIt(R, { x: 0, z: 3, yaw: Math.PI }, at), true);            // back to it, but 3 m: heard
  assert.equal(seesIt(R, { x: 0, z: 30, yaw: 0 }, at), false);                // too far
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: Math.PI }, at, { victim: true }), true);
});

test("nobody indoors, down, or behind a building saw it", () => {
  const wall = (ax, az, bx, bz) => az > 5 && bz < 5;   // a building across z = 5
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: 0, indoors: true }, at), false);
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: 0, down: true }, at), false);
  assert.equal(seesIt(R, { x: 0, z: 10, yaw: 0 }, at, { blocked: wall }), false);
  assert.equal(seesIt(R, { x: 0, z: 4, yaw: 0 }, at, { blocked: wall }), true);
  // (The line is taken to a little short of the spot: a window in a wall is seen from the street.)
  let end = null;
  seesIt(R, { x: 0, z: 10, yaw: 0 }, at, { blocked: (ax, az, bx, bz) => { end = [bx, bz]; return false; } });
  assert.ok(end[1] > 0.5 && end[1] < 0.7);
});

test("an officer sees all round within the police's reach, but not through a building", () => {
  assert.equal(policeSees(R, { x: 50, z: 0 }, at), true);
  assert.equal(policeSees(R, { x: 70, z: 0 }, at), false);
  assert.equal(policeSees(R, { x: 50, z: 0 }, at, { blocked: () => true }), false);
});

test("the page counts witnesses and callers by sight, and a punch lands only where the fist reaches", () => {
  assert.match(view, /const witnessesNear = \(x, z, but = null\)[\s\S]{0,200}seesIt\(R, q/);
  assert.match(police, /policeSees\(R, u, at, \{ blocked \}\)/);
  assert.match(police, /const saw = role === "victim" \|\| seesIt\(/);
  // The punch at nothing strikes nothing; a thing only where the fist gets to it.
  // (Followed as it goes out, 12-04: struck the moment it gets there, not at the take's reach time.)
  assert.match(view, /const d = P\.aim\?\.kind === "thing" \? fistToPoint\(P\.aim, P\.hand\) : null;/);
  assert.match(view, /if \(d !== null && d <= FIST_THING_TOUCH\) \{ P\.done = true; strikeKey\(null, P\.aim, \{ exact: true \}\); return; \}/);
  assert.match(view, /if \(exact && !energy && !near\) return;/);
  assert.doesNotMatch(view, /strikeKey\(null, P\.aim\);/);
  // An empty hand aims at things within arm's length only.
  assert.match(view, /nearestHittable\(R\.tools\.reach_m, p\.hands \? R\.tools\.reach_m : FIST_THING_M\)/);
});
