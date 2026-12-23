// The route search keeps its places in flat arrays and each corner's cost on its street (people.mjs
// Streets.search, turnCost): the ways it finds cost what a plain search over (from, at) pairs finds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { LATER, Streets, setLaneIslands } from "../docs/city/people.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function streets(N = 11, step = 90) {
  const jit = Array.from({ length: (N + 1) ** 2 }, () => [(rnd() - 0.5) * 14, (rnd() - 0.5) * 14]);
  const at = (i, j) => { const q = jit[i * (N + 1) + j]; return [i * step + q[0], j * step + q[1]]; }, ways = [];
  for (let i = 0; i <= N; i += 1) {
    ways.push({ kind: "street", pts: Array.from({ length: N + 1 }, (_, j) => at(i, j)), lanes: i % 6 ? 2 : 4, oneway: i % 5 === 2 ? 1 : 0, id: `v${i}`, name: `${i} Avenue` });
    ways.push({ kind: "street", pts: Array.from({ length: N + 1 }, (_, j) => at(j, i)), lanes: 2, oneway: i % 7 === 3 ? 1 : 0, id: `h${i}`, name: `${i} Street` });
  }
  const s = new Streets(ways);
  s.setPreferences(R.traffic);
  return s;
}
//: The least cost from a to b, by the plainest search there is.
function plain(s, a, b) {
  const best = new Map([["-1>" + a, 0]]), todo = [[0, -1, a]];
  while (todo.length) {
    let k = 0;
    for (let i = 1; i < todo.length; i += 1) if (todo[i][0] < todo[k][0]) k = i;
    const [[c, p, n]] = todo.splice(k, 1);
    if (n === b) return c;
    if (c > best.get(`${p}>${n}`)) continue;
    for (const e of s.edges[n]) {
      if (!e.drive) continue;
      const to = c + s.driveCost(e) + s.islandCost(e, n) + s.turnCost(p < 0 ? null : p, n, e.to), key = `${n}>${e.to}`;
      if (to < (best.get(key) ?? Infinity)) { best.set(key, to); todo.push([to, n, e.to]); }
    }
  }
  return null;
}
const costOf = (s, ids) => ids.slice(1).reduce((sum, to, i) => {
  const e = s.edges[ids[i]].find((x) => x.to === to);
  return sum + s.driveCost(e) + s.islandCost(e, ids[i]) + s.turnCost(i ? ids[i - 1] : null, ids[i], to);
}, 0);

test("the ways found cost what a plain search finds, with islands in the lane and turns banned", () => {
  setLaneIslands(Array.from({ length: 40 }, () => { const x = rnd() * 990, z = Math.round(rnd() * 11) * 90, w = 8 + rnd() * 30; return [[x, z - 4], [x + w, z - 4], [x + w, z + 4], [x, z + 4]]; }));
  const s = streets(), n = s.nodes.length, ban = new Set();
  for (let k = 0; k < n; k += 5) if (s.edges[k].length > 2) ban.add(`${s.edges[k][0].to}>${k}>${s.edges[k][1].to}`);
  s.turnBan = ban;
  let found = 0;
  for (let k = 0; k < 40; k += 1) {
    const a = Math.floor(rnd() * n), b = Math.floor(rnd() * n), r = s.search(a, b, "drive"), want = plain(s, a, b);
    if (!r) { assert.equal(want, null); continue; }
    found += 1;
    assert.ok(Math.abs(costOf(s, r.ids) - want) < 1e-6, `${a} -> ${b}: ${costOf(s, r.ids)} for ${want}`);
  }
  assert.ok(found > 30);
  setLaneIslands(null);
});

test("a turn banned after its cost was kept is not made", () => {
  const s = streets(6), route = s.search(0, s.nodes.length - 1, "drive"), k = route.ids.findIndex((id, i) => i > 0 && i + 1 < route.ids.length && s.edges[id].length > 2);
  const turn = `${route.ids[k - 1]}>${route.ids[k]}>${route.ids[k + 1]}`;
  s.turnBan = new Set([turn]); s.routes = new Map();
  const next = s.search(0, s.nodes.length - 1, "drive");
  assert.ok(!next.ids.some((id, i) => i > 0 && `${next.ids[i - 1]}>${id}>${next.ids[i + 1]}` === turn));
});

test("a way looked for over several frames is the one found in one, and another waits its turn", () => {
  const s = streets(), n = s.nodes.length, whole = s.search(0, n - 1, "drive");
  s.routes = new Map();
  let asked = 0, got = LATER;
  // (A moment already past: it does its 64 places and stops.)
  while (got === LATER) { asked += 1; got = s.within(1e-9, () => s.search(0, n - 1, "drive")); if (asked === 1) assert.equal(s.within(1e-9, () => s.search(3, n - 5, "drive")), LATER); assert.ok(asked < 1000); }
  assert.ok(asked > 1, "it took more than one");
  assert.deepEqual(got.ids, whole.ids);
  assert.equal(s.until, null);
});

test("a way from the node behind is kept like any other", () => {
  const s = streets(6), a = 8, from = s.edges[a].find((e) => e.drive).to, one = s.search(a, s.nodes.length - 1, "drive", { from });
  assert.equal(s.search(a, s.nodes.length - 1, "drive", { from }), one);
  assert.notEqual(s.search(a, s.nodes.length - 1, "drive"), undefined);
});
