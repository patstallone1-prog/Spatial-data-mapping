// Real opening hours (docs/city/opening-hours.mjs, docs/city/opening-hours.json): the record is read
// as OpenStreetMap writes it, a business bought keeps its real hours as its own to change (City
// mode) while the record stays as it was, and the city's people go only where it is open.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { bizOpen, openingEdges, startingHours } from "../docs/city/enterprise.mjs";
import { attachRealHours, daySpan, formatWeek, hoursNote, hoursOfPlace, openAt, parseHours, realHoursOf, typicalWeek, weekSpan, TYPICAL_HOURS } from "../docs/city/opening-hours.mjs";
import { dayPlan, openSpells, TASKS } from "../docs/city/routines.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { HOURS as KEPT_HOURS } from "../docs/city/opening-hours.mjs";
// These are the hours as kept; the game itself leaves every shop open round the clock (HOURS).
KEPT_HOURS.roundTheClock = false;

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const RECORD = json("../docs/city/opening-hours.json");
const fresh = () => { const R = loadRules(json("../docs/city/rules.json")); attachRealHours(R, RECORD); return R; };
const R = fresh();
const MON = 1, FRI = 5, SAT = 6, SUN = 0;

test("OpenStreetMap's forms are read: days, ranges, lists, several spells, off, past midnight, 24/7", () => {
  const w = parseHours("Mo-Fr 09:00-17:00; Sa 10:00-14:00");
  assert.deepEqual(w[MON], [[9, 17]]); assert.deepEqual(w[SAT], [[10, 14]]); assert.deepEqual(w[SUN], []);
  assert.deepEqual(parseHours("24/7")[3], [[0, 24]]);
  assert.deepEqual(parseHours("08:00-22:00")[SUN], [[8, 22]], "no days: every day");
  const mel = parseHours("Su-Th 06:30-00:00; Fr-Sa 06:30-03:00");
  assert.deepEqual(mel[FRI], [[6.5, 27]]);
  assert.ok(openAt(mel, SAT, 2.5), "Friday's spell runs into Saturday's small hours");
  assert.ok(!openAt(mel, MON, 0.5), "Sunday's ends at midnight");
  assert.deepEqual(parseHours("Mo-We,Fr-Su 05:00-18:30; Th 05:30-18:30")[4], [[5.5, 18.5]]);
  assert.deepEqual(parseHours("Sa, Su 10:30-14:30, 17:00-21:00; Mo off")[SUN], [[10.5, 14.5], [17, 21]], "a day list is one rule");
  assert.deepEqual(parseHours("Su 10:00-15:00; 16:30-22:00")[SUN], [[10, 15], [16.5, 22]], "a rule with no days goes on the one before");
  assert.deepEqual(parseHours("Su 15:00-22:00, Sa-Su 11:00-15:00")[SUN], [[11, 15], [15, 22]], "a comma rule adds");
  assert.deepEqual(parseHours("Mo-Fr 09:00-16:00; Sa-Su closed")[SAT], []);
  assert.equal(parseHours("Tu"), null, "no times: unusable");
  assert.equal(parseHours(""), null);
});

test("every real entry in the record reads, and the record names its sources", () => {
  assert.equal(RECORD.schema, "kerbside.opening_hours/1");
  assert.match(RECORD.basis, /OpenStreetMap/); assert.match(RECORD.basis, /All the Places/);
  let n = 0;
  for (const [id, rows] of Object.entries(RECORD.places)) for (const x of rows) {
    n += 1;
    assert.ok(parseHours(x.oh), `${id} ${x.n}: ${x.oh}`);
    // OpenStreetMap ids, All the Places spiders, or a Google place (scripts/fetch_google_hours.py)
    assert.match(x.src, /^(n|a|w)\d+$|^atp:|^google:[\w-]+$/, x.src);
    if (x.src.startsWith("google:")) assert.match(RECORD.basis, /Google/);
  }
  assert.ok(n >= 60, `${n} real entries`);
});

