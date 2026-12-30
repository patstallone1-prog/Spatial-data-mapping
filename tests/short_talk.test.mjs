// What people say in passing, and how many answers you are given (docs/197, asked for on 30 December 2026: "short annoyed
// phrases rather than full lines for momentary actions"; "a limit of 3 on each interaction plus the choice to not say
// anything"). Every kind of pop-up the code can make is made here, for many people and many moments of each.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { CounterTalk } from "../docs/city/counter-talk.mjs";
import { FaceTalk } from "../docs/city/fence-talk.mjs";
import { PASSING_WORDS, TEMPERS, addClips, passing, passingKinds, serviceSay, setScript, setVoices, speaksUp, temperOf, textMessage, wordsIn } from "../docs/city/npc-script.mjs";
import { PASSING, UNASKED, createManners } from "../docs/city/street-manners.mjs";
import { OWN_PHRASE_S, PHRASE_S, createTalkBar } from "../docs/city/talk-bar.mjs";
import { ASKS, Conversation } from "../docs/city/talk-run.mjs";
import { MOST, Three, isOut } from "../docs/city/three.mjs";
import { Choices, likely } from "../server/live/choices.mjs";
import { threeLawyers } from "../server/live/legal.mjs";

const file = (n) => JSON.parse(readFileSync(new URL(`../docs/city/${n}`, import.meta.url))), script = file("npc-script.json"), index = file("npc-voices.json");
setScript(script); setVoices(index); for (const p of index.parts) for (const pack of file(p).packs) addClips(pack);
const who = (i, more = {}) => ({ id: `npc:${i}`, name: `Lee ${i}`, sex: i % 2 ? "female" : "male", age: 19 + (i * 7) % 60, role: "resident", job: null, tone: "warm", standing: "stranger", ...more });
//: Three at the most, one way out, no word twice.
function fits(options, where) {
  const said = `${where}: ${options.map((o) => o.word).join(", ")}`, real = options.filter((o) => !isOut(o));
  assert.ok(real.length >= 1 && real.length <= MOST, said); assert.equal(options.length - real.length, 1, `a way out. ${said}`); assert.equal(new Set(options.map((o) => o.word.toLowerCase())).size, options.length, said);
  assert.ok(real.filter((o) => o.tone >= 4 && o.does !== "rob").length <= 2 && real.filter((o) => o.tone === 1).length <= 2, `not the same thing three times. ${said}`);
  return real.map((o) => o.word);
}

test("everything said in passing is a sound or one to four words, some for every moment and every temper", () => {
  for (const [kind, lines] of Object.entries(script.short)) {
    assert.ok(lines.length >= 4, kind);
    for (const l of lines) { assert.ok(wordsIn(l.t) >= 1 && wordsIn(l.t) <= PASSING_WORDS, `${kind}: ${l.t}`); assert.ok(l.g.every((g) => g >= 0 && g <= 3)); }
    for (let i = 0; i < 40; i += 1) for (let grade = 0; grade < 4; grade += 1) { const l = passing(kind, who(i), { grade, seed: i }); assert.ok(l && wordsIn(l.text) <= PASSING_WORDS, `${kind} ${grade}`); }
  }
  for (const [role, m] of [["witness", "run"], ["witness", "freeze"], ["police", "notice"], ["police", "bystander"]]) for (let i = 0; i < 20; i += 1) { const l = serviceSay(role, m, { person: who(i), seed: i }); assert.ok(wordsIn(l.text) <= PASSING_WORDS, `${role}.${m}: ${l.text}`); }
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => temperOf(who(i)))).size, TEMPERS.length);
});
test("how bad it was and who they are decide whether anything is said, and what", () => {
  const share = (kind, grade, f = () => true) => { let n = 0, of = 0; for (let i = 0; i < 1500; i += 1) if (f(who(i))) { of += 1; n += speaksUp(kind, grade, who(i), i); } return n / of; };
  assert.ok(share("brush", 0) < 0.2, "a shoulder brushed: mostly nothing"); assert.ok(share("run_past", 0) < 0.4); assert.ok(share("bump", 1) > 0.4 && share("bump", 1) < 0.9); assert.equal(share("bump", 2), 1); assert.equal(share("near_miss", 3), 1);
  assert.ok(share("bump", 1, (p) => temperOf(p) === "hothead") > 1.5 * share("bump", 1, (p) => temperOf(p) === "cold"));
  const words = (kind, grade) => new Set(Array.from({ length: 200 }, (_, i) => passing(kind, who(i), { grade, seed: i }).text)); const mild = words("bump", 0), bad = words("bump", 2);
  assert.ok(mild.size >= 4 && bad.size >= 5, `${mild.size} ${bad.size}`); assert.ok([...bad].some((t) => /idiot/i.test(t)), [...bad].join()); assert.ok(![...mild].some((t) => /idiot|fuck|asshole/i.test(t)), [...mild].join());
});
test("the same phrase is not heard again soon, from the same one or from the next", () => {
  const said = [], since = (id, t) => (text) => Math.min(Infinity, ...said.filter((q) => q.text === text).map((q) => (q.id === id ? (t - q.t) * PHRASE_S / OWN_PHRASE_S : t - q.t))); let again = 0;
  for (let k = 0; k < 120; k += 1) { const p = who(k % 12), t = k * 20, l = passing("bump", p, { grade: 1, seed: k, since: since(p.id, t) }), was = said.filter((q) => q.text === l.text).at(-1); if (was && t - was.t < PHRASE_S) again += 1; said.push({ id: p.id, text: l.text, t }); }
  assert.equal(again, 0); const one = said.filter((q) => q.id === "npc:0").slice(0, 8).map((q) => q.text); assert.equal(new Set(one).size, one.length, one.join(" "));
});
test("a phrase nobody has recorded in that voice is still said, as words on the screen", () => {
  const none = passingKinds().flatMap((k) => [0, 1, 2, 3].flatMap((grade) => Array.from({ length: 30 }, (_, i) => passing(k, who(i), { grade, seed: i })))).find((l) => l.id.startsWith("q")); assert.ok(none?.text);
});

