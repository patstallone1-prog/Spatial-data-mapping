// Nobody waits in a talk (the owner, 2 January 2027: "as soon as I hit a npc interaction button it should start getting ready the
// possible replies to be ready when I'm done"). Every line recorded, four seconds each; measured frame by frame.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createTalkBar } from "../docs/city/talk-bar.mjs";
import { UNASKED } from "../docs/city/street-manners.mjs";

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8")), script = file("npc-script.json"), voices = file("npc-voices.json"), FRAME = 0.02, LINE_S = 4;
const ids = []; (function walk(v) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (typeof v.t === "string") ids.push(v.id); else Object.values(v).forEach(walk); } })(script);
const some = (sex) => Object.keys(voices.voices).find((k) => voices.voices[k].sex === sex && voices.voices[k].age === "adult" && !voices.voices[k].player);
const all = { ...voices, parts: undefined, own: false, packs: [some("f"), some("m"), ...Object.keys(voices.voices).filter((k) => voices.voices[k].player)].map((voice) => ({ name: `all.${voice}`, voice, ids, at: ids.flatMap((_, i) => [i * LINE_S, LINE_S]) })) };

async function talk(unasked = UNASKED.unreal, id = "lee") {
  const c = { t: 0, said: [], shown: null, asked: new Map(), n: 0 }, person = { id, name: "Lee Park", sex: "female", age: 40, role: "resident", temper: "joker" };
  const e = { id, x: 0, z: -1.4, yaw: 0, person }, idOf = (q) => ids[Math.round(q.offset / LINE_S)];
  c.bar = createTalkBar({ h: null, base: "http://localhost/city/", load: async (n) => (n === "npc-voices.json" ? all : file(n)), meta: async () => null, show: (q) => { c.shown = q; }, me: () => ({ x: 0, z: 0 }), yaw: () => 0, speed: () => 0, people: () => [e], unasked, facing: () => e,
    sound: () => ({ on: true, ahead: (q) => { const k = `${q.key}|${idOf(q)}`; if (!c.asked.has(k)) c.asked.set(k, { t: c.t, n: (c.n += 1) }); return c.asked.get(k).n; }, say: (q) => { const one = { key: q.key, t: c.t, id: idOf(q) }; c.said.push(one); return { time: () => c.t - one.t, move() {}, stop() {} }; } }),
    weather: () => "clear", hour: () => 12, personOf: (q) => q.person, self: () => ({ id: "!you", sex: "male", age: 30 }), talkTo() {}, letGo() {}, fmt: String, onPhone: () => false, free: () => true, callers: () => [], caller: () => null, askFavour: async () => ({ ok: true, verdict: "help" }),
    street: () => ({ you: { x: 0, z: 0, yaw: 0, speed: 0, on: "foot", onWalk: true }, vehicles: [] }), can: () => false, deed() {}, fallout() {}, setting: () => null });
  await c.bar.loading; c.entry = e;
  c.run = (s) => { for (const end = c.t + s - 1e-6; c.t < end;) { c.t = Math.round((c.t + FRAME) * 1000) / 1000; c.bar.frame(c.t, FRAME); } };
  c.until = (is, most = 15) => { const from = c.t; while (!is() && c.t - from < most) c.run(FRAME); return c.t; };
  c.run(FRAME); return c;
}

test("what you may say next stands there as you finish speaking, already fetched, and they answer without a pause", async () => {
  const rows = [];
  for (const unasked of [UNASKED.page, UNASKED.unreal]) for (let who = 0; who < 8; who += 1) {
    const c = await talk(unasked, `lee${who}`); assert.ok(c.bar.start(c.entry)); c.run(0.3);
    for (let turn = 0; turn < 3; turn += 1) {
      c.until(() => c.shown.hints.length > 1 && c.bar.state.conv); if (!c.bar.state.conv) break;
      const o = c.shown.hints.find((h) => !["leave", "nevermind", "back", "more"].includes(h.id) && !/favour|rob/.test(h.id)); if (!o) break;
      const at = c.t, n = c.said.length; c.bar.pick(o.id);
      const mine = c.said.slice(n).find((q) => q.key === "!you"); if (!mine) continue;
      assert.ok(mine.t - at <= FRAME, "you speak at once"); const done = mine.t + LINE_S; let stands = null, answers = null;
      c.until(() => { if (c.shown.hints.length && stands === null && c.t > at + FRAME) stands = c.t; answers ??= c.said.slice(n).find((q) => q.key === c.entry.id)?.t ?? null; return (stands !== null && answers !== null) || !c.bar.state.conv; });
      if (!c.bar.state.conv || stands === null) break;
      rows.push({ choices: stands - done, answer: answers - done });
      assert.ok(Math.abs(stands - done) <= 0.1, `the choices ${(stands - done).toFixed(2)} s after you were done`);
      assert.ok(answers - done <= 0.1 && answers - done >= -0.15, `their answer ${(answers - done).toFixed(2)} s after you were done`);
      // (Fetched long before: as you picked, not as they came up.)
      for (const h of c.shown.hints) if (h.n) { const a = [...c.asked.values()].find((q) => q.n === h.n); assert.ok(a.t <= at + FRAME + 1e-9, `${h.word}: fetched ${(a.t - at).toFixed(2)} s after the press`); }
    }
  }
  assert.ok(rows.length >= 8, `${rows.length} turns`); if (process.env.TELL) console.log(JSON.stringify(rows));
});

test("what you begin a talk with is fetched while you only stand before them", async () => {
  const c = await talk(); c.run(1); const begin = c.bar.asks(c.entry); assert.ok(begin.length);
  let met = 0; for (const o of begin) { const k = await talk(); k.run(1); const before = new Set(k.asked.keys()); if (!k.bar.start(k.entry, null, o.id)) continue; const mine = k.said.find((q) => q.key === "!you"); if (!mine) continue; assert.ok(before.has(`!you|${mine.id}`), `${o.id}: not fetched`); met += 1; }
  assert.ok(met > 0);
});

test("what you do is in the very next snapshot: the helper steps at once after it, but not for what only asks, nor twice at once", async () => {
  const { LiveSidecar } = await import("../server/live/serve.mjs"); let t = 1000, steps = 0;
  const s = Object.assign(Object.create(LiveSidecar.prototype), { ready: true, now: () => t, log() {}, step() { this.steppedAt = t; steps += 1; }, city: { play: { act: async () => ({ ok: true }) } } });
  await s.command({ act: "pick", id: "a" }); assert.equal(steps, 1); await s.command({ act: "pick", id: "b" }); assert.equal(steps, 1, "not twice at once");
  t += 40; await s.command({ act: "cars" }); assert.equal(steps, 1, "only asked"); await s.command({ act: "blow" }); assert.equal(steps, 2);
});
