// Your money, kept in two places: the Kerbcard (an account at the bank) and the cash on you.
//
// What pays you says where it lands. Wages, the pay for a task or an errand, bonuses, fees and
// loans go onto the Kerbcard; tips and what you sell are handed over in cash (``earnCash``). Robbed
// money will be cash too, when there are robberies.
//
// What you buy is paid in cash if the cash covers all of it, at no charge; if not, by Kerbcard, with
// the card's fee on top (``payFor``). Never half and half. Contracts and bills -- rent, fines, taxes,
// loans, a home, a business -- are paid from the account, with no fee.
//
// Wasted or arrested, the cash is gone (``loseCash``; homes.mjs loses the inventory with it) and the
// Kerbcard is not. Cash becomes Kerbcard balance at a cash machine (``cmd_atm_deposit``), less the
// machine's fee. The numbers are rules.json's ``wallet``; the machines are the ones that are there
// (docs/city/atms.json, from OpenStreetMap; tools/build_atms.py).
//
// Tested in tests/city_wallet.test.mjs; docs/155.

export const WALLET_COMMANDS = ["atm_deposit"];
const BANK = "business:bank";

//: The account a player's cash is kept in, by their Kerbcard's.
export const cashAccount = (account) => `${account}:cash`;
//: Both of a player's accounts.
export const moneyAccounts = (account) => [account, cashAccount(account)];

//: What a player's money is: { card, cash, total }.
export function purseOf(ledger, account) {
  const card = ledger.balance(account), cash = ledger.balance(cashAccount(account));
  return { card, cash, total: card + cash };
}
//: The card's fee on ``total``.
export const cardFee = (R, total) => Math.ceil(Math.max(0, total) * R.wallet.card_fee);
//: How ``total`` would be paid from ``purse``: { from: "cash" | "card" | null, fee, total, enough }.
//: ``total`` is what leaves you, the fee in it; from null, neither covers it.
export function payPlan(R, purse, total) {
  if (total <= 0) return { from: "cash", fee: 0, total: 0, enough: true };
  if (purse.cash >= total) return { from: "cash", fee: 0, total, enough: true };
  const fee = cardFee(R, total);
  return purse.card >= total + fee ? { from: "card", fee, total: total + fee, enough: true } : { from: null, fee, total: total + fee, enough: false };
}
//: How it is said on a till or a button: "cash", or "Kerbcard, $0.24 fee".
export const payText = (R, plan) => (plan.from === "cash" ? "cash" : plan.from === "card" ? `Kerbcard${plan.fee ? `, ${R.fmt(plan.fee)} fee` : ""}` : "not enough");

//: A ledger entry from your side: { amount (in +, out -), how: "cash" | "card" | "both", fee }. Null
//: if none of it is yours. A fee is the card's or the machine's, in ``amount`` already.
export function entryOf(e, account) {
  const cash = cashAccount(account);
  let card = 0, notes = 0, bank = 0, mine = 0;
  for (const [a, v] of e?.lines || []) { if (a === account) { card += v; mine += 1; } else if (a === cash) { notes += v; mine += 1; } else if (a === BANK && v > 0) bank += v; }
  if (!mine || (!card && !notes)) return null;
  const amount = card + notes, bought = amount < 0 && (e.lines || []).some(([a, v]) => v > 0 && a !== BANK);
  return { amount, how: card && notes ? "both" : notes ? "cash" : "card", fee: e.kind === "atm_deposit" || bought ? bank : 0 };
}

//: A cash machine's sum: what goes onto the card of ``amount`` in cash, and the fee.
export function depositPlan(R, amount) {
  const fee = Math.ceil(Math.max(0, amount) * R.wallet.atm.fee);
  return { amount, fee, credited: amount - fee };
}
//: The amount on the machine's screen moved by an arrow key: up and down by a tenth of your cash
//: (in round money), left and right by the smallest note; never above what you have or below one.
export function stepAmount(R, amount, cash, key) {
  const least = Math.min(cash, R.money(R.wallet.atm.step)), one = R.money(R.wallet.atm.step);
  const tenth = Math.max(one, Math.round(cash / 10 / one) * one);
  const d = { ArrowUp: tenth, ArrowDown: -tenth, ArrowRight: one, ArrowLeft: -one }[key] || 0;
  if (!d) return amount;
  // (From all of it, which is seldom round, a step down lands on round money.)
  const next = d < 0 && amount === cash && cash % one ? Math.floor(cash / one) * one + d + one : amount + d;
  return Math.max(least, Math.min(cash, next));
}
//: Metres between two places by their longitude and latitude (a street's width of error is nothing here).
const metres = (a, b) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111_320);

