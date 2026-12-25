// The people's script (docs/163): every talk ends, hints are a word, nothing sounds like an
// assistant, and the same seed says the same.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { CLERK_KINDS } from "../docs/city/clerk.mjs";
import * as S from "../docs/city/npc-script.mjs";

const script = JSON.parse(fs.readFileSync(new URL("../docs/city/npc-script.json", import.meta.url)));
S.setScript(script);

const npc = [], every = [];
(function walk(v, key) {
  if (Array.isArray(v)) return v.forEach((x) => walk(x, key));
  if (!v || typeof v !== "object") return;
  if (typeof v.t === "string") { every.push(v); if (key !== "you") npc.push(v); return; }
  for (const [k, x] of Object.entries(v)) walk(x, k);
})(script, "");

const TWO_WORDS = new Set(["Wrong number", "Hang up"]);
const oneWord = (w) => TWO_WORDS.has(w) || /^[A-Za-z']+$/.test(w);
const SLOTS = new Set(["name", "greet", "link", "Link", "lawyer", "title", "firm", "charge", "when", "odds", "evidence", "court", "outcome",
  "place", "pay", "hours", "bonus", "minutes", "seconds", "amount", "car", "thing", "price", "spot", "state"]);
const BANNED = [/how can i help/i, /absolutely(?! not)/i, /of course!/i, /certainly/i, /happy to/i, /great question/i, /have a wonderful/i, /as an ai/i];
const person = (i, more = {}) => ({ id: `npc:${i}`, sex: i % 2 ? "f" : "m", age: 10 + (i * 7) % 75, tone: S.TONE_FAMILIES[i % 4], ...more });

test("lines: ids once each, known slots, marked text-only, no assistant talk", () => {
  assert.ok(npc.length >= 1200, `${npc.length} lines`);
  assert.equal(new Set(every.map((l) => l.id)).size, every.length);
  for (const l of every) {
    const slots = [...l.t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const s of slots) assert.ok(SLOTS.has(s), `${s} in ${l.t}`);
    assert.equal(Boolean(l.text_only), slots.length > 0, l.t);
    for (const b of BANNED) assert.ok(!b.test(l.t), l.t);
  }
});

test("lines open in many ways", () => {
  const first = new Map();
  for (const l of npc) { const w = l.t.split(/\s+/)[0].replace(/[^\w']/g, "").toLowerCase(); first.set(w, (first.get(w) || 0) + 1); }
  for (const [w, n] of first) assert.ok(n <= npc.length / 25, `${n} lines begin "${w}"`);
});

test("lengths vary: most people do not talk in short quips", () => {
  const words = npc.map((l) => l.t.split(/\s+/).length);
  assert.ok(words.filter((n) => n < 10).length < words.length * 0.6, "too many short lines");
  assert.ok(words.filter((n) => n >= 25 && n <= 60).length >= 120, "too few long ones");
  assert.ok(words.every((n) => n <= 60));
  for (const t of script.talk.filter((t) => !t.only).slice(0, 12)) {
    const all = [...t.open, ...t.hints.flatMap((h) => h.replies)];
    assert.ok(all.some((l) => l.t.split(/\s+/).length >= 20), `${t.id} has no long line`);
  }
});

test("every exchange offers one-word hints and three replies, and ends", () => {
  const walk = (hints, at) => {
    assert.ok(hints.length >= 1 && hints.length <= 3, at);
    for (const h of hints) {
      assert.ok(oneWord(h.word), `${at}: ${h.word}`);
      assert.ok(h.you.length >= 1 && h.replies.length >= 3, `${at}.${h.word}`);
      if (h.then) walk(h.then, `${at}.${h.word}`);
    }
  };
  assert.ok(script.talk.filter((t) => !t.only).length >= 25);
  for (const t of [...script.talk, ...script.calls]) { assert.ok(t.open.length >= 3, t.id); walk(t.hints, t.id); }
  for (const w of script.leave.words) assert.ok(oneWord(w));
  for (const group of Object.values(script.text)) for (const t of group) for (const h of t.hints) assert.ok(oneWord(h.word), h.word);
});

test("talks and calls run to an end, with a way to leave", () => {
  const drain = (first) => {
    let at = first, steps = 0;
    while (!at.ends) {
      assert.ok(at.hints.length >= 2 && at.hints.length <= 4);
      assert.ok(at.hints.every((h) => oneWord(h.word) && h.say));
      const h = at.hints[steps % at.hints.length];
      const next = S.answerTalk(at.state, h.id);
      assert.equal(next.said.text, h.say);
      assert.ok(next.line.text && next.line.id);
      at = next;
      assert.ok(++steps < 6);
    }
  };
  for (let i = 0; i < 600; i++) drain(S.openTalk({ person: person(i), weather: ["fog", "wind", "rain", "sun", "clear"][i % 5], hour: i % 24, seed: i }));
  for (const c of script.calls) for (let i = 0; i < 20; i++) drain(S.phoneCall(c.id, { seed: i }));
  for (const t of script.talk) drain(S.openTalk({ person: person(1, { age: 30 }), topic: t.id, seed: 3 }));
});

test("children only ever say the children's lines", () => {
  for (let i = 0; i < 40; i++) assert.equal(S.openTalk({ person: person(i, { age: 9 }), seed: i }).state.topic, "kid");
  assert.equal(S.phoneMonologue(person(1, { age: 9 })), null);
});

test("the same seed gives the same talk, and lines lately heard are passed over", () => {
  const args = { person: person(3), weather: "fog", hour: 9, seed: 42 };
  assert.deepEqual(S.openTalk(args).line, S.openTalk(args).line);
  const first = S.react("bump", person(3), { seed: 1 });
  assert.notEqual(S.react("bump", person(3), { seed: 1, recent: [first.id] }).id, first.id);
});

test("overheard, monologues, reactions, officials", () => {
  assert.ok(script.overheard.length >= 40);
  assert.ok(script.monologues.length >= 25);
  for (const e of script.overheard) assert.ok(e.turns.length >= 2 && e.turns.length <= 6, e.id);
  for (let i = 0; i < 100; i++) {
    const ctx = { seed: i };
    assert.ok(S.overheard(person(i, { age: 30 }), person(i + 1, { age: 40 }), ctx).turns.length >= 2);
    assert.ok(S.phoneMonologue(person(i, { age: 30 }), ctx).lines.length >= 2);
    for (const kind of Object.keys(script.react)) assert.ok(S.react(kind, person(i), ctx).text);
  }
  for (const [role, moments] of Object.entries(script.service)) for (const m of Object.keys(moments)) assert.ok(S.serviceSay(role, m, { slots: {} }), `${role}.${m}`);
});

test("every clerk kind has its words", () => {
  const common = new Set(["table", "counter", "cafe", "grocery", "pharmacy", "clothing", "bar", "shop"]);
  for (const kind of Object.keys(CLERK_KINDS)) {
    assert.ok(script.clerk[kind], kind);
    assert.ok(script.clerk[kind].how.length >= (common.has(kind) ? 6 : 5), `${kind} how`);
    for (const m of ["greet", "how", "hurry", "chat", "bye", "soldout", "notmine", "closing", "id"]) {
      const l = S.clerkSay(kind, m, { hour: 9, place: 1, seed: 2 });
      assert.ok(l && !/[{}]/.test(l.text), `${kind} ${m}: ${l?.text}`);
    }
  }
});

test("texts keep the city's message slots, and their hints answer", () => {
  const slots = Object.fromEntries([...SLOTS].map((s) => [s, `<${s}>`]));
  const used = new Set();
  for (const [kind, group] of Object.entries(script.text)) {
    for (const t of group) {
      for (const m of t.msgs) for (const x of m.t.matchAll(/\{(\w+)\}/g)) used.add(x[1]);
      for (const h of t.hints) assert.ok(h.replies.length >= 2, `${kind} ${h.word}`);
      const msg = S.textMessage(kind, { event: t.event, slots, seed: 5 });
      for (const h of msg.hints) assert.ok(S.answerText(msg.state, h.id).line.text);
    }
  }
  for (const s of ["name", "lawyer", "title", "firm", "charge", "when", "odds", "evidence", "court", "place", "pay", "hours", "bonus", "minutes", "seconds"]) {
    assert.ok(used.has(s) || script.text.lawyer.some((t) => t.hints.some((h) => h.replies.some((r) => r.t.includes(`{${s}}`)))), s);
  }
});

test("voices match the person and stay theirs", () => {
  const voices = Object.fromEntries(["f", "m"].flatMap((sex) => ["young", "adult", "old"].map((age) => [`${sex}_${age}`, { sex, age, core: true }])));
  S.setVoices({ voices, packs: [{ name: "p", voice: "f_adult", ids: ["x"], at: [0, 1.5] }] });
  for (let i = 0; i < 100; i++) {
    const p = person(i), v = S.voiceFor(p);
    assert.equal(v.voice.sex, p.sex);
    assert.equal(v.voice.age, S.ageBand(p.age));
    assert.deepEqual(S.voiceFor(p), v);
  }
  assert.equal(S.clipFor("x", "m_old").voice, "f_adult");
  S.setVoices({ voices: { ...voices, me: { sex: "f", age: "adult", player: true } }, packs: [{ name: "p", voice: "f_adult", ids: ["x"], at: [0, 1.5] }] });
  assert.equal(S.playerVoice("female").key, "me");
  for (let i = 0; i < 100; i++) assert.notEqual(S.voiceFor(person(i)).key, "me");
  S.addPackMeta("p", { x: { jaw: "0990", words: [["hi", 0]] } });
  assert.equal(S.clipFor("x", "f_adult").jaw, "0990");
  assert.equal(S.clipFor("nothing", "f_adult"), null);
});

const INDEX = new URL("../docs/city/npc-voices.json", import.meta.url);
test("the recorded clips: each line that is voiced by two voices, the player's by their own two", { skip: !fs.existsSync(INDEX) }, () => {
  const index = JSON.parse(fs.readFileSync(INDEX));
  const packs = index.parts ? index.parts.flatMap((f) => JSON.parse(fs.readFileSync(new URL(f, INDEX))).packs) : index.packs;
  const by = new Map();
  for (const p of packs) {
    assert.ok(index.voices[p.voice], p.voice);
    assert.equal(p.at.length, 2 * p.ids.length, p.name);
    p.ids.forEach((id) => by.set(id, [...(by.get(id) || []), p.voice]));
  }
  // (Recorded and not published yet: shown as text by the page, heard in Unreal from this machine; docs/163.)
  const waiting = JSON.parse(fs.readFileSync(new URL("npc-voices-waiting.json", INDEX)));
  for (const [id, voices] of Object.entries(waiting)) for (const v of voices) {
    assert.ok(index.voices[v], v); assert.ok(!by.get(id)?.includes(v), `${id} ${v} is published: take it off the list`);
    by.set(id, [...(by.get(id) || []), v]);
  }
  // (Texts are read, never voiced; neither is a line with a slot, or a picture for a word.)
  const lines = [], people = JSON.parse(fs.readFileSync(new URL("../docs/city/rules.json", import.meta.url))).contacts.people;
  const faces = new Map(script.faces.flatMap((f) => [...Object.values(script.service[f]).flat(), ...Object.values(script.amounts[people[f].buys])].map((l) => [l.id, people[f].voice])));
  (function walk(v, key, mine) {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, key, mine));
    if (!v || typeof v !== "object") return;
    if (typeof v.t === "string") { if (!v.text_only && /[A-Za-z]/.test(v.t)) lines.push([v, mine || key === "you"]); return; }
    for (const [k, x] of Object.entries(v)) if (k !== "text" && k !== "amounts") walk(x, k, mine || key === "you");
  })(script, "", false);
  for (const [l, mine] of lines) {
    const voices = by.get(l.id) || [], face = faces.get(l.id);
    // (One of the known faces speaks in their own voice and no other.)
    if (face) { assert.deepEqual(voices, [face], `${l.id} ${l.t}`); continue; }
    assert.ok(voices.length >= 2, `${l.id} ${l.t}`);
    for (const v of voices) {
      assert.equal(Boolean(index.voices[v].player), mine, l.t);
      if (l.who?.sex) assert.equal(index.voices[v].sex, l.who.sex, l.t);
    }
  }
});

test("the known faces: every sum they can offer is a line, and their deed goes with a word of it", () => {
  const C = JSON.parse(fs.readFileSync(new URL("../docs/city/rules.json", import.meta.url))).contacts;
  assert.deepEqual(script.faces.slice().sort(), Object.keys(C.people).sort());
  for (const [kind, sums] of Object.entries(C.sums)) for (const n of sums) assert.ok(S.amountSay(kind, n, `$${n}`).id, `${kind} ${n}`);
  for (const f of script.faces) for (const m of ["greet_new", "greet", "who", "quote", "raise", "hold", "walk", "pay", "no", "nothing", "wrong_kind", "police", "weapon", "bye"]) assert.ok(script.service[f][m]?.length, `${f} ${m}`);
  for (const f of script.faces) for (const l of script.service[f].pay) assert.ok(l.beat !== undefined, l.t);
  for (const m of ["comply", "freeze", "flee", "empty"]) for (const l of script.service.till[m]) { assert.ok(l.beat !== undefined, l.t); assert.match(l.t.split(/\s+/)[l.beat], /^(open|there|take)/i); }
  const line = S.serviceSay("till", "comply", { seed: 1 }), at = S.beatAt(line, null, 3);
  assert.ok(at > 0 && at < 3, `${at}`); assert.equal(S.beatAt({ text: "No beat here" }, null, 3), 0);
});
