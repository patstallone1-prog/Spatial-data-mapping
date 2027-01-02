// Who starts on you in the street, and that nothing said is lost or late (play test, 29 December 2026: "people were
// talking to me a lot and were delayed"; "my words either didn't come out or were delayed"). docs/city/talk-bar.mjs
// with the numbers of street-manners.mjs UNASKED.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { wordsIn } from "../docs/city/npc-script.mjs";
import { DID, PASSING, UNASKED } from "../docs/city/street-manners.mjs";
import { CAPTION_WAIT_S, createTalkBar } from "../docs/city/talk-bar.mjs";

const file = (name) => JSON.parse(readFileSync(new URL(`../docs/city/${name}`, import.meta.url)));
const files = new Map(), load = async (n) => { if (!files.has(n)) files.set(n, file(n)); return files.get(n); };
const FRAME = 0.1, rnd = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

//: A street: ``c.people(t)``, ``c.you(t)``. ``c.file``: how a recording comes: seconds late, or "never", "bad".
async function street({ unasked = UNASKED.unreal, people = () => [], you = () => ({ x: 0, z: 0, yaw: 0, speed: 0 }), late = 0, ...over } = {}) {
  const c = { t: 0, said: [], started: [], shown: { line: null, hints: [] }, lines: [], open: false, late, waiting: [], ahead: [] };
  const say = (q) => { const one = { key: q.key, url: q.url, offset: q.offset, asked: c.t, at: null, cut: null, length: q.length / (q.rate || 1), db: q.db }; c.said.push(one);
    if (c.late === "bad") c.waiting.push({ t: c.t, run: q.onfail }); else if (c.late !== "never") { const go = () => { if (one.cut !== null || !q.wanted()) return; one.at = c.t; q.onstart(); }; if (c.late) c.waiting.push({ t: c.t + c.late, run: go }); else go(); }
    return { time: () => (one.at === null ? 0 : c.t - one.at), move() {}, stop: () => { one.cut ??= c.t; } }; };
  c.bar = createTalkBar({ h: null, base: "http://localhost/city/", load, meta: async () => null, show: (q) => { c.shown = q; if (q.line && q.line.text !== c.lines.at(-1)?.text) c.lines.push({ t: c.t, ...q.line }); }, unasked, mayStart: () => !c.open,
    me: () => you(c.t), yaw: () => you(c.t).yaw || 0, speed: () => you(c.t).speed || 0, people: () => people(c.t), sound: () => ({ on: true, say, ahead: (q) => { c.ahead.push(q); return c.ahead.length; } }), weather: () => "clear", hour: () => 12,
    personOf: (e) => e.person, self: () => ({ id: "!you", sex: "female", age: 30 }), talkTo: (w) => { if (c.started.at(-1)?.id !== w.id || !c.in) c.started.push({ id: w.id, t: c.t }); c.in = true; }, letGo: () => { c.in = false; }, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null,
    street: () => ({ you: { ...you(c.t), on: "foot", onWalk: true, ...(over.manner || {}) }, vehicles: [] }), can: () => true, deed: () => {}, askFavour: async () => ({ ok: true, verdict: "refuse" }), fallout: () => {}, ...over.v });
  await c.bar.loading;
  c.frame = (dt = FRAME) => { c.t += dt; for (const w of c.waiting.splice(0)) if (w.t <= c.t) w.run?.(); else c.waiting.push(w); c.bar.frame(c.t, dt); };
  c.run = async (s) => { for (const end = c.t + s; c.t < end;) { c.frame(); await null; } };
  return c;
}
const by = (id, x, z, more = {}) => ({ id, x, z, yaw: 0, person: { id, name: `Lee ${id}`, sex: "female", age: 25 + (id.charCodeAt(1) % 40), role: "resident", tone: "warm" }, ...more });
//: What each line said is, by its id in the script.
const saidOf = (c) => c.bar.state.phrases.map((q) => q.kind);          // (each thing said in passing, by what it was said of)

//: A busy pavement along -z, ten minutes: people stood about, and people coming the other way, some of them into you.
function crowd(seed) {
  const r = rnd(seed), stood = Array.from({ length: 60 }, (_, k) => by(`s${k}`, 0.9 + r() * 1.6, -k * 14 - 6, { yaw: r() * 6 })), walks = Array.from({ length: 90 }, (_, k) => ({ id: `w${k}`, x: -1.6 + r() * 2.4, from: -k * 18 - 20, v: 1.1 + r() * 0.5 }));
  return (z, t) => [...stood, ...walks.map((w) => by(w.id, w.x, w.from + w.v * t, { moving: true, speed: w.v, yaw: Math.PI }))].filter((e) => Math.abs(e.z - z) < 25);
}

