// A line nobody has recorded: its words are shown for as long as they take to read, and nothing breaks (docs/179).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { clipFor, setScript, setVoices, voiceFor } from "../docs/city/npc-script.mjs";
import { createTalkBar } from "../docs/city/talk-bar.mjs";

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8"));
//: The index whole: a long one is kept in parts.
const recorded = () => { const v = file("npc-voices.json"); return { ...v, packs: v.packs || v.parts.flatMap((n) => file(n).packs) }; };

test("no recording of a line: the text is shown, no sound is asked for, and the next one speaks", async () => {
  const person = { id: "other", name: "Lee", sex: "female", age: 40, role: "resident" }, shown = [], asked = []; let t = 0;
  const people = [{ id: "other", x: 1, z: -2, person }];
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: () => {}, say: () => {}, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 0, people: () => people,
    sound: () => ({ on: true, say: (q) => { asked.push(q); return null; } }), weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "male", age: 30 }),
    talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null });
  await bar.loading;
  const script = file("npc-script.json"), voices = recorded(), known = new Set(voices.packs.flatMap((p) => p.ids));
  setScript(script); setVoices(voices);
  const run = (s) => { for (const end = t + s; t < end; t += 0.05) bar.frame(t, 0.05); };
  run(1);
  for (const kind of Object.keys(script.react)) {
    for (const l of [...script.react[kind], ...script.short[kind]]) if (!known.has(l.id)) assert.equal(clipFor(l.id, voiceFor(person)), null);
    const before = asked.length;
    assert.equal(bar.exclaim(kind, people[0]), true, kind);
    for (const q of asked.slice(before)) assert.ok(q.url && Number.isFinite(q.offset) && q.length > 0);      // (Only what there is.)
    assert.ok(bar.state.line.text === bar.state.phrases.at(-1).text, "and it is on the screen"); shown.push(kind); run(12);
  }
  assert.equal(shown.length, Object.keys(script.react).length);
});

test("a call nobody has recorded is read by whoever stands near enough, and not from across the street", async () => {
  for (const [x, want] of [[4, true], [11, false]]) {
    const person = { id: "caller", name: "Lee Park", sex: "female", age: 40, role: "resident" }, read = []; let t = 0;
    const people = [{ id: "caller", x, z: 0, activity: "waiting for the 30", person }];
    const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: (q) => { if (q.line) read.push(q.line.text); }, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 0, people: () => people,
      sound: () => null, weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "male", age: 30 }),
      talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => true, free: () => true, callers: () => [], caller: () => null });
    await bar.loading;
    const calls = file("npc-script.json").monologues.filter((m) => m.doing === "bus_stop"), known = new Set(recorded().packs.flatMap((p) => p.ids));
    for (; t < 60; t += 0.05) bar.frame(t, 0.05);
    const lines = new Set(calls.flatMap((m) => m.lines).filter((l) => !known.has(l.id)).map((l) => l.t));
    if (lines.size) assert.equal(read.some((q) => lines.has(q)), want, `${x} m: ${read}`);
  }
});

test("a call whose file cannot be had is read as well, and only then", async () => {
  for (const bad of [true, false]) {
    const person = { id: "caller", name: "Lee Park", sex: "female", age: 40, role: "resident" }, read = [], calls = file("npc-script.json").monologues.filter((m) => m.doing === "bus_stop"), ids = calls.flatMap((m) => m.lines).map((l) => l.id); let t = 0, asked = 0;
    const people = [{ id: "caller", x: 3, z: 0, activity: "waiting for the 30", person }], index = recorded(), all = { ...index, parts: undefined, own: false, packs: [Object.keys(index.voices).find((k) => index.voices[k].sex === "f")].map((voice) => ({ name: "p", voice, ids, at: ids.flatMap((_, i) => [i * 3, 3]) })) };
    const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => (n === "npc-voices.json" ? all : file(n)), meta: async () => null, show: (q) => { if (q.line) read.push(q.line.text); }, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 0, people: () => people,
      sound: () => ({ on: true, warm() {}, say: (q) => { asked += 1; if (bad) Promise.resolve().then(q.onfail); return { time: () => 0, stop() {}, move() {} }; } }), weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "male", age: 30 }),
      talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => true, free: () => true, callers: () => [], caller: () => null });
    await bar.loading;
    for (; t < 40; t += 0.05) { bar.frame(t, 0.05); await null; }
    const lines = new Set(calls.flatMap((m) => m.lines).map((l) => l.t)); assert.ok(asked > 0, "it is recorded");
    assert.equal(read.some((q) => lines.has(q)), bad, `${bad}: ${read}`);
  }
});

test("hit in the middle of a call, they say so and the call is over", async () => {
  const person = { id: "caller", name: "Lee Park", sex: "female", age: 40, role: "resident" }; let t = 0, stopped = 0;
  const people = [{ id: "caller", x: 1.5, z: 0, activity: "waiting for the 30", person }];
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: () => {}, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 1, people: () => people,
    sound: () => ({ on: true, say: () => ({ time: () => 0, move() {}, stop: () => { stopped += 1; } }) }), weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "male", age: 30 }),
    street: () => ({ you: { x: 0, z: 0, yaw: 0, speed: 0, on: "foot", onWalk: true }, vehicles: [] }),
    talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => t < 6, free: () => true, callers: () => [], caller: () => null });
  await bar.loading;
  const run = (s) => { for (const end = t + s; t < end; t += 0.05) bar.frame(t, 0.05); }, S = file("npc-script.json");
  run(4);
  const call = S.monologues.find((m) => m.lines.some((l) => bar.state.heard.has(l.id)));
  assert.ok(call, "a call is under way");
  bar.did("punch", { id: "caller", x: 1.5, z: 0 }); run(0.3);
  assert.ok(S.short.punched.some((l) => l.t === bar.state.line?.text), bar.state.line?.text);
  run(8);
  assert.ok(!call.lines.some((l) => l.t === bar.state.line?.text));
});
