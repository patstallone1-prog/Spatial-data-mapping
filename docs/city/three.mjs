// Three answers and a way out (docs/197): whatever asks you what you want to say or do shows at most three things,
// the three somebody would really say to this person, here, now, after what has passed between you, and besides them
// one way out ("Leave", "Say nothing"). Two meetings do not show the same three.
//
//   three(list, s) -> the same choices, at most MOST and the way out, in the order they came
//     list: [{id, word, tone (1 kind .. 5 violent), does}]
//     s: {set (whose choices: choices.txt), seed (this meeting), turn (what was picked so far), heat (you have been rude), topic,
//         mood (theirs), hour, again (met just now), first (you begin), seen: Map id -> times shown and not picked, did: Set of ids picked}
//   new Three().of(key, list, s) -> the same, kept as long as ``key`` is: it is asked for in every frame. What was shown
//     and not picked gives way the next time to what was not shown, so nothing is out of reach for long.
//
// What must not fall out never does (NEEDED): giving up, paying, a robbery with the weapon in your hand.
// Pure: no page, no clock.
import { hash32 } from "./people.mjs";

export const MOST = 3;
//: The ways out: beside the three, one of them.
const OUT = new Set(["go", "leave", "back", "nevermind", "quiet", "ignore"]);
export const isOut = (o) => OUT.has(o.does) || OUT.has(o.id) || /\.leave$/.test(o.id);
//: Said nothing, where there is nobody to walk away from.
export const QUIET = Object.freeze({ id: "quiet", word: "Say nothing", tone: 3, does: "quiet", say: "" });

const NEEDED = new Set(["giveup", "checkout", "rob", "give_11", "sell", "deal"]);
const NEEDED_WORDS = /^(Buy time|Ask odds|Promise rent)$/;
//: Two that come to the same thing are not both shown: at most so many of a kind.
const ALIKE = [
  { most: 1, is: (o) => o.tone === 1 && !NEEDED.has(o.does) },                                                                       // kind words
  { most: 1, hot: 2, is: (o) => o.tone >= 4 && o.does !== "rob" },                                                                   // hard ones
  { most: 1, is: (o) => /^(Beg|Make excuse|Plead innocence|Stall|Bluff|Refuse blame|Blame them|Blame bus|Deny|Deny it|Deny involvement|Argue|Explain|Running late)$/.test(o.word) },   // how it was not you
  { most: 2, is: (o) => /^Ask /.test(o.word) },
  { most: 1, is: (o) => o.does === "chat" || /^(Small talk|Catch up|Tell joke)$/.test(o.word) },
];
//: How likely somebody is to say it there, before chance has its word (0 to 3): over what its tone gives. ``s``: see the top.
const LIKELY = {
  street: { "small talk": (s) => 3 - (s.again ? 2 : 0), "ask favor": (s) => (s.first ? 1 : 0.4) - (s.armed ? 9 : late(s) || s.mood === "rushed" ? 1 : 0), threaten: (s) => (s.armed ? 2.5 : s.heat ? 2 : 0), compliment: (s) => (s.first ? 1 : 0.2) - (s.armed ? 9 : late(s) ? 1.5 : 0) - (s.mood === "cross" ? 1 : 0), apologize: () => 5, insult: (s) => (s.heat ? 3 : s.first ? 1.2 : rude(s) ? 0 : -1.4) },
  friend: { "catch up": (s) => (s.turn ? 0.5 : 4), tease: () => 1, "ask favor": () => 2.5 },
  officer: { "ask directions": () => 2.5, "ask news": () => 2, "show respect": () => 1.5, insult: (s) => (s.heat ? 2.5 : -2.2) },
  guard: { "ask job": () => 2, sympathize: () => 1.5, bluff: () => 1, insult: (s) => (s.heat ? 2.5 : -2.2) },
  hurt: { apologize: (s) => (s.turn ? 1 : 4), "check injuries": () => 2, explain: () => 2, "blame them": () => 0.5, threaten: (s) => (s.heat ? 2.5 : -2) },
  counter: { "see menu": () => 4, "see goods": () => 4, "ask help": () => 2.5, "small talk": (s) => 2 - (s.again ? 1 : 0), "say thanks": (s) => (s.turn ? 2 : -0.5), complain: (s) => (s.turn ? 1.5 : 0), insult: (s) => (s.heat ? 2.5 : -9) },
  driver: { "say thanks": () => 1.5, "small talk": () => 2, "ask traffic": () => 2, "rush them": () => 1.5, insult: () => -1.5 },
  banker: { "ask price": () => 3, "prove income": () => 2.5, haggle: (s) => (s.turn ? 2.5 : 1), "flatter them": () => 0.5, insult: (s) => (s.turn ? -0.5 : -3) },
  stopped: { "ask why": (s) => (s.turn ? 0 : 4), cooperate: () => 3, beg: () => 1, "make excuse": () => 1.5, argue: () => 1, insult: (s) => (s.heat ? 1.5 : -0.5) },
  chased: { "plead innocence": () => 1.5, stall: () => 1.2, taunt: () => 1.2 },
  arrested: { "ask lawyer": () => 3.5, "ask charge": () => 3, cooperate: () => 1.5, complain: () => 1, insult: (s) => (s.heat ? 2 : -0.5) },
  crash: { apologize: () => 2.5, "offer cash": () => 3, "ask damage": () => 2, "refuse blame": () => 1.5, "blame them": () => 1.5, threaten: (s) => (s.heat ? 2 : -3) },
  doctor: { "ask health": () => 3, "ask price": () => 2, "thank doctor": () => 2, "refuse advice": () => 1, complain: () => 0.5, insult: (s) => (s.heat ? 1.5 : -2.5) },
  medic: { "ask condition": () => 3, "offer help": () => 2.5, "deny involvement": () => 1.5, "rush them": () => 1, insult: (s) => (s.heat ? 1.5 : -3) },
  face: { "ask business": (s) => (s.again ? 0.5 : 3), "ask more": () => 4, refuse: () => 4, flatter: () => 1, insult: (s) => (s.heat ? 1.5 : 0) },
};
const TONE = { 1: 1.5, 2: 2, 3: 1.2, 4: 0, 5: -9 };
const late = (s) => s.hour >= 22 || s.hour < 5;
//: They began it: cross, or what they opened with was no welcome.
const rude = (s) => s.mood === "cross" || s.mood === "rushed" || /^(busy|again|bumped)$/.test(s.topic || "");

