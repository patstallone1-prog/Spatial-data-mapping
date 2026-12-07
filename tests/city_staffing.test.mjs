// Who works where (docs/city/staffing.mjs, docs/116): a business's staff by what it is and how
// big, the workers spread evenly over the businesses, the half-yearly look for another job, the
// ledger and the openings.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { POSITIONS, STAFFING, Staffing, businessKind, staffNeed } from "../docs/city/staffing.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const place = (id, x, z, shops, area, extra = {}) => ({ id, x, z, shops, area, floors: 1, use: "retail", keys: new Set(shops.map((s) => `shop:${s}`)), ...extra });
const need = (p) => Object.fromEntries(staffNeed(R, p).list.map((r) => [r.position, r.n]));

test("a business's staff follows what it is and how big it is", () => {
  const small = need(place("a", 0, 0, ["restaurant"], 70)), big = need(place("b", 0, 0, ["restaurant"], 320));
  assert.ok(small.line_cook >= 2 && small.waiter >= 3 && small.restaurant_manager === 1 && !small.host && !small.dishwasher);
  assert.ok(big.line_cook > small.line_cook * 2 && big.waiter > small.waiter * 2 && big.host >= 1 && big.dishwasher >= 1 && big.chef === 1);
  const corner = staffNeed(R, place("c", 0, 0, ["convenience"], 60)), supermarket = staffNeed(R, place("d", 0, 0, ["grocery"], 1800));
  assert.ok(corner.total >= 3 && corner.total <= 6, `a corner store ${corner.total}`);
  assert.ok(supermarket.total >= 60 && supermarket.total <= 140, `a supermarket ${supermarket.total}`);
  assert.ok(need(place("d", 0, 0, ["grocery"], 1800)).counter > 0);
  const office = staffNeed(R, { id: "o", x: 0, z: 0, shops: [], area: 600, floors: 4, use: "office" });
  assert.ok(office.total > 80 && office.list.some((p) => p.position === "engineer") && office.list.some((p) => p.position === "janitor"));
  assert.equal(staffNeed(R, { id: "h", x: 0, z: 0, shops: [], area: 120, floors: 2, use: "residential" }).total, 0);
  // Pay: the role's own times the position's factor; a manager is paid more than the floor.
  const rows = staffNeed(R, place("b", 0, 0, ["restaurant"], 320)).list, by = Object.fromEntries(rows.map((r) => [r.position, r.pay]));
  assert.equal(by.waiter, R.jobs.roles.server.pay); assert.ok(by.restaurant_manager > by.waiter * 1.4 && by.dishwasher < by.line_cook);
  for (const [id, p] of Object.entries(POSITIONS)) assert.ok(R.jobs.roles[p.role], `${id}: role ${p.role}`);
  assert.equal(businessKind("thai"), "food"); assert.equal(businessKind("books"), "retail"); assert.equal(businessKind("gym"), null);
});

function town() {
  const places = [], people = [];
  for (let i = 0; i < 40; i += 1) places.push(place(`cafe${i}`, (i % 8) * 180, Math.floor(i / 8) * 180, ["cafe"], 60 + (i % 5) * 30));
  for (let i = 0; i < 30; i += 1) places.push(place(`rest${i}`, (i % 6) * 240 + 60, Math.floor(i / 6) * 200 + 60, ["restaurant"], 90 + (i % 4) * 60));
  for (let i = 0; i < 60; i += 1) places.push({ id: `home${i}`, x: (i % 10) * 140, z: Math.floor(i / 10) * 150, shops: [], area: 200, floors: 3, use: "residential", keys: new Set(["use:residential"]) });
  const roles = ["barista", "barista", "cook", "server", "server", "retiree"];
  for (let i = 0; i < 900; i += 1) people.push({ id: `npc:${i}`, name: `Person ${i}`, role: roles[i % roles.length], home: `home${i % 60}` });
  return { places, people };
}

test("workers are spread so each business is about as well staffed as the next", () => {
  const { places, people } = town(), S = new Staffing(R, places, people, 20800), sum = S.summary();
  assert.equal(sum.businesses, 70);
  assert.equal(sum.workers, 750, "everyone whose role some business has; a retiree has none");
  // Of one kind of business (the same roles), none is much better staffed than another.
  for (const kind of ["cafe", "rest"]) {
    const fill = places.filter((q) => q.id.startsWith(kind)).map((q) => { const st = S.staffOf(q.id); return st.reduce((n, r) => n + r.held, 0) / st.reduce((n, r) => n + r.need, 0); });
    // (A small shop's fill moves in big steps: three of six seats, four of six.)
    assert.ok(Math.max(...fill) - Math.min(...fill) <= 0.55 && Math.min(...fill) >= 0.3, `${kind}: fill from ${Math.min(...fill).toFixed(2)} to ${Math.max(...fill).toFixed(2)}`);
  }
  for (const p of places.filter((q) => q.shops.length)) assert.ok(S.staffOf(p.id).some((r) => r.held > 0), `${p.id} has staff`);
  // The same answer again, and in any order of the people.
  const again = new Staffing(R, places, people.slice().reverse(), 20800);
  for (const p of people.slice(0, 200)) assert.deepEqual(again.workOf(p.id), S.workOf(p.id));
  assert.equal(S.workOf("npc:5"), null);
  const w = S.workOf("npc:0");
  assert.ok(w.place.startsWith("cafe") && w.role === "barista" && w.pay > 0 && w.title, "a barista stays a barista: a change of trade is their career's");
});

