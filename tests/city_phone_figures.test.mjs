// The Finances app's figures (docs/city/phone/figures.mjs): ledger lines sorted as a bank
// statement sorts them, worth the same as the profile's wealthOf, a day's record added to through
// the day, a month's in and out, the net worth series carried over days with no record, debts with
// the next payment, and bills grouped as fines, tolls, rent and the rest.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { billsSummary, categoryOf, dayRecord, debtSummary, foldEntries, keepDays, monthSummary, netWorth, shortMoney, worthSeries } from "../docs/city/phone/figures.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const m = R.money;

test("ledger entries are sorted into the categories a statement uses", () => {
  assert.equal(categoryOf("wage", "Barista, 60 min"), "Work");
  assert.equal(categoryOf("mint:npc_wage"), "Work");
  assert.equal(categoryOf("fare", "bus"), "Getting about");
  assert.equal(categoryOf("toll"), "Getting about");
  assert.equal(categoryOf("bill:speed_camera"), "Fines and law");
  assert.equal(categoryOf("bill:property_tax"), "Bills");
  assert.equal(categoryOf("rent"), "Housing");
  assert.equal(categoryOf("purchase"), "Shopping");
  assert.equal(categoryOf("resale"), "Selling");
  assert.equal(categoryOf("mint:account_grant"), "Gifts and transfers");
  assert.equal(categoryOf("something_new", "a cup of coffee"), "Shopping");
  assert.equal(categoryOf("something_new", ""), "Other");
  const f = foldEntries([
    { kind: "wage", lines: [["business:x", -m(30)], ["player:a", m(30)]] },
    { kind: "fare", lines: [["player:a", -m(2)], ["authority:sfmta", m(2)]] },
    { kind: "fare", lines: [["player:a", -m(3)], ["authority:sfmta", m(3)]] },
    { kind: "wage", lines: [["business:x", -m(9)], ["player:b", m(9)]] },
  ], "player:a");
  assert.deepEqual(f, { in: { Work: m(30) }, out: { "Getting about": m(5) } });
});

test("net worth is the profile's: the same sums as view.mjs wealthOf", async () => {
  const { wealthOf } = await import("../docs/city/view.mjs");
  const st = { balance: m(1200), fastrak: { balance: m(40) }, vehicles: [{ attrs: { model: "sedan", value: m(20000) } }], homes: [{ attrs: { assessed: m(800000) } }],
    properties: [{ attrs: { assessed: m(2e6) } }], businesses: [{ balance: m(5000), stock: { coffee: 10 }, loan: { left: 3, monthly: m(1000) } }],
    inventory: { hammer: 2, coffee: 1 }, bills: [{ owed: m(150) }], mortgages: [{ owed: m(600000) }] };
  const a = wealthOf(R, st), b = netWorth(R, st);
  assert.equal(b.net, a.net);
  assert.equal(b.owned, a.owned);
  assert.equal(b.owing, a.owing);
  assert.equal(b.cash, a.cash + a.fastrak);
});

test("a day's record is added to through the day; a new day starts afresh; days are kept to a limit", () => {
  const w = { cash: 10, owned: 5, owing: 2, net: 13 };
  const a = dayRecord(100, w, { in: { Work: 4 }, out: {} });
  const b = dayRecord(100, { ...w, cash: 14, net: 17 }, { in: { Work: 1 }, out: { Shopping: 2 } }, a);
  assert.deepEqual(b.in, { Work: 5 });
  assert.deepEqual(b.out, { Shopping: 2 });
  assert.equal(b.net, 17);
  const c = dayRecord(101, w, { in: {}, out: {} }, b);
  assert.deepEqual(c.in, {});
  let days = [];
  for (let d = 0; d < 70; d += 1) days = keepDays(days, dayRecord(d, w, null));
  assert.equal(days.length, 62);
  assert.equal(days[0].day, 8);
  days = keepDays(days, dayRecord(69, { ...w, net: 99 }, null));
  assert.equal(days.length, 62);
  assert.equal(days.at(-1).net, 99);
});

