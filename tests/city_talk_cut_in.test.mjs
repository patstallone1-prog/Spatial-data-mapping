// What just happened beats what is being said (docs/179 section 10): the clip that is running is cut and the
// next begins within a tenth of a second, whether it is a blow, a choice of yours, a crime or the police; the
// choices are off the screen in the same frame; and a line whose moment has gone is not said late.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createTalkBar } from "../docs/city/talk-bar.mjs";
import { CUT_S } from "../docs/city/sound-levels.mjs";
import { serviceSay } from "../docs/city/npc-script.mjs";

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8"));
const script = file("npc-script.json"), voices = file("npc-voices.json"), FRAME = 0.05, SOON = 0.1;
//: Every line recorded, four seconds each, by one voice of each sex: so there is always a clip to cut.
const ids = []; (function walk(v) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (typeof v.t === "string") ids.push(v.id); else Object.values(v).forEach(walk); } })(script);
const some = (sex) => Object.keys(voices.voices).find((k) => voices.voices[k].sex === sex && voices.voices[k].age === "adult" && !voices.voices[k].player);
const all = { ...voices, parts: undefined, own: false, packs: [some("f"), some("m"), ...Object.keys(voices.voices).filter((k) => voices.voices[k].player)].map((voice) => ({ name: `all.${voice}`, voice, ids, at: ids.flatMap((_, i) => [i * 4, 4]) })) };

async function street(over = {}) {
  const c = { t: 0, said: [], done: [], shown: null, you: { x: 0, z: 0 }, warmed: new Set(), frames: [] };
  const person = { id: "lee", name: "Lee Park", sex: "female", age: 40, role: "resident", temper: over.temper || "joker" };
  c.people = [{ id: "lee", x: 0, z: -1.4, yaw: 0, person }, ...(over.more || [])];
  c.bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => (n === "npc-voices.json" ? all : file(n)), meta: async () => null, show: (q) => { c.shown = q; }, me: () => c.you, yaw: () => 0, speed: () => 0, people: () => c.people,
    sound: () => ({ on: true, warm: (url) => c.warmed.add(url), say: (q) => { const one = { key: q.key, t: c.t, id: ids[Math.round(q.offset / 4)], cut: null }; c.said.push(one); return { time: () => c.t - one.t, move() {}, stop: () => { one.cut ??= c.t; } }; } }),
    weather: () => "clear", hour: () => 12, personOf: (e) => e.person, self: () => ({ id: "!you", sex: "male", age: 30 }), talkTo: () => {}, letGo: () => {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null,
    street: () => ({ you: { x: 0, z: 0, yaw: 0, speed: 0, on: "foot", onWalk: true }, vehicles: [] }), can: () => true, deed: (d) => c.done.push([d, c.t]), fallout: (f) => c.done.push([f.does, c.t]), setting: () => c.how || null, ...over.v });
  await c.bar.loading;
  c.run = (s) => { for (const end = c.t + s - 1e-6; c.t < end;) { c.t = Math.round((c.t + FRAME) * 1000) / 1000; c.bar.frame(c.t, FRAME); } };
  c.by = (key) => c.said.filter((q) => q.key === key);
  c.word = (w) => c.shown.hints.findIndex((q) => q.word === w) + 1;
  c.run(FRAME); return c;
}
//: The last thing they were saying was cut, and the next begun, within a tenth of a second of ``at``.
function cutIn(c, key, at, what) {
  const [old, next] = c.by(key).slice(-2);
  assert.ok(old?.cut !== null && old.cut - at <= SOON + 1e-9, `${what}: the old clip was cut ${old?.cut === null ? "never" : `${old.cut - at} s after`}`);
  assert.ok(next.t - at <= SOON + 1e-9, `${what}: the new one began ${next.t - at} s after`); assert.equal(next.cut, null, what);
  return next;
}

