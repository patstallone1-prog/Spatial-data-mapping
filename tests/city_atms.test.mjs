// The cash machines (docs/city/atms.mjs), the record of the real ones (docs/city/atms.json) and the
// phone's map of them (docs/city/phone/atm-map.mjs): docs/155.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { atmSpot, machineName } from "../docs/city/atms.mjs";
import { findAtms, flat } from "../docs/city/phone/atm-map.mjs";
import { affordances } from "../docs/city/affordances.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../docs/city/${f}`, import.meta.url), "utf8"));
//: A shop 10 m wide and 12 deep, its front on z = 0 facing -z (the way in is +z), its door at x = 0.
const shop = { id: "b", x: 0, z: 6, ring: [[-5, 0], [5, 0], [5, 12], [-5, 12]], inside: { x: 0, z: 0, nx: 0, nz: 1, half: 5 }, door: { x: 0, z: 0 } };

test("a machine stands in the front wall, by its mapped point, clear of the door and of another", () => {
  const a = atmSpot(3, 5, [shop]);
  assert.equal(a.building, "b");
  assert.ok(Math.abs(a.z) < 1e-9 && Math.abs(Math.abs(a.x) - 3) < 1e-6);
  const mid = atmSpot(0, 4, [shop]);
  assert.ok(Math.abs(mid.x) >= 1.05 - 1e-9, "not in the doorway");
  const next = atmSpot(3, 5, [shop], [a]);
  assert.ok(Math.abs(next.x - a.x) >= 0.92, "not one on the other");
  assert.ok(Math.abs(atmSpot(40, 2, [{ ...shop }])?.x ?? 0) < 5, "kept on the wall");
  assert.equal(atmSpot(80, 80, [shop]), null, "no building near: not stood in the street");
});

test("the city's machines are real points in San Francisco, once each", () => {
  const { atms, schema, source } = read("atms.json");
  assert.equal(schema, "kerbside.atms/1");
  assert.ok(atms.length > 200);
  assert.equal(new Set(atms.map((a) => a.id)).size, atms.length);
  for (const a of atms) { assert.ok(a.p[0] > -122.53 && a.p[0] < -122.35 && a.p[1] > 37.7 && a.p[1] < 37.84, a.id); assert.ok(a.name && ["machine", "bank", "inside"].includes(a.kind)); }
  assert.match(JSON.stringify(source ?? read("atms.json")), /OpenStreetMap/);
  const map = read("sf-map.json");
  assert.ok(map.land[0].length > 300 && map.streets.length > 200 && map.names.length > 40);
});

test("the list: nearest first, found by name or street", () => {
  const all = read("atms.json").atms.map((a) => { const [x, z] = flat(a.p); return { ...a, x, z }; });
  const near = findAtms(all, "", flat([-122.4385, 37.8007]));
  assert.ok(near[0].d < 120 && near[0].d <= near[1].d);
  assert.ok(findAtms(all, "chase").length > 3 && findAtms(all, "chase").every((a) => /chase/i.test(`${a.name} ${a.address}`)));
  assert.equal(machineName({ name: "Chase", kind: "bank" }), "Chase cash machine");
});

test("beside a machine the hint is R, over a shift's task", () => {
  const s = { mode: "walk", atm: { label: "Pay cash in at the cash machine" }, task: { label: "Sweep" }, held: null, front: null };
  const r = affordances(s).filter((a) => a.key === "r");
  assert.equal(r[0].id, "atm");
  assert.equal(affordances({ ...s, mode: "drive" }).some((a) => a.id === "atm"), false);
});
