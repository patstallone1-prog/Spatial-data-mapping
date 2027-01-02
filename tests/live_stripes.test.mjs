// Nobody crosses a street where no stripes are painted (docs/226): the paint as it is in Unreal's map,
// the ways worked out by it, and the living city walking them.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

import { loadCity } from "../server/city/http.mjs";
import { BlockWalks, readWalks } from "../server/live/block-walks.mjs";
import { CROWD, SidewalkCrowd } from "../server/live/crowd.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { GROUND_DIR, readGround } from "../server/live/ground.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { LOOK, readStripes, stripesOf } from "../server/live/stripes.mjs";

// A street 10 m wide along x at z 100..110, a block north of it and one south. Stripes over it at x 200..204, a pad at each of their
// ends, and a driveway let into the north block at x 50..54.
const N = 1000, bits = Buffer.alloc((N * N) / 8), put = (x, z) => { const k = Math.floor(z * 4) * N + Math.floor(x * 4); bits[k >> 3] |= 1 << (k & 7); };
for (let x = 200.1; x < 204; x += 0.25) for (let z = 100.6; z < 109.5; z += 0.25) put(x, z);
const STRIPES = stripesOf({ square_m: 250, cell_m: 0.25, n: N, colors: { stripes: { "#ffffff": "white", "#ffd937": "yellow" }, pads: ["#d9ac26"] }, squares: { "0:0": { "#ffd937": bits.toString("base64") } } });
const lane = Buffer.alloc((500 * 500) / 8); for (let x = 50.1; x < 54; x += 0.5) for (let z = 90.1; z < 100; z += 0.5) { const k = Math.floor(z * 2) * 500 + Math.floor(x * 2); lane[k >> 3] |= 1 << (k & 7); }
const onRoad = (x, z) => (x < 0 || z < 0 || x >= 250 || z >= 250 ? null : (z >= 100 && z < 110) || (x >= 50 && x < 54 && z >= 90 && z < 100));
const cm = (xz) => xz.map((v) => v * 100), line = (z, side) => ({ xz: cm([5, z, 202, z, 245, z]), a: [80, 80, 80], b: [80, 80, 80], in: side, closed: 0 });
const walks = (ties) => new BlockWalks({ r: 0.5, lanes: { "0:0": lane.toString("base64") }, rings: [line(98, -1), line(112, 1)], ties }, { stripes: STRIPES, onRoad });
const TIE = { xz: cm([202, 99, 202, 111]), from: [0, 1], to: [1, 1], over: "yellow" };
const way = (...pts) => { const s = [0]; for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, s, length: s.at(-1), crossings: [] }; };

test("stripes are seen a few feet to the side, and no further; where nobody has drawn the ground nothing is said", () => {
  assert.equal(STRIPES.at(202, 105), "#ffd937"); assert.equal(STRIPES.at(190, 105), ""); assert.equal(STRIPES.at(900, 105), null);
  assert.equal(STRIPES.near(199.3, 105), true, "two feet off the paint"); assert.equal(STRIPES.near(197.5, 105), false, "eight feet off it");
  assert.equal(STRIPES.near(202, 98), false, "the pad by the crossing is not its stripes"); assert.equal(STRIPES.near(900, 105), null);
});

test("over the street in the middle of the block: sent along to the stripes, over them, and back", () => {
  const W = walks([TIE]), to = way([100, 90], [100, 98], [100, 112], [100, 120]), out = W.mend(to, { k: 0.5 });
  assert.ok(W.bare(to.pts) > 9, "ten metres of street with nothing under them");
  assert.ok(W.bare(out.pts) <= LOOK.bare_m, `${W.bare(out.pts)} m without stripes`);
  assert.deepEqual([out.pts[0], out.pts.at(-1)], [[100, 90], [100, 120]], "from the same door to the same door");
  assert.ok(out.length > 210 && out.length < 245, `${out.length} m`);
  assert.equal(out.crossings.length, 1); const c = out.crossings[0];
  assert.equal(c.striped, "yellow"); assert.ok(Math.abs(c.s1 - c.s0 - 10.6) < 0.5, `waited at on the sidewalk, and over in one go: ${c.s1 - c.s0}`);
  for (let i = 1; i < out.s.length; i += 1) assert.ok(out.s[i] > out.s[i - 1]);
});

