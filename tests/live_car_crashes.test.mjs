// What your car runs into and what it does to both, a shot into a car, and having yours put right at a repair shop, in the real city
// with its own books (server/live/car-crashes.mjs, docs/220-cars.md).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { HOMES_WITH_VALUABLES, shutHomes } from "../server/live/home.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { OwnCars } from "../server/live/own-cars.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { asksInUnreal } from "../server/live/serve.mjs";
import { HomePlans, homeSeats, slim } from "../server/live/seats.mjs";
import { LiveCity } from "../server/live/sim.mjs";

import { halfOf, rowOf } from "../docs/city/car-dents.mjs";
import { damageLevel } from "../docs/city/crash.mjs";
import { isWorkshop } from "../docs/city/workshop.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const { R, canon } = loadCity(), DIR = mkdtempSync(join(tmpdir(), "kerbside-asks-")), T0 = Date.UTC(2026, 11, 17, 21, 0);
const district = loadDistrict({ R, canon, cachePath: join(DIR, "d.json"), area: [37.7990, -122.4392, 37.8026, -122.4334] }); canon.extend(district.places);
async function city() {
  const at = { ms: T0 }, economy = new LiveEconomy({ R, canon, state: null, now: () => at.ms }), rec = {};
  const live = new LiveCity({ R, district, now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => rec.player, world: () => rec.world, home: () => ({ x: 0, z: 0, yaw: 0, building: "1" }),
    send: async (command, args) => { at.ms += 1500; economy.setPosition(play.at.x, play.at.z); const out = await economy.command(command, args), r = out.result || {}; return { ...r, ok: Boolean(out.ok) && r.ok !== false, error: r.error || out.error }; } }));
  play.fresh = async () => { const r = await economy.read(); rec.player = r.player; rec.world = r.world; };
  play.asks.homes = new HomePlans({ dir: null, store: "http://localhost/", get: async () => ({ ok: false }) });
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  const to = (x, z, y = 7) => { Object.assign(play.at, { x, z, y }); Object.assign(live.player, { x, z, speed: 0, y: y + 0.9 }); economy.setPosition(x, z); };
  const notes = [], notify = play.notify.bind(play); play.notify = (t) => { notes.push(t); return notify(t); };
  to(-1491.4, -332.1); await economy.ensureJoined(); await play.fresh(); await play.bar.loading; await step(2);
  return { economy, at, live, play, step, to, notes, rec, asked: () => play.choices.snapshot(),
    //: Every answer there is, through "Something else" to the last of them.
    every: async () => { const all = []; for (let i = 0; i < 5; i += 1) { const o = play.choices.snapshot()?.options || []; assert.ok(o.length <= 3, o.map((q) => q.word).join()); all.push(...o.filter((q) => q.id !== "other")); if (!o.some((q) => q.id === "other")) break; await play.act({ act: "choose", id: "other" }); } return all; }, words: () => play.choices.snapshot()?.options.map((o) => o.word) };
}


const money = async (c) => { const w = await c.economy.wallet(); return w.balance + (w.cash || 0); };

const own = async (c, id = "sedan.civic") => {
  const p = c.rec.player, a = c.rec.world.registry.held(p.account).find((q) => q.kind === "vehicle"); if (a) return a.id;
  { const E = c.economy, L = await E.authority.liveWorld(); L.world.ledger.mint(L.world.players.get(p.id).account, 10_000_000, "external_trade", { kind: "test", memo: "test", at: L.world.now, key: "test:car" }); await E.authority.commit(L.version, L.world, L.srv, null); } const r = await c.play.cars.buy(id, 0); assert.ok(r.ok, r.error); await c.play.fresh(); return r.vehicle;
};
const at = (c, x, z, yaw = 0, speed = 12) => { c.live.setPlayer({ x, z, y: 7, yaw, speed, driving: true }); Object.assign(c.play.car, { active: true, x, z, yaw, speed }); c.economy.setPosition(x, z); c.at.ms += 600_000; };
const blow = (c, more) => { const k = c.play.car; return c.play.act({ act: "crash", n: (c.n = (c.n || 0) + 1), what: "wall", at: [k.x, k.z - 2.28, 0.5], way: [0, 1], v: 12, slip: [0, 0], me: [k.x, k.z, 0], own: 12, ...more }); };

