// pantry.mjs: each household's stock, used up and bought again in grouped trips, and where each
// trip goes (price against the walk).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules } from "../docs/city/core.mjs";
import { STAPLES, tripsOn, stockOn, chooseStore, householdOf, storePrice, listText } from "../docs/city/pantry.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const hh = (id, ages, extra = {}) => ({ id, size: ages.length, lives: ages.length, eat: ages.reduce((n, a) => n + (a < 13 ? 0.6 : 1), 0),
  babies: ages.filter((a) => a < 3).length, members: ages.map((age, k) => ({ id: `${id}:${k}`, age, k })), ...extra });
const HOUSES = Array.from({ length: 120 }, (_, i) => hh(`h${i}`, i % 5 === 0 ? [34, 33, 1] : i % 3 === 0 ? [40, 38, 9, 6] : i % 2 ? [29] : [61, 58]));
const D0 = 20400;

test("every staple is a catalogue item sold somewhere that sells groceries", () => {
  for (const id of Object.keys(STAPLES)) {
    assert.ok(R.items[id], `${id} is in the catalogue`);
    assert.ok(R.stores.kinds.grocery.items.includes(id) || R.stores.kinds.pharmacy.items.includes(id), `${id} is sold at a grocer or pharmacy`);
  }
});

test("each household shops two or three times a week, in grouped trips, and never goes without for long", () => {
  let trips = 0, mains = 0, outDays = {}, worst = {};
  for (const H of HOUSES) {
    for (let d = D0; d < D0 + 28; d += 1) {
      const ts = tripsOn(R, H, d);
      trips += ts.length; mains += ts.filter((t) => t.kind === "main").length;
      for (const t of ts) {
        assert.ok(t.list.length > 0, "a trip has something to buy");
        assert.ok(t.list.every((l) => Number.isInteger(l.qty) && l.qty >= 1), "whole units");
        assert.ok(H.members.some((m) => m.k === t.shopper && m.age >= 16), "a grown-up does the shopping");
      }
      const st = stockOn(R, H, d);
      for (const [id, left] of Object.entries(st)) {
        if (left === 0) { outDays[id] = (outDays[id] || 0) + 1; worst[id] = Math.max(worst[id] || 0, 1); }
      }
    }
  }
  const perWeek = trips / HOUSES.length / 4;
  assert.ok(perWeek > 1.2 && perWeek < 4, `trips a week ${perWeek.toFixed(2)}`);
  assert.ok(mains / trips > 0.6, "most trips are the main shop");
  // Milk is out a day or so a month at most; toilet paper never runs out for long.
  assert.ok((outDays.milk || 0) / HOUSES.length < 1.5, `milk out ${(outDays.milk || 0) / HOUSES.length} days a month`);
  assert.ok((outDays.toilet_paper || 0) / HOUSES.length < 1, `toilet paper out ${(outDays.toilet_paper || 0) / HOUSES.length} days a month`);
});

test("milk is bought every few days, toilet paper every few weeks", () => {
  const buys = { milk: [], toilet_paper: [] };
  for (const H of HOUSES) {
    const last = {};
    for (let d = D0; d < D0 + 70; d += 1) for (const t of tripsOn(R, H, d)) for (const l of t.list) {
      if (!(l.item in buys)) continue;
      if (last[l.item] !== undefined) buys[l.item].push(d - last[l.item]);
      last[l.item] = d;
    }
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(mean(buys.milk) <= 7, `milk every ${mean(buys.milk).toFixed(1)} days`);
  assert.ok(mean(buys.toilet_paper) >= 14, `toilet paper every ${mean(buys.toilet_paper).toFixed(1)} days`);
});

test("diapers only where there is a baby; meat goes in the freezer, not on a top-up", () => {
  for (const H of HOUSES) {
    const P = householdOf(R, H);
    assert.equal(P.used.includes("diapers"), H.babies > 0);
    for (let d = D0; d < D0 + 21; d += 1) for (const t of tripsOn(R, H, d)) if (t.kind === "top_up") {
      assert.ok(!t.list.some((l) => STAPLES[l.item].freezer), "no meat on a top-up");
    }
  }
});

test("the same household's trips are the same however they are asked for", () => {
  const H = HOUSES[7];
  const a = JSON.stringify(tripsOn(R, H, D0 + 9));
  tripsOn(R, H, D0 + 3);
  assert.equal(JSON.stringify(tripsOn(R, { ...H }, D0 + 9)), a);
});

test("the store: the corner shop for the bread nearby, the supermarket for the week's shop", () => {
  const grocer = { place: { id: "g", x: 0, z: 0 }, kind: "grocery", dist: 450 };
  const corner = { place: { id: "c", x: 0, z: 0 }, kind: "convenience", dist: 60 };
  const bread = { kind: "top_up", list: [{ item: "bread", qty: 1, need: true }, { item: "vegetables", qty: 1, need: false }] };
  const got = chooseStore(R, bread, [grocer, corner]);
  assert.equal(got.kind, "convenience");
  assert.deepEqual(got.list.map((l) => l.item), ["bread"], "the vegetables wait for the main shop");
  const week = { kind: "main", list: Object.keys(STAPLES).filter((id) => R.stores.kinds.grocery.items.includes(id)).map((item) => ({ item, qty: 2 })) };
  assert.equal(chooseStore(R, week, [grocer, corner]).kind, "grocery", "only the supermarket sells all of it");
  // A needed item the shop does not sell rules it out.
  const veg = { kind: "top_up", list: [{ item: "vegetables", qty: 1, need: true }] };
  assert.equal(chooseStore(R, veg, [corner]), null);
});

test("prices: the corner shop dearer than the supermarket; the list in words", () => {
  assert.ok(storePrice(R, { id: "x" }, "convenience", "milk") > storePrice(R, { id: "x" }, "grocery", "milk"));
  assert.equal(listText(R, [{ item: "milk", qty: 1 }, { item: "bread", qty: 2 }], 4).split(",").length, 2);
});

test("on the Marina, the household's trips are in the shopper's day (with the list and the carrier)", async () => {
  const { Roster, City } = await import("../docs/city/fleet.mjs");
  const C = JSON.parse(readFileSync(new URL("../server/city/canon/marina.json", import.meta.url)));
  const ro = new Roster(R, { seed: "marina" });
  ro.add(C.places.map((p) => ({ ...p, keys: new Set(p.keys) })));
  const fake = { R, roster: ro };
  for (const k of ["baseDay", "meetingToday", "meetingCandidates", "withMeetings"]) fake[k] = City.prototype[k].bind(fake);
  const t = { day: 20427, weekday: 6 };
  let want = 0, got = 0, n = 0;
  for (const p of ro.people.values()) {
    if (n++ > 2500) break;
    const H = ro.householdOf(p);
    if (!H || (p.age ?? 30) < 16) continue;
    want += tripsOn(R, H, t.day).filter((x) => x.shopper === p.k).length;
    for (const a of fake.withMeetings(p, t, fake.baseDay(p, t))) {
      if (!a.list) continue;
      got += 1;
      assert.ok(a.list.length && ["cart", "basket", "hands"].includes(a.basket));
      assert.ok(a.start >= 420 && a.end <= 1320, "in shop hours");
      assert.ok(ro.places.get(a.place), "at a real store");
    }
  }
  assert.ok(want > 50 && got / want > 0.95, `${got} of ${want} trips in the plans`);
});
