// The restaurant game as the player in Unreal has it (docs/212): go to work where there is a kitchen and you cook. The rules are
// docs/city/kitchen.mjs, a press at a time docs/city/kitchen-line.mjs; this begins and ends the shift and tells of it.
//
//   start({role, place})      to work there (play-work.mjs clockIn sends every way of starting here: the door, the counter, the phone)
//   end()                     clocked out and paid; also by itself when you are arrested, hurt, chased, sent home or let go
//   snapshot()                ``play.kitchen``: null, or {n, at (when it was so, ms), kind, name, tickets, order, things, result, said, tips, served, walked (kitchen-line.mjs told),
//                             first: [lines] on a first shift, ask: "End your shift?" or null, shut, did {n, did, station, proc},
//                             cook: {post, errand} where you stand and what your hands do (kitchen-cook.mjs)}
//
// Acts, each answered with {ok, error, kitchen: the snapshot after it}: kitchen_press {n} a step of the chosen order, kitchen_touch {id} a
// thing where it lies, kitchen_choose {id | "next"}, kitchen_bin {n}, kitchen_serve, kitchen_read (the first lines), kitchen_end (asks, and
// with ``sure`` ends), kitchen_stay, kitchen_stage {} the kitchen itself to be stood up (kitchen-stage.mjs).
import { KitchenLine } from "../../docs/city/kitchen-line.mjs";
import { errandOf, postOf } from "./kitchen-cook.mjs";
import { platesOf, spotsOf, stageOf } from "./kitchen-stage.mjs";

//: How often the world is asked how the kitchen does (ms): new customers, and those who left.
const ASK_MS = 3000;
export const FIRST = ["Orders come in along the top. Serve each before its time runs out.", "Press a number, or click it, to do that step.", "Take food off when it says so. Left too long, it burns.", "With everything on the plate, serve it."];
//: Who works in a kitchen: those the rules have there (careers.mjs), and a server, who was taken on before there was one here.
const FOOD = new Set(["cook", "baker", "barista", "server"]);
const SOUND = { chop: "chop", plate: "dishes", serve: "dishes", bin: "pick_up" };
//: What is heard while it cooks: in hot fat or on a hot plate.
const SIZZLES = new Set(["grill", "fry", "saute", "wok"]);

export class LiveKitchen {
  constructor(play) { Object.assign(this, { play, R: play.R, up: null, n: 0, starting: false, ending: null }); }
  get open() { return Boolean(this.up); }
  has(place) { const P = this.play, w = P.world(), rec = P.record?.(String(place?.id)) || place; return Boolean(rec && w?.gameAt && w.gameAt({ ...rec, id: String(rec.id), keys: rec.keys ? [...rec.keys] : (rec.shops || []).map((s) => `shop:${s}`) })?.kind === "kitchen"); }

  //: Whether that job there is the kitchen's: a shop assistant in the same building as a restaurant is not sent to its stove.
  cooks(role, place) { return FOOD.has(role) && this.has(place); }

  //: A kitchen of your own: you work it when you like, off the clock; the tips are yours and the takings your business's (kitchen.mjs "owner").
  owns(place) { const P = this.play, p = P.self(), b = P.world()?.bizAt?.(String(place?.id)); return Boolean(p && b && b.owner === p.account && this.has(place)); }

  async start({ role = null, place, quiet = false }) {
    const P = this.play, id = String(place.id); if (this.starting) return { ok: false, error: "one moment" }; if (this.up) return { ok: false, error: "you are at work already" };
    const own = this.owns(place); if (own && P.self().clocked) { const error = "end your shift at your job first"; if (!quiet) P.notify(error.replace(/^./, (c) => c.toUpperCase())); return { ok: false, error }; }
    this.starting = true;
    try {
      const r = await P.send("start_work", { place: { id, x: place.x, z: place.z }, ...(own ? {} : { role }), game: true }); if (!r.ok) { if (!quiet) P.notify(r.error); return r; }
      const line = new KitchenLine({ R: this.R, place: { id }, send: (c, a) => P.send(c, a), now: () => P.now(), real: (ms) => P.world().clock.real(ms) }), o = await line.open();
      if (!o.ok) { if (!own) await P.send("clock_out", {}); await P.fresh?.(); return { ok: false, error: o.error }; }
      P.jobGoal = null; P.choices.close(); P.menus.close(); P.crime.work.hush();
      const w = P.world(), cooked = [...(w?.kitchens?.values?.() || [])].some((k) => k.staff?.[P.self()?.id]?.served > 0);
      this.up = { n: (this.n += 1), id, own, line, asked: P.now(), first: !cooked, ask: false, did: null, dids: 0 }; await P.fresh?.(); const W = P.world(), k = own && W.kitchens.get(id); if (k && !W.kitchenMenu(k).length) { const none = "There is no food in your kitchen. Order some for your business first."; line.say(none); P.notify(none); } return { ...r, said: null };
    } finally { this.starting = false; }
  }
  close() { this.up = null; return { ok: true }; }
  //: Clocked out: the hours paid, what you got in tips told with it.
  end({ why = null } = {}) {
    return (this.ending ||= (async () => {
      const P = this.play, U = this.up, tips = U?.line.tips || 0; try {
        await U?.line.queue;
        if (U?.own) { this.close(); await P.fresh?.(); P.notify([why, `You leave the kitchen.${tips ? ` ${this.R.fmt(tips)} in tips.` : ""}`].filter(Boolean).join(" ")); return { ok: true }; }
        const r = await P.send("clock_out", {}); this.close(); await P.fresh?.(); if (!r.ok) return r;
        const F = this.R.fmt; P.notify([why, `Your shift is over.${r.net > 0 ? ` Paid ${F(r.net)}${tips ? ` and ${F(tips)} in tips` : ""}.` : tips ? ` ${F(tips)} in tips.` : ""}`].filter(Boolean).join(" ")); return r;
      } finally { this.ending = null; }
    })());
  }

