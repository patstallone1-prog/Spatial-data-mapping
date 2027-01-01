// Homes: the one you are given for how you want to play, its rent, what you keep there, and losing it (docs/151).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";
import { HOME_COMMANDS, packBest, pickStartHome, rentShare, startHomes, yourHomes } from "../docs/city/homes.mjs";
import { homeListings, homeTraits, homePrices, neighbourhoodAt, unitsOf } from "../docs/city/market.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")));
const T0 = Date.UTC(2026, 10, 18, 21), DAY = 86_400_000, HOUR = 3_600_000;
const at = { x: 0, z: 0, lon: -122.435, lat: 37.801 };
const places = Array.from({ length: 60 }, (_, i) => ({ id: `h${i}`, name: `${100 + i} Test Street`, use: "residential", tag: i % 2 ? "house" : "apartments", floors: i % 2 ? 2 : 5, area: i % 2 ? 110 : 500,
  lon: at.lon, lat: at.lat, x: i % 20, z: 0 }));
const join = (w, pid, home = places[0]) => { const r = w.submit(pid, "join", { name: pid, at, home }); assert.ok(r.ok, r.error); return w.players.get(pid); };
//: ``days`` of the game with the player in it all the while.
const play = (w, pid, days) => { const to = w.now + days * DAY; while (w.now < to) { w.submit(pid, "status", { at }); w.step(Math.min(to, w.now + 2 * HOUR)); } };
const ok = (r) => { assert.ok(r.ok, r.error); return r; };
const world = () => new CityWorld(R, { now: T0 });
const said = (w, p) => w.thread(`npc:landlord:${p.id}`)?.msgs.map((m) => m.text) || [];

test("every home command is a player's", () => { for (const c of HOME_COMMANDS) assert.ok(PLAYER_COMMANDS.includes(c), c); });

test("a home's niceness is its own, and moves its price", () => {
  const units = places.flatMap((p) => unitsOf(R, p)), hood = neighbourhoodAt(R, at.lon, at.lat);
  const by = {};
  for (const u of units) {
    const t = homeTraits(R, u);
    assert.deepEqual(t, homeTraits(R, u));
    assert.ok(t.nice >= 1 && t.nice <= 5);
    if (t.view) assert.ok(u.floor >= 4, "a view is from high up");
    (by[t.nice] ||= []).push(homePrices(R, u, hood).rent / u.sqft);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(mean(by[1]) < mean(by[3]) && mean(by[3]) < mean(by[5]));
  assert.ok(homeListings(R, Array.from({ length: 300 }, (_, i) => ({ ...places[i % 60], id: `q${i}` })), { week: 1 }).every((l) => l.nice && l.traits.length));
});

test("the first home suits what you came for", () => {
  assert.ok(rentShare(R, { goal: "trouble" }) < rentShare(R, { goal: "career" }) && rentShare(R, { goal: "career" }) < rentShare(R, { goal: "life" }));
  assert.ok(rentShare(R, { goal: "career", style: { trouble: 2 } }) < rentShare(R, { goal: "career" }), "more trouble, a cheaper home");
  assert.ok(rentShare(R, { goal: "money", style: { economy: 2 } }) > rentShare(R, { goal: "money", style: { economy: 0 } }));
  const homes = startHomes(R, places), rent = (goal) => { let s = 0; for (let i = 0; i < 20; i += 1) s += pickStartHome(R, homes, { goal }, `p${i}`).rent; return s / 20; };
  assert.ok(rent("trouble") < rent("money") && rent("money") < rent("career") && rent("career") < rent("life"));
  assert.equal(pickStartHome(R, [], { goal: "life" }, "x"), null);
});

test("choosing is once, moves you out of the first room, and the first two months are free", () => {
  const w = world(), p = join(w, "ana");
  assert.equal(p.home.room, "room:h0:ana");
  assert.equal(w.submit("ana", "choose_start", { goal: "nonsense", places }).ok, false);
  const before = w.ledger.balance(p.account);
  const r = ok(w.submit("ana", "choose_start", { goal: "life", style: { money: 99 }, places }));
  assert.ok(r.placed && r.rent > 0 && r.traits.words.length);
  assert.equal(p.style.money, 2);
  assert.ok(p.home.room.startsWith("home:") && p.lease.home === p.home.room && p.lease.deposit === 0);
  assert.equal(w.ledger.balance(p.account), before, "nothing to pay to start");
  assert.equal(w.submit("ana", "choose_start", { goal: "money", places }).ok, false);
  play(w, "ana", 59);
  assert.equal(w.billing.open(p.account).filter((b) => b.kind === "rent").length, 0, "nothing in the first two months");
  play(w, "ana", 2);
  assert.deepEqual(w.billing.open(p.account).filter((b) => b.kind === "rent").map((b) => b.owed), [p.lease.rent], "then a month's rent");
  // Another who asks for the same is not given her home.
  const q = join(w, "ben"); ok(w.submit("ben", "choose_start", { goal: "life", places }));
  assert.notEqual(q.home.room, p.home.room);
  w.ledger.check();
});

test("rent: billed each month, a warning at the deadline, out a week later", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "career", places }));
  const home = p.home.room, rent = p.lease.rent;
  play(w, "ana", 60.2);
  const bill = w.billing.bills.get(p.lease.bill);
  assert.equal(bill.owed, rent);
  assert.match(said(w, p).at(-1), /is due/);
  play(w, "ana", 5);
  assert.ok(p.lease.warned, "warned"); assert.ok(bill.owed > rent, "with the late fee");
  assert.match(said(w, p).at(-1), /evicted/);
  assert.match(yourHomes(R, w, p, w.now)[0].sub, /Evicted in 7 days/);
  play(w, "ana", 6.5);
  assert.equal(p.home?.room, home, "still the week");
  play(w, "ana", 1);
  assert.equal(p.home, null); assert.equal(p.lease, null);
  assert.equal(p.evicted.reason, "evicted");
  assert.equal(w.registry.get(home).custody, "owner", "the home is the landlord's to let again");
  assert.equal(bill.status, "dismissed");
  assert.ok(!w.market.taken.has(home.slice(5)));
  ok(w.submit("ana", "acknowledge_eviction")); assert.equal(p.evicted, null);
  w.ledger.check();
});