test("ten minutes of walking down a busy pavement: nobody starts a talk, and hardly anybody has a remark", async () => {
  const all = {};
  for (const [host, unasked] of Object.entries(UNASKED)) {
    const near = crowd(3), you = (t) => ({ x: 0, z: -1.4 * t, yaw: 0, speed: 1.4 }), c = await street({ unasked, you, people: (t) => near(you(t).z, t) });
    await c.run(600); const kinds = saidOf(c);
    assert.equal(c.started.length, 0, "nobody starts a talk with somebody who walks by"); all[host] = { rare: kinds.filter((k) => !DID.has(k) && !PASSING.has(k)).length, passed: kinds.filter((k) => PASSING.has(k)).length, did: kinds.length };
    for (const q of c.bar.state.phrases) assert.ok(wordsIn(q.text) <= 4, q.text);
  }
  assert.ok(all.unreal.rare <= Math.ceil(600 / UNASKED.unreal.between_s) && all.unreal.passed <= 20, JSON.stringify(all));
});
test("ten minutes stood still among people: one at a time, after some seconds, and not again for minutes", async () => {
  const people = () => [by("a", 0, -1.4), by("b", 0.8, -1.5), by("c", -0.8, -1.7), by("d", 0.3, -2)], c = await street({ people });
  let begun = 0; for (let k = 0; k < 6000; k += 1) { c.frame(); await null; if (c.bar.talkingTo && c.shown.hints.length) { begun += 1; c.bar.end(); } }
  assert.ok(begun <= 1, `${begun} talks at one stop`); assert.ok(c.started[0].t >= UNASKED.unreal.stand_s, `after ${c.started[0]?.t} s`);
  // (Turned and turned again, each time to somebody: still minutes between them.)
  const d = await street({ people: () => [by("a", 0, -1.4), by("b", 1.4, 0), by("c", 0, 1.4), by("d", -1.4, 0)], you: (t) => ({ x: 0, z: 0, speed: 0, yaw: Math.floor(t / 20) * Math.PI / 2 }) }); let kept = [];
  for (let k = 0; k < 6000; k += 1) { d.frame(); await null; if (d.bar.talkingTo) { kept.push(d.t); d.bar.end(); } }
  const kinds = saidOf(d).filter((k) => !DID.has(k)); assert.ok(kept.length + kinds.length <= 3, `${kept.length} talks and ${kinds} in ten minutes`); for (let i = 1; i < kept.length; i += 1) assert.ok(kept[i] - kept[i - 1] >= UNASKED.unreal.between_s);
});
test("never while a pop-up, a shop, a call or the phone is up; and what you do to them is always answered", async () => {
  const people = () => [by("a", 0, -1.4)], c = await street({ people }); c.open = true; await c.run(120); assert.equal(c.started.length, 0); assert.equal(c.said.length, 0, "not a word");
  for (const [done, want] of [["punch", "punched"], ["shove", "shove"], ["swing", "fist"], ["shot", "shot"]]) { const n = saidOf(c).length; c.bar.did(done, { id: "a", x: 0, z: -1.4 }); await c.run(8); assert.ok(saidOf(c).length > n, done); assert.ok(saidOf(c).includes(want), want); }
});
test("a gun in your hand: they cry out, and not one after another every three seconds", async () => {
  const people = () => Array.from({ length: 12 }, (_, k) => by(`g${k}`, Math.cos(k) * 5, Math.sin(k) * 5, { yaw: Math.atan2(Math.cos(k), Math.sin(k)) })), c = await street({ people, manner: { armed: "gun" } });
  await c.run(60); const n = saidOf(c).filter((k) => k === "gun_out").length; assert.ok(n >= 2 && n <= 1 + 60 / UNASKED.unreal.armed_s, `${n} in a minute`);
});
test("talk between others: heard now and then, quieter than talk with you, and not written over your screen", async () => {
  const pair = (k) => [by(`p${k}m`, 2 + k, -2, { talking: true, chat: { id: `chat${k}`, with: [`q${k}m`] } }), by(`q${k}m`, 2.6 + k, -2, {})], people = () => [0, 1, 2, 3].flatMap(pair), c = await street({ people });
  await c.run(20); assert.ok(c.said.length >= 2, "they are heard"); assert.equal(new Set(c.said.map((q) => q.key[1])).size, 1, "one lot at a time"); assert.equal(c.lines.length, 0, "nothing on the screen");
  const p = await street({ people, unasked: UNASKED.page }); await p.run(20); assert.ok(c.said[0].db < p.said[0].db - 3);
});

