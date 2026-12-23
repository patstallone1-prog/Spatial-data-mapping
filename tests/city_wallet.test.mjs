// Your money in two places (docs/city/wallet.mjs, docs/155): cash first where it covers the whole
// purchase, else the Kerbcard with its fee; tips and sales in cash; cash and inventory gone when you
// are wasted or arrested, the Kerbcard kept; and cash paid in at a machine, less its fee.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { cardFee, cashAccount, depositPlan, entryOf, payPlan, payText, purseOf, stepAmount } from "../docs/city/wallet.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")));
const M = (d) => R.money(d);
const clock = { t: Date.parse("2026-12-22T20:00:00Z"), now() { return this.t; } };
const home = { id: "9", name: "2100 Chestnut St", use: "residential", x: 0, z: 0, lon: -122.44, lat: 37.8, county: "San Francisco", area: 200, floors: 2, tag: null };
const store = { id: "10", name: "Hardware", shops: ["hardware"], use: "retail", keys: ["shop:hardware"], x: 0, z: 0, lon: -122.44, lat: 37.8, county: "San Francisco", area: 200, floors: 1, tag: null };
const world = () => { const w = new CityWorld(R, { seed: "wallet", clock }); w.submit("p1", "join", { name: "Ada", home, lon: -122.44, lat: 37.8 }); return [w, w.players.get("p1")]; };
const cash = (w, p, amount) => (w.ledger.mint(w.ledger.open("business:residents", "business"), amount, "external_trade"), w.earnCash("business:residents", p, amount, { kind: "tip", memo: "a tip" }));

test("cash pays when it covers the whole purchase, with no fee; else the card, with 2%", () => {
  assert.deepEqual(payPlan(R, { cash: M(20), card: M(100) }, M(20)), { from: "cash", fee: 0, total: M(20), enough: true });
  const c = payPlan(R, { cash: M(19), card: M(100) }, M(20));
  assert.deepEqual([c.from, c.fee, c.total], ["card", Math.ceil(M(20) * 0.02), M(20) + Math.ceil(M(20) * 0.02)]);
  // Never half and half, and a card that covers the price but not its fee does not pay.
  assert.equal(payPlan(R, { cash: M(15), card: M(15) }, M(20)).from, null);
  assert.equal(payPlan(R, { cash: 0, card: M(20) }, M(20)).enough, false);
  assert.equal(payText(R, payPlan(R, { cash: M(5), card: 0 }, M(5))), "cash");
  assert.equal(cardFee(R, 0), 0);
});

test("the machine's screen: all your cash, moved by the arrows, never past what you have", () => {
  const have = M(100), top = stepAmount(R, have, have, "ArrowUp");
  assert.equal(top, have);
  const down = stepAmount(R, have, have, "ArrowDown");
  assert.ok(down < have && down > 0);
  assert.ok(have - stepAmount(R, have, have, "ArrowLeft") < have - down, "left is a smaller step than down");
  let a = have; for (let i = 0; i < 400; i += 1) a = stepAmount(R, a, have, "ArrowLeft");
  assert.equal(a, M(R.wallet.atm.step), "a dollar at the least: Esc is the way out");
  assert.equal(stepAmount(R, 0, 0, "ArrowUp"), 0);
  assert.deepEqual(depositPlan(R, M(100)), { amount: M(100), fee: M(5), credited: M(95) });
});

test("buying at a shop: cash first, then the Kerbcard with its fee to the bank", () => {
  const [w, p] = world();
  cash(w, p, M(500));
  const before = purseOf(w.ledger, p.account);
  const a = w.submit("p1", "checkout", { place: store, cart: [{ item: "hammer", qty: 1 }] });
  assert.equal(a.ok, true, a.error);
  assert.deepEqual([a.paid.from, a.paid.fee, a.paid.total], ["cash", 0, a.total]);
  assert.equal(w.purse(p).cash, before.cash - a.total);
  assert.equal(w.purse(p).card, before.card);
  // With the cash gone, the card pays and the bank keeps the fee.
  w.ledger.transfer(cashAccount(p.account), "business:residents", w.purse(p).cash, { kind: "test" });
  const card = w.ledger.balance(p.account), bank = w.ledger.balance("business:bank");
  const b = w.submit("p1", "checkout", { place: store, cart: [{ item: "hammer", qty: 1 }] });
  assert.equal(b.ok, true, b.error);
  assert.equal(b.paid.from, "card");
  assert.equal(b.paid.fee, cardFee(R, b.total));
  assert.equal(card - w.ledger.balance(p.account), b.total + b.paid.fee);
  assert.equal(w.ledger.balance("business:bank") - bank, b.paid.fee);
});

test("cash is paid in at a machine you stand at, less 5%, and never more than you have", () => {
  const [w, p] = world();
  cash(w, p, M(200));
  const card = w.ledger.balance(p.account), atm = { id: "n1", name: "Chase", lon: -122.44, lat: 37.8 };
  p.lon = -122.44; p.lat = 37.8;
  assert.equal(w.submit("p1", "atm_deposit", { atm, amount: M(201) }).ok, false);
  assert.equal(w.submit("p1", "atm_deposit", { atm, amount: 0 }).ok, false);
  assert.equal(w.submit("p1", "atm_deposit", { atm: { ...atm, lon: -122.41 }, amount: M(50) }).ok, false, "too far off");
  const r = w.submit("p1", "atm_deposit", { atm, amount: M(200) });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([r.amount, r.fee, r.credited], [M(200), M(10), M(190)]);
  assert.equal(w.ledger.balance(p.account), card + M(190));
  assert.equal(w.purse(p).cash, 0);
  const e = entryOf(w.ledger.journal.at(-1), p.account);
  assert.deepEqual([e.how, e.amount, e.fee], ["both", -M(10), M(10)]);
});

test("wasted: the cash and the inventory are gone, the Kerbcard and what is at home are not", () => {
  const [w, p] = world();
  cash(w, p, M(75));
  p.inventory.bread = 3; p.stored = { hammer: 1 };
  const card = w.ledger.balance(p.account);
  const lost = w.loseAll(p, "wasted");
  assert.equal(lost.lost_cash, M(75));
  assert.equal(lost.lost.bread, 3);
  assert.equal(w.purse(p).cash, 0);
  assert.equal(w.ledger.balance(p.account), card);
  assert.deepEqual([p.inventory, p.stored], [{}, { hammer: 1 }]);
});

test("a purchase reads as the money that paid for it", () => {
  const [w, p] = world();
  cash(w, p, M(9));
  assert.equal(entryOf(w.ledger.journal.at(-1), p.account).how, "cash");
  assert.equal(entryOf(w.ledger.journal.at(-1), "player:someone"), null);
});
