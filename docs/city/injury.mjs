// Hurt, healing, dying, and a night in custody (the owner, 12-06).
//
// - You keep moving when you are hurt: no lying in the road for an ambulance. Each injury is kept
//   (its type, how bad, when, how) and holds your health down while it mends: health comes back
//   by itself, slowly, faster resting, but never above what your injuries leave you
//   (``injuryCap``). An injury mends in INJURY.mend_h hours by how bad it is (half that resting).
// - Health at nothing -- many small hurts or one big crash -- is death. The page freezes the frame
//   red and says FATAL; then you are back in the world where you came in, rushed to the hospital
//   and revived (``died``): the fee is a hospital bill, owed.
// - At a clinic you can ask the staff to treat you: an estimate first (``treatment_quote``), and
//   if you take it you are healed whole, your injuries treated, the fee paid (or billed if you
//   are short), and you walk out of the door.
// - Arrested: when the cuffs are on, the rest is cut. You are held until you are arraigned
//   (``custody``) -- told as what happened inside, the jail's own story (rules.json
//   business.jail_story) -- and let out where you came in, the fines and the court date as the
//   booking left them.
//
// Pure: installed on CityWorld's prototype, as hospital.mjs is.
import { rng } from "./people.mjs";
import { payPlan } from "./wallet.mjs";

export const INJURY_COMMANDS = ["treatment_quote", "treatment", "acknowledge_death", "acknowledge_custody", "occupant_hurt"];

//: How long (game hours) an injury takes to mend by its severity (1..5), and how much of your
//: health each one still mending keeps from you; healing per hour, up and about and resting.
export const INJURY = {
  mend_h: [0, 3, 10, 30, 96, 240],
  cap_per_severity: 7,
  cap_most: 60,
  heal_per_hour: 0.9,
  rest_heal_per_hour: 4.5,
  rest_mend_share: 0.5,
  revive_health: 50,
  custody_days: [1, 3],
  custody_events: 3,
};

