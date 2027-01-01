// The known faces: who buys what was stolen, what they offer, and when they write (docs/176).
//
// Each is a resident of the city given a part (rules.json ``contacts.people``: who, where, whose
// voice). Three buy things, one buys cars. Two of them write to you; whatever is agreed by message,
// a thing changes hands in person only, at a place, for cash.
//
//   offerOf(R, {kind, face, id, worth, condition, wanted, trust}) -> {units, top}   whole currency units
//   askMore(R, offer) -> "raise" | "hold" | "walk"      (the offer's own sum goes up on a raise)
//   sumNear(R, kind, value, least, most)                 the nearest sum that can be said aloud
//
// Commands: ``fence_quote`` {fence, thing?|car?}; ``fence_more`` {fence, thing?|car?}; ``heat`` {on} (the
// police are after you, or no longer). A message's own answer: ``deal_answer``. What is agreed is paid by
// ``fence_sell`` (robbery.mjs), which asks ``agreedFor`` first.
//
// State, on the player: p.trade {known: {face: {met, deals, missed, told}}, offers: {id: offer}, deal, want:
// {face: {what, until}}, asked: {id: when}, passed: {id: until}, sulk: {face: until}, heat}.
import { hash32, rng } from "./people.mjs";
import { fenceAt, fencePay } from "./robbery.mjs";
import { when } from "./messages.mjs";
import { vehicleDamage } from "./fleet.mjs";

export const CONTACT_COMMANDS = ["fence_quote", "fence_more", "heat"];
const MIN = 60_000, DAY = 86_400_000;

// ---- what is offered ---------------------------------------------------------------------------------

//: The nearest sum they can say to ``value``: one between ``least`` and ``most`` when there is one.
export function sumNear(R, kind, value, least = 0, most = Infinity) {
  const all = R.contacts.sums[kind], fit = all.filter((n) => n >= least && n <= most), near = (list) => list.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));
  return near(fit.length ? fit : all);
}
//: What something in this condition (0-100) is worth to them, of what it was new.
export const worthNow = (R, worth, condition = 100) => worth * (R.contacts.offer.wreck + (1 - R.contacts.offer.wreck) * Math.max(0, Math.min(100, condition)) / 100);
export function offerOf(R, { kind, face, id, worth, condition = 100, wanted = false, trust = 0, talk = 0, again = 0, longer = 0 }) {
  const O = R.contacts.offer, [lo, hi] = R.crime.fences[kind], v = worthNow(R, worth, condition);
  let share = Math.min(hi, fencePay(R, `${face}:${id}`, kind) + (trust * O.trust + talk) * (hi - lo));
  if (wanted) share = Math.max(share, lo + (hi - lo) * O.wanted);
  const top = sumNear(R, kind, v * share, v * lo, v * hi), units = wanted ? top : Math.min(top, sumNear(R, kind, v * (lo + (share - lo) * O.opens), v * lo, v * hi));
  return { units, top, raises: O.raises + again, holds: O.holds + longer, condition };   // (``talk``, ``again``, ``longer``: how well you can, abilities.mjs)
}
//: Asked for more: up towards the most they would pay, then no further, then they walk away from it.
export function askMore(R, offer, kind) {
  if (offer.raises > 0) {
    offer.raises -= 1;
    const to = sumNear(R, kind, offer.units + (offer.top - offer.units) * R.contacts.offer.step, offer.units, offer.top);
    if (to > offer.units) { offer.units = to; return "raise"; }
  }
  if (offer.holds > 0) { offer.holds -= 1; return "hold"; }
  return "walk";
}
export const inWords = (R, n) => R.fmt(R.money(n)).replace(/\.00$/, "");
//: "a sedan", "an suv", "some headphones".
export function named(name) {
  const n = String(name || "").toLowerCase().replace(/^an? /, "");
  if (/(phones|rings|glasses|shoes|boots|trousers|jeans|gloves|shorts)$/.test(n)) return `some ${n}`;
  return `${/^([aeio]|suv\b|umbrella)/.test(n) ? "an" : "a"} ${n}`;
}
const stateOf = (c) => (c >= 95 ? "looks clean" : c >= 70 ? "bit scratched" : c >= 40 ? "thats a lot of dents" : "its a wreck");

