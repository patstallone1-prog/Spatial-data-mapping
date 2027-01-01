// The known faces and a robbery's words as the sidecar runs them (server/live/play-talk.mjs, docs/176).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { messagesOf, todoOf } from "../server/live/phone.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { iconOf } from "../server/live/play-talk.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-talk-")), "district.json"), BLOCKS = [37.8022, -122.4414, 37.8064, -122.4358], T0 = Date.UTC(2026, 11, 17, 21, 0), MIN = 60_000;
const P = R.contacts.people, place = (id) => R.crime.fences.places.find((f) => f.id === id);
//: One city for all of them (sixteen of their own came to 2.7 GB in this process, beside a game that needs the Mac): each test
//: has its own player, world and hours in it, a game week after the one before. T0 is one at night; ``later``: minutes on from it.
let LIVE = null, weeks = 0; const at = { ms: T0 }, WEEK_MS = 7 * 72 * MIN;
async function city(fence, later = 0) {
  at.ms = T0 + WEEK_MS * (weeks += 1) + later * MIN; const w = new CityWorld(R, { now: at.ms }); w.submit("me", "join", { name: "Sam", at: { x: 0, z: 0, lon: place(fence).lon, lat: place(fence).lat, county: "county:san-francisco" } }); const p = w.player("me");
  const live = (LIVE ||= new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false }));
  Object.assign(live.player, { driving: false, said: false, speed: 0, vx: 0, vz: 0, at: at.ms }); live.hits.length = 0; live.drivers.holds = [];
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => null, send: async (c, a) => { const f = play.focus(); [p.lon, p.lat] = live.F.toLonLat(f.x, f.z); p.x = f.x; p.z = f.z; w.now = Math.max(w.now, at.ms); return w.submit("me", c, a); } }));
  await play.bar.loading; const told = [], tell = play.bar.tell; play.bar.tell = (id, who, line, ...a) => { const r = tell(id, who, line, ...a); if (r) told.push({ id, name: who.name, text: line.text, line }); return r; };
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; await null; } };
  const to = (x, z, yaw = 0) => { Object.assign(play.at, { x, z, yaw }); Object.assign(live.player, { x, z, yaw, speed: 0 }); };
  //: Before them, on the side they face.
  const front = (k, m) => to(k.x - Math.sin(k.home.yaw) * m, k.z - Math.cos(k.home.yaw) * m, k.home.yaw + Math.PI);
  const [x, z] = live.F.fromLonLat(place(fence).lon, place(fence).lat); to(x, z); await step(2);
  //: The bar goes by the real clock: on past all that is waiting to be said.
  let ahead = 0; const on = async (s = 12) => { const t = performance.now() / 1000 + ahead; ahead += s; for (let k = 1; k <= 24; k += 1) { play.bar.frame(t + (s * k) / 24, 0.05); await null; await null; await null; } };
  return { at, w, p, live, play, step, to, front, told, on, keeper: () => play.crime.robbery.keeper, said: () => play.notes.map((n) => n.text).join(" | "), words: () => play.bar.state.conv?.options().map((o) => o.word) || [] };
}
const hot = (c, sku = "watch") => { const th = c.w.thingBook().make(sku, { owner: "npc:x", at: { kind: "held", holder: c.p.account }, t: c.at.ms }); th.hot = { from: "person:x", owner: "npc:x", at: c.at.ms, value: 1, home: false }; c.p.inventory[sku] = 1; return th; };

