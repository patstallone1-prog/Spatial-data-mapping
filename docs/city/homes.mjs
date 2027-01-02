// Your home in the city (docs/151-homes-and-rent.md): the one you are given for how you want to
// play, its rent, what you keep there, moving, and losing it.
//
//   - On arriving you say what you want from the city, and a home is found to suit: its
//     neighbourhood, size and niceness decide the rent (market.mjs). The first two months are free.
//   - Rent is billed each month. Unpaid by its deadline, the landlord warns you; a week after the
//     deadline you are evicted. While you are away from the game no deadline runs.
//   - What you leave at home (put away in it, put up in it, or set down inside it) is safe there,
//     whatever happens to you. Moving home takes all of it with you.
//   - Evicted, you keep your cars and what fits your inventory, the most valuable first. The rest is gone.
//   - Arrested, you lose what you have on you. Killed, you lose what is in your hands, and your
//     inventory too if you have no home for it to be brought back to.
//
// Installed on CityWorld as the other parts are; its state is on the player and saved with them.

import { unitsOf, homePrices, homeTraits, neighbourhoodAt } from "./market.mjs";
import { eightOn } from "./eight.mjs";
import { carried, pocketable, slotsUsed, SLOTS } from "./inventory.mjs";
import { rng } from "./people.mjs";

export const HOME_COMMANDS = ["choose_start", "home_store", "home_take", "move_home", "acknowledge_eviction"];
const DAY = 86_400_000;

//: Which share up this area's rents (0 the cheapest home, 1 the dearest) suits how someone wants to
//: play: the goal's own, moved by how much they care for work, money and trouble (each 0, 1 or 2).
export function rentShare(R, { goal, style = {} } = {}) {
  const G = R.start.goals, g = G.kinds[goal] || G.kinds[G.default];
  let s = g.rent_share;
  for (const [k, by] of Object.entries(G.style_shift)) s += by * (clampStyle(style[k] ?? g.style[k]) - clampStyle(g.style[k]));
  return Math.max(0, Math.min(1, s));
}
const clampStyle = (v) => Math.max(0, Math.min(2, Math.round(Number(v) || 0)));

//: The homes in ``places`` that could be let to a newcomer, cheapest first: [{ place, unit, hood, traits, rent }].
export function startHomes(R, places, taken = new Set()) {
  const out = [];
  for (const place of places || []) {
    if (!place?.id || (place.use && place.use !== "residential")) continue;
    const hood = neighbourhoodAt(R, place.lon, place.lat, place.county);
    for (const unit of unitsOf(R, place)) {
      if (taken.has(unit.id)) continue;
      out.push({ place, unit, hood, traits: homeTraits(R, unit), rent: R.money(homePrices(R, unit, hood).rent) });
    }
  }
  return out.sort((a, b) => a.rent - b.rent || (a.unit.id < b.unit.id ? -1 : 1));
}
//: The one of them for ``choice`` ({ goal, style }), seeded by the player so that two who choose
//: alike are not next door to each other.
export function pickStartHome(R, homes, choice, seed) {
  if (!homes.length) return null;
  // (As nice, or as rough, as the goal says, where there are such homes.)
  const [lo, hi] = (R.start.goals.kinds[choice.goal] || R.start.goals.kinds[R.start.goals.default]).nice, fit = homes.filter((h) => h.traits.nice >= lo && h.traits.nice <= hi);
  if (fit.length) homes = fit;
  const share = rentShare(R, choice), span = Math.max(1, Math.round(homes.length * 0.08));
  const at = Math.round(share * (homes.length - 1)) + Math.floor((rng("start home", seed)() - 0.5) * span);
  return homes[Math.max(0, Math.min(homes.length - 1, at))];
}

