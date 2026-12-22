// What the phone asks of the world (docs/79-phone.md). The phone draws; the world decides, the
// same on a server as in the offline practice game:
//
//   call_taxi     a taxi called from the Maps app: the call on record (where to, the quoted fare
//                 and when it comes), and its driver writes in Messages (messages.mjs ride_note).
//   cancel_taxi   the call taken back.
//   buy_listing   another player's listing bought from the Shop: the money held for them until
//                 the seller says yes in Messages (accept_buyer, as an NPC buyer's offer is
//                 answered); then the thing is in the buyer's bag and the money in the seller's
//                 account. A no, the listing taken off, or two game days with no answer, and the
//                 buyer has their money back.
//
// And what it keeps: each player's money by game day (``p.money_days``: what you were worth, and
// what came in and went out by kind), for the Finances app's graph and month. Installed last in
// world.mjs (after messages.mjs, whose threads it writes to).
//
// Tested in tests/city_phone_world.test.mjs.

import { moneyAccounts } from "./wallet.mjs";
import { dayRecord, foldEntries, keepDays, netWorth } from "./phone/figures.mjs";

export const PHONE_COMMANDS = ["call_taxi", "cancel_taxi", "buy_listing"];
const HOUR = 3_600_000, DAY = 86_400_000;
//: How long a player buyer waits for the seller's answer before the money goes back (game ms).
const BUYER_WAIT_MS = 2 * DAY;
//: How long a call stands with no taxi boarded (game ms: a real minute is about twenty).
const TAXI_CALL_MS = 3 * HOUR;
//: Days of money kept for each player.
const KEEP_DAYS = 62;

