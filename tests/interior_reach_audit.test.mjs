import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { auditStorey, auditHouse } from "../docs/inferred-interiors/reach-audit.mjs";

// A 6 x 4 m room, its door in the middle of the south wall.
const square = (x0, z0, x1, z1) => ({ type: "Polygon", coordinates: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]] });
const room = (objects = []) => ({
  inside: square(0, 0, 6, 4), rooms: [{ id: "r", polygon: square(0, 0, 6, 4) }],
  walls: [{ segment: { coordinates: [[0, 4], [6, 4]] }, thickness_m: 0.1 }],
  openings: [{ type: "single_door", width_m: 0.9, segment: { coordinates: [[2.55, 0], [3.45, 0]] } }],
  objects,
});
const piece = (id, role, x, z, w, d, rot = 0) => ({ id, role, position_m: [x, 0, z], size_m: [w, 0.8, d], rotation_deg: rot, footprint: square(x - w / 2, z - d / 2, x + w / 2, z + d / 2) });

test("an empty room is walked whole from its door", () => {
  const a = auditStorey(room());
  assert.ok(a.share > 0.99, `share ${a.share}`);
  assert.equal(a.blockedDoors, 0);
});

test("a piece across the door blocks it and leaves the room unwalked", () => {
  const a = auditStorey(room([piece("sofa", "sofa", 3, 0.6, 2.2, 0.9)]));
  assert.equal(a.blockedDoors, 1);
  assert.ok(a.share < 0.5);
});

test("a dresser turned to the wall has no access; turned to the room it has", () => {
  // Its front is its +z: at z 3.65 facing +z it faces the north wall 0.35 m away.
  assert.deepEqual(auditStorey(room([piece("d", "dresser", 1.2, 3.4, 1.0, 0.5, 0)])).noAccess, ["d"]);
  assert.deepEqual(auditStorey(room([piece("d", "dresser", 1.2, 3.4, 1.0, 0.5, 180)])).noAccess, []);
});

test("a rug is never in the way", () => {
  const a = auditStorey(room([{ ...piece("rug", "rug", 3, 0.9, 2.0, 1.4), size_m: [2, 0.01, 1.4] }]));
  assert.equal(a.blockedDoors, 0);
  assert.ok(a.share > 0.99);
});

test("every published house can be audited", () => {
  const dir = new URL("../docs/inferred-interiors/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => /^osm-\d+\.json$/.test(f));
  assert.ok(files.length > 0);
  for (const f of files) {
    const a = auditHouse(JSON.parse(fs.readFileSync(new URL(f, dir), "utf8")));
    assert.ok(a.share >= 0 && a.share <= 1, f);
    assert.ok(Array.isArray(a.noAccess) && Array.isArray(a.crowded), f);
  }
});

test("the audit script reports every published house", async () => {
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync(process.execPath, [new URL("../scripts/audit_interior_reach.mjs", import.meta.url).pathname], { encoding: "utf8" });
  assert.match(out, /of \d+ houses walk under/);
});
