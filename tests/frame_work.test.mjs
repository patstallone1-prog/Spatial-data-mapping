// A frame's jobs, timed, and their turns (docs/frame-work.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFrameWork, FRAME_WORK } from "../docs/frame-work.mjs";

function clocked() { const c = { t: 1000 }; return { c, fw: createFrameWork({ now: () => c.t }) }; }

test("a late frame names the job that held it", () => {
  const { c, fw } = clocked();
  fw.begin(); c.t += 2; fw.mark("sky"); c.t += 180; fw.mark("a street put in"); c.t += 5; fw.mark("the picture");
  c.t += 10; fw.begin();
  const [s] = fw.stops();
  assert.equal(s.ms, 197);
  assert.deepEqual(s.jobs[0], ["a street put in", 180]);
  assert.equal(s.outside, 10);
  assert.equal(fw.summary().by["a street put in"].stops, 1);
});

test("time outside the jobs is said to be so, and the browser's own account of it is taken", () => {
  const { c, fw } = clocked();
  fw.begin(); c.t += 3; fw.mark("sky"); c.t += 400; fw.begin();
  assert.equal(fw.summary().by["outside the frame's jobs"].worst, 403);
  fw.explain([{ startTime: 1050, duration: 300, scripts: [{ duration: 280, sourceFunctionName: "parseTile", sourceCharPosition: 12 }, { duration: 1 }] }]);
  assert.deepEqual(Object.keys(fw.summary().by), ["script: parseTile @12"]);
});

test("a rest is not a stop", () => {
  const { c, fw } = clocked();
  fw.begin(); fw.rest(); c.t += 9000; fw.begin(); c.t += 250; fw.begin(true); c.t += 16; fw.begin();
  assert.equal(fw.stops().length, 0);
});

test("jobs that used to fall on the same frame take turns", () => {
  const { c, fw } = clocked();
  const every = { a: 20, b: 20, c: 30, d: 60 }, had = { a: [], b: [], c: [], d: [] };
  for (let f = 0; f < 600; f += 1) {
    c.t += 16; fw.begin();
    let n = 0;
    for (const k of Object.keys(every)) if (fw.due(k, every[k])) { had[k].push(f); n += 1; }
    assert.ok(n <= 1, `frame ${f} has ${n}`);
  }
  for (const k of Object.keys(every)) {
    assert.ok(had[k].length >= 600 / every[k] * 0.85, `${k}: ${had[k].length}`);
    for (let i = 1; i < had[k].length; i += 1) assert.ok(had[k][i] - had[k][i - 1] >= every[k]);
  }
});

test("a turn waits for a frame with time in it, but not for ever", () => {
  const { c, fw } = clocked();
  fw.begin(); assert.ok(fw.due("map", 10));
  let waited = 0;
  for (let f = 1; f <= 40; f += 1) {
    c.t += 30; fw.begin(); c.t += FRAME_WORK.budget_ms + 5;     // every frame is full
    if (fw.due("map", 10)) { waited = f; break; }
  }
  assert.equal(waited, 20);
});

test("the page's frame loop is watched, and takes turns", () => {
  const loop = readFileSync(new URL("../src/smc/renderer/page/module/27-detail-by-zoom-the-city.js", import.meta.url), "utf8");
  const animate = loop.slice(loop.indexOf("function animate(now)"), loop.indexOf("PREUPLOAD_BYTES_PER_FRAME"));
  assert.ok((animate.match(/FRAME_JOBS\.mark\(/g) || []).length >= 14);
  assert.ok(!/frameCount\s*%\s*(20|30|60)\s*===\s*0/.test(animate.replace(/if \(META[^\n]*/g, "")), "no job goes by the frame's number");
});
