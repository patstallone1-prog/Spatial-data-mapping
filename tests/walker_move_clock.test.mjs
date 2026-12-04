// A move the walker plays once ends on its clip's own clock, not the wall's (module 22
// walkerMoveEndsAt). The mixer steps at most 0.1 s a frame (module 26 stepAvatar), so on slow
// frames the clip runs behind the wall: a punch timed by the wall was faded out, and its fist
// looked for and given up on, before the fist was out (12-04: "you dont really see the impact").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/smc/renderer/page/module/22-explore-the-view-without-the.js", import.meta.url), "utf8");
const body = src.match(/function walkerMoveEndsAt\(m, now\) \{[\s\S]*?\n\}/)[0];
const walkerMoveEndsAt = new Function(`${body}; return walkerMoveEndsAt;`)();
const move = (over) => ({ once: true, stopped: false, end: 1000 + 600, cap: 1000 + 600 * 4 + 1000, stop: 0.6, action: { time: 0, timeScale: 1 }, ...over });

test("a move played once runs to the end of its clip, however slow the frames", () => {
  // 0.7 s of wall time gone, the clip only 0.35 s in (10 fps, steps capped at 0.1 s): not over.
  const m = move({ action: { time: 0.35, timeScale: 1 } });
  assert.ok(walkerMoveEndsAt(m, 1700) > 1700 + 200, "still 0.25 s of clip to play");
  assert.equal(walkerMoveEndsAt(move({ action: { time: 0.6, timeScale: 1 } }), 1650), 1650, "at its end");
  // Slowed for the moment of impact (holdMove): its end moves out with it.
  assert.ok(walkerMoveEndsAt(move({ action: { time: 0.3, timeScale: 0.25 } }), 1300) >= 1300 + 1199);
});

test("a loop, or a move let go, ends when it is told to; a clip that stops being stepped is let go", () => {
  assert.equal(walkerMoveEndsAt(move({ once: false, end: Infinity }), 5000), Infinity);
  assert.equal(walkerMoveEndsAt(move({ stopped: true, end: 1200 }), 1300), 1200);
  assert.equal(walkerMoveEndsAt(move({ action: { time: 0.1, timeScale: 1 } }), 9000), 9000, "past its cap");
});

test("the punch is watched on the take's clock, and its act kept while its take still plays", () => {
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /clock = P\.move \? ctx\.moveClock\?\.\(P\.move\) : null;\s*const s = clock \?\? wall;/);
  assert.match(view, /if \(t >= 1 && !\(pose\.punch && !pose\.punch\.done && pose\.punch\.t0 !== null && ctx\.moveClock\?\.\(pose\.punch\.move\) != null\)\) pose\.kind = null;/);
  assert.match(src, /once: !loop, stop: Math\.min\(a\.getClip\(\)\.duration, length \?\? Infinity\)/);
});