test("the week in words, and open or shut at the door", () => {
  const w = parseHours("Mo-Fr 09:00-17:00; Sa 10:00-14:00");
  assert.equal(formatWeek(w), "Mon–Fri 09:00–17:00 · Sat 10:00–14:00 · Sun closed");
  assert.deepEqual(hoursNote(w, MON, 12), { open: true, text: "open till 17:00" });
  assert.deepEqual(hoursNote(w, MON, 8), { open: false, text: "opens 09:00" });
  assert.deepEqual(hoursNote(w, FRI, 18), { open: false, text: "opens Sat 10:00" });
  assert.deepEqual(hoursNote(parseHours("24/7"), 2, 3), { open: true, text: "open 24 hours" });
  // Two tenants at one door: open while either is.
  assert.equal(hoursNote([parseHours("Mo-Su 09:00-12:00"), parseHours("Mo-Su 11:00-18:00")], MON, 10).text, "open till 18:00");
  assert.deepEqual(weekSpan(w), [9, 17]);
  assert.deepEqual(daySpan(w, SAT), [10, 14]);
});

test("a business with no hours recorded keeps a typical week for its kind, varied by business", () => {
  for (const [kind, list] of Object.entries(TYPICAL_HOURS)) for (const t of list) assert.ok(parseHours(t), `${kind}: ${t}`);
  for (const kind of Object.keys(R.stores.kinds)) assert.ok(typicalWeek(kind, "x"), `a typical week for ${kind}`);
  const seen = new Set(Array.from({ length: 40 }, (_, i) => formatWeek(typicalWeek("restaurant", `r${i}`))));
  assert.ok(seen.size >= 2, "restaurants do not all keep one week");
  assert.equal(formatWeek(typicalWeek("japanese", "a")), formatWeek(typicalWeek("japanese", "a")), "the same business, the same week");
  const h = hoursOfPlace(R, { id: "nowhere" }, "bank");
  assert.equal(h.real, false); assert.equal(h.src, "typical");
});

test("a real tenant's hours come from the record; the record is not changed by anything", () => {
  const [id, rows] = Object.entries(RECORD.places).find(([, r]) => r[0].oh !== "24/7");
  const row = rows[0];
  const real = realHoursOf(R, { id }, { kind: row.t });
  assert.equal(real.oh, row.oh);
  const h = hoursOfPlace(R, { id }, row.t);
  assert.equal(h.real, true);
  // A business started from it gets a copy: changing it leaves the record as it was.
  const S = startingHours(R, { id }, row.t);
  assert.equal(S.real, true);
  S.week[1] = [];
  assert.deepEqual(realHoursOf(R, { id }, { kind: row.t }).week, parseHours(row.oh));
});

test("buying a real business: its real hours to begin with, changed a day at a time, and put back", () => {
  // A place the record has (its real hours), sold as the café it is.
  const [id, rows] = Object.entries(RECORD.places).find(([, r]) => r.some((x) => x.t === "cafe"));
  const row = rows.find((x) => x.t === "cafe");
  const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
  const place = { id, x: 0, z: 0, name: row.n, keys: ["use:retail", "shop:cafe"], area: 90, ...MARINA };
  const W = new CityWorld(R, { now: Date.UTC(2026, 10, 9, 18, 0), seed: "hours-test" });
  W.submit("ana", "join", { name: "Ana", at: { x: 0, z: 0, ...MARINA } });
  W.ledger.mint("player:ana", R.money(500_000), "account_grant", { at: W.now });
  const r = W.submit("ana", "buy_business", { place, financed: false, at: { x: 0, z: 0, ...MARINA } });
  assert.equal(r.ok, true, r.error);
  const b = W.biz.get(r.business.id);
  assert.equal(b.hours_from, "real");
  assert.deepEqual(b.week, parseHours(row.oh));
  assert.equal(r.business.real_hours.oh, row.oh, "the view carries the real hours beside the owner's");
  // Sundays shut, then every day 8 to 4, then back.
  assert.equal(W.submit("ana", "set_hours", { business: b.id, day: 0, closed: true }).ok, true);
  assert.deepEqual(b.week[0], []); assert.equal(b.hours_from, "owner");
  assert.equal(W.submit("ana", "set_hours", { business: b.id, open: 8, close: 16 }).ok, true);
  assert.deepEqual(b.week[3], [[8, 16]]); assert.deepEqual(b.hours, [8, 16]);
  assert.equal(W.submit("ana", "set_hours", { business: b.id, day: 9, open: 8, close: 9 }).ok, false, "no ninth day");
  assert.equal(W.submit("ana", "set_hours", { business: b.id, open: 10, close: 9 }).ok, false);
  assert.equal(W.submit("ana", "reset_hours", { business: b.id }).ok, true);
  assert.deepEqual(b.week, parseHours(row.oh)); assert.equal(b.hours_from, "real");
  // Nobody else may change them.
  W.submit("bo", "join", { name: "Bo", at: { x: 0, z: 0, ...MARINA } });
  assert.equal(W.submit("bo", "set_hours", { business: b.id, open: 1, close: 2 }).ok, false);
  // And the record is as it was.
  assert.equal(RECORD.places[id].find((x) => x.t === "cafe").oh, row.oh);
});