export function installWallet(CityWorld, CityError) {
  const W = CityWorld.prototype;
  const fail = (m) => { throw new CityError(m); };

  W.purse = function (p) { return purseOf(this.ledger, p.account); };
  //: What you cannot pay, said: what it comes to and what you have.
  W.shortText = function (p, total) {
    const m = this.purse(p), f = this.R.fmt;
    return `not enough money: it is ${f(total)}, and you have ${f(m.cash)} in cash and ${f(m.card)} on your Kerbcard${m.card >= total ? ` (by card it is ${f(total + cardFee(this.R, total))} with the fee)` : ""}`;
  };
  //: How ``total`` is to be paid now, or refused.
  W.planPay = function (p, total) {
    const plan = payPlan(this.R, this.purse(p), total);
    if (!plan.enough) fail(this.shortText(p, total));
    return { ...plan, account: plan.from === "cash" ? cashAccount(p.account) : p.account };
  };
  //: Something bought: ``splits`` ([[account, amount], ...]) paid in one entry, in cash if it covers
  //: all of it and by Kerbcard with its fee if not. Returns { from, fee, total }.
  W.payFor = function (p, splits, opts = {}) {
    const lines = splits.filter(([, v]) => v > 0), sum = lines.reduce((s, [, v]) => s + v, 0);
    if (!sum) return { from: "cash", fee: 0, total: 0 };
    const plan = this.planPay(p, sum);
    if (plan.fee) this.ledger.open(BANK, "business");
    this.ledger.pay(plan.account, plan.fee ? [...lines, [BANK, plan.fee]] : lines, { at: this.now, ...opts });
    return { from: plan.from, fee: plan.fee, total: plan.total };
  };
  //: Money handed to a player in cash.
  W.earnCash = function (from, p, amount, opts = {}) {
    if (!(amount > 0)) return null;
    return this.ledger.transfer(from, this.cashOf(p), amount, { at: this.now, ...opts });
  };
  //: The account of a player's cash, opened the first time there is any.
  W.cashOf = function (p) { return this.ledger.open(cashAccount(p.account), "player"); };
  //: All the cash on you gone: picked up off the street, or held as evidence. Returns how much.
  W.loseCash = function (p, why = "wasted") {
    const n = this.purse(p).cash;
    if (n > 0) {
      const to = why === "arrested" ? this.treasury(this.where(p).city || this.where(p).county) : this.ledger.open("business:residents", "business");
      this.ledger.transfer(cashAccount(p.account), to, n, { kind: "lost_cash", memo: why === "arrested" ? "Cash held by the police" : "Cash lost", at: this.now });
    }
    return n;
  };
  //: At a cash machine: ``amount`` of your cash onto your Kerbcard, less the machine's fee.
  W.cmd_atm_deposit = function (pid, { atm, amount }) {
    const p = this.player(pid), A = this.R.wallet.atm;
    if (!atm || !Number.isFinite(atm.lon) || !Number.isFinite(atm.lat)) fail("which cash machine?");
    if (Number.isFinite(p.lon) && metres(p, atm) > A.reach_m) fail("walk up to the machine first");
    if (p.driving) fail("get out of the car first");
    const cash = this.purse(p).cash, n = Math.round(Number(amount));
    if (!(cash > 0)) fail("you have no cash to pay in");
    if (!(n > 0)) fail("how much?");
    if (n > cash) fail(`you have ${this.R.fmt(cash)} in cash`);
    const d = depositPlan(this.R, n);
    if (d.credited <= 0) fail("too little to pay in: the fee would take all of it");
    this.ledger.open(BANK, "business");
    this.ledger.pay(cashAccount(p.account), [[p.account, d.credited], [BANK, d.fee]], { kind: "atm_deposit", memo: `Paid in${atm.name ? ` at ${String(atm.name).slice(0, 60)}` : " at a cash machine"}`, at: this.now });
    this.log("atm_deposit", { player: pid, amount: n });
    return { ...d, balance: this.ledger.balance(p.account), cash: this.purse(p).cash };
  };
}
