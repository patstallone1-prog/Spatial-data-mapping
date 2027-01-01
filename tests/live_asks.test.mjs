// What the Unreal game asks instead of tries (server/live/asks.mjs), in the real city with its own economy:
// a home's door, a shut shop, a locked car, whoever serves, a menu, a meal at a table, a home's own chairs.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { HOMES_WITH_VALUABLES, shutHomes } from "../server/live/home.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { asksInUnreal } from "../server/live/serve.mjs";
import { HomePlans, homeSeats, slim } from "../server/live/seats.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), DIR = mkdtempSync(join(tmpdir(), "kerbside-asks-")), T0 = Date.UTC(2026, 11, 17, 21, 0);
//: A dining room of the exported map: its door, and where its lamps were put (tests/live_shop.test.mjs).
const DINER = { id: "272610346", door: { x: -1485.4, y: 7, z: -326.1, nx: 0.1553, nz: 0.98787, lamps: [{ x: -1485.56, z: -321.84 }, { x: -1484.27, z: -313.58 }] } };
async function city() {
  const at = { ms: T0 }, economy = new LiveEconomy({ R, canon, state: null, now: () => at.ms }), rec = {};
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: join(DIR, "d.json"), area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => rec.player, world: () => rec.world, home: () => ({ x: 0, z: 0, yaw: 0, building: "1" }),
    send: async (command, args) => { at.ms += 1500; economy.setPosition(play.at.x, play.at.z); const out = await economy.command(command, args), r = out.result || {}; return { ...r, ok: Boolean(out.ok) && r.ok !== false, error: r.error || out.error }; } }));
  play.fresh = async () => { const r = await economy.read(); rec.player = r.player; rec.world = r.world; };
  play.asks.homes = new HomePlans({ dir: null, store: "http://localhost/", get: async () => ({ ok: false }) });
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  const to = (x, z, y = 7) => { Object.assign(play.at, { x, z, y }); Object.assign(live.player, { x, z, speed: 0, y: y + 0.9 }); economy.setPosition(x, z); };
  const notes = [], notify = play.notify.bind(play); play.notify = (t) => { notes.push(t); return notify(t); };
  to(DINER.door.x - 6, DINER.door.z - 6); await economy.ensureJoined(); await play.fresh(); await play.bar.loading; await step(2);
  return { economy, at, live, play, step, to, notes, rec, asked: () => play.choices.snapshot(),
    //: Every answer there is, through "Something else" to the last of them.
    every: async () => { const all = []; for (let i = 0; i < 5; i += 1) { const o = play.choices.snapshot()?.options || []; assert.ok(o.length <= 3, o.map((q) => q.word).join()); all.push(...o.filter((q) => q.id !== "other")); if (!o.some((q) => q.id === "other")) break; await play.act({ act: "choose", id: "other" }); } return all; }, words: () => play.choices.snapshot()?.options.map((o) => o.word) };
}

