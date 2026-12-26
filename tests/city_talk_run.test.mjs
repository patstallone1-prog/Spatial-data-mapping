// Talking is picked, not typed (docs/163): one-word hints, a whole line said, an answer out of the
// people's script; the same for texts, which the world keeps. Nothing asks a model.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { setScript } from "../docs/city/npc-script.mjs";
import { ASKS, Conversation } from "../docs/city/talk-run.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const R = loadRules(json("../docs/city/rules.json"));
const script = json("../docs/city/npc-script.json");
setScript(script);
const who = (over = {}) => ({ id: "p:17", name: "Dana Okafor", sex: "f", age: 34, tone: "direct", role: "resident", job: "barista", ...over });

test("every talk is one-word hints and always a way out, and comes to an end", () => {
  for (let k = 0; k < 300; k += 1) {
    const c = new Conversation({ who: who({ id: `p:${k}`, tone: ["reserved", "warm", "direct", "expressive"][k % 4], age: 9 + (k * 7) % 75 }), favours: true, ctx: { seed: k, hour: k % 24, weather: ["fog", "wind", "rain", "sun", "clear"][k % 5] } });
    assert.ok(c.begin().text);
    for (let i = 0; i < 12 && !c.over; i += 1) {
      const o = c.options();
      assert.ok(o.length >= 2 && o.length <= 6, JSON.stringify(o));
      for (const x of o) assert.ok(x.word.split(" ").length <= 2 && x.word.length < 16, x.word);
      assert.ok(o.some((x) => ["leave", "go"].includes(x.id) || /^(bye|later|leave)$/i.test(x.word)), JSON.stringify(o.map((x) => x.word)));
      const real = o.filter((x) => !["help", "chat"].includes(x.id)), p = real[(k + i) % real.length], r = c.pick(p.id);
      assert.ok(r.said.text.length >= 2);
    }
    const bye = c.over ? null : c.options().find((x) => ["leave", "go"].includes(x.id));
    if (bye) c.pick(bye.id);
    assert.ok(c.over || !bye);
  }
});
test("asking a hand: the world decides, and they say so; terms can be met", () => {
  const c = new Conversation({ who: who(), favours: true, ctx: { seed: 3 } });
  c.begin(); while (c.talk && !c.talk.ends) c.pick(c.talk.hints[0].id);
  assert.ok(c.pick("help")); assert.equal(c.options().length, ASKS.length + 1);
  const r = c.pick("ask:carry");
  assert.deepEqual(r.favour, { kind: "carry", offer: 0 }); assert.deepEqual(c.options(), []);
  assert.ok(c.decided("carry", { ok: true, verdict: "argue", terms: { pay: 500 } }, (v) => `₡${v / 100}`).text);
  assert.match(c.options()[0].say, /₡5/); assert.deepEqual(c.pick("pay").favour, { kind: "carry", offer: 500 });
  assert.ok(c.decided("carry", { ok: true, verdict: "help" }).text);
  assert.ok(c.options().length >= 2);
});
test("a telephone call goes on and is hung up", () => {
  for (const kind of ["boss", "lawyer"]) {
    const c = new Conversation({ who: who({ id: `call:${kind}` }), call: kind, ctx: { seed: 1 } });
    assert.ok(c.begin(), kind); let n = 0; while (!c.over && n < 10) { c.pick(c.options()[0].id); n += 1; }
    assert.ok(c.over, kind);
  }
});
test("texts: one of the city's people is answered by a word, never by typing", () => {
  const at = { x: 0, z: 0, lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
  const w = new CityWorld(R, { now: Date.UTC(2026, 10, 9, 14), seed: "texts" });
  w.submit("ana", "join", { name: "Ana Ruiz", at });
  const r = w.submit("ana", "ride_note", { note: "here", seconds: 40 });
  assert.equal(r.ok, true, r.error);
  const row = () => w.inbox("ana").tabs.npc[0], t = row();
  assert.ok(t.data.hints.length >= 2); assert.ok(t.msgs.some((m) => /40/.test(m.text)), "the seconds are the ride's own");
  assert.equal(w.submit("ana", "send_message", { thread: t.id, text: "hello there" }).ok, false);
  assert.equal(w.submit("ana", "reply_text", { thread: t.id, hint: "nonsense" }).ok, false);
  const n = t.msgs.length, wait = t.data.hints.find((h) => /minute|wait/i.test(h.word));
  assert.equal(w.submit("ana", "reply_text", { thread: t.id, hint: wait.id }).ok, true);
  assert.equal(row().msgs.length, n + 2); assert.equal(row().msgs[n].from, "ana"); assert.equal(row().data.hints, null);
  assert.equal(w.rideState("ana").extend, true, "a minute more is really given");
  assert.equal(w.submit("ana", "reply_text", { thread: t.id, hint: wait.id }).ok, false, "answered once");
  // The replies waiting are kept with the world.
  w.submit("ana", "ride_note", { note: "coming", minutes: 3 });
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON()))), hints = again.inbox("ana").tabs.npc.find((x) => x.data.hints)?.data.hints;
  assert.ok(hints?.length); assert.equal(again.submit("ana", "reply_text", { thread: again.inbox("ana").tabs.npc.find((x) => x.data.hints).id, hint: hints[0].id }).ok, true);
});
test("nobody writes about nothing, and nobody rings without a reason", () => {
  const w = new CityWorld(R, { now: Date.UTC(2026, 10, 9, 14), seed: "chatter" });
  w.submit("ana", "join", { name: "Ana Ruiz", at: { x: 0, z: 0, lon: -122.4368, lat: 37.8003, county: "county:san-francisco" } });
  for (let i = 0; i < 24 * 30; i += 1) w.step(w.now + 3_600_000);
  const may = Object.keys(R.messages.who_writes.rows);
  for (const t of w.inbox("ana").tabs.npc) assert.ok(may.includes(t.kind), t.kind);
  assert.deepEqual(w.inbox("ana").tabs.npc.filter((t) => !["boss", "landlord", "lawyer"].includes(t.kind)), []);
  assert.deepEqual(w.callersFor("ana"), [], "no job, no case: nobody rings");
});
test("no model is left anywhere in the city", () => {
  assert.equal(existsSync(new URL("../api/npc.mjs", import.meta.url)), false);
  const dirs = ["../docs/city/", "../docs/city/phone/", "../server/city/", "../server/live/", "../api/"];
  for (const d of dirs) for (const f of readdirSync(new URL(d, import.meta.url)).filter((x) => x.endsWith(".mjs"))) assert.doesNotMatch(readFileSync(new URL(d + f, import.meta.url), "utf8"), /deepseek|\/api\/npc/i, d + f);
});

test("a friend you go up to speaks as one, and then there is something to say", () => {
  const c = new Conversation({ who: who({ standing: "friend" }), favours: true, ctx: { seed: 4 } }), line = c.begin();
  assert.ok(script.react.known_friend.some((l) => l.id === line.id)); assert.deepEqual(c.options().map((o) => o.id), ["chat", "help", "go"]);
  assert.ok(c.pick("chat").line.text);
});
