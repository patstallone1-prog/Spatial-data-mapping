// The players' working lives: hours, ladders, milestones, and going to work at a door (docs/150).
//
// A job is started by going in at the place's door as an employee (portal-door.mjs asks, in the
// view); nobody is interviewed. What a job asks for is hours worked in its line -- cooking, a
// mechanic's work, serving -- counted here, in the world, from the time each shift paid for
// (world.mjs payWork), so a page cannot claim them. Each role is a ladder (rules.json careers):
// the rung you start on is the highest your hours reach, there is always a lowest that asks for
// nothing at a place with a game of its own, and coming back with more hours is a step up. Certain
// totals of hours (1, 10, 50 ... 1000) pay a bonus once each, larger every time.
//
// The top half is pure -- the ladders, the hours, the board of openings -- and the phone's Jobs
// page and the door's question read it. installCareers() adds the rest to CityWorld, last but for
// the messages, so it can wrap the kitchen's and the bay's commands.
// Tests: tests/city_careers.test.mjs.

import { storesAt, withholding } from "./core.mjs";
import { bizOpen } from "./enterprise.mjs";
import { lineCharges } from "./joined-case.mjs";
import { FIRST, LAST, hash32, rng } from "./people.mjs";
import { hoursNote, hoursOfPlace, placeOpenAt } from "./opening-hours.mjs";
import { plateOf } from "./fleet.mjs";
import { WALK_IN, isWorkshop } from "./workshop.mjs";

const HOUR = 3_600_000;
export const CAREER_COMMANDS = ["start_work", "workshop_walk_in"];
//: The roles a kitchen is worked in, by which its kind of shop has.
const KITCHEN_ROLES = ["cook", "baker", "barista"];

// ---- the ladders -----------------------------------------------------------------------------------

const ladders = new WeakMap();
//: A role's ladder: {family, rungs: [{id, title, pay, hours, any, positions}]}, lowest first. A role
//: with none of its own is one rung that asks for nothing.
export function ladderOf(R, role) {
  let all = ladders.get(R);
  if (!all) ladders.set(R, all = new Map());
  let l = all.get(role);
  if (!l) {
    const spec = R.jobs.roles[role] || { title: role, pay: 0 }, own = R.careers?.ladders?.[role];
    l = { family: own?.family || role,
      rungs: (own?.rungs || [{ id: role }]).map((r) => ({ id: r.id, title: r.title || spec.title, pay: r.pay ?? spec.pay, hours: r.hours || 0, any: r.any || 0, positions: r.positions || [], base: r.pay === undefined })) };
    all.set(role, l);
  }
  return l;
}
//: What a line of work is called ("cooking").
export const familyName = (R, family) => R.careers?.families?.[family] || String(family).replace(/_/g, " ");
//: A player's career: the game time worked in each line and in all (ms), and the milestones paid.
export const freshCareer = () => ({ v: 1, ms: {}, total: 0, paid: [], last: null });
//: (What a skill counts as besides the hours worked: abilities.mjs.)
export const hoursIn = (career, family) => (career?.ms?.[family] || 0) / HOUR + (career?.skill?.[family] || 0);
export const hoursAll = (career) => (career?.total || 0) / HOUR;
//: Hours as they are read: "0", "3.5", "48" (never rounded up to a figure not yet reached).
export function hoursText(h) { return h < 10 ? String(Math.floor(h * 10 + 1e-6) / 10) : String(Math.floor(h + 1e-6)); }