test("a blow, a swing, a shove, a car, a shot, a crash: cut and cried out within a tenth of a second", async () => {
  for (const [kind, want] of [["punch", "punched"], ["swing", "fist"], ["shove", "shove"], ["shot", "shot"], ["crash", "crash"]]) {
    const c = await street(); assert.ok(c.bar.start(c.people[0], "work")); c.run(0.6);
    const at = c.t; c.bar.did(kind, { id: kind === "crash" ? null : "lee", x: 0, z: -1.4 }); c.run(0.1);
    const next = cutIn(c, "lee", at, kind); assert.equal(c.bar.state.phrases.at(-1).kind, want); assert.equal(c.bar.state.phrases.at(-1).line, next.id, kind);
    assert.equal(c.bar.talkingTo, null, "and that is the end of the talk"); assert.equal(c.shown.hints.length, 0);
  }
});
test("hit twice in a row, they cry out twice: nobody waits for a turn", async () => {
  const c = await street(); c.bar.did("punch", { id: "lee", x: 0, z: -1.4 }); c.run(1.2);
  const at = c.t; c.bar.did("punch", { id: "lee", x: 0, z: -1.4 }); c.run(0.1); cutIn(c, "lee", at, "the second blow");
});
test("a choice by its number: off the screen in the same frame, not back till you have said it, and nobody finishes first", async () => {
  const c = await street(); c.bar.start(c.people[0], "work"); c.run(2.8); assert.ok(c.shown.hints.length >= 3);
  const at = c.t, theirs = c.by("lee").at(-1); assert.equal(c.bar.pickNth(1), true);
  assert.equal(c.shown.hints.length, 0, "gone at once, before the next frame"); assert.equal(theirs.cut, at); assert.equal(c.by("!you").at(-1).t, at, "you speak at once");
  for (const until = at + 3.9; c.t < until;) { c.run(FRAME); assert.equal(c.shown.hints.length, 0, `back at ${c.t - at}`); }
  c.run(0.3); assert.ok(c.shown.hints.length, "and there are more as you finish"); c.run(3.9);
  // (Over your own line, too: picked again before it is done.)
  c.bar.pickNth(1); c.run(0.5); const mine = c.by("!you").at(-1); c.bar.state.until = 0; c.run(FRAME); const n = c.t; if (c.bar.pickNth(2)) { assert.equal(mine.cut, n); assert.equal(c.by("!you").at(-1).t, n); }
  assert.equal(c.bar.pickNth(6 + 3), false);
});
test("Attack is done as you say it, an insult's answer comes with what it costs you", async () => {
  const a = await street(); a.bar.start(a.people[0], "rent"); a.run(2.8); a.bar.state.conv.heat = 1; a.run(0.1); const at = a.t; a.bar.pick(a.bar.state.conv.all().find((q) => q.word === "Attack").id); assert.deepEqual(a.done, [["attack", at]]); assert.equal(a.shown.hints.length, 0);
  const b = await street({ temper: "hothead" }); b.bar.start(b.people[0], "rent"); b.bar.state.conv.heat = 1; b.run(2.8); b.bar.pick(b.bar.state.conv.all().find((q) => q.word === "Insult").id); assert.deepEqual(b.done, []); b.run(4.6);
  assert.deepEqual(b.done.map((q) => q[0]), ["swing"]); const answer = b.by("lee").at(-1); assert.ok(b.done[0][1] - answer.t <= SOON);
});
test("a robbery's words and an officer's cut in on whatever they were saying", async () => {
  const c = await street(); c.bar.start(c.people[0], "work"); c.run(0.6); const at = c.t;
  c.bar.tell("lee", c.people[0].person, serviceSay("robbed", "comply", { person: c.people[0].person }), c.people[0]); assert.equal(c.by("lee").at(-2).cut, at); assert.equal(c.by("lee").at(-1).t, at);
  const cop = { id: "officer:1", name: "Officer", age: 38, role: "police" }, say = (m) => c.bar.tell(cop.id, cop, serviceSay("police", m, { person: cop }), { x: 3, z: 0 }, { quiet: true });
  say("chase"); c.run(0.5); const now = c.t; say("arrest"); assert.equal(c.by(cop.id).at(-2).cut, now); assert.equal(c.by(cop.id).at(-1).t, now);
});
test("a line whose moment has gone is dropped, not said late; what goes with it is still done", async () => {
  const c = await street(); let given = 0; c.bar.later("lee", c.people[0].person, { id: ids[3], text: "Late." }, c.people[0], 0.2);
  const n = c.said.length; c.t += 5; c.bar.frame(c.t, FRAME); assert.equal(c.said.length, n, "nobody says it five seconds on");
  const d = await street({ v: { converse: () => ({ over: false, options: () => [{ id: "sell", word: "Sell goods", tone: 2 }], begin: () => ({ id: ids[0], text: "Yeah?" }), pick: () => ({ said: { id: ids[1], text: "Here." }, line: { id: ids[2], text: "Here's your money.", deed: () => { given += 1; } }, ends: false }) }) } });
  d.bar.start(d.people[0]); d.run(3); d.bar.pickNth(1); d.t += 30; d.bar.frame(d.t, FRAME); assert.equal(given, 1, "the money is in your hand all the same");
});
test("stopped by an officer, chased, in handcuffs: what you can say, for as long as it lasts", async () => {
  const c = await street(), cop = { id: "officer:1", name: "Officer", age: 38, role: "police" };
  c.how = { set: "stopped", who: cop, at: { id: cop.id, x: 1, z: 0 } }; c.run(0.1); { const w = c.shown.hints.map((q) => q.word); assert.equal(w.length, 4); assert.ok(w.includes("Say nothing") && w.includes("Ask why"), w.join()); }
  c.bar.pick("stopped.argue"); assert.ok(c.bar.midTalk("stopped")); c.run(6); assert.ok(script.choices.stopped.find((h) => h.word === "Argue").replies.some((l) => l.id === c.by(cop.id).at(-1).id));
  c.how = { ...c.how, set: "arrested" }; c.run(0.1); assert.ok(c.shown.hints.some((q) => q.word === "Ask lawyer")); assert.equal(c.shown.hints.length, 4);
  // (Said nothing: they are off the screen, and back a little later for as long as you are held.)
  c.bar.pick("quiet"); c.run(1); assert.equal(c.shown.hints.length, 0); c.run(16); assert.equal(c.shown.hints.length, 4); c.how = null; c.run(0.1); assert.equal(c.shown.hints.length, 0); assert.ok(!c.bar.midTalk("arrested"));
});
test("the cries of whoever is near are fetched before there is anything to cry about; a cut takes 60 ms at most", async () => {
  const c = await street(); c.run(3); assert.ok(c.warmed.size > 0); assert.ok(CUT_S <= 0.06);
});
test("the telephone rings: 1 answers and 2 lets it go, and either is off the screen at once", async () => {
  for (const n of [1, 2]) {
    const c = await street({ v: { callers: () => ["boss"], caller: () => ({ id: "call:boss:me", name: "Work", sex: null, age: 42, tone: "direct", role: "resident" }), random: () => 0 } });
    c.people.length = 0; c.bar.state.nextCall = c.t; c.run(2 * FRAME); assert.ok(c.bar.state.ringing, "it rings"); c.run(FRAME);
    assert.deepEqual(c.shown.hints.map((q) => q.word), ["Answer", "Ignore"]); assert.ok(c.bar.pickNth(n)); assert.equal(c.shown.hints.length, 0); assert.equal(Boolean(c.bar.state.call), n === 1); assert.ok(!c.bar.state.ringing);
  }
});
test("a number picks a choice and leaves the hand as it was: no slot is taken by 1 to 8 while there are choices, nor by a second press just after", () => {
  const src = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8"), from = src.indexOf("    if (/^[1-8]$/.test(e.key) && !panel"), end = src.indexOf("    // In court the arrows walk", from), at = { t: 0, up: 3, box: null, picked: [], slots: [] };
  assert.ok(from > 0 && end > from);
  const key = new Function("e", "at", `const panel = null, phoneUI = null, CHOSE_MS = 600, performance = { now: () => at.t }, clerk = { el: at.box, options: at.box }, clerkPick = (n) => { if (!at.box?.[n - 1]) return false; at.picked.push("box" + n); at.box = null; return true; }, talkBar = { get offered() { return at.up; }, pickNth: (n) => { if (n > at.up) return false; at.picked.push(n); at.up = 0; return true; } };
    let choseAt = at.chose ?? -Infinity; try {\n${src.slice(from, end)}\n } finally { at.chose = choseAt; } at.slots.push(Number(e.key));`), press = (k) => key({ key: String(k), preventDefault() {} }, at);
  press(7); press(5); assert.deepEqual([at.picked, at.slots], [[], []], "a number with no choice does nothing");
  press(2); assert.deepEqual([at.picked, at.slots], [[2], []]); at.t = 300; press(2); assert.deepEqual(at.slots, [], "pressed twice");
  at.t = 1200; press(2); assert.deepEqual(at.slots, [2], "and then the bar has its numbers back");
  at.box = ["a", "b"]; press(1); assert.deepEqual([at.picked, at.slots], [[2, "box1"], [2]]);
  assert.match(src, /body:has\(#city-say \.hints\) #city-bar \.slot:not\(\.hands\) em,body:has\(#city-clerk \.say\)[^{]*\{visibility:hidden\}/);
});
test("everything the page asks of the shop's floor is there to be asked (Check out once called a pay() that was not)", async () => {
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8"), src = fs.readFileSync(new URL("../docs/city/shop-floor.mjs", import.meta.url), "utf8");
  const given = src.slice(src.lastIndexOf("  return { room, fitted, pay")), asked = new Set([...view.matchAll(/\bfloor\.([a-zA-Z_]+)\(/g)].map((m) => m[1]));
  assert.ok(asked.has("pay")); for (const name of asked) assert.match(given, new RegExp(`\\b${name}\\b`), name);
});
