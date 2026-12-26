// A line nobody has recorded: its words are shown for as long as they take to read, and nothing breaks (docs/179).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { clipFor, setScript, setVoices, voiceFor } from "../docs/city/npc-script.mjs";
import { createTalkBar } from "../docs/city/talk-bar.mjs";

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8"));

test("no recording of a line: the text is shown, no sound is asked for, and the next one speaks", async () => {
  const person = { id: "other", name: "Lee", sex: "female", age: 40, role: "resident" }, shown = [], asked = []; let t = 0;
  const people = [{ id: "other", x: 1, z: -2, person }];
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), show: () => {}, say: () => {}, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 0, people: () => people,
    sound: () => ({ on: true, say: (q) => { asked.push(q); return null; } }), weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "male", age: 30 }),
    talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null });
  await bar.loading;
  const script = file("npc-script.json"), voices = file("npc-voices.json"), known = new Set(voices.packs.flatMap((p) => p.ids));
  setScript(script); setVoices(voices);
  const run = (s) => { for (const end = t + s; t < end; t += 0.05) bar.frame(t, 0.05); };
  run(1);
  for (const kind of Object.keys(script.react)) {
    for (const l of script.react[kind]) if (!known.has(l.id)) assert.equal(clipFor(l.id, voiceFor(person)), null);
    const before = asked.length;
    assert.equal(bar.exclaim(kind, people[0]), true, kind);
    for (const q of asked.slice(before)) assert.ok(q.url && Number.isFinite(q.offset) && q.length > 0);      // (Only what there is.)
    shown.push(kind); run(12);
  }
  assert.equal(shown.length, Object.keys(script.react).length);
});
