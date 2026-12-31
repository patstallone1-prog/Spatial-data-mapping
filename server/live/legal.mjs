// Fines, lawyers and court for the player in Unreal (play test, 29 December 2026: "a court summons gave me a
// button to pay the fine but I couldn't find any way to hire a lawyer and the link to go to the court
// didn't come"). The rules are the web's (docs/city/enterprise.mjs, law.mjs, trial.mjs); this says them and
// asks for them, in one place, for the phone, the messages, the to-do list and the pop-up alike.
//
//   casesOf(play) -> [{id, what, why, seen, state, owed, due, dueText, court, lawyer, lawyers, can, cost, lines}]
//     state    "fined" (a fine, no court date) | "court" (a day in court is set) | "open" (contested, heard by post)
//     owed     in the ledger's cents (R.fmt says it);  due, court.at: the city's clock (ms);  dueText, court.when: said
//     court    {name, address, x, z, at, when, enterable, now} or null. ``x``, ``z`` are null: the courthouse is
//              outside the map, and "go" takes you there and back. ``now``: they are hearing it at this moment
//     lawyer   {id, name, fee, title} or null
//     lawyers  [{id, name, fee, what, free, off}]: ``off`` says why not this one (too dear, only for the poor)
//     can      {pay, contest, hire, go};  cost {pay, contest, hire, go}: what each costs or risks, one sentence
//   lawAct(play, act, id, arg) -> {ok, said | error}      act "pay" | "contest" | "hire" (arg: the lawyer's id) | "go"
//     "hire" with no lawyer named asks which, in the pop-up.
//   askCase(play, id)        the pop-up on a case (choices.mjs)
//   lawButtons(w, p, c)      the same answers as buttons: [{id: "law|go|<case>", word}, ...]
//   lawPress(play, id)       what such a button does: "law|ask|<case>" opens the pop-up. play.mjs press and pick
//                            send every "law|..." here, so any page of the phone may use them.
import { evidenceScore, lawyersAt, oddsLabel, verdictWeights } from "../../docs/city/enterprise.mjs";
import { billsOf, caseById, chargeName, chargesOf, gravityOf, openBillsOf, plain, titleOf } from "../../docs/city/joined-case.mjs";
import { ask } from "./choices.mjs";

