// A shift on the kitchen line, played with one press at a time: what is to be done for each dish of a ticket, in order, and what
// becomes of it. The rules are kitchen.mjs's (every press is one of its commands: kitchen_take, kitchen_prepare, kitchen_bin,
// kitchen_serve); this keeps what lies on the counter, on the stations and on the plates between them. Unreal plays it
// (server/live/play-kitchen.mjs); the web page's own, freer kitchen (kitchen-panel.mjs) shares the pieces at the top.
//
//   partsOf(R, target)   a dish as the few things you do for it: what is chopped together, mixed together, or goes on as it is
//   new KitchenLine({R, place, send, now, real})   open(), refresh(), press(ticket, n), bin(ticket, n), serve(ticket), told()
//
// Pure (tests/city_kitchen_line.test.mjs).
import { appliance } from "./kitchen-appliances.mjs";
import { chain, displayAmount, doneness, donenessWord, ingredient, kitchenStations, part, recipeOf, targetOf } from "./kitchen.mjs";

// ---- shared with the page's kitchen ------------------------------------------------------------------

//: What the dishes asked for (``targets``, kitchen.mjs targetOf) do next to one of ``items`` ({ing, chain}), if ``spec`` (a station) does it.
export function nextProc(targets, items, spec) {
  for (const it of items) for (const target of targets) for (const c of target?.build || []) {
    if (c.ing !== it.ing) continue;
    const next = chain(c.p)[it.chain.length];
    if (next && spec.does.includes(next)) return next;
  }
  return null;
}
//: What lies on a plate as the world scores it ({ing, qty, p, q, ratios, ratio, lot, shape}): bottom first, like ones next to each other as one.
export function plateParts(items) {
  const out = [];
  for (const it of items) {
    const p = it.chain.join(">") || "-", last = out.at(-1);
    if (last && last.lot === it.lot && last.ing === it.ing && last.p === p && last.shape === it.shape && last.ratios.every((r, i) => r === it.ratios[i])) last.qty += it.qty;
    else out.push({ ...(it.lot ? { lot: it.lot } : {}), ing: it.ing, qty: it.qty, p, q: it.q, ...(it.shape ? { shape: it.shape } : {}), ratios: [...it.ratios], ratio: it.ratio });
  }
  return out;
}

// ---- a dish as the things you do ------------------------------------------------------------------------

const isSpice = (R, c) => ingredient(R, c.ing)?.role === "spice";
//: [{comps, chain, names}] in the order they go on the plate. Of a dish built in order only neighbours go together; of any other, all that
//: is done the same way. Salt and the like, put on as they are, go with what they are put on.
export function partsOf(R, target) {
  const out = [];
  for (const raw of target?.build || []) {
    const c = part(raw), steps = chain(c.p), last = out.at(-1);
    if (!steps.length && isSpice(R, c) && last) { last.comps.push(c); continue; }
    const same = (q) => q.p === c.p && Boolean(q.side) === Boolean(c.side) && !q.comps.some((o) => o.ing === c.ing);
    const into = target.ordered ? (last && same(last) ? last : null) : out.find(same);
    if (into) { into.comps.push(c); continue; }
    out.push({ p: c.p, side: c.side, chain: steps, comps: [c] });
  }
  return out.map((q) => ({ ...q, names: q.comps.filter((c) => !isSpice(R, c) || q.comps.length === 1).map((c) => ingredient(R, c.ing).name), sig: JSON.stringify(q.comps.map((c) => [c.ing, c.qty, c.p, c.shape || 0])) }));
}
//: "Lettuce, tomato" (the first three of more).
export const namesOf = (def) => { const [a, ...rest] = def.names, low = rest.map((n) => n.toLowerCase()); return low.length > 2 ? `${[a, ...low.slice(0, 2)].join(", ")} and more` : [a, ...low].join(", "); };
//: How it is going: under, right, over or burnt (kitchen.mjs doneness).
export function stageOf(R, ratio) { const D = R.kitchen.doneness; return ratio < D.right[0] ? "cooking" : ratio <= D.right[1] ? "done" : ratio < D.burnt_above ? "burning" : "burnt"; }

const capital = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());
//: What was asked for and is not in the build: "No tomato", "Extra cheese".
export const askWords = (R, line) => (line.mods || []).map((m) => (m.no ? `No ${ingredient(R, m.no)?.name.toLowerCase()}` : `Extra ${ingredient(R, m.extra)?.name.toLowerCase()}`));
//: So many spare things lie about at most: the oldest goes in the bin. A result is shown so long (ms).
const SPARE_MOST = 6, TOLD_MS = 7000;

