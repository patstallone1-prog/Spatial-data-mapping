// The police say what they are doing (docs/179), once, and nothing while they are doing nothing.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createCrewWords, createPoliceWords } from "../docs/city/police-words.mjs";

const you = { x: 0, z: 0 }, U = (more = {}) => ({ id: "p1", phase: "pursuit", x: 0, z: 12, v: 0, siren: true, officer: null, stop: null, ...more });
//: Each step of ``story`` held for its seconds: the moments said.
function hear(story) {
  const W = createPoliceWords(), out = []; let t = 0;
  for (const [seconds, s] of story) for (let k = 0; k < seconds * 10; k += 1) { t += 0.1; for (const q of W.step({ t, you, chase: { on: true, unseen_s: 0 }, ...s })) out.push(q.moment); }
  return out;
}

test("stopped on foot, chased, and lost", () => {
  const o = { x: 0, z: 8, run: true };
  assert.deepEqual(hear([[1, { units: [U({ officer: o })] }], [8, { units: [U({ officer: o })] }], [4, { units: [U({ officer: o })], chase: { on: true, unseen_s: 5 } }], [2, { units: [U({ officer: o, phase: "leaving" })], chase: { on: false } }]]), ["stop", "chase", "losing", "lost"]);
});
test("the loudspeaker at a car, and a gun in the hand", () => {
  assert.deepEqual(hear([[5, { units: [U()], car: true }]]), ["chase_car"]);
  assert.ok(hear([[4, { units: [U({ officer: { x: 0, z: 6 } })], armed: true }]]).every((m) => m === "gun"));
});
test("a citation, and an arrest to the back seat", () => {
  const stop = (outcome, step, t = 2) => U({ phase: "stop", officer: { x: 0, z: 1 }, stop: { outcome, step, t } });
  assert.deepEqual(hear([[0.5, { units: [U()] }], [4, { units: [stop("cite", "out")] }], [4, { units: [stop("cite", "talk")] }], [2, { units: [stop("cite", "back")] }]]), ["stop", "ticket", "letting_go"]);
  assert.deepEqual(hear([[4, { units: [stop("arrest", "hands")] }], [3, { units: [stop("arrest", "wall")], locked: true }], [5, { units: [stop("arrest", "cuff")], locked: true }], [5, { units: [stop("arrest", "around")], locked: true }]]), ["hands_up", "search", "arrest", "car_ride"]);
});
test("walked to the car with somebody else's thing in your pocket: they have found it", () => {
  const u = (step) => U({ phase: "stop", officer: { x: 0, z: 1 }, stop: { outcome: "arrest", step, t: 2 } }), told = (hot) => hear([[4, { units: [u("cuff")], locked: true, hot }], [3, { units: [u("escort")], locked: true, hot }]]);
  assert.ok(told(true).includes("found")); assert.ok(!told(false).includes("found"));
});
test("nobody out: nothing said; every moment has words", () => {
  assert.deepEqual(hear([[10, { units: [], chase: { on: false } }]]), []);
  const script = JSON.parse(fs.readFileSync(new URL("../docs/city/npc-script.json", import.meta.url)));
  for (const [, m] of fs.readFileSync(new URL("../docs/city/police-words.mjs", import.meta.url), "utf8").matchAll(/"(notice|stop|hands_up|ticket|arrest|bystander|car_ride|gun|losing|corner|chase|backup|chase_car|search|letting_go|radio_chase|radio_call|lost|radio_lost)"/g)) assert.ok(script.service.police[m]?.length, m);
});
test("the ambulance's crew speak to who is hurt, now and then to the crowd, and only near you", () => {
  const W = createCrewWords(), out = [], crew = [{ x: 2, z: 0, work: "treat" }, { x: 3, z: 0, work: "treat" }, { x: 1, z: 0, work: "carry" }];
  for (let t = 0; t < 50; t += 0.5) { const m = W.step({ t, crew, you, crowd: 5 }); if (m) { out.push(m.moment); assert.equal(m.entry.work, "treat"); } }
  assert.equal(out.length, 8); assert.equal(out.filter((m) => m === "bystander").length, 2);
  assert.equal(createCrewWords().step({ t: 0, crew, you: { x: 60, z: 0 }, crowd: 0 }), null);
});