test("at the lock-up by the park stands Fiona, one of the city's own, by name and by her own voice", async () => {
  const c = await city("fence:park"), k = c.keeper(); assert.ok(k, "somebody there"); assert.equal(k.face, "fiona"); assert.equal(k.person.id, P.fiona.resident); assert.equal(k.person.name, P.fiona.name);
  const who = c.play.whoOf(k); assert.equal(who.voice, P.fiona.voice); assert.ok(c.play.shownPeople.some((q) => q.id === k.person.id)); assert.equal(c.live.city.footprintAt(k.x, k.z), null, "not in a wall");
});
//: The business words; a kind one and a hard one stand beside them whatever the business.
const plain = (w) => !/^(Flatter|Insult)( them)?$/.test(w);
test("something stolen sold to her: R opens the talk, a price, a deal, and the money on the word", async () => {
  const c = await city("fence:park"), k = c.keeper(); const th = hot(c); c.front(k, 1.4); await c.step(2); const w = c.play.snapshot().crime.prompt; assert.equal(w.id, "sell"); const had = c.w.purse(c.p).cash;
  const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); assert.equal(c.w.purse(c.p).cash, had, "asking sells nothing"); await c.on(); assert.deepEqual(c.words().filter(plain), ["Take deal", "Ask more", "Refuse", "Leave"]);
  assert.equal(c.play.snapshot().crime.prompt, null, "one thing on the screen at a time");
  await c.play.pick("deal"); await c.on(); assert.ok(c.w.purse(c.p).cash > had); assert.equal(c.p.inventory.watch || 0, 0); assert.match(c.said(), /sold for/); assert.notEqual(th.at.holder, c.p.account); assert.equal(c.p.trade.known.fiona.deals, 1);
});
test("not through a wall", async () => {
  const c = await city("fence:park"), k = c.keeper(); hot(c); c.front(k, -3.2); await c.step(2); assert.notEqual(c.live.city.footprintAt(c.play.at.x, c.play.at.z), null, "inside, behind the wall"); assert.equal(c.play.talks.entries().length, 0); const r = await c.play.act({ act: "r" }); assert.equal(r.ok, false);
});
test("R pressed while she greets you does not end the talk", async () => {
  const c = await city("fence:park"), k = c.keeper(); hot(c); c.front(k, 1.4); await c.step(2); c.play.bar.start(c.play.talks.entries()[0]); assert.ok(c.play.bar.talkingTo); await c.play.act({ act: "r" }); await c.on(8); assert.equal(c.play.bar.talkingTo, k.person.id); assert.deepEqual(c.words().filter(plain), ["Sell goods", "Ask business", "Leave"]);
});
test("too far off, she is to be gone up to; a weapon out, she says so and there is no talk", async () => {
  const c = await city("fence:park"), k = c.keeper(); hot(c); c.front(k, 6); await c.step(2); if (c.play.snapshot().crime.prompt?.id === "sell") { const r = await c.play.act({ act: "r" }); assert.equal(r.ok, false); assert.match(c.said(), /Go up to Fiona/); }
  c.p.inventory.crowbar = 1; c.p.hands = "crowbar"; c.front(k, 2); await c.step(4); assert.equal(c.play.bar.talkingTo, null); const n = c.told.filter((t) => t.id === k.person.id).length; assert.equal(n, 1, "once"); await c.step(20); assert.equal(c.told.filter((t) => t.id === k.person.id).length, 1);
});
test("the police after you: a word from her, and she is in at her door", async () => {
  const c = await city("fence:park"), k = c.keeper(); c.front(k, 3); await c.step(1); c.play.police.wanted({ offence: "o1", crime: "robbery", severity: 5 }, c.play.at); await c.step(3); assert.ok(c.play.police.chase?.on, "a chase"); assert.ok(c.told.some((t) => t.id === k.person.id), "she says something"); assert.ok(k.leaving); await c.step(110); assert.equal(c.keeper(), null);
});
test("a stolen car stopped by the lane: Mateo comes to the window, buys it, and you are out of it", async () => {
  const c = await city("fence:lane"), k = c.keeper(); assert.equal(k.face, "mateo"); const yaw = k.yaw, spot = { x: k.x - Math.sin(k.home.yaw) * 7, z: k.z - Math.cos(k.home.yaw) * 7 };
  c.p.hotcars = [{ id: "v9", plate: "7ABC123", name: "a sedan", value: 9000, at: c.at.ms }]; Object.assign(c.play.car, { active: true, vehicle: "v9", plate: "7ABC123", model: "sedan", x: spot.x, z: spot.z, yaw, speed: 0 }); c.live.player.driving = true; c.to(spot.x, spot.z, yaw);
  for (let i = 0; i < 40 && !k.window; i += 1) { Object.assign(c.play.car, { active: true, x: spot.x, z: spot.z, speed: 0 }); await c.step(5); }
  assert.ok(k.window, `at the window: ${Math.hypot(k.x - spot.x, k.z - spot.z).toFixed(1)} m off`); assert.ok(Math.hypot(k.x - spot.x, k.z - spot.z) > 1.2, "beside it, not in it"); assert.equal(c.play.bar.talkingTo, k.person.id);
  await c.on(4); assert.ok(c.words().includes("Sell car")); await c.play.pick("sell"); await c.on(); assert.ok(c.words().includes("Take deal"), c.words().join()); const had = c.w.purse(c.p).cash; await c.play.pick("deal"); const at = { x: k.x, z: k.z }; await c.step(8); assert.ok(Math.hypot(k.x - at.x, k.z - at.z) < 0.1 && k.window, "he stays to pay"); assert.equal(c.play.bar.talkingTo, k.person.id); await c.on(); assert.match(c.said(), /sold for/); assert.ok(c.w.purse(c.p).cash > had); assert.equal(c.p.hotcars.length, 0);
  await c.step(30); assert.ok(c.play.car.out, "put out of it"); assert.equal((await c.play.act({ act: "car", id: "v9", again: true })).ok, false, "and it is his"); assert.deepEqual(c.play.snapshot().sold, ["v9"]);
});
test("a message in: a card with whose it is, then the list with its picture; what was agreed is a thing to do", async () => {
  const c = await city("fence:lane"); c.p.hotcars = [{ id: "v9", plate: "7ABC123", name: "a sedan", value: 9000, at: c.at.ms }]; await c.step(12); assert.equal(c.play.snapshot().mail, null); c.p.lat = 37.8003;
  c.w.step(c.w.now + 40 * MIN); for (let i = 0; i < 4; i += 1) c.w.step(c.w.now + 2 * MIN); c.at.ms = c.w.now; await c.step(14);
  const m = c.play.snapshot().mail; assert.ok(m, "a card"); assert.equal(m.name, P.mateo.name); assert.equal(m.icon, "car"); assert.equal(m.answer, true); assert.ok(m.text.length > 5);
  await c.step(90); assert.equal(c.play.snapshot().mail, null, "and gone again");
  const o = { R, world: c.w, player: c.p, now: c.w.now, toXZ: (lon, lat) => { const [x, z] = c.live.F.fromLonLat(lon, lat); return { x, z }; } }, row = messagesOf(o).rows[0]; assert.equal(row.icon, "car"); assert.equal(row.value, "Answer");
  const t = messagesOf(o, row.id.slice(7)); assert.deepEqual(t.buttons.map((b) => b.word), ["Take deal", "Ask more", "Refuse"]); await c.play.pick(t.buttons[0].id); const d = todoOf(o)[0]; assert.match(d.text, /^Drive a sedan to Mateo$/); assert.ok(Number.isFinite(d.x));
});
test("the pictures: a few, else the letters of a name", () => { assert.equal(iconOf({ kind: "lawyer" }), "law"); assert.equal(iconOf({ kind: "dm", name: "Ana Ruiz" }), "AR"); });