export class KitchenLine {
  //: ``send(command, args)`` → what the world answered ({ok, error, ...}); ``now()`` real ms; ``real(gameMs)`` the world's clock in real ms.
  constructor({ R, place, send, now = () => Date.now(), real = (ms) => ms }) {
    Object.assign(this, { R, place, send, now, real, k: null, parts: [], chosen: null, plated: 0, made: 0, results: [], said: null, tips: 0, served: 0, walked: 0, offset: 0, defs: new Map(), queue: Promise.resolve() });
  }
  //: One thing at a time, in the order they were pressed.
  turn(fn) { const r = this.queue.then(fn, fn); this.queue = r.then(() => {}, () => {}); return r; }
  say(text) { this.said = text ? { n: (this.said?.n || 0) + 1, text: capital(text), at: this.now() } : null; }

  async open() {
    const r = await this.send("kitchen_open", { place: this.place }); if (!r.ok) return r;
    this.take(r.kitchen);
    // (Everything that has to be hot is hot as you come to it: the page has dials, here the line is kept ready.)
    for (const s of this.k.stations) if (s.id !== "board" && !this.k.appliances?.[s.id] && appliance(s.id, null, 0).thermal) {
      const d = await this.send("kitchen_prepare", { place: this.place, action: "dial", station: s.id, level: "medium" }); if (d.ok) (this.k.appliances ||= {})[s.id] = d.setting;
    }
    return { ok: true };
  }
  async refresh() { const r = await this.send("kitchen_state", { place: this.place }); if (r.ok) this.take(r.kitchen); return r; }

  //: The world's word of it. A customer who left leaves what was made for them: it is there for the next who wants the same.
  take(k) {
    const had = this.k; this.k = k; this.offset = k.applianceNow - this.now();
    for (const t of had?.tickets || []) if (!k.tickets.some((q) => q.id === t.id) && !this.gone?.has(t.id)) { this.walked += 1; this.say(`${t.who.split(" ")[0]} gave up waiting`); }
    for (const q of this.parts) if (q.for && !k.tickets.some((t) => t.id === q.for.ticket)) { q.for = null; q.plate = null; }
    for (const id of this.defs.keys()) if (!k.tickets.some((t) => t.id === id)) this.defs.delete(id);
    for (const t of k.tickets) this.stepsOf(t).forEach((s) => { if (!this.partOf(t.id, s.n)) { const q = this.parts.find((o) => !o.for && o.def.sig === s.def.sig); if (q) { q.for = { ticket: t.id, n: s.n }; q.plate = null; } } });
    if (!k.tickets.some((t) => t.id === this.chosen)) this.chosen = this.soonest()?.id || null;
  }
  soonest() { return [...(this.k?.tickets || [])].sort((a, b) => a.due - b.due)[0] || null; }
  ticket(id = this.chosen) { return this.k?.tickets.find((t) => t.id === id) || null; }
  //: Everything to do for a ticket, numbered through its dishes from 1: [{n, dish (its line), def}].
  stepsOf(t) {
    let list = this.defs.get(t.id); if (list) return list;
    list = []; t.lines.forEach((line, dish) => { for (const def of partsOf(this.R, targetOf(this.R, line, this.k.house_menu))) list.push({ n: list.length + 1, dish, def }); });
    this.defs.set(t.id, list); return list;
  }
  partOf(ticket, n) { return this.parts.find((q) => q.for?.ticket === ticket && q.for.n === n) || null; }
  choose(id) { const t = id === "next" ? this.k.tickets[(this.k.tickets.findIndex((q) => q.id === this.chosen) + 1) % Math.max(1, this.k.tickets.length)] : this.ticket(id); if (!t) return { ok: false, error: "that order is gone" }; this.chosen = t.id; return { ok: true }; }

  // ---- the stations ----------------------------------------------------------------------------------------
  stations() { return kitchenStations(this.R, { kind: this.k.kind, extra_stations: this.k.stations.map((s) => s.id) }); }
  on(station) { return this.parts.filter((q) => q.on?.station === station); }
  //: Where ``proc`` is done and there is room: {id, slot}, or {full: name}, or null where nothing here does it.
  free(proc) {
    const can = this.stations().filter((s) => s.does.includes(proc)); if (!can.length) return null;
    for (const s of can) { const taken = new Set(this.on(s.id).map((q) => q.on.slot)), most = s.batch ? Math.min(s.slots, 2) : s.slots; for (let i = 0; i < most; i += 1) if (!taken.has(i)) return { id: s.id, slot: i, name: s.name }; }
    return { full: can[0].name };
  }
  //: How far a thing on a station is: 1 is its time.
  ratio(q, at = this.now() + this.offset) {
    const o = q.on; if (!o) return 0; if (o.proc === "chop") return Math.min(1, o.taps / this.R.kitchen.processes.chop.taps);
    if (o.startDose === null || o.startDose === undefined) return Math.max(0, (at - o.at) / 1000 / o.secs);
    return Math.max(0, (appliance(o.station, o.setting, at).dose - o.startDose) / o.secs);
  }

