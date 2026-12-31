// The one pop-up (server/live/choices.mjs), and what is asked with it: doors, cars, the clerk, seats, the till.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AWAY_M, Choices, LOOSE_M, ask } from "../server/live/choices.mjs";

function bare() {
  const play = { at: { x: 0, z: 0 }, notes: [], t: 1000, now: () => play.t, notify: (s) => play.notes.push(s), hold: null, moment: null };
  play.choices = new Choices(play); return play;
}
test("one pop-up: numbered answers, greyed ones say why, and a way out", async () => {
  const P = bare(), did = [];
  const r = ask(P, { id: "a", title: "What now?", lines: ["A line.", null], options: [{ id: "x", word: "Do it", sub: "It costs", run: () => { did.push("x"); return { ok: true, said: "Done." }; } }, { id: "y", word: "Or this", off: "They are shut" }, null] });
  assert.ok(r.ok); assert.equal(P.choices.open, true);
  assert.deepEqual(P.choices.snapshot(), { n: 1, id: "a", title: "What now?", lines: ["A line."], leave: "Never mind", options: [{ id: "x", word: "Do it", sub: "It costs" }, { id: "y", word: "Or this", off: "They are shut" }] });
  assert.equal((await P.choices.choose("y", 1)).ok, false); assert.deepEqual(P.notes, ["They are shut"]); assert.equal(P.choices.open, true, "still there to pick another");
  assert.equal((await P.choices.choose("x", 9)).ok, false, "an answer to one that has gone");
  assert.ok((await P.choices.choose("x", 1)).ok); assert.deepEqual(did, ["x"]); assert.equal(P.choices.open, false); assert.equal(P.notes[1], "Done.");
  assert.equal(ask(P, { title: "Nothing" }).ok, false);
});
test("only one at a time; the same one again changes in place; an answer may ask the next thing", async () => {
  const P = bare(); let left = 0;
  ask(P, { id: "a", title: "One", options: [{ id: "x", word: "X" }] }); ask(P, { id: "a", title: "One, changed", options: [{ id: "x", word: "X" }] });
  assert.equal(P.choices.snapshot().n, 1); assert.equal(P.choices.snapshot().title, "One, changed");
  ask(P, { id: "b", title: "Two", options: [{ id: "x", word: "X", run: () => ask(P, { id: "c", title: "Three", options: [{ id: "z", word: "Z" }], onLeave: () => { left += 1; } }) }] });
  assert.equal(P.choices.snapshot().id, "b"); await P.choices.choose("x"); assert.equal(P.choices.snapshot().id, "c");
  await P.choices.choose("leave"); assert.equal(P.choices.open, false); assert.equal(left, 1);
});
test("it goes when you walk off, when its time is up, and when somebody has hold of you", () => {
  const P = bare(), up = (more) => ask(P, { title: "Here", options: [{ id: "x", word: "X" }], ...more });
  up({ at: { x: 1, z: 0 } }); P.at.x = 3; P.choices.step(); assert.equal(P.choices.open, true); P.at.x = 1 + AWAY_M + 0.1; P.choices.step(); assert.equal(P.choices.open, false);
  P.at.x = 0; up({ ms: 500 }); P.t += 400; P.choices.step(); assert.equal(P.choices.open, true); P.t += 200; P.choices.step(); assert.equal(P.choices.open, false);
  // About no place: from where you stood, a little further; in a car that moves it stays.
  up({}); P.at.x = LOOSE_M - 0.1; P.choices.step(); assert.equal(P.choices.open, true); P.at.x = LOOSE_M + 0.1; P.choices.step(); assert.equal(P.choices.open, false);
  P.car = { active: true }; up({}); P.at.x = 400; P.choices.step(); assert.equal(P.choices.open, true); P.car = null; P.choices.close();
  up({}); P.hold = "arrest"; P.choices.step(); assert.equal(P.choices.open, false); assert.equal(up({}).ok, false);
});
