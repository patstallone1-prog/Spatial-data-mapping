// A conversation with one of the city's people, picked and not typed (docs/163, docs/179 section 10): the
// player has up to three choices and a way out (three.mjs: the ones somebody would really say here), each named by what they DO ("Ask price", "Insult", "Attack"), politest first
// (npc-script.mjs byTone, the one place they are put in order). Their character says a whole line, the other
// answers from the people's script. No model is asked, on any path. Pure (tests/city_talk_run.test.mjs).
//
// What they are talking of has its own choices; whatever the talk, there are those of who they are
// (tools/npc-voices/src/choices.txt: street friend officer guard hurt driver banker stopped chased arrested).
// A choice may be a deed (``does``): ``can(does)`` says whether it can really be done here, and it is not
// offered where it cannot. What a pick gives back: {said, line, ends, deed, fallout, favour}.
import { FAVOURS, favourLine } from "./npc-favours.mjs";
import { hash32 } from "./people.mjs";
import { answerChoice, answerTalk, byTone, choicesFor, firstOf, fitting, openTalk, phoneCall, react, reactKinds, serviceSay, subjectFor, temperOf } from "./npc-script.mjs";
import { QUIET, Three, isOut } from "./three.mjs";

//: What you do, as it is written where nothing else stands beside it ("1: Insult them").
const TO_THEM = new Set(["Insult", "Attack", "Threaten", "Rob", "Compliment", "Flatter", "Tease", "Taunt"]);
export const actionOf = (word) => (TO_THEM.has(word) ? `${word} them` : word);
//: Asking a hand: the choice's name, its tone, and what your character says.
export const ASKS = [["carry", "Carry this", 1, "Grab the other end of this."], ["wait", "Wait here", 2, "Stay here a minute. Don't wander off."], ["come", "Come along", 2, "Come with me. It'll take a minute."],
  ["ride", "Ask ride", 2, "Give me a ride."], ["make_way", "Step aside", 3, "Coming through. Move over."]];
//: How someone in a role speaks first, where the part has its own words: [who, what].
const FIRST = { banker: ["banker", "greet"], doctor: ["doctor", "exam"], reception: ["reception", "checkin"], police: ["police", "stop"], clerk: ["clerk", "window"] };
//: Always there for the asking, whoever draws it: words only, or the conversation's own.
const OWN = new Set(["go", "chat", "quiet"]), YOU = { id: "!you" };

//: What an insult or a threat does to them, by their temper. "swing": they hit you; "run"; "call": the police;
//: "leave": they turn their back on you and go; "stand": they give it back. (An officer has thicker skin; a guard calls it in.)
//: Whom you cannot walk away from: there the way out is to say nothing.
const HELD = new Set(["chased", "arrested", "stopped", "driver", "crash", "doctor", "medic"]);
const FALLOUT = {
  insult: { hothead: "swing", joker: "stand", nervous: "leave", cold: "leave", chatty: "stand" },
  threaten: { hothead: "swing", joker: "call", nervous: "run", cold: "call", chatty: "call" },
};
export function falloutOf(deed, person, set = "street") {
  if (FALLOUT[deed] && set === "street" && DUTY.has(person?.job?.role || person?.job || person?.role)) return deed === "threaten" ? "call" : "stand";
  if (!FALLOUT[deed] || ["officer", "driver", "doctor", "medic"].includes(set)) return FALLOUT[deed] ? "stand" : null;
  if (set === "counter" || set === "crash") return deed === "threaten" ? "call" : "stand";
  return FALLOUT[deed][temperOf(person)];
}

//: Which list of choices.txt somebody has.
export function setOf(p = {}) {
  const job = p.job?.role || p.job || p.role;
  if ((p.age ?? 30) < 18) return "kid";
  if (p.role === "banker") return "banker";
  if (p.tie === "officer" || p.tie === "guard") return p.tie;
  return p.standing === "friend" || TIES.has(p.tie) ? "friend" : "street";
}
//: What can really be between you, kept in the world's books (``tie``): without one of them, or something you did to them,
//: whoever it is is a stranger and talked to as one, whatever their trade.
const TIES = new Set(["coworker", "employer", "landlord"]), DUTY = new Set(["police", "patrol", "security_guard"]);

