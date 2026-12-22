import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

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

test("ground made for another frame is not used, and none is no error", () => {
  assert.equal(readGround(file, { mid_lon: -122.5, mid_lat: 37.8 }), null);
  assert.equal(readGround(join(tmpdir(), "nothing-here.json.gz")), null);
});
