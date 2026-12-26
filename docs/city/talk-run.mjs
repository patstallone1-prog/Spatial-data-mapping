// A conversation with one of the city's people, picked and not typed (docs/163): the player has a
// few one-word hints, their character says a whole line, the other answers from the people's script
// (npc-script.mjs). No model is asked, on any path. Pure (tests/city_talk_run.test.mjs).
//
// When what they were talking of runs out there is still "Chat" (something else), "Favour" (asking a
// hand: what they do is the world's decision, npc-favours.mjs) and a way to go.
import { FAVOURS, favourLine } from "./npc-favours.mjs";
import { answerTalk, openTalk, phoneCall, react, reactKinds, serviceSay } from "./npc-script.mjs";

//: Asking a hand: the hint's word and what your character says.
export const ASKS = [["carry", "Carry", "Grab the other end of this."], ["wait", "Wait", "Stay here a minute. Don't wander off."], ["make_way", "Aside", "Coming through. Move over."],
  ["come", "Come", "Come with me. It'll take a minute."], ["ride", "Ride", "Give me a ride."], ["move_house", "Move", "I'm moving a couch. You've got arms."]];
//: How someone in a role speaks first, where the part has its own words: [who, what].
const FIRST = { banker: ["banker", "greet"], doctor: ["doctor", "exam"], reception: ["reception", "checkin"], police: ["police", "stop"], clerk: ["clerk", "window"] };

export class Conversation {
  //: ``who``: {id, name, sex, age, tone, role, job, mood, standing}; ``ctx``: {weather, hour, seed,
  //: recent: [line ids]}; ``favours``: hands can be asked for here; ``call``: a telephone call's kind.
  constructor({ who, ctx = {}, favours = false, call = null, opening = null }) {
    Object.assign(this, { who, ctx, favours, call, log: [], talk: null, turn: 0, menu: null, terms: null, over: false, busy: false, recent: [...(ctx.recent || [])] });
    if (opening) this.hear({ id: null, text: opening });
  }
  context(more = {}) { return { person: this.who, weather: this.ctx.weather, hour: this.ctx.hour, seed: this.ctx.seed ?? 0, turn: this.turn, recent: this.recent, slots: this.ctx.slots, ...more }; }
  hear(line) { this.log.push({ from: "npc", id: line.id, text: line.text, textOnly: Boolean(line.textOnly) }); if (line.id) this.recent.push(line.id); this.trim(); return line; }
  say(line) { this.log.push({ from: "me", id: line.id || null, text: line.text }); if (line.id) this.recent.push(line.id); this.trim(); return line; }
  trim() { if (this.log.length > 40) this.log.splice(0, this.log.length - 40); if (this.recent.length > 4000) this.recent.splice(0, this.recent.length - 4000); }
  //: They speak: what is on their mind (``topic``: "bumped", "again", ...), or their part's first words.
  begin(topic = null) {
    this.turn += 1; this.menu = null; this.over = false;
    const own = !topic && this.turn === 1 && FIRST[this.who.role];
    if (own) { const line = serviceSay(own[0], own[1], this.context()); if (line) { this.talk = null; return this.hear(line); } }
    // (Someone who knows you says so first: then there is Chat, a favour, or Bye.)
    const knows = !topic && !this.call && this.turn === 1 && { friend: "known_friend", "familiar face": "known_cool" }[this.who.standing];
    if (knows && reactKinds().includes(knows)) { this.talk = null; return this.hear(react(knows, this.who, this.context())); }
    this.talk = this.call ? phoneCall(this.call, this.context()) : openTalk(this.context({ topic: topic || undefined }));
    return this.talk ? this.hear(this.talk.line) : null;
  }
  //: What you can say now: [{id, word, say}], one word each.
  options() {
    if (this.over || this.busy) return [];
    if (this.menu === "help") return [...ASKS.map(([kind, word, say]) => ({ id: `ask:${kind}`, word, say })), { id: "back", word: "Back", say: "" }];
    if (this.terms) return [{ id: "pay", word: "Pay", say: `${this.terms.label}. Take it or leave it.` }, { id: "nevermind", word: "Forget", say: "Forget it. I'll do it myself." }];
    const out = (this.talk && !this.talk.ends ? this.talk.hints : []).slice(0, 4);
    if (this.call) return out;
    if (!out.length) out.push({ id: "chat", word: "Chat", say: "" });
    if (this.favours) out.push({ id: "help", word: "Favour", say: "" });
    if (!out.some((o) => /^(leave|bye|later)$/i.test(o.word) || o.id === "leave")) out.push({ id: "go", word: "Bye", say: "I'm done. Later." });
    return out;
  }
  //: One picked. Returns {said, line, ends, favour}: your line, theirs (null: none yet), whether it
  //: is over, and a hand asked for ({kind, offer}) that the world decides: then ``decided``.
  pick(id) {
    const opt = this.options().find((o) => o.id === id);
    if (!opt) return null;
    if (id === "help") { this.menu = "help"; return { said: null, line: null, ends: false }; }
    if (id === "back") { this.menu = null; return { said: null, line: null, ends: false }; }
    if (id === "chat") return { said: null, line: this.begin(), ends: false };
    if (id === "go" || id === "nevermind") { const said = this.say({ text: opt.say }); this.terms = null; if (id === "go") this.over = true; return { said, line: null, ends: this.over }; }
    if (id === "pay") { const { kind, pay } = this.terms; this.terms = null; this.busy = true; return { said: this.say({ text: opt.say }), line: null, ends: false, favour: { kind, offer: pay } }; }
    if (id.startsWith("ask:")) { this.menu = null; this.busy = true; return { said: this.say({ text: opt.say }), line: null, ends: false, favour: { kind: id.slice(4), offer: 0 } }; }
    const next = answerTalk(this.talk.state, id);
    this.talk = next;
    const said = this.say(next.said), line = this.hear(next.line);
    if (next.ends && (id === "leave" || this.call)) this.over = true;
    return { said, line, ends: this.over };
  }
  //: What the world decided of a hand asked for ({ok, verdict, terms, error}): they say so.
  decided(kind, r, fmt = String) {
    this.busy = false;
    if (!r?.ok) return this.hear({ id: null, text: r?.error || "Not right now.", textOnly: true });
    if (r.verdict === "argue" && r.terms?.pay) this.terms = { kind, pay: r.terms.pay, label: fmt(r.terms.pay) };
    const own = serviceSay("favour", r.verdict === "argue" && r.terms?.pay ? "argue_pay" : r.verdict, this.context({ turn: this.turn + this.log.length }));
    if (own) return this.hear(own);
    return this.hear({ id: null, text: favourLine(r.verdict, { kind, terms: r.terms, tone: this.who.tone, seed: `${this.who.id}|${this.turn}|${this.log.length}` }), textOnly: true });
  }
}
export const favourLabel = (kind) => FAVOURS[kind]?.label || "help";