test("every list of the people's: three and a way out, whoever, whenever, civil or not", () => {
  for (const set of Object.keys(script.choices)) for (const armed of [false, true]) {
    const three_ = new Set();
    for (let i = 0; i < 40; i += 1) {
      const p = who(i, set === "kid" ? { age: 9 } : {}), ctx = { seed: i, hour: (i * 5) % 24 }, can = (d) => (d === "rob" ? armed : i % 2 === 0 || d === "giveup");
      const c = set === "counter" ? new CounterTalk({ who: p, kind: "cafe", met: true, can, ctx }) : set === "face" ? new FaceTalk({ who: { ...p, name: "Fiona", face: "fiona", met: i % 2 === 0 }, goods: () => (i % 3 ? [] : [{ kind: "goods", id: "t1", name: "a watch" }]), ctx }) : new Conversation({ who: p, set, can, ctx });
      if (set === "face") c.begin();
      for (let turn = 0; turn < 5 && !c.over && !c.busy; turn += 1) {
        const o = c.options(), words = fits(o, `${set} ${i}.${turn}`); if (!turn) three_.add(words.join());
        assert.deepEqual(c.options().map((q) => q.id), o.map((q) => q.id), "the same for as long as nothing is said"); assert.ok(o.every((q, n) => !n || q.tone >= o[n - 1].tone), "politest first");
        if (!turn) { assert.ok(!o.some((q) => q.tone === 5 && !q.does?.startsWith("rob")), `nobody goes for a stranger out of nothing: ${words}`); for (const need of ["giveup", "checkout", "sell"]) if (c.all().some((q) => q.does === need || q.id === need)) assert.ok(o.some((q) => q.does === need || q.id === need), `${need}: ${words}`); }
        if (armed && c.all().some((q) => q.does === "rob")) assert.ok(o.some((q) => q.does === "rob"), words.join());
        const next = o.filter((q) => !isOut(q)); c.pick(next[(i + turn) % next.length].id);
      }
    }
    if (script.choices[set].filter((h) => !isOut(h) && !h.if && h.tone < 4 && h.does !== "checkout").length > MOST) assert.ok(three_.size >= 3, `${set}: not always the same three (${[...three_].join(" | ")})`);
  }
});
test("every talk in the street, every turn of it, every call and every text", () => {
  for (const t of script.talk) for (let i = 0; i < 12; i += 1) {
    const c = new Conversation({ who: who(i, t.id === "kid" ? { age: 9 } : {}), favours: true, can: () => i % 2 === 0, ctx: { seed: i, hour: 13 } }); if (!c.begin(t.id)) continue;
    for (let turn = 0; turn < 6 && !c.over && !c.busy; turn += 1) { const o = c.options(); fits(o, `${t.id} ${i}.${turn}`); const next = o.filter((q) => !isOut(q)); c.pick(next[(i * 3 + turn) % next.length].id); }
  }
  for (const { id } of script.calls) for (let i = 0; i < 8; i += 1) { const c = new Conversation({ who: who(i), call: id, ctx: { seed: i } }); c.begin(); for (let turn = 0; turn < 4 && !c.over; turn += 1) { const o = c.options(); fits(o, `call ${id}`); const next = o.filter((q) => !isOut(q)); c.pick(next[(i + turn) % next.length].id); } }
  const slots = new Proxy({}, { get: () => "something", has: () => true });
  for (const [kind, all] of Object.entries(script.text)) for (const event of new Set(all.map((t) => t.event))) for (let i = 0; i < 8; i += 1) {
    const t = textMessage(kind, { event, seed: i, slots }); assert.ok(t.hints.length <= MOST, `${kind}.${event}`);
    for (const need of [/^Buy time$/, /^Ask odds$/, /^Promise rent$/]) if (all.find((q) => q.id === t.id).hints.some((h) => need.test(h.word))) assert.ok(t.hints.some((h) => need.test(h.word)), `${kind}.${event}: ${t.hints.map((h) => h.word)}`);
  }
});
test("two who are met one after the other are not asked the same three things", () => {
  const seen = new Map(); for (let i = 0; i < 60; i += 1) { const c = new Conversation({ who: who(i), favours: true, can: () => false, ctx: { seed: i, hour: 13 } }); const w = c.options().map((o) => o.word).join(); seen.set(w, (seen.get(w) || 0) + 1); }
  assert.ok(seen.size >= 12, [...seen.keys()].join(" | ")); assert.ok(Math.max(...seen.values()) <= 15, JSON.stringify([...seen]));
});
test("what was not shown comes in its turn: every answer there is can be reached", () => {
  for (const set of ["street", "officer", "stopped", "crash", "doctor", "medic", "driver", "banker", "hurt"]) {
    const all = script.choices[set].filter((h) => !isOut(h) && !h.if && h.does !== "rob"), T = new Three(), got = new Set(), list = [...all, { id: "go", word: "Leave", tone: 3, does: "go" }];
    for (let turn = 0; turn < 12; turn += 1) for (const o of T.of(String(turn), list, { set, seed: 1, turn, heat: turn > 6 ? 1 : 0 })) got.add(o.word);
    for (const h of all) assert.ok(got.has(h.word), `${set}: ${h.word} never came up (${[...got]})`);
  }
  const c = new Conversation({ who: who(1), favours: true, can: () => true, ctx: { seed: 1 } }); c.pick(c.all().find((o) => o.does === "help").id); const first = c.options(); fits(first, "help"); c.pick("more"); fits(c.options(), "help, more");
  assert.equal(new Set([...first, ...c.options()].filter((o) => o.id.startsWith("ask:")).map((o) => o.id)).size, ASKS.length);
});

