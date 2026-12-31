// Crime and getting caught (2026-11-24).
//
// Nothing you do is charged because you did it. It is charged when it is caught (rules.json law):
//
//   a camera      with it in its view (the speed cameras: enforcement.mjs) -- a notice by post;
//   an officer    who sees it, near, or arrives at a call and finds you -- you are stopped;
//   a witness     who gets out their phone and talks to 911 for ``call_s`` seconds (10). Cut short
//                 -- you come back at them, they lose their nerve -- and the police never hear of it.
//
// Who calls is weighed by how bad it was: a bystander almost never reports speeding; someone you
// beat up calls once you have gone, even after squaring up to you first. A call sends the nearest
// patrol car from wherever it is (the city's own, on their rounds), siren on, faster than the
// traffic; at the scene it looks for you. On foot, an officer runs you down. Driving, it follows:
// pull over and you are cited, or -- an arrestable crime -- handcuffed, put in the back and taken
// in; drive off and an officer close enough reads your plate (evading, a summons on top), or loses
// you. A victim who saw your face can still name you: a summons by their statement.
//
// The offences themselves are the world's record (offence: what, where, against whom, when);
// ``cmd_report_crime`` / ``cmd_police_stop`` / ``cmd_plate_read`` / ``cmd_police_lost`` are how a
// witness, a camera or an officer bring one to the court. Pure parts: crimeOf, reportOdds,
// callPlan, callStep, pickUnit, sirenSpeed, pursuitStep, stopOutcome, spectatorsFor.
// Tests: tests/city_law.test.mjs.
import { canCome, chargeSeverity, chargedWith, chargesOf, caseById, joinCases, joinable, openBillsOf, owedOn, titleOf } from "./joined-case.mjs";
import { rng } from "./people.mjs";

export { chargeSeverity };

const HOUR = 3_600_000, DAY = 24 * HOUR;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const LAW_COMMANDS = ["report_crime", "police_stop", "plate_read", "police_lost", "after_crash", "pay_case", "court_session", "court_conclude", "court_leave"];

//: A crime's rules (rules.json law.crimes) with its kind, or null.
export function crimeOf(R, kind) { const c = R.law?.crimes?.[kind]; return c ? { kind, ...c } : null; }

//: How likely ``role`` ("victim" | "bystander") is to report ``crime`` to 911: the crime's own
//: weight, a bystander's tilted by how civic and caring they are (temperament.mjs), raised where
//: something drew attention to it (an alarm, a crash's noise). A victim of something done to them
//: reports at its own rate, whatever their temperament: they were the one hurt.
export function reportOdds(R, crime, { role = "bystander", temperament = null, alarm = false } = {}) {
  const c = typeof crime === "string" ? crimeOf(R, crime) : crime;
  if (!c) return 0;
  if (role === "victim") return clamp(c.victim ?? 0, 0, 1);
  const t = temperament || { civic: 0.5, care: 0.5, nerve: 0.5 };
  const lean = 0.55 + 0.9 * ((t.civic ?? 0.5) - 0.5) + 0.35 * ((t.care ?? 0.5) - 0.5) + 0.45;
  return clamp((c.bystander ?? 0) * lean * (alarm ? 1.6 : 1), 0, 1);
}

//: A witness's call, planned once (the same for them every time): whether they call at all
//: (``u`` against reportOdds), how long getting the phone out takes, and whether -- a victim who
//: fought back, or one standing near you -- they wait until you have gone first.
//: ``phone``: whether they carry one (npc-figures.mjs: a pocket to keep it in): without one they
//: cannot call; with one, a bystander calls ``law.phone_lean`` times as readily as the street's
//: average (unknown, null: the average).
export function callPlan(R, crime, { role = "bystander", temperament = null, alarm = false, fought = false, seed = "", phone = null } = {}) {
  const r = rng("call", seed), L = R.law;
  const odds = phone === false ? 0 : clamp(reportOdds(R, crime, { role, temperament, alarm }) * (phone && role !== "victim" ? L.phone_lean ?? 1 : 1), 0, 1);
  const calls = r() < odds;
  const [a, b] = L.phone_out_s;
  return { calls, odds, role, phone_out_s: a + r() * (b - a), wait_gone: role === "victim" || fought, talked_s: 0, state: calls ? "waiting" : "none", t: 0 };
}

