// A talk with anybody comes to an end by itself (docs/179 section 11): what you have said once is not offered again, nothing is
// said twice, no second subject is begun, and when there is nothing left they say so. Nobody talks of a thing that is not there,
// and whoever has nothing to do with you is talked to as a stranger. Every tree is walked to its end, for every kind of person.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CounterTalk } from "../docs/city/counter-talk.mjs";
import { FaceTalk } from "../docs/city/fence-talk.mjs";
import { TEMPERS, TONE_FAMILIES, setScript } from "../docs/city/npc-script.mjs";
import { createTalkBar } from "../docs/city/talk-bar.mjs";
import { Conversation, setOf } from "../docs/city/talk-run.mjs";
import { isOut } from "../docs/city/three.mjs";

const json = (n) => JSON.parse(readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8")), script = json("npc-script.json"); setScript(script);
const who = (i, more = {}) => ({ id: `npc:${i}`, name: "Dana Okafor", sex: i % 2 ? "f" : "m", age: 19 + (i * 7) % 60, tone: TONE_FAMILIES[i % 4], temper: TEMPERS[i % TEMPERS.length], job: ["barista", "police", null, "security_guard", "teacher"][i % 5], ...more });
const DONE = new Set(script.leave.done.map((l) => l.id)), MOST_PICKS = 12;

//: Walked to its end by ``choose``; says what was offered and said.
function walk(c, choose, at) {
  const offered = [], said = []; let last = null, n = 0;
  const hear = (l) => { if (l?.text) said.push(l.text); };
  for (; n < 40 && !c.over; n += 1) {
    const o = c.options(), next = o.filter((q) => !isOut(q)); assert.ok(next.length, `${at}: only the way out was left, and nobody said that was all`);
    const p = next[choose(n, next) % next.length]; if (!["giveup", "rob"].includes(p.does)) { assert.ok(!offered.includes(p.id), `${at}: ${p.id} again (${offered})`); offered.push(p.id); }
    last = c.pick(p.id); hear(last.said); hear(last.line); hear(last.after);
    if (last.favour) { const l = c.decided(last.favour.kind, { ok: true, verdict: n % 2 ? "argue" : "help", terms: { pay: 500 } }); hear(l); const e = c.close({ ends: false }); hear(e.after); if (e.after) last = e; }
  }
  assert.ok(c.over, `${at}: no end after ${n}: ${offered}`); assert.ok(n <= MOST_PICKS, `${at}: ${n} picks: ${offered}`);
  assert.equal(new Set(said).size, said.length, `${at}: said twice: ${said.filter((t, i) => said.indexOf(t) !== i)}`);
  return { last, offered, said };
}
const RANDOM = (k) => (n, next) => (k * 7919 + n * 104729 + next.length * k) >>> 3;
const subjects = (ids) => new Set(ids.map((id) => id.split(".")[0]).filter((t) => script.talk.some((q) => q.id === t)));

test("every subject, by every way through it, with every temper: to its end, nothing twice, no second subject", () => {
  let ends = 0;
  for (const t of script.talk) {
    const ways = []; (function go(hints, path) { for (const h of hints) { ways.push([...path, h.id]); if (h.then) go(h.then, [...path, h.id]); } })(t.hints, []);
    for (const way of ways) for (let i = 0; i < 5; i += 1) {
      const c = new Conversation({ who: who(i, t.id === "kid" ? { age: 9 } : {}), can: () => false, favours: false, ctx: { seed: i, hour: 13 } }); c.begin(t.id);
      const r = walk(c, (n, next) => Math.max(0, next.findIndex((q) => q.id === way[n])), `${t.id} ${way.at(-1)} ${i}`);
      assert.ok(subjects(r.offered).size <= 1, r.offered.join()); if (r.last.after) { ends += 1; assert.ok(DONE.has(r.last.after.id)); }
    }
  }
  assert.ok(ends > 300, `${ends} came to their end`);
});
test("everybody there is, however you go about it: it ends, and nothing comes back", () => {
  for (const set of [null, ...Object.keys(script.choices).filter((k) => !["counter", "face", "chased"].includes(k))]) for (let i = 0; i < 20; i += 1) for (let k = 0; k < 8; k += 1) for (const begun of [false, true]) {
    const c = new Conversation({ who: who(i, set === "kid" ? { age: 9 } : {}), set, can: (d) => d === "attack" || d === "threaten", favours: k % 2 === 0, ctx: { seed: `${i}|${k}`, hour: (i * 5) % 24, weather: i % 3 ? "clear" : "fog" } });
    if (begun) c.begin();
    const r = walk(c, RANDOM(k + i * 8 + 1), `${set} ${i} ${k} ${begun}`); assert.ok(subjects(r.offered).size <= 1, r.offered.join());
    if (!r.last.after) assert.ok(r.last.fallout || r.last.deed || r.last.ends, "over for what was done");
  }
});
test("behind a counter, and the known faces", () => {
  for (let i = 0; i < 30; i += 1) {
    const r = walk(new CounterTalk({ who: who(i), kind: ["cafe", "grocery", "pharmacy", "bar"][i % 4], met: true, can: () => false, ctx: { seed: i } }), RANDOM(i), `counter ${i}`); assert.ok(r.last.after || r.last.fallout);
    const f = new FaceTalk({ who: who(i, { name: "Fiona", face: "fiona", met: i % 2 === 0 }), ctx: { seed: i } }); f.begin(); assert.ok(DONE.has(walk(f, RANDOM(i), `face ${i}`).last.after.id));
  }
});
test("after you: you can always give up, and nothing else twice", () => {
  const c = new Conversation({ who: who(1), set: "chased", can: () => true, ctx: { seed: 1 } }), got = [];
  for (let n = 0; n < 8; n += 1) { const o = c.options(); assert.ok(o.some((q) => q.does === "giveup"), o.map((q) => q.word).join()); const p = o.find((q) => !isOut(q) && q.does !== "giveup"); if (p) { assert.ok(!got.includes(p.id)); got.push(p.id); c.pick(p.id); } }
  assert.equal(got.length, 3); assert.equal(c.over, false);
});
test("a stranger is a stranger, whatever their trade; what is between you is what the books say", () => {
  for (const job of ["police", "security_guard", "barista", "landlord", "manager", null]) assert.equal(setOf({ age: 30, job }), "street", String(job));
  for (const tie of ["coworker", "employer", "landlord"]) assert.equal(setOf({ age: 30, tie }), "friend", tie);
  assert.equal(setOf({ age: 30, job: "police", tie: "officer" }), "officer"); assert.equal(setOf({ age: 9, tie: "coworker" }), "kid");
});
//: What a talk would need in somebody's hand, on them, or beside them (the owner, 1 January 2027: an exchange about a cigarette).
const PROPS = /\b(cigarettes?|cigars?|a lighter|got a light|umbrella|clipboard|hold (this|my)|my (dog|coffee|sandwich|bag|hat|coat|jacket|scarf|shoes|sleeve)|(this|that) (dog|bag|hat|coat|jacket|wig|couch|statue|piano|goat|seagull|box|package|bench)|(nice|good|love the) (dog|bag|hat|coat|jacket))\b/i;
test("nobody speaks of a thing that is not there", () => {
  const bad = []; (function go(v, at) { if (Array.isArray(v)) return v.forEach((x) => go(x, at)); if (!v || typeof v !== "object") return; if (typeof v.t === "string") { if (PROPS.test(v.t)) bad.push(`${at}: ${v.t}`); return; } for (const [k, x] of Object.entries(v)) go(x, v.id || (at.length < 20 ? `${at}.${k}` : at)); })({ talk: script.talk, overheard: script.overheard, street: script.choices.street, friend: script.choices.friend, leave: script.leave }, "");
  assert.deepEqual(bad, []); assert.ok(!/cigarette/i.test(JSON.stringify(script)));
});

//: The bar itself: one person who stands before you, talked to till there is no more.
async function street(more = {}) {
  let t = 0; const shown = [], e = { id: "npc:3", x: 0, z: -1.4, yaw: 0, person: who(3, { temper: "chatty", job: null }) };
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => (n === "npc-script.json" ? script : null), show: (s) => shown.push(s), mayStart: () => false, me: () => ({ x: 0, z: 0 }), yaw: () => 0, speed: () => 0, people: () => [e], sound: () => null, weather: () => "clear", hour: () => 12,
    personOf: (q) => q.person, self: () => ({ id: "!you", sex: "female", age: 30 }), talkTo() {}, letGo() {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null, can: () => false, ...more });
  await bar.loading; return { bar, e, shown, run(s) { for (const to = t + s; t < to;) { t += 0.1; bar.frame(t, 0.1); } }, get last() { return shown.at(-1); } };
}
test("used up: they say that was all, the talk closes, and they are left be for some minutes", async () => {
  const s = await street(); s.run(0.3); assert.ok(s.bar.asks(s.e).length >= 2); assert.ok(s.bar.start(s.e));
  for (let n = 0; n < 40 && s.bar.talkingTo; n += 1) { s.run(1); const o = s.last.hints.find((h) => h.word !== "Leave"); if (o) s.bar.pick(o.id); }
  assert.equal(s.bar.talkingTo, null); assert.ok(s.shown.some((q) => q.line && script.leave.done.some((l) => l.t === q.line.text)), "they said so"); assert.deepEqual(s.last.hints, []);
  assert.deepEqual(s.bar.asks(s.e), []); assert.equal(s.bar.start(s.e), false); s.run(200); assert.deepEqual(s.bar.asks(s.e), []); s.run(120); assert.ok(s.bar.asks(s.e).length);
});
test("turned away in the middle and back: what was said is not offered again", async () => {
  const s = await street(); s.run(0.3); const first = s.bar.asks(s.e), insult = { id: "street.insult" }; s.bar.start(s.e, null, insult.id); s.run(8); s.bar.pick("go"); s.run(6); if (s.bar.talkingTo) s.bar.end();
  assert.ok(first.length); for (let n = 0; n < 5; n += 1) { s.run(1); assert.ok(!s.bar.asks(s.e).some((o) => o.id === insult.id)); }
});
test("stopped by an officer: what you have said to them stays said, for as long as it lasts", async () => {
  const s = await street({ setting: () => ({ set: "stopped", who: { id: "o:1", name: "Officer", age: 38, role: "police" }, at: { id: "o:1", x: 0, z: -1 } }) }), got = [];
  for (let n = 0; n < 60; n += 1) { s.run(2); const o = s.last?.hints.find((h) => h.id !== "quiet"); if (o) { assert.ok(!got.includes(o.id), `${o.id} again`); got.push(o.id); s.bar.pick(o.id); } }
  assert.ok(got.length >= 4, got.join()); assert.deepEqual(s.last.hints, []);
});
