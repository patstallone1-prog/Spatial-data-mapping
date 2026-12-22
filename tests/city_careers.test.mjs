// Going to work at a door (docs/city/careers.mjs, docs/150): hours worked count in their line of
// work, better rungs ask for them, milestones pay once, a place's game is a shift of its own, and
// saved games from before hours were counted keep their standing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { bestRung, careerFromTasks, freshCareer, hoursAll, hoursIn, hoursText, jobBoard, ladderOf, nextMilestone, nextRung, positionRung } from "../docs/city/careers.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { HOURS as KEPT_HOURS } from "../docs/city/opening-hours.mjs";
import { POSITIONS } from "../docs/city/staffing.mjs";
import { CIRCUITS, MOUNTS, REPAIRS } from "../docs/city/workshop.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const m = R.money, MIN = 60_000, HOUR = 60 * MIN;
const WED_NOON = Date.UTC(2026, 10, 11, 20, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const diner = { id: "k1", x: 0, z: 0, name: "Chestnut Diner", keys: ["use:restaurant", "shop:american"], area: 140, ...MARINA };
const bakery = { id: "k2", x: 10, z: 0, name: "Fillmore Bakery", keys: ["use:retail", "shop:bakery"], area: 90, ...MARINA };
const garage = { id: "g1", x: 20, z: 0, name: "Lombard Auto", keys: ["use:industrial"], area: 300, ...MARINA };
const books = { id: "s1", x: 30, z: 0, name: "Union Books", keys: ["use:retail", "shop:books"], area: 100, ...MARINA };
const at = (pl) => ({ x: pl.x, z: pl.z, lon: pl.lon, lat: pl.lat, county: pl.county });
const spots = { counter: { x: 0, z: 0 }, back: { x: 0, z: 0 }, kerb: { x: 0, z: 0 } };

function world() {
  const w = new CityWorld(R, { now: WED_NOON, seed: "careers-test" });
  w.submit("ana", "join", { name: "Ana Cook", at: at(diner) });
  return w;
}
const ana = (w) => w.players.get("ana");
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const start = (w, place, more = {}) => w.submit("ana", "start_work", { place, spots, at: at(place), ...more });
//: ``hours`` of the clock worked: something done in every stretch of pay.
function work(w, hours) {
  for (let t = 0; t < hours * 6; t += 1) { ana(w).clocked.done = 1; w.step(w.now + 10 * MIN); }
}
const give = (w, family, hours) => { const c = ana(w).career; c.ms[family] = hours * HOUR; c.total = Math.max(c.total, hours * HOUR); c.paid = R.careers.milestones.filter((x) => c.total >= x.hours * HOUR).map((x) => x.hours); };

test("the ladders: every player role has one, higher pay asks for more hours, and every trade's position is on it", () => {
  assert.ok(PLAYER_COMMANDS.includes("start_work") && PLAYER_COMMANDS.includes("workshop_walk_in"));
  assert.ok(!PLAYER_COMMANDS.includes("apply_job"), "no applications");
  for (const role of R.jobs.player_jobs) {
    const { rungs, family } = ladderOf(R, role);
    assert.ok(R.careers.families[family], `${role}: ${family}`);
    for (const [i, r] of rungs.entries()) {
      assert.ok(r.pay >= R.jobs.minimum_wage, `${role} ${r.id} under the minimum wage`);
      if (i) assert.ok(r.pay > rungs[i - 1].pay && r.hours >= rungs[i - 1].hours, `${role} ${r.id}`);
      if (r.pay > m(25)) assert.ok(r.hours + r.any >= 5, `${role} ${r.id} pays well and asks nothing`);
      if (r.pay > m(28)) assert.ok(r.hours >= 25, `${role} ${r.id}`);
    }
  }
  assert.ok(ladderOf(R, "cook").rungs.at(-1).hours >= 50, "a head chef has cooked for fifty hours");
  for (const role of ["cook", "baker", "barista", "mechanic"]) assert.equal(bestRung(R, freshCareer(), role)?.hours, 0, `${role} has a way in`);
  for (const [id, p] of Object.entries(POSITIONS)) if (R.jobs.player_jobs.includes(p.role)) assert.ok(positionRung(R, p.role, id).positions.includes(id), `${id} is on no rung`);
});

test("the milestones are each larger than the last, up to a thousand hours", () => {
  const M = R.careers.milestones;
  assert.deepEqual(M.map((x) => x.hours), [1, 10, 50, 100, 250, 500, 1000]);
  for (let i = 1; i < M.length; i += 1) assert.ok(M[i].pay > M[i - 1].pay);
  assert.equal(M[0].pay, m(10), "in the game's money");
});

test("in at a restaurant's door: a newcomer starts at the dishes, on the clock, in the kitchen", () => {
  const w = world();
  const o = w.workOffer("ana", diner);
  assert.equal(o.kind, "kitchen"); assert.equal(o.title, "Dishwasher and prep cook"); assert.equal(o.shut, null);
  assert.equal(o.next.title, "Line cook"); assert.match(o.next.text, /needs 5 hours of cooking: you have 0/);
  const r = ok(start(w, diner));
  assert.equal(r.game, "kitchen"); assert.equal(r.hired, true);
  assert.equal(ana(w).job.pay, m(19.66)); assert.ok(ana(w).clocked);
  ok(w.submit("ana", "kitchen_open", { place: diner, at: at(diner) }));
  assert.equal(w.workOffer("ana", books), null, "a bookshop has no game: no question at its door");
});

test("the thresholds are the world's own: a chef's job is refused to a beginner, whatever the page asks", () => {
  const w = world();
  for (const [cmd, args] of [["take_job", { role: "cook", rank: "chef" }], ["start_work", { rank: "chef" }], ["start_work", { role: "cook", rank: "chef" }]]) {
    const r = w.submit("ana", cmd, { place: diner, at: at(diner), ...args });
    assert.equal(r.ok, false); assert.match(r.error, /Head chef needs 50 hours of cooking: you have 0/);
  }
  assert.equal(ana(w).job, null);
  give(w, "kitchen", 49.99);
  assert.equal(w.submit("ana", "take_job", { role: "cook", rank: "chef", place: diner, at: at(diner) }).ok, false, "not a minute early");
  give(w, "kitchen", 50);
  ok(start(w, diner));
  assert.equal(ana(w).job.title, "Head chef"); assert.equal(ana(w).job.pay, m(34.77));
  assert.equal(w.submit("ana", "start_work", { place: diner, at: { x: 900, z: 900 } }).ok, false, "from across town");
});

test("hours are what was worked and paid for, by line of work, and bring a step up at the same place", () => {
  const w = world();
  ok(start(w, diner));
  work(w, 2);
  assert.equal(hoursIn(ana(w).career, "kitchen"), 2); assert.equal(hoursAll(ana(w).career), 2);
  for (let i = 0; i < 2; i += 1) w.step(w.now + 10 * MIN);
  assert.equal(hoursAll(ana(w).career), 2, "standing about is not work");
  work(w, 3);
  const r = ok(w.submit("ana", "clock_out"));
  assert.ok(r.net > 0 && Math.abs(r.worked - 5 * HOUR) < 1000);
  const again = ok(start(w, diner));
  assert.equal(again.hired, false); assert.equal(again.stepped.title, "Line cook");
  assert.equal(ana(w).job.pay, m(23.98));
  // Baking is cooking; the shop floor is not.
  assert.equal(w.workOffer("ana", bakery).title, "Baker");
  assert.equal(nextRung(R, ana(w).career, "clerk").rung.id, "assistant");
});

test("a milestone pays once, taxed, booked, and is told by the boss", () => {
  const w = world();
  ok(start(w, diner));
  work(w, 1);
  const p = ana(w), booked = () => w.ledger.journal.filter((e) => e.kind === "bonus" && e.lines.some(([a]) => a === p.account));
  assert.equal(booked().length, 1);
  assert.equal(booked()[0].memo, "1 hour worked");
  const net = booked()[0].lines.find(([a]) => a === p.account)[1];
  assert.ok(net > 0 && net < m(10), "a wage's taxes held back");
  assert.equal(p.career.last.net, net);
  w.ledger.check();
  work(w, 8.5);
  assert.equal(booked().length, 1, "once");
  assert.deepEqual([nextMilestone(R, p.career).hours, nextMilestone(R, p.career).pay], [10, m(40)]);
  work(w, 1);
  assert.equal(booked().length, 2);
  const boss = Object.values(w.inbox("ana").tabs).flat().find((t) => t.kind === "boss");
  assert.ok(boss.msgs.some((x) => /^1 hour worked, Ana\./.test(x.text)) && boss.msgs.some((x) => /^10 hours worked/.test(x.text)));
  // Through a save, still once.
  const w2 = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  work(w2, 1);
  assert.equal(w2.ledger.journal.filter((e) => e.kind === "bonus").length, 2);
});

test("in the kitchen, the hands are the work: paid while they move, sent home when they stop", () => {
  const w = world();
  ok(start(w, diner));
  const real = (s) => w.clock.after(w.now, s * 1000);
  const items = { [Object.keys(w.kitchenAt(diner).pantry)[0]]: 1 };
  for (let i = 0; i < 6; i += 1) { ok(w.submit("ana", "kitchen_take", { place: diner, items, at: at(diner) })); w.step(real(60)); }
  assert.ok(ana(w).clocked, "six minutes with no plate up yet, and still at work");
  assert.equal(ana(w).clocked.task, null, "no task elsewhere to pull you out of the kitchen");
  assert.ok(hoursAll(ana(w).career) > 1.2);
  const had = hoursAll(ana(w).career);
  for (let i = 0; i < 12; i += 1) w.step(real(30));
  assert.equal(ana(w).clocked, null, "nothing done for five minutes");
  assert.ok(hoursAll(ana(w).career) - had < 0.8);
});

test("in again in the same shift is not late a second time; taken on mid-shift is not late at all", () => {
  const w = world();
  ok(start(w, diner));   // (noon: the shift began at ten)
  assert.ok(!ana(w).clocked.late);
  ok(w.submit("ana", "clock_out")); ok(start(w, diner));
  assert.ok(!ana(w).clocked.late);
  const w2 = world();
  ok(w2.submit("ana", "take_job", { role: "cook", place: diner, at: at(diner) }));
  ok(w2.submit("ana", "clock_in", { at: at(diner) }));
  assert.equal(ana(w2).clocked.late, true, "the old penalty stands");
  ok(w2.submit("ana", "clock_out")); ok(w2.submit("ana", "clock_in", { at: at(diner) }));
  assert.ok(!ana(w2).clocked.late);
});

test("shut, the door says so; with a job elsewhere, starting leaves it", () => {
  KEPT_HOURS.roundTheClock = false;
  try {
    const w = new CityWorld(R, { now: Date.UTC(2026, 10, 11, 12, 0), seed: "night" });   // 04:00
    w.submit("ana", "join", { name: "Ana", at: at(diner) });
    assert.ok(w.workOffer("ana", diner).shut);
    const r = start(w, diner);
    assert.equal(r.ok, false); assert.match(r.error, /no shift just now: Chestnut Diner is /);
  } finally { KEPT_HOURS.roundTheClock = true; }
  const w = world();
  ok(start(w, diner));
  assert.deepEqual(w.workOffer("ana", garage).leaves, { title: "Dishwasher and prep cook", place: "Chestnut Diner" });
  ok(start(w, garage));
  assert.equal(ana(w).job.role, "mechanic"); assert.equal(ana(w).clocked.game, "workshop");
});

test("a job held there that is not the game's: a server's shift is on the floor, and the kitchen is asked for", () => {
  const w = world();
  ok(start(w, diner, { role: "server", rank: "server" }));
  assert.equal(ana(w).job.title, "Server"); assert.ok(!ana(w).clocked.portal);
  assert.equal(w.workOffer("ana", diner).kind, "room");
  assert.equal(w.workOffer("ana", diner, { game: true }).title, "Dishwasher and prep cook");
  const r = ok(start(w, diner));
  assert.equal(r.game, null); assert.equal(ana(w).job.role, "server");
  assert.equal(ok(start(w, diner, { game: true })).game, "kitchen");
  assert.equal(ana(w).job.role, "cook");
});

test("a player's business: its owner straight in, others only where it is hiring, on its owner's terms", () => {
  const w = world();
  w.submit("ben", "join", { name: "Ben Owner", at: at(diner) });
  w.biz.set("biz:k1", { id: "biz:k1", kind: "american", name: "Ben's", place: { ...diner }, owner: "player:ben", account: w.ledger.open("firm:biz:k1", "business"), status: "open", hours: [0, 24], staff: [], prices: {}, reputation: 50, books: [], today: {} });
  assert.equal(w.workOffer("ben", diner).owner, true);
  assert.equal(w.workOffer("ana", diner), null, "no question where there is no place for you");
  assert.match(start(w, diner).error, /not hiring/);
  w.openings.set("o1", { id: "o1", business: "biz:k1", name: "Ben's", role: "cook", title: "Line cook", pay: m(26), place: { ...diner }, shifts: null });
  assert.equal(w.workOffer("ana", diner).pay, m(26));
  ok(start(w, diner));
  assert.equal(ana(w).job.business, "biz:k1"); assert.equal(ana(w).job.pay, m(26)); assert.equal(w.openings.size, 0);
  assert.equal(w.workOffer("ana", diner).held, true);
});

test("the bay is never empty for long: a car is driven in to the mechanic, and only by the world", () => {
  const w = world();
  assert.equal(w.submit("ana", "workshop_walk_in", { place: garage, at: at(garage) }).ok, false, "not on the clock");
  ok(start(w, garage));
  let { order } = ok(w.submit("ana", "workshop_walk_in", { place: garage, at: at(garage) }));
  assert.ok(order.active && order.npc && order.walk_in);
  assert.equal(ok(w.submit("ana", "workshop_walk_in", { place: garage, at: at(garage) })).order, null, "one at a time");
  const forged = { id: "walkin:99", vehicle: "veh:walkin:99", plate: order.plate, name: "X", model: order.model, indoors: "g1", parkedAt: "g1", door: "walk-in" };
  assert.equal(w.submit("ana", "workshop_intake", { place: garage, vehicle: forged.vehicle, visitor: forged, at: at(garage) }).ok, false);
  const act = (action, more = {}) => { order = ok(w.submit("ana", "workshop_action", { place: garage, at: at(garage), vehicle: order.vehicle, orderId: order.id, revision: order.revision, action, ...more })).order; };
  const spec = REPAIRS[order.fault], first = order.vehicle;
  act("ask");
  act("check", { check: spec.test, site: { inspect: "wing", drop: "ground", output: "load" }[spec.test] });
  act("diagnose", { part: order.fault }); act("issue", { part: order.fault });
  act("fit", { part: order.fault, site: spec.seat, orientation: spec.orientation });
  for (const site of spec.mounts) act("attach", { site, tool: MOUNTS[site], circuit: CIRCUITS[site] });
  act("verify"); act("release");
  assert.equal(order.active, false);
  w.step(w.clock.after(w.now, 60_000));
  const next = ok(w.submit("ana", "workshop_walk_in", { place: garage, at: at(garage) })).order;
  assert.ok(next && next.vehicle !== first);
  assert.ok(hoursIn(ana(w).career, "mechanic") > 0);
});

test("saved before hours were counted: tasks and wages become hours, and nobody loses their job's rung", () => {
  const w = world(), p = ana(w), o = JSON.parse(JSON.stringify(w.toJSON())), q = o.players.find((x) => x.id === "ana");
  delete q.career;
  q.experience = { kitchen: 60, cook: 60, clerk: 12 };
  q.job = { role: "cook", title: "Senior line cook", pay: m(26.86), level: 1, place: { id: "k1", x: 0, z: 0, name: "Chestnut Diner" }, employer: "business:k1" };
  const s = CityWorld.fromJSON(R, o).players.get("ana");
  assert.equal(hoursIn(s.career, "kitchen"), 10, "sixty plates, ten game minutes each, counted once");
  assert.equal(hoursIn(s.career, "retail"), 2);
  assert.equal(s.job.rank, "cook"); assert.equal(s.job.title, "Senior line cook"); assert.equal(s.job.pay, m(26.86));
  assert.deepEqual(s.experience, q.experience, "what recruiters read is kept");
  assert.deepEqual(s.career.paid, [], "milestones passed are still to be paid, at the next pay");
  const mech = careerFromTasks(R, { experience: {}, ytd: { wages: 0 }, job: { role: "mechanic", pay: m(33.03) } });
  assert.equal(hoursIn(mech, "mechanic"), 25, "a mechanic already is one");
  const waged = careerFromTasks(R, { experience: { clerk: 3 }, ytd: { wages: m(19.98) * 40 }, job: { role: "clerk", pay: m(19.98) } });
  assert.equal(Math.round(hoursAll(waged)), 40);
  assert.equal(p.career.total, 0);
});

test("the board: what you can start, nearest your wage and what you know, first; the rest with what it asks", () => {
  const career = freshCareer(); career.ms.kitchen = 30 * HOUR; career.total = 30 * HOUR;
  const st = { career, job: { role: "cook", rank: "cook", title: "Line cook", pay: m(23.98), place: { id: "k1" } }, record: [] };
  const o = (role, position, id, d, more = {}) => ({ role, position, pl: { id }, d, label: id, open: 1, ...more });
  const rows = jobBoard(R, st, [o("cook", "chef", "a", 50), o("cook", "dishwasher", "b", 40), o("clerk", "cashier", "c", 30), o("clerk", "sales", "c", 30), o("mechanic", "mechanic", "g", 60, { portal: true }),
    o("cook", "line_cook", "far", 900), o("cook", "line_cook", "near", 100), o("cook", "line_cook", "k1", 10), { role: "cook", opening: "o1", title: "Grill cook", pay: m(27), pl: { id: "z" }, d: 200, label: "Ben's" }]);
  assert.equal(rows[0].yours, true);
  // (They could be a sous chef: the grill cook's pay is nearer that than a line cook's.)
  assert.deepEqual(rows.filter((r) => r.group === "top").map((r) => r.place.id), ["z", "near", "b"], "three different jobs");
  const chef = rows.find((r) => r.place.id === "a");
  assert.equal(chef.qualifies, false); assert.equal(chef.group, "later");
  assert.match(chef.why, /Head chef needs 50 hours of cooking: you have 30/);
  assert.deepEqual([chef.need.hours, chef.need.have], [50, 30]); assert.equal(chef.start.title, "Sous chef");
  assert.equal(rows.find((r) => r.place.id === "c").open, 2, "two seats of one rung are one row");
  assert.equal(rows.find((r) => r.place.id === "g").start.title, "Lube technician and helper");
  const wash = jobBoard(R, st, [o("cook", "dishwasher", "p", 50, { portal: true })])[0];
  assert.equal(wash.pay, m(19.66)); assert.equal(wash.start.title, "Sous chef", "what the door would take you on as");
  assert.ok(rows.findIndex((r) => r.place.id === "a") < rows.findIndex((r) => r.place.id === "g"), "the nearest reached first");
  assert.equal(hoursText(0.05), "0"); assert.equal(hoursText(9.99), "9.9"); assert.equal(hoursText(49.99), "49");
});

test("the board keeps a conviction in mind, and a job of no ladder of its own", () => {
  const rows = jobBoard(R, { career: freshCareer(), job: null, record: [{ charge: "theft", at: WED_NOON - 30 * 24 * HOUR }] },
    [{ role: "security_guard", position: "guard", pl: { id: "s1" }, d: 300, label: "Bank" }, { role: "barista", position: "barista", pl: { id: "c1" }, d: 100, label: "Café One" }], { now: WED_NOON });
  assert.equal(rows[0].role, "barista"); assert.equal(rows[0].group, "top");
  assert.equal(rows[1].qualifies, false); assert.match(rows[1].why, /checks records: no .*theft/);
});