test("a wall, a pole and a parked car: yours bends where it was hit, theirs is shoved, and it is kept", async () => {
  const c = await city(), P = c.play, id = await own(c); await P.act({ act: "cars", crash: 1 }); assert.ok((await P.takeCar({ id })).ok); at(c, P.at.x, P.at.z); await c.step(2);
  const attrs = () => c.rec.world.registry.get(id).attrs; assert.equal(P.snapshot().drive.dmg, 0);
  let r = await blow(c, { v: 0.4 }); assert.equal(r.dmg, 0, "a touch is nothing"); r = await blow(c, { v: 4 }); await P.fresh(); const light = attrs().damage.front; assert.ok(r.ok && r.dmg > 0 && r.row.length > 20_000, r.error); assert.ok(light > 0.02 && light < 0.4, `${light}`);
  r = await blow(c, { v: 11 }); await P.fresh(); assert.ok(attrs().damage.front > light); assert.equal(attrs().damage.marks[0][0], "d"); const mine = P.snapshot().drive; assert.ok(mine.dmg === r.dmg && mine.pace < 1, JSON.stringify(mine));
  assert.ok(c.notes.some((n) => /repair shop/.test(n)), c.notes.join("; "));
  const parked = P.shownVehicles.find((v) => v.parked && v.vehicle && v.model !== "bike"); assert.ok(parked); const was = { x: parked.x, z: parked.z }, side = parked.yaw || 0, out = [Math.cos(side), -Math.sin(side)], from = { x: parked.x + out[0] * 3.2, z: parked.z + out[1] * 3.2 };
  Object.assign(P.at, from); Object.assign(c.live.player, from); at(c, from.x, from.z, Math.atan2(out[0], out[1]), 9); await c.step(1);
  r = await P.act({ act: "crash", n: 90, what: "car", id: parked.id, at: [parked.x + out[0] * 0.9, parked.z + out[1] * 0.9, 0.55], way: out, v: 9, slip: [0, 0], me: [from.x, from.z, Math.atan2(out[0], out[1])], own: 9 }); assert.ok(r.ok, r.error); await c.step(30); await P.fresh();
  const theirs = c.rec.world.harm.get(parked.id); assert.ok(Math.max(theirs.damage.left, theirs.damage.right) > 0.1, JSON.stringify(theirs.damage)); assert.ok(theirs.condition < 100);
  const now = P.shownVehicles.find((v) => v.id === parked.id), moved = (now.x - was.x) * -out[0] + (now.z - was.z) * -out[1]; assert.ok(moved > 0.2 && moved < 9, `shoved ${moved} m`);
  const told = c.live.snapshot().vehicles.find((v) => v.id === parked.id); assert.ok(told.dmg > 0); const row = await P.act({ act: "car_damage", id: parked.id }); assert.equal(Buffer.from(row.row, "base64").length, 288 * 9 * 8); assert.equal(row.dmg, told.dmg);
  // The same after the city is shut and opened again.
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(c.rec.world.toJSON()))); assert.deepEqual(again.registry.get(id).attrs.damage, attrs().damage); assert.deepEqual(again.harm.get(parked.id).damage, theirs.damage);
});
test("the first crash in another car is a crash of its own, though Unreal counts each car's from 1", async () => {
  // (2 January 2027: three crashes in three cars said "-33 health" each, and only the first was booked.)
  const c = await city(), P = c.play, id = await own(c); await P.act({ act: "cars", crash: 1 }); assert.ok((await P.takeCar({ id })).ok); at(c, P.at.x, P.at.z); await c.step(2);
  const hurt = () => (c.rec.player.injuries || []).length, bent = () => c.rec.world.registry.get(id).attrs.damage.front;
  assert.ok((await blow(c, { n: 1, v: 9 })).ok); await P.fresh(); const first = { hurt: hurt(), bent: bent() }; assert.ok(first.hurt === 1 && first.bent > 0);
  c.at.ms += 60_000; assert.ok((await blow(c, { n: 1, v: 9 })).ok); await P.fresh(); assert.equal(hurt(), 2, "hurt again"); assert.ok(bent() > first.bent, "and bent further");
});
test("two of the city's cars taken one after another and both run into the same third one: hurt, damaged and booked both times", async () => {
  const c = await city(), P = c.play; await P.act({ act: "cars", crash: 1 }); await c.step(2);
  const W = () => c.rec.world, cars = P.shownVehicles.filter((v) => v.parked && v.vehicle && v.model !== "bike").slice(0, 3); assert.equal(cars.length, 3);
  // (An offence nobody brought in is forgotten after a few hours of the city's: each is counted by its number as it is booked.)
  const mine = (list) => (c.rec.player[list] || []), booked = new Set(), books = () => { for (const o of mine("offences")) if (/a crash into/.test(o.memo)) booked.add(o.id); return { hurt: mine("injuries").filter((q) => /crash/.test(q.cause)).length, crashes: booked.size }; }, seen = [books()];
  for (const mine of [cars[0], cars[2]]) {
    const theirs = P.shownVehicles.find((v) => v.id === cars[1].id), was = W().harm.get(theirs.id)?.condition ?? 100, yaw = theirs.yaw || 0, f = [-Math.sin(yaw), -Math.cos(yaw)], me = [theirs.x - f[0] * 4.6, theirs.z - f[1] * 4.6, yaw];
    c.to(me[0], me[1]); assert.ok((await P.act({ act: "car", id: mine.id })).ok); at(c, me[0], me[1], yaw, 11); await c.step(1);
    const r = await P.act({ act: "crash", n: 1, what: "car", id: theirs.id, at: [theirs.x - f[0] * 2.3, theirs.z - f[1] * 2.3, 0.55], way: [-f[0], -f[1]], v: 11, slip: [0, 0], me, own: 11 }); assert.ok(r.ok && r.dmg > 0, r.error);
    await P.fresh(); seen.push(books()); assert.ok(W().harm.get(mine.id)?.condition < 100, "the one you drove is damaged in the books"); assert.ok(W().harm.get(theirs.id).condition < was, "and the other one further");
    await P.act({ act: "out" }); Object.assign(P.car, { active: false }); c.at.ms += 60_000;
  }
  assert.deepEqual(seen.map((b) => b.hurt), [0, 1, 2]); assert.deepEqual(seen.map((b) => b.crashes), [0, 1, 2]);
});
test("foot down after the blow you touch it again: one crash, one offence; a minute later it is another", async () => {
  // (2 January 2027, seen on the M5: 21 mph into a parked car and 10 mph into it again a moment later were two offences.)
  const c = await city(), P = c.play, id = await own(c); await P.act({ act: "cars", crash: 1 }); assert.ok((await P.takeCar({ id })).ok); await c.step(2);
  const v = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike"), yaw = v.yaw || 0, f = [-Math.sin(yaw), -Math.cos(yaw)], booked = new Set(), bent = () => c.rec.world.registry.get(id).attrs.damage.front;
  const into = async (speed) => { const q = P.shownVehicles.find((k) => k.id === v.id), me = [q.x - f[0] * 4.6, q.z - f[1] * 4.6, yaw]; const r = await P.act({ act: "crash", n: 1, what: "car", id: v.id, at: [q.x - f[0] * 2.3, q.z - f[1] * 2.3, 0.55], way: [-f[0], -f[1]], v: speed, slip: [0, 0], me, own: speed }); assert.ok(r.ok, r.error); await P.fresh(); for (const o of c.rec.player.offences || []) if (/a crash into/.test(o.memo)) booked.add(o.id); return booked.size; };
  c.to(v.x - f[0] * 5, v.z - f[1] * 5); at(c, v.x - f[0] * 5, v.z - f[1] * 5, yaw, 9); await c.step(1);
  assert.equal(await into(9.4), 1); const first = bent(); c.at.ms += 300; assert.equal(await into(4.5), 1, "the same crash"); assert.ok(bent() > first, "though it bends the car further");
  c.at.ms += 60_000; assert.equal(await into(4.5), 2, "another crash");
});
test("a car struck twice goes on from where the first blow left it, never back into yours", async () => {
  const c = await city(), P = c.play, id = await own(c); await P.act({ act: "cars", crash: 1 }); assert.ok((await P.takeCar({ id })).ok); await c.step(2);
  const v = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike"), see = () => P.shownVehicles.find((q) => q.id === v.id), yaw = v.yaw || 0, f = [-Math.sin(yaw), -Math.cos(yaw)], on = (q) => (q.x - v.x) * f[0] + (q.z - v.z) * f[1];
  const into = async (n, speed) => { const q = see(), me = [q.x - f[0] * 4.6, q.z - f[1] * 4.6, yaw]; const r = await P.act({ act: "crash", n, what: "car", id: v.id, at: [q.x - f[0] * 2.3, q.z - f[1] * 2.3, 0.55], way: [-f[0], -f[1]], v: speed, slip: [0, 0], me, own: speed }); assert.ok(r.ok, r.error); };
  c.to(v.x - f[0] * 5, v.z - f[1] * 5); at(c, v.x - f[0] * 5, v.z - f[1] * 5, yaw, 6); await c.step(1); await into(50, 6); await c.step(12); const first = on(see()); assert.ok(first > 0.3, `shoved ${first} m`);
  const said = () => c.notes.filter((t) => /^Crash at/.test(t)).length, had = said(); assert.ok(had > 0);
  await into(51, 5); assert.equal(said(), had, "one crash, told once"); let least = Infinity; for (let i = 0; i < 15; i += 1) { await c.step(1); least = Math.min(least, on(see())); }
  assert.ok(least > first - 0.05, `back to ${least} m from ${first}`); assert.ok(on(see()) > first + 0.2, `on to ${on(see())} m`);
});
test("a car you pushed stands where Unreal has it, goes on from there when it is struck again, and is driven off from there", async () => {
  const c = await city(), P = c.play, v = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike"), see = () => P.shownVehicles.find((q) => q.id === v.id), yaw = v.yaw || 0, f = [-Math.sin(yaw), -Math.cos(yaw)];
  const put = (m, turn = 0) => [v.x + f[0] * m, v.z + f[1] * m, yaw + turn], near = (q, m) => Math.hypot(q.x - v.x - f[0] * m, q.z - v.z - f[1] * m) < 0.02;
  for (const m of [0.4, 1.3, 2.1]) { assert.ok((await P.act({ act: "shoved", id: v.id, lies: put(m, 0.1) })).ok); await c.step(2); assert.ok(near(see(), m), `${m}: ${see().x - v.x}, ${see().z - v.z}`); }
  assert.ok(Math.abs(see().yaw - yaw - 0.1) < 0.01); assert.equal((await P.act({ act: "shoved", id: v.id, lies: put(60) })).ok, false, "not across the city");
  const id = await own(c); await P.act({ act: "cars", crash: 1 }); assert.ok((await P.takeCar({ id })).ok); at(c, ...put(-2.6).slice(0, 2), yaw, 6); await c.step(1);
  // Unreal has it a little further on than the helper had: the blow is from there, and its next word is the last.
  const r = await P.act({ act: "crash", n: 60, what: "car", id: v.id, at: [...put(0.1).slice(0, 2), 0.55], way: [-f[0], -f[1]], v: 6, slip: [0, 0], me: put(-2.3), own: 6, lies: put(2.4) }); assert.ok(r.ok && r.dmg > 0, r.error);
  await c.step(1); const on = (see().x - v.x) * f[0] + (see().z - v.z) * f[1]; assert.ok(on > 2.3 && on < 5, `${on} m`); await P.act({ act: "shoved", id: v.id, lies: put(4) }); await c.step(5); assert.ok(near(see(), 4));
  // (Its owner drives it away: from where it stands, and on to its way, never in one leap.)
  const real = P.live.vehicles.find((q) => q.id === v.id), was = { x: real.x, z: real.z }; let last = null, leap = 0;
  for (let i = 0; i < 40; i += 1) { const q = P.crashes.drawn({ ...real, x: was.x + f[0] * i * 0.4, z: was.z + f[1] * i * 0.4, yaw }); if (last) leap = Math.max(leap, Math.hypot(q.x - last.x, q.z - last.z)); last = q; c.at.ms += 100; }
  assert.ok(leap < 0.75, `${leap} m in a tenth of a second`); assert.ok(Math.hypot(last.x - was.x - f[0] * 15.6, last.z - was.z - f[1] * 15.6) < 0.05, "and on its own way in the end");
});
test("struck hard, a car of yours and one of the city's stand where you pushed them, for good", async () => {
  const c = await city(), P = c.play, id = await own(c); await P.act({ act: "cars", crash: 1 });
  const E = c.economy, two = (await P.send("buy_vehicle", { model: "suv", used_years: 0 })).vehicle; await P.fresh(); assert.ok(two && two !== id); await P.act({ act: "cars", crash: 1 }); P.cars.at = -Infinity; c.at.ms += 2000; await c.step(2);
  assert.ok(E); const theirs = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike" && !P.cars.has(q.id)); let n = 200;
  for (const v of [P.shownVehicles.find((q) => q.id === two), theirs]) {
    assert.ok(v, "stands in the street"); const see = () => P.shownVehicles.find((q) => q.id === v.id), yaw = v.yaw || 0, f = [-Math.sin(yaw), -Math.cos(yaw)], put = (m) => [v.x + f[0] * m, v.z + f[1] * m, yaw], on = () => (see().x - v.x) * f[0] + (see().z - v.z) * f[1];
    c.to(...put(-5).slice(0, 2)); Object.assign(P.car, { vehicle: id, model: "sedan" }); at(c, ...put(-4.6).slice(0, 2), yaw, 12); await c.step(1);
    const r = await P.act({ act: "crash", n: n += 1, what: "car", id: v.id, at: [...put(-2.3).slice(0, 2), 0.55], way: [-f[0], -f[1]], v: 12, slip: [0, 0], me: put(-4.6), own: 12, lies: put(0) }); assert.ok(r.ok, r.error); assert.ok(!c.notes.some((t) => /it is fine/.test(t)), c.notes.join("; "));
    for (const m of [1, 3, 5.2]) { assert.ok((await P.act({ act: "shoved", id: v.id, lies: put(m) })).ok); await c.step(2); }
    { await P.fresh(); const L = await E.authority.liveWorld(), a = P.cars.has(v.id) ? L.world.registry.get(v.id).attrs : L.world.harm.get(v.id); assert.ok(a.damage?.rear > 0.05 && a.damage.marks.some((m) => m[0] === "d" && m[7] > 0.05) && a.condition < 100, `${v.id}: kept in the books ${JSON.stringify(a.damage)}`); assert.ok(P.crashes.dmg(v.id) > 0); }
    await c.step(60); assert.ok(Math.abs(on() - 5.2) < 0.05, `${v.id}: ${on()} m`);
    const again = await P.act({ act: "crash", n: n += 1, what: "car", id: v.id, at: [...put(3).slice(0, 2), 0.55], way: [-f[0], -f[1]], v: 9, slip: [0, 0], me: put(0.6), own: 9, lies: put(5.2) }); assert.ok(again.ok, again.error); await c.step(1); assert.ok(on() > 5.1, `${v.id} back to ${on()} m`);
    await P.act({ act: "shoved", id: v.id, lies: put(7) }); await c.step(10); assert.ok(Math.abs(on() - 7) < 0.05, `${v.id}: ${on()} m`);
  }
});
test("a stolen car you left is run into where it stands, and the city keeps what that did to it", async () => {
  const c = await city(), P = c.play, v = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike"); (P.had ||= new Map()).set("left-one", { model: "sedan", plate: "7ABC123", shade: 0 });
  Object.assign(P.car, { vehicle: v.id, model: v.model, plate: v.plate }); at(c, v.x, v.z, 0, 11);
  const r = await P.act({ act: "crash", n: 7, what: "car", id: "left-one", at: [v.x, v.z - 2.3, 0.55], way: [0, 1], v: 11, slip: [0, 0], me: [v.x, v.z, 0], own: 11, them: [v.x, v.z - 4.6, 0] });
  assert.ok(r.ok && r.dmg > 0, r.error); assert.ok(P.crashes.dmg("left-one") > 0); assert.ok(P.world().harm.get("left-one").damage.marks.length > 0);
});

