// The sun's path as a few key points and a curve through them (docs/sun-path.mjs), and the fine
// shadows' still map read as the sun is now between drawings (docs/fine-shadows.mjs warp, page
// module 02): smooth movement from frame to frame without running the equations each frame, and
// without a store that grows.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import SunCalc from "../docs/vendor/suncalc-1.9.0.mjs";
import { SUN_PATH, createSunPath } from "../docs/sun-path.mjs";
import { FINE } from "../docs/fine-shadows.mjs";

const LAT = 37.8, LON = -122.44;
const exact = (ms) => { const p = SunCalc.getPosition(new Date(ms), LAT, LON), c = Math.cos(p.altitude); return [-Math.sin(p.azimuth) * c, Math.sin(p.altitude), Math.cos(p.azimuth) * c]; };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;

test("between its key times the curve stays on the sun's own path, and the equations run only for the keys", () => {
  let calls = 0;
  const path = createSunPath((ms) => { calls += 1; return exact(ms); });
  const t0 = Date.UTC(2026, 5, 21, 17, 0, 0);   // a June morning in San Francisco
  let worst = 0, steps = 0;
  for (let ms = t0; ms < t0 + 2 * 3600 * 1000; ms += 5000) { worst = Math.max(worst, angle(path.at(ms), exact(ms))); steps += 1; }
  assert.ok(worst < 0.01, `off the path by ${worst} degrees`);
  // Two hours at one read every 5 s: 1,440 reads, about 30 key times.
  assert.ok(calls <= 2 * 3600 * 1000 / SUN_PATH.step_ms + 4, `${calls} solves for ${steps} reads`);
  assert.ok(path.stats.kept <= SUN_PATH.keys);
});

test("each frame moves the light a little, never a step", () => {
  const path = createSunPath(exact), t0 = Date.UTC(2026, 10, 30, 20, 0, 0);
  // The game's day: 72 real minutes to the day, 60 frames a second -> 20 game seconds a frame.
  let prev = path.at(t0), most = 0;
  for (let f = 1; f < 3600; f += 1) { const d = path.at(t0 + f * 20000); most = Math.max(most, angle(prev, d)); prev = d; }
  assert.ok(most < 0.1, `largest frame-to-frame turn ${most} degrees`);
  // A jump in time (a time set by hand) just starts again there.
  assert.ok(angle(path.at(t0 + 5 * 86400000), exact(t0 + 5 * 86400000)) < 0.01);
});

test("the environment reads the curve each frame; the still shadow map is drawn every few degrees and warped between", () => {
  const ENV = fs.readFileSync(new URL("../docs/environment-runtime.mjs", import.meta.url), "utf8");
  assert.match(ENV, /createSunPath\(\(ms\)=>solarState\(new Date\(ms\),lat,lon\)\.direction\)/);
  assert.match(ENV, /s=pathState\(date\)/);
  assert.doesNotMatch(ENV, /s=solarState\(date,lat,lon\)/, "the equations are not run four times a second");
  assert.ok(ENV.indexOf("if(lightMix.ready){") < ENV.indexOf("if(now-lastClock<250)return;"), "the light moves every frame");
  assert.ok(FINE.sun_deg >= 1 && FINE.sun_deg <= 4, "drawn again every few degrees");
  const FS = fs.readFileSync(new URL("../docs/fine-shadows.mjs", import.meta.url), "utf8");
  assert.match(FS, /U\.fineWarp\.value\.set\(d\.dot\(state\.R\) \/ \(2 \* F\.half_m\), d\.dot\(state\.Up\) \/ \(2 \* F\.half_m\), d\.dot\(state\.dir\) \/ \(F\.depth_m - 1\), 1\);/);
  assert.match(FS, /if \(state\.ready\) \{ warp\(dir\); drawMoving\(dir\); \}/);
  const M02 = fs.readFileSync(new URL("../src/smc/renderer/page/module/02-reconstructed-world-objects.js", import.meta.url), "utf8");
  assert.match(M02, /kbFuv = kbFp\.xy \+ kbFSW\.xy \* kbFtu; kbFzs = kbFz - kbFtu \* kbFSW\.z;/);
  assert.match(M02, /return min\(kbFSPcf\(kbFSMap, kbFuv, kbFzs, kbFSK\.y\), kbFSPcf\(kbFSMoving, kbFm\.xy, kbFm\.z - kbFSK\.w \* \(1\.0 \+ kbTan\), kbFSK\.y\)\);/);
});