test("paying ends the warning, and the next month comes in its turn", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "money", places }));
  w.ledger.mint(p.account, R.money(50_000), "external_trade");
  play(w, "ana", 66);
  assert.ok(p.lease.warned);
  ok(w.submit("ana", "pay_bill", { bill: p.lease.bill }));
  play(w, "ana", 1);
  assert.equal(p.lease.bill, null); assert.equal(p.lease.warned, null);
  assert.match(said(w, p).at(-1), /all square/);
  play(w, "ana", 24);
  assert.ok(p.lease.bill, "the second month's");
  assert.ok(p.home);
});

test("nobody is evicted while they are away", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "career", places }));
  play(w, "ana", 66);                                       // billed, late and warned
  assert.ok(p.lease.warned);
  const left = p.lease.evict_at - w.now;
  for (let k = 0; k < 400; k += 1) w.step(w.now + DAY / 2);   // 200 days without them (a server's clock)
  assert.ok(p.home && p.lease.evict_at - w.now > left - 5 * HOUR);
  w.submit("ana", "status", { at }); w.step(w.now + 1);
  assert.ok(p.home, "nor as they come back");
  // A game closed and opened: one long step.
  const v = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w)));
  v.submit("ana", "status", { at }); v.step(v.now + 90 * DAY);
  assert.ok(v.players.get("ana").home);
  assert.equal(v.billing.open("player:ana").filter((b) => b.kind === "rent").length, 1, "one month at most waits for them");
});

test("what you keep at home: put away, taken, safe when you die, and moved with you", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "life", places }));
  p.inventory = { hammer: 2, bread: 1 };
  assert.equal(w.submit("ana", "home_store", { item: "hammer", at: { x: 900, z: 900 } }).ok, false, "only at home");
  ok(w.submit("ana", "home_store", { item: "hammer", at }));
  ok(w.submit("ana", "home_store", { all: true }));
  assert.deepEqual(p.stored, { hammer: 1, bread: 1 }); assert.deepEqual(p.inventory, { hammer: 1 });
  assert.equal(w.submit("ana", "home_store", { item: "hammer", qty: 5 }).ok, false);
  assert.equal(w.submit("ana", "home_take", { item: "hammer", qty: 5 }).ok, false);
  ok(w.submit("ana", "home_take", { item: "bread" }));
  // Killed: everything on you is gone; what is at home is not.
  const d = w.die(p, "a fall");
  assert.deepEqual(d.lost, { hammer: 1, bread: 1 }); assert.deepEqual(p.inventory, {}); assert.deepEqual(p.stored, { hammer: 1 });
  // Moved to another: everything there goes too.
  w.ledger.mint(p.account, R.money(50_000), "external_trade");
  const l = homeListings(R, Array.from({ length: 300 }, (_, i) => ({ ...places[i % 60], id: `q${i}` })), { week: Math.floor(w.time.day / 7) }).find((x) => x.kind === "rent");
  const old = p.home.room, r = ok(w.submit("ana", "rent_home", { listing: l }));
  assert.equal(r.moved, 1); assert.notEqual(p.home.room, old); assert.deepEqual(p.stored, { hammer: 1 });
  assert.equal(w.registry.get(old).custody, "owner");
  // Arrested: what is on you is gone, what is at home is not.
  p.inventory = { bread: 2 };
  assert.deepEqual(w.custody(p, [], {}).lost, { bread: 2 });
  assert.deepEqual(p.inventory, {}); assert.deepEqual(p.stored, { hammer: 1 });
  w.ledger.check();
});

