// The one pop-up that asks you what you want to do (play test, 29 December 2026: "there should be more
// pop ups for me to choose the action"). A door that is not yours, the clerk at a till, a chair, a locked
// car: each says what it is and gives at most three answers, and besides them there is always a way out
// (docs/197). Whoever asks says first what is likeliest there; of more than three, the rest are behind "Something else"
// (``likely``), so that nothing is out of reach. A list you choose out of -- a menu, what is in your bag -- is not that: ``menu: true`` shows six.
//
//   import { ask } from "./choices.mjs";
//   ask(play, { id: "door", title: "This is not your home", lines: ["Nobody has asked you in."], at: { x, z },
//     options: [{ id: "knock", word: "Knock", sub: "See if somebody comes", run: () => ... },
//               { id: "job", word: "Ask for a job", off: "They are not taking anybody on" }] });
//
// ``off``: why this one cannot be picked now (it is shown greyed, with its reason). ``run``'s answer, if it
// is {error} or {said}, is said on the screen. It closes on an answer, on leaving, when you walk away from
// ``at`` (or from where you stood, if it is about no place), after ``ms`` (0: never), and when something bigger comes up (an arrest, a card over everything).
// One at a time: another takes its place; the same ``id`` again changes what it says and stays up.
//
// Unreal draws ``snapshot`` (play.choice, KerbsideChoices.h) and answers with {act: "choose", n, id}; "leave" goes.
export const MOST = 3, MENU_MOST = 6;
//: What makes sense here, best first ({id, word ...}, nulls dropped): the first three, or the first two and "Something else",
//: which asks again with the rest (``again(rest)``). What cannot be done (``off``) comes last: it is said why only where there is room.
export function likely(options, again) {
  const all = options.filter(Boolean), can = [...all.filter((o) => !o.off), ...all.filter((o) => o.off)], good = can.filter((o) => !o.off).length;
  if (can.length <= MOST) return can;
  if (good <= MOST) return can.slice(0, MOST);
  const rest = can.slice(MOST - 1);
  return [...can.slice(0, MOST - 1), { id: "other", word: "Something else", sub: rest.filter((o) => !o.off).map((o) => o.word).slice(0, 3).join(", "), run: () => again(rest) }];
}
//: So far from ``at`` it is put away (m), or this much further than you were when it asked.
export const AWAY_M = 4, FURTHER_M = 1.6;
//: What is about no place (a fine, a meal, a message) goes with you a little further. In something that moves it stays up.
export const LOOSE_M = 8;

export class Choices {
  constructor(play) { Object.assign(this, { play, up: null, n: 0 }); }
  get open() { return Boolean(this.up); }
  is(id) { return this.up?.id === id; }
  //: Something has hold of you, or a card is over everything: nothing is asked then.
  held() { const P = this.play; return Boolean(P.hold || P.moment || P.courtroom?.active); }

  ask({ id = "ask", title, lines = [], options = [], leave = "Never mind", at = null, ms = 0, onLeave = null, menu = false }) {
    const P = this.play, list = menu ? options.filter(Boolean).slice(0, MENU_MOST) : likely(options, (rest) => this.ask({ id, title, lines, options: rest, leave, at, ms, onLeave }));
    if (!title || !list.length) return { ok: false, error: "nothing to ask" };
    if (this.held()) return { ok: false, error: "not now" };
    const same = this.is(id), placed = at && Number.isFinite(at.x) && Number.isFinite(at.z), moved = Boolean(P.car?.active || P.riding);
    const here = placed ? { x: at.x, z: at.z } : moved ? null : same && this.up.loose ? this.up.at : { x: P.at.x, z: P.at.z };
    this.up = { n: same ? this.up.n : (this.n += 1), id, title: String(title), lines: lines.filter(Boolean).map(String), options: list, leave: leave || "Never mind", at: here, loose: !placed, onLeave,
      reach: !placed ? LOOSE_M : here ? Math.max(AWAY_M, Math.hypot(P.at.x - here.x, P.at.z - here.z) + FURTHER_M) : 0, until: ms ? P.now() + ms : 0 };
    return { ok: true, n: this.up.n };
  }
  //: Put away with nothing chosen.
  close() { const u = this.up; this.up = null; u?.onLeave?.(); return { ok: true }; }

  //: An answer: an option's id, "leave", or its number from 1. ``n``: the pop-up it was an answer to.
  async choose(id, n = null) {
    const u = this.up;
    if (!u || (n !== null && n !== undefined && Number(n) !== u.n)) return { ok: false, error: "that is gone" };
    if (id === "leave") return this.close();
    const o = u.options.find((q) => q.id === id) || u.options[Number(id) - 1];
    if (!o) return { ok: false, error: "no such answer" };
    if (o.off) { this.play.notify(typeof o.off === "string" ? o.off : "Not now."); return { ok: false, error: "not now" }; }
    this.up = null;   // (first: what it does may ask the next thing)
    const r = (await o.run?.()) ?? { ok: true };
    if (r?.error) this.play.notify(r.error); else if (r?.said) this.play.notify(r.said);
    return typeof r === "object" ? { ...r, ok: r.ok !== false } : { ok: true };
  }
  step() {
    const u = this.up, P = this.play; if (!u) return;
    if (this.held() || (u.until && P.now() > u.until) || (u.at && Math.hypot(P.at.x - u.at.x, P.at.z - u.at.z) > u.reach)) this.close();
  }
  snapshot() {
    const u = this.up; if (!u) return null;
    return { n: u.n, id: u.id, title: u.title, lines: u.lines, leave: u.leave, options: u.options.map((o) => ({ id: o.id, word: o.word, ...(o.sub ? { sub: o.sub } : {}), ...(o.off ? { off: typeof o.off === "string" ? o.off : "Not now" } : {}) })) };
  }
}
//: Ask the player something (see the top). {ok, n} or {ok: false, error}.
export const ask = (play, what) => play.choices.ask(what);