test("a shot goes into the car in front of you and nobody behind it", async () => {
  const c = await city(), P = c.play, v = P.shownVehicles.find((q) => q.parked && q.vehicle && q.model !== "bike"), yaw = v.yaw || 0, out = [Math.cos(yaw), -Math.sin(yaw)]; c.at.ms += 600_000; c.to(v.x + out[0] * 5, v.z + out[1] * 5);
  const from = { x: P.at.x, y: P.at.y + 1.5, z: P.at.z }, d = { x: -out[0] * 0.98, y: -0.18, z: -out[1] * 0.98 }, hit = P.crashes.inLine(from, d, 60); assert.ok(hit, "met"); assert.equal(hit.v.id, v.id); assert.ok(hit.m > 2.5 && hit.m < 5); const got = []; const send = P.send; P.send = async (...a) => { const r = await send(...a); got.push([a[0], r]); return r; }; await P.crashes.shot(hit); await P.fresh(); assert.ok(got.every(([, r]) => r.ok), JSON.stringify(got));
  const h = c.rec.world.harm.get(v.id); assert.equal(h.damage.marks.filter((m) => m[0] === "h").length, 1); assert.ok(h.condition < 100); assert.ok(c.live.snapshot().vehicles.find((q) => q.id === v.id).dmg > 0);
});
test("at a repair shop it stands on the menu with its price, and is brand new when it is paid", async () => {
  const c = await city(), P = c.play, W = () => c.rec.world, id = await own(c), shop = [...c.live.roster.places.values()].find((p) => isWorkshop(R, p, W().bizAt(p.id))); assert.ok(shop, "a repair shop in the district");
  assert.deepEqual(P.crashes.repairs(shop), [], "nothing to do on a car as new");
  await P.act({ act: "cars", crash: 1 }); await P.takeCar({ id }); at(c, P.at.x, P.at.z); await blow(c, { v: 10 }); await P.fresh(); c.at.ms += 600_000; c.live.player.driving = false; c.to(shop.x, shop.z); await P.act({ act: "out" }); await P.fresh(); P.cars.at = -Infinity;
  const stood = () => P.snapshot().stood.find((q) => q.id === id); assert.ok(stood().dmg > 0 && stood().pace < 1, "left outside with its dents");
  const [q] = P.crashes.repairs(shop); assert.ok(q && !q.off, JSON.stringify(q)); assert.match(q.name, /Hanto Kitsu/); assert.match(q.info, /Front end/);
  const L = P.menus.show(shop, { c: null }); assert.ok(L.ok, L.error); const list = await P.act({ act: "menu_list" }), line = list.items.find((i) => i.id === q.id); assert.ok(line, JSON.stringify(list.items.map((i) => i.name)));
  const set = await P.act({ act: "menu_set", id: q.id, n: 1 }); assert.equal(set.sum.count, 1); const had = await money(c), paid = await P.act({ act: "menu_pay" }); assert.ok(paid.ok, paid.error); { const gone = had - await money(c); assert.ok(gone >= q.price && gone <= q.price * 1.03, `${gone} of ${q.price}: no more than the card's fee on top`); } await P.fresh();
  const a = W().registry.get(id).attrs; assert.equal(a.damage, null); assert.equal(a.condition, 100); assert.equal(damageLevel(a.damage), "new"); assert.equal(P.crashes.dmg(id), 0); assert.deepEqual(P.crashes.repairs(shop), []);
  assert.deepEqual(stood(), { id, dmg: 0, pace: 1, pull: 0, smoke: 0 }, "and as new where it stands outside");
});
test("a car of yours stands along its kerb, whichever way the street runs", () => {
  for (const turn of [0.16, 0.6, 1.2, -2.98]) {
    const dx = -Math.sin(turn), dz = -Math.cos(turn), onRoad = (x, z) => { const across = x * -dz + z * dx, along = x * dx + z * dz; return across < 2 && across > -10 && along > -60 && along < 60; };   // (the kerb two meters to the right of the way ``turn`` looks)
    const P = { live: { city: { kerbside: { onRoad } } } }; P.kerbNear = (x, z, r) => LivePlay.prototype.kerbNear.call(P, x, z, r);
    const q = new OwnCars(P).alongKerb(0, 0), off = Math.abs(Math.atan2(Math.sin(q.yaw - turn), Math.cos(q.yaw - turn))); assert.ok(off < 0.05, `${off} askew at ${turn}`);
    const across = q.x * -dz + q.z * dx; assert.ok(Math.abs(across - 0.85) < 0.15, `${across}: its middle 1.15 m out from the kerb`);
  }
});

