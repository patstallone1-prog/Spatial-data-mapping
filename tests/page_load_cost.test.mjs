// Two costs of the page's load found 2026-12-23, half of it between them: held here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");

test("the walks' squares are not built again and again while the walks are being laid", () => {
  const src = page("02-reconstructed-world-objects.js");
  const soon = src.slice(src.indexOf("  const REST = "), src.indexOf("  g.forget = "));
  const g = { timer: 0, builds: 0 };
  let clock = 0; const waits = [];
  g.build = () => { g.builds += 1; clock += 900; };          // (a slow build of a whole city's walks)
  new Function("g", "performance", "setTimeout", soon)(g, { now: () => clock }, (run, ms) => { waits.push(ms); g.run = run; return 1; });
  g.soon(); g.soon(); g.run();
  g.soon(); g.soon(); g.run();
  assert.equal(g.builds, 2);
  assert.equal(waits[0], 400, "the first walks are soon squared");
  assert.ok(waits[1] >= 8000, "after a slow build the next waits much longer than it took");
});

test("the laid dividers are asked after without throwing before they exist", () => {
  const src = page("15-interchanges-every-deck-s-height.js");
  const fn = src.slice(src.indexOf("function kbLaidDividerShapes()"), src.indexOf("//: The island shape built at (x, z)"));
  assert.ok(!/\bcatch\b/.test(fn), "a thrown error for every point of paint was a quarter of the load");
  const run = new Function("SURVEYED_ISLANDS", "rings", `var kbLaidDividers = null; ${fn}
    const early = kbLaidDividerShapes(); const KB_ISLAND_RINGS_LAID = rings; var kbRingsListed = true; return [early, kbLaidDividerShapes()];`);
  const [early, late] = run([], [[[0, 0], [4, 0], [4, 2]]]);
  assert.deepEqual(early, []);
  assert.equal(late.length, 1);
  assert.equal(late[0].x1, 4);
});