//: What a crash does to you in a car, by your change of speed (delta-v, m/s: what the two bodies'
//: meeting gave the car -- bodies.mjs crashInto for a wall or a pole, the masses' share for
//: another car). The bands follow the occupant injury-risk curves of the NASS-CDS crash studies
//: (approx.: belted, frontal; serious injury (AIS 3+) uncommon under 20 mph delta-v and likely
//: over 35), each naming injuries a belted driver gets at that change of speed. Death is the
//: fatality risk of Joksch (1993): P = (delta-v / D)^4, D 71 mph for the average belted occupant;
//: you are a healthy adult and tougher than that average (D 78 mph, none under 20 mph): about
//: 1 in 9 at a 45 mph delta-v, 1 in 4 at 55, 2 in 3 at 70 -- a hard crash into a wall at speed
//: kills, a bump never does. Short of death, health still runs out: a bad crash on top of
//: injuries already mending can finish you.
export const OCCUPANT = {
  fatal_dv_mph: 78, fatal_from_mph: 20,
  bands: [
    { over_mph: 0, severity: 0, types: [], health: [0, 0] },
    { over_mph: 5, severity: 1, types: ["seat-belt bruise", "stiff neck", "bruised knee"], health: [2, 6] },
    { over_mph: 10, severity: 2, types: ["whiplash", "sprained wrist", "cuts from the glass", "bruised ribs"], health: [6, 14] },
    { over_mph: 20, severity: 3, types: ["concussion", "fractured ribs", "broken wrist", "broken collarbone"], health: [14, 30] },
    { over_mph: 30, severity: 4, types: ["broken leg", "broken pelvis", "collapsed lung", "fractured sternum"], health: [30, 55] },
    { over_mph: 45, severity: 5, types: ["internal bleeding", "severe head injury", "multiple fractures", "ruptured spleen"], health: [55, 85] },
  ],
};
//: On foot, hit by a car: the bands are rules.json harm.pedestrian (by impact speed); death is
//: the pedestrian fatality curve of Tefft (2011, AAA Foundation: for the average pedestrian 10%
//: at 23 mph, 50% at 42, 90% at 58), shifted for a healthy adult (50% at 48 mph, none under
//: 18): about 1 in 20 at 25 mph, 1 in 6 at 35, 2 in 5 at 45, 9 in 10 at 65.
export const PEDESTRIAN_FATAL = { mid_mph: 48, per_mph: 0.125, from_mph: 18 };
const MPH = 2.23694;
export function occupantFatalChance(dv_ms, O = OCCUPANT) {
  const mph = dv_ms * MPH;
  return mph < O.fatal_from_mph ? 0 : Math.min(1, (mph / O.fatal_dv_mph) ** 4);
}
export function pedestrianFatalChance(speed_ms, F = PEDESTRIAN_FATAL) {
  const mph = speed_ms * MPH;
  return mph < F.from_mph ? 0 : 1 / (1 + Math.exp(-(mph - F.mid_mph) * F.per_mph));
}
//: The injury a crash at ``dv`` (m/s) does to you in the car: its kind, how bad, the health it
//: takes, and whether it kills (``fatal``, by the seeded draw against the risk above).
export function occupantInjury(dv_ms, seed = "", O = OCCUPANT) {
  const mph = Math.max(0, dv_ms) * MPH;
  let band = O.bands[0];
  for (const b of O.bands) if (mph >= b.over_mph) band = b;
  if (!band.severity) return null;
  const r = rng("occupant", seed, Math.round(mph * 10));
  const type = band.types[Math.floor(r() * band.types.length) % band.types.length];
  const health = Math.round(band.health[0] + r() * (band.health[1] - band.health[0]));
  const risk = occupantFatalChance(dv_ms, O);
  return { type, severity: band.severity, health, risk, fatal: r() < risk, dv_mph: Math.round(mph) };
}
//: Car weights by kind (rules.json harm.vehicle.kg) for the share of a crash's speed each takes.
export function vehicleKg(R, model) {
  const kg = R.harm?.vehicle?.kg || { car: 1500 }, m = String(model || "car").toLowerCase();
  const spec = R.vehicles?.cars?.[model] || R.vehicles?.models?.[model];   // (its own weight first: a bus of ours weighs what the table says)
  if (Number.isFinite(spec?.kg)) return spec.kg;
  if (kg[m]) return kg[m];
  if (spec?.kind && kg[spec.kind]) return kg[spec.kind];
  if (/bus|coach|muni/.test(m)) return kg.bus || 13000;
  if (/truck|pickup|frontier|tow/.test(m)) return kg.truck || 2600;
  if (/van|promaster/.test(m)) return kg.van || 2500;
  return kg.car || 1500;
}
//: Your car's change of speed when it meets another at ``closing`` m/s: the other's share of the
//: two masses (a plastic meeting: a bus barely slows, you take nearly all of it).
export function deltaVWith(closing, mineKg, otherKg) { return closing * otherKg / (mineKg + otherKg); }

//: The injuries still mending at ``now`` (game ms): each kept ``mend_h`` by its severity, half
//: that for the hours you rested (``rested_h``, counted since).
export function mendingInjuries(list, now, rested_h = 0, I = INJURY) {
  return (list || []).filter((j) => {
    const sev = Math.max(1, Math.min(5, Math.round(j.severity || 1)));
    const need = I.mend_h[sev] * 3_600_000, done = now - (j.at || 0) + rested_h * 3_600_000 * I.rest_mend_share;
    return done < need && !j.treated;
  });
}
//: The most health your injuries leave you (of 100).
export function injuryCap(list, now, I = INJURY) {
  const load = mendingInjuries(list, now, 0, I).reduce((s, j) => s + Math.max(1, Math.min(5, j.severity || 1)) * I.cap_per_severity, 0);
  return Math.max(100 - I.cap_most, 100 - load);
}
//: Health mended over ``hours``: slowly up and about, faster resting, never past ``cap``.
export function healed(health, hours, { resting = false, cap = 100 } = {}, I = INJURY) {
  if (health >= cap) return health;
  return Math.min(cap, health + hours * (resting ? I.rest_heal_per_hour : I.heal_per_hour));
}
//: What the clinic would charge to heal you whole: its base fee, a share for each point of
//: health missing, and each injury still mending by how bad it is (``prices``: rules' minor units).
export function treatmentQuote(prices, health, mending) {
  const missing = Math.max(0, 100 - health);
  const injuries = mending.map((j) => ({ type: j.type, severity: j.severity, cause: j.cause || null }));
  const fee = Math.round(prices.base + prices.per_point * missing + mending.reduce((s, j) => s + prices.per_severity * Math.max(1, Math.min(5, j.severity || 1)), 0));
  return { fee, missing: Math.round(missing), injuries, heals_to: 100 };
}