test("put down inside your home it stays, and nobody else may take it", () => {
  const w = world(), p = join(w, "ana"), q = join(w, "ben", places[1]);
  ok(w.submit("ana", "choose_start", { goal: "life", places }));
  p.inventory = { bread: 1 };
  const r = ok(w.submit("ana", "drop", { item: "bread", home: p.home.building, at }));
  assert.ok(r.kept);
  assert.equal(w.submit("ben", "pick_up", { id: r.dropped, at }).ok, false);
  for (let k = 0; k < 420; k += 1) w.items.set(`x${k}`, { id: `x${k}`, item: "nail", qty: 1, x: 0, z: 0 });
  for (let k = 0; k < 30; k += 1) w.trimGround();
  assert.ok(w.items.has(r.dropped), "not cleared away as the street's is");
  ok(w.submit("ana", "pick_up", { id: r.dropped }));
  assert.equal(p.inventory.bread, 1);
  assert.ok(q);
});

test("evicted: the most valuable that fits is kept, the rest is lost, the cars stay", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "career", places }));
  p.stored = { hammer: 1, sofa: 1, bread: 3 };
  w.registry.register("car:x", "vehicle", p.account, { model: Object.keys(R.vehicles.models)[0], plate: "1" }, w.now);
  const e = w.evict(p, "evicted");
  assert.deepEqual(e.kept, { hammer: 1 }); assert.equal(e.lost.bread, 3);
  assert.equal(p.inventory.hammer, 1); assert.deepEqual(p.stored, {});
  assert.equal(w.registry.get("car:x").owner, p.account);
  // And dying costs what is on you, home or none.
  const d = w.die(p, "a fall");
  assert.equal(d.lost.hammer, 1); assert.deepEqual(p.inventory, {});
  const { kept } = packBest(R, { hammer: 500 }, {}, 1e9);
  assert.ok(kept.hammer < 500 && kept.hammer > 0, "no more than the slots hold");
});

test("moving out with nowhere to go is only done when told so", () => {
  const w = world(), p = join(w, "ana");
  ok(w.submit("ana", "choose_start", { goal: "career", places }));
  p.stored = { bread: 1 };
  assert.match(w.submit("ana", "end_lease").error, /no other home/);
  ok(w.submit("ana", "end_lease", { leave: true }));
  assert.equal(p.home, null);
});

test("two homes owned: live in either, and one lost leaves you the other", () => {
  const w = world(), p = join(w, "ana");
  w.ledger.mint(p.account, R.money(9_000_000), "external_trade");
  const sale = homeListings(R, Array.from({ length: 900 }, (_, i) => ({ ...places[i % 60], id: `q${i}` })), { week: Math.floor(w.time.day / 7) }).filter((x) => x.kind === "sale");
  ok(w.submit("ana", "buy_home", { listing: sale[0], mortgage: false }));
  assert.equal(p.lease, null, "the room is given up");
  ok(w.submit("ana", "buy_home", { listing: sale[1], mortgage: false }));
  p.stored = { bread: 1 };
  assert.equal(p.home.room, `home:${sale[1].home}`);
  ok(w.submit("ana", "move_home", { home: `home:${sale[0].home}` }));
  assert.equal(p.home.room, `home:${sale[0].home}`);
  assert.equal(yourHomes(R, w, p, w.now).length, 2);
  const r = ok(w.submit("ana", "sell_home", { home: `home:${sale[0].home}` }));
  assert.equal(r.moved, 1); assert.equal(p.home.room, `home:${sale[1].home}`); assert.deepEqual(p.stored, { bread: 1 });
  w.ledger.check();
});

test("a game saved before this: its room by the day becomes a home by the month", () => {
  const w = world(), p = join(w, "ana");
  const o = JSON.parse(JSON.stringify(w)), q = o.players.find((x) => x.id === "ana");
  q.lease = null; q.home.paid_until = T0; delete q.housing;
  const v = CityWorld.fromJSON(R, o), a = v.players.get("ana");
  assert.ok(a.lease.starter && a.lease.next === v.now + 60 * DAY && a.lease.rent === R.start.room_rent_per_day * 30);
  ok(v.submit("ana", "choose_start", { goal: "money", places }));
  assert.ok(a.home.room.startsWith("home:"));
  assert.ok(p);
});
