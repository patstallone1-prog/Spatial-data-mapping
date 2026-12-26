// Whoever is behind a counter, talked to (docs/179): the same few one-word hints as anyone in the
// street (talk-run.mjs has the same shape: begin, options, pick), their shop's own words for what is
// asked (npc-script.mjs clerkSay). The page draws the same words in its own box beside the menu
// (view.mjs drawClerk); the Unreal city's sidecar has them here (server/live/play-counter.mjs).
//
// ``kind``: clerk.mjs CLERK_KINDS; ``met``: they have greeted you already. No page, no clock. Pure
// (tests/live_counter.test.mjs).
import { clerkSay } from "./npc-script.mjs";

export class CounterTalk {
  constructor({ who, kind, ctx = {}, met = false }) { Object.assign(this, { who, kind, ctx, met, over: false, turn: 0, recent: [...(ctx.recent || [])] }); }
  line(moment) {
    const l = clerkSay(this.kind, moment, { person: this.who, seed: this.ctx.seed ?? 0, turn: this.turn, recent: this.recent, hour: this.ctx.hour });
    if (l?.id) { this.recent.push(l.id); this.turn += 1; }
    return l;
  }
  begin() { this.over = false; return this.line(this.met ? "chat" : "greet"); }
  options() { return this.over ? [] : [{ id: "how", word: "How" }, { id: "chat", word: "Chat" }, { id: "go", word: "Bye" }]; }
  pick(id) {
    if (!this.options().some((o) => o.id === id)) return null;
    if (id === "go") this.over = true;
    return { said: null, line: this.line(id === "go" ? "bye" : id), ends: this.over };
  }
  decided() { return null; }
}
