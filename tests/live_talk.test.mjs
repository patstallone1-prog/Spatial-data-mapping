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
async function city(fence) {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam", at: { x: 0, z: 0, lon: place(fence).lon, lat: place(fence).lat, county: "county:san-francisco" } }); const p = w.player("me");
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false });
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
const plain = (w) => !/^(Flatter|Insult)$/.test(w);
test("something stolen sold to her: R opens the talk, a price, a deal, and the money on the word", async () => {
  const c = await city("fence:park"), k = c.keeper(); const th = hot(c); c.front(k, 1.4); await c.step(2); const w = c.play.snapshot().crime.prompt; assert.equal(w.id, "sell"); const had = c.w.purse(c.p).cash;
  const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); assert.equal(c.w.purse(c.p).cash, had, "asking sells nothing"); await c.on(); assert.deepEqual(c.words().filter(plain), ["Take deal", "Ask more", "Refuse"]);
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
