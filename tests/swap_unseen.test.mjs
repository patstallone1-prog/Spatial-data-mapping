// Nothing swaps in front of you (2026-12-04, the owner: "houses are changing in front of me still as
// well as trees ... as looking character should never see that"): a near house's shell, a tree
// drawn in full and a house's rooms come and go only out of the camera's view, or far enough off
// that the change is a pixel or two (module 01 unseenForSwap, SWAP_SEEN_FAR_M).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

const read = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M01 = read("01-settings-frame-rate-quality-and.js"), M17 = read("17-trees-a-trunk-limbs-and.js");
const M24 = read("24-nearby-what-is-round-the.js"), M25 = read("25-one-physical-visual-shell-shared.js");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

function rule() {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 30000);
  camera.position.set(0, 1.7, 0); camera.lookAt(0, 1.7, -10); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const src = `${cut(M01, "var SWAP_SEEN = {", "window.kerbsideSwapRule")}\nreturn { unseenForSwap };`;
  const window = {};
  return { camera, ...new Function("THREE", "camera", "performance", "window", src)(THREE, camera, { now: () => 1e6 }, window) };
}

test("a house ahead is seen; one behind you or far to the side is not; one you stand in is", () => {
  const { unseenForSwap } = rule();
  assert.equal(unseenForSwap(-4, 0, -24, 4, 9, -16), false, "ahead");
  assert.equal(unseenForSwap(-4, 0, 16, 4, 9, 24), true, "behind");
  assert.equal(unseenForSwap(30, 0, 2, 38, 9, 10), true, "off to the side, behind the shoulder");
  assert.equal(unseenForSwap(-3, 0, -3, 3, 9, 3), false, "the camera inside it");
  // Just outside the edge of the view: still seen (the margin for a turn before the next look).
  assert.equal(unseenForSwap(12, 0, -14, 16, 9, -10), false);
});

test("shells, near trees and rooms swap only unseen or far", () => {
  const upd = cut(M25, "function updateHomeShells(x, z) {", "// ---- the windows of every house");
  assert.match(upd, /else if \(entryUnseen\(e\)\) \{ buildHomeShell\(e\); homeShellStats\.built_unseen \+= 1; \}/);
  assert.match(upd, /else if \(d > SWAP_SEEN_FAR_M\.shell\) \{ buildHomeShell\(e\); homeShellStats\.built_far \+= 1; \}/);
  assert.match(upd, /if \(d > HOME_SHELL_KEEP_M \|\| \(\(stale \|\| !wanted\.has\(e\)\) && unseen\)\) \{ removeHomeShell\(e\);/);
  assert.match(M17, /if \(d < SWAP_SEEN_FAR_M\.tree && !treeUnseen\(t, groundY\)\) continue;/);
  assert.match(M17, /!treeUnseen\(t, groundY\)\) continue;\n    saved\.group\.removeFromParent\(\);/);
  assert.match(M24, /const ahead = \(entry\) => \(typeof entryUnseen === "function" && entryUnseen\(entry\)\)\n      \|\| off\(entry\) > SWAP_SEEN_FAR_M\.rooms \|\| interiorHeld\(entry\);/);
  assert.match(M24, /if \(off\(entry\) < INTERIOR_ON_STOP\.drop_m \* 1\.6 && typeof entryUnseen === "function" && !entryUnseen\(entry\)\) continue;/);
});