  // ---- what you press ---------------------------------------------------------------------------------------
  //: The next thing for step ``n`` of a ticket: on to its station, cut, off it again, or on to the plate.
  press(n, id = this.chosen) { return this.turn(() => this.doPress(id, Number(n))); }
  async doPress(id, n) {
    const t = this.ticket(id), s = t && this.stepsOf(t).find((q) => q.n === n); if (!s) return this.no("there is nothing like that to do");
    let q = this.partOf(t.id, n);
    if (q?.plate) return this.no(`${namesOf(s.def)}: on the plate already`);
    if (q?.on) return this.off(q);
    if (!q) {
      if (s.def.chain.length) { const at = this.free(s.def.chain[0]); if (!at || at.full) return this.no(at ? `the ${at.full.toLowerCase()} is full` : "there is nothing here to do that with"); }
      const items = {}; for (const c of s.def.comps) items[c.ing] = (items[c.ing] || 0) + c.qty;
      const r = await this.send("kitchen_take", { place: this.place, items }); if (!r.ok) return this.no(r.error);
      q = { id: (this.made += 1), def: s.def, for: { ticket: t.id, n }, at: 0, on: null, plate: null, comps: s.def.comps.map((c) => ({ ing: c.ing, qty: c.qty, chain: [], ratios: [], q: 1, ...(c.shape ? { want: c.shape } : {}) })) };
      this.parts.push(q); this.take(r.kitchen);
    }
    if (q.at < s.def.chain.length) return this.start(q);
    return this.toPlate(q);
  }
  //: Only what is chopped, cooked or mixed of it goes to the station: salt for the plate stays by.
  worked(q) { return q.comps.filter((c, i) => chain(q.def.comps[i].p).length); }
  async start(q) {
    const proc = q.def.chain[q.at], at = this.free(proc); if (!at || at.full) return this.no(at ? `the ${at.full.toLowerCase()} is full` : "there is nothing here to do that with");
    const comps = this.worked(q);
    if (proc === "bake" && comps.some((c) => c.want && !c.shape)) for (const c of comps) if (c.want && !c.shape) {
      const r = await this.send("kitchen_prepare", { place: this.place, action: "shape", parts: [lot(c)], shape: c.want }); if (r.ok) { c.lot = r.parts[0].lot; c.shape = c.want; }
    }
    const r = await this.send("kitchen_prepare", { place: this.place, action: "start", station: at.id, proc, parts: comps.map(lot) }); if (!r.ok) return this.no(r.error);
    if (r.setting) (this.k.appliances ||= {})[at.id] = r.setting;
    this.offset = r.now - this.now();
    q.on = { station: at.id, slot: at.slot, proc, job: r.job, taps: 0, secs: r.secs, startDose: at.id === "board" ? null : r.startDose, setting: r.setting || null, at: r.now };
    if (proc === "chop") return this.tap(q);
    return { ok: true, did: "start", proc };
  }
  async tap(q) {
    const r = await this.send("kitchen_prepare", { place: this.place, action: "tap", job: q.on.job }); if (!r.ok) return /previous cut/.test(r.error || "") ? { ok: true, did: "chop" } : this.no(r.error);
    q.on.taps = r.taps; if (r.taps >= this.R.kitchen.processes.chop.taps) return this.finish(q);
    return { ok: true, did: "chop", taps: r.taps };
  }
  async off(q) {
    if (q.on.proc === "chop") return this.tap(q);
    const k = this.ratio(q); if (k < 1 && ["cool", "chill"].includes(q.on.proc)) return this.no(`still ${q.on.proc === "cool" ? "cooling" : "chilling"}`);
    return this.finish(q);
  }
  async finish(q) {
    const o = q.on, r = await this.send("kitchen_prepare", { place: this.place, action: "finish", job: o.job }); if (!r.ok) return this.no(r.error);
    this.worked(q).forEach((c, i) => { const p = r.parts[i]; Object.assign(c, { lot: p.lot, chain: chain(p.p), ratios: p.ratios, q: p.q, ratio: p.ratio }); });
    q.on = null; q.at += 1; const heat = this.R.kitchen.heat.includes(o.proc);
    const word = heat ? donenessWord(doneness(this.R, r.ratio, this.R.kitchen.processes[o.proc].quality_cap ? null : o.proc), r.ratio) : null; if (word) { q.word = word; this.say(`${namesOf(q.def)}: ${word}`); }
    // (Of a dish built in no order the last step puts it on the plate as well.)
    if (q.at >= q.def.chain.length && q.for) { const t = this.ticket(q.for.ticket), line = t?.lines[this.stepsOf(t)[q.for.n - 1].dish]; if (line && !recipeOf(this.R, line.dish, this.k.house_menu)?.ordered && word !== "burnt" && word !== "raw") this.toPlate(q); }
    return { ok: true, did: "off", proc: o.proc, word, ratio: r.ratio };
  }
  toPlate(q) { q.plate = (this.plated += 1); return { ok: true, did: "plate" }; }
  //: Thrown away, to be made again.
  bin(n, id = this.chosen) { return this.turn(async () => { const q = this.partOf(id, Number(n)); return q ? this.away(q) : this.no("there is nothing of that yet"); }); }
  async away(q) {
    if (q.on) { const r = await this.off(q); if (!r.ok) return r; if (q.on) return this.no("finish chopping first"); }
    const r = await this.send("kitchen_bin", { place: this.place, parts: q.comps.map(lot), why: q.word || "made again" }); if (!r.ok) return this.no(r.error);
    this.parts = this.parts.filter((o) => o !== q); this.take(r.kitchen); return { ok: true, did: "bin", cost: r.cost };
  }
  //: A thing pressed where it is (by its number): off its station, on to the plate; what nobody wants any more, in the bin.
  touch(id) { return this.turn(async () => { const q = this.parts.find((o) => o.id === Number(id)); if (!q) return this.no("that is gone"); if (q.for) return this.doPress(q.for.ticket, q.for.n); return q.on ? this.off(q) : this.away(q); }); }
  //: What a customer who left had on the fire does not burn there for ever.
  tidy() { const q = this.parts.find((o) => !o.for && o.on && (o.on.proc === "chop" ? false : this.ratio(o) > (this.R.kitchen.heat.includes(o.on.proc) ? this.R.kitchen.doneness.burnt_above : 1))); return q ? this.turn(() => (this.parts.includes(q) && !q.for ? this.away(q) : null)) : null; }
  //: What lies on the plate of a ticket's dish, in the order it was put there.
  plate(t, dish) { const steps = this.stepsOf(t); return this.parts.filter((q) => q.for?.ticket === t.id && q.plate && steps[q.for.n - 1].dish === dish).sort((a, b) => a.plate - b.plate); }
  ready(t) { const steps = this.stepsOf(t); return { can: t.lines.every((_, i) => this.plate(t, i).length), all: steps.every((s) => this.partOf(t.id, s.n)?.plate) }; }
  serve(id = this.chosen) {
    return this.turn(async () => {
      const t = this.ticket(id); if (!t) return this.no("that order is gone"); if (!this.ready(t).can) return this.no(t.lines.length > 1 ? "every dish needs something on its plate" : "there is nothing on the plate yet");
      const plates = t.lines.map((_, i) => plateParts(this.plate(t, i).flatMap((q) => q.comps))), r = await this.send("kitchen_serve", { place: this.place, ticket: t.id, plates, extras: [] });
      if (!r.ok) { await this.refresh(); return this.no(r.error); }
      (this.gone ||= new Set()).add(t.id); this.parts = this.parts.filter((q) => !(q.for?.ticket === t.id && q.plate)); this.tips += r.tip; this.served += 1;
      this.results.unshift({ n: this.served, who: t.who, score: r.score, tip: r.tip, price: r.price, notes: [...new Set(r.scores.flatMap((s) => s.notes))].slice(0, 2).map(capital), review: r.review || null, paid: Boolean(t.paid), at: this.now() }); this.results.length = Math.min(3, this.results.length);
      this.take(r.kitchen); const spare = this.parts.filter((q) => !q.for && !q.on); if (spare.length > SPARE_MOST) await this.away(spare[0]);
      return { ok: true, did: "serve", score: r.score, tip: r.tip, review: r.review || null };
    });
  }
  no(error) { this.say(error); return { ok: false, error }; }