test("the ledger has every job, and the openings are the seats nobody holds", () => {
  const { places, people } = town();
  const S = new Staffing(R, places, people, 20800, { players: [{ id: "you", name: "You", place: "cafe3", role: "barista", pay: 21.44 }] });
  const rows = S.rows();
  assert.equal(rows.length, 751); assert.ok(rows[0].player && rows[0].place === "cafe3" && rows[0].title === "Barista");
  for (const r of rows) assert.ok(r.place && r.role && r.title && r.pay > 0, r.id);
  const open = S.openings(), seats = S.summary();
  assert.equal(open.reduce((n, o) => n + o.open, 0), seats.open);
  for (const o of open) { const st = S.staffOf(o.place).find((r) => r.position === o.position); assert.equal(st.open, o.open); assert.ok(st.held < st.need); }
  // What is open changes from day to day (a vacancy is a month on its own calendar), not all at once.
  const key = (s) => s.openings().map((o) => `${o.place}:${o.position}:${o.open}`).join("|");
  const days = [0, 1, 2, 9, 31].map((d) => key(new Staffing(R, places, people, 20800 + d)));
  assert.ok(new Set(days).size >= 3, "the listings differ between days");
});

test("every half year, on a day of their own, half look for another job; they move only to one like it", () => {
  const { places, people } = town(), day = 20800;
  const S = new Staffing(R, places, people, day), base = new Staffing(R, places, people, day, {}), sum = S.summary();
  assert.ok(sum.looked > 600 && sum.looked < 1700, `${sum.looked} looked over three half-years`);
  assert.ok(sum.moved > 0 && sum.moved <= sum.looked);
  const moved = S.rows().filter((r) => r.since);
  for (const r of moved) {
    const w = S.workOf(r.id), from = places.find((p) => p.id === w.from), to = places.find((p) => p.id === w.place);
    assert.ok(Math.hypot(from.x - to.x, from.z - to.z) <= STAFFING.reach_move_m + 1e-6, "in the same area");
    assert.ok(r.since <= day && r.since > 19358);
  }
  // Not one big switch: the days people look on are spread over the half year.
  const phases = new Set(moved.map((r) => r.since % STAFFING.switch_days));
  assert.ok(phases.size > Math.min(40, moved.length / 3), `${phases.size} different days`);
  assert.deepEqual(base.summary(), sum);
});

test("the roster deals the jobs, the listings are the open seats, and the rules put more people out of doors", async () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const fleet = read("docs/city/fleet.mjs"), view = read("docs/city/view.mjs"), routines = read("docs/city/routines.mjs");
  assert.match(fleet, /if \(this\.staffedOn !== day && !p\.visitor && this\.list\.length\) this\.restaff\(day\);/);
  assert.match(fleet, /p\.work = w\.place; p\.needsWork = false; p\.position = w\.position; p\.title = w\.title; p\.pay = w\.pay;/);
  assert.match(view, /for \(const o of staff\.openings\(\)\) \{\s+if \(!mine\.has\(o\.role\)\) continue;/);
  assert.match(view, /jobsLedger: \(\) => jobsLedger\(\), population:/);
  // A day's plan: leisure goes to the middle of three for distance, and no window-shopping before outdoor work.
  assert.match(routines, /best = dist\(seen\[1\]\) <= LEISURE_REACH_M \? seen\[1\] : seen\[0\];/);
  assert.match(routines, /if \(a\.start - s0 >= 20 && !\(a\.kind === "work" && a\.outdoor\)\) out\.push/);
  const D = R.density, T = R.routine;
  assert.ok(T.stroll_chance >= 0.6 && T.homebody_share <= 0.15 && D.walks_seen >= 0.5 && R.households.cap >= 12 && D.trim.share <= 0.2);
  assert.ok(D.represent.hi * D.represent.scale * D.walks_seen <= 1, "nobody's walks are seen more than once each");
  const { TASKS } = await import("../docs/city/routines.mjs");
  assert.ok(TASKS.groceries.minutes[1] <= 30 && TASKS.pharmacy.minutes[1] <= 15 && TASKS.hardware.minutes[1] <= 25, "a shop is in and out");
});
