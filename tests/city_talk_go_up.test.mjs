// Who speaks to you in the street (docs/city/talk-bar.mjs, docs/172): someone you go up to, and nobody
// who only walks by while you stand. It was one passer-by after another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createTalkBar } from "../docs/city/talk-bar.mjs";

const file = (name) => JSON.parse(readFileSync(new URL(`../docs/city/${name}`, import.meta.url)));

//: You at the origin facing -z; ``people(t)`` as they are at t s. Who began to speak, in turn.
async function stood(seconds, people, you = () => ({ x: 0, z: 0, yaw: 0, speed: 0 })) {
  let t = 0; const spoke = [];
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: () => {}, me: () => you(t), yaw: () => you(t).yaw || 0, speed: () => you(t).speed || 0,
    people: () => people(t), sound: () => null, weather: () => "clear", hour: () => 12, personOf: (e) => ({ id: e.id, name: "Lee", sex: "female", age: 40, tone: "warm", role: "resident" }),
    self: () => ({ id: "!you", sex: "male", age: 30 }), talkTo: (w) => { if (spoke.at(-1) !== w.id) spoke.push(w.id); }, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null });
  await bar.loading;
  for (; t < seconds; t += 0.05) { bar.frame(t, 0.05); if (bar.talkingTo && t % 6 < 0.05) bar.end(); }
  return spoke;
}
const by = (id, x, z, more = {}) => ({ id, x, z, person: { id }, ...more });

test("stood in the street, nobody who walks by speaks to you", async () => {
  // One every four seconds, past in front of you at 1.3 m a second.
  const walkers = (t) => Array.from({ length: 12 }, (_, k) => by(`w${k}`, (t - 2 - k * 4) * 1.3, -1.2, { moving: true })).filter((e) => Math.abs(e.x) < 8);
  assert.deepEqual(await stood(50, walkers), []);
});

test("nor one after another of those who come to stand there; the one you went up to does, once", async () => {
  const later = (t) => [by("here", 0, -1.2), ...[1, 2, 3].filter((k) => t > k * 8).map((k) => by(`late${k}`, 0.5 * k - 1, -1.1))];
  assert.deepEqual(await stood(40, later), ["here"]);
});

test("turned to someone else who stands there, they speak; one there for you speaks when you have stood a while", async () => {
  const two = () => [by("ahead", 0, -1.2), by("behind", 0, 1.2)];
  assert.deepEqual(await stood(20, two, (t) => ({ x: 0, z: 0, yaw: t < 10 ? 0 : Math.PI, speed: 0 })), ["ahead", "behind"]);
  assert.deepEqual(await stood(14, (t) => (t > 8 ? [by("buyer", 0, -1.3, { waits: true, moving: false })] : [])), ["buyer"]);
});

test("nobody you pass speaks unasked, a friend neither; one you hit has it against you, and says so once", async () => {
  let t = 0; const heard = [], shown = [];
  const people = [by("friend", 2, -2), by("other", -2, -2)];
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: () => {}, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 1.2, people: () => people,
    sound: () => null, weather: () => "clear", hour: () => 12, personOf: (e) => ({ id: e.id, name: "Lee", sex: "female", age: 40, role: "resident", standing: e.id === "friend" ? "friend" : "stranger" }),
    self: () => ({ id: "!you", sex: "male", age: 30 }), talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null });
  await bar.loading;
  const script = file("npc-script.json"), kindOf = (id) => Object.keys(script.react).find((k) => script.react[k].some((l) => l.id === id));
  const run = (s) => { for (const end = t + s; t < end; t += 0.05) { bar.frame(t, 0.05); for (const id of bar.state.recent) if (!shown.includes(id)) { shown.push(id); heard.push(kindOf(id)); } } };
  run(30);
  assert.deepEqual(heard, []);
  // (Half of them tell somebody of it on the telephone first: what is not a reaction here is that call.)
  bar.wronged("punched", "other"); run(120);
  assert.deepEqual(heard.filter(Boolean), ["known_scared"]);
});