test("a way with stripes under it stays as it was, and so does one along the sidewalk over a driveway", () => {
  const W = walks([TIE]), over = way([202.5, 90], [202.5, 120]), along = way([20, 97], [90, 97]);
  assert.equal(W.mend(over), over); assert.equal(W.street(52, 97), false); assert.equal(onRoad(52, 97), true);
  assert.equal(W.mend(along), along);
});

test("the mouth of a driveway on the new way is looked into before it is walked over", () => {
  const out = walks([TIE]).mend(way([20, 90], [20, 98], [20, 112], [20, 120]));
  const mouth = out.crossings.find((c) => c.lane);
  assert.ok(mouth && mouth.s1 - mouth.s0 > 4 && mouth.s1 - mouth.s0 < 7 && !mouth.signal, JSON.stringify(out.crossings));
});

test("a car parked over the street from the way's beginning: its driver goes round by the stripes too", () => {
  const W = walks([TIE]), to = way([100, 112], [100, 118]), car = { x: 100, z: 101.2 };
  assert.equal(W.mend(to), to);
  const out = W.mend(to, { k: 0.5, from: car, to: { x: 100, z: 118 } });
  assert.notEqual(out, to); assert.deepEqual(out.pts[0], [100, 101.2]); assert.ok(W.bare(out.pts) <= LOOK.bare_m && out.length > 200);
  const near = way([100, 98], [90, 98]); assert.equal(W.mend(near, { from: car, to: null }), near, "one parked on this side walks off as ever");
  const corner = way([100, 98]); assert.ok(W.mend(corner, { from: { x: 100, z: 98 }, to: { x: 100, z: 113 } }).length > 200, "the door just over the street");
});

test("no stripes lead there: they do not go", () => {
  const out = walks([]).mend(way([100, 90], [100, 98], [100, 112], [100, 120]));
  assert.equal(out.nowhere, true);
});

// ---- the city as it is -----------------------------------------------------------------------------
const { R, canon } = loadCity(), ground = readGround(GROUND_DIR, frameOf(canon.projection)), stripes = readStripes();

test("the paint in Unreal: white crossings and yellow ones, the pads another yellow that is not among them", () => {
  assert.equal(stripes.squares, 41); assert.deepEqual(Object.values(stripes.colors.stripes).sort(), ["white", "yellow"]);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), yellow = rgb(Object.entries(stripes.colors.stripes).find(([, n]) => n === "yellow")[0]);
  for (const pad of stripes.colors.pads) assert.ok(Math.hypot(...rgb(pad).map((v, i) => v - yellow[i])) > 45, `${pad} is too near the stripes' yellow`);
});

test("every way worked out between two blocks is over stripes, wherever on the sidewalk one keeps", () => {
  const W = readWalks(undefined, { stripes, onRoad: ground.onRoad });
  assert.ok(W.ties.filter((t) => t.over).length > 400);
  const rings = W.rings.filter((r) => r.nodes.length), at = (i) => { const r = rings[(i * 37) % rings.length], k = (i * 11) % r.p.length; return { ring: r.id, s: r.s[k] }; };
  let found = 0;
  for (let i = 0; i < 1500; i += 1) {
    const legs = W.legs(at(i), at(i * 3 + 1));
    if (!legs) continue;
    found += 1;
    const { pts } = W.path(legs, (i % 5) / 4), bare = W.bare(pts);
    assert.ok(bare <= LOOK.bare_m, `${bare} m of street without stripes from ${pts[0]} to ${pts.at(-1)}`);
  }
  assert.ok(found > 400, `${found} ways`);
});

test("a car at the kerb stands on no stripes: not with its end, not with its corner; a hand's breadth of them is let go", () => {
  const at = (x) => STRIPES.under(x, 109, 1, 0, 2.2, 1.8); assert.equal(at(202), true); assert.equal(at(198.3), true, "its nose on them"); assert.equal(at(197.4), false, "before them"); assert.equal(at(206.6), false, "behind them"); assert.equal(STRIPES.under(900, 109, 1, 0, 2.2, 1.8), false);
});