//: Which of ``goods`` ({ item: n }) go in an inventory that holds ``inventory`` already, and lift no
//: more than ``room`` kg: the most valuable first. Returns { kept, lost }.
export function packBest(R, goods, inventory, room) {
  const inv = Object.fromEntries(Object.entries(inventory || {}).filter(([id]) => pocketable(R, id)));
  const kept = {}, lost = {};
  const worth = (id) => (R.items[id]?.kind === "prescriptions" ? 1e9 : 0) + (R.items[id]?.price || 0);
  for (const [id, n] of Object.entries(goods).sort((a, b) => worth(b[0]) - worth(a[0]) || (a[0] < b[0] ? -1 : 1))) {
    for (let k = 0; k < n; k += 1) {
      const kg = R.items[id]?.kg || 0;
      if (pocketable(R, id) && kg <= room + 1e-9 && slotsUsed({ ...inv, [id]: (inv[id] || 0) + 1 }) <= SLOTS) { inv[id] = (inv[id] || 0) + 1; kept[id] = (kept[id] || 0) + 1; room -= kg; }
      else lost[id] = (lost[id] || 0) + 1;
    }
  }
  return { kept, lost };
}

//: What a player's homes are now, for the marketplace, the phone and the inventory: one line each,
//: [{ title, sub, warn, acts: [{ label, cmd, args, done, danger, confirm }] }]. ``confirm``: what to ask first.
export function yourHomes(R, w, p, now) {
  const a = p.home && w.registry.assets.get(p.home.room), l = p.lease, out = [];
  const name = (x) => [String(x?.attrs?.address || "").split(",")[0] || (x?.kind === "room" ? "Your room" : "Your home"), x?.attrs?.label].filter(Boolean).join(" ");
  const days = (t) => { const d = Math.max(0, Math.ceil((t - now) / DAY)); return d === 1 ? "1 day" : `${d} days`; };
  const things = Object.values(p.stored || {}).reduce((s, n) => s + n, 0);
  const others = [...w.registry.owned(p.account, "home")].filter((x) => x.custody === "owner");
  const alone = (id) => (p.home?.room === id && eightOn(R) && !others.some((x) => x.id !== id) ? `You have no other home.${things ? ` The ${things > 1 ? `${things} things` : "thing"} in your vault ${things > 1 ? "are" : "is"} kept for you, and will be in the vault of your next home.` : ""}` : p.home?.room === id && !others.some((x) => x.id !== id) ? `You have no other home. Only what fits your inventory comes with you${things ? `, and you keep ${things} thing${things > 1 ? "s" : ""} here` : ""}; the rest is lost.` : null);
  const about = (x) => (x?.attrs.sqft ? `${x.attrs.beds ? `${x.attrs.beds} bed` : "Studio"}, ${x.attrs.sqft.toLocaleString("en-US")} sq ft · ${homeTraits(R, { id: x.id.slice(5), type: x.attrs.type }).words.join(", ")}` : "");
  if (l) {
    const x = w.registry.assets.get(l.home), bill = l.bill ? w.billing.bills.get(l.bill) : null, owed = bill?.status === "open" ? bill.owed : 0;
    const state = !owed ? `Next rent in ${days(l.next)}${l.starter && !w.billing.bills.size ? `, your first ${R.housing.lease.first_free_months} months are free` : ""}`
      : l.warned ? `Rent is late: ${R.fmt(owed)}. Evicted in ${days(l.evict_at)}` : `Rent is due: ${R.fmt(owed)}, ${days(l.deadline)} left`;
    out.push({ id: l.home, title: name(x), sub: [`Rented at ${R.fmt(l.rent)} a month`, state, about(x)].filter(Boolean).join(" · "), warn: Boolean(l.warned), here: p.home?.room === l.home,
      acts: [...(owed ? [{ label: `Pay ${R.fmt(owed)}`, cmd: "pay_bill", args: { bill: bill.id }, done: "Rent paid.", primary: true }] : []),
        { label: "Move out", cmd: "end_lease", args: { leave: true }, done: "You have moved out.", danger: true, confirm: alone(l.home) || "Give up this home?" }] });
  }
  for (const x of others) {
    const m = (p.mortgages || []).find((q) => q.home === x.id);
    out.push({ id: x.id, title: name(x), sub: [p.home?.room === x.id ? "You own it and live here" : "You own it", m ? `${R.fmt(m.monthly)} a month on the mortgage` : null, about(x)].filter(Boolean).join(" · "), here: a?.id === x.id,
      acts: [...(p.home?.room !== x.id ? [{ label: "Live here", cmd: "move_home", args: { home: x.id }, done: "You live here now. Your things came with you.", primary: true }] : []),
        { label: "Sell", cmd: "sell_home", args: { home: x.id, leave: true }, done: "Sold.", danger: true, confirm: alone(x.id) || "Sell this home?" }] });
  }
  return out;
}