  // ---- what is shown -----------------------------------------------------------------------------------------
  //: One step as it stands: {n, dish, name, state, word (what a press does), ways: [[word, done]], k, rate, ...}.
  //: States: todo, chop, cooking, done, burning, burnt, next (off, and not finished), ready, plate.
  step(t, s) {
    const R = this.R, P = R.kitchen.processes, q = this.partOf(t.id, s.n), C = s.def.chain, out = { n: s.n, dish: s.dish, ...(s.def.side ? { side: true } : {}), name: namesOf(s.def), ways: C.map((p, i) => [P[p].name, Boolean(q && q.at > i)]) };
    const amount = s.def.comps.length === 1 && s.def.comps[0].qty !== 1 ? displayAmount(R, s.def.comps[0].ing, s.def.comps[0].qty) : null; if (amount) out.amount = amount;
    if (!q) return { ...out, state: "todo", word: C.length ? P[C[0]].name : "Put it on" };
    if (q.plate) return { ...out, state: "plate", word: "On the plate", ...(q.word && q.word !== "just right" ? { came: q.word } : {}) };
    if (q.on?.proc === "chop") return { ...out, state: "chop", word: `Chop ${q.on.taps} of ${P.chop.taps}`, k: this.ratio(q) };
    if (q.on) { const k = this.ratio(q), heat = R.kitchen.heat.includes(q.on.proc), state = heat ? stageOf(R, k) : k < 1 ? "cooking" : "done"; return { ...out, state, word: state === "cooking" ? `${ING_WORD[q.on.proc] || P[q.on.proc].name}` : "Take it off", k, heat }; }
    if (q.at < C.length) return { ...out, state: "next", word: P[C[q.at]].name, ...(q.word ? { came: q.word } : {}) };
    return { ...out, state: "ready", word: "Put it on", ...(q.word ? { came: q.word } : {}) };
  }
  left(t) { const at = this.now() + this.offset, due = this.real(t.due), from = this.real(t.at); return { secs: Math.max(0, (due - at) / 1000), share: Math.max(0, Math.min(1, (due - at) / Math.max(1, due - from))), late: (at - from) / 1000 > t.target_s }; }
  told() {
    const R = this.R, k = this.k, now = this.now(); if (!k) return null; const t = this.ticket(), at = now + this.offset, dishName = (d) => recipeOf(R, d, k.house_menu)?.name || d;
    const rate = (q) => (q.on && q.on.proc !== "chop" ? Math.max(0, this.ratio(q, at + 1000) - this.ratio(q, at)) : 0);
    return {
      kind: k.kind, name: k.name, busy: k.busy > 0.04, rating: k.rating, tips: this.tips, served: this.served, walked: this.walked,
      tickets: k.tickets.map((q) => ({ id: q.id, who: q.who, dishes: q.lines.map((l) => ({ name: dishName(l.dish), asks: askWords(R, l) })), ...this.left(q), chosen: q.id === this.chosen })),
      order: t ? { id: t.id, who: t.who, dishes: t.lines.map((l, i) => ({ id: l.dish, name: dishName(l.dish), asks: askWords(R, l), ordered: Boolean(recipeOf(R, l.dish, k.house_menu)?.ordered), vessel: recipeOf(R, l.dish, k.house_menu)?.vessel || "plate" })), steps: this.stepsOf(t).map((s) => this.step(t, s)), ...this.ready(t) } : null,
      // What is where: on a station ({station, slot}), on the plate of a dish of the chosen ticket ({dish, up}), or lying by.
      things: this.parts.map((q) => { const where = q.on ? { station: q.on.station, slot: q.on.slot, proc: q.on.proc, k: this.ratio(q), rate: rate(q), heat: R.kitchen.heat.includes(q.on.proc), ...(q.on.proc === "chop" ? { taps: q.on.taps } : {}) } : q.plate ? { plate: this.stepsOf(this.ticket(q.for.ticket))[q.for.n - 1].dish, up: q.plate } : { by: true };
        return { id: q.id, ticket: q.for?.ticket || null, n: q.for?.n || 0, ings: q.comps.map((c) => c.ing), chain: [...q.comps[0].chain], word: q.word || null, ...(q.def.side ? { side: true } : {}), ...where }; }),
      result: this.results[0] && now - this.results[0].at < TOLD_MS ? this.results[0] : null, said: this.said && now - this.said.at < 3500 ? { n: this.said.n, text: this.said.text } : null,
    };
  }
}
const lot = (c) => ({ ing: c.ing, qty: c.qty, ...(c.lot ? { lot: c.lot } : {}) });
const ING_WORD = { grill: "Grilling", fry: "Frying", boil: "Boiling", saute: "Frying", bake: "Baking", micro: "Heating", toast: "Toasting", steam: "Steaming", wok: "Frying", brew: "Brewing", pour: "Pouring", blend: "Blending", mix: "Mixing", cool: "Cooling", chill: "Chilling" };