test("nobody known waits in a tree: each stands clear of every recorded one, outside, facing away from the door", async () => {
  const fs = await import("node:fs"), { loadCity } = await import("../server/city/http.mjs"), { frameOf, loadDistrict } = await import("../server/live/district.mjs"), { LiveTalk } = await import("../server/live/play-talk.mjs");
  const { R: rules, canon } = loadCity(), F = frameOf(canon.projection), trees = JSON.parse(fs.readFileSync(new URL("../docs/app-sf-corridor-ground.json", import.meta.url))).trees.map((t) => F.fromLonLat(...t.p));
  for (const f of rules.crime.fences.places) {
    const d = loadDistrict({ R: rules, canon, cachePath: null, area: [f.lat - 0.0012, f.lon - 0.0015, f.lat + 0.0012, f.lon + 0.0015] }), pl = d.places.find((q) => String(q.id) === String(f.building)); if (!pl) continue;
    const s = LiveTalk.prototype.postOf.call({ play: { live: { F, roster: { places: new Map([[f.building, pl]]) }, city: {} } } }, f), door = pl.door || pl.front;
    assert.ok(Math.min(...trees.map(([x, z]) => Math.hypot(x - s.x, z - s.z))) >= 1.5, `${f.id}: a tree`);
    assert.ok((s.x - door.x) * door.nx + (s.z - door.z) * door.nz < -0.9, `${f.id}: out of the building`); assert.ok(-Math.sin(s.yaw) * -door.nx + -Math.cos(s.yaw) * -door.nz > 0.99, `${f.id}: looking out`);
  }
});