export function installPhone(CityWorld, CityError) {
  const W = CityWorld.prototype;
  const fail = (m) => { throw new CityError(m); };
  const K = (w) => w._commerce || { listings: new Map() };
  const take = (inv, item, n = 1) => { inv[item] = (inv[item] || 0) - n; if (inv[item] <= 0) delete inv[item]; };
  const give = (inv, item, n = 1) => { inv[item] = (inv[item] || 0) + n; };
  const itemName = (w, sku) => (w.R.items[sku]?.name || sku).toLowerCase();
  const marketThread = (w, pid) => w.openThread?.(`npc:market:${pid}`, () => ({ tab: "npc", kind: "market", name: "Buyers", members: [pid] }));

  // ---- a taxi -----------------------------------------------------------------------------------
  W.cmd_call_taxi = function (pid, { dest = null, minutes = null, km = null } = {}) {
    const p = this.player(pid);
    if (!dest || !Number.isFinite(dest.x) || !Number.isFinite(dest.z)) fail("where to?");
    if (p.ride) fail("you are riding already");
    if (p.driving) fail("get out of the car first");
    const T = this.R.transit, k = Math.max(0, Math.min(60, Number(km) || 0));
    p.taxi = { dest: { name: String(dest.name || "there").slice(0, 80), x: dest.x, z: dest.z }, called: this.now,
      minutes: Math.max(1, Math.min(30, Math.round(Number(minutes) || 3))), km: Math.round(k * 10) / 10, fare: T.taxi_flag + Math.round(T.taxi_per_km * k) };
    // The driver writes (messages.mjs): on its way, about so many minutes.
    const note = this.cmd_ride_note ? this.cmd_ride_note(pid, { note: "coming", minutes: p.taxi.minutes }) : null;
    return { taxi: p.taxi, thread: note?.thread || null };
  };
  W.cmd_cancel_taxi = function (pid) {
    const p = this.player(pid);
    if (!p.taxi) fail("no taxi is on its way");
    p.taxi = null;
    return {};
  };
  //: Getting into a taxi ends its call.
  const board = W.cmd_board;
  W.cmd_board = function (pid, args = {}) {
    const r = board.call(this, pid, args);
    if (args.kind === "taxi") { const p = this.players.get(pid); if (p) p.taxi = null; }
    return r;
  };

  // ---- the market: other players' listings ------------------------------------------------------
  //: Listings on sale by other players, in their public form (no one's account or whereabouts).
  W.marketListings = function (pid) {
    const out = [];
    for (const l of K(this).listings.values()) {
      if (l.pid === pid || l.status !== "listed") continue;
      out.push(publicListing(this, l));
    }
    for (const l of this._phoneMarket || []) if (l.status === "listed" && !out.some((x) => x.id === l.id)) out.push(l);
    return out.sort((a, b) => b.listed - a.listed);
  };
  W.cmd_buy_listing = function (pid, { listing } = {}) {
    const p = this.player(pid), l = K(this).listings.get(listing);
    if (!l || l.status === "done") fail("that listing has gone");
    if (l.pid === pid) fail("that is your own listing");
    if (l.status !== "listed") fail("someone has asked for it already");
    const seller = this.players.get(l.pid);
    if (!seller) fail("the seller has left the city");
    const escrow = this.ledger.open(`escrow:${l.id}`, "escrow");
    // (A no gives back all of it, the card's fee too, the way it was paid.)
    const paid = this.payFor(p, [[escrow, l.price]], { kind: "purchase", memo: `Held for ${seller.name}: ${this.R.items[l.sku]?.name || l.sku}`, key: `buy-listing:${l.id}:${pid}` });
    l.escrow = escrow;
    l.buyer = { id: `player:${pid}`, player: pid, name: p.name, km: 0, asked: this.now, paid: paid.from, ...(paid.fee ? { fee: paid.fee } : {}) };
    l.status = "buyer";
    const t = marketThread(this, l.pid);
    if (t) this.post(t, { from: "npc", name: p.name, text: `${p.name} wants your ${itemName(this, l.sku)} for ${this.R.fmt(l.price)}, and has paid it: the money is held until you say. Sell it to them?`,
      choices: [{ id: "yes", label: "Sell it", act: { cmd: "accept_buyer", args: { listing: l.id } }, only: l.pid }, { id: "no", label: "Not to them", act: { cmd: "decline_buyer", args: { listing: l.id } }, only: l.pid }] });
    const mine = marketThread(this, pid);
    if (mine) this.post(mine, { from: "system", text: `You offered ${this.R.fmt(l.price)} for the ${itemName(this, l.sku)}. The money is held: you have it back if ${seller.name.split(" ")[0]} says no.` });
    return { listing: l.id, held: l.price, balance: this.ledger.balance(p.account) };
  };
  //: The money held for a player buyer, back to them (a no, a withdrawal, no answer).
  const refund = (w, l, why) => {
    const b = l.buyer;
    if (!b?.player || !l.escrow) return;
    const left = w.ledger.balance(l.escrow), buyer = w.players.get(b.player);
    if (left > 0 && buyer) w.ledger.transfer(l.escrow, b.paid === "cash" ? w.cashOf(buyer) : buyer.account, left, { kind: "purchase", memo: `Refunded: ${w.R.items[l.sku]?.name || l.sku}`, at: w.now, key: `refund:${l.id}:${b.asked}` });
    if (left > 0 && buyer && b.fee) w.ledger.transfer("business:bank", buyer.account, b.fee, { kind: "purchase", memo: "Kerbcard fee refunded", at: w.now, key: `refund-fee:${l.id}:${b.asked}` });
    const t = buyer ? marketThread(w, b.player) : null;
    if (t) w.post(t, { from: "system", text: `${why}: your ${w.R.fmt(left)} for the ${itemName(w, l.sku)} is back ${b.paid === "cash" ? "with you, in cash" : "on your Kerbcard"}.` });
  };
  const accept = W.cmd_accept_buyer;
  W.cmd_accept_buyer = function (pid, args = {}) {
    const l = K(this).listings.get(args.listing);
    if (!l?.buyer?.player) return accept.call(this, pid, args);
    const p = this.player(pid), B = this.thingBook(), buyer = this.players.get(l.buyer.player);
    if (l.pid !== pid || l.status !== "buyer") fail("no buyer waiting");
    if (!buyer) { refund(this, l, "The buyer left"); l.status = "listed"; l.buyer = null; fail("the buyer has left the city"); }
    const th = B.all.get(l.thing);
    if (!th || th.at.kind !== "held" || th.at.holder !== p.account) fail("you are not carrying it any more");
    // Handed over: the thing to the buyer, the money held for it to you, in one go.
    B.move(th, { kind: "held", holder: buyer.account }, { t: this.now, why: "sold to a player" });
    th.owner = buyer.account; th.reserved = null;
    take(p.inventory, l.sku, 1); give(buyer.inventory, l.sku, 1);
    if (p.hands === l.sku && !p.inventory[l.sku]) p.hands = null;
    const held = this.ledger.balance(l.escrow);
    if (held > 0) this.earnCash(l.escrow, p, held, { kind: "resale", memo: `Sold to ${buyer.name}: ${this.R.items[l.sku]?.name || l.sku}`, key: `sold-player:${l.id}` });
    l.status = "done"; l.ended = "sold";
    const t = marketThread(this, buyer.id);
    if (t) this.post(t, { from: "system", text: `${p.name} sold you the ${itemName(this, l.sku)}: it is in your bag.` });
    this.log("resold", { player: pid, sku: l.sku, channel: "player", amount: held });
    return { sold: true, amount: held, to: buyer.name };
  };
  const decline = W.cmd_decline_buyer;
  W.cmd_decline_buyer = function (pid, args = {}) {
    const l = K(this).listings.get(args.listing);
    if (l?.buyer?.player && l.pid === pid && l.status === "buyer") refund(this, l, "The seller said no");
    return decline.call(this, pid, args);
  };
  const unlist = W.cmd_unlist;
  W.cmd_unlist = function (pid, args = {}) {
    const l = K(this).listings.get(args.listing);
    if (l?.buyer?.player && l.pid === pid && l.status === "buyer") refund(this, l, "The seller took it off the market");
    return unlist.call(this, pid, args);
  };

  // ---- the hours go by --------------------------------------------------------------------------
  const step = W.step;
  W.step = function (now) {
    step.call(this, now);
    // A player buyer left waiting too long has their money back; the listing is on sale again.
    for (const l of K(this).listings.values()) {
      if (l.status === "buyer" && l.buyer?.player && this.now - (l.buyer.asked || this.now) > BUYER_WAIT_MS) {
        refund(this, l, "No answer from the seller");
        l.status = "listed"; l.buyer = null; l.lastRoll = this.now;
      }
    }
    // Money by day: at most once a game hour per player (cmd_status is not cheap).
    const hour = Math.floor(this.now / HOUR);
    if (this._phoneHour === hour) return;
    this._phoneHour = hour;
    const day = this.time.day;
    for (const p of this.players.values()) {
      if (p.taxi && this.now - p.taxi.called > TAXI_CALL_MS) p.taxi = null;
      // (The phone's own bookkeeping never stops the world's step.)
      try { recordMoney(this, p, day); } catch (error) { if (!(error instanceof CityError) && !this._phoneWarned) { this._phoneWarned = true; console.warn("kerbside: the phone's money record", error); } }
    }
  };
  //: Today's line of ``p.money_days``: what you are worth now, and the day's money in and out so far.
  function recordMoney(w, p, day) {
    const j = w.ledger.journal, from = p.money_seq || 0;
    const fresh = [], mine = moneyAccounts(p.account);
    for (let i = j.length - 1; i >= 0 && j[i].seq > from; i -= 1) if (j[i].lines.some(([a]) => mine.includes(a))) fresh.push(j[i]);
    // Entries of an earlier day still unfolded (the world asleep over midnight) are folded into today.
    const folded = foldEntries(fresh, mine);
    if (j.length) p.money_seq = j[j.length - 1].seq;
    const worth = netWorth(w.R, w.cmd_status(p.id), p.loans);
    const days = p.money_days || [];
    const prev = days.length && days[days.length - 1].day === day ? days[days.length - 1] : null;
    p.money_days = keepDays(days, dayRecord(day, worth, folded, prev), KEEP_DAYS);
  }

  // ---- saved with the world -----------------------------------------------------------------------
  const toJSON = W.toJSON;
  W.toJSON = function () {
    const o = toJSON.call(this);
    if (this._phoneMarket?.length) { o.commerce ||= {}; o.commerce.market = this._phoneMarket; }
    return o;
  };
  const fromJSON = CityWorld.fromJSON;
  CityWorld.fromJSON = function (R, o) {
    const w = fromJSON.call(this, R, o);
    // Other players' listings as a server's view of the world carries them (server/city/views.mjs).
    w._phoneMarket = Array.isArray(o.commerce?.market) ? o.commerce.market : [];
    return w;
  };
}

//: A listing as anyone may see it: what, at what price, by whom (their name), since when.
export function publicListing(w, l) {
  const seller = w.players.get(l.pid);
  return { id: l.id, sku: l.sku, price: l.price, fair: l.fair, channel: l.channel, listed: l.listed, until: l.until, status: l.status, seller: seller?.name || "A player" };
}