export function installInjury(CityWorld, CityError) {
  const W = CityWorld.prototype;
  const prices = (R) => R.vitals.health.treatment;
  //: Health at nothing: dead. Revived at the hospital, put back where you came in (the page's
  //: spawn), the injuries treated there, and the hospital's fee billed to you (owed).
  W.die = function (p, cause) {
    const V = this.R.vitals.health;
    const before = { health: 0, stamina: p.vitals.stamina, injuries: (p.injuries || []).slice(-6) };
    p.vitals = { ...p.vitals, health: INJURY.revive_health, stamina: Math.max(p.vitals.stamina, V.wake_stamina), at: this.now };
    if (p.clocked) this.payWork(p, true);
    p.resting = false; p.ride = null; p.admitted = null;
    if (p.driving) {
      // (The car is left where it stopped.)
      const a = this.registry.get(p.driving.vehicle);
      if (a) { a.attrs.x = p.x; a.attrs.z = p.z; p.parked[a.id] = { since: this.now, metered: false, offstreet: false, paid_until: this.now, tickets: 0, x: p.x, z: p.z }; }
      p.driving = null;
    }
    for (const j of p.injuries || []) j.treated = true;
    const fee = V.revive_bill;
    const bill = this.billing.issue({ payer: p.account, payee: "business:hospital", kind: "medical", amount: fee,
      memo: `Emergency care and revival (${cause})`, at: this.now, due_days: 30, penalties: [Math.round(fee * 0.1)] });
    p.died = { at: this.now, cause, fee, bill_id: bill.id, injuries: before.injuries.map((j) => ({ type: j.type, severity: j.severity, cause: j.cause || null })),
      after: { health: p.vitals.health, stamina: p.vitals.stamina } };
    p.fainted = null;
    this.log("died", { player: p.id, cause, bill: bill.id });
    return p.died;
  };
  //: Hurt in your car (occupantInjury): the injury kept, the health it takes; a fatal one, or
  //: health run out, is death. ``dv``: your change of speed, m/s.
  W.occupantHurt = function (p, dv, cause = "a car crash") {
    const j = occupantInjury(dv, `${p.id}:${this.now}`);
    if (!j) return { hurt: 0, injury: null, died: null };
    const loss = j.fatal ? p.vitals.health : Math.min(p.vitals.health, j.health);
    p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - loss) };
    (p.injuries ||= []).push({ type: j.type, severity: j.severity, at: this.now, cause });
    const died = p.vitals.health <= 0 ? this.die(p, j.fatal ? `${j.type} in ${cause}` : cause) : null;
    return { hurt: Math.round(loss), injury: j, died };
  };
  W.cmd_occupant_hurt = function (pid, { dv = 0, cause = "a car crash" } = {}) {
    const p = this.player(pid);
    const r = this.occupantHurt(p, Math.max(0, Math.min(60, Number(dv) || 0)), String(cause || "a car crash").slice(0, 80));
    return { ...r, vitals: p.vitals };
  };
  W.cmd_acknowledge_death = function (pid) { const p = this.player(pid); p.died = null; return {}; };
  //: What the clinic would charge to heal you whole, and what it would treat.
  W.cmd_treatment_quote = function (pid) {
    const p = this.player(pid);
    return { quote: treatmentQuote(prices(this.R), p.vitals.health, mendingInjuries(p.injuries, this.now)), balance: this.ledger.balance(p.account), cash: this.purse(p).cash };
  };
  //: Treated: whole again, the injuries treated, the fee paid -- or billed if it is more than you
  //: have. ``fee``: the estimate you agreed to (the clinic keeps to it).
  W.cmd_treatment = function (pid, { fee = null } = {}) {
    const p = this.player(pid);
    const q = treatmentQuote(prices(this.R), p.vitals.health, mendingInjuries(p.injuries, this.now));
    const amount = Number.isFinite(+fee) && +fee > 0 ? Math.min(Math.round(+fee), q.fee) : q.fee;
    if (q.missing < 1 && !q.injuries.length) throw new CityError("there is nothing for them to treat");
    let paid = 0, billed = 0, bill = null;
    if (payPlan(this.R, this.purse(p), amount).enough) {
      this.payFor(p, [[this.ledger.open("business:hospital", "business"), amount]], { kind: "medical", memo: "Hospital treatment" });
      paid = amount;
    } else {
      bill = this.billing.issue({ payer: p.account, payee: "business:hospital", kind: "medical", amount, memo: "Hospital treatment", at: this.now, due_days: 30, penalties: [Math.round(amount * 0.1)] });
      billed = amount;
    }
    for (const j of p.injuries || []) j.treated = true;
    p.vitals = { ...p.vitals, health: 100, at: this.now };
    p.resting = false;
    this.log("treated", { player: p.id, fee: amount, paid, billed });
    return { fee: amount, paid, billed, bill: bill?.id || null, injuries: q.injuries, vitals: p.vitals };
  };
  //: Held until you are arraigned, as the cuffs go on (law.mjs cmd_police_stop, arrest): a day
  //: or few, told as what happened inside (the jail's story), you changed by it, and let out
  //: with the booking's fines and court date. The time passes at once, as a sentence does (W.jail).
  W.custody = function (p, crimes, booked) {
    const R = this.R, I = INJURY, r = rng("custody", this.seed, p.id, this.now);
    const days = I.custody_days[0] + Math.floor(r() * (I.custody_days[1] - I.custody_days[0] + 1));
    const before = { health: p.vitals.health, stamina: p.vitals.stamina, strength: p.vitals.strength, balance: this.ledger.balance(p.account), owed: this.billing.owed(p.account) };
    const v = { ...p.vitals };
    const events = [];
    const story = R.business?.jail_story || [];
    const n = Math.min(I.custody_events, days + 1);
    for (let k = 0; k < n && story.length; k += 1) {
      const total = story.reduce((s, e) => s + e.weight, 0);
      let u = r() * total, e = story[0];
      for (const x of story) { u -= x.weight; if (u <= 0) { e = x; break; } }
      const day = 1 + Math.floor(r() * days);
      events.push({ day, id: e.id, text: e.text.replace("{d}", String(day)), health: e.health, stamina: e.stamina, strength: e.strength });
      for (const key of ["health", "stamina", "strength"]) v[key] = Math.max(key === "strength" ? R.vitals.strength.minimum : 5, Math.min(R.vitals.max, v[key] + (e[key] || 0)));
    }
    events.sort((a, b) => a.day - b.day);
    p.vitals = { ...v, at: this.now };
    // (Taken off a shift: paid to the minute and clocked out.)
    if (p.clocked) { this.payWork(p, true); p.clocked = null; }
    const record = (p.record || []).filter((x) => x.class === "criminal").length;
    p.custody = {
      at: this.now, days, crimes, events,
      before, after: { health: v.health, stamina: v.stamina, strength: v.strength, balance: this.ledger.balance(p.account), owed: this.billing.owed(p.account) },
      fines: booked.fines || [], total: booked.total || 0, court: booked.court || null, record,
    };
    this.log("custody", { player: p.id, days });
    return p.custody;
  };
  W.cmd_acknowledge_custody = function (pid) { const p = this.player(pid); p.custody = null; return {}; };
}