//: A call, a step on: "waiting" (for you to go, if they wait), "phone" (getting it out),
//: "talking" (on to 911: ``call_s`` of it gets through), "reported", or "cut" (put away: you
//: came at them, or they were hit again; a cut call starts over from the phone). ``ctx``:
//: {attacker_m: how far you are, harmed: struck again this moment}.
export function callStep(R, call, dt, { attacker_m = Infinity, harmed = false } = {}) {
  const L = R.law;
  if (!call || call.state === "none" || call.state === "reported") return call;
  call.t += dt;
  const close = attacker_m < 2.6;
  if (harmed || (close && call.state === "talking")) { call.state = "phone"; call.talked_s = 0; call.t = 0; call.cut = (call.cut || 0) + 1; return call; }
  if (call.state === "waiting") { if (!call.wait_gone || attacker_m > L.victim_waits_m) { call.state = "phone"; call.t = 0; } return call; }
  if (call.state === "phone") { if (!close && call.t >= call.phone_out_s) { call.state = "talking"; call.talked_s = 0; } return call; }
  if (call.state === "talking") { call.talked_s += dt; if (call.talked_s >= L.call_s) call.state = "reported"; }
  return call;
}

//: The unit sent to ``at``: the nearest patrol car of the city's on its rounds (``units``: [{id,
//: x, z}]), else one out of the district's station (``station``: {x, z}). Never one already busy.
export function pickUnit(units, at, station = null, busy = new Set()) {
  let best = null;
  for (const u of units || []) {
    if (!u || busy.has(u.id) || u.wrecked) continue;
    const d = Math.hypot(u.x - at.x, u.z - at.z);
    if (!best || d < best.d) best = { ...u, d, from: "patrol" };
  }
  if (best) return best;
  return station ? { id: "patrol:station", x: station.x, z: station.z, d: Math.hypot(station.x - at.x, station.z - at.z), from: "station" } : null;
}

//: How fast a car with its siren on goes on a street whose limit is ``limit_ms``: the traffic's
//: pace times the dispatch's factor, inside its bounds (rules.json law.dispatch.siren_ms).
export function sirenSpeed(R, limit_ms) {
  const D = R.law.dispatch, [lo, hi] = D.siren_ms;
  return clamp((limit_ms || 11) * D.traffic_factor, lo, hi);
}

//: A pursuit, a step on. ``P``: {t, plate_s, far_s, still_s}; ``s``: {gap_m (officer to you),
//: driving, speed (yours, m/s), sees (in sight)}. What came of it: "plate" (read, once), "lost",
//: "pulled_over" (stopped near them), "caught" (on foot, a hand on you) -- or null.
export function pursuitStep(R, P, dt, s) {
  const Q = R.law.pursuit;
  P.t += dt;
  if (s.driving) {
    if (s.sees && s.gap_m <= Q.plate_m && s.speed > 1) P.plate_s += dt;
    if (!P.plate && P.plate_s >= Q.plate_s) { P.plate = true; return "plate"; }
    if (s.speed < Q.pull_over_ms && s.gap_m < 45) P.still_s += dt; else P.still_s = 0;
    if (P.still_s >= (s.pull_over_s ?? Q.pull_over_s)) return "pulled_over";
  } else if (s.gap_m <= Q.catch_m) return "caught";
  if (s.gap_m > Q.lose_m || !s.sees) P.far_s += dt; else P.far_s = Math.max(0, P.far_s - dt);
  if (P.far_s >= Q.lose_s || P.t >= Q.give_up_s) return "lost";
  return null;
}

//: What a stop comes to: an arrest for anything arrestable (or for running), else a citation.
export function stopOutcome(R, offences, { resisting = false } = {}) {
  return resisting || offences.some((o) => crimeOf(R, o.crime)?.arrestable) ? "arrest" : "cite";
}

//: How many come to watch a hearing (none for a ticket, a full house for a killing), out of
//: ``seats``, the same for a case every time.
export function spectatorsFor(R, severity, seed, seats = Infinity) {
  const S = R.law.spectators, base = S.by_severity[clamp(Math.round(severity), 0, S.by_severity.length - 1)] || 0;
  if (!base) return 0;
  const u = rng("gallery", seed)();
  return Math.min(seats, Math.max(0, Math.round(base * (1 - S.spread + 2 * S.spread * u))));
}

