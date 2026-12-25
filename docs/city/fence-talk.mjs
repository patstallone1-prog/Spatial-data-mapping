// Talking to one of the known faces (docs/176): the same few one-word hints as anyone in the street
// (talk-run.mjs has the same shape: begin, options, pick, decided), but what they answer is what the
// world has decided (contacts.mjs), and what they do is done as they say it: the money is in your hand
// on the word "here" (a line's ``beat``, npc-script.mjs beatAt).
//
// ``who``: {id, name, sex, age, tone, voice, face, met}; ``goods()``: what you have that somebody buys
// (contacts.mjs tradeables); ``kind``: "cars" | "goods", what is being sold here now; ``paid(r)``: does
// the deed. No page, no clock. Pure (tests/city_fence_talk.test.mjs).
import { amountSay, serviceSay } from "./npc-script.mjs";

//: What each command's answer is called when asked for by a pick (talk-bar.mjs ``askFavour``).
export const DEALS = new Set(["fence_quote", "fence_more", "fence_sell"]);

export class FaceTalk {
  constructor({ who, ctx = {}, goods = () => [], show = String, paid = () => {} }) {
    Object.assign(this, { who, ctx, goods, show, paid, offer: null, over: false, busy: false, turn: 0, log: [], recent: [...(ctx.recent || [])] });
  }
  line(role, moment) {
    const l = serviceSay(role, moment, { person: role === "you" ? { id: "!you" } : this.who, seed: this.ctx.seed ?? 0, turn: this.turn, recent: this.recent, hour: this.ctx.hour });
    if (l?.id) this.recent.push(l.id);
    return l;
  }
  hear(l) { this.turn += 1; if (l) this.log.push({ from: "npc", id: l.id, text: l.text }); return l; }
  //: They speak first; asked to sell at once (``topic`` "sell"), it is you who do: {open}.
  begin(topic = null) {
    this.over = false; this.offer = null;
    if (topic === "sell") return { open: "sell" };
    return this.hear(this.line(this.who.face, this.who.met ? "greet" : "greet_new"));
  }
  options() {
    if (this.over || this.busy) return [];
    const you = (id, word, moment) => ({ id, word, say: moment });
    if (this.offer) return [you("deal", "Deal", "deal"), ...(this.offer.done ? [] : [you("more", "More", "more")]), you("no", "No", "no")];
    return [...(this.goods().length ? [you("sell", "Sell", "sell")] : []), you("who", "Buying", "who"), you("go", "Bye", "bye")];
  }
  pick(id) {
    const opt = this.options().find((o) => o.id === id);
    if (!opt) return null;
    const q = this.goods()[0], said = this.line("you", id === "sell" && q?.kind === "cars" ? "sell_car" : opt.say);
    this.log.push({ from: "me", id: said?.id || null, text: said?.text || opt.word });
    const ask = (kind) => { this.busy = true; return { said, line: null, ends: false, favour: { kind, offer: 0, thing: this.offer || q } }; };
    switch (id) {
      case "sell": return ask("fence_quote");
      case "more": return ask("fence_more");
      case "deal": return ask("fence_sell");
      case "no": this.offer = null; return { said, line: this.hear(this.line(this.who.face, "no")), ends: false };
      case "who": return { said, line: this.hear(this.line(this.who.face, "who")), ends: false };
      default: this.over = true; return { said, line: this.hear(this.line(this.who.face, "bye")), ends: true };
    }
  }
  //: A line with the sum they name after it, said and shown as one.
  priced(moment, r) {
    const l = this.line(this.who.face, moment), sum = amountSay(r.kind, r.units, this.show(r.units));
    return l && { ...l, text: `${l.text} ${this.show(r.units)}.`, then: sum };
  }
  //: What the world decided of it: their line, with the deed that goes with it.
  decided(kind, r) {
    this.busy = false;
    if (!r?.ok) { this.offer = null; return this.hear({ id: null, text: r?.error || "Not right now.", textOnly: true }); }
    if (kind === "fence_sell") { this.offer = null; const l = this.line(this.who.face, "pay"); return this.hear(l ? { ...l, deed: () => this.paid(r) } : l); }
    switch (r.does) {
      case "quote": case "quote_damaged": this.offer = { ...r }; return this.hear(this.priced(this.has(r.does) ? r.does : "quote", r));
      case "agreed": this.offer = { ...r, done: true }; return this.hear(this.priced(this.has("agreed") ? "agreed" : "quote", r));
      case "raise": this.offer = { ...this.offer, ...r }; return this.hear(this.priced("raise", r));
      case "hold": this.offer = { ...this.offer, ...r }; return this.hear(this.line(this.who.face, "hold"));
      case "wrong_kind": this.offer = null; return this.hear(this.line(this.who.face, "wrong_kind"));
      default: this.offer = null; this.over = true; return this.hear(this.line(this.who.face, "walk"));
    }
  }
  //: Whether there are words of theirs for it (serviceSay gives null when there are none).
  has(moment) { return Boolean(serviceSay(this.who.face, moment, { person: this.who })); }
}