function likely(o, s) {
  if (NEEDED.has(o.does) || NEEDED.has(o.id) || NEEDED_WORDS.test(o.word)) return 99;
  // (Nobody threatens or hits a stranger out of nothing; once there are hard words, it is one of the things people do.)
  const at = LIKELY[s.set]?.[o.does === "chat" ? "small talk" : o.word.toLowerCase()], base = at ? at(s) : o.tone === 5 ? (s.heat ? 2 : -9) : o.tone === 4 && s.heat ? 2 : TONE[o.tone ?? 3];
  return base + (o.fits || 0) + (hash32(String(s.seed ?? 0), o.id, "three") % 1000) / 1000 * 3 - 1.4 * Math.min(3, s.seen?.get(o.id) || 0) - (s.did?.has(o.id) && o.id !== "more" ? 6 : 0);
}
export function three(list, s = {}) {
  // (With a weapon out in front of somebody nobody pays them a compliment.)
  s = { ...s, armed: list.some((o) => o.does === "rob") };
  const out = list.find(isOut), rest = list.filter((o) => !isOut(o)), took = [], count = ALIKE.map(() => 0), by = rest.map((o, i) => [o, likely(o, s), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]);
  const room = (o) => ALIKE.every((g, i) => !g.is(o) || count[i] < (s.heat && g.hot ? g.hot : g.most));
  for (const [o, p] of by) {
    if (took.length >= MOST) break;
    // (A third that nobody would think of is not looked for; what is out of place is shown only where there is nothing else.)
    if (p < 99 && (!room(o) || (p < 1 && took.length > 1) || (p < 0 && took.length))) continue;
    took.push(o); ALIKE.forEach((g, i) => { if (g.is(o)) count[i] += 1; });
  }
  return list.filter((o) => took.includes(o) || o === out);
}

export class Three {
  constructor() { this.seen = new Map(); this.did = new Set(); this.key = null; this.ids = []; }
  of(key, list, s = {}) {
    if (key !== this.key) {
      for (const id of this.ids) if (!this.did.has(id)) this.seen.set(id, (this.seen.get(id) || 0) + 1);
      this.key = key; this.ids = [];
    }
    const got = three(list, { ...s, seen: this.seen, did: this.did });
    this.ids = got.filter((o) => !isOut(o)).map((o) => o.id);
    return got;
  }
  picked(id) { this.did.add(id); this.seen.delete(id); }
}