//: A talk with somebody, picked through to its end: each pick with your line, when it came, and their answer.
async function talk(c, picks, choose) {
  const rows = []; assert.ok(c.bar.start(c.bar && by("a", 0, -1.4)));
  for (let i = 0; i < picks; i += 1) {
    for (let k = 0; k < 200 && !c.shown.hints.length && c.bar.talkingTo; k += 1) await c.run(FRAME);
    if (!c.shown.hints.length) break;
    const h = choose(c.shown.hints, i), t = c.t, n = c.said.length, w = c.lines.length; c.bar.pick(h.id); const mine = c.said.slice(n).find((q) => q.key === "!you"); await c.run(16);
    rows.push({ word: h.word, t, h, mine, answer: c.said.slice(n).find((q) => q.key === "a"), text: c.lines.slice(w) });
  }
  return rows;
}
test("every answer you can pick is said at the press, and is answered: the file quick, late, bad or never there, and the game stood still", async () => {
  for (const late of [0, 0.4, 1.1, "bad", "never"]) for (let seed = 1; seed <= 8; seed += 1) {
    const r = rnd(seed), c = await street({ people: () => [by("a", 0, -1.4)], late }), rows = await talk(c, 5, (hints) => hints[Math.floor(r() * hints.length)]);
    assert.ok(rows.length >= 1);
    for (const q of rows) {
      const what = `${q.word} (${late})`; if (["Ask favor", "Rob"].includes(q.word)) continue;           // (opens what you can ask; a robbery has words of its own)
      if (q.mine) assert.equal(q.mine.asked, q.t, `${what}: asked for at the press`);
      const said = q.text.find((l) => l.me), theirs = q.text.find((l) => !l.me); assert.ok(said, `${what}: your words are shown`);
      assert.ok(said.t - q.t <= CAPTION_WAIT_S + 2 * FRAME, `${what}: shown ${said.t - q.t} s after`); if (q.mine?.at) assert.ok(Math.abs(said.t - q.mine.at) <= 2 * FRAME || late > CAPTION_WAIT_S, `${what}: with the voice`);
      if (["Attack", "Rob"].includes(q.word)) continue;
      assert.ok(theirs, `${what}: they answer`); const over = Math.max(q.mine?.at ?? 0, q.t) + (q.mine?.length ?? 2);
      if (q.answer && q.mine) assert.ok(q.answer.asked >= over - 0.08 - 2 * FRAME && q.answer.asked - over < 2.2, `${what}: their answer ${(q.answer.asked - over).toFixed(2)} s after your line`);
    }
  }
});
test("the game stood still for three seconds in the middle of your line: they answer all the same", async () => {
  const c = await street({ people: () => [by("a", 0, -1.4)] }); c.bar.start(by("a", 0, -1.4)); await c.run(6); const n = c.said.length; c.bar.pick(c.shown.hints[0].id); c.frame(); c.frame(5); await c.run(1);
  assert.deepEqual(c.said.slice(n).map((q) => q.key), ["!you", "a"]);
});
test("walked off as you said it: what you asked is still answered, and the talk is over", async () => {
  let far = false; const c = await street({ people: () => [by("a", 0, far ? -6 : -1.4)] }); c.bar.start(by("a", 0, -1.4)); await c.run(6); const n = c.said.length; c.bar.pick(c.shown.hints[0].id); far = true; await c.run(6);
  assert.equal(c.bar.talkingTo, null); assert.ok(c.said.slice(n).some((q) => q.key === "a"));
});
test("what you may say is fetched as it is offered, and so are the first words of whoever you face", async () => {
  const e = by("a", 0, -1.4), c = await street({ people: () => [e], v: { facing: () => e } }); await c.run(1); assert.equal(c.ahead[0].key, "a"); assert.ok(c.ahead.slice(1).every((q) => q.key === "!you"), "and what you might begin with");
  const first = c.ahead[0]; c.bar.start(e); assert.deepEqual([c.said.at(-1).url, c.said.at(-1).offset], [first.url, first.offset], "and those are what they say"); await c.run(6);
  assert.ok(c.shown.hints.length >= 3); const with_n = c.shown.hints.filter((h) => h.n); assert.ok(with_n.length >= c.shown.hints.length - 1, JSON.stringify(c.shown.hints));
  const h = with_n[0], got = c.ahead[h.n - 1]; c.bar.pick(h.id); const mine = c.said.at(-1); assert.deepEqual([mine.key, mine.url, mine.offset], ["!you", got.url, got.offset]); assert.match(mine.url, /player_f/); assert.ok(c.ahead.some((q) => q.key === "a" && q !== first), "their answer is fetched while you speak");
});
test("a talk you begin yourself with one of the things to ask", async () => {
  const e = by("a", 0, -1.4), c = await street({ people: () => [e] }); await c.run(0.3); const asks = c.bar.asks(e); assert.ok(asks.length >= 2 && !asks.some((q) => /Attack|Threaten|Leave|Rob/.test(q.word)), JSON.stringify(asks));
  assert.ok(c.bar.start(e, null, asks[0].id)); assert.equal(c.said.at(-1).key, "!you", "you speak first"); await c.run(8); assert.equal(c.said.at(-1).key, "a"); assert.ok(c.shown.hints.length >= 3);
});
test("the choices stay as long as you stand there, and are three at the most and a way out", async () => {
  const c = await street({ people: () => [by("a", 0, -1.4)] }); c.bar.start(by("a", 0, -1.4)); await c.run(6); const n = c.shown.hints.length; assert.ok(n >= 3 && n <= 4); await c.run(60); assert.equal(c.shown.hints.length, n);
});
