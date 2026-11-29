// The buildings audit tools (docs/84-buildings.md): a stored interior's chairs are checked after
// the load-time layout rules, and the page-dump audit finds a garage door drawn off its opening.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { auditPage, auditStoredHouse } from "../scripts/audit_buildings.mjs";

test("a stored house's chairs are checked as the page would lay them", () => {
  // A table at the origin and a chair north of it (z = +0.7 north) whose front (-sin, cos) faces
  // away (rotation 0 faces north); the layout rules turn it to face the table.
  const house = { id: "h", schema: "kerbside.inferred_house/1", storeys: [{ level: 0, rooms: [], objects: [
    { id: "t", role: "dining_table", position_m: [0, 0, 0], size_m: [0.9, 0.75, 0.9], rotation_deg: 0, room_id: "r" },
    { id: "c", role: "dining_chair", position_m: [0, 0, 0.75], size_m: [0.45, 0.9, 0.45], rotation_deg: 0, room_id: "r" },
  ] }] };
  const out = auditStoredHouse(house);
  assert.equal(out.chairs, 1);
  assert.equal(out.backwards.length, 0);
});

test("a garage door drawn off its opening is measured in cm", () => {
  const dump = { buildings: [{ id: "1", ring: [[0, 0], [6, 0], [6, 8], [0, 8], [0, 0]], doors: [], garages: [{ a: [0, 0], b: [6, 0], t: 0.5, w: 2.6, h: 2.4 }] }],
    garageQuads: [[[1.9, 0, 0], [4.5, 0, 0], [4.5, 2.4, 0], [1.9, 2.4, 0]]] };
  const out = auditPage(dump);
  assert.equal(out.garages.misfit.drawn, 1);
  assert.equal(out.garages.misfitCases[0].cm, 20);   // drawn 1.9..4.5, opening 1.7..4.3
});

test("the page step parses as kb_page runs it (the body of an async function)", () => {
  const AsyncFunction = (async () => {}).constructor;
  for (const step of ["audit_buildings_page.js", "check_buildings_page.js"]) {
    const body = readFileSync(new URL(`../scripts/${step}`, import.meta.url), "utf8");
    assert.equal(typeof new AsyncFunction("kb", body), "function", step);
  }
});
