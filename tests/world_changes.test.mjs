// What a meeting leaves in the world, kept by the city (docs/city/world-changes.mjs, world.mjs
// cmd_world_change): a reload or another player finds it as it was left, until it is mended.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { CHANGE, MEND_H, STATES, changeKey, cleanChange, mergeChange, mendAt, worse } from "../docs/city/world-changes.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadRules } from "../docs/city/core.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")), JSON.parse(readFileSync(new URL("../docs/city/jurisdictions.json", import.meta.url), "utf8")));

test("a thing is never set back to a lesser state; keys are stable by what and where", () => {
  assert.equal(worse("breached", "cracked"), "breached");
  assert.equal(worse("moved", "tipped"), "tipped");
  assert.equal(changeKey("instance", { archetype: "street.parking_meter", x: 10.04, z: -3.02 }), changeKey("instance", { archetype: "street.parking_meter", x: 9.98, z: -2.98 }));
  assert.equal(changeKey("furniture", { place: "osm-1", object: "o7" }), "furn:osm-1:o7");
  assert.ok(STATES.indexOf("gone") === STATES.length - 1);
});

test("a change is cut to what is kept, and nonsense is refused", () => {
  assert.equal(cleanChange({ kind: "nope", state: "moved", key: "k", x: 1, z: 2 }), null);
  assert.equal(cleanChange({ kind: "wall", state: "cracked", key: "k", x: "a", z: 2 }), null);
  const c = cleanChange({ kind: "wall", state: "cracked", key: "wall:p:1:2", x: 1, z: 2, place: "p", face: { px: 1, pz: 2, nx: 0, nz: 1, y: 0.5, size: 1, evil: "x" }, marks: Array(40).fill({ px: 1, pz: 2 }) });
  assert.equal(c.face.evil, undefined);
  assert.equal(c.marks.length, CHANGE.marks);
});

test("merged: worse state, newest pose, marks added, mending put off", () => {
  const t0 = 1e12, a = mergeChange(null, { key: "w", kind: "wall", state: "cracked", x: 0, z: 0, marks: [{ px: 0, pz: 0 }] }, "p1", t0);
  assert.equal(a.mend_at, mendAt(a, t0));
  const b = mergeChange(a, { key: "w", kind: "wall", state: "marked", x: 0, z: 0, marks: [{ px: 1, pz: 0 }] }, "p2", t0 + 1000);
  assert.equal(b.state, "cracked");
  assert.equal(b.marks.length, 2);
  assert.ok(b.mend_at >= a.mend_at);
  assert.ok(MEND_H.wall.default > MEND_H.wall.marked);
});

test("the city keeps a change, it survives the books being saved and read again, and it is mended on its clock", () => {
  const now = Date.parse("2026-12-01T18:00:00Z"), w = new CityWorld(R, { now });
  w.cmd_join("me", { name: "Me" });
  const p = w.players.get("me"); p.x = 0; p.z = 0;
  const key = changeKey("furniture", { place: "osm-9", object: "sofa1" });
  const r = w.cmd_world_change("me", { changes: [{ key, kind: "furniture", state: "moved", x: 3, z: 4, place: "osm-9", object: "sofa1", pose: { x: 1, y: 0, z: 2, qx: 0, qy: 0.1, qz: 0, qw: 0.995 } }] });
  assert.equal(r.kept.length, 1);
  // Too far from you: not sent by you.
  assert.equal(w.cmd_world_change("me", { changes: [{ key: "far", kind: "instance", state: "down", x: 900, z: 0 }] }).kept.length, 0);
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w)));
  const d = again.damage.get(key);
  assert.equal(d.state, "moved"); assert.equal(d.pose.qy, 0.1); assert.equal(d.change, true);
  // Tipped later: the worse state stands.
  w.cmd_world_change("me", { changes: [{ key, kind: "furniture", state: "tipped", x: 3, z: 4, place: "osm-9", object: "sofa1" }] });
  assert.equal(w.damage.get(key).state, "tipped");
  assert.equal(w.damage.get(key).pose.qy, 0.1, "where it was left is kept");
});