export class Conversation {
  //: ``who``: {id, name, sex, age, tone, role, job, mood, standing}; ``ctx``: {weather, hour, seed,
  //: recent: [line ids]}; ``favours``: hands can be asked for here; ``call``: a telephone call's kind;
  //: ``set``: which choices they have, where it is not who they are but how it stands ("hurt", "stopped");
  //: ``can(deed)``: whether it can really be done just now; ``had``: what was picked of them a moment ago ({used, told}).
  //: Nothing comes twice: what was picked is not offered again, one subject is talked of and no second one begun, and when
  //: there is nothing left they say so (``after``) and it is over.
  constructor({ who, ctx = {}, favours = false, call = null, opening = null, set = null, can = () => false, had = null }) {
    Object.assign(this, { who, ctx, favours, call, set: set || setOf(who), can, log: [], talk: null, turn: 0, menu: null, terms: null, over: false, busy: false, heat: 0, offers: null, used: new Set(had?.used), told: Boolean(had?.told), narrow: new Three(), recent: [...(ctx.recent || [])] });
    if (opening) this.hear({ id: null, text: opening });
  }
  context(more = {}) { return { person: this.who, weather: this.ctx.weather, hour: this.ctx.hour, seed: this.ctx.seed ?? 0, turn: this.turn, recent: this.recent, slots: this.ctx.slots, ...more }; }
  hear(line) { if (!line) return null; this.log.push({ from: "npc", id: line.id, text: line.text, textOnly: Boolean(line.textOnly) }); if (line.id) this.recent.push(line.id); this.trim(); return line; }
  say(line) { if (!line) return null; this.log.push({ from: "me", id: line.id || null, text: line.text }); if (line.id) this.recent.push(line.id); this.trim(); return line; }
  trim() { if (this.log.length > 40) this.log.splice(0, this.log.length - 40); if (this.recent.length > 4000) this.recent.splice(0, this.recent.length - 4000); }
  //: They speak: what is on their mind (``topic``: "bumped", "again", ...), or their part's first words.
  //: ``kind``: something they say of what you did to them (npc-script.mjs react) in place of it.
  begin(topic = null, kind = null) {
    this.turn += 1; this.menu = null; this.over = false; this.offers = null;
    if (kind && reactKinds().includes(kind)) { this.talk = null; return this.hear(react(kind, this.who, this.context())); }
    const own = !topic && this.turn === 1 && FIRST[this.who.role];
    if (own) { const line = serviceSay(own[0], own[1], this.context()); if (line) { this.talk = null; return this.hear(line); } }
    // (An officer or a guard on duty has their own way of asking what you want, and no stories.)
    const first = !this.call && !topic && firstOf(this.set, this.who, this.context());
    if (first) { this.talk = null; return this.hear(first); }
    // (Someone who knows you says so first.)
    const knows = !topic && !this.call && this.turn === 1 && { friend: "known_friend", "familiar face": "known_cool" }[this.who.standing];
    if (knows && reactKinds().includes(knows)) { this.talk = null; return this.hear(react(knows, this.who, this.context())); }
    this.told = true;
    this.talk = this.call ? phoneCall(this.call, this.context()) : openTalk(this.context({ topic: topic || undefined }));
    return this.talk ? this.hear(this.talk.line) : null;
  }
  //: What can be done with whoever they are, settled once and kept till something is picked.
  own() {
    const flags = { heat: this.heat > 0, wronged: this.heat > 0 }, key = `${this.turn}|${this.log.length}|${this.heat}`;
    if (this.offers?.key !== key) {
      const ctx = this.context({ turn: this.turn + this.log.length }), about = this.set === "street" ? subjectFor(this.who, ctx) : null;
      this.offers = { key, all: choicesFor(this.set, this.who, ctx, { can: () => true, flags }).map((o) => (about && o.does === "chat" ? { ...o, id: `chat:${about.topic}`, word: about.word } : o)) };
    }
    // (What they were talking of is at its end: no other subject, nothing new; only hard words still have their answers.)
    const spent = this.told && !this.mine().length, first = this.told && !this.talk?.state?.path.length;
    return this.offers.all.filter((o) => !this.had(o) && (!spent || isOut(o) || o.does === "rob" || (this.heat && (o.tone >= 4 || o.if))) && (!this.told || spent || this.heat || isOut(o) || o.does === "rob" || (first && o.does === "help")) && (o.does !== "chat" || !this.told)).filter((o) => !o.does || OWN.has(o.does) || (o.does === "help" ? this.favours : ["insult"].includes(o.does) || this.can(o.does)));
  }
  //: Picked already, under this name or another list's.
  had(o) { return !isOut(o) && !KEEPS.has(o.does) && (this.used.has(o.id) || this.used.has(o.word.toLowerCase())); }
  //: What can be answered in what they are talking of.
  mine() { return this.talk && !this.talk.ends ? this.talk.hints.filter((h) => (!h.does || this.can(h.does)) && !this.had(h)) : []; }
  //: Nothing left but to go (to go for somebody out of nothing is not something to say).
  get spent() { return !this.busy && !this.over && !this.all().some((o) => !isOut(o) && (o.tone < 5 || this.heat > 0 || o.does === "rob")); }
  //: Whether that was all: then they say so and it is over. Put to what a pick gave back.
  close(r) {
    if (!r || r.ends || r.favour || this.call || this.menu || this.terms || !this.spent) return r;
    this.over = true; return { ...r, ends: true, after: this.hear(fitting("done", this.who, this.context({ turn: this.turn + this.log.length }))) };
  }
  //: All that could be said or done now: [{id, word, tone, say, does}]. ``options`` offers three of it.
  all() {
    if (this.over || this.busy) return [];
    if (this.menu === "help") {
      // (Five things to ask of somebody: two at a time and "Something else", the likeliest for these two first.)
      const by = [...ASKS].sort((a, b) => hash32(String(this.ctx.seed ?? 0), this.who.id, a[0]) - hash32(String(this.ctx.seed ?? 0), this.who.id, b[0])).map(([kind, word, tone, say]) => ({ id: `ask:${kind}`, word, tone, say }));
      return [...(this.page ? by.slice(2) : [...by.slice(0, 2), { id: "more", word: "Something else", tone: 3, say: "" }]), { id: "back", word: "Never mind", tone: 3, say: "" }];
    }
    if (this.terms) return [{ id: "pay", word: `Pay ${this.terms.label}`, tone: 1, say: `${this.terms.label}. Take it or leave it.` }, { id: "nevermind", word: "Refuse", tone: 3, say: "Forget it. I'll do it myself." }];
    const mine = this.mine().map((h) => ({ ...h, fits: 2 }));
    if (this.call) return mine.some(isOut) ? mine : [...mine, { id: "go", word: "Hang up", tone: 3, say: "I have to go.", does: "go" }];
    const words = new Set(mine.map((h) => h.word.toLowerCase())), out = [...mine], own = this.own();
    // (In the middle of something it is that you answer; what is done with anybody comes in only once there are hard words, with a weapon
    // out, or where there is nothing civil to answer.)
    const bare = !mine.some((h) => !isOut(h) && h.tone < 4);
    for (const o of own) if ((bare || o.does === "rob" || o.does === "help" || (this.heat && (o.tone >= 4 || o.if))) && !words.has(o.word.toLowerCase())) { words.add(o.word.toLowerCase()); out.push(o); }
    if (!out.length && !this.told && !this.used.size) out.push({ id: "chat", word: "Small talk", tone: 2, say: "", does: "chat" });
    // (A child, and whoever has no list of their own: there is always a way to go.)
    if (!out.some(isOut)) out.push(HELD.has(this.set) ? { ...QUIET } : { id: "go", word: "Leave", tone: 3, say: "I'm done. Later.", does: "go" });
    return out;
  }
  //: What you can do now: three at the most and a way out, politest first (three.mjs). ``only``: of those it lets through.
  options(only = null) {
    const all = this.all(), c = this.who, s = { first: Boolean(only) && !this.turn, set: this.call ? "call" : this.set, seed: `${this.ctx.seed ?? 0}|${c.id}`, turn: this.turn, heat: this.heat, mood: c.mood, hour: this.ctx.hour, again: this.ctx.again, topic: this.talk?.state?.topic };
    if (only) return byTone(new Three().of("", all.filter(only), s));
    return byTone(this.menu || this.terms ? all : this.narrow.of(`${this.turn}|${this.log.length}|${this.heat}`, all, { ...s, turn: this.log.filter((l) => l.from === "me").length }));
  }
  //: Your line for one of them, as it will be said if it is picked (its recording can be fetched before), or null.
  saidFor(id) {
    const mid = id === "leave" || this.talk?.hints?.some((h) => h.id === id);
    return (mid ? this.talk?.state?.offers?.[id] : this.offers?.all.find((o) => o.id === id)?.said) || null;
  }
  //: One picked. Returns {said, line, ends, deed, fallout, favour}: your line, theirs (null: none yet), whether it
  //: is over; what is really done (``deed``) as you say yours; what comes of it (``fallout``) as they say theirs;
  //: and a hand asked for ({kind, offer}) that the world decides: then ``decided``.
  pick(id) { return this.close(this.take(id)); }
  take(id) {
    // (Offered a moment ago under another subject: it is still that one.)
    const all = this.all(), opt = all.find((o) => o.id === id) || (String(id).startsWith("chat:") ? all.filter((o) => o.does === "chat").map((o) => ({ ...o, id }))[0] : null);
    if (!opt) return null;
    const none = { said: null, line: null, ends: false };
    if (!isOut(opt)) { this.used.add(opt.does === "chat" ? "chat" : opt.id); this.used.add(opt.word.toLowerCase()); }
    if (id === "back") { this.menu = null; this.page = 0; return none; }
    if (id === "more") { this.page = 1; return none; }
    if (id === "quiet") { this.over = true; return { ...none, ends: true, quiet: true }; }
    this.narrow.picked(id);
    // (Whatever you say is said in a line that is recorded, where there is one; and it is always answered.)
    if (id === "nevermind") { const said = this.say(fitting("refuse", YOU, this.context()) || { text: opt.say }); this.terms = null; return { said, line: this.hear(fitting("shrug", this.who, this.context())), ends: false }; }
    if (id === "pay") { const { kind, pay } = this.terms; this.terms = null; this.busy = true; return { said: this.say(fitting("take", YOU, this.context()) || { text: opt.say }), line: null, ends: false, favour: { kind, offer: pay } }; }
    if (id.startsWith("ask:")) { this.menu = null; this.busy = true; return { said: this.say((id === "ask:make_way" && fitting("move", YOU, this.context())) || { text: opt.say }), line: null, ends: false, favour: { kind: id.slice(4), offer: 0 } }; }
    if (id !== "leave" && !this.talk?.hints?.some((h) => h.id === id)) return this.does(opt);
    const next = answerTalk(this.talk.state, id);
    this.talk = next; if (opt.tone >= 4) this.heat += 1;
    const said = this.say(next.said), line = this.hear(next.line);
    if (next.ends && (id === "leave" || this.call)) this.over = true;
    return { said, line, ends: this.over, ...(opt.does ? { deed: opt.does } : {}) };
  }
  //: One of the choices that are there whatever you talk of.
  does(opt) {
    const none = { said: null, line: null, ends: false };
    if (opt.does === "help") { this.menu = "help"; this.page = 0; return none; }
    if (opt.does === "chat") { const said = opt.say ? this.say(opt.said || { text: opt.say }) : null; return { ...none, said, line: this.begin(opt.id.startsWith("chat:") ? opt.id.slice(5) : null) }; }
    if (opt.does === "go" && !opt.said) { this.over = true; return { said: this.say(fitting("bye", YOU, this.context()) || { text: opt.say || "I'm done. Later." }), line: this.hear(fitting("shrug", this.who, this.context())), ends: true }; }
    const said = this.say(opt.said), line = this.hear(answerChoice(this.set, opt.id, opt.said, this.who, this.context({ turn: this.turn + this.log.length })));
    const fallout = falloutOf(opt.does, this.who, this.set);
    if (opt.tone >= 4) this.heat += 1; else if (opt.tone === 1) this.heat = 0;
    // (The deed is done and there is no more to say; or they have hit you, run, or gone.)
    if (opt.does === "go") { this.over = true; return { said, line, ends: true }; }
    if ((opt.does && !fallout) || (fallout && fallout !== "stand")) this.over = true;
    return { said, line, ends: this.over, ...(opt.does && !fallout ? { deed: opt.does } : {}), ...(fallout ? { fallout: { does: fallout, kind: opt.does } } : {}) };
  }
  //: What the world decided of a hand asked for ({ok, verdict, terms, error}): they say so.
  decided(kind, r, fmt = String) {
    this.busy = false;
    if (!r?.ok) return this.hear({ id: null, text: r?.error || "Not right now.", textOnly: true });
    const pays = r.verdict === "argue" && r.terms?.pay && !this.used.has("pay");      // (a price is named once)
    if (pays) this.terms = { kind, pay: r.terms.pay, label: fmt(r.terms.pay) };
    const own = serviceSay("favour", pays ? "argue_pay" : r.verdict, this.context({ turn: this.turn + this.log.length }));
    if (own) return this.hear(own);
    return this.hear({ id: null, text: favourLine(r.verdict, { kind, terms: r.terms, tone: this.who.tone, seed: `${this.who.id}|${this.turn}|${this.log.length}` }), textOnly: true });
  }
}
//: Done and not said: there for as long as it can be done.
const KEEPS = new Set(["giveup", "rob"]);
export const favourLabel = (kind) => FAVOURS[kind]?.label || "help";