//: What a rung still asks of a career: null when it is met, else {need, have, what} with ``need`` and
//: ``have`` in hours and ``what`` the work they are of.
export function unmet(R, career, role, rung) {
  const family = ladderOf(R, role).family, have = hoursIn(career, family), all = hoursAll(career);
  if (have + 1e-9 < rung.hours) return { need: rung.hours, have, what: familyName(R, family) };
  if (all + 1e-9 < rung.any) return { need: rung.any, have: all, what: "work of any kind" };
  return null;
}
export const unmetText = (rung, u) => `${rung.title} needs ${u.need} hours of ${u.what}: you have ${hoursText(u.have)}`;
//: The best-paid rung of a role a career reaches, or null.
export function bestRung(R, career, role) {
  let best = null;
  for (const r of ladderOf(R, role).rungs) if (!unmet(R, career, role, r) && (!best || r.pay >= best.pay)) best = r;
  return best;
}
//: The next rung up from the best reached, and what it asks: {rung, unmet}, or null at the top.
export function nextRung(R, career, role) {
  const best = bestRung(R, career, role);
  for (const r of ladderOf(R, role).rungs) { const u = unmet(R, career, role, r); if (u && (!best || r.pay > best.pay)) return { rung: r, unmet: u }; }
  return null;
}
//: The rung a job is on: the one it was taken at (or, a job from before the ladders, the role's own).
export function rungOf(R, job) {
  const list = ladderOf(R, job.role).rungs;
  return list.find((r) => r.id === job.rank) || list.find((r) => r.base) || list[0];
}
//: The rung a vacancy's position is on (staffing.mjs positions).
export function positionRung(R, role, position) {
  const list = ladderOf(R, role).rungs;
  return list.find((r) => r.positions.includes(position)) || list.find((r) => r.base) || list[0];
}
//: The next bonus: {hours, pay, have, from, share} (``from``: the milestone before), or null past the last.
export function nextMilestone(R, career) {
  const have = hoursAll(career);
  let from = 0;
  for (const m of R.careers?.milestones || []) {
    if (!(career?.paid || []).includes(m.hours) && have < m.hours) return { hours: m.hours, pay: m.pay, have, from, share: Math.max(0, Math.min(1, have / m.hours)) };
    from = m.hours;
  }
  return null;
}

//: A career for someone whose experience was kept in tasks (saved before hours were counted):
//: every task ten game minutes, never fewer hours than the year's wages paid for, and never fewer
//: than the job they hold asks for -- so nobody is put back a rung.
export function careerFromTasks(R, p) {
  const c = freshCareer(), per = (R.careers?.task_minutes ?? 10) * 60_000;
  const tasks = {};
  for (const [role, n] of Object.entries(p.experience || {})) {
    // (A plate was counted twice, as "kitchen" and as the cook's role: the larger, not both.)
    if (!(n > 0)) continue;
    const family = role === "kitchen" ? "kitchen" : ladderOf(R, role).family;
    const t = (tasks[family] ||= { plates: 0, tasks: 0 });
    if (role === "kitchen") t.plates += n; else t.tasks += n;
  }
  for (const [family, t] of Object.entries(tasks)) c.ms[family] = Math.max(t.plates, t.tasks) * per;
  if (p.job && R.jobs.roles[p.job.role]) {
    const family = ladderOf(R, p.job.role).family, rung = rungOf(R, p.job);
    const paid = p.job.pay > 0 ? (p.ytd?.wages || 0) / p.job.pay * HOUR : 0;
    const sum = Object.values(c.ms).reduce((s, v) => s + v, 0);
    if (paid > sum) c.ms[family] = (c.ms[family] || 0) + Math.round(paid - sum);
    c.ms[family] = Math.max(c.ms[family] || 0, rung.hours * HOUR);
    c.total = Object.values(c.ms).reduce((s, v) => s + v, 0);
    c.total = Math.max(c.total, rung.any * HOUR);
  } else c.total = Object.values(c.ms).reduce((s, v) => s + v, 0);
  return c;
}

// ---- the board of openings (pure) ------------------------------------------------------------------