  async act(body) {
    //: (For the picture run only: kitchen-sample.mjs. "off" puts it away.)
    if (body.act === "kitchen_show") {
      if (!process.env.KERBSIDE_SENSES_SHOW) return { ok: false, error: "no such act" }; const { sampleLine, STATES } = await import("./kitchen-sample.mjs"), state = String(body.state || "open");
      if (!STATES.includes(state)) { if (this.up?.sample) this.close(); return { ok: true, kitchen: null }; }
      this.up = { n: (this.n += 1), id: null, sample: true, line: await sampleLine(this.R, state, this.R.kitchen.kitchens[body.kind] ? String(body.kind) : "american"), first: state === "first", ask: state === "end", did: null, dids: 0 }; return { ok: true, kitchen: this.snapshot() };
    }
    const P = this.play, U = this.up, L = U?.line; if (!U) return { ok: false, error: "that is gone", kitchen: null }; let r = null; const was = this.things(U);
    switch (body.act) {
      case "kitchen_press": r = await L.press(Number(body.n)); break;
      case "kitchen_touch": r = await L.touch(Number(body.id)); break;
      case "kitchen_choose": r = L.choose(String(body.id)); break;
      case "kitchen_bin": r = await L.bin(Number(body.n)); break;
      case "kitchen_serve": r = await L.serve(); if (r.ok) U.first = false; break;
      case "kitchen_read": U.first = false; r = { ok: true }; break;
      case "kitchen_stay": U.ask = false; r = { ok: true }; break;
      case "kitchen_end": if (body.sure) { await this.end(); r = { ok: true }; } else { U.ask = true; r = { ok: true }; } break;
      case "kitchen_stage": return { ok: true, stage: this.stage(U) };
      default: return { ok: false, error: "no such act" };
    }
    if (r.ok && r.did && this.up === U) { U.did = { n: (U.dids += 1), did: r.did, ...(r.proc ? { proc: r.proc } : {}) }; U.errand = errandOf(this.stage(U), was, this.things(U), r, U.dids) || U.errand; const s = r.proc === "brew" ? "espresso" : SOUND[r.did]; if (s) P.sounds.hear(s); }
    return { ok: Boolean(r.ok), ...(r.error ? { error: r.error } : {}), kitchen: this.snapshot() };
  }

  step() {
    const P = this.play, U = this.up, p = P.self(), now = P.now(); if (!p || this.starting || this.ending) return;
    // (The game was quit at work: that shift is closed, and paid for as long as you were at it, before anything else is done with it.)
    if (!U) { if (p.clocked?.game === "kitchen") this.end({ why: "You left in the middle of it." }); return; }
    if (U.sample) return;
    if (U.own && !this.owns({ id: U.id })) { this.end({ why: "This place is not yours any more." }); return; }
    if (!U.own && !p.clocked) { const why = p.let_go && now - (this.toldGo ?? -Infinity) > 60_000 && !p.job ? "You have been let go." : "You were sent home: nothing was done for a long while."; this.toldGo = now; this.close(); P.notify(why); return; }
    if (P.hold || P.car.active || P.courtroom.active || P.police.chase?.on || p.injured || P.moment?.kind === "fatal") { this.end(); return; }
    // (What the owner of the place has to say about your work: on the kitchen's own screen, where you would see it.)
    const news = p.kitchen_news?.at(-1); if (news && news.at > (U.heard ??= P.world().now)) { U.heard = news.at; U.line.say(news.text); }
    const L = U.line, late = L.k.tickets.some((t) => L.left(t).secs <= 0);
    if (!U.asking && (now - U.asked > ASK_MS || (late && now - U.asked > 300))) {
      U.asking = true; U.asked = now;
      L.turn(() => L.refresh()).then(() => L.tidy()).catch((e) => P.log(`kerbside kitchen: ${e.message}`)).finally(() => { U.asking = false; });
    }
  }
  //: How many things sizzle now (play.mjs listen).
  get sizzling() { return this.up ? this.up.line.parts.filter((q) => SIZZLES.has(q.on?.proc)).length : 0; }
  stage(U) { return (U.stage ||= stageOf(U.line.k.stations.map((s) => s.id))); }
  things(U, T = U.line.told()) { return T ? spotsOf(this.R, U.line.k.stations.map((s) => s.id), T, this.stage(U)) : []; }
  snapshot() {
    const U = this.up; if (!U) return null; const T = U.line.told(), things = this.things(U, T);
    return { n: U.n, at: this.play.now(), ...T, result: T.result && { ...T.result, tip_word: T.result.tip > 0 ? `${this.R.fmt(T.result.tip)} tip` : "No tip" }, things, cook: { post: postOf(this.stage(U), things), errand: U.errand || null }, plates: platesOf(T), first: U.first ? FIRST : [], ask: U.ask ? (U.own ? "Leave the kitchen?" : "End your shift?") : null, own: Boolean(U.own), shut: !T.busy && !T.tickets.length, did: U.did };
  }
}