test("the pop-ups of doors, cars, tills, fines: never more than three, the rest behind one of them, and only lists to choose out of are lists", async () => {
  for (let n = 1; n <= 9; n += 1) {
    const P = { at: { x: 0, z: 0 }, now: () => 0, notify() {} }, C = (P.choices = new Choices(P)), ran = [], got = new Set();
    const up = () => C.ask({ id: "any", title: "What now?", options: Array.from({ length: n }, (_, k) => ({ id: `o${k}`, word: `Do ${k}`, off: k === 1 && n > 4 ? "Not now" : null, run: () => { ran.push(k); return { ok: true }; } })) }); up();
    for (let k = 0; k < 9 && C.open; k += 1) { const s = C.snapshot(); assert.ok(s.options.length <= MOST && s.leave, JSON.stringify(s)); s.options.forEach((o) => got.add(o.id)); if (!s.options.some((o) => o.id === "other")) break; await C.choose("other"); }
    got.delete("other"); assert.ok(got.size >= (n > 4 ? n - 1 : n), `${n}: all that can be done in the end (${got.size})`);
  }
  assert.deepEqual(likely([{ id: "a", word: "A" }, null, { id: "b", word: "B", off: "no" }, { id: "c", word: "C" }, { id: "d", word: "D" }]).map((o) => o.id), ["a", "c", "d"]);
  // (Which are lists is said where they are made, and these are all: the menu and what goes back out of your bag.)
  const at = new URL("../server/live/", import.meta.url), menus = readdirSync(at).filter((f) => f.endsWith(".mjs")).flatMap((f) => [...readFileSync(new URL(f, at), "utf8").matchAll(/ask\(\{ id: "(\w+)", menu: true/g)].map((m) => m[1]));
  assert.deepEqual(menus.sort(), ["back", "menu"]);
  const L = (id, won, off) => ({ id, name: id, what: `won ${won} of 10`, off }), list = [L("free", 3), L("a", 5), L("b", 9), L("c", 6), L("d", 7), L("dear", 10, "Too dear")], picked = threeLawyers(list).map((l) => l.id);
  assert.equal(picked.length, MOST); assert.ok(picked.includes("free") && picked.includes("b") && !picked.includes("dear"), picked.join());
});

//: A crowded pavement, walked, then run along, then pushed through; what everybody says is counted.
const r = ((s) => () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648))(7);
const CROWD = Array.from({ length: 260 }, (_, k) => { const p = who(k); return { id: p.id, x: -1.9 + r() * 3.8, z: -k * 3.2 - 5, yaw: r() * 6.3, person: p }; });
async function walk({ speed, minutes, x = 0, still = true }) {
  let t = 0; const heard = [], v = (z) => CROWD.filter((e) => Math.abs(e.z - z) < 22 && (still || Math.abs(e.x - x) > 0.7)), at = () => ({ x, z: -((speed * t) % 820), yaw: 0 });
  const bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => file(n), meta: async () => null, show: () => {}, unasked: UNASKED.unreal, mayStart: () => true, me: at, yaw: () => 0, speed: () => speed, people: () => v(at().z), sound: () => null, weather: () => "clear", hour: () => 12,
    personOf: (e) => e.person, self: () => ({ id: "!you", sex: "female", age: 30 }), talkTo() {}, letGo() {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null, street: () => ({ you: { ...at(), speed, on: "foot", onWalk: true }, vehicles: [] }), can: () => false, deed() {}, fallout() {} });
  await bar.loading; const seen = new Set(); let talks = 0, was = null;
  while (t < minutes * 60) { t += 0.1; bar.frame(t, 0.1); if (bar.talkingTo && bar.talkingTo !== was) talks += 1; was = bar.talkingTo; for (const q of bar.state.phrases) if (!seen.has(q)) { seen.add(q); heard.push({ ...q }); } if (Math.round(t * 10) % 50 === 0) await null; }
  return { heard, talks, passed: heard.filter((q) => PASSING.has(q.kind)).length };
}
test("a walk, a run and a shove through a crowd: a word here and there, never a sentence, never the same one twice running", async () => {
  const walked = await walk({ speed: 1.4, minutes: 6, still: false }), ran = await walk({ speed: 5.5, minutes: 6, still: false }), pushed = await walk({ speed: 4, minutes: 3 });
  if (process.env.SHOW) for (const [k, w] of Object.entries({ walked, ran, pushed })) console.log(k, w.talks, w.heard.map((q) => `${q.kind}${q.grade} ${q.text}`).join(" | "));
  for (const [k, w] of Object.entries({ walked, ran, pushed })) {
    assert.equal(w.talks, 0, k); for (const q of w.heard) assert.ok(wordsIn(q.text) <= PASSING_WORDS, `${k}: ${q.text}`);
    for (let i = 0; i < w.heard.length; i += 1) for (let j = i + 1; j < w.heard.length && w.heard[j].t - w.heard[i].t < 60; j += 1) assert.notEqual(w.heard[i].text, w.heard[j].text, `${k}: ${w.heard[i].text} twice in a minute`);
  }
  assert.ok(walked.heard.length <= 12, `walked by: ${walked.heard.length} in six minutes`); assert.ok(ran.heard.length > walked.heard.length && ran.heard.length <= 30, `run past: ${ran.heard.length}`); assert.ok(pushed.heard.filter((q) => q.kind.startsWith("bump")).length >= 5, `into them: ${pushed.heard.length}`);
});
test("a car: close by, too close, over somebody; the one it hits cries out, then one who saw it", () => {
  const said = (speed, x) => { const M = createManners(), out = []; for (let t = 0; t < 3; t += 0.05) out.push(...M.step({ t, you: { x: 0, z: 6 - speed * t, yaw: 0, speed, on: "car" }, people: [{ id: "a", x, z: 0, yaw: 0 }], vehicles: [] })); return out.map((q) => [q.kind, q.grade]); };
  assert.deepEqual(said(8, 2.6), [["drive_by", 0]]); assert.deepEqual(said(13, 2.6), [["drive_by", 1]]); assert.deepEqual(said(5, 1.7), [["near_miss", 1]]); assert.deepEqual(said(8, 1.7), [["near_miss", 2]]); assert.deepEqual(said(13, 1.7), [["near_miss", 3]]);
  const M = createManners(), people = [{ id: "a", x: 0, z: -2, yaw: 0, down: true }, { id: "b", x: 4, z: -2, yaw: 0 }], out = []; M.did("ran_over", { id: "a", x: 0, z: -2 });
  for (let t = 0; t < 4; t += 0.05) out.push(...M.step({ t, you: { x: 0, z: 0, yaw: 0, speed: 0, on: "car" }, people, vehicles: [] }).map((q) => [q.kind, q.who.id, q.grade]));
  assert.deepEqual(out.slice(0, 2), [["knocked", "a", 3], ["ran_over", "b", 3]]);
});