//: What you earn, or could: your pay now or the best your hours reach -- in the work you have done,
//: or, with none done, in any that asks for nothing.
export function couldEarn(R, st) {
  let done = 0, any = R.jobs.minimum_wage || 0;
  for (const role of R.jobs.player_jobs) {
    const best = bestRung(R, st.career, role);
    if (!best) continue;
    any = Math.max(any, best.pay);
    if (hoursIn(st.career, ladderOf(R, role).family) > 0) done = Math.max(done, best.pay);
  }
  return Math.max(st.job?.pay || 0, done || any);
}
//: The openings now, best fit first: the ones you can start (nearest what you earn or could, then
//: the work you know, then the nearest), then the ones that ask for more hours, soonest reached
//: first. ``openings``: [{role, position, pl, d, label, open, portal, opening?, title?, pay?, shifts?}]
//: (view.mjs jobOpenings: the seats nobody holds, staffing.mjs; and players' businesses' own,
//: with their ``opening`` id and their owner's terms). ``st``: your status (job, career, record).
export function jobBoard(R, st, openings, { now = 0, top = 3 } = {}) {
  const L = R.business?.law || {}, checks = L.record_checks || { roles: [], charges: [] };
  const convicted = (st.record || []).some((l) => lineCharges(l).some((q) => (checks.charges || []).includes(q)) && l.at >= now - (L.record_years || 7) * 365 * 24 * HOUR);
  const target = couldEarn(R, st), seen = new Map(), out = [];
  for (const o of openings || []) {
    if (!R.jobs.roles[o.role]) continue;
    const spec = R.jobs.roles[o.role], ladder = ladderOf(R, o.role), rung = o.opening ? null : positionRung(R, o.role, o.position);
    const key = `${o.pl?.id}:${o.role}:${o.opening || rung.id}`, was = seen.get(key);
    // (A cashier's and a sales assistant's seat are one rung: one row, so many open.)
    if (was) { was.open += o.open || 1; continue; }
    const yours = Boolean(st.job && String(st.job.place?.id) === String(o.pl?.id) && st.job.role === o.role && (o.opening || rungOf(R, st.job).id === rung.id));
    const pay = rung ? rung.pay : o.pay, short = rung ? unmet(R, st.career, o.role, rung) : null;
    const barred = convicted && (checks.roles || []).includes(o.role);
    const known = hoursIn(st.career, ladder.family), family = familyName(R, ladder.family);
    // (At a door with a game, what you are taken on as is the best your hours reach, whichever seat
    // stands empty: said, and what the place is ranked by.)
    const best = rung && !barred && !yours && (short || o.portal) ? bestRung(R, st.career, o.role) : null;
    const start = best && best.id !== rung.id ? best : null, get = start && !short ? start.pay : pay;
    // (More than you earn is half as far off as less.)
    const off = target ? (get >= target ? (get - target) / target / 2 : (target - get) / target) : 0;
    const fit = [];
    if (known >= 0.1) fit.push(`You have ${hoursText(known)} h of ${family}`);
    if (st.job && !yours && get > st.job.pay) fit.push(`${R.fmt(get - st.job.pay)} an hour more than you earn`);
    const row = { key, role: o.role, rank: rung?.id || null, title: rung ? rung.title : o.title || spec.title, pay, place: o.pl, label: o.label, d: o.d || 0, open: o.open || 1,
      shifts: o.shifts || null, spec, portal: Boolean(o.portal), opening: o.opening || null, yours, qualifies: !short && !barred,
      need: rung ? (rung.hours ? { hours: rung.hours, have: known, what: family } : rung.any ? { hours: rung.any, have: hoursAll(st.career), what: "work of any kind" } : null) : null,
      why: barred ? `It checks records: no ${checks.charges.join(" or ")} conviction within ${L.record_years || 7} years` : short ? unmetText(rung, short) : null,
      start: start ? { title: start.title, pay: start.pay } : null, fit,
      score: 60 * Math.max(0, 1 - off) + 25 * Math.min(1, known / 25) - Math.min(15, (o.d || 0) / 200), left: short ? short.need - short.have : barred ? 1e6 : 0 };
    seen.set(key, row); out.push(row);
  }
  out.sort((a, b) => Number(b.yours) - Number(a.yours) || Number(b.qualifies) - Number(a.qualifies) || (a.qualifies ? b.score - a.score : a.left - b.left || b.score - a.score) || a.d - b.d);
  // (The best fits are different jobs: three cafés wanting the same thing would be one idea.)
  const best = new Set();
  for (const r of out) {
    const pick = !r.yours && r.qualifies && best.size < top && !best.has(r.title);
    if (pick) best.add(r.title);
    r.group = r.yours ? "yours" : !r.qualifies ? "later" : pick ? "top" : "open";
  }
  return out;
}