// ---- the play test of 29 December 2026: who talks to you, whose voice you have, that a talk holds ----
const { UNASKED, DID, PASSING } = await import("../docs/city/street-manners.mjs"), { wordsIn } = await import("../docs/city/npc-script.mjs"), { asksOf, talkTo, whoIsNear } = await import("../server/live/play-talk.mjs"), { playerSex } = await import("../server/live/voices.mjs"), { playerVoice, setVoices } = await import("../docs/city/npc-script.mjs");
//: The same city with the bar's clock the game's own; ``hz``: steps a second. In the afternoon, when the streets are full (the game's
//: clock is up to an hour off from week to week, and just after midnight nobody at all is out).
const AFTERNOON = 42;
//: What the bar's clock says as it begins (ms). It is what chance goes by there (who speaks up, which words), so it is not how long this
//: process has been running: that came out differently each time.
const CLOCK0 = 1_000_000;
async function clocked(fn, { hz = 5, fence = "fence:park" } = {}) {
  const c = await city(fence, AFTERNOON), real = performance.now, t0 = CLOCK0, from = c.at.ms; performance.now = () => t0 + (c.at.ms - from);
  c.go = async (n = 1) => { for (let i = 0; i < n; i += 1) { c.live.step(c.at.ms); c.at.ms += 1000 / hz; await null; await null; } };
  try { return await fn(c); } finally { performance.now = real; }
}
//: What is said to you over ``minutes`` among people: you stand beside them ("stand"), or go by a metre from them ("walk", "run"). Every
//: 20 s to others, those with the most about them: where a street happens to be empty nothing is learned. (On a fixed walk there was
//: somebody beside you for 6 to 12 s of the two minutes stood still, by chance, with these phrases and before them.)
async function heardIn(c, minutes, how) {
  const B = c.play.bar, seen = new Set(B.state.phrases), out = { how, talks: 0, remarks: [], did: [], passed: [], said: [], beside_s: 0 }, V = { stand: 0, walk: 1.4, run: 5 }[how], TURN = 100; let was = null, q = null, dir = 0;
  const grown = () => c.play.people.filter((p) => p.person && !p.extra && (p.person.age ?? 0) > 18), near = (x, z) => grown().filter((p) => Math.hypot(p.x - x, p.z - z) < 8).length;
  for (let k = 0; k < minutes * 300; k += 1) {
    if (k % TURN === 0) { const l = grown().filter((p) => c.live.city.footprintAt(p.x, p.z) === null).map((p) => [p, near(p.x, p.z)]).sort((a, b) => b[1] - a[1]); q = l[(k / TURN) % Math.min(4, l.length || 1)]?.[0] || q; dir = (k / TURN) * 2.4; }
    assert.ok(q, "nobody out at all");
    const s = V ? (((k % TURN) / 5) * V) % 24 - 12 : 1.3, side = V ? 1 : 0, x = q.x + Math.cos(dir) * s - Math.sin(dir) * side, z = q.z + Math.sin(dir) * s + Math.cos(dir) * side;
    c.to(x, z, V ? -Math.PI / 2 - dir : Math.atan2(x - q.x, z - q.z)); c.live.player.speed = V; await c.go(); if (near(x, z)) out.beside_s += 0.2;
    if (B.talkingTo && B.talkingTo !== was) out.talks += 1; was = B.talkingTo; if (was && B.state.list?.length) { B.end(); was = null; }
    // (That somebody you ran into has it against you is of your doing too.)
    for (const p of B.state.phrases) if (!seen.has(p)) { seen.add(p); out.said.push(p.text); (PASSING.has(p.kind) ? out.passed : DID.has(p.kind) || /^known_(sore|scared)$/.test(p.kind) ? out.did : out.remarks).push(p.kind); }
  }
  return { ...out, beside_s: Math.round(out.beside_s), a_minute: Number((out.said.length / (out.beside_s / 60)).toFixed(2)) };
}
//: (Longer: MINUTES=10; ten of the bar alone are in city_talk_unasked.test.mjs.)
const MINUTES = Number(process.env.MINUTES) || 3;
//: Words a minute at the least. Measured in five runs: 5.2 walking so close, 9.4 to 11.5 running (before the short phrases about 3 and 5).
const RATE = { walk: 1, run: 2 };
test("walking, standing and running in the real streets: at most a word or two unasked, and never a street where nobody says a thing", async () => {
  await clocked(async (c) => {
    const walk = await heardIn(c, MINUTES, "walk"), stand = await heardIn(c, MINUTES, "stand"), run = await heardIn(c, MINUTES / 2, "run"), all = { walk, stand, run }, most = Math.ceil(MINUTES * 60 / UNASKED.unreal.between_s);
    if (process.env.SHOW) console.log(JSON.stringify(all));
    for (const [how, w] of Object.entries(all)) {
      const min = how === "run" ? MINUTES / 2 : MINUTES; assert.ok(w.beside_s >= min * 60 / 2, `${how}: people beside you for only ${w.beside_s} s of ${min * 60}`);
      for (const text of w.said) assert.ok(wordsIn(text) <= 4, text); assert.ok(w.talks + w.remarks.length <= most, `${how}: ${w.talks} talks, ${w.remarks}`); assert.ok(w.passed.length <= Math.ceil(min * 60 / UNASKED.unreal.passing_s), w.passed.join());
    }
    assert.equal(walk.talks + run.talks, 0, "nobody starts a talk with somebody who goes by");
    // (By the minute with somebody beside you, and not by one meeting.)
    assert.ok(walk.a_minute >= RATE.walk, `walking: ${walk.a_minute} a minute`); assert.ok(run.a_minute >= RATE.run, `running: ${run.a_minute} a minute`);
  });
});
test("the one you talk with stays where they are for all of it, whatever their day has them do, and answers each time; then goes on, on foot", async () => {
  await clocked(async (c) => {
    await c.go(5); let n = 0;
    for (const q of c.play.people.filter((p) => p.person && p.moving && !p.extra && (p.person.age ?? 0) > 18).slice(0, 6)) {
      const now = c.play.people.find((p) => p.id === q.id); if (!now) continue; c.to(now.x, now.z + 1.3, 0); await c.go(1); if (!talkTo(c.play, q.id).ok) continue; n += 1; await c.go(3); const at = { ...c.play.people.find((p) => p.id === q.id) }; let picks = 0;
      for (let i = 0; i < 3; i += 1) {
        for (let k = 0; k < 60 && !c.play.snapshot().hints.length; k += 1) await c.go(1); const h = c.play.snapshot().hints.find((o) => !/Leave|Attack|Insult|Threaten|Rob|favor|Scold|Refuse|Demand/.test(o.word)); if (!h || !c.play.bar.talkingTo) break;
        await c.play.pick(h.id); picks += 1; const heard = c.play.bar.state.heard.size; await c.go(40); if (!c.play.bar.talkingTo) break; const e = c.play.people.find((p) => p.id === q.id); assert.ok(e, "still there"); assert.ok(Math.hypot(e.x - at.x, e.z - at.z) < 0.05, `moved ${Math.hypot(e.x - at.x, e.z - at.z).toFixed(1)} m in the middle of it`); assert.ok(c.play.bar.talkingTo === q.id || c.play.bar.state.conv === null, h.word); assert.ok(heard > 0);
      }
      assert.ok(picks >= 1, `${picks} answers`); c.play.bar.end(); let was = c.play.people.find((p) => p.id === q.id) || at; was = { x: was.x, z: was.z }; for (let k = 0; k < 25; k += 1) { await c.go(1); const e = c.play.people.find((p) => p.id === q.id); if (!e) break; assert.ok(Math.hypot(e.x - was.x, e.z - was.z) < 1.2, "on foot, not in a jump"); was = { x: e.x, z: e.z }; }
    }
    assert.ok(n >= 2, `${n} talked with`);
  });
});
test("who is near, to be asked for; and nobody when you face away", async () => {
  await clocked(async (c) => {
    await c.go(3); const q = c.play.people.find((p) => p.person && !p.extra && (p.person.age ?? 0) > 18); c.to(q.x, q.z + 1.2, 0); const w = whoIsNear(c.play); assert.equal(w.id, q.id); assert.ok(w.name && w.what); assert.ok(asksOf(c.play, w).length >= 2);
    c.to(q.x, q.z + 1.2, Math.PI); assert.notEqual(whoIsNear(c.play)?.id, q.id); c.to(q.x, q.z + 4, 0); assert.notEqual(whoIsNear(c.play)?.id, q.id);
    c.to(q.x, q.z + 1.2, 0); const ask = asksOf(c.play, q)[0]; assert.ok(talkTo(c.play, whoIsNear(c.play), ask.id).ok); assert.equal(c.play.bar.state.line.me, true, "you begin"); assert.equal(whoIsNear(c.play).talking, true);
  });
});
test("nobody starts on you over the phone, a pop-up, a shop, or at the wheel", async () => {
  const c = await city("fence:park"), P2 = c.play; assert.equal(P2.mayStart(), true); P2.screen = { app: "home" }; assert.equal(P2.mayStart(), false); P2.screen = null; P2.choices = { open: true, step() {}, snapshot: () => null }; assert.equal(P2.mayStart(), false); P2.choices = undefined;
  P2.room = "shop"; assert.equal(P2.mayStart(), false); P2.room = null; P2.car.active = true; assert.equal(P2.mayStart(), false); P2.car.active = false; assert.equal(P2.mayStart(), true);
});
test("your voice is the character's: a woman's for each woman you can be, a man's for each man, the same each time, and it changes with you", async () => {
  const c = await city("fence:park"), P2 = c.play, ini = ["female_01", "male_01", "female_02", "male_02", "female_03", "male_03", "female_04", "male_04", "female_05"];
  const who = [...ini.map((p, i) => ({ sex: p.split("_")[0], character: `Neighbour ${i + 1}` })), { sex: "", character: "Celeste" }, { sex: "", character: "Quinn Teal" }, { sex: "", character: "Manny Rust" }], want = [...ini.map((p) => p.split("_")[0]), "female", "female", "male"];
  for (let round = 0; round < 2; round += 1) for (const [i, w] of who.entries()) { assert.ok((await P2.act({ act: "self", ...w })).ok); assert.equal(P2.you().sex, want[i], w.character); assert.equal(playerVoice(P2.you().sex).key, want[i] === "female" ? "player_f" : "player_m", w.character); }
  await P2.act({ act: "self", sex: "female", character: "Neighbour 1" }); const r = await P2.act({ act: "self", sex: "", character: "Somebody New" }); assert.equal(r.ok, false); assert.equal(P2.you().sex, "female", "not turned into a man for want of a name"); assert.equal(playerSex({ character: "male_07" }), "male");
});
test("a line is told of when its recording is open, by the number it was offered with, and for as long as it is being said", async () => {
  await clocked(async (c) => {
    const P2 = c.play, packs = new Map(), V = { loading: (p) => (packs.get(p) === true ? null : (packs.has(p) ? packs.get(p) : (packs.set(p, new Promise((ok) => { V.go = (good = true) => { if (good) packs.set(p, true); ok(good); }; })), packs.get(p)))) }; P2.voices = V; P2.says.length = 0; let on = 0, bad = 0;
    const clip = { key: "!you", url: "http://x/here~p.1.webm", offset: 2, length: 3, rate: 1, at: P2.at }, n = P2.fetchAhead(clip); assert.ok(P2.snapshot().ahead.includes(n)); assert.equal(P2.fetchAhead(clip), n, "one number for it");
    P2.sayClip({ ...clip, onstart: () => { on += 1; }, onfail: () => { bad += 1; } }); assert.equal(P2.snapshot().say.length, 0, "not before it can be heard"); V.go(); await null; await null; await null;
    assert.equal(on, 1); assert.equal(P2.snapshot().say[0].n, n); c.at.ms += 2500; const s = P2.snapshot().say[0]; assert.equal(s.n, n, "a game that stood still two seconds hears of it yet"); assert.equal(s.late, 2.5); c.at.ms += 700; assert.equal(P2.snapshot().say.length, 0);
    P2.saidAlready = 77; P2.sayClip(clip); P2.saidAlready = null; assert.equal(P2.snapshot().say[0].n, 77, "said by Unreal at the press: the same number, so not said twice");
    P2.sayClip({ ...clip, url: "http://x/here~p.2.webm", onfail: () => { bad += 1; } }); V.go(false); await null; await null; await null; assert.equal(bad, 1, "cannot be opened: the bar is told, and shows the words");
  });
});
