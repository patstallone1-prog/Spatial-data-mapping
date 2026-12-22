// Shop: the city's goods from anywhere (at the online store's markup, brought to you), other
// players' listings, services to book, homes; and Sell -- your own listing, at your price, bought
// by the city's people (the nearer your price to what it fetches, the sooner: resale.mjs
// listingChance) or by another player (buy_listing: the money held until you say yes).
//
// Tabs of categories over a grid of photos and names (photos.mjs: each item's own model); a tap
// opens its page, photo and name pinned at the top, then what it does, and Buy.

import { button, group, h, header, keep, note, row } from "./ui.mjs";
import { listingChance, offerFor, resaleGroup } from "../resale.mjs";
import { metresText } from "./routes.mjs";
import { card } from "./photos.mjs";
import { payPlan, purseOf } from "../wallet.mjs";

const payWord = (pay) => (pay.from === "cash" ? "cash" : "Kerbcard");

const TABS = [["goods", "Shop"], ["players", "From players"], ["services", "Services"], ["homes", "Homes"], ["sell", "Sell"]];
const STAT = { health: ["Health", "#ff453a"], stamina: ["Stamina", "#ff9f0a"], strength: ["Strength", "#0a84ff"] };
const CSS = `
#kb-phone .sgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:4px 0 12px}
#kb-phone .scard{border:0;border-radius:14px;background:#1c1c1e;color:inherit;font:inherit;text-align:left;padding:0;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
#kb-phone .scard img,#kb-phone .sdetail img{display:block;width:100%;aspect-ratio:1;object-fit:cover;background:#f2f1ee}
#kb-phone .scard .t{padding:8px 10px 10px;display:flex;flex-direction:column;gap:2px}
#kb-phone .scard .t b{font-size:15px;font-weight:600;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#kb-phone .scard .t span{font-size:17px;font-weight:700}
#kb-phone .scard .t small{color:#8e8e93;font-size:13px}
#kb-phone .sdetail{position:sticky;top:0;z-index:2;background:#000;padding-bottom:8px}
#kb-phone .sdetail img{width:62%;margin:0 auto;border-radius:16px}
#kb-phone .sdetail h3{margin:10px 0 0;font:700 21px/1.25 -apple-system,system-ui,sans-serif;text-align:center}
#kb-phone .sdetail .price{text-align:center;font:700 26px/1.2 -apple-system,system-ui,sans-serif;margin-top:2px}
#kb-phone .stat{display:inline-block;border-radius:999px;padding:5px 10px;font-weight:700;font-size:14px;margin:0 6px 6px 0}
#kb-phone .sbuy{position:sticky;bottom:0;background:linear-gradient(transparent,#000 30%);padding:18px 0 4px}
#kb-phone .shead{display:flex;flex-direction:column;gap:6px;padding:0 14px 6px}
`;
export function createApp(phone) {
  const { api } = phone;
  const doc = globalThis.document;
  if (!doc.getElementById("kb-phone-shop-css")) doc.head.append(h("style", { id: "kb-phone-shop-css", textContent: CSS }));
  const st = { el: null, tab: "goods", cat: "all", query: "", open: null, sig: "", homeKind: "sale", price: {}, scroll: {} };
  const R = api.R, fmt = api.fmt;
  const payNote = (pay) => (pay.fee && pay.enough ? `Your cash does not cover it, so your Kerbcard pays: ${fmt(pay.fee)} of this is its fee. ` : "");

  const img = (sku, alt = "") => {
    const i = h("img", { alt, loading: "lazy", src: api.photos?.get(sku) || card(R, sku) });
    if (api.photos && !api.photos.has(sku)) api.photos.want(sku, (url) => { if (url && i.isConnected) i.src = url; });
    return i;
  };
  function signature() {
    const p = api.player(), w = api.world();
    if (!p || !w) return "none";
    return [st.tab, st.cat, st.open?.id, w.ledger.seq, Object.entries(p.inventory || {}).length, (w.listingsOf?.(p.id) || []).map((l) => `${l.id}:${l.status}`).join(","), api.market().length].join("|");
  }
  function draw(force = false) {
    if (!st.el) return;
    if (!force && st.tab === "goods" && !st.open) return;   // (the goods grid only changes when you do something)
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    const old = st.el.querySelector(".pscroll"), at = old ? old.scrollTop : 0;
    const p = api.player(), w = api.world();
    const body = h("div", { className: "pscroll" });
    if (st.open) {
      st.el.replaceChildren(header(st.open.kind === "listing" ? "Listing" : "Shop", { back: () => { st.open = null; draw(true); } }), body);
      detail(body, p, w);
      return;
    }
    const top = h("div", { className: "shead" });
    st.el.replaceChildren(header("Shop", { back: () => phone.home() }), top, body);
    if (!p || !w) { body.append(note("Setting up your place in the city…")); return; }
    top.append(h("div", { className: "chips", role: "tablist" }, ...TABS.map(([k, label]) => h("button", { type: "button", "aria-pressed": String(st.tab === k), onclick: () => { st.tab = k; st.open = null; draw(true); } }, label))));
    if (st.tab === "goods") goods(top, body, p, w);
    else if (st.tab === "players") players(body, p);
    else if (st.tab === "services") services(body, p);
    else if (st.tab === "homes") homes(body, p, w);
    else sell(body, p, w);
    requestAnimationFrame(() => { const s = st.el?.querySelector(".pscroll"); if (s && !st.jumpTop) s.scrollTop = at; st.jumpTop = false; });
  }

  // ---- goods ------------------------------------------------------------------------------------
  function goods(top, body) {
    const search = keep(h("input", { type: "search", placeholder: "Search the shop", value: st.query, "aria-label": "Search the shop" }));
    search.oninput = () => { st.query = search.value; fill(body); };
    top.append(search, h("div", { className: "chips" }, ...[["all", "All"], ...api.categories()].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(st.cat === k), onclick: () => { st.cat = k; st.jumpTop = true; draw(true); } }, label))));
    fill(body);
  }
  function fill(body) {
    const q = st.query.trim().toLowerCase();
    const list = api.wares().filter((x) => (st.cat === "all" || x.cat === st.cat) && (!q || x.it.name.toLowerCase().includes(q)));
    const shown = list.slice(0, 160);
    api.photos?.forget(new Set(shown.map((x) => x.id)));
    body.replaceChildren(shown.length ? h("div", { className: "sgrid" }, ...shown.map((x) => h("button", { type: "button", className: "scard", onclick: () => { st.open = { kind: "goods", id: x.id }; draw(true); } },
      img(x.id, x.it.name), h("span", { className: "t" }, h("b", {}, x.it.name), h("span", {}, fmt(x.price)), h("small", {}, statLine(x.it) || x.from[0] || ""))))) : note("Nothing like that in the city's shops."),
    list.length > shown.length ? note(`${list.length - shown.length} more: search to narrow.`) : null);
  }
  const statLine = (it) => Object.entries(it.use || {}).filter(([k]) => STAT[k]).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${STAT[k][0].toLowerCase()}`).join(", ");

  // ---- an item's page ---------------------------------------------------------------------------
  function detail(body, p, w) {
    const o = st.open;
    if (o.kind === "goods") {
      const x = api.wares().find((y) => y.id === o.id);
      if (!x) { st.open = null; draw(true); return; }
      const it = x.it, total = x.price + (x.tax || 0), pay = payPlan(R, purseOf(w.ledger, p.account), total);
      body.append(h("div", { className: "sdetail" }, img(x.id, it.name), h("h3", {}, it.name), h("div", { className: "price" }, fmt(x.price)), x.tax ? h("div", { className: "pnote", style: "text-align:center;margin:0" }, `+ ${fmt(x.tax)} sales tax`) : null));
      body.append(...facts(it, x));
      const buy = button(pay.enough ? `Buy · ${fmt(pay.total)} ${payWord(pay)}` : `Not enough for ${fmt(total)}`, async (e) => {
        e.currentTarget.disabled = true;
        const r = await api.send("buy_online", { item: x.id });
        api.notify(r.ok ? `Bought: ${it.name}, ${fmt(r.price)}${r.tax ? ` + ${fmt(r.tax)} tax` : ""}. It is in your inventory (I).` : r.error);
        if (r.ok) { api.syncSlots?.(); phone.toast(`${it.name} is in your inventory`); }
        draw(true);
      }, "primary wide", { disabled: !pay.enough });
      body.append(h("div", { className: "sbuy" }, buy, note(`${payNote(pay)}Brought to you. In the city's shops it is ${fmt(it.price)} (${x.from.slice(0, 2).join(", ")}).`)));
      return;
    }
    // Another player's listing.
    const l = api.market().find((y) => y.id === o.id);
    if (!l) { body.append(note(st.asked === o.id ? "Asked for: your money is held for the seller until they say yes in Messages. A no, or no answer in two game days, and it comes back." : "That listing has gone.")); return; }
    const it = R.items[l.sku] || { name: l.sku }, pay = payPlan(R, purseOf(w.ledger, p.account), l.price);
    body.append(h("div", { className: "sdetail" }, img(l.sku, it.name), h("h3", {}, it.name), h("div", { className: "price" }, fmt(l.price)), h("div", { className: "pnote", style: "text-align:center;margin:0" }, `from ${l.seller || "a player"}`)));
    body.append(...facts(it, null), group("The listing", row("New in the shops", fmt(it.price || 0)), row("Listed", api.whenText(l.listed)), l.status === "buyer" ? row("Status", "someone has asked") : null));
    const buy = button(pay.enough ? `Buy · ${fmt(pay.total)} ${payWord(pay)}` : `Not enough for ${fmt(l.price)}`, async (e) => {
      e.currentTarget.disabled = true;
      const r = await api.send("buy_listing", { listing: l.id });
      if (r.ok) st.asked = l.id;
      api.notify(r.ok ? `Asked for: ${fmt(l.price)} is held for ${l.seller || "the seller"} until they say yes in Messages.` : r.error);
      if (r.ok) phone.toast("The seller has your offer: Messages");
      draw(true);
    }, "primary wide", { disabled: !pay.enough || l.status !== "listed" });
    body.append(h("div", { className: "sbuy" }, buy, note(`${payNote(pay)}Your money is held, not paid, until the seller says yes. A no, or no answer in two game days, and it comes back.`)));
  }
  function facts(it, x) {
    const out = [];
    const stats = Object.entries(it.use || {}).filter(([k]) => STAT[k]);
    if (stats.length) out.push(h("section", { className: "pgroup" }, h("h3", {}, "What it does"), h("div", {}, ...stats.map(([k, v]) => h("span", { className: "stat", style: `background:${STAT[k][1]}22;color:${STAT[k][1]}` }, `${v > 0 ? "+" : ""}${v} ${STAT[k][0]}`)))));
    const rows = [];
    const txt = api.effectText(it);
    if (txt) rows.push(row("Use", txt));
    if (it.kg) rows.push(row("Weight", `${it.kg} kg`, { sub: api.weightWord?.(it.kg) || null }));
    if (it.tool) rows.push(row("A tool", String(it.tool)));
    if (it.wear) rows.push(row("Worn", String(it.wear)));
    if (it.carry_kg) rows.push(row("Carries", `+${it.carry_kg} kg`));
    if (x?.cat) rows.push(row("Category", (api.categories().find(([k]) => k === x.cat) || [0, x.cat])[1]));
    if (rows.length) out.push(group("Details", ...rows));
    if (it.about || it.note) out.push(note(it.about || it.note));
    return out;
  }

  // ---- other players' listings ------------------------------------------------------------------
  function players(body) {
    const list = api.market();
    if (!list.length) { body.append(note("No player is selling anything just now. What you list in Sell shows here for everyone else.")); return; }
    body.append(h("div", { className: "sgrid" }, ...list.slice(0, 80).map((l) => {
      const it = R.items[l.sku] || { name: l.sku };
      return h("button", { type: "button", className: "scard", onclick: () => { st.open = { kind: "listing", id: l.id }; draw(true); } }, img(l.sku, it.name),
        h("span", { className: "t" }, h("b", {}, it.name), h("span", {}, fmt(l.price)), h("small", {}, `${l.seller || "a player"}${l.status === "buyer" ? " · asked for" : ""}`)));
    })));
  }

  // ---- services ---------------------------------------------------------------------------------
  function services(body, p) {
    const list = api.services();
    if (!list.length) { body.append(note("No place near you gives a service.")); return; }
    body.append(note("Booked here at the place's own price, and had when you get there (it goes on your map)."));
    body.append(group("Near you", ...list.map(({ id, it, pl, d, label }) => row(it.name, button(`Book ${fmt(it.price)}`, async (e) => {
      e.stopPropagation(); e.currentTarget.disabled = true;
      const r = await api.send("book_service", { item: id, place: api.placeArg(pl) });
      api.notify(r.ok ? `Booked: ${it.name} at ${label}, ${fmt(it.price)}. It is on your map.` : r.error);
      draw(true);
    }, "pill primary"), { sub: `${label} · ${metresText(d)}${api.effectText(it) ? ` · ${api.effectText(it)}` : ""}` }))));
    const mine = p.bookings || [];
    if (mine.length) body.append(group("Your bookings", ...mine.map((b) => row(R.items[b.item]?.name || b.item, null, { sub: api.placeName(b.place), onclick: () => phone.show("maps", { focus: { x: b.place.x, z: b.place.z, label: R.items[b.item]?.name || "Your booking", kind: "booking" } }) }))));
  }

  // ---- homes ------------------------------------------------------------------------------------
  function homes(body, p, w) {
    const own = api.yourHomes?.() || [];
    body.append(own.length ? group(own.length > 1 ? "Your homes" : "Your home", ...own.map((x) => row(x.title, h("span", { style: "display:flex;gap:6px" }, ...x.acts.map((a) => button(a.label, () => api.homeAct(a).then(() => draw(true)), `pill${a.primary ? " primary" : a.danger ? " danger" : ""}`))), { sub: x.sub })))
      : note("You have no home. Without one, dying costs you everything in your inventory."));
    body.append(h("div", { className: "chips" }, ...[["sale", "For sale"], ["rent", "To rent"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(st.homeKind === k), onclick: () => { st.homeKind = k; draw(true); } }, label))));
    const list = api.homes().filter((x) => x.l.kind === st.homeKind).sort((a, b) => a.d - b.d).slice(0, 40);
    if (!list.length) { body.append(note("Nothing of that kind listed this week.")); return; }
    const say = (promise, ok) => promise.then((r) => { api.notify(r.ok ? ok(r) : r.error); draw(true); });
    for (const { l, name, d } of list) {
      const terms = l.kind === "sale" ? api.mortgageTerms(l.price) : null;
      body.append(h("section", { className: "pcard" }, h("div", { style: "display:flex;justify-content:space-between;gap:8px" }, h("b", {}, name), h("b", {}, l.kind === "sale" ? fmt(l.price) : `${fmt(l.price)}/mo`)),
        h("div", { className: "pnote", style: "margin:2px 0 8px" }, `${l.sqft ? `${l.sqft.toLocaleString()} sq ft · ` : ""}${l.neighbourhood || ""} · ${(l.traits || []).join(", ")} · ${metresText(d)}${terms ? ` · ${fmt(terms.upfront)} down, then ${fmt(terms.monthly)}/mo` : ""}`),
        h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
          ...(l.kind === "sale" ? [button("Mortgage", () => say(api.send("buy_home", { listing: l, mortgage: true }), (r) => `Bought for ${fmt(r.price)}: ${fmt(r.terms.monthly)} a month. You live there now, and your things came with you.`), "pill primary"),
            button("Outright", () => say(api.send("buy_home", { listing: l, mortgage: false }), (r) => `Bought outright for ${fmt(r.price)}.`), "pill")]
            : [button("Rent", () => say(api.send("rent_home", { listing: l }), (r) => `Rented at ${fmt(r.rent)} a month.`), "pill primary")]),
          Number.isFinite(l.x) ? button("Map", () => phone.show("maps", { focus: { x: l.x, z: l.z, label: name, kind: "home" } }), "pill") : null)));
    }
  }

  // ---- sell -------------------------------------------------------------------------------------
  function sell(body, p, w) {
    const mine = w.listingsOf ? w.listingsOf(p.id) : [];
    if (mine.length) body.append(group("Your listings", ...mine.map((l) => {
      const it = R.items[l.sku] || { name: l.sku };
      const words = { listed: "waiting for a buyer", buyer: l.buyer?.player ? `${l.buyer.name || "a player"} wants it` : "a buyer has asked", to_ship: "sold: pack it and take it to Print and ship" }[l.status] || l.status;
      const acts = h("span", { style: "display:flex;gap:6px" });
      if (l.status === "buyer") acts.append(button("Sell", () => act("accept_buyer", l, `Sold: ${it.name}.`), "pill primary"), button("No", () => act("decline_buyer", l, "Told them no: it stays listed."), "pill"));
      else if (l.status === "listed") acts.append(button("Take off", () => act("unlist", l, `${it.name}: taken off the market.`), "pill danger"));
      return row(`${it.name} · ${fmt(l.price)}`, acts, { icon: h("span", { className: "dot", style: "background:#2c2c2e;overflow:hidden;padding:0" }, Object.assign(img(l.sku), { style: "width:34px;height:34px" })), sub: words });
    })));
    const things = Object.entries(p.inventory || {}).filter(([sku, n]) => n > 0 && sellable(sku) && !mine.some((l) => l.sku === sku && (p.inventory[sku] || 0) <= 1));
    if (!things.length) { body.append(note(mine.length ? "Nothing else in your bag can be listed." : "Nothing in your bag can be listed: food, drink and medicine are not sold second-hand.")); return; }
    body.append(note("Set your price and list it: the city's people come for it sooner the nearer your price is to what it fetches, and other players see it in From players."));
    for (const [sku] of things) {
      const it = R.items[sku], fair = estimate(sku), unit = R.money(1);
      const ask = st.price[sku] ?? Math.max(unit, Math.round(fair / unit) * unit);
      const input = keep(h("input", { type: "number", min: "1", step: "1", value: String(Math.round(ask / unit)), style: "width:100%", "aria-label": `Price for the ${it.name}` }));
      const hint = h("div", { className: "pnote", style: "margin:4px 0 0" });
      const say = () => { const v = R.money(Number(input.value) || 0); st.price[sku] = v; hint.textContent = chanceText(v, fair); };
      input.oninput = say; say();
      body.append(h("section", { className: "pcard", style: "display:grid;grid-template-columns:72px 1fr;gap:12px;align-items:start" },
        Object.assign(img(sku, it.name), { style: "width:72px;height:72px;border-radius:12px;object-fit:cover" }),
        h("div", {}, h("b", {}, it.name), h("div", { className: "pnote", style: "margin:0 0 6px" }, `Fetches about ${fmt(fair)} · new ${fmt(it.price)}`),
          h("div", { style: "display:flex;gap:8px;align-items:center" }, h("span", {}, currencyOf(R)), input,
            button("List it", async (e) => {
              e.currentTarget.disabled = true;
              const r = await api.send("list_item", { item: sku, channel: "listing", price: R.money(Number(input.value) || 0) });
              api.notify(r.ok ? `Listed: ${it.name} at ${fmt(r.listing.price)}. A buyer will message you.` : r.error);
              draw(true);
            }, "pill primary")), hint)));
    }
  }
  async function act(cmd, l, ok) {
    const r = await api.send(cmd, { listing: l.id });
    api.notify(r.ok ? ok : r.error);
    draw(true);
  }
  const sellable = (sku) => { const g = R.commerce?.resale?.groups?.[resaleGroup(R, sku)]; return Boolean(g?.channels?.includes("listing")); };
  const estimate = (sku) => { try { return offerFor(R, { id: `estimate:${sku}`, sku, condition: { integrity: 1 } }, "listing", { seed: "phone" }).amount; } catch { return Math.round((R.items[sku]?.price || 0) * 0.6); } };
  function chanceText(ask, fair) {
    const perHour = listingChance(R, ask, fair);
    if (!(perHour > 0)) return "Nobody would come for it at that price.";
    const hours = 1 / perHour;
    return `${ask > fair * 1.3 ? "Dear: " : ask < fair * 0.8 ? "A bargain: " : ""}a buyer in about ${hours < 1.5 ? "an hour" : hours < 30 ? `${Math.round(hours)} game hours` : `${Math.round(hours / 24)} game days`}.`;
  }
  return {
    show(el, opts = {}) { st.el = el; st.sig = ""; if (opts.sell) { st.tab = "sell"; st.open = null; } draw(true); },
    hide() { st.el = null; },
    draw,
    back() { if (st.open) { st.open = null; draw(true); return true; } return false; },
  };
}
const currencyOf = (R) => String(R.fmt?.(R.money?.(1) ?? 100) || "$").match(/^[^\d−-]+/)?.[0] ?? "$";