test("a home with valuables: ring, break in or leave it; nothing is tried until you say so", async () => {
  const c = await city(), pl = [...c.live.roster.places.values()].find((q) => q.door && !q.shops?.length && [...c.live.roster.people.values()].some((p) => String(p.home) === String(q.id) && p.age > 20));
  const d = { act: "ask_door", id: "7.1", building: String(pl.id), kind: "home", state: "opens", x: pl.door.x, z: pl.door.z }; c.to(pl.door.x, pl.door.z); c.play.crime.valuables = new Map([[String(pl.id), "good"]]); c.play.crime.shutAt = undefined;
  assert.ok((await c.play.act(d)).ok); assert.deepEqual(c.words(), ["Ring the bell", "Break in"]); assert.equal(c.play.crime.snapshot().shut[String(pl.id)], "break_in"); assert.equal(c.asked().leave, "Leave it"); assert.equal(c.play.crime.bar, null);
  await c.play.act({ act: "choose", id: "leave", n: c.asked().n }); assert.equal(c.play.crime.bar, null, "left alone");
  await c.play.act(d); await c.play.act({ act: "choose", id: "bell" }); await c.step(30);
  const at = c.asked(); assert.ok(at, "an answer, or nobody"); assert.ok(at.id === "answered" ? /opens the door/.test(at.title) : c.notes.includes("Nobody comes to the door."), JSON.stringify(at));
  await c.play.act({ act: "choose", id: "leave" }); await c.play.act(d); assert.match(c.asked().lines.join(" "), /at home|Nobody came/, "and it is remembered");
  await c.play.act({ act: "choose", id: "break" }); assert.ok(c.play.crime.bar, "the lock's own bar");
});
test("any other home just opens; none has valuables yet; another real player's cannot be gone into at all", async () => {
  const c = await city(), P = c.play, pl = [...c.live.roster.places.values()].find((q) => q.door && !q.shops?.length), d = { act: "ask_door", id: "7.1", building: String(pl.id), kind: "home", state: "opens", x: pl.door.x, z: pl.door.z }; c.to(pl.door.x, pl.door.z);
  assert.equal(HOMES_WITH_VALUABLES.size, 0); assert.deepEqual(P.crime.snapshot().shut, {});
  assert.ok((await P.act(d)).ok); assert.equal(c.asked(), null); assert.equal(P.crime.open.id, "7.1"); assert.equal(P.crime.bar, null);
  P.crime.open = null; assert.ok((await P.act({ act: "break_in", kind: "door", id: "door:9:1:1", building: "9", x: pl.door.x, z: pl.door.z })).open, "nor is there a lock to break");
  // One with no rooms behind its door: a bell, and nothing to break into.
  await P.act({ ...d, id: "7.2", state: "no_rooms" }); assert.deepEqual(c.words(), ["Ring the bell"]); P.choices.close();
  // Another player lives there.
  c.rec.world.players.set("other", { id: "other", home: { building: String(pl.id) } }); c.at.ms += 2000; assert.deepEqual(P.crime.snapshot().shut, { [String(pl.id)]: "player" }); P.crime.open = null;
  assert.equal((await P.act({ ...d, id: "7.3" })).ok, false); assert.equal(P.crime.open, null); assert.equal(c.asked(), null); assert.match(c.notes.at(-1), /Another player lives here/);
  assert.equal((await P.act({ act: "break_in", kind: "door", id: "door:7:3:3", building: String(pl.id), x: pl.door.x, z: pl.door.z })).ok, false); assert.equal(P.crime.bar, null);
  assert.deepEqual(shutHomes({ world: c.rec.world, me: { ...P.self(), home: { building: String(pl.id) } } }), {}, "a building you share with them is yours as well");
});
test("a door with no way in says so; a shut shop has no bell; your own home and an open lock just open", async () => {
  const c = await city(), pl = [...c.live.roster.places.values()].find((q) => q.door && q.shops?.length); c.to(pl.door.x, pl.door.z);
  await c.play.act({ act: "ask_door", id: "8.1", building: String(pl.id), kind: "shop", state: "shell", x: pl.door.x, z: pl.door.z }); assert.deepEqual(c.words(), ["Break in"]); assert.equal(c.asked().options[0].off, "Guests and staff only"); assert.match(c.asked().title, /is shut$/);
  c.play.choices.close(); await c.play.act({ act: "ask_door", id: "9.1", building: "1", kind: "home", x: pl.door.x, z: pl.door.z }); assert.equal(c.asked(), null); assert.equal(c.play.crime.open.id, "9.1");
});
test("a locked car asks too", async () => {
  const c = await city(); let v = null; for (let i = 0; i < 20 && !v; i += 1) { await c.step(5); v = c.live.vehicles.find((q) => q.parked && !c.play.crime.free(q.id, q.vehicle?.owner || null)); }
  assert.ok(v, "a parked car"); c.to(v.x + 1, v.z); await c.play.act({ act: "ask_car", id: v.id }); assert.equal(c.asked().title, "This car is not yours"); assert.deepEqual(c.words(), ["Break in"]);
  await c.play.act({ act: "choose", id: "break" }); assert.equal(c.play.choices.open, false);
});
test("up to the counter: asked once, a menu, a seat, the food brought and eaten", async () => {
  const c = await city(), D = DINER.door, P = c.play; c.to(D.x + D.nx, D.z + D.nz); await P.act({ act: "shop_in", ...DINER });
  const k = P.shopping.counters.get(DINER.id); assert.ok(k); assert.ok(P.asks.rooms.get(DINER.id)?.length > 3, "its chairs");
  for (const s of P.asks.rooms.get(DINER.id)) { const in_ = (s.x - D.x) * D.nx + (s.z - D.z) * D.nz; assert.ok(in_ > 0 && in_ < 14, `a chair ${in_} m in`); assert.equal(s.floor, 7); }
  c.to(k.x - D.nx * 1.4, k.z - D.nz * 1.4); await c.step(60);
  assert.equal(c.asked()?.id, "clerk", JSON.stringify(c.notes)); assert.match(c.asked().lines[0], /^".+"$/, "what they said, over the answers to it"); const w = c.words(), all = await c.every(); assert.equal(w.length, 3); assert.deepEqual(w.slice(0, 2), ["See the menu", "Have a seat"], "what you came for first"); for (const want of ["See the menu", "Have a seat", "Ask for a job", "Just talk", "Rob the till"]) assert.ok(all.some((o) => o.word === want), `${want}: ${all.map((o) => o.word)}`);
  assert.equal(all.find((o) => o.id === "rob").off, "You need a weapon first"); await c.play.act({ act: "use", id: "clerk" });
  await P.act({ act: "choose", id: "leave" }); await c.step(30); assert.equal(c.asked(), null, "asked once a visit");
  assert.ok(P.asks.snapshot().uses.some((u) => u.id === "clerk")); await P.act({ act: "use", id: "clerk" }); await P.act({ act: "choose", id: "seat" });
  const sit = P.asks.snapshot().sit; assert.ok(sit, "sat down"); c.to(sit.x, sit.z); await c.step(20); assert.equal(c.asked()?.id, "menu", "they come to the table");
  const meal = c.asked().options.find((o) => R.items[o.id]?.use && R.items[o.id].serve === "table") || c.asked().options.find((o) => R.items[o.id]?.use); const has = async () => { const w = await c.economy.wallet(); return w.balance + (w.cash || 0); }, had = await has();
  await P.act({ act: "choose", id: meal.id }); assert.match(c.asked().lines[0], /^So far: /); assert.equal((await P.act({ act: "choose", id: "order" })).ok, true, c.notes.join("; "));
  assert.ok(await has() < had, "paid"); assert.ok(!P.asks.snapshot().uses.some((u) => u.kind === "meal"), "it takes a while");
  await c.step(60); assert.equal(c.asked()?.id, "meal"); assert.ok(P.asks.snapshot().uses.some((u) => u.kind === "meal")); assert.ok(c.rec.player.inventory[meal.id] > 0);
  await P.act({ act: "choose", id: "eat" }); assert.ok(!c.rec.player.inventory[meal.id], "eaten"); await P.act({ act: "stand" }); assert.equal(P.asks.snapshot().sit, null);
  const ue = asksInUnreal(P.asks.snapshot()); for (const u of ue.uses.filter((q) => q.kind === "seat")) assert.ok(Math.abs(u.z - 700) < 1 && u.up >= 40 && Number.isFinite(u.yaw));
});
test("somebody in the street: you choose what to say, and it is said", async () => {
  const c = await city(), P = c.play; let e = null; for (let i = 0; i < 60 && !e; i += 1) { await c.step(3); e = P.people.find((q) => q.person && !q.down && !q.extra && !q.indoors && !q.ride && (q.person.age ?? 30) > 18); if (!e) c.to(c.live.player.x + 15, c.live.player.z); }
  assert.ok(e, "somebody is about"); c.to(e.x + 1.2, e.z); await c.step(1); await P.act({ act: "ask_person", id: e.id });
  assert.equal(c.asked()?.id, "person", JSON.stringify([c.notes, P.bar.talkingTo])); assert.match(c.asked().title, /^What do you want to say to /); assert.ok(c.words().length >= 2, `${c.words()}`); assert.equal(P.bar.talkingTo, null, "nothing said yet");
  await P.act({ act: "choose", id: c.asked().options[0].id }); assert.equal(P.bar.talkingTo, e.id);
  c.to(e.x + 900, e.z); assert.equal((await P.act({ act: "ask_person" })).ok, false, "nobody to ask");
});
test("one who is walking stops while you choose what to say, and goes on when you leave it", async () => {
  const c = await city(), P = c.play, walks = (q) => q.person && q.moving && !q.down && !q.extra && !q.indoors && !q.ride && (q.person.age ?? 30) > 18; let e = null;
  for (let i = 0; i < 60 && !e; i += 1) { await c.step(3); e = P.people.find(walks); if (!e) c.to(c.live.player.x + 15, c.live.player.z); }
  assert.ok(e, "somebody walks"); const id = e.id, now = () => P.people.find((q) => q.id === id), far = (q, o) => Math.hypot(q.x - o.x, q.z - o.z);
  c.to(e.x + 1.2, e.z); await P.act({ act: "ask_person", id }); assert.equal(c.asked()?.id, "person", c.notes.join("; "));
  const at = { x: now().x, z: now().z }; await c.step(60);
  assert.ok(now(), "still there"); assert.ok(far(now(), at) < .5, `stood still: ${far(now(), at).toFixed(1)} m on`); assert.equal(c.asked()?.id, "person", "and the question with them");
  await P.act({ act: "choose", id: "leave" }); assert.equal(P.talking, null, "let go"); await P.act({ act: "ask_person", id }); assert.equal(c.asked()?.id, "person");
  await P.act({ act: "choose", id: c.asked().options[0].id }); assert.equal(P.bar.talkingTo, id, "near enough to be heard");
});
test("ask for a job at the counter: the real work there, and you are on the shift", async () => {
  const c = await city(), D = DINER.door, P = c.play; c.to(D.x + D.nx, D.z + D.nz); await P.act({ act: "shop_in", ...DINER }); const k = P.shopping.counters.get(DINER.id); c.to(k.x - D.nx * 1.4, k.z - D.nz * 1.4); await c.step(60);
  const o = (await c.every()).find((q) => q.id === "job"); assert.ok(!o.off, o.off); assert.match(o.sub, /, .+ an hour$/);
  await P.act({ act: "choose", id: "job" }); assert.equal(String(c.rec.player.job?.place?.id), DINER.id, c.notes.join("; ")); assert.ok(c.rec.player.clocked);
  await P.act({ act: "use", id: "clerk" }); const again = await c.every(); assert.ok(again.length); assert.ok(!again.some((q) => q.id === "job" && !q.off), "at work here already: not asked for again");
});
test("goods off the shelf: the till asks for the money, one goes back, the rest is paid", async () => {
  const c = await city(), P = c.play, GNC = { id: "272647187", door: { x: -1710.449, y: 6.696, z: -310.189, nx: -0.152, nz: -0.988 } }, D = GNC.door; c.at.ms += 120_000; c.to(D.x + D.nx, D.z + D.nz, D.y);
  { const r = await P.act({ act: "shop_in", ...GNC }); assert.ok(r.ok, r.error); } const all = P.shopping.told().goods, pick = all.map((g, i) => ({ ...g, i })).filter((g) => R.items[g.sku].price < 5000), a = pick[0], b = pick.find((g) => g.sku !== a.sku);
  for (const g of [a, b]) assert.ok((await P.act({ act: "shop_take", good: g.i })).ok); assert.equal(P.asks.snapshot().basket.n, 2); assert.equal(c.asked(), null, "not till you are at the till");
  const t = P.shopping.behindTill(); c.at.ms += 20_000; c.to(t.x + Math.sin(t.yaw) * -1.6, t.z + Math.cos(t.yaw) * -1.6, D.y); await c.step(60);
  assert.equal(c.asked()?.id, "pay", c.notes.join("; ")); assert.match(c.asked().title, /^Pay .+\?$/); assert.equal(c.asked().title, `Pay ${P.asks.snapshot().basket.total}?`);
  await P.act({ act: "choose", id: "back" }); assert.equal(c.asked().title, "Put back what?"); await P.act({ act: "choose", id: a.sku }); assert.equal(P.asks.snapshot().basket.n, 1); assert.equal(c.asked().id, "pay");
  await P.act({ act: "choose", id: "leave" }); await c.step(30); assert.equal(c.asked(), null, "not asked again while you stand there"); assert.match(P.asks.snapshot().uses.find((u) => u.kind === "clerk").does, /^Pay /);
  await P.act({ act: "use", id: "clerk" }); await P.act({ act: "choose", id: "pay" }); assert.equal(P.asks.snapshot().basket.n, 0, c.notes.join("; ")); assert.ok(c.notes.some((q) => /^Paid /.test(q)));
});
test("a home's chairs are where its own file has them, and only what is sat on is kept", async () => {
  // Two storeys, the way in on the upper one; a chair turned a quarter, a bed.
  const house = { storeys: [{ elevation_m: 0, objects: [{ role: "sofa", position_m: [2, 0, 3], size_m: [2, 0.8, 0.9], rotation_deg: 0 }] }, { elevation_m: 3, openings: [{ entrance: true }], objects: [{ role: "dining_chair", position_m: [1, 3, -4], size_m: [0.5, 0.9, 0.5], rotation_deg: 90 }, { role: "bed", position_m: [5, 3, 5], size_m: [1.5, 0.5, 2], rotation_deg: 0 }, { role: "lamp", position_m: [0, 3, 0] }] }] };
  const s = homeSeats(slim(house), "42", { x: 100, z: 200 }, 10), chair = s.find((q) => q.name === "Chair"), sofa = s.filter((q) => q.name === "Sofa"), bed = s.filter((q) => q.bed);
  assert.deepEqual([chair.x, chair.z, chair.floor, chair.kind, chair.h], [101.04, 204, 10, "chair", 0.45]); assert.equal(sofa.length, 3); assert.equal(sofa[0].floor, 7); assert.equal(bed.length, 2);
  // Each at its own height: what the city draws there, not one height for all; and a table over the knees is said.
  const two = { storeys: [{ elevation_m: 0, objects: [{ role: "dining_chair", position_m: [0, 0, 0], size_m: [0.45, 0.9, 0.5], rotation_deg: 0, asset: { id: "gallinera_chair" } }, { role: "dining_table", position_m: [0, 0, 0.75], size_m: [1.4, 0.75, 0.8], rotation_deg: 0 }, { role: "bar_stool", position_m: [4, 0, 0], size_m: [0.4, 0.75, 0.4], rotation_deg: 0, asset: { id: "procedural:bar_stool", procedural: true } }, { role: "coffee_table", position_m: [4, 0, 0.5], size_m: [1, 0.45, 0.6], rotation_deg: 0 }] }] };
  const [dining, stool] = homeSeats(slim(two), "7", { x: 0, z: 0 }, 0); assert.ok(dining.h > 0.3 && dining.h < 0.55 && dining.h !== 0.45); assert.equal(dining.table, true); assert.ok(dining.front > 0.15 && dining.front <= 0.28);
  assert.equal(stool.kind, "stool"); assert.equal(stool.h, 0.75); assert.equal(stool.table, undefined, "a coffee table is no table to sit at");
  const files = { "/interiors/v4/overlay/index.json": { tile_deg: 0.01, tiles: { "-12244_3780": 1 } }, "/interiors/v4/overlay/-12244_3780.json": { buildings: { 42: { file: "interiors/v4/houses/a-b/osm-42.json", origin_lon_lat: [-122.4365, 37.8005] } } }, "/interiors/v4/houses/a-b/osm-42.json": house };
  let n = 0; const get = async (u) => { n += 1; const f = files[new URL(u).pathname]; return f ? { ok: true, arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(f)).buffer } : { ok: false }; };
  const H = new HomePlans({ dir: join(DIR, "homes"), store: "http://localhost/", get }), got = await H.of("42", -122.4361, 37.8004); assert.equal(got.house.storeys[1].objects.length, 2);
  n = 0; assert.deepEqual(await new HomePlans({ dir: join(DIR, "homes"), store: "http://localhost/", get }).of("42", -122.4361, 37.8004), got); assert.equal(n, 0, "kept on this machine");
  const c = await city(); c.play.asks.homes = H; const [x, z] = c.live.F.fromLonLat(-122.4361, 37.8004), r = await c.play.act({ act: "home_in", id: "42", door: { x, y: 5, z } }); assert.equal(r.seats, 6, JSON.stringify(r));
  const one = c.play.asks.rooms.get("42").find((q) => q.name === "Chair"); c.to(one.x + 1, one.z, 5); await c.step(2); const u = c.play.asks.snapshot().uses.find((q) => q.id === one.id); assert.ok(u, "within reach"); assert.ok((await c.play.act({ act: "use", id: u.id })).ok); const sit = c.play.asks.snapshot().sit; assert.equal(sit.id, u.id); assert.ok(sit.kind && sit.front > 0); assert.ok(Math.abs(asksInUnreal(c.play.asks.snapshot()).sit.front - sit.front * 100) < 0.1);
  await c.play.act({ act: "stand", why: "thing" }); assert.equal(c.play.asks.snapshot().sit, null); assert.match(c.notes.at(-1), /Something is in the way/);
});