test("the living city: everybody's way on foot round Chestnut and Fillmore is over stripes", () => {
  const cachePath = join(mkdtempSync(join(tmpdir(), "kerbside-stripes-")), "district.json"), T0 = Date.UTC(2026, 11, 17, 19, 0);
  let ms = T0;
  const city = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath, area: [37.7990, -122.4392, 37.8026, -122.4334], ground }), now: () => ms, ground });
  for (let i = 0; i < 30; i += 1, ms += 100) city.step(ms);
  const W = city.city.striped, ways = [...new Set(city.people.map(({ pos }) => pos.walk?.pave).filter(Boolean))];
  assert.ok(ways.length > 20, `${ways.length} ways`); assert.ok(W.stats.changed > 10, JSON.stringify(W.stats));
  // (Eight of 343 parked on a crossing as it is painted, one of them in every picture of the corner of Chestnut and Fillmore, 2 January 2027.)
  const Z = readStripes(), parked = city.vehicles.filter((v) => v.parked && !v.inStall), on = parked.filter((v) => Z.under(v.x, v.z, -Math.sin(v.yaw), -Math.cos(v.yaw), 1.9, 1.6));
  assert.ok(parked.length > 40, `${parked.length} parked`); assert.deepEqual(on.map((v) => v.id), []);
  for (const pave of ways) assert.ok(W.bare(pave.pts) <= LOOK.bare_m, `${W.bare(pave.pts)} m from ${pave.pts[0]} to ${pave.pts.at(-1)}`);
});

test("the built city's blocks hang together: islands and corners join their crossings, and the shop across the street is no walk round the town", () => {
  const W = readWalks(undefined, { stripes: readStripes(), onRoad: () => false });
  const tie = W.ties.length, doc = JSON.parse(gunzipSync(readFileSync(new URL("../server/live/block-walks.json.gz", import.meta.url))).toString());
  assert.ok(doc.islands.length > 20 && tie >= doc.ties.length + doc.islands.length, `${tie} ways over, ${doc.ties.length} crossings and ${doc.islands.length} islands`);
  const a = W.on([-1486, -328], 9), b = W.on([-1512, -341], 9), m = W.path(W.legs(a, b), 0.5).pts.reduce((d, q, i, P) => d + (i ? Math.hypot(q[0] - P[i - 1][0], q[1] - P[i - 1][1]) : 0), 0);
  assert.ok(m < 130, `${m.toFixed(0)} m from 2027 Chestnut to the other side`);
});

test("a sidewalk takes so many: a walk that would begin in a full piece is not begun, one on the other side is", () => {
  const W = walks([TIE]), C = new SidewalkCrowd(W), here = (n, z) => Array.from({ length: n }, (_, i) => ({ pos: { x: 100 + i * 0.1, z } }));
  C.count(here(CROWD.most, 98), 5000);
  assert.equal(C.full(way([101, 98], [60, 98]), 0), true);
  assert.equal(C.full(way([101, 112], [60, 112]), 0), false, "the other side has room");
  C.count(here(CROWD.most - 1, 98), 9000);
  assert.equal(C.full(way([101, 98], [110, 98]), 0), false); assert.equal(C.full(way([101, 98], [110, 98]), 0), true, "the last place was taken by the one before");
});

test("a door in a court behind the house: gone in at the front, and out of it there, not seen walking through the rooms", () => {
  const W = walks([TIE]), P = way([0, 98], [60, 98], [60, 80]);
  assert.deepEqual(W.outside(P), { from: 0, to: P.length });
  W.inWall = (x, z) => x > 50 && z < 94 && z > 82;
  const q = W.outside(P); assert.ok(q.from === 0 && Math.abs(q.to - 64) < 1, JSON.stringify(q));
  const back = W.outside(way([60, 80], [60, 98], [0, 98])); assert.ok(Math.abs(back.from - 14) < 1 && back.to === 78);
});
