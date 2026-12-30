// A patrol car sent for you gets to you (docs/city/police.mjs): on a long block it went back to the
// corner every time it looked for its way anew, until it gave you up stood where you were.
import assert from "node:assert/strict";
import test from "node:test";

import { charge, chargeAll, createPolice } from "../docs/city/police.mjs";
import { THREE } from "../server/live/boxes.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity();
//: One street along z, its corners 200 m apart.
const NODES = [400, 200, 0, -200, -400];
const near = (z) => NODES.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a));
const streets = { nearest: (x, z) => near(z), route: (a, b) => ({ from: a, to: b, length: Math.abs(b - a) }) };
const alongRoute = (r, d) => ({ x: 0, z: r.from + Math.sign(r.to - r.from) * Math.min(d, r.length), yaw: r.to < r.from ? 0 : Math.PI });

//: You hurt someone, those who saw it call, a car is sent: until its officer is out, seconds from when it set off.
async function chase(you, walk = () => {}, seconds = 130) {
  const said = [], car = { active: false, speed: 0 }, steps = [];
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (t) => said.push(t), send: async (what) => ({ ok: true, fines: [], named: [], dispatch: what === "report_crime" }), me: () => you, car, fmt: String, speedLimitAt: () => 11, streets: () => streets,
    alongRoute, lane: () => 0, patrolCars: () => [{ id: "p1", x: 0, z: you.z + 330, yaw: 0 }], stationAt: () => ({ x: 0, z: 400 }), arrestCut: () => {}, exitCar() {}, entering: () => false, placeAvatar() {}, avatarVisible() {}, faceYaw() {}, hasMove: () => false,
    playMove: () => null, stopMove() {}, sightBlocked: () => false, incident() {}, wallNear: () => null, kerbNear: () => null, groundAt: () => 0, homeAt: () => ({ x: 0, z: 0, yaw: 0, label: "home" }) });
  police.crime({ id: "o1", crime: "battery", severity: 3 }, { x: you.x, z: you.z }, { victim: { id: "v", name: "Ana", phone: true } });
  const calm = { courage: 0.9, anger: 0.1, empathy: 0.9, lawful: 1 };
  let was = null, out = null, t = 0;
  for (let k = 0; k < 900 && !police.vehicles().length; k += 1) { for (let w = 0; w < 9; w += 1) police.personFrame(`w${w}`, { x: you.x + 5, z: you.z + w, yaw: Math.PI / 2, person: { name: "Ana" } }, calm, 0.1, false, true); police.frame(0.1); await null; }
  assert.ok(police.vehicles().length, `no car was sent: ${said.join(" | ")}`);
  for (; t < seconds && out === null; t += 0.1) {
    walk(you, t); police.frame(0.1);
    const v = police.vehicles()[0];
    if (v && was) steps.push(Math.hypot(v.x - was.x, v.z - was.z));
    was = v ? { x: v.x, z: v.z } : null;
    if (said.some((s) => s.includes("officer is out of the car"))) out = t;
  }
  return { out, said, steps };
}

for (const z of [-60, -100, -140, 60, 130]) test(`you stood ${z} m along the street, the officer is out within the minute`, async () => {
  const { out, said } = await chase({ x: 6, z, yaw: 0 });
  assert.ok(out !== null && out < 60, `out ${out}; ${said.join(" | ")}`);
});

test("the car never jumps back along the street, whether you stand or walk off", async () => {
  for (const walk of [() => {}, (you) => { you.z -= 0.14; }]) {
    const { out, steps } = await chase({ x: 6, z: -60, yaw: 0 }, walk);
    assert.ok(out !== null && out < 90, `out ${out}`);
    assert.ok(Math.max(...steps) < 6, `${Math.max(...steps).toFixed(1)} m in a tenth of a second`);
  }
});

test("caught by the car that had only come to look, you are booked for what the others were sent for", () => {
  const unit = () => ({ offences: new Set(), kinds: new Map() }), sent = charge(unit(), { offence: "o1", kind: "battery" }), other = charge(unit(), { offence: "o2", kind: "vandalism" });
  const looked = charge(charge(unit(), { offence: "look", kind: "look" }), { id: "seen", offence: null, kind: "robbery" }); assert.equal(looked.offences.size, 0);
  chargeAll(looked, [sent, other, looked], { offence: "o1", kind: "battery" });
  assert.deepEqual([...looked.offences], ["o1", "o2"]); assert.equal(looked.kinds.get("o2"), "vandalism");
});
