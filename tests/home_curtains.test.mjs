// The curtains in Unreal hang as they do on the page (tools/interiors/home_curtains.mjs, docs/curtains.mjs).
import assert from "node:assert/strict";
import test from "node:test";

import { CLOTHS, curtainOf, lengths } from "../docs/curtains.mjs";
import { hangsOf, NUMBERS, ROD, unitName, unitOf } from "../tools/interiors/home_curtains.mjs";

const house = (windows) => ({ id: "osm-262746395", envelope: { windows } });
const south = { id: "w", edge: 0, a: [0, 0], b: [6, 0], normal: [0, -1], u: 1, v: 0.9, w: 1.4, h: 1.5 };

test("two lengths and a rod a window, just inside the wall, as wide as the page's", () => {
  const all = hangsOf(house([south])), c = curtainOf("osm-262746395", 1.4, 1.5, "w"), want = lengths(1.4, c.open);
  assert.equal(all.length, 3);
  assert.ok(all.every((q) => q.length === NUMBERS));
  const [a, b] = all.slice(0, 2).map((q) => [q[0] - q[4] / 2, q[0] + q[4] / 2]).sort((p, q) => p[0] - q[0]), page = want.map((q) => q.map((v) => (1 + v) * 100));
  for (const [got, exact] of [[a, page[0]], [b, page[1]]]) for (const k of [0, 1]) assert.ok(Math.abs(got[k] - exact[k]) < 0.3, `${got} ${exact}`);
  for (const q of all) assert.ok(q[1] < -15 && q[1] > -30); // north of the wall's face is inside: y is south
  assert.ok(Math.abs(all[0][2] - 94.5) < 0.01); // a hand's breadth of glass stays free at the foot
  assert.equal(all[2][7], ROD);
});
test("before a room nobody can get to they are drawn", () => {
  const [p, q] = hangsOf(house([{ ...south, shut: true }])), edge = [p, q].map((k) => [k[0] - k[4] / 2, k[0] + k[4] / 2]).sort((a, b) => a[0] - b[0]);
  assert.ok(edge[0][1] >= edge[1][0]);
});
test("a shared length is a meter each way, and its cloth looks into the room", () => {
  for (let i = 0; i < ROD; i += 1) {
    const u = unitOf(i), of = (k) => u.pos.filter((_, j) => j % 3 === k), size = [0, 1, 2].map((k) => Math.max(...of(k)) - Math.min(...of(k)));
    assert.ok(size[0] > 0.97 && size[0] < 1.1 && Math.abs(size[1] - 1) < 1e-6 && size[2] > 0.8 && size[2] <= 1.001, unitName(i));
    assert.equal(u.nor.length, u.pos.length);
    assert.ok(u.nor.filter((_, j) => j % 3 === 2).reduce((t, v) => t + v, 0) > 0);
    assert.ok(u.idx.length / 3 < 700);
  }
  assert.equal(new Set(Array.from({ length: ROD + 1 }, (_, i) => unitName(i))).size, ROD + 1);
  assert.ok(CLOTHS.length === 15);
});