const HOUR = 3_600_000;
//: How often the cases are looked at for something to tell you (ms).
const LOOK_MS = 1000;
//: What you did, in plain words (what each charge is called: joined-case.mjs).
const WHY = {
  speeding: "You drove well over the speed limit.", speed_camera: "You drove well over the speed limit.",
  red_light: "You drove through a red light.",
  unsafe_driving: "You drove into another car, and you were the faster one.",
  hit_and_run: "You hit a car and drove away instead of stopping.",
  hit_pedestrian: "You hit someone with your car. They are not badly hurt, and you did not drive off.",
  vehicular_assault: "You hit a person with a car.",
  evading: "They told you to stop, and you kept going.",
  hov_violation: "You drove in the carpool lane with too few people in the car.", toll_evasion: "You crossed without paying the toll.",
  parking: "Your car stood where or when it may not.", illegal_parking: "Your car stood where it may not.", tow: "Your car was towed for unpaid parking tickets.",
  jaywalking: "You crossed where you may not.", theft: "You took something that is not yours.", battery: "You hit someone.", assault: "You attacked someone with a weapon.",
  attempted_murder: "You nearly killed someone.", burglary: "You broke in to steal.", robbery: "You took money by force or fear.",
  vandalism: "You broke something that is not yours.", threat: "You threatened someone.", trespass: "You went in where you may not.",
};
const ODDS = { likely: "good", even: "about even", unlikely: "poor" };
//: A weekday alone is a day of the coming week; further off, the date is said too ("Mon" for a bill due in three weeks reads as today).
const whenOf = (R, at, now) => new Date(at).toLocaleString("en-US", { timeZone: R.clock?.zone || "America/Los_Angeles", weekday: "short", ...(at - now > 6 * 24 * HOUR ? { month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit" });

//: The city's own law offices, from the places the world was given. The lawyers in them are the city's:
//: always there, whoever is playing (enterprise.mjs lawyersAt).
const OFFICES = new WeakMap();
function officesOf(w) {
  const all = w?.refusePlaces?.() || [];
  if (!OFFICES.has(all)) OFFICES.set(all, all.filter((q) => [...(q.keys || [])].includes("shop:law_office")));
  return OFFICES.get(all);
}
const oddsOf = (w, p, c, skill) => ODDS[oddsLabel(w.R, verdictWeights(w.R, { skill, evidence: c.evidence, priors: w.priorsOf(p), criminal: c.class === "criminal" }))];

//: Every lawyer in the city who takes this kind of case, by phone: the free one first, then the cheapest.
export function lawyersFor(w, p, c) {
  const R = w.R, L = R.business.law, out = [], purse = w.purse(p);
  for (const place of officesOf(w)) for (const l of lawyersAt(R, place, w.tenantNames)) {
    if (!l.takes.includes(c.class)) continue;
    const fee = w.lawyerPrice(p, l, c), poor = L.roles.public.means_under.balance;
    const off = l.role === "public" ? (purse.total >= poor ? `Only for people with less than ${R.fmt(poor)}` : null) : Math.max(purse.cash, purse.card) < fee ? `You need ${R.fmt(fee)}` : null;
    out.push({ id: l.id, name: l.name, fee, free: fee === 0, odds: oddsOf(w, p, c, l.skill), title: l.title,
      what: `${l.title}, ${l.years} year${l.years === 1 ? "" : "s"}, won ${l.record.wins} of ${l.record.cases}. Your chances: ${oddsOf(w, p, c, l.skill)}`, off });
  }
  return out.sort((a, b) => Boolean(a.off) - Boolean(b.off) || a.fee - b.fee);
}

//: What can be done about a case now, and what it costs or risks.
function standing(w, p, c, bill) {
  const R = w.R, L = R.business.law, now = w.now, t = c.trial ? w.trials?.get(c.trial) : null;
  // (Several charges, one case: what is owed on it is all its fines.)
  const open = chargesOf(c).length > 1 ? openBillsOf(w, c, p.account) : bill?.status === "open" && bill.payer === p.account ? [bill] : [];
  const yours = open.length > 0, owed = open.reduce((s, b) => s + b.owed, 0), card = w.purse(p).card;
  const sitting = Boolean(t && !t.verdict), enterable = Boolean(c.court && !c.verdict && (sitting || now <= c.court + L.attend_hours[1] * HOUR));
  const grave = Boolean(c.court) && c.class === "criminal" && gravityOf(R, c) >= (L.sentencing?.tried_from_severity ?? 99);
  const can = { pay: owed > 0 && card > 0, contest: yours && !c.court && !bill?.hearing, hire: !c.lawyer && !c.verdict && !sitting && c.id !== null, go: enterable };
  const post = w.contestedByPost?.(bill);
  const cost = {
    pay: owed > card ? `${R.fmt(card)} now, all you have on your card. ${R.fmt(owed - card)} is left to pay later.` : grave ? "Pays the fine only. This one still goes to court." : c.class === "criminal" ? "Ends the case, but it goes on your record." : "Ends the case.",
    contest: post ? `Free. Heard by post in ${R.enforcement.contest.hearing_days} days, and dropped if they have too little proof.` : `Free. You get a day in court, about ${L.summons_days} days from now.`,
    hire: "They speak for you in court. Better chances than alone.",
    go: (c.class === "criminal" ? "" : "Contest it before the judge. ") + (c.lawyer ? `With ${c.lawyer.name}. Chances: ${oddsOf(w, p, c, c.lawyer.skill)}.` : `Alone, with no lawyer. Chances: ${oddsOf(w, p, c, L.self_skill)}.`),
  };
  return { owed, can, cost, enterable, sitting, grave };
}
function describe(w, p, c, bill, { lawyers = true } = {}) {
  const R = w.R, C = R.business.law.courthouse, S = standing(w, p, c, bill), all = chargesOf(c), what = titleOf(c), why = all.length > 1 ? "" : WHY[c.charge] || "";
  const state = c.court ? "court" : bill?.hearing ? "open" : "fined", list = lawyers && S.can.hire ? lawyersFor(w, p, c) : [];
  const from = [...(c.sources || bill?.evidence || [])][0], seen = from ? `Proof: ${String(from)}.` : "";
  const court = c.court ? { name: C.name, address: C.address, x: null, z: null, at: c.court, when: whenOf(R, c.court, w.now), enterable: S.enterable, now: S.sitting || (S.enterable && w.now >= c.court - HOUR) } : null;
  // (Each charge by its name with what it is about, and what it costs: one case, one hearing.)
  const each = all.length > 1 ? all.map((q) => { const b = w.billing.bills.get(q.bill), owe = b?.status === "open" ? ` ${R.fmt(b.owed)}.` : b?.status === "paid" ? " Paid." : ""; return `${chargeName(q.charge)}${q.harmed?.name ? `: ${q.harmed.name}` : ""}.${owe}`; }) : [];
  if (each.length > 4) each.splice(3, Infinity, `And ${all.length - 3} more.`);
  const due = S.owed ? Math.min(...(all.length > 1 ? openBillsOf(w, c, p.account) : [bill]).map((b) => b.due)) : null;
  const lines = [...(all.length > 1 ? [`${all.length} charges, heard together as one case.`, ...each, seen] : [why, [c.memo ? `${plain(c.memo)}.` : "", seen].filter(Boolean).join(" ")]),
    court ? (court.now ? "The court is hearing it now. If you stay away, it is decided without you." : `Court: ${court.when}, ${C.address}. You can also go now. Stay away, and it is decided without you.`)
      : bill?.hearing ? `Contested. They decide ${whenOf(R, bill.hearing, w.now)}: you need not be there.` : S.owed ? `Pay by ${whenOf(R, due, w.now)}. After that it costs more, and then goes to court.` : "",
    c.lawyer ? `Your lawyer: ${c.lawyer.name}${c.second ? `, with ${c.second.name}` : ""}.` : ""].filter(Boolean);
  return { id: c.id ?? `bill:${bill.id}`, bill: bill?.id || null, was: c.was || [], charges: all.map((q) => ({ charge: q.charge, name: chargeName(q.charge), bill: q.bill, harmed: q.harmed || null })), what, why, seen, memo: c.memo || "", state, owed: S.owed, due, dueText: due ? whenOf(R, due, w.now) : "", court,
    lawyer: c.lawyer ? { id: c.lawyer.id, name: c.lawyer.name, fee: c.lawyer.price, title: c.lawyer.title } : null, lawyers: list, can: { ...S.can, hire: S.can.hire && (!lawyers || list.length > 0) }, cost: S.cost, lines };
}
//: A fine no case was opened for (a camera's, a parking ticket) is one all the same: the case it would be.
const TICKETS = (R, kind) => R.business.law.charges[kind] === "traffic";
const caseLike = (w, p, bill) => ({ id: `bill:${bill.id}`, bill: bill.id, charge: bill.kind, class: "traffic", memo: bill.memo, evidence: evidenceScore(w.R, bill.evidence), sources: bill.evidence || [], priors: w.priorsOf(p), court: null, lawyer: null, verdict: null, trial: null });

//: Your open cases, the ones with a day in court first, then by when they fall due.
export function casesIn(w, p, opts = {}) {
  if (!w?.cases || !p || !w.billing || !w.R) return [];
  const out = [];
  for (const c of w.cases.values()) {
    if (c.pid !== p.id || c.closed || c.verdict) continue;
    const bill = w.billing.bills.get(c.bill) || null;
    // (Somebody else's car: its owner has the fine, and there is nothing for you to do until there is a court date.)
    if (!c.court && !openBillsOf(w, c, p.account).length) continue;
    out.push(describe(w, p, c, bill, opts));
  }
  for (const b of w.billing.bills.values()) if (b.status === "open" && b.payer === p.account && !b.case && TICKETS(w.R, b.kind)) out.push(describe(w, p, caseLike(w, p, b), b, opts));
  return out.sort((a, b) => (a.court ? 0 : 1) - (b.court ? 0 : 1) || (a.court?.at ?? a.due ?? 0) - (b.court?.at ?? b.due ?? 0));
}
export const casesOf = (play, opts = {}) => casesIn(play.world?.(), play.self?.(), opts);
const caseBy = (play, id, opts) => casesOf(play, opts).find((c) => c.id === id || c.bill === id || c.was.includes(id) || c.charges.some((q) => q.bill === id)) || null;

export async function lawAct(play, act, id, arg = null) {
  const c = caseBy(play, String(id)), R = play.R, F = R.fmt, no = (error) => ({ ok: false, error });
  if (!c) return no("That case is closed.");
  const send = async (command, args) => { const r = await play.send(command, args); if (play.fresh) await play.fresh(); play.phoneAt = -Infinity; return r; };
  if (act === "pay") {
    if (!c.can.pay) return no(c.owed ? "There is no money on your Kerbcard. Put cash on it at a cash machine." : "There is nothing to pay.");
    const many = c.charges.length > 1, r = await send(many ? "pay_case" : "pay_bill", many ? { case: c.id } : { bill: c.bill }); if (!r.ok) return no(plain(r.error));
    const left = many ? r.owed : r.bill?.owed;
    if (left > 0) return { ok: true, said: `Paid what you had. ${F(left)} is still owed.` };
    return { ok: true, said: caseBy(play, c.id) ? many ? "The fines are paid. You still have to go to court for this one." : "The fine is paid. You still have to go to court for this one." : "Paid. The case is closed." };
  }
  if (act === "contest") {
    if (!c.can.contest) return no(c.court ? "It is going to court already." : "You have contested it already.");
    const open = c.charges.map((q) => q.bill).find((b) => play.world().billing.bills.get(b)?.status === "open") || c.bill, r = await send("contest", { bill: open }); if (!r.ok) return no(plain(r.error));
    return { ok: true, said: r.court ? `You have a day in court: ${whenOf(R, r.court, play.world().now)}. You can also go now, or get a lawyer first.` : `Contested. They decide ${whenOf(R, r.hearing, play.world().now)}, and write to you.` };
  }
  if (act === "hire") {
    if (!c.can.hire) return no(c.lawyer ? `${c.lawyer.name} has this case already.` : "It is too late for a lawyer: the court is hearing it.");
    if (!arg) return askLawyer(play, c);
    const l = c.lawyers.find((q) => q.id === arg); if (!l) return no("That lawyer does not take this case.");
    if (l.off) return no(`${l.off}.`);
    const r = await send("hire_lawyer", { place: { id: l.id.split(":")[1] }, lawyer: l.id, ...(c.id.startsWith("bill:") ? { bill: c.bill } : { case: c.id }), remote: true }); if (!r.ok) return no(plain(r.error));
    return { ok: true, said: `${l.name} has your case${r.price ? `, for ${F(r.price)}` : ", for free"}. Court: ${whenOf(R, r.case.court, play.world().now)}, or go now: it is under Legal on your phone.` };
  }
  if (act === "go") {
    if (!c.can.go) return no("There is no day in court for this one yet. Contest it, or get a lawyer.");
    const busy = play.courtroom.active ? "You are in court." : play.car.active || play.riding ? "Get out of the car first." : play.police.locked || play.police.chase?.on ? "Not with the police after you." : play.hold || play.moment ? "Not now." : play.shopping?.bill?.().lines?.length ? "Pay for what you are carrying, or put it back first." : null;
    if (busy) return no(busy);
    play.screen = null; play.phone = null; if (play.choices?.open) play.choices.close();
    return (await play.goToCourt(c.id)) ? { ok: true } : { ok: false };   // (why not is said by the court itself)
  }
  return no("no such thing to do");
}

// ---- the pop-ups ---------------------------------------------------------------------------------------
const LATER = "Later";
const phoneAway = (play) => { play.screen = null; play.phone = null; };
//: One case, and its answers with what each costs or risks.
export function askCase(play, id, onLeave = null) {
  const c = caseBy(play, String(id)); if (!c) return { ok: false, error: "That case is closed." };
  const F = play.R.fmt, does = (act) => () => lawAct(play, act, c.id), free = c.lawyers.find((l) => !l.off), options = [];
  if (c.can.go) options.push({ id: "go", word: "Go to court now", sub: c.cost.go, run: does("go") });
  if (c.can.hire) options.push({ id: "hire", word: "Get a lawyer", sub: `${free ? (free.fee ? `From ${F(free.fee)}.` : "There is a free one.") : `From ${F(Math.min(...c.lawyers.filter((l) => l.fee).map((l) => l.fee)))}.`} ${c.cost.hire}`, run: () => askLawyer(play, c) });
  if (c.can.contest) options.push({ id: "contest", word: "Contest it", sub: c.cost.contest, run: does("contest") });
  if (c.can.pay) options.push({ id: "pay", word: `Pay ${F(c.owed)}`, sub: c.cost.pay, run: does("pay") });
  if (!options.length) options.push({ id: "ok", word: "OK", run: () => ({ ok: true }) });
  const r = ask(play, { id: "law", title: c.court ? `Court: ${c.what}` : `Fine${c.charges.length > 1 ? "s" : ""}: ${c.what}`, lines: [...c.lines, "You can find this again on your phone, under Legal."], options, leave: LATER, onLeave });
  if (r.ok) phoneAway(play);
  return r;
}
//: Three of them: the cheapest you can have (the free one, where you may), the one with the best record, and one between; those you
//: cannot have only where there are not three you can.
export function threeLawyers(all) {
  const can = all.filter((l) => !l.off), won = (l) => Number((/won (\d+) of (\d+)/.exec(l.what) || [0, 0, 1])[1]) / Number((/won (\d+) of (\d+)/.exec(l.what) || [0, 0, 1])[2]);
  if (can.length <= 3) return [...can, ...all.filter((l) => l.off)].slice(0, 3);
  const first = can[0], best = can.slice(1).reduce((a, b) => (won(b) > won(a) ? b : a)), rest = can.filter((l) => l !== first && l !== best), mid = rest[Math.floor(rest.length / 2)];
  return can.filter((l) => [first, best, mid].includes(l));
}
//: Which lawyer: those who take this kind of case, the free one first.
function askLawyer(play, c) {
  const list = threeLawyers(c.lawyers), r = ask(play, { id: "law_hire", title: "Which lawyer?", lines: [`${c.what}. Your chances alone: ${oddsOf(play.world(), play.self(), play.world().cases.get(c.id) || caseLike(play.world(), play.self(), play.world().billing.bills.get(c.bill)), play.R.business.law.self_skill)}.`],
    options: list.map((l) => ({ id: l.id, word: `${l.name}, ${l.fee ? play.R.fmt(l.fee) : "free"}`, sub: l.what, ...(l.off ? { off: l.off } : {}), run: () => lawAct(play, "hire", c.id, l.id) })), leave: LATER });
  if (r.ok) phoneAway(play);
  return r;
}
//: The answers as buttons, under a message about the case or on a page of the phone.
export function lawButtons(w, p, c) {
  const bill = w.billing?.bills?.get(c.bill) || null; if (c.closed || c.verdict || !w.R?.business) return [];
  const S = standing(w, p, c, bill), at = (act, word) => ({ id: `law|${act}|${c.id}`, word });
  return [...(S.can.go ? [at("go", "Go to court now")] : []), ...(S.can.hire ? [at("hire", "Get a lawyer")] : []), ...(S.can.contest ? [at("contest", "Contest it")] : []), ...(S.can.pay ? [at("pay", S.owed > w.purse(p).card ? "Pay what I have" : `Pay ${w.R.fmt(S.owed)}`)] : [])];
}
//: The case a message is about: its summons, or the fine it asks you to pay. Null when it is about none.
export function caseOfMessage(w, p, m) {
  if (!w?.cases || !w.billing?.bills || !w.R?.business) return null;
  const id = m.ui?.court; if (id) { const c = caseById(w, id); return c && !c.closed && !c.verdict ? c : null; }
  const b = m.choices && !m.expired ? m.choices.map((q) => q.act?.args?.bill).find(Boolean) : null, bill = b && w.billing.bills.get(b);
  const c = bill?.case && w.cases.get(bill.case);
  if (c && chargesOf(c).length > 1) return c.closed || c.verdict || !openBillsOf(w, c, p.account).length ? null : c;
  if (!bill || bill.status !== "open" || bill.payer !== p.account) return null;
  if (c) return c.closed ? null : c;
  return TICKETS(w.R, bill.kind) ? { ...caseLike(w, p, bill), bill: bill.id } : null;
}
//: How the case a summons is about ended, in a few words, or null while it is open (or the message is about none).
export function endOf(w, m) {
  const id = m?.ui?.court, c = caseById(w, id); if (!id || (c && !c.closed && !c.verdict)) return null;
  const v = c?.verdict; if (v) return v.name ? `Decided: ${String(v.name).toLowerCase()}` : "Decided in court";
  return c && billsOf(w, c).some((b) => b.status === "paid") ? "Paid and settled" : "Settled";
}
export async function lawPress(play, id) {
  const [, act, ...rest] = String(id).split("|"), key = rest.join("|"), r = act === "ask" ? askCase(play, key) : await lawAct(play, act, key);
  if (r?.error) play.notify(r.error); else if (r?.said) play.notify(r.said);
  return r;
}

// ---- told in time ----------------------------------------------------------------------------------------
//: Tells you of a day in court once when it is set and once when it comes, at the first quiet moment: what
//: kept it from being shown (a chase, a car, a card over everything) only puts it off.
export class LiveLegal {
  constructor(play) { Object.assign(this, { play, told: new Set(), looked: -Infinity }); }
  //: A new fine, said in one plain sentence as it comes: what for, how much, where the answers are.
  fines(all) {
    if (!this.play.self?.()) return;
    const first = !this.known; this.known ||= new Set();
    for (const c of all) {
      if (this.known.has(c.id)) continue; this.known.add(c.id);
      if (!first && c.state === "fined") this.play.notify(`Fined ${this.play.R.fmt(c.owed)}. ${c.why || `${c.what}.`} Pay it, contest it or get a lawyer: Legal, on your phone.`);
    }
  }
  step(ms, quiet) {
    if (ms - this.looked < LOOK_MS) return; this.looked = ms;
    const all = casesOf(this.play, { lawyers: false });
    this.fines(all);
    if (!quiet || this.play.choices?.open) return;
    for (const c of all) {
      if (!c.court?.enterable) continue;
      const key = `${c.id}:${c.court.now ? "day" : "set"}`;
      if (this.told.has(key)) continue;
      // (You arranged this one yourself, with a lawyer: only its day is news.)
      if (c.lawyer && !c.court.now) { this.told.add(key); continue; }
      if (askCase(this.play, c.id, () => { if (this.play.choices.held()) this.told.delete(key); }).ok) this.told.add(key);
      return;
    }
  }
}
