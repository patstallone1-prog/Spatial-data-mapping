import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DrawnNav } from "../docs/city/drawn-nav.mjs";
import { asDrawn } from "../server/live/district.mjs";
import { packGround, readGround, sampleGround } from "../server/live/ground.mjs";

// A street 10 m wide along x, its middle at z = 20: a driveway at x 30..34 on the south side and a red
// kerb at x 50..56 on the north.
const FRAME = { mid_lon: -122.4, mid_lat: 37.8 };
const onRoad = (x, z) => Math.abs(z - 20) < 5;
const kerbAt = (x, z, reach) => { const s = z < 20 ? -1 : 1, k = { x, z: 20 + 5 * s, nx: 0, nz: s }; return Math.abs(k.z - z) < reach ? k : null; };
const parking = (x, z) => (z > 20 && x > 30 && x < 34 ? "driveway" : z < 20 && x > 50 && x < 56 ? "red kerb" : null);
const file = join(mkdtempSync(join(tmpdir(), "kerbside-ground-")), "g.json.gz");
writeFileSync(file, packGround(sampleGround({ box: [0, 0, 100, 40], onRoad, kerbAt, parking, stalls: [{ id: "a:0", x: 5, z: 5, yaw: 0 }, { id: "b:0", x: 500, z: 5, yaw: 0 }] }), { frame: FRAME }));

test("the ground read back is the ground that was drawn", () => {
  const g = readGround(file, FRAME);
  assert.equal(g.onRoad(50, 20), true); assert.equal(g.onRoad(50, 30), false);
  assert.equal(g.onRoad(150, 20), null, "past what was drawn: not known, not no");
  const k = g.kerbAt(40.2, 23, 1, 0);
  assert.ok(Math.abs(k.x - 40.2) < 0.02 && Math.abs(k.z - 25) < 0.02 && k.nz > 0.999, JSON.stringify(k));
  assert.equal(g.kerbAt(40, 23, 0, 1), null, "a kerb running the other way is not this street's");
  assert.equal(g.kerbAt(40, 38), null, "none within reach");
  assert.deepEqual(g.stalls.map((q) => q.id), ["a:0"]);
});

test("a car may not stand across a driveway or on red, and may between them", () => {
  const g = readGround(file, FRAME);
  assert.equal(g.kerbParking(28.5, 25, 1, 0, 2.4), "driveway");
  assert.equal(g.kerbParking(26, 25, 1, 0, 2.4), null);
  assert.equal(g.kerbParking(53, 15, -1, 0, 2.4), "red kerb");
  assert.equal(g.kerbParking(53, 25, 1, 0, 2.4), null, "the red is the other side's");
});

test("the lanes as painted come back as the navigation map's makings, and a street as wide as it is drawn", () => {
  const drawn = { ways: [{ id: 7, pts: [[0, 20], [100, 20]], profile: { oneway: false, total: 2, forward: 1, backward: 1, road: 10, left: 5, right: -5 }, oneway: 0 }, { id: 8, pts: [[900, 0], [950, 0]], profile: { road: 9 } }],
    lines: [{ kind: "marking:centre", xz: new Float32Array([5, 20.2, 95, 20.2]) }], bikeBands: [], bars: [{ x: 90, z: 22, ax: 90, az: 20.2, bx: 90, bz: 24.5 }], crossings: [],
    islands: [[[40, 19.8], [44, 19.8], [44, 20.2]]], streets: [{ id: 7, lanes: 2, halves: [5, 5], lane_blocks: null, parking_sides: null }, { id: 8, halves: [4, 4] }],
    walkAt: (x, z) => z > 25 && z < 28, junctionAt: (x) => x > 95 };
  const path = join(mkdtempSync(join(tmpdir(), "kerbside-ground-")), "d.json.gz");
  writeFileSync(path, packGround(sampleGround({ box: [0, 0, 100, 40], onRoad, kerbAt, parking, drawn }), { frame: FRAME }));
  const g = readGround(path, FRAME), nav = new DrawnNav(g.drawn);
  assert.deepEqual(g.drawn.ways.map((w) => w.id), [7], "the one in the box");
  assert.equal(nav.stats.lineSegs, 1); assert.equal(nav.stats.bars, 1); assert.equal(g.islands.length, 1);
  assert.equal(g.drawn.walkAt(50, 26), true); assert.equal(g.drawn.walkAt(50, 20), false); assert.equal(g.drawn.junctionAt(97, 20), true); assert.equal(g.drawn.junctionAt(50, 20), false);
  const lane = nav.segment(0, 20, 100, 20, { lanes: 1, twoWay: true });
  assert.ok(lane && lane.lanes[0] > 1.5 && lane.lanes[0] < 3.6, JSON.stringify(lane));
  const [w, other] = asDrawn([{ kind: "street", id: 7, pts: [[0, 20], [100, 20]], lanes: 4 }, { kind: "street", id: 9, pts: [[0, 0], [1, 1]], lanes: 1 }], g);
  assert.deepEqual([w.halves, w.lanes, other.lanes, other.halves], [[5, 5], 2, 1, undefined]);
  assert.equal(readGround(file, FRAME).drawn, null, "none saved, none given");
});

test("ground made for another frame is not used, and none is no error", () => {
  assert.equal(readGround(file, { mid_lon: -122.5, mid_lat: 37.8 }), null);
  assert.equal(readGround(join(tmpdir(), "nothing-here.json.gz")), null);
});