test("a business is open, opens and closes by its week", () => {
  const b = { hours: [9, 17], week: parseHours("Mo-Fr 09:00-17:00; Sa 10:00-14:00") };
  const t = (weekday, hour) => ({ weekday, hour, minute: hour * 60 + 30 });
  assert.ok(bizOpen(b, t(MON, 9))); assert.ok(!bizOpen(b, t(SUN, 12))); assert.ok(bizOpen(b, t(SAT, 13)));
  assert.deepEqual(openingEdges(b, t(MON, 9)), { first: true, last: false });
  assert.deepEqual(openingEdges(b, t(MON, 16)), { first: false, last: true });
  assert.deepEqual(openingEdges(b, t(SUN, 12)), { first: false, last: false });
  // The older one-pair hours still work where there is no week.
  assert.ok(bizOpen({ hours: [16, 26] }, t(MON, 1)));
});

test("the city's people run errands and eat out only where it is open then", () => {
  // A small town: homes, and one of each shop kind the errands go to, every one with its kind's
  // typical week (the record has none of these ids).
  const kinds = ["grocery", "pharmacy", "bank", "laundry", "barber", "cafe", "restaurant", "bar", "hardware", "print_ship", "gym"];
  const places = [];
  for (let i = 0; i < 12; i += 1) places.push({ id: `h${i}`, x: i * 40, z: 0, keys: new Set(["use:residential"]), use: "residential" });
  kinds.forEach((k, i) => places.push({ id: `s${i}`, x: i * 35, z: 60, keys: new Set([`shop:${k}`, "use:retail"]), shops: [k], use: "retail" }));
  let checked = 0;
  for (let n = 0; n < 160; n += 1) {
    const person = { id: `p${n}`, home: `h${n % 12}`, role: n % 3 ? "retiree" : "unemployed", age: n % 3 ? 70 : 35, pace: 1.3, shift: 0, work: null };
    for (let day = 0; day < 7; day += 1) {
      for (const a of dayPlan(R, person, 20000 + day, day, places)) {
        if (!a.task || !TASKS[a.task]) continue;
        const pl = places.find((p) => p.id === a.place);
        const sp = pl?.keys ? openSpells(R, pl, TASKS[a.task], day) : null;
        if (!sp) continue;
        checked += 1;
        assert.ok(sp.some(([s0, s1]) => a.start >= s0 && a.end <= s1), `${person.id} ${a.task} at ${pl.id} ${a.start}-${a.end} on ${day}: open ${JSON.stringify(sp)}`);
      }
    }
  }
  assert.ok(checked > 200, `${checked} visits checked`);
});

test("every shop is open round the clock, and its own hours are kept (owner, 12-06)", async () => {
  KEPT_HOURS.roundTheClock = true;
  try {
    const week = parseHours("Mo-Fr 09:00-17:00");
    assert.equal(openAt(week, 1, 3), false, "the hours as kept: shut at three in the morning");
    const note = hoursNote(week, 1, 3);
    assert.equal(note.open, true); assert.equal(note.text, "open 24 hours");
    assert.equal(note.kept.open, false, "and what the hours say is kept with it");
    assert.equal(bizOpen({ week, hours: [9, 17] }, { weekday: 0, hour: 3, minute: 0 }), true);
    assert.deepEqual(openingEdges({ week, hours: [9, 17] }, { weekday: 1, hour: 9, minute: 0 }), { first: false, last: false });
    const { placeOpenAt } = await import("../docs/city/opening-hours.mjs");
    assert.equal(placeOpenAt({}, { id: 1 }, ["bakery"], 0, 3), true);
  } finally { KEPT_HOURS.roundTheClock = false; }
});
