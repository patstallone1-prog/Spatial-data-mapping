// The one menu at every counter (the owner, 1 January 2027: "keep the old menu design from the web version with addable items and
// checkout ... choose items once single or multiple then pay and if the player later wants to add something they can just go back").
// Everything sold there with its price, one or more of each, the sum with its tax, paid once; no question between. What is sold, what
// it costs and what is taxed are the page's own (docs/city/shop-window.mjs, view.mjs windowSpec: world.mjs storesHere, priceAt,
// checkout); what you took off the shelves stands in it too and is paid with the rest.
//
//   snapshot()                {n} while it is up, else null: Unreal asks for the rest once (UKerbsideMenu, KerbsideMenu.cpp)
//   act menu_list             {ok, n, title, look ("fine" a sit-down menu, "board" a counter's, "shop"), lines, sections: [name], items: [{id, name, info, price, s (its section), n, most, off}],
//                              bag: [{id, name, n, price}], more: [{id, word}], sum}
//   act menu_set {id, n}      so many of it: {ok, sum, set: {id, n}}      menu_back {id}   one of your bag back on its shelf (the whole list)
//   act menu_clear            nothing chosen        menu_pay   all of it, and it is put away        menu_close
//   act menu_do {id}          what else there is to ask whoever serves: a job, a talk
//
//   sum   {count, price, tax, total, pay ("Pay $12.40"), by ("In cash"), off: why it cannot be paid, or null}
import { CLERK_KINDS } from "../../docs/city/clerk.mjs";
import { itemTax } from "../../docs/city/core.mjs";
import { recipeOf } from "../../docs/city/kitchen.mjs";
import { aisleName, dishLine, dishSection, orderOf } from "../../docs/city/menu-lines.mjs";
import { payPlan } from "../../docs/city/wallet.mjs";
import { topicOf, TOPICS } from "./phone-shop.mjs";
import { effectText } from "./shop-room.mjs";

//: So far from where you opened it, it is put away (m). So many of one thing (world.mjs checkout's own most). So few need no headings.
export const AWAY_M = 2.5, MOST = 20, FEW = 12;
const topic = (it) => (it.service ? "Services" : TOPICS.find(([id]) => id === topicOf(it))?.[1] || "Other");

export class ShopMenu {
  constructor(play) { Object.assign(this, { play, R: play.R, up: null, n: 0, paying: false }); }
  get open() { return Boolean(this.up); }
  snapshot() { return this.up ? { n: this.up.n } : null; }

  //: Everything sold at ``place`` that you can have over the counter: [{id, name, info, price, section, most, off}], a menu in a menu's order.
  wares(place) {
    const P = this.play, R = this.R, w = P.world(), p = P.self(), ids = P.asks.sold(place), menu = P.asks.kitchen(place) ? w?.kitchens?.get?.(String(place.id))?.menu || [] : null, own = new Map((menu || []).map((d) => [d.id, d]));
    const list = ids.map((id) => {
      const it = R.items[id], d = own.get(id), rec = menu && recipeOf(R, id, menu), can = it.needs && w?.permits ? w.permits(p, it.needs) : Infinity, effect = effectText(it);
      return { id, name: it.name, info: [menu ? d?.description || dishLine(R, rec) : null, effect].filter(Boolean).join("   "), price: P.asks.price(place, id), section: menu ? d?.section || dishSection(R, id, rec) : aisleName(R, id) || topic(it),
        most: it.service ? 1 : Math.min(MOST, can), off: can < 1 ? (w.needsText(it)).replace(/^./, (c) => c.toUpperCase()) : null };
    });
    list.unshift(...(P.crashes?.repairs(place) || []));
    const first = new Map(); list.forEach((q, i) => { if (!first.has(q.section)) first.set(q.section, i); });
    return list.sort((a, b) => (menu ? orderOf(a.section) - orderOf(b.section) : 0) || first.get(a.section) - first.get(b.section) || (menu ? 0 : a.name.localeCompare(b.name)));
  }
  //: Opened at a counter. ``by`` {c: whoever serves there, or null where you serve yourself}, or null: only what is in your bag can be paid.
  show(place, by = null, more = []) {
    const P = this.play, c = by?.c || null, items = by ? this.wares(place) : []; if (!items.length && !P.asks.bill().lines.length) return { ok: false, error: "nothing is sold here" };
    P.choices.close(); this.up = { n: (this.n += 1), place, c, items, cart: new Map(), more, at: { x: P.at.x, z: P.at.z } };
    return { ok: true, menu: this.n };
  }
  close() { this.up = null; return { ok: true }; }