// ---- in the world ------------------------------------------------------------------------------------

export function installCareers(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const G = (w) => w.R.careers.game;
  //: Real seconds since a game time (the games are played in real ones).
  const realS = (w, at) => (w.clock.real(w.now) - w.clock.real(at)) / 1000;

  // ---- hours, and what they are worth --------------------------------------------------------------
  W.careerOf = function (p) { return (p.career ||= freshCareer()); };
  W.rungHeld = function (p) { return rungOf(this.R, p.job); };
  W.rungReached = function (p, role) { return bestRung(this.R, this.careerOf(p), role); };
  //: The rung a player is taken on at: the one asked for if their hours reach it, else the best they do.
  W.qualify = function (p, role, rank = null) {
    const list = ladderOf(this.R, role).rungs, career = this.careerOf(p);
    const asked = rank ? list.find((r) => r.id === rank) : null;
    if (rank && !asked) fail("there is no such job");
    const rung = asked || bestRung(this.R, career, role) || list[0], u = unmet(this.R, career, role, rung);
    if (u) fail(unmetText(rung, u));
    return rung;
  };
  //: Time worked and paid for (world.mjs payWork: a stretch with nothing done in it is neither).
  W.workedTime = function (p, span) {
    if (!(span > 0) || !p.job) return;
    const c = this.careerOf(p), family = ladderOf(this.R, p.job.role).family;
    c.ms[family] = (c.ms[family] || 0) + span;
    c.total += span;
    for (const m of this.R.careers.milestones) if (hoursAll(c) >= m.hours && !c.paid.includes(m.hours)) this.payMilestone(p, c, m);
  };
  //: A milestone's bonus: once, from the careers fund, with a wage's taxes held back.
  W.payMilestone = function (p, c, m) {
    c.paid.push(m.hours);
    const year = this.time.year, key = `milestone:${p.id}:${m.hours}`;
    if (p.ytd.year !== year) p.ytd = { year, wages: 0, withheld: 0 };
    const w = withholding(this.R, p.ytd.wages, m.pay), fund = this.ledger.open("business:careers", "business");
    this.ledger.mint(fund, m.pay, "npc_income", { at: this.now, memo: "careers fund", key: `${key}:fund` });
    this.ledger.post([[fund, -m.pay], [p.account, w.net], ["authority:irs", w.federal], ["authority:ftb", w.state],
      ["authority:ssa", w.social + w.medicare], ["authority:edd", w.disability]].filter(([, v]) => v !== 0), { kind: "bonus", memo: `${m.hours} hour${m.hours === 1 ? "" : "s"} worked`, at: this.now, key });
    p.ytd.wages += m.pay; p.ytd.withheld += w.total;
    c.last = { hours: m.hours, pay: m.pay, net: w.net, at: this.now };
    this.log("milestone", { player: p.id, hours: m.hours, gross: m.pay, net: w.net });
  };

  // ---- a shift in a game -----------------------------------------------------------------------------
  //: Whether a stretch in a place's game counts as worked: something was done with the hands lately.
  W.handsBusy = function (p) { const c = p.clocked; return Boolean(c?.game && c.worked_at && realS(this, c.worked_at) <= G(this).active_s); };
  //: How much of the ``span`` since ``from`` is paid: all of it at any other work or with your hands still at it, else up to when they stopped.
  W.handsSpan = function (p, span, from) { const c = p.clocked; return !c?.game || !c.worked_at || this.handsBusy(p) ? span : Math.max(0, Math.min(span, this.clock.after(c.worked_at, G(this).active_s * 1000) - from)); };
  //: Whether a shift with nothing done is over: as many idle stretches as any job allows and, in a
  //: game, so many real seconds too.
  W.idledOut = function (p) {
    const c = p.clocked;
    return c.idle >= this.R.work_tasks.idle_windows_to_dismiss && (!c.game || realS(this, c.worked_at || c.since) >= G(this).idle_s);
  };
  const hands = (game, names) => {
    for (const name of names) {
      const fn = W[name];
      W[name] = function (pid, args = {}) {
        const r = fn.call(this, pid, args), p = this.players.get(pid);
        if (p?.clocked && String(p.job?.place?.id) === String(args.place?.id)) { p.clocked.game ||= game; p.clocked.worked_at = this.now; }
        return r;
      };
    }
  };
  hands("kitchen", ["cmd_kitchen_take", "cmd_kitchen_prepare", "cmd_kitchen_serve", "cmd_lab_test", "cmd_lab_propose"]);
  hands("workshop", ["cmd_workshop_intake", "cmd_workshop_action"]);

  // ---- going to work at a door -----------------------------------------------------------------------
  //: The game a place has for the people who work there: {kind: "kitchen" | "workshop", role} or null.
  W.gameAt = function (place) {
    if (!place?.id) return null;
    const kind = this.kitchenKind(place);
    if (kind) return { kind: "kitchen", role: KITCHEN_ROLES.find((r) => this.R.jobs.roles[r].at.includes(`shop:${kind}`)) || "cook" };
    return isWorkshop(this.R, place, this.bizAt(place.id)) ? { kind: "workshop", role: "mechanic" } : null;
  };
  //: Why there is no work at a place just now (shut: its hours), or null.
  W.workShut = function (place) {
    const R = this.R, t = this.time, b = this.bizAt(place.id), hour = t.minute / 60;
    if (b) return bizOpen(b, t) ? null : b.week ? hoursNote([b.week], t.weekday, hour)?.text || "shut" : `open ${b.hours[0]}:00 to ${b.hours[1] % 24}:00`;
    const kinds = storesAt(R, place.keys || []).map((s) => s.kind);
    if (!kinds.length || placeOpenAt(R, place, kinds, t.weekday, hour)) return null;
    return hoursNote(kinds.map((k) => hoursOfPlace(R, place, k)?.week).filter(Boolean), t.weekday, hour)?.text || "shut";
  };
  //: Whether a role is worked in the game a place has.
  const inGame = (game, role) => (game.kind === "kitchen" ? KITCHEN_ROLES.includes(role) : role === "mechanic");
  //: What a player would be, going in at a place's door as an employee -- what the door asks with, and
  //: what cmd_start_work does: {kind, owner} for their own business; {kind, role, title, pay, held, ...}
  //: for the job they hold there or the best rung they reach, with ``next`` the rung above and what
  //: it asks; {kind, opening | offer, ...} at a player's business that is hiring. ``kind`` is the
  //: place's game, or "room" for a job held there that is not worked in it (a server's tasks are out
  //: on the floor); ``game`` asks past such a job for the game's own. Null where there is no way in:
  //: no game there, or a player's business with no place for them.
  W.workOffer = function (pid, place, { game: other = false } = {}) {
    const p = this.players.get(pid), game = this.gameAt(place);
    if (!p || !game) return null;
    const R = this.R, b = this.bizAt(place.id), here = p.job && String(p.job.place?.id) === String(place.id) ? p.job : null;
    const kindFor = (role) => (inGame(game, role) ? game.kind : "room");
    const base = { kind: game.kind, shut: this.workShut(place), leaves: p.job && !here ? { title: p.job.title, place: p.job.place.name || null } : null };
    if (b) {
      if (b.owner === p.account) return { ...base, shut: null, owner: true, leaves: null };
      if (here && p.job.business === b.id) return { ...base, kind: kindFor(here.role), role: here.role, title: here.title, pay: here.pay, held: true };
      const offer = (p.employment_offers || []).find((o) => o.business === b.id && o.expires > this.now && inGame(game, o.role));
      const opening = offer ? null : [...this.openings.values()].filter((o) => o.business === b.id && inGame(game, o.role)).sort((x, y) => y.pay - x.pay)[0];
      const o = offer || opening;
      return o ? { ...base, role: o.role, title: o.title, pay: o.pay, ...(offer ? { offer: offer.id } : { opening: opening.id }) } : null;
    }
    const role = here && !(other && !inGame(game, here.role)) ? here.role : game.role, career = this.careerOf(p), next = nextRung(R, career, role);
    const best = bestRung(R, career, role);
    const up = next ? { title: next.rung.title, pay: next.rung.pay, text: unmetText(next.rung, next.unmet), need: next.unmet.need, have: next.unmet.have, what: next.unmet.what } : null;
    if (here && here.role === role) {
      const now = rungOf(R, here), step = best && best.pay > now.pay ? best : null;
      return { ...base, kind: kindFor(role), role, rank: (step || now).id, title: step ? step.title : here.title, pay: step ? Math.max(step.pay, here.pay) : here.pay, held: true, step: Boolean(step), next: up };
    }
    if (!best) return { ...base, role, title: null, barred: up?.text || "not yet", next: up };
    return { ...base, role, rank: best.id, title: best.title, pay: best.pay, next: up };
  };
  //: In at the door as an employee: taken on if you do not work there (or a step up if your hours now
  //: reach it), and on the clock. ``role`` for a job with no game (the board's others): its tasks come
  //: as they always have; ``opening`` for one a player's business has posted. The page then opens the
  //: game it answers with (``game``, null for none).
  W.cmd_start_work = function (pid, { place, spots = null, role = null, rank = null, game = false, opening = null, floor = false, can = null }) {
    const p = this.player(pid);
    if (!place?.id) fail("which place?");
    if (Math.hypot((p.x ?? 1e9) - place.x, (p.z ?? 1e9) - place.z) > this.R.jobs.workplace_reach_m) fail("go to its door first");
    const here = p.job && String(p.job.place?.id) === String(place.id) ? p.job : null;
    let hired = false, stepped = null, kind = null;
    const shut = (why) => fail(`there is no shift just now: ${place.name || "it"} is ${/^(closed|shut)/i.test(why) ? why : `closed, ${why}`}`);
    if (opening) {
      const o = this.openings.get(opening), g = this.gameAt(place), why = this.workShut(place);
      if (!o || o.business !== this.bizAt(place.id)?.id) fail("that opening has been filled");
      if (why) shut(why);
      this.cmd_accept_employment(pid, { opening }); hired = true;
      if (g && inGame(g, o.role)) kind = g.kind;
    } else if (role && !this.bizAt(place.id)) {
      const why = this.workShut(place), g = this.gameAt(place);
      if (why) shut(why);
      // (``game``: the kitchen's own work, whatever you were taken on as there: Unreal's employees, server/live/play-kitchen.mjs.)
      if (g && (inGame(g, role) || (game && g.kind === "kitchen"))) kind = g.kind;
      if (!here || here.role !== role) { this.cmd_take_job(pid, { role, place, rank }); hired = true; } else stepped = this.stepUp(p, rank);
    } else {
      const o = this.workOffer(pid, place, { game });
      if (!o) fail(this.bizAt(place.id) ? `${this.bizAt(place.id).name} is not hiring just now` : "there is no work of that kind here");
      if (o.owner) return { game: o.kind, owner: true };
      if (o.shut) shut(o.shut);
      if (o.barred) fail(o.barred);
      kind = o.kind === "room" ? null : o.kind;
      if (o.offer || o.opening) { this.cmd_accept_employment(pid, { offer: o.offer || null, opening: o.opening || null }); hired = true; }
      else if (!o.held) { this.cmd_take_job(pid, { role: o.role, place, rank }); hired = true; }
      else if (!p.job.business) stepped = this.stepUp(p, rank);
    }
    if (!p.clocked) {
      this.cmd_clock_in(pid, { spots });
      // (Taken on today, you are not late for a shift that began before you had the job.)
      if (hired && p.clocked.late) { delete p.clocked.late; delete p.clocked.dock; }
    }
    // (``floor``: on the shop floor with your own hands, whatever game the place has: ``can``, the acts there are places for, work-acts.mjs.)
    if (floor) { kind = null; Object.assign(p.clocked, { floor: true, can: Array.isArray(can) ? can.map(String).slice(0, 24) : null, spots: spots || p.clocked.spots }); }
    if (kind) Object.assign(p.clocked, { game: kind, portal: true, task: null });
    return { job: p.job, clocked: p.clocked, game: kind, hired, stepped };
  };
  //: A better rung of the job you hold, once your hours reach it: its title, and its pay if that is
  //: more than your raises have brought you to.
  W.stepUp = function (p, rank = null) {
    const now = rungOf(this.R, p.job), rung = this.qualify(p, p.job.role, rank);
    if (rung.pay <= now.pay) return null;
    Object.assign(p.job, { rank: rung.id, title: rung.title, pay: Math.max(rung.pay, p.job.pay), level: 0 });
    p.stepped_up = { title: p.job.title, pay: p.job.pay, at: this.now };
    this.log("stepped_up", { player: p.id, title: p.job.title });
    return p.stepped_up;
  };

  // ---- a car for the bay -------------------------------------------------------------------------------
  //: A driver with no appointment, their car in the bay: at a repair shop of the city's own, to its
  //: mechanic on shift, when there is no other customer's car there to work on.
  W.cmd_workshop_walk_in = function (pid, { place }) {
    const p = this.player(pid), R = this.R, now = this.clock.real(this.now);
    if (!place?.id || this.bizAt(place.id)) fail("cars come in to the city's own repair shops");
    if (!p.clocked || p.job?.role !== "mechanic" || String(p.job.place.id) !== String(place.id)) fail("clock in here as a mechanic");
    const shop = String(place.id), mine = [...this.workOrders.values()].filter((o) => o.shop === shop);
    if (mine.some((o) => o.active && o.npc)) return { order: null };
    if (now < (p.clocked.walk_in_at || 0)) return { order: null, wait: p.clocked.walk_in_at - now };
    // The last few invoices are kept; older walk-ins, and their cars, are gone.
    const done = mine.filter((o) => o.walk_in && !o.active);
    for (const o of done) this.harm.delete(o.vehicle);
    for (const o of done.slice(0, Math.max(0, done.length - G(this).walk_in_kept))) this.workOrders.delete(o.vehicle);
    const id = `walkin:${this.id("car").slice(4)}`, r = rng("walk-in", shop, id);
    const models = ["economy", "suv", "sedan", "compact_ev", "pickup", "sports"].filter((m) => R.vehicles.models[m]);
    const visitor = { id, vehicle: `veh:${id}`, plate: plateOf(id), name: `${FIRST[hash32(id, "f") % FIRST.length]} ${LAST[hash32(id, "l") % LAST.length]}`,
      model: models[Math.floor(r() * models.length)], shade: r(), indoors: place.id, parkedAt: place.id, door: WALK_IN };
    const { order } = this.cmd_workshop_intake(pid, { place, vehicle: visitor.vehicle, visitor });
    order.walk_in = true;
    p.clocked.walk_in_at = now + G(this).walk_in_s * 1000;
    return { order };
  };

  // ---- what is shown and kept --------------------------------------------------------------------------
  const status = W.enterpriseStatus;
  W.enterpriseStatus = function (p) { return { ...status.call(this, p), career: this.careerOf(p) }; };
  const join = W.cmd_join;
  W.cmd_join = function (pid, args) { const r = join.call(this, pid, args); this.careerOf(this.player(pid)); return r; };
  const fromJSON = CityWorld.fromJSON;
  CityWorld.fromJSON = function (R, o) {
    const w = fromJSON.call(this, R, o);
    for (const p of w.players.values()) {
      // (Another player as a view shows them has no books: nothing to carry over.)
      if (!p.career) p.career = p.vitals ? careerFromTasks(R, p) : freshCareer();
      if (p.job && !p.job.business && !p.job.rank && R.jobs.roles[p.job.role]) p.job.rank = rungOf(R, p.job).id;
    }
    return w;
  };
}