export function installHomes(CityWorld, CityError) {
  const W = CityWorld.prototype;
  const fail = (m) => { throw new CityError(m); };
  const count = (o) => Object.values(o || {}).reduce((s, n) => s + n, 0);
  const add = (o, id, n) => { o[id] = (o[id] || 0) + n; if (o[id] <= 0) delete o[id]; };
  const L = (w) => w.R.housing.lease;
  const addressOf = (w, p) => { const a = p.home && w.registry.assets.get(p.home.room); return [a?.attrs.address || p.home?.address || "your home", a?.attrs.label].filter(Boolean).join(" "); };

  // ---- arriving ----------------------------------------------------------------------------------
  //: What you want from the city ({ goal, style: { economy, money, trouble } }), said once; and the
  //: home for it, from ``places`` near where you came in. One who has moved since keeps their home.
  W.cmd_choose_start = function (pid, { goal, style = {}, places = [] }) {
    const p = this.player(pid), G = this.R.start.goals;
    if (!G.kinds[goal]) fail("choose how you want to play");
    if (p.goal) fail("you have chosen already");
    const said = Object.fromEntries(Object.keys(G.style_shift).map((k) => [k, clampStyle(style[k] ?? G.kinds[goal].style[k])]));
    const settled = p.home && !p.lease?.starter;
    const home = settled ? null : pickStartHome(this.R, startHomes(this.R, places.slice(0, 60), this.market.taken), { goal, style: said }, `${this.seed}:${pid}`);
    if (!settled && !home) fail("there is no home to let near you: try again in a moment");
    p.goal = goal; p.style = said;
    if (home) {
      if (p.lease) this.endLease(p, "moved");
      this.letHome(p, home);
      p.sent_home = this.now;
    }
    this.log("chose_start", { player: pid, goal });
    return { goal, home: p.home, placed: Boolean(home), rent: p.lease?.rent ?? null, next: p.lease?.next ?? null, traits: home?.traits || null, neighbourhood: home?.hood.name || null };
  };
  //: ``home`` (startHomes) let to a newcomer: the first months free (rules.json first_free_months), no deposit.
  W.letHome = function (p, { place, unit, hood, traits, rent }) {
    const a = this.homeAsset({ home: unit.id, building: place.id, label: unit.label, address: place.name || null, type: unit.type, beds: unit.beds, sqft: unit.sqft,
      x: place.x, z: place.z, lon: place.lon, lat: place.lat, county: place.county || null, nice: traits.nice, neighbourhood: hood.name }, 0);
    this.lease(p, a, { rent, deposit: 0, starter: true });
    this.market.taken.add(unit.id);
  };
  //: A room for one who has said nothing yet: in ``home``'s building, at the plain room rent.
  W.letRoom = function (p, home) {
    const id = `room:${home.id}:${p.id}`;
    if (!this.registry.assets.has(id)) this.registry.register(id, "room", "business:landlords", { building: home.id, address: home.name || null, x: home.x, z: home.z }, this.now);
    this.lease(p, this.registry.get(id), { rent: this.R.start.room_rent_per_day * L(this).month_days, deposit: 0, starter: true });
  };
  //: ``a`` leased to ``p`` from now: the month paid (a first home: its free months), and they live there.
  W.lease = function (p, a, { rent, deposit, paid = 0, starter = false }) {
    const until = this.now + L(this).month_days * (starter ? L(this).first_free_months : 1) * DAY;
    this.registry.lease(a.id, "business:landlords", p.account, until, paid, this.now);
    p.lease = { home: a.id, rent, deposit, next: until, missed: 0, bill: null, deadline: null, warned: null, evict_at: null, ...(starter ? { starter: true } : {}) };
    return this.moveIn(p, a);
  };

  // ---- moving ------------------------------------------------------------------------------------
  //: Into ``a``, with everything you keep: what is put away is yours wherever you live, what was put
  //: up goes with you, and what lay about inside is put away. Returns how many things moved.
  W.moveIn = function (p, a) {
    const from = p.home;
    p.home = { room: a.id, building: a.attrs.building, x: a.attrs.x, z: a.attrs.z, address: a.attrs.address, label: a.attrs.label, kind: a.kind };
    p.stored ||= {};
    this.gatherHome(p);
    let moved = count(p.stored);
    for (const th of this.putUp(p)) { th.at = { ...th.at, home: a.attrs.building, x: a.attrs.x, z: a.attrs.z }; th.v += 1; moved += 1; }
    if (from) this.log("moved_home", { player: p.id, home: a.id, moved });
    return moved;
  };
  //: The records of what is put up in your home (commerce.mjs, uses.mjs).
  W.putUp = function (p) { return [...(this.thingBook?.().all.values() || [])].filter((t) => t.at.kind === "placed" && t.owner === p.account); };
  //: What lies about inside your home (put down there), put away: before a move or an eviction.
  W.gatherHome = function (p) {
    const book = this.thingBook?.();
    for (const [id, x] of this.items) {
      if (x.kept !== p.id) continue;
      for (const [item, n] of Object.entries(x.contents || { [x.item]: x.qty })) add(p.stored, item, n);
      for (const tid of x.things || []) { const th = book?.all.get(tid); if (th && th.at.kind === "ground") book.move(th, { kind: "stored", holder: p.account }, { t: this.now, why: "put away" }); }
      this.items.delete(id);
    }
  };
  //: Another home you own, to live in from now.
  W.cmd_move_home = function (pid, { home }) {
    const p = this.player(pid), a = this.registry.get(home);
    if (a.kind !== "home" || a.owner !== p.account || a.custody !== "owner") fail("not a home of yours");
    if (p.home?.room === a.id) fail("you live there already");
    const moved = this.moveIn(p, a);
    if (p.lease) this.endLease(p, "moved");
    return { home: p.home, moved };
  };

  // ---- what you keep at home --------------------------------------------------------------------
  //: How much your home holds (kg), by its size.
  W.homeRoom = function (p) {
    const S = this.R.housing.storage, a = p.home && this.registry.assets.get(p.home.room);
    return { kg: Math.round(Object.entries(p.stored || {}).reduce((s, [id, n]) => s + (this.R.items[id]?.kg || 0) * n, 0) * 10) / 10,
      capacity: p.home ? Math.round(Math.max(S.least_kg, (a?.attrs.sqft || 0) * S.kg_per_sqft)) : 0 };
  };
  //: Put away at home: ``qty`` of ``item``, or (``all``) everything in your hands.
  W.cmd_home_store = function (pid, { item = null, qty = 1, all = false }) {
    const p = this.player(pid), book = this.thingBook?.();
    if (!this.atHome(p)) fail("at home only: go in at your home first");
    const list = all ? carried(this.R, p.inventory).filter((l) => !this.R.items[l.item].parcel) : [{ item, qty: Math.max(1, qty | 0) }];
    if (!list.length) fail("your hands are empty");
    const room = this.homeRoom(p);
    let kg = 0;
    for (const l of list) {
      if (!this.R.items[l.item] || !(p.inventory[l.item] >= l.qty)) fail("you are not carrying that");
      if (this.R.items[l.item].parcel) fail("that is someone's order: deliver it first");
      kg += (this.R.items[l.item].kg || 0) * l.qty;
    }
    if (!eightOn(this.R) && room.kg + kg > room.capacity) fail(`no room for it: your home holds ${room.capacity} kg, and has ${room.kg} kg in it`);
    p.stored ||= {};
    for (const l of list) {
      const recs = book?.heldBy(p.account, l.item).slice(0, l.qty) || [];
      for (const th of recs) book.move(th, { kind: "stored", holder: p.account }, { t: this.now, why: "put away at home" });
      add(p.inventory, l.item, -l.qty); add(p.stored, l.item, l.qty);
      if (!p.inventory[l.item]) { if (p.hands === l.item) p.hands = null; for (const slot of Object.keys(p.worn || {})) if (p.worn[slot] === l.item) p.worn[slot] = null; }
    }
    return { stored: Object.fromEntries(list.map((l) => [l.item, l.qty])), room: this.homeRoom(p) };
  };
  W.cmd_home_take = function (pid, { item, qty = 1 }) {
    const p = this.player(pid), book = this.thingBook?.();
    if (!this.atHome(p)) fail("at home only: go in at your home first");
    qty = Math.max(1, qty | 0);
    if (!((p.stored || {})[item] >= qty)) fail("that is not in your home");
    const c = this.carry(p), kg = (this.R.items[item]?.kg || 0) * qty;
    if (c.kg + kg > c.capacity) fail(`too heavy with what you have: ${c.kg} of ${c.capacity} kg`);
    this.takeUp(p, item, qty);
    add(p.stored, item, -qty); add(p.inventory, item, qty);
    if (book) for (const th of [...book.all.values()].filter((t) => t.at.kind === "stored" && t.at.holder === p.account && t.sku === item).slice(0, qty)) book.move(th, { kind: "held", holder: p.account }, { t: this.now, why: "taken from home" });
    return { item, qty, room: this.homeRoom(p) };
  };
  //: Put down inside your own home: it stays there, and is nobody else's to take (cmd_pick_up).
  const drop = W.cmd_drop;
  W.cmd_drop = function (pid, args = {}) {
    const out = drop.call(this, pid, args), p = this.player(pid), x = this.items.get(out.dropped);
    if (x && args.home !== undefined && p.home && String(args.home) === String(p.home.building) && this.atHome(p)) { x.kept = pid; out.kept = true; }
    return out;
  };
  const pickUp = W.cmd_pick_up;
  W.cmd_pick_up = function (pid, args = {}) {
    const x = this.items.get(args.id);
    if (x?.kept && x.kept !== pid) fail("that is someone's, left in their home");
    return pickUp.call(this, pid, args);
  };

  // ---- the rent ---------------------------------------------------------------------------------
  //: The landlord's messages: a thread of their own.
  const landlord = (w, p) => w.openThread(`npc:landlord:${p.id}`, () => ({ tab: "npc", kind: "landlord", name: "Your landlord", tag: "Landlord", members: [p.id] }));
  const say = (w, p, key, o = {}, bill = null) => {
    if (!w.openThread) return;
    const says = w.R.housing.lease.says, words = ((eightOn(w.R) && says[`${key}_vault`]) || says[key]).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
    w.post(landlord(w, p), { from: "npc", name: "Your landlord", tag: "Landlord", text: words,
      choices: bill ? [{ id: "pay", label: `Pay ${w.R.fmt(bill.owed)}`, act: { cmd: "pay_bill", args: { bill: bill.id } } }] : null });
  };
  //: The time since a player's housing was last looked at: { since, skip, away }. While they are away
  //: from the game no deadline runs (``since`` is given back to it), and only the first days of an
  //: absence count toward the next month (``skip``: what does not).
  W.awayStep = function (p) {
    const K = L(this), h = (p.housing ||= { at: this.now, gone: 0 }), hour = 3_600_000;
    const since = Math.max(0, this.now - h.at);
    // (A game closed and opened again finds the gap in ``since``; on a server, in when they were last seen.)
    const away = since > K.away_hours * hour || this.now - (p.seen ?? this.now) > K.away_hours * hour;
    const counted = away ? Math.min(since, Math.max(0, K.away_counts_days * DAY - h.gone)) : since;
    h.at = this.now; h.gone = away ? h.gone + since : 0;
    return { since, skip: since - counted, away };
  };
  //: The rent of one player's home brought up to now. Its state is on the lease: ``bill`` the one
  //: open, ``deadline`` when it is due, ``warned``, ``evict_at``.
  W.rentStep = function (p, { since, skip, away }) {
    const l = p.lease, K = L(this);
    if (!l) return;
    l.next += skip;
    const bill = l.bill ? this.billing.bills.get(l.bill) : null;
    if (l.bill && bill?.status !== "open") {
      if (l.warned && bill?.status === "paid") say(this, p, "thanks");
      l.bill = l.deadline = l.warned = l.evict_at = null; l.missed = 0;
    } else if (l.bill && away) {
      l.deadline += since; bill.due += since; if (l.evict_at) l.evict_at += since;
    } else if (l.bill && !l.warned && this.now >= l.deadline) {
      l.warned = this.now; l.missed = 1; l.evict_at = this.now + K.evict_after_days * DAY;
      say(this, p, "warning", { amount: this.R.fmt(bill.owed), days: K.evict_after_days, home: addressOf(this, p) }, bill);
      this.log("rent_warning", { player: p.id, home: l.home });
    } else if (l.warned && this.now >= l.evict_at) { this.evict(p, "evicted"); return; }
    if (!l.bill && this.now >= l.next && !away) {
      const late = Math.round(l.rent * K.late_share);
      const due = this.billing.issue({ payer: p.account, payee: "business:landlords", kind: "rent", amount: l.rent, memo: `Rent, ${addressOf(this, p)}`, at: this.now, due_days: K.pay_days, penalties: [late], key: `rent:${l.home}:${p.id}:${l.next}` });
      due.quiet = true;   // (the landlord writes about it, not the city's notices: messages.mjs noticeStep)
      l.bill = due.id; l.deadline = due.due; l.next += K.month_days * DAY;
      const a = this.registry.assets.get(l.home); if (a) a.until = l.next;
      say(this, p, "due", { amount: this.R.fmt(due.owed), days: K.pay_days, home: addressOf(this, p) }, due);
    }
  };
  //: The lease over: the home back to its owner and on the market, the deposit returned (less what
  //: is owed), the bill for it closed. What is kept there is the caller's to move.
  W.endLease = function (p, reason) {
    const l = p.lease, a = this.registry.assets.get(l.home), bill = l.bill && this.billing.bills.get(l.bill);
    let owed = bill?.status === "open" ? bill.owed : 0;
    if (l.deposit) {
      const back = Math.max(0, l.deposit - owed);
      owed = Math.max(0, owed - l.deposit);
      if (back) this.ledger.transfer("business:landlords", p.account, back, { kind: "deposit", memo: "deposit returned", at: this.now });
    }
    // (Leaving of your own accord, rent the deposit does not cover is still owed; the eviction is the end of it.)
    if (bill?.status === "open") { if (owed > 0 && reason !== "evicted") { bill.owed = owed; bill.quiet = false; } else this.billing.dismiss(bill.id, this.now, reason); }
    if (a && a.holder === p.account && a.custody === "lease") this.registry.giveBack(a.id, p.account, this.now);
    if (a?.kind === "home") this.market.taken.delete(a.id.slice(5));
    if (p.home?.room === l.home) p.home = null;
    p.lease = null;
    this.log("lease_end", { player: p.id, home: l.home, reason });
  };
  //: Without a home: what fits your inventory is kept, the most valuable first, and the rest is lost.
  W.clearHome = function (p) {
    p.stored ||= {};
    this.gatherHome(p);
    const book = this.thingBook?.(), goods = { ...p.stored };
    // (The vault's are kept for you till you have a home again, and what was put up with them: eight.mjs. Nothing is lost.)
    if (eightOn(this.R)) { for (const th of this.putUp(p)) { add(p.stored, th.sku, 1); book.move(th, { kind: "stored", holder: p.account }, { t: this.now, why: "kept for you" }); } return { kept: {}, lost: {} }; }
    for (const th of this.putUp(p)) { add(goods, th.sku, 1); book.end(th, "left behind", this.now); }
    const c = this.carry(p), { kept, lost } = packBest(this.R, goods, p.inventory, Math.max(0, c.capacity - c.kg));
    for (const [id, n] of Object.entries(kept)) add(p.inventory, id, n);
    if (book) {
      const left = { ...kept };
      for (const th of [...book.all.values()]) if (th.at.kind === "stored" && th.at.holder === p.account) {
        if (left[th.sku] > 0) { left[th.sku] -= 1; book.move(th, { kind: "held", holder: p.account }, { t: this.now, why: "taken along" }); } else book.end(th, "left behind", this.now);
      }
    }
    p.stored = {};
    return { kept, lost };
  };
  W.evict = function (p, reason) {
    const home = addressOf(this, p), rent = p.lease?.rent ?? null;
    // (One who owns another home goes there, with everything.)
    const own = this.registry.owned(p.account, "home").find((a) => a.id !== p.home?.room && a.id !== p.lease?.home && a.custody === "owner");
    if (own) this.moveIn(p, own);
    if (p.lease) this.endLease(p, "evicted");
    if (own) { p.evicted = { at: this.now, reason, home, rent, kept: {}, lost: {}, moved: own.attrs.address || own.id }; say(this, p, reason, { home, lost: "Your things are at your other home." }); return p.evicted; }
    p.home = null;
    p.evicted = { at: this.now, reason, home, rent, ...this.clearHome(p) };
    const n = count(p.evicted.lost);
    say(this, p, reason === "foreclosed" ? "foreclosed" : "evicted", { home, lost: eightOn(this.R) && count(p.stored) ? "What was in your vault is kept for you, and will be in the vault of your next home." : n ? `${n} thing${n > 1 ? "s" : ""} could not be carried and ${n > 1 ? "are" : "is"} gone.` : "" });
    this.log("evicted", { player: p.id, home, reason });
    return p.evicted;
  };
  W.cmd_acknowledge_eviction = function (pid) { const p = this.player(pid); p.evicted = null; return {}; };
  //: Notice given: with things kept there and nowhere to take them, only when told so (``leave``).
  W.cmd_end_lease = function (pid, { leave = false } = {}) {
    const p = this.player(pid);
    if (!p.lease) fail("no lease");
    const here = p.home?.room === p.lease.home, own = this.registry.owned(p.account, "home").find((a) => a.id !== p.lease.home && a.custody === "owner");
    if (here && own) { const moved = this.moveIn(p, own); this.endLease(p, "moved out"); return { home: p.home, moved }; }
    if (here && !leave && !eightOn(this.R)) { this.gatherHome(p); const n = count(p.stored) + this.putUp(p).length; if (n) fail(`you keep ${n} thing${n > 1 ? "s" : ""} there and have no other home: only what fits your inventory would come with you`); }
    this.endLease(p, "moved out");
    return here ? { home: null, ...this.clearHome(p) } : { home: p.home };
  };

  // ---- what you have on you, lost ------------------------------------------------------------------
  //: All you have on you. (Clothes you are wearing stay on.)
  W.loseOnHand = function (p) {
    const lost = {};
    if (p.delivery) try { this.cmd_cancel_delivery(p.id); } catch { /* nothing to call off */ }
    const worn = new Set(Object.values(p.worn || {}).filter(Boolean));
    for (const [id, n] of Object.entries(p.inventory || {})) {
      const k = n - (worn.has(id) ? 1 : 0);
      if (k > 0) { lost[id] = k; add(p.inventory, id, -k); }
    }
    if (p.hands && !p.inventory[p.hands]) p.hands = null;
    p.bag = null;
    return lost;
  };
  //: Everything on you gone: the inventory but the clothes you are in, and your cash. What is at home
  //: is safe, and so is the Kerbcard.
  // (And put back outside their home: guard.mjs lets them be there at once.)
  W.loseAll = function (p, why) { p.sent_home = this.now; return { lost: this.loseOnHand(p), lost_cash: this.loseCash(p, why) }; };
  const die = W.die;
  W.die = function (p, cause) {
    const out = die.call(this, p, cause);
    return Object.assign(out, this.loseAll(p, "wasted"));
  };
  for (const held of ["custody", "jail"]) {
    const was = W[held];
    W[held] = function (p, ...rest) {
      const out = was.call(this, p, ...rest);
      if (out) Object.assign(out, this.loseAll(p, "arrested"));
      return out;
    };
  }

  // ---- books kept before this ------------------------------------------------------------------------
  //: A room let by the day becomes a home rented by the month, its first months free from now; and
  //: the day-by-day room rent still owed is forgiven.
  W.homesLoad = function () {
    for (const p of this.players.values()) {
      p.stored ||= {};
      for (const b of this.billing.open(p.account)) if (b.kind === "rent" && b.memo === "room rent") this.billing.dismiss(b.id, this.now, "room rent forgiven");
      if (p.home?.room?.startsWith("room:") && !p.lease) p.lease = { home: p.home.room, rent: this.R.start.room_rent_per_day * L(this).month_days, deposit: 0, next: this.now + L(this).month_days * L(this).first_free_months * DAY, missed: 0, bill: null, starter: true };
      else if (p.lease && p.lease.bill === undefined) {
        // (Its rent was billed by the calendar whether you were here or not: one bill is kept, the last.)
        const open = this.billing.open(p.account).filter((b) => b.kind === "rent" && b.memo === `Rent, ${p.lease.home}`), last = open.pop();
        for (const b of open) this.billing.dismiss(b.id, this.now, "one month at a time");
        Object.assign(p.lease, { bill: last?.id || null, deadline: last ? this.now + L(this).pay_days * DAY : null, warned: null, evict_at: null });
        if (last) last.quiet = true;
      }
    }
  };
}