export function installContacts(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const C = (w) => w.R.contacts, tradeOf = (p) => (p.trade ||= { known: {}, offers: {}, deal: null, want: {}, asked: {}, passed: {}, sulk: {}, heat: null });
  const knownOf = (p, face) => ((tradeOf(p).known[face] ||= { met: 0, deals: 0, missed: 0 }));
  const trustOf = (p, face) => { const k = p.trade?.known[face]; return k ? Math.max(0, Math.min(6, k.deals - 2 * k.missed)) : 0; };
  const writerFor = (w, kind) => Object.keys(C(w).people).find((f) => C(w).people[f].buys === kind && C(w).people[f].writes);
  const place = (w, fence) => w.R.crime.fences.places.find((f) => f.id === fence);

  //: Who is to be found at a place now: whoever you are to meet there, else whose place it is -- unless
  //: they are out waiting for you somewhere else.
  W.faceAt = function (pid, fence) {
    const P = C(this).people, d = this.players.get(pid)?.trade?.deal, open = d && this.now >= d.at - 20 * MIN && this.now <= d.until;
    if (open && d.fence === fence) return d.face;
    const own = Object.keys(P).find((f) => P[f].fence === fence) || null;
    return open && own === d.face ? null : own;
  };
  //: What you have on you that somebody buys: {kind, id, worth, condition, name, what, at}, dearest first.
  W.tradeables = function (p) {
    const out = (p.hotcars || []).map((c) => ({ kind: "cars", id: c.id, worth: c.value, condition: c.condition ?? 100, name: named(c.name), what: String(c.name).toLowerCase().replace(/^an? /, ""), at: c.at }));
    for (const th of this.thingBook?.().all.values() || []) if (th.hot && th.at.kind === "held" && th.at.holder === p.account && this.R.items[th.sku]) {
      out.push({ kind: "goods", id: th.id, worth: this.R.items[th.sku].price / this.R.money(1), condition: Math.round((th.condition?.integrity ?? 1) * 100), name: named(this.R.items[th.sku].name), what: th.sku, at: th.hot.at });
    }
    return out.sort((a, b) => b.worth - a.worth);
  };
  const wants = (T, face, q) => Boolean(T.want[face] && T.want[face].what === q.what);
  const makeOffer = (w, p, face, q) => {
    const T = tradeOf(p), had = T.offers[q.id], A = w.able?.(p);
    // (An offer stands while the thing is as it was, and until it is old.)
    if (had && had.face === face && w.now < had.until && q.condition >= had.condition - 6) return had;
    const o = { face, kind: q.kind, id: q.id, ...offerOf(w.R, { kind: q.kind, face, id: q.id, worth: q.worth, condition: q.condition, wanted: wants(T, face, q), trust: trustOf(p, face), ...(A ? { talk: A.fx.haggle, again: A.can.ask_again ? 1 : 0, longer: A.can.hold_out ? 1 : 0 } : {}) }), until: w.now + C(w).writing.offer_min * MIN };
    return (T.offers[q.id] = o);
  };
  const the = (w, p, { thing = null, car = null }) => w.tradeables(p).find((q) => (car ? q.kind === "cars" && q.id === car : q.kind === "goods" && (!thing || q.id === thing))) || fail("you have nothing here they want");
  const standing = (w, pid, fence, car) => {
    const p = w.player(pid), F = w.R.crime.fences;
    if (!place(w, fence)) fail("nobody here buys that");
    if (Number.isFinite(p.lon) && fenceAt(w.R, p, car ? F.car_reach_m : null)?.id !== fence) fail("go to where they are first");
    return [p, w.faceAt(pid, fence) || fail("nobody is here")];
  };

  // ---- in person ----------------------------------------------------------------------------------------
  W.cmd_fence_quote = function (pid, { fence, thing = null, car = null } = {}) {
    const [p, face] = standing(this, pid, fence, car), T = tradeOf(p), who = C(this).people[face], q = the(this, p, { thing, car });
    knownOf(p, face).met = this.now;
    if (who.buys !== q.kind) {
      const other = writerFor(this, q.kind);
      knownOf(p, other).told = this.now;
      return { face, does: "wrong_kind", other };
    }
    if (this.now < (T.passed[q.id] || 0)) return { face, does: "walk" };
    const d = T.deal?.id === q.id && T.deal.face === face ? T.deal : null, o = makeOffer(this, p, face, q);
    if (d && q.condition >= d.condition - 6) { o.units = d.units; o.raises = 0; return { face, does: "agreed", kind: q.kind, id: q.id, name: q.name, units: o.units }; }
    return { face, does: d || (q.kind === "cars" && q.condition < 70) ? "quote_damaged" : "quote", kind: q.kind, id: q.id, name: q.name, units: o.units };
  };
  W.cmd_fence_more = function (pid, { fence, thing = null, car = null } = {}) {
    const [p, face] = standing(this, pid, fence, car), T = tradeOf(p), q = the(this, p, { thing, car }), o = T.offers[q.id];
    if (!o || o.face !== face) fail("ask what they would give first");
    const does = askMore(this.R, o, q.kind);
    if (does === "walk") { delete T.offers[q.id]; T.passed[q.id] = this.now + C(this).writing.wait_min * MIN; if (T.deal?.id === q.id) T.deal = null; }
    return { face, does, kind: q.kind, id: q.id, name: q.name, units: o.units };
  };
  //: What was agreed for it, whole units, or null (then robbery.mjs pays by its own share).
  W.agreedFor = function (p, fence, id) { const o = p.trade?.offers[id]; return o && this.faceAt(p.id, fence) === o.face && this.now < o.until ? o.units : null; };
  const sell = W.cmd_fence_sell;
  W.cmd_fence_sell = function (pid, args = {}) {
    const p = this.player(pid), id = args.car || args.thing, face = this.faceAt(pid, args.fence), o = p.trade?.offers[id], out = sell.call(this, pid, args);
    if (!p.trade || !face) return out;
    const T = p.trade, k = knownOf(p, face), q = o ? o.kind : args.car ? "cars" : "goods";
    k.deals += 1; k.met = this.now; delete T.offers[id]; delete T.asked[id];
    if (T.deal?.id === id) T.deal = null;
    if (T.want[face] && C(this).people[face].buys === q) delete T.want[face];
    return { ...out, face, kind: q, units: o?.units ?? null };
  };
  W.cmd_heat = function (pid, { on = false } = {}) { const p = this.player(pid); if (on || p.trade) tradeOf(p).heat = on ? this.now : null; return {}; };
  //: A crash marks the car you took too: he looks it over.
  const collision = W.cmd_collision;
  W.cmd_collision = function (pid, args = {}) {
    const out = collision.call(this, pid, args), c = args.car && (this.player(pid).hotcars || []).find((q) => q.id === args.car);
    if (c) c.condition = vehicleDamage(this.R, c.condition ?? 100, Math.max(0, Math.min(45, Number(args.speed) || 0)) * (args.kind === "hit_vehicle" ? 1 : 0.35)).condition;
    return out;
  };

  // ---- by message -----------------------------------------------------------------------------------------
  const threadOf = (w, pid, face) => { const q = C(w).people[face]; return w.openThread(`npc:buyer:${pid}:${face}`, () => ({ tab: "npc", kind: q.writes, name: q.name, tag: q.tag, members: [pid], data: { face } })); };
  const say = (id, label, words) => ({ id, label, say: words, act: { cmd: "deal_answer", args: { say: id } } });
  const YES = say("yes", "Take deal", "Deal."), MORE = say("more", "Ask more", "You can do better than that."), NO = say("no", "Refuse", "Not for that.");
  const HAVE = say("find", "On it", "I'll find you one."), PASS = say("pass", "Not now", "Not now.");
  const waiting = (t, pid) => t.msgs.some((x) => x.choices && !x.expired && !(pid in x.answered));
  const close = (t) => { for (const x of t.msgs) if (x.choices) x.expired = true; };
  const slotsFor = (w, q, o) => ({ car: q.name, thing: q.name, price: inWords(w.R, o.units), state: stateOf(q.condition) });

  W.mail_deal_answer = function (pid, { say: word, thread }) {
    const p = this.player(pid), t = this.thread(thread), T = tradeOf(p), face = t?.data?.face, who = C(this).people[face] || fail("nobody to answer"), S = C(this).writing, ask = t.data.about;
    const reply = (event, slots = {}, choices = null) => this.npcSays(t, event, slots, null, choices, { asked: true });
    if (word === "find" || word === "pass") {
      if (word === "find") { T.want[face] = { what: ask.what, until: this.now + S.offer_min * MIN }; reply("wanted", { price: ask.price, thing: ask.name, car: ask.name }); } else reply("okay");
      return {};
    }
    const q = this.tradeables(p).find((x) => x.id === ask?.id), o = q && T.offers[q.id];
    if (!q || !o || this.now > o.until) fail("you have not got it any more");
    if (word === "no") { reply("okay"); return {}; }
    if (word === "more") {
      const does = askMore(this.R, o, q.kind);
      reply(does === "raise" ? "raise" : "hold", slotsFor(this, q, o), does === "raise" ? [YES, MORE, NO] : [YES, NO]);
      return {};
    }
    // Agreed: a place, a time, and what for. One thing at a time.
    const cars = q.kind === "cars", fence = cars ? C(this).meets[hash32(q.id, "meet", String(this.time.day)) % C(this).meets.length] : who.fence;
    const at = cars ? Math.ceil((this.now + S.ahead_min * MIN) / (15 * MIN)) * 15 * MIN : this.now, until = at + (cars ? S.wait_min : S.goods_wait_min) * MIN;
    T.deal = { face, kind: q.kind, id: q.id, name: q.name, units: o.units, condition: q.condition, fence, at, until, here: false, warned: false };
    o.until = Math.max(o.until, until);
    reply("place", { spot: place(this, fence).name, when: when(this, cars ? at : until), price: inWords(this.R, o.units) });
    return { deal: { fence, at, until } };
  };

  W.tradeStep = function () {
    // (Once a game minute is often enough for anybody's messages.)
    if (this.now - (this._tradeAt ?? -Infinity) < MIN) return;
    this._tradeAt = this.now;
    const S = C(this).writing;
    for (const p of this.players.values()) {
      const had = this.tradeables(p);
      if (!p.trade && !had.length) continue;
      const T = tradeOf(p), d = T.deal, pid = p.id;
      for (const k of ["passed", "sulk"]) for (const [id, t] of Object.entries(T[k])) if (this.now > t) delete T[k][id];
      for (const [id, o] of Object.entries(T.offers)) if (this.now > o.until || !had.some((q) => q.id === id)) delete T.offers[id];
      for (const [f, x] of Object.entries(T.want)) if (this.now > x.until) delete T.want[f];
      if (d) {
        const t = threadOf(this, pid, d.face);
        if (!had.some((q) => q.id === d.id)) { T.deal = null; this.npcSays(t, "lost", {}, null); }
        else if (this.now > d.until) { T.deal = null; const k = knownOf(p, d.face); k.missed += 1; T.sulk[d.face] = this.now + S.sulk_min * MIN; this.npcSays(t, "missed", {}, null); }
        else if (T.heat && d.kind === "cars" && this.now > d.at - 30 * MIN) { d.until = Math.max(d.until, this.now + 60 * MIN); if (!d.warned) { d.warned = true; this.npcSays(t, "heat", {}, null); } }
        else if (d.kind === "cars" && !d.here && this.now >= d.at) { d.here = true; this.npcSays(t, "here", { spot: place(this, d.fence).name }, null); }
        continue;
      }
      if (T.heat) continue;
      // One thing at a time from each: what they were asking about first, and nothing while it waits.
      for (const kind of ["cars", "goods"]) {
        const face = writerFor(this, kind), who = C(this).people[face], k = T.known[face];
        if (T.sulk[face]) continue;
        const t = this.thread(`npc:buyer:${pid}:${face}`);
        if (t && waiting(t, pid)) {
          const about = t.data.about;
          if (about?.id ? !T.offers[about.id] : this.now > (about?.until || 0)) close(t); else continue;
        }
        // (Nor when you are stood in front of them.)
        if (!this.mayWrite(pid, who.writes) || (Number.isFinite(p.lon) && fenceAt(this.R, p)?.id === who.fence)) continue;
        const q = had.find((x) => x.kind === kind && !T.asked[x.id] && !T.passed[x.id] && this.now - x.at > (k?.told || k?.deals ? 5 : S.word_min) * MIN);
        if (q) {
          const o = makeOffer(this, p, face, q), th = threadOf(this, pid, face);
          T.asked[q.id] = this.now; th.data.about = { id: q.id };
          for (const id of Object.keys(T.asked).slice(0, -30)) delete T.asked[id];
          this.npcSays(th, k?.met || k?.deals || th.msgs.length ? "quote" : "heard", slotsFor(this, q, o), null, [YES, MORE, NO]);
          break;
        }
        if (!k?.deals || T.want[face] || this.now - (k.wanted || k.met) < S.wants_every_days * DAY) continue;
        const list = C(this).wants[kind], what = list[Math.floor(rng("want", pid, face, this.time.day)() * list.length)], hi = this.R.crime.fences[kind];
        const car = kind === "cars" ? this.R.vehicles.models[what] : null, name = named(car ? car.name : this.R.items[what].name), worth = (car ? car.price * 0.6 : this.R.items[what].price) / this.R.money(1);
        const price = inWords(this.R, sumNear(this.R, kind, worth * (hi[0] + (hi[1] - hi[0]) * C(this).offer.wanted))), th = threadOf(this, pid, face);
        k.wanted = this.now; th.data.about = { what: car ? car.name.toLowerCase() : what, name, price, until: this.now + S.offer_min * MIN };
        this.npcSays(th, "want", { car: name, thing: name, price }, null, [HAVE, PASS]);
        break;
      }
    }
  };
  //: What you agreed to do, for the phone's list and its map: [{id, text, sub, lon, lat}].
  W.tradeTodo = function (pid) {
    const d = this.players.get(pid)?.trade?.deal, f = d && place(this, d.fence);
    return f ? [{ id: `deal:${d.id}`, text: `${d.kind === "cars" ? "Drive" : "Take"} ${d.name} to ${C(this).people[d.face].name.split(" ")[0]}`, sub: `${f.name[0].toUpperCase()}${f.name.slice(1)}, ${d.kind === "cars" ? `from ${when(this, d.at)}` : `before ${when(this, d.until)}`}. ${inWords(this.R, d.units)}`, lon: f.lon, lat: f.lat }] : [];
  };
  const step = W.step;
  W.step = function (...a) { const r = step.apply(this, a); this.tradeStep(); return r; };
}
