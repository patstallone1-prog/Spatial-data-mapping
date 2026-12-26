// Whoever is behind a counter, talked to (docs/179): up to six choices, as with anyone in the street
// (talk-run.mjs has the same shape: begin, options, pick), politest first, their shop's own words for what is
// asked (npc-script.mjs clerkSay). The page draws them in its box beside the menu (view.mjs drawClerk); the
// Unreal city's sidecar has them here (server/live/play-counter.mjs).
//
// ``kind``: clerk.mjs CLERK_KINDS; ``met``: they have greeted you already; ``can(deed)``: whether it can really
// be done here: "checkout" (there is something to pay for), "menu" or "browse", "rob" (a weapon in your hand,
// at the till), "attack". No page, no clock. Pure (tests/live_counter.test.mjs).
import { MOST, answerChoice, byTone, choicesFor, clerkSay } from "./npc-script.mjs";
import { falloutOf } from "./talk-run.mjs";

const WORDS = { how: "how", counter_chat: "chat", complain: "complain" };
export class CounterTalk {
  constructor({ who, kind, ctx = {}, met = false, can = () => false }) { Object.assign(this, { who, kind, ctx, met, can, over: false, turn: 0, heat: 0, offers: null, recent: [...(ctx.recent || [])] }); }
  context() { return { person: this.who, seed: this.ctx.seed ?? 0, turn: this.turn, recent: this.recent, hour: this.ctx.hour, slots: this.ctx.slots, link: this.ctx.link, place: this.ctx.place }; }
  heard(l) { if (l?.id) { this.recent.push(l.id); if (this.recent.length > 4000) this.recent.shift(); } return l || null; }
  line(moment) { const l = this.heard(clerkSay(this.kind, moment, this.context())); this.turn += 1; return l; }
  begin() { this.over = false; return this.line(this.met ? "chat" : "greet"); }
  options() {
    if (this.over) return [];
    const key = `${this.turn}|${this.heat}`;
    if (this.offers?.key !== key) this.offers = { key, all: choicesFor("counter", this.who, this.context(), { can: () => true, flags: { heat: this.heat > 0 } }) };
    return byTone(this.offers.all.filter((o) => !o.does || WORDS[o.does] || ["go", "insult"].includes(o.does) || this.can(o.does)).slice(0, MOST));
  }
  pick(id) {
    const o = this.options().find((q) => q.id === id);
    if (!o) return null;
    const said = this.heard(o.said), fallout = falloutOf(o.does, this.who, "counter");
    if (o.tone >= 3 && o.does !== "go") this.heat += 1; else if (o.tone === 1) this.heat = 0;
    if (o.does === "go") { this.over = true; return { said, line: this.line("bye"), ends: true }; }
    if (WORDS[o.does]) return { said, line: this.line(WORDS[o.does]), ends: false };
    const line = this.heard(answerChoice("counter", id, o.said, this.who, this.context())); this.turn += 1;
    if (fallout === "call" || ["attack", "rob"].includes(o.does)) this.over = true;
    return { said, line, ends: this.over, ...(o.does && !fallout ? { deed: o.does } : {}), ...(fallout ? { fallout: { does: fallout, kind: o.does } } : {}) };
  }
  decided() { return null; }
}
