// How a wire fence stands (docs/fence-net.mjs, docs/202): bar on the net, even posts, no hole nothing maps.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NET, gapPosts, leftoverGaps, netFrame, postsAlong, stations, straightPieces } from "../docs/fence-net.mjs";

const module_ = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const hill = (x) => 3 * Math.sin(x / 6);

test("on a hill the top bar stays on the net's top the whole way", () => {
  const h = 2.4, { rails } = netFrame(0, 0, 40, 0, h, hill), top = rails.filter((r) => r[6] === NET.rail_d);
  const net = stations(0, 0, 40, 0);
  for (let i = 0; i + 1 < net.length; i += 1) for (const f of [0, 0.5, 1]) {
    const x = net[i][0] + (net[i + 1][0] - net[i][0]) * f, y = hill(net[i][0]) + (hill(net[i + 1][0]) - hill(net[i][0])) * f + h;
    const bar = top.find((r) => x >= r[0] - 1e-6 && x <= r[3] + 1e-6); assert.ok(bar, `no bar at ${x}`);
    assert.ok(Math.abs(bar[1] + (bar[4] - bar[1]) * (x - bar[0]) / (bar[3] - bar[0]) - y) < 0.02);
  }
});
test("on the flat one bar is enough", () => { assert.equal(straightPieces(stations(0, 0, 30, 0).map(([x, z]) => [x, 1, z])).length, 1); });
test("posts stand at even distances, one at each end, no bay too wide", () => {
  const p = postsAlong(0, 0, 10, 0), gaps = p.slice(1).map((q, i) => q[0] - p[i][0]);
  assert.ok(Math.max(...gaps) <= NET.bay_m + 1e-9 && Math.max(...gaps) - Math.min(...gaps) < 1e-9); assert.deepEqual([p[0][0], p.at(-1)[0]], [0, 10]);
});
test("a leftover hole between two runs is found once, with two posts as far from one side as from the other", () => {
  const holes = leftoverGaps([[0, 0, 10, 0], [13, 0, 20, 0]]); assert.equal(holes.filter((g) => g.m < 3.1).length, 1);
  const g = holes.find((q) => q.m < 3.1), [p, q] = gapPosts(g.a, g.b); assert.ok(Math.abs(Math.abs(p[0] - g.a[0]) - Math.abs(g.b[0] - q[0])) < 1e-9 && Math.abs(p[0] - g.a[0]) > 0.5);
});
test("a gate, a joined corner and an end at a wall are no holes; an end short of a wall is", () => {
  const lines = [[0, 0, 10, 0], [13, 0, 20, 0], [20, 0, 20, 9]], walls = (x, z) => x < -0.05 || z > 9.05;
  assert.deepEqual(leftoverGaps(lines, { openAt: (x) => x > 11 && x < 12, wallAt: walls }), []);
  const short = leftoverGaps([[2, 0, 30, 0]], { wallAt: (x) => x < 0 || x > 30.02 }); assert.equal(short.length, 1); assert.equal(short[0].to, "wall");
});
test("an open side wider than two bays is left open", () => { assert.deepEqual(leftoverGaps([[0, 0, 10, 0], [16.5, 0, 26, 0]], { wallAt: (x) => x < -0.1 || x > 26.1 }), []); });
test("the page gives every net its bars and closes the holes after the ends", () => {
  const a = module_("18-inside-the-parks-playgrounds-dog.js"), b = module_("17-trees-a-trunk-limbs-and.js");
  assert.ok(a.indexOf("closeFenceEnds()") < a.indexOf("fillFenceGaps()") && a.indexOf("fillFenceGaps()") < a.indexOf("emitNetHardware()"));
  assert.ok(b.includes("window.kerbsideFenceOpenings") && b.includes('net: kind === "chainlink"'));
});