test("Unreal has shown and played a blow already: it is told the bodies to work with, what is on the car in so many words, and the sound is not played twice", async () => {
  const c = await city(), P = c.play, id = await own(c), table = (await P.act({ act: "cars", crash: 1 })).cars; assert.ok(table.length >= 16);
  for (const row of table) { const s = row.shell; assert.ok([...s.dims, ...s.wheels, ...s.front, ...s.rear, ...s.side, s.bumper, s.edge].every(Number.isFinite), row.id); assert.ok(s.wheels[0] < 0 && s.wheels[1] > 0 && s.wheels[3] <= s.dims[0] / 2, row.id); }
  assert.ok((await P.takeCar({ id })).ok); at(c, P.at.x, P.at.z); await c.step(2); const played = [], noises = [], hear = P.sounds.hear; P.sounds.hear = (k, ...a) => { played.push(k); return hear(k, ...a); }; const noise = P.noise.bind(P); P.noise = (k, ...a) => { noises.push(k); return noise(k, ...a); };
  let r = await blow(c, { v: 11, heard: true }); assert.ok(r.ok, r.error); assert.ok(!played.includes("crash"), played.join()); assert.ok(noises.includes("crash"), "the street hears it all the same");
  const mine = P.crashes.body(P.crashes.you()), row = Buffer.from(halfOf(rowOf({ ...r.harm, scratch: Math.max(...r.harm.scrapes) }, mine.dims, mine.body)).buffer).toString("base64"); assert.ok(row === r.row, "the words say what the row does"); assert.deepEqual(r.harm.marks[0][0], "d");
  const asked = await P.act({ act: "car_damage", id }); assert.deepEqual(asked.harm, r.harm);
  r = await blow(c, { v: 11 }); assert.ok(played.includes("crash"));
  const loud = P.snapshot().drive.loud; assert.ok(loud > 0 && loud <= 1); P.volume = 0; assert.equal(P.snapshot().drive.loud, 0);
});