test("the month: totals in and out by category over the last thirty days only", () => {
  const days = [
    { day: 60, in: { Work: 100 }, out: { Shopping: 30 } },
    { day: 80, in: { Work: 50, Selling: 20 }, out: { Housing: 70, Shopping: 5 } },
    { day: 95, in: {}, out: { "Getting about": 3 } },
  ];
  const s = monthSummary(days, 95, 30);
  assert.equal(s.totalIn, 70);
  assert.equal(s.totalOut, 78);
  assert.equal(s.net, -8);
  assert.deepEqual(s.in[0], ["Work", 50]);
  assert.deepEqual(s.out[0], ["Housing", 70]);
  assert.equal(s.days, 2);
});

test("the net worth series starts at the first record and carries a day with none", () => {
  const days = [{ day: 10, net: 5, cash: 5, owned: 0, owing: 0 }, { day: 12, net: 9, cash: 9, owned: 0, owing: 0 }];
  const s = worthSeries(days, 14, 30);
  assert.deepEqual(s.map((x) => [x.day, x.net, x.recorded]), [[10, 5, true], [11, 5, false], [12, 9, true], [13, 9, false], [14, 9, false]]);
  assert.equal(worthSeries(days, 14, 3).length, 3);
  assert.deepEqual(worthSeries([], 14), []);
});

test("debts: the total, the monthly payments, the next one due and each rate", () => {
  const rep = { loans: [{ id: "l1", status: "open", name: "Personal loan", owed: m(3000), monthly: m(150), rate: 0.11, next: 5000, left: 20 }, { id: "l2", status: "paid", owed: 0 }],
    mortgages: [{ home: "home:1", owed: m(500000), monthly: m(3100), rate: 0.063, next: 3000 }] };
  const d = debtSummary(rep, [{ id: "b1", name: "Café", loan: { left: 4, monthly: m(200), next: 9000 } }]);
  assert.equal(d.loans.length, 3);
  assert.equal(d.total, m(3000) + m(500000) + m(800));
  assert.equal(d.monthly, m(150) + m(3100) + m(200));
  assert.deepEqual(d.next, { what: "Mortgage", amount: m(3100), at: 3000 });
  assert.equal(debtSummary(null).total, 0);
});

test("bills grouped as fines, tolls, rent and others, the overdue marked", () => {
  const s = billsSummary([
    { id: "1", kind: "speed_camera", memo: "Speed camera, 38 in a 25", owed: m(100), due: 50, status: "open" },
    { id: "2", kind: "toll", memo: "Golden Gate Bridge", owed: m(9), due: 500, status: "open" },
    { id: "3", kind: "rent", memo: "Rent", owed: m(2000), due: 400, status: "open" },
    { id: "4", kind: "water", memo: "Water", owed: m(40), due: 300, status: "open" },
    { id: "5", kind: "toll", memo: "paid", owed: 0, status: "paid" },
  ], 100);
  assert.equal(s.total, m(2149));
  assert.deepEqual(s.groups.map((g) => g.group), ["Rent", "Fines", "Bills", "Tolls"]);
  assert.equal(s.groups.find((g) => g.group === "Fines").items[0].overdue, true);
  assert.equal(s.groups.find((g) => g.group === "Tolls").items.length, 1);
});

test("short money for axes", () => {
  assert.equal(shortMoney(m(12400), m(1)), "$12k");
  assert.equal(shortMoney(-m(300), m(1)), "−$300");
  assert.equal(shortMoney(m(1.25e6), m(1)), "$1.3m");
});

test("netWorth counts an open loan against you (the status leaves loans out)", async () => {
  const { netWorth } = await import("../docs/city/phone/figures.mjs");
  const R0 = { vehicles: { models: {} }, items: {} };
  const st = { balance: 100000 };
  assert.equal(netWorth(R0, st).net, 100000);
  assert.equal(netWorth(R0, st, [{ status: "open", owed: 60000 }, { status: "paid", owed: 999 }]).net, 40000);
});
