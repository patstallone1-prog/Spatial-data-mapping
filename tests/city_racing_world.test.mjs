// The racing club in the city's books (docs/222-racing.md).
import assert from "node:assert/strict";
import test from "node:test";

import { RACE_PLACES } from "../docs/city/race-places.mjs";
import { coursesFor, meetingFor } from "../docs/city/racing-world.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { position } from "../server/city/guard.mjs";
import { loadCity } from "../server/city/load.mjs";

const { R } = loadCity(), FEE = R.money(5), PRIZE = R.money(20), npc = { id: "h:1:0", name: "Marcus Bell" };
function start() {
  const w = new CityWorld(R, { seed: "race" }), pid = "p1"; w.submit ? w.submit(pid, "join", { name: "Ada" }) : w.cmd_join(pid, { name: "Ada" });
  const p = w.players.get(pid); Object.assign(p, { x: -1700, z: -900 }); return { w, p, pid, do: (c, a = {}) => w[`cmd_${c}`](pid, a), money: () => w.ledger.balance(p.account) };
}
const thread = (g) => g.w.thread(`club:race:${g.pid}`);

test("nobody races before they are in the club, and a no leaves it open", () => {
  const g = start(); assert.throws(() => g.do("race_next"), /not in the club/); assert.throws(() => g.do("race_start", { course: "palace" }), /not in the club/);
  assert.equal(g.do("race_join", { npc, yes: false }).joined, false); assert.equal(g.w.racingOf(g.pid).joined, null); assert.equal(thread(g), null);
  assert.equal(g.do("race_join", { npc, yes: true }).joined, true); assert.equal(g.w.racingOf(g.pid).founder.name, "Marcus Bell");
  assert.match(thread(g).msgs[0].text, /first one is free/); assert.equal(g.w.racingOf(g.pid).next.course, "marina-green");
});

test("the first race is free, each after it costs 5, and a win pays 20", () => {
  const g = start(); g.do("race_join", { npc }); const had = g.money();
  assert.deepEqual(g.do("race_start", { course: "marina-green" }), { fee: 0, first: true, course: "marina-green" }); assert.equal(g.money(), had);
  assert.throws(() => g.do("race_start", { course: "marina-green" }), /already/);
  let r = g.do("race_finish", { place: 2, of: 2, time: 140 }); assert.equal(r.prize, 0); assert.equal(g.money(), had);
  assert.equal(g.do("race_start", { course: "palace" }).fee, FEE); assert.equal(g.money(), had - FEE);
  r = g.do("race_finish", { place: 1, of: 3, time: 150 }); assert.equal(r.prize, PRIZE); assert.equal(g.money(), had - FEE + PRIZE); assert.equal(r.wins, 1);
  assert.match(thread(g).msgs.at(-1).text, /You won Palace Run in 2:30/);
});

test("a race nobody could have driven pays nothing; one not begun gives its fee back, one given up does not", () => {
  const g = start(); g.do("race_join", { npc }); g.do("race_start", { course: "marina-green" });
  assert.throws(() => g.do("race_finish", { place: 1, time: 12 }), /not a race/); g.do("race_finish", { place: 1, time: 130 });
  const had = g.money(); g.do("race_start", { course: "moscone" }); assert.equal(g.do("race_quit", { before: true }).back, FEE); assert.equal(g.money(), had);
  g.do("race_start", { course: "moscone" }); assert.equal(g.do("race_quit").back, 0); assert.equal(g.money(), had - FEE);
});

test("with too little on the Kerbcard there is no race", () => {
  const g = start(); g.do("race_join", { npc }); g.do("race_start", { course: "marina-green" }); g.do("race_finish", { place: 2, time: 150 });
  g.w.ledger.transfer(g.p.account, "business:residents", g.money() - R.money(2), { kind: "gift", memo: "", at: g.w.now }); assert.throws(() => g.do("race_start", { course: "palace" }), /Kerbcard has less/);
});

test("a text gives a place to go to, another when asked, and there is always something to press", () => {
  const g = start(); g.do("race_join", { npc }); g.do("race_start", { course: "marina-green" }); g.do("race_finish", { place: 2, time: 150 });
  const seen = new Set(); for (let i = 0; i < 12; i += 1) { const r = g.do("race_next", { skip: i > 0 }); seen.add(r.course); assert.ok(Number.isFinite(r.x) && Number.isFinite(r.z)); const open = thread(g).msgs.filter((m) => m.choices && !m.expired); assert.equal(open.length, 1); assert.equal(open[0].choices.length, 2); }
  assert.ok(seen.size >= 4, [...seen].join()); g.do("race_off"); assert.equal(thread(g).msgs.at(-1).choices[0].label, "Race");
});

test("the long one is for who has won three, and far ones are met for where you are", () => {
  assert.ok(!coursesFor({ races: 5, wins: 2 }).some((c) => c.id === "grand-tour")); assert.ok(coursesFor({ races: 5, wins: 3 }).some((c) => c.id === "grand-tour")); assert.ok(!coursesFor({ races: 1 }).some((c) => c.id === "lombard"));
  const far = meetingFor("mansions", { x: -1700, z: -900 }); assert.equal(far.over, true); assert.equal(far.street, "Marina Boulevard"); assert.equal(meetingFor("mansions", { x: -1000, z: 400 }).over, false); assert.equal(meetingFor("palace", { x: -1000, z: -500 }).over, false);
  assert.ok(RACE_PLACES.length >= 8);
});

test("the club's drive over is the one jump across the city the guard lets through, once", () => {
  const canon = { inBounds: () => true, lonLat: () => [-122.4, 37.8], county: "sf" }, srv = { pos: { p1: { x: 0, z: 0, t: 1000 } } }, go = (p) => position(canon, srv, "p1", { x: 3000, z: 900 }, 3000, p);
  assert.throws(() => go({}), /that fast/); const p = { sent_race: { x: 2990, z: 905 } }; assert.equal(go(p).x, 3000); assert.equal(p.sent_race, null); assert.throws(() => go(p), /that fast/);
});
