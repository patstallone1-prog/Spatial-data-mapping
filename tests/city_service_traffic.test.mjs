import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { SERVICE, wayAhead, paceFor, lagFor, letOn } from "../docs/city/service-traffic.mjs";

const VIEW = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
// Heading yaw 0 is toward -z (the city's convention: forward = (-sin yaw, -cos yaw)).
const bus = { x: 0, z: 0, yaw: 0 };

test("a bus stands a room short of the car stood in its lane, and is not held by one beside it or behind", () => {
  const ahead = { id: "a", x: 0.4, z: -20, length: 4.6 };
  const w = wayAhead(bus, 12, [ahead, { id: "side", x: 3.4, z: -9, length: 4.6 }, { id: "behind", x: 0, z: 9, length: 4.6 }, { id: "parked", x: 0.5, z: -8, length: 4.6, parked: true }]);
  assert.equal(w.by, "a"); assert.equal(w.why, "the car ahead");
  assert.ok(Math.abs(w.gap - (20 - 6 - 2.3)) < 1e-9);
  assert.ok(paceFor(w.gap, 9) > 0 && paceFor(w.gap, 9) < 9, "slowing as it closes");
  assert.equal(paceFor(SERVICE.stand_m, 9), 0, "stood its room short");
  assert.equal(paceFor(Infinity, 9), 9);
  assert.equal(wayAhead(bus, 12, [{ id: "me", x: 0, z: -5 }], [], "me").gap, Infinity, "not held by itself");
});

test("it stops at the line of a red light, runs a green, and goes on once past the line", () => {
  const sig = (light) => [{ x: 0, z: -40, line: 8, light: () => light }];
  const red = wayAhead(bus, 12, [], sig("red"));
  assert.equal(red.why, "red light");
  assert.ok(Math.abs(red.gap - (40 - 8 - 6 + SERVICE.stand_m)) < 1e-9, "its nose at the line when stood");
  assert.equal(paceFor(wayAhead({ x: 0, z: -26, yaw: 0 }, 12, [], sig("red")).gap, 9), 0, "stood at the line");
  assert.equal(wayAhead(bus, 12, [], sig("green")).gap, Infinity);
  assert.equal(wayAhead({ x: 0, z: -30, yaw: 0 }, 12, [], sig("red")).gap, Infinity, "in the junction: on through");
  assert.equal(wayAhead({ x: 0, z: -24, yaw: 0 }, 12, [], sig("amber")).gap, Infinity, "amber with no room to stop: on through");
  assert.equal(wayAhead(bus, 12, [], sig("amber")).why, "amber light");
  assert.equal(wayAhead(bus, 12, [], [{ x: 12, z: -40, line: 8, light: () => "red" }]).gap, Infinity, "another street's light");
});

test("a timetabled bus held runs that much late; two stood facing each other are let on in the end", () => {
  assert.equal(lagFor(0, 8, 0.5), 0.5); assert.equal(lagFor(8, 8, 0.5), 0); assert.equal(lagFor(4, 8, 0.5), 0.25); assert.equal(lagFor(0, 0, 0.5), 0);
  const mem = {}; let went = 0;
  for (let i = 0; i < (SERVICE.stuck_s + SERVICE.free_s + 2) * 10; i += 1) went += letOn(mem, true, 0.1, false) ? 1 : 0;
  assert.ok(went >= SERVICE.free_s * 10 - 2 && went <= SERVICE.free_s * 10 + 2, `let on for about ${SERVICE.free_s} s (${went} ticks)`);
  const red = {}; for (let i = 0; i < 1000; i += 1) assert.equal(letOn(red, true, 0.1, true), false, "never let on through a red light");
});

test("the page: buses and the cab look ahead; your own cab is a ghost; the last pass has them", () => {
  assert.match(VIEW, /import \{[^}]*wayAhead[^}]*\} from "\.\/service-traffic\.mjs";/);
  assert.match(VIEW, /busLag\.set\(b\.id, \(busLag\.get\(b\.id\) \|\| 0\) \+ lagFor\(/);
  assert.match(VIEW, /const ghost = taxi\.phase === "riding" && transit\.ride\?\.vehicle === taxi\.id;/);
  assert.match(VIEW, /Ghost mode/);
  assert.match(VIEW, /for \(const b of routeBuses\) solidCars\.push\(\{ id: b\.id, model: "bus"[^}]*fixed: true \}\);/);
});
