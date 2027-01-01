// Asking for work at a counter (the owner, 1 January 2027): "We'll get back to you", and a message on your phone half a minute to a
// minute later says whether you have the job. Taken on, you may come in as an employee any time: cmd_start_work (careers.mjs) at the door.
//
//   ask_for_work {place, role}   {in_s}     p.applied[place id] = {role, place, due}: kept with your life, so it is answered after a quit too
//   p.welcome[place id] = {role, title, pay, place, at}     where you have been taken on and may start whenever you come in
//
// Who is taken on is as it was (world.mjs cmd_take_job): your record, and the best rung your hours reach. (tests/city_hiring.test.mjs)
import { nameFor } from "./messages.mjs";
import { rng } from "./people.mjs";
import { storesAt } from "./core.mjs";
import { tipFor } from "./kitchen.mjs";

export const HIRING_COMMANDS = ["ask_for_work"];
//: The answer comes so many real seconds later; so many places are kept that would have you; the trades people tip (docs/city/kitchen.mjs
//: pays a cook's, a baker's and a barista's by the plate; those who serve are tipped by the same rule, here by the task).
export const ANSWER_S = [30, 60], WELCOME_MOST = 8, TIPPED = new Set(["server", "bartender", "barista", "cook", "baker"]);
const fine = 75;   // (a plate as it should be: rules.json kitchen.tips)

export function installHiring(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (why) => { throw new CityError(why); };
  const short = (place) => String(place?.name || "the shop").split(",")[0].trim();

  W.cmd_ask_for_work = function (pid, { role, place, name = null } = {}) {
    const p = this.player(pid), spec = this.R.jobs.roles[role];
    if (!spec || !this.R.jobs.player_jobs.includes(role)) fail("that job is not open to players");
    if (!place?.id || !spec.at.some((k) => (place.keys || []).includes(k))) fail("there is no work of that kind here");
    if (this.bizAt(place.id)) fail("a player runs that business: see its openings in Jobs (your phone's Finances)");
    const id = String(place.id); if (String(p.job?.place?.id) === id || p.welcome?.[id]) fail("you work there already");
    if (p.applied?.[id]) fail("they have not answered yet");
    const r = rng("hiring", `${pid}|${id}|${this.now}`), wait = ANSWER_S[0] + r() * (ANSWER_S[1] - ANSWER_S[0]);
    (p.applied ||= {})[id] = { role, place: { id: place.id, x: place.x, z: place.z, name: name ? String(name).slice(0, 80) : place.name || null }, due: this.clock.after(this.now, wait * 1000) };
    this.log("applied", { player: pid, role });
    return { in_s: Math.round(wait) };
  };
  //: The answers that are due (messages.mjs mailStep).
  W.hiringStep = function () {
    for (const p of this.players.values()) for (const [id, a] of Object.entries(p.applied || {})) {
      if (a.due > this.now) continue;
      delete p.applied[id];
      let no = null; try { this.recordCheck(p, a.role); } catch (e) { no = e.message; }
      if (!no && this.bizAt(a.place.id)) no = "it has a new owner";
      const rung = no ? null : this.qualify(p, a.role), first = p.name.split(" ")[0], t = this.openThread(`npc:job:${p.id}:${a.place.id}:${a.role}`, () => ({ tab: "npc", kind: "boss", name: nameFor(`${a.place.id}:${a.role}`), tag: "Manager", members: [p.id], data: { role: a.role, title: rung?.title || this.R.jobs.roles[a.role].title, place: a.place, status: "former" } }));
      const say = (text) => this.post(t, { from: "npc", name: t.name, tag: t.tag, text });
      if (no) { say(`Hi ${first}, about the job at ${short(a.place)}: we cannot take you on. ${no.charAt(0).toUpperCase()}${no.slice(1)}.`); continue; }
      this.welcomeAt(p, a.place, a.role, rung);
      say(`Hi ${first}, you have the job at ${short(a.place)}: ${rung.title.toLowerCase()}. You can come in as an employee any time to work. You will be paid ${this.R.fmt(rung.pay)} an hour${TIPPED.has(a.role) ? " plus tips" : ""}. At the door, choose Employee.`);
      this.log("taken_on", { player: p.id, role: a.role });
    }
  };
  W.welcomeAt = function (p, place, role, rung) {
    const list = (p.welcome ||= {}); list[String(place.id)] = { role, title: rung.title, pay: rung.pay, place, at: this.now };
    const old = Object.entries(list).sort((a, b) => a[1].at - b[1].at); for (const [id] of old.slice(0, Math.max(0, old.length - WELCOME_MOST))) delete list[id];
  };
  //: Going to work somewhere else, the last place still has you whenever you come in; leaving a job yourself, it does not.
  const take = W.cmd_take_job, quit = W.cmd_quit_job;
  W.cmd_take_job = function (pid, args = {}) {
    const was = this.player(pid).job, r = take.call(this, pid, args), p = this.player(pid);
    if (was && !was.business && String(was.place?.id) !== String(p.job.place.id)) this.welcomeAt(p, was.place, was.role, was);
    if (p.welcome) delete p.welcome[String(p.job.place.id)];
    if (p.applied) delete p.applied[String(p.job.place.id)];
    return r;
  };
  W.cmd_quit_job = function (pid) { const p = this.player(pid), id = p.job ? String(p.job.place?.id) : null, r = quit.call(this, pid); if (id && p.welcome) delete p.welcome[id]; return r; };

  //: A task of a tipped trade done, somebody tips for it: one dish of what such a place sells, by the kitchen's own rule.
  const done = W.workDone;
  W.workDone = function (p, a, w) {
    const out = done.call(this, p, a, w), role = p.job?.role; if (!w.task || !p.clocked || !TIPPED.has(role)) return out;
    const r = rng("tip", `${w.task}|${p.id}`), G = this.R.kitchen.tips.generosity, tip = tipFor(this.R, fine, usual(this.R, role), 0, G[0] + r() * (G[1] - G[0])); if (!(tip > 0)) return out;
    const from = this.ledger.open(p.job.employer, "business"); this.ledger.mint(from, tip, "npc_income", { at: this.now, memo: "tips" }); this.earnCash(from, p, tip, { kind: "tip", memo: `tip, ${a.label.toLowerCase()}` });
    return { ...out, tip };
  };
}
const USUAL = new Map(), median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
//: What one thing to eat or drink usually costs where that trade works.
function usual(R, role) {
  if (!USUAL.has(role)) USUAL.set(role, median(storesAt(R, R.jobs.roles[role].at).flatMap((s) => s.items).filter((i) => R.items[i]?.use && !R.items[i].service).map((i) => R.items[i].price)));
  return USUAL.get(role);
}
