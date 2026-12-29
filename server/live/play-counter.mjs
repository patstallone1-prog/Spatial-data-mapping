// The one at the till, for the player in Unreal, when nobody is robbing them (docs/179): somebody who
// works there is stood at it as you come up (play-robbery.mjs clerkOf, the same person it would be with
// a gun out), and says what a clerk says -- by the shop's own words (docs/city/npc-script.mjs clerkSay)
// and at the moments the page has them (docs/city/view.mjs clerkCheck):
//
//   greet   once a visit, as you come to the till        hurry   once, stood there so long and nothing paid
//   id      you ask to pay, and there is something you must be of age for (six kinds of shop have words for it)
//   bye     you have paid                                 the rest: talk to them (CounterTalk, up to six choices)
//
// Unreal draws the person and plays the line as it does anybody's: nothing of this is known there.
import { clerkKind } from "../../docs/city/clerk.mjs";
import { storesAt } from "../../docs/city/core.mjs";
import { CounterTalk } from "../../docs/city/counter-talk.mjs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { clerkSay } from "../../docs/city/npc-script.mjs";
import { restaurantService } from "../../docs/city/restaurant-room.mjs";

//: How long at the till without paying before they ask you to get on with it, and how long away from it is a new visit.
export const WAITS_MS = 40_000, AGAIN_MS = 90_000;

export class LiveCounter {
  constructor(play) { Object.assign(this, { play, R: play.R, visit: null, n: 0 }); }
  //: What kind of counter a place has (clerk.mjs CLERK_KINDS), as the page works it out.
  kindOf(place) {
    const own = new Set((place.shops || []).map((s) => `shop:${s}`)), stores = storesAt(this.R, [...own]), cooks = stores.find((s) => hasKitchen(this.R, s.kind));
    return clerkKind((cooks || stores[0])?.kind, cooks ? restaurantService(this.R, cooks.kind)?.style : null);
  }
  //: Whether anybody at a till has a mind to talk about the shop just now.
  quiet() { const P = this.play, C = P.crime; return !(C?.robbery.armed() || C?.robbery.busy || P.hold || P.moment || P.car.active || P.riding || P.courtroom?.active || P.police.chase?.on); }
  calm(c) { return c && !(c.act && c.act !== "Talk") && !this.play.downs.has(c.person.id); }

  say(moment) {
    const P = this.play, v = this.visit; if (!v || !this.calm(v.c) || !P.bar.ready) return null;
    const who = P.whoOf(v.c), line = who && clerkSay(v.kind, moment, { person: who, place: v.id, seed: `${v.id}|${v.n}`, turn: (v.turn += 1), recent: P.bar.state.recent, hour: P.hour ?? 12 });
    if (line) this.lastSaid = { id: who.id, moment, text: line.text || line.t || null };
    return line ? P.bar.tell(who.id, who, line, v.c, { quiet: false }) : null;
  }
  step() {
    const P = this.play, now = P.now(), v = this.visit; if (!this.quiet()) { if (v) v.at = now; return; }
    const t = P.crime.robbery.till(); if (!t) { if (v && now - v.last > AGAIN_MS) this.visit = null; return; }
    const id = String(t.place.id), c = P.crime.robbery.clerkOf(t); if (!this.calm(c)) return;
    if (v?.id !== id || v.c.person !== c.person) { this.visit = { id, n: (this.n += 1), c, kind: this.kindOf(t.place), at: now, last: now, turn: 0, hurried: false, greeted: false }; }
    const w = this.visit; w.last = now;
    if (!w.greeted) { w.greeted = Boolean(this.say("greet")); w.at = w.helloAt = now; return; }
    // (Talking to you, they do not hurry you.)
    if (P.bar.talkingTo === c.person.id || P.choices?.open || P.asks?.seat) w.at = now;
    else if (!w.hurried && now - w.at > WAITS_MS) w.hurried = Boolean(this.say("hurry"));       // (somebody else talking just then: a moment later)
  }
  //: You ask to pay (shop-room.mjs): what of it you must be of age for; and it is paid.
  paying(lines) { if (this.visit && lines.some((l) => this.R.items[l.id]?.adult)) return this.say("id"); return null; }
  paid() { if (this.visit) { this.visit.hurried = true; return this.say("bye"); } return null; }

  //: The clerk as somebody who can be talked to (play.mjs speakTo).
  entries() { const v = this.visit; return v && this.calm(v.c) && this.quiet() ? [{ id: v.c.person.id, person: v.c.person, x: v.c.x, z: v.c.z, yaw: v.c.yaw, asked: true }] : []; }
  //: Talked to: their own few words, or null when it is somebody else.
  converse(who, ctx, e = null) { const v = this.visit; return v && this.calm(v.c) && v.c.person.id === who.id ? new CounterTalk({ who, kind: v.kind, ctx, met: v.greeted, can: (deed) => this.play.can(deed, who, e || v.c) }) : null; }
  //: Whether it is whoever is at the till you are at.
  is(id) { return Boolean(id && this.visit?.c.person.id === id); }
}
