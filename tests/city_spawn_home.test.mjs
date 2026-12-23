// Where you start in the city: right outside your home (the owner, 2026-12-22; docs/151).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LIMITS, position } from "../server/city/guard.mjs";
import { OUTSIDE_M, outsideDoor } from "../docs/city/homes-panels.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the spot is outside the door, on the street side, your back to it", () => {
  // A door on a front at z = 0, the way in +z.
  const at = outsideDoor({ x: 3, z: 0, nx: 0, nz: 1 });
  assert.deepEqual([at.x, at.z], [3, -OUTSIDE_M]);
  assert.ok(Math.abs(Math.sin(at.yaw)) < 1e-9 && Math.cos(at.yaw) < 0, "facing -z, away from the house");
  assert.equal(outsideDoor({ x: 1, z: 1 }), null);
  assert.equal(outsideDoor(null), null);
});

test("in City mode the home comes before a chosen spawn point; in Explore after it", () => {
  const src = read("src/smc/renderer/page/module/28-the-headset.js"), a = src.indexOf("function startSpawn()"), body = src.slice(a, src.indexOf("\n}\n", a) + 3);
  const ask = (cityLock, spawn, home, holds = true) => new Function("cityLock", "readSpawn", "readHomeSpawn", "xy", "cityAreaHolds", `${body}; return startSpawn();`)(cityLock, () => spawn, () => home, () => [0, 0], () => holds);
  assert.equal(ask({}, "chosen", { lon: 1, lat: 1, h: 1 }).h, 1);
  assert.equal(ask(null, "chosen", { lon: 1, lat: 1 }), "chosen");
  assert.equal(ask({}, "chosen", null), "chosen");
  assert.equal(ask({}, "chosen", { lon: 1, lat: 1 }, false), "chosen", "a home outside the area");
});

test("killed, arrested or newly housed, you are put there too", () => {
  const v = read("docs/city/view.mjs");
  assert.match(v.slice(v.indexOf("async function deathMoment")).slice(0, 500), /standAtHome\(\)/);
  assert.match(v.slice(v.indexOf("    homeAt: () => {")).slice(0, 200), /homeSpot\(\)/);
  assert.match(read("docs/city/homes-panels.mjs"), /standAtHome\?\.\(\)/);
});

test("the server lets you be outside your home at once when it sent you there, and nowhere else", () => {
  const canon = { inBounds: () => true, lonLat: () => [0, 0], county: "x" }, srv = { pos: { a: { x: 0, z: 0, t: 0 } } }, home = { x: 2000, z: 0 };
  const go = (x, ms, p) => position(canon, srv, "a", { x, z: 0 }, ms, p);
  assert.throws(() => go(2010, 1000, { home }), /that fast/, "not sent: the walk is walked");
  const p = { home, sent_home: 5 };
  assert.throws(() => go(1500, 1000, p), /that fast/, "sent home, but somewhere else");
  assert.equal(go(2010, 1000, p).x, 2010);
  assert.equal(p.sent_home, null, "once");
  assert.throws(() => go(2010, 1000, p), /that fast/);
  assert.equal(go(2010, LIMITS.away_s * 1000, { home }).x, 2010, "the page loaded again");
});