// ---- the world's part --------------------------------------------------------------------------
export function installLaw(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const life = (w) => (w.R.law.offence_life_min ?? 180) * 60_000;
  const openOf = (w, p) => { const now = w.now; p.offences = (p.offences || []).filter((o) => !o.closed && now - o.at < life(w)); return p.offences; };
  const named = (w, p, ids) => { const all = openOf(w, p); const out = (ids || []).map((id) => all.find((o) => o.id === id)).filter(Boolean); if (!out.length) fail("no such offence of yours"); return out; };

  //: An offence done: kept (the last 20, a few game hours) until it is caught, or forgotten.
  //: ``data``: {npc: {id, name}, vehicle: {id, plate, owner}, x, z, memo, injury, care_bill, alarm}.
  //: ``inv``: the police investigation it belongs to. It is the same one for as long as something of it is
  //: still open (not charged, and not forgotten); an officer's stop ends it.
  W.offence = function (p, crime, data = {}) {
    const c = crimeOf(this.R, crime);
    if (!c) throw new CityError(`no such crime: ${crime}`);
    if (!p.inv || !openOf(this, p).some((q) => q.inv === p.inv)) p.inv = this.id("inv");
    const o = { id: this.id("off"), crime, severity: c.severity, at: this.now, x: data.x ?? p.x ?? 0, z: data.z ?? p.z ?? 0,
      npc: data.npc ? { id: data.npc.id, name: data.npc.name || null, role: data.npc.role || null } : null,
      vehicle: data.vehicle ? { id: data.vehicle.id || null, plate: data.vehicle.plate || null, owner: data.vehicle.owner || null } : null,
      memo: data.memo || c.label, care_bill: data.care_bill || 0, alarm: Boolean(data.alarm), reported: null, closed: null, inv: p.inv };
    (p.offences ||= []).push(o);
    if (p.offences.length > 20) p.offences.shift();
    this.log("offence", { player: p.id, crime, severity: c.severity });
    return o;
  };
  //: Hitting someone with your car (rules.json law.hit_person): a fine and a day in court, or running them
  //: down, an arrest. ``why`` it is the graver one ("hurt", "again", "chase", "left"), or null.
  const HITS = ["hit_pedestrian", "vehicular_assault"], F = (w) => w.R.fmt(w.R.fines.hit_pedestrian);
  const GRAVE = { hurt: ["", "They are badly hurt. If this is reported, the police will arrest you."], again: [", and not for the first time", "It is not the first time you hit someone. If this is reported, the police will arrest you."],
    chase: [" during a police chase", "You hit someone while the police were after you. That is an arrest."], left: [", and driving off", "You left someone you hit. If this is reported, the police will arrest you."] };
  //: Charged with hitting someone before, within the years the city's record checks look back
  //: (business.law.record_years); not when the court let you off.
  W.hitBefore = function (p) {
    const since = this.now - this.R.business.law.record_years * 365 * DAY, apart = 2 * this.now - this.afterReal(this.R.law.hit_person.go_s * 1000);   // (two people in the one accident are one)
    return (p.offences || []).some((o) => HITS.includes(o.crime) && o.reported && !o.closed && o.at < apart)
      || [...this.cases.values()].some((c) => c.pid === p.id && chargedWith(c, HITS) && c.opened >= since && !["acquitted", "dismissed"].includes(c.verdict?.outcome));
  };
  W.hitPerson = function (p, npc, { speed, injury, dead = false, vehicle = null }) {
    const why = dead || injury.severity >= this.R.law.hit_person.grave_injury ? "hurt" : this.hitBefore(p) ? "again" : null, mph = Math.round(speed * 2.237), who = npc.name || "someone";
    const o = this.offence(p, why ? "vehicular_assault" : "hit_pedestrian", { npc, vehicle, memo: why ? `running down ${npc.name || "a pedestrian"} at ${mph} mph: ${injury.type}${GRAVE[why][0]}` : `hitting ${who} with your car at ${mph} mph: ${injury.type}` });
    return { id: o.id, crime: o.crime, severity: o.severity, advice: why ? GRAVE[why][1] : "Stop and wait here. If you drive off, the police can arrest you." };
  };
  const light = (o) => o.crime === "hit_pedestrian" && !o.stayed;
  const graver = (w, o, why) => { const c = crimeOf(w.R, "vehicular_assault"); Object.assign(o, { crime: c.kind, severity: c.severity, memo: `${o.memo.replace(/^hitting (.*) with your car at/, "running down $1 at")}${GRAVE[why][0]}` }); };
  //: After it: you stopped and waited (``stayed``), or you left, or the police were after you as it was
  //: done (``chased``). ``officer``: one of them is with you, or on the way to you, and writes it up.
  W.cmd_after_crash = function (pid, { offence, stayed = false, chased = false, officer = false }) {
    const p = this.player(pid), [o] = named(this, p, [offence]);
    if (o.crime === "hit_pedestrian" && !o.stayed && !stayed) {
      graver(this, o, chased ? "chase" : "left");
      return { left: true, dispatch: Boolean(o.reported), offence: { id: o.id, crime: o.crime, severity: o.severity }, advice: GRAVE[chased ? "chase" : "left"][1] };
    }
    if (o.crime !== "hit_pedestrian") return { offence: { id: o.id, crime: o.crime, severity: o.severity } };
    o.stayed = this.now;
    if (o.reported && !officer) return { stayed: true, ...this.fineForHit(p, o) };
    return { stayed: true, advice: `You stopped and waited, so no arrest. If it is reported, it is a ${F(this)} fine and a day in court. You can go.` };
  };
  W.fineForHit = function (p, o) {
    const by = o.reported?.by, b = this.charge(p, o, [by === "victim" ? "the victim's statement" : by === "police" ? "a patrol officer's report" : by === "camera" ? "camera" : "witness"]);
    return { mailed: b.amount, bill: b.id, court: this.cases.get(b.case)?.court ?? null, advice: `Fined ${this.R.fmt(b.amount)} for hitting ${o.npc?.name || "someone"} with your car, with a day in court. Pay it, get a lawyer, or contest it in court: see your messages.` };
  };

  //: Charged: its fine (a case: pay, contest, a lawyer), the care of whoever was hurt billed to you.
  W.charge = function (p, o, evidence, { fled = false, payer = null } = {}) {
    const c = crimeOf(this.R, o.crime), kind = fled && c.fled ? c.fled : c.fine;
    const bill = this.fine(p, kind, `${o.memo[0].toUpperCase()}${o.memo.slice(1)}${o.npc?.name && !o.memo.includes(o.npc.name) ? ` (${o.npc.name})` : ""}${o.vehicle?.plate ? ` (${o.vehicle.plate})` : ""}`, evidence, `crime:${o.id}`, payer);
    if (o.care_bill > 0) this.billing.issue({ payer: payer || p.account, payee: "business:hospital", kind: "restitution", amount: o.care_bill, memo: `Care for ${o.npc?.name || "the one hurt"}`, at: this.now, due_days: 30, penalties: [Math.round(o.care_bill * 0.1)], key: `crime:${o.id}:care` });
    o.closed = this.now; o.bill = bill.id;
    // (Who was hurt, for the hearing; and all of one investigation is one case.)
    const k = this.cases.get(bill.case);
    if (k && k.bill === bill.id && !k.charges) k.charges = [{ ...chargesOf(k)[0], harmed: o.npc ? { id: o.npc.id, name: o.npc.name } : null }];
    if (o.inv) this.sameMatter(p, bill, o.inv);
    if (c.summons) summon(this, bill, this.R.business.law.summons_days);
    return bill;
  };
  //: ``bill``'s case put with what is already charged from the same investigation, if that is still to be heard.
  W.sameMatter = function (p, bill, inv) {
    const c = this.cases.get(bill.case); if (!c || !joinable(c)) return c || null;
    c.inv ||= inv;
    return joinCases(this, [...this.cases.values()].filter((q) => q.pid === c.pid && q.inv === c.inv));
  };
  //: Several offences brought by one officer, or one search, are one matter, whenever each was done.
  const oneMatter = (list) => { const inv = list.map((o) => o.inv).find(Boolean); if (inv) for (const o of list) o.inv = inv; return inv || null; };
  //: A case's fines, all of them or as far as your money goes.
  W.cmd_pay_case = function (pid, { case: cid, bill = null }) {
    const p = this.player(pid), c = caseById(this, cid || this.billing.bills.get(bill)?.case);
    if (!c || c.pid !== pid) fail("not your case");
    const open = openBillsOf(this, c, p.account); if (!open.length) fail("there is nothing to pay on that case");
    if (this.ledger.balance(p.account) <= 0) fail("nothing to pay it with");
    let paid = 0;
    for (const b of open) { if (this.ledger.balance(p.account) <= 0) break; const was = b.owed; this.cmd_pay_bill(pid, { bill: b.id }); paid += was - b.owed; }
    return { case: c.id, paid, owed: owedOn(this, c, p.account), balance: this.ledger.balance(p.account) };
  };

  //: A court date for a case ``days`` on, as a summons.
  const summon = (w, bill, days) => { const c = w.cases.get(bill.case); if (!c) return null; c.court = Math.max(c.court || 0, w.courtTime(days, c.id)); c.summons = true; bill.due = Math.max(bill.due, c.court + DAY); for (const b of openBillsOf(w, c)) b.due = Math.max(b.due, c.court + DAY); return c; };

  //: A day in court asked for by you, for a fine that is not settled by post (world.mjs cmd_contest): the
  //: summons it would become if you left it unpaid, without the penalty. Null for a matter that is no charge.
  W.askForCourt = function (p, bill) {
    const c = bill.case ? this.caseOf(p, bill.case) : (this.R.business.law.charges[bill.kind] || "civil") === "civil" ? null : this.openCase(p, bill);
    return c && c.class !== "civil" ? summon(this, bill, this.R.business.law.summons_days) : null;
  };

  //: Brought to the police: by a witness who got through (``call_s``, at least the law's), a
  //: victim, a camera, or an officer who saw it. ``plate``: the plate they read. What comes of it:
  //: a notice by post (a traffic matter with the plate known: the fine, nothing more) or a patrol
  //: sent ({dispatch: true}).
  W.cmd_report_crime = function (pid, { offence, by = {}, call_s = 0, plate = null }) {
    const p = this.player(pid), [o] = named(this, p, [offence]), L = this.R.law, c = crimeOf(this.R, o.crime);
    if (!["witness", "victim", "camera", "police"].includes(by.kind)) fail("who saw it?");
    if ((by.kind === "witness" || by.kind === "victim") && !(call_s >= L.call_s)) fail("the call did not get through");
    if (o.reported) return { offence: o.id, already: true, dispatch: false };
    o.reported = { by: by.kind, name: by.name || null, at: this.now, plate: Boolean(plate && c.plate) };
    this.log("reported", { player: pid, crime: o.crime, by: by.kind });
    // (Someone hit by your car: a fine by post once you have stopped and waited; until then nobody knows what it is.)
    if (o.crime === "hit_pedestrian" && by.kind !== "police") return o.stayed ? { offence: o.id, dispatch: false, ...this.fineForHit(p, o) } : { offence: o.id, dispatch: false, waiting: true };
    if (o.reported.plate && c.severity <= 2 && by.kind !== "police") {
      const v = o.vehicle?.id ? this.registry.get?.(o.vehicle.id) : null;
      const bill = this.charge(p, o, [by.kind === "camera" ? "camera" : `${by.kind === "victim" ? "the other driver" : "a witness"}'s report of the plate`], { payer: v?.owner || null });
      return { offence: o.id, dispatch: false, mailed: bill.amount, bill: bill.id };
    }
    return { offence: o.id, dispatch: by.kind === "police" || c.severity >= L.dispatch.from_severity };
  };
  //: Stopped by an officer: each offence cited; arrested for an arrestable one (or for running):
  //: booked, a court date set, and home. ``resisting``: you drove or ran off first.
  W.cmd_police_stop = function (pid, { offences = [], outcome = "cite", resisting = false, officer = null }) {
    const p = this.player(pid), list = named(this, p, offences), L = this.R.law;
    if (resisting) for (const o of list) if (light(o)) graver(this, o, "left");
    const want = stopOutcome(this.R, list, { resisting });
    if (outcome === "arrest" && want !== "arrest") fail("nothing there to arrest you for");
    const who = officer?.name ? `Officer ${officer.name}` : "the arresting officer", inv = oneMatter(list);
    const bills = list.map((o) => this.charge(p, o, [`${who}'s report`, ...(o.reported?.by === "victim" ? ["the victim's statement"] : o.reported?.by === "witness" ? ["witness"] : [])]));
    if (resisting) bills.push(this.fine(p, "evading", "Evading a police officer", [`${who}'s report`, "the pursuit's record"], `evading:${pid}:${Math.floor(this.now / 60000)}`));
    if (inv) for (const b of bills) this.sameMatter(p, b, inv);
    p.inv = null;          // (that investigation is over: what you do from now on is another)
    let court = null;
    if (want === "arrest" || outcome === "arrest") {
      for (const b of bills) { const c = summon(this, b, L.arrest.court_days); if (c) { c.arrested = true; court = court ? Math.min(court, c.court) : c.court; } }
      (p.record ||= []).push({ charge: list.map((o) => crimeOf(this.R, o.crime).fine).join(", "), class: "criminal", outcome: "arrested", at: this.now });
      if (p.driving) p.driving = null;
      this.log("arrest", { player: pid, offences: list.map((o) => o.crime) });
    }
    // (Written up, with a day in court: hitting someone with your car.)
    else for (const b of bills) { const at = this.cases.get(b.case)?.court; if (at) court = court ? Math.min(court, at) : at; }
    const fines = bills.map((b) => ({ bill: b.id, kind: b.kind, amount: b.amount, memo: b.memo || null })), total = bills.reduce((s, b) => s + b.amount, 0);
    // Arrested: held until arraignment, told as what happened inside (injury.mjs W.custody).
    const custody = (want === "arrest" || outcome === "arrest") && this.custody ? this.custody(p, list.map((o) => o.crime), { fines, total, court }) : null;
    return { outcome: want, fines, total, court, custody, home: p.home ? { building: p.home.building ?? null, x: p.home.x ?? null, z: p.home.z ?? null } : null };
  };
  //: You drove off, and an officer read the plate: each offence by post to the plate's owner, and
  //: evading on top -- a summons to court.
  W.cmd_plate_read = function (pid, { offences = [], officer = null }) {
    const p = this.player(pid), list = named(this, p, offences), L = this.R.law;
    for (const o of list) if (light(o)) graver(this, o, "left");
    const car = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null, payer = car?.owner || null;
    const who = officer?.name ? `Officer ${officer.name}` : "a patrol officer", inv = oneMatter(list);
    const bills = list.map((o) => this.charge(p, o, [`${who} read the plate`], { fled: true, payer }));
    const evading = this.fine(p, "evading", `Evading a police officer${car?.attrs?.plate ? ` (${car.attrs.plate})` : ""}`, [`${who} read the plate`, "the pursuit's record"], `evading:${pid}:${Math.floor(this.now / 60000)}`, payer);
    if (inv) this.sameMatter(p, evading, inv);
    const c = summon(this, evading, this.R.business.law.summons_days);
    return { fines: [...bills, evading].map((b) => ({ bill: b.id, kind: b.kind, amount: b.amount })), court: c?.court ?? null };
  };
  //: They lost you. A victim who saw your face names you (a summons by their statement); the rest
  //: is left unsolved.
  //: A registered weapon (arms.mjs) names its buyer: they come to the door for a grave crime, else
  //: a summons. ``post``: nobody was in when they came.
  W.cmd_police_lost = function (pid, { offences = [], post = false }) {
    const p = this.player(pid), list = named(this, p, offences), out = [];
    oneMatter(list);
    for (const o of list) {
      const gun = o.weapon && (this.arms || []).find((r) => r.serial === o.weapon && r.buyer === p.id);
      if (gun && !post && o.severity >= this.R.crime.arms.door_from) { out.push({ door: true, offence: o.id, crime: o.crime, severity: o.severity, item: gun.item }); continue; }
      if (gun) { const b = this.charge(p, o, [`the ${this.R.items[gun.item]?.name.toLowerCase() || gun.item} used, sold to ${gun.name}`]), c = summon(this, b, this.R.business.law.summons_days); out.push({ bill: b.id, amount: b.amount, court: c?.court ?? null, item: gun.item }); continue; }
      if (o.npc && o.reported?.by === "victim" && o.severity >= 3) { const b = this.charge(p, o, ["the victim's statement"]); const c = summon(this, b, this.R.business.law.summons_days); out.push({ bill: b.id, amount: b.amount, court: c?.court ?? null }); }
      else o.closed = this.now;
    }
    return { named: out };
  };

  // ---- in the courtroom ----------------------------------------------------------------------
  //: Into court for a hearing of yours: any time from the summons to three hours after its date
  //: (attend_hours), wherever you were (the courthouse is out of the district: you are taken there). The trial
  //: opens with you present; what is shown (the trial's file) is played in the room.
  //: ``start: false``: you are only let in. Nothing is heard until you sit down at your table
  //: (court-session.mjs), and until then you may leave again and nothing has happened.
  W.cmd_court_session = function (pid, { case: cid, start = true }) {
    const p = this.player(pid), L = this.R.business.law, c = this.caseOf(p, caseById(this, cid)?.id ?? cid);
    if (!c.court) fail("that case has no court date");
    // (Any time from the summons to the hearing's end: you are heard when you come.)
    const [, to] = L.attend_hours;
    // (Once its hour has gone the court still sits on it, until it is decided: trial.mjs.)
    const sitting = c.trial && this.trials?.get(c.trial);
    if (this.now > c.court + to * HOUR && !(sitting && !sitting.verdict)) fail("the hearing has been held");
    const about = { case: c.id, title: titleOf(c), charge: c.charge, severity: chargeSeverity(this.R, c.charge), charges: chargesOf(c).map((q) => ({ charge: q.charge, class: q.class, memo: q.memo, harmed: q.harmed || null })), harmed: canCome(this, c), lawyer: c.lawyer ? { id: c.lawyer.id, name: c.lawyer.name, firm: c.lawyer.firm, title: c.lawyer.title } : null, second: c.second || null };
    const told = (f) => ({ judge: f.judge, prosecutor: f.prosecutor, defence: f.defence, accused: f.accused, charge: f.charge, script: f.script, score: f.score, exhibits: f.exhibits.map((e) => ({ id: e.id, side: e.side, title: e.title, kind: e.kind, clear: e.data?.clear, saw: e.data?.saw, sure: e.data?.sure, witness: e.data?.witness || null })) });
    // (Who is in the room before it begins is who will be there when it does: the same file, not opened yet.)
    if (!start) { p.in_court = { case: c.id, trial: null, since: this.now }; const open = c.trial && this.trials?.get(c.trial); return { ...about, waiting: true, trial: open?.id || null, priors: this.priorsOf(p), file: told(open ? open.file : this.fileOf(c)) }; }
    c.present = true;
    if (!c.trial) { c.court = Math.min(c.court, this.now); this.trialStep(false); }
    const t = this.trials?.get(c.trial);
    if (!t) fail("the court could not open the case");
    p.in_court = { case: c.id, trial: t.id, since: this.now };
    return { ...about, trial: t.id, priors: t.priors, file: told(t.file) };
  };
  //: The hearing heard: the jury in the room goes out, comes back, and the judge rules (trial.mjs
  //: rule: any juror of the city's who has given a verdict counts; the bench on the evidence
  //: otherwise), and the sentence is carried out.
  W.cmd_court_conclude = function (pid, { case: cid }) {
    const p = this.player(pid), c = caseById(this, cid);
    if (!c || c.pid !== pid) fail("not your case");
    const t = this.trials?.get(c.trial);
    if (!t) fail("there is no trial to conclude");
    const v = this.rule(t);
    p.in_court = null;
    return { verdict: v.verdict, by: v.by, outcome: v.outcome, name: v.name, owed: owedOn(this, c), days: v.outcome === "jail" ? p.released?.days ?? null : null, title: titleOf(c), counts: chargesOf(c).length, released: p.released || null, record: (p.record || []).slice(-3) };
  };
  //: You go out of the courtroom. Before the hearing has begun nothing has happened: the case waits
  //: for its hour, or for you. In the middle of it, it is decided without you (trial.mjs rule: what
  //: is said for you counts for half).
  W.cmd_court_leave = function (pid, { case: cid }) {
    const p = this.player(pid), c = caseById(this, cid);
    p.in_court = null;
    if (!c || c.pid !== pid) fail("not your case");
    const t = c.trial && this.trials?.get(c.trial);
    if (!t || t.verdict || !c.present) return { left: true, decided: Boolean(t?.verdict), court: c.court };
    c.present = false; c.walked_out = this.now;
    return { left: true, decided: true, ...this.cmd_court_conclude(pid, { case: c.id }) };
  };
}
