// The sliders of the invented voices, who speaks in which, and who is given which line (docs/185).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { test } from "node:test";
import * as S from "../docs/city/npc-script.mjs";
import { KEYS, momentOf, nowOf, played, settings, sits } from "../docs/city/voice-sliders.mjs";
import { atRate } from "../server/live/voices.mjs";
import { cast } from "../tools/npc-voices/cast.mjs";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${f}`, import.meta.url), "utf8"));
const table = read("voice-sliders.json"), script = read("npc-script.json"), jobs = cast(script, table), voices = Object.keys(table.voices);
const packsOf = (list) => { const by = Map.groupBy ? Map.groupBy(list, (j) => j.voice) : list.reduce((m, j) => m.set(j.voice, [...(m.get(j.voice) || []), j]), new Map()); return [...by].map(([voice, l]) => ({ name: `p.${voice}`, voice, ids: l.map((j) => j.id), at: l.flatMap((_, i) => [i * 2, 1.5]), moments: l.map((j) => j.moment) })); };
const index = (list) => ({ ...table, own: true, packs: packsOf(list) });
const PEOPLE = Array.from({ length: 600 }, (_, i) => ({ id: `npc:${i}`, sex: i % 2 ? "f" : "m", age: 5 + (i * 7) % 85, role: "resident", job: ["nurse", "cook", null, "student"][i % 4] }));

test("every voice has every slider, and the sum with any moment stays within its limits", () => {
  for (const v of voices) {
    for (const k of KEYS) assert.ok(Number.isFinite(table.voices[v][k]), `${v} ${k}`);
    for (const m of Object.keys(table.moments)) for (const [k, x] of Object.entries(settings(table, v, m))) assert.ok(x >= table.limits[k][0] && x <= table.limits[k][1], `${v} ${m} ${k} ${x}`);
  }
  // (Past the end of a slider it stops there.)
  const wild = { ...table, voices: { x: { speed: 9, clarity: -4, pitch: 40, energy: 3, rough: -1, breath: 8 } } }, s = settings(wild, "x", "clipped");
  assert.deepEqual(s, { speed: table.limits.speed[1], clarity: table.limits.clarity[0], pitch: table.limits.pitch[1], energy: 1, rough: 0, breath: table.limits.breath[1] });
});

test("no two voices talk alike, and a moment changes each of them", () => {
  const mine = voices.map((v) => KEYS.map((k) => table.voices[v][k]).join());
  assert.equal(new Set(mine).size, voices.length);
  for (const v of voices) for (const m of ["robbed", "clipped", "angry", "tired"]) assert.notDeepEqual(settings(table, v, m), settings(table, v, "calm"), `${v} ${m}`);
});

test("the recorder does the same sums as the game", () => {
  const out = JSON.parse(execFileSync("python3", ["-c", "import sys,json,types;sys.path.insert(0,'tools/npc-voices')\ntry:\n import numpy\nexcept ImportError:\n sys.modules['numpy']=types.ModuleType('numpy')\nimport sliders as S;t=S.table();print(json.dumps({v+'|'+m:S.settings(t,v,m) for v in t['voices'] for m in t['moments']}))"], { cwd: new URL("..", import.meta.url), encoding: "utf8" }));
  for (const [k, s] of Object.entries(out)) { const mine = settings(table, ...k.split("|")); for (const q of KEYS) assert.ok(Math.abs(mine[q] - s[q]) < 0.0011, `${k} ${q}`); }
});

test("one recording serves several moments, changed only a little", () => {
  for (const v of voices) for (const a of Object.keys(table.moments)) for (const b of Object.keys(table.moments)) {
    const h = played(table, v, a, b);
    assert.ok(h.rate >= table.live.rate[0] && h.rate <= table.live.rate[1] && h.db - sits(table) >= table.live.db[0] - 1e-9 && h.db - sits(table) <= table.live.db[1] + 1e-9 && Math.abs(h.presence) <= 5, `${v} ${a} ${b}`);
    if (a === b) assert.equal(h.rate, 1);
  }
  // (The files are fuller than what the game's sounds are mixed for: turned down as they play, not over everything else.)
  assert.equal(sits(table), table.live.lufs - table.after.lufs); assert.ok(sits(table) < 0); assert.equal(played(table, "nobody").db, sits(table));
  assert.ok(played(table, "m_walt", "calm", "street").db > played(table, "m_walt", "calm").db);
  assert.equal(nowOf("calm", { afraid: true }), "scared"); assert.equal(nowOf("robbed", { cross: true }), "robbed"); assert.equal(nowOf("friendly"), "friendly");
  assert.equal(momentOf(table, "react.near_miss"), "clipped"); assert.equal(momentOf(table, "clerk.bar.bye"), "friendly"); assert.equal(momentOf(table, "talk.dog", 5), "angry");
});

test("a person has one voice for good: of their sex and age, whatever mood they are in", () => {
  S.setScript(script); S.setVoices(index([]));
  const used = new Set();
  for (const p of PEOPLE) {
    const v = S.voiceFor(p); used.add(v.key);
    assert.equal(v.voice.sex, p.sex); assert.equal(v.voice.age, p.age < 13 ? "child" : S.ageBand(p.age)); assert.ok(!v.voice.face && !v.voice.player && !v.voice.trades);
    for (const mood of ["calm", "rushed", "chatty"]) assert.deepEqual(S.voiceFor({ ...p, mood }), v);
  }
  assert.equal(used.size, voices.filter((v) => table.voices[v].tempers || table.voices[v].age === "child").length, "all of them are somebody's");
  assert.ok(S.voiceFor({ id: "o1", sex: "m", age: 38, role: "police" }).voice.trades.includes("police"));
  assert.ok(S.voiceFor({ id: "o1", sex: "f", age: 38 }, "medical").voice.trades.includes("medical"));
  assert.equal(S.voiceFor({ id: "jack", face: "jack", voice: "m_onyx" }).key, "jack"); assert.equal(S.playerVoice("f").key, "player_f");
});

test("every line is somebody's, and nobody is handed a line that is not theirs", () => {
  S.setScript(script); const first = jobs.filter((j) => j.pass === 1), kinds = Object.keys(script.react).filter((k) => !["film", "known_owes", "honk_long", "kid"].includes(k));
  assert.equal(new Set(first.map((j) => j.id)).size, new Set(jobs.filter((j) => !(j.pass === 2 && j.group.startsWith("short."))).map((j) => j.id)).size, "each has its first voice in the first pass (but what is said in passing and seldom)");
  for (const j of jobs) { assert.ok(table.voices[j.voice], j.voice); assert.ok(table.moments[j.moment], j.moment); }
  S.setVoices(index(first));
  for (const p of PEOPLE.slice(0, 120)) {
    const grown = p.age >= 13;
    for (const kind of grown ? kinds : ["bump"]) for (let seed = 0, recent = []; seed < 6; seed += 1) { const l = S.react(kind, p, { seed, recent }); recent.push(l.id); assert.ok(S.clipFor(l.id, S.voiceFor(p)), `${kind} ${p.id} ${l.text}`); }
    if (!grown) continue;
    for (const [m, f] of Object.entries({ comply: "robbed", call: "till" })) if (S.voiceFor(p).voice.age !== "old") assert.ok(S.clipFor(S.serviceSay(f, m, { person: p }).id, S.voiceFor(p)));
    for (const topic of [null, "bumped", "again"]) { const t = S.openTalk({ person: p, topic, seed: 3, weather: "clear", hour: 12 }); assert.ok(S.clipFor(t.line.id, S.voiceFor(p)), `${topic} ${t.line.text}`); if (t.hints[0]) { const a = S.answerTalk(t.state, t.hints[0].id); assert.ok(S.clipFor(a.line.id, S.voiceFor(p)), a.line.text); assert.ok(S.clipFor(a.said.id, S.playerVoice("m"))); } }
    const c = p.age >= 18 && S.phoneMonologue(p, { doing: "walking", seed: 2 }); if (c) for (const l of [...c.lines, c.stare, c.close]) assert.ok(S.clipFor(l.id, S.voiceFor(p)));
    const o = S.serviceSay("police", "stop", { person: { id: p.id, role: "police", age: 38 } }); assert.equal(o.part, "police"); assert.ok(S.clipFor(o.id, S.voiceFor({ id: p.id, age: 38 , role: "police" }, o.part)));
  }
  assert.equal(S.clipFor(first.find((j) => j.voice === "jack" && j.group.startsWith("face.")).id, "m_walt"), null, "no other voice stands in");
});

test("a line at another rate is that much shorter, and at its own is left alone", () => {
  const b = Buffer.from(Array.from({ length: 2400 }, (_, i) => (i * 7) % 256));
  assert.equal(atRate(b, 1), b); assert.ok(Math.abs(atRate(b, 1.05).length - 2400 / 1.05) < 3); assert.ok(atRate(b, 0.94).length > 2500);
});

test("the bar plays a line by its speaker's sliders and the moment, cuts it for the next, and is silent with the words shown where nobody recorded it", async () => {
  const { createTalkBar } = await import("../docs/city/talk-bar.mjs"), asked = [], shown = []; let t = 0, stopped = 0;
  const person = { id: "npc:walt", name: "Walt Hume", sex: "m", age: 44, role: "resident", temper: "hothead" }, people = [{ id: person.id, x: 1.2, z: 0, person }];
  const first = jobs.filter((j) => j.pass === 1 && !j.group.startsWith("react.honk"));
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => (n === "npc-voices.json" ? { ...index([]), parts: ["a.json"] } : n === "a.json" ? { packs: packsOf(first) } : read(n)), meta: async () => null, show: (q) => { if (q.line) shown.push(q.line.text); }, me: () => ({ x: 0, z: 0 }), yaw: () => 3.1, speed: () => 1, people: () => people,
    sound: () => ({ on: true, say: (q) => { asked.push(q); return { time: () => 0, stop: () => { stopped += 1; }, move() {} }; } }), weather: () => "clear", hour: () => 12, personOf: () => person, self: () => ({ id: "!you", sex: "m", age: 30 }),
    talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null });
  await bar.loading; bar.frame(t += 0.1, 0.1);
  assert.equal(S.voiceFor(person).key, "m_walt");
  bar.exclaim("bump", people[0]); const a = asked.at(-1); assert.match(a.url, /p\.m_walt/);
  bar.frame(t += 0.1, 0.1); bar.exclaim("near_miss", people[0], { grade: 3 }); const b = asked.at(-1);
  assert.equal(stopped, 1, "the first is cut at once"); assert.ok(b.db > a.db, "nearly run over, he is louder than when bumped"); assert.ok(b.rate >= 0.92 && b.rate <= 1.09);
  bar.frame(t += 9, 0.1); const n = asked.length; bar.exclaim("honk", people[0]); bar.frame(t += 0.1, 0.1);
  assert.equal(asked.length, n, "nobody else's voice for it"); assert.ok(script.react.honk.some((l) => l.t === shown.at(-1)), "but its words are shown");
});