  sum() {
    const P = this.play, R = this.R, U = this.up, w = P.world(), p = P.self(), bag = P.asks.bill(), chain = w?.where?.(p)?.chain || []; let count = bag.lines.reduce((k, l) => k + l.n, 0), price = bag.price, tax = bag.tax;
    for (const [id, n] of U.cart) { const q = U.items.find((o) => o.id === id).price * n; count += n; price += q; tax += R.items[id] ? itemTax(R, chain, R.items[id], q, w?.laws) || 0 : 0; }
    const purse = w?.purse?.(p) || { cash: 0, card: 0 }, plan = payPlan(R, purse, price + tax), F = R.fmt;
    return { count, price: F(price), tax: F(tax), total: F(price + tax), pay: `Pay ${F(plan.total)}`, by: plan.from === "card" ? `By Kerbcard${plan.fee ? `, ${F(plan.fee)} of it the card's fee` : ""}` : "In cash",
      off: !count ? "Choose something first." : plan.enough ? null : `Not enough money. You have ${F(purse.cash)} in cash and ${F(purse.card)} on your card.` };
  }
  look(place) { const P = this.play; return P.asks.kitchen(place) ? CLERK_KINDS[P.counter.kindOf(place)]?.menu || "board" : "shop"; }
  told() {
    const U = this.up, F = this.R.fmt, P = this.play, sections = [...new Set(U.items.map((q) => q.section))], few = U.items.length <= FEW && !P.asks.kitchen(U.place);
    return { ok: true, n: U.n, title: P.asks.nameOf(U.place), look: this.look(U.place), lines: [U.c ? P.asks.spoken(U.c) : null].filter(Boolean), sections: few ? [] : sections,
      items: U.items.map((q) => ({ id: q.id, name: q.name, ...(q.info ? { info: q.info } : {}), price: F(q.price), s: few ? 0 : sections.indexOf(q.section), n: U.cart.get(q.id) || 0, most: q.most, ...(q.off ? { off: q.off } : {}) })),
      bag: P.asks.bill().lines.map((l) => ({ id: l.id, name: l.name, n: l.n, price: F(l.price) })), more: U.more.filter((o) => !o.off).map(({ id, word }) => ({ id, word })), sum: this.sum() };
  }

  async act(body) {
    const P = this.play, U = this.up; if (!U) return { ok: false, error: "that is gone" };
    switch (body.act) {
      case "menu_list": return this.told();
      case "menu_set": {
        const q = U.items.find((o) => o.id === String(body.id)); if (!q || q.off) return { ok: false, error: q?.off || "not sold here", sum: this.sum() };
        const n = Math.max(0, Math.min(q.most, Math.round(Number(body.n)) || 0)); if (n) U.cart.set(q.id, n); else U.cart.delete(q.id);
        return { ok: true, set: { id: q.id, n }, sum: this.sum() };
      }
      case "menu_back": { const r = await P.shopping.act({ act: "shop_back", id: String(body.id) }); return this.up ? { ...this.told(), ok: Boolean(r.ok) } : { ok: false }; }
      case "menu_clear": U.cart.clear(); return this.told();
      case "menu_close": return this.close();
      case "menu_do": { const o = U.more.find((q) => q.id === String(body.id)); if (!o || o.off) return { ok: false, error: o?.off || "no such thing" }; this.close(); const r = (await o.run()) ?? { ok: true }; if (r.error) P.notify(r.error); else if (r.said) P.notify(r.said); return { ok: r.ok !== false }; }
      case "menu_pay": return this.pay();
      default: return { ok: false, error: "no such act" };
    }
  }
  //: All of it, once: what you chose, then what is in your bag. Not enough, or refused: nothing is paid and it stays up, with why.
  async pay() {
    const P = this.play, U = this.up, s = this.sum(); if (this.paying) return { ok: false, error: "one moment" }; if (s.off) return { ok: false, error: s.off, sum: s };
    this.paying = true;
    try {
      const bag = P.asks.bill().lines.length > 0;
      // (Work on a car of yours, first: what is not paid for is not begun.)
      for (const id of [...U.cart.keys()]) { const q = U.items.find((o) => o.id === id); if (!q?.run) continue; const r = await q.run(); if (!r.ok) return { ok: false, error: capital(r.error), sum: this.sum() }; U.cart.delete(id); }
      if (U.cart.size) { const r = await P.asks.order(U.place, Object.fromEntries(U.cart)); if (!r.ok) return { ok: false, error: capital(r.error), sum: this.sum() }; U.cart.clear(); }
      if (bag) { await P.shopping.act({ act: "shop_pay" }); const r = await P.shopping.act({ act: "shop_confirm" }); if (!r.ok) return this.up ? { ...this.told(), ok: false, error: capital(r.error || "That did not work.") } : { ok: false }; }
      else P.counter.paid();
      if (this.up === U) this.close(); return { ok: true, paid: s.total };
    } finally { this.paying = false; }
  }
  //: Walked off, or something bigger came up: it is put away, with nothing bought.
  step() {
    const U = this.up, P = this.play; if (!U || this.paying) return;
    if (P.choices.held() || P.car.active || P.screen || P.police.chase?.on || P.crime.robbery.armed() || Math.hypot(P.at.x - U.at.x, P.at.z - U.at.z) > AWAY_M) this.close();
  }
}
const capital = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());
