// Talking is picked, not typed (docs/163): up to three deeds by name and a way out (docs/197), a whole line said, an answer out of the
// people's script; the same for texts, which the world keeps. Nothing asks a model.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { byTone, setScript } from "../docs/city/npc-script.mjs";
import { ASKS, Conversation, falloutOf } from "../docs/city/talk-run.mjs";
import { isOut } from "../docs/city/three.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const R = loadRules(json("../docs/city/rules.json"));
const script = json("../docs/city/npc-script.json");
setScript(script);
const who = (over = {}) => ({ id: "p:17", name: "Dana Okafor", sex: "f", age: 34, tone: "direct", role: "resident", job: "barista", ...over });

test("every talk is up to three named deeds, politest first, no two alike, and always a way out", () => {
  for (let k = 0; k < 300; k += 1) {
    const c = new Conversation({ who: who({ id: `p:${k}`, tone: ["reserved", "warm", "direct", "expressive"][k % 4], age: 9 + (k * 7) % 75 }), favours: true, ctx: { seed: k, hour: k % 24, weather: ["fog", "wind", "rain", "sun", "clear"][k % 5] } });
    assert.ok(c.begin().text);
    for (let i = 0; i < 12 && !c.over; i += 1) {
      const o = c.options();
      assert.ok(o.length >= 2 && o.length <= 4 && o.filter(isOut).length === 1, JSON.stringify(o));
      for (const x of o) assert.ok(x.word.split(" ").length <= 2 && x.word.length < 20, x.word);
      assert.ok(o.some((x) => x.word === "Leave"), JSON.stringify(o.map((x) => x.word)));
      assert.ok(o.every((x, n) => !n || x.tone >= o[n - 1].tone)); assert.equal(new Set(o.map((x) => x.word.toLowerCase())).size, o.length);
      assert.ok(!o.some((x) => ["attack", "threaten", "rob"].includes(x.does)), "nothing here can really be done, so it is not offered");
      assert.ok(o.some((x) => !isOut(x) && x.tone < 4), JSON.stringify(o.map((x) => x.word))); if (c.who.age < 18) assert.ok(!o.some((x) => x.id.startsWith("street.")), "nobody insults a child");
      const real = o.filter((x) => !["help", "chat"].includes(x.does || x.id)), p = real[(k + i) % real.length], r = c.pick(p.id);
      assert.ok(r.said.text.length >= 2);
    }
    const bye = c.over ? null : c.options().find((x) => x.word === "Leave");
    if (bye) c.pick(bye.id);
    assert.ok(c.over || !bye);
  }
});
test("asking a hand: the world decides, and they say so; terms can be met", () => {
  const c = new Conversation({ who: who(), favours: true, ctx: { seed: 3 } });
  assert.ok(c.pick(c.all().find((o) => o.word === "Ask favor").id)); const asked = c.options().filter((o) => o.id.startsWith("ask:")); assert.equal(c.options().length, 4); assert.equal(asked.length, 2);
  c.pick("more"); assert.equal(c.options().length, 4); assert.deepEqual([...asked, ...c.options()].filter((o) => o.id.startsWith("ask:")).map((o) => o.id).sort(), ASKS.map(([k]) => `ask:${k}`).sort(), "all five, in two steps");
  const away = new Conversation({ who: who(), favours: true, ctx: { seed: 3 } }); away.pick(away.all().find((o) => o.word === "Ask favor").id); away.pick("back"); assert.ok(!away.all().some((o) => o.word === "Ask favor"), "put away: not offered again");
  if (!c.options().some((o) => o.id === "ask:carry")) c.page = 0;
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
  const n = t.msgs.length, wait = t.data.hints.find((h) => /buy time/i.test(h.word));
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
  assert.ok(script.react.known_friend.some((l) => l.id === line.id)); assert.deepEqual(c.options().map((o) => o.word), ["Catch up", "Ask favor", "Leave", "Tease"]);
  assert.ok(c.pick(c.options()[0].id).line.text);
});
test("an insult and a threat have consequences by temper; a deed is offered only where it can be done", () => {
  const at = (temper, can = () => true) => { const c = new Conversation({ who: who({ temper }), can, ctx: { seed: 2 } }); return c; }, by = (c, w) => c.all().find((o) => o.word === w)?.id;
  for (const [temper, does, over] of [["hothead", "swing", true], ["joker", "stand", false], ["nervous", "leave", true], ["cold", "leave", true], ["chatty", "stand", false]]) {
    const c = at(temper), r = c.pick(by(c, "Insult")); assert.deepEqual(r.fallout, { does, kind: "insult" }); assert.equal(c.over, over);
    assert.ok(r.said.text && script.choices.street.find((h) => h.word === "Insult").replies.find((l) => l.id === r.line.id).who.temper.includes(temper));
    if (!over) { const t = c.pick(by(c, "Threaten")); assert.equal(t.fallout.does, "call"); assert.ok(c.over); }
  }
  const c = at("cold"), r = c.pick(by(c, "Attack")); assert.equal(r.deed, "attack"); assert.ok(r.said.text && !r.line && c.over);
  assert.equal(c.options().length, 0); assert.equal(by(at("cold", () => false), "Attack"), undefined);
  assert.equal(falloutOf("insult", who({ temper: "hothead" }), "officer"), "stand"); assert.equal(falloutOf("threaten", who(), "counter"), "call");
});
test("an officer, a guard, somebody you hurt, one who has stopped you: each has their own list", () => {
  const words = (o, more = {}) => { const c = new Conversation({ who: who(o), can: () => true, ctx: { seed: 5 }, ...more }); if (!more.set) assert.ok(c.begin().text); const three = c.options(); assert.ok(three.length <= 4 && three.filter(isOut).length === 1, three.map((x) => x.word).join()); return byTone(c.all()).map((x) => x.word); };
  assert.deepEqual(words({ job: "police", tie: "officer" }), ["Show respect", "Ask news", "Ask directions", "Leave", "Insult", "Attack"]);
  assert.deepEqual(words({ job: "security_guard", tie: "guard" }), ["Sympathize", "Ask job", "Bluff", "Leave", "Insult", "Attack"]);
  assert.deepEqual(words({}, { set: "hurt" }), ["Apologize", "Check injuries", "Explain", "Leave", "Blame them", "Threaten", "Attack"]);
  assert.deepEqual(words({}, { set: "stopped" }), ["Cooperate", "Ask why", "Beg", "Make excuse", "Say nothing", "Argue", "Insult"]);
  assert.deepEqual(words({}, { set: "crash" }), ["Apologize", "Ask damage", "Offer cash", "Refuse blame", "Say nothing", "Blame them", "Threaten"]);
  assert.deepEqual(words({}, { set: "doctor" }), ["Thank doctor", "Ask health", "Ask price", "Refuse advice", "Say nothing", "Complain", "Insult"]);
  assert.deepEqual(words({}, { set: "medic" }), ["Offer help", "Ask condition", "Deny involvement", "Say nothing", "Rush them", "Insult"]);
  assert.deepEqual(words({}, { set: "chased" }), ["Give up", "Plead innocence", "Stall", "Say nothing", "Taunt"]);
});
