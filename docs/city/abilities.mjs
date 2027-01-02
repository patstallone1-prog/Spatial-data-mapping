// What you are able to do: attributes (the body), skills (what has been learned) and condition (how you are just
// now), and what each of them changes in play (the owner's specification, 1 January 2027; docs/221-abilities.md).
// Every number is in rules.json ``abilities``.
//
//   levelsOf(R, p)            {attribute or skill: 0-100}
//   effectsOf(R, levels, form)  {run_pace: 1.03, ...}: what the game multiplies or adds (rules ``effects``)
//   formOf(R, vitals, hurt)   {form, hurt, tired}: 1 when well, less when injured or short of energy
//   gainOf(R, {...})          how many points some practice is worth
//   practise(R, p, skill, work, {...})   done: the points added, and p.abilities.news of what it came to
//   breathStep(R, b, dt, {...})   the short breath a sprint, a climb and a dive cost (Stamina on the screen)
//
// Names. On the screen there are three bars: Health, Stamina and Energy. In the books ``vitals.stamina`` was there
// before, and is the day's strength that food, drink and sleep give back: on the screen that one is Energy. The
// short breath is Stamina on the screen and ``breath`` here; it is nobody's to keep, for it is back in a minute.
// Strength is kept where it has always been, in ``vitals.strength``.
//
// Nobody can send "+1": what is told to the world is what was done (so many metres, a wall so high), it is held to
// what the real time since the last word allows, and the world says what it is worth.
// (tests/city_abilities.test.mjs)
import { mendingInjuries } from "./injury.mjs";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), num = (v, most = Infinity) => clamp(Number(v) || 0, 0, most), r3 = (v) => Math.round(v * 1000) / 1000;

// ---- how good you are ----------------------------------------------------------------------------------

//: ``p``'s record, made the first time it is asked for. Somebody from before there were skills begins where
//: everybody does, with what they had: their strength, and for the meals they have cooked and the hours they have
//: served at least a part of what those would have taught them.
export function abilitiesOf(R, p) {
  const A = R.abilities; let a = p.abilities;
  if (!a) {
    a = p.abilities = { attr: {}, skill: {}, best: {}, used: {}, day: null, same: {}, lesson: null, news: [], n: 0 };
    const x = p.experience || {}, served = num(x.kitchen), shop = Object.entries(x).reduce((s, [k, n]) => s + (k === "kitchen" ? 0 : num(n)), 0), from = (n, k, most) => A.start.skill + Math.min(most, Math.sqrt(n) * k);
    if (served) a.skill.cooking = r3(from(served, 2, 25));
    if (served + shop) a.skill.service = r3(from(served + shop, 1.5, 20));
    for (const s of Object.keys(a.skill)) grant(R, p, s, 0, a.skill[s]);
  }
  for (const k of A.axes.attributes) if (k !== "strength") a.attr[k] ??= A.start.attribute;
  for (const k of Object.keys(A.skills)) a.skill[k] ??= A.start.skill;
  return a;
}
export function levelsOf(R, p) { const a = abilitiesOf(R, p); return { ...a.attr, strength: p.vitals?.strength ?? R.abilities.start.attribute, ...a.skill }; }
export const isSkill = (R, k) => Boolean(R.abilities.skills[k]);
const startOf = (R, k) => (isSkill(R, k) ? R.abilities.start.skill : R.abilities.start.attribute);
//: How far from the start to the most there is: 0 to 1.
export const shareOf = (R, k, level) => clamp((level - startOf(R, k)) / (100 - startOf(R, k)), 0, 1);

//: How you are just now. ``hurt``: the injuries still mending.
export function formOf(R, vitals, hurt = []) {
  const F = R.abilities.form, bad = hurt.reduce((s, j) => s + clamp(Math.round(j.severity || 1), 1, 5) - 1, 0), energy = vitals?.stamina ?? 100;
  const h = Math.min(F.hurt_most, bad * F.per_severity), t = energy >= F.tired ? 0 : F.tired_most * (1 - energy / F.tired);
  return { form: r3(Math.max(F.least, (1 - h) * (1 - t))), hurt: r3(h), tired: r3(t) };
}
//: What the abilities change, each at its number for these levels; what the body does, by its form.
export function effectsOf(R, levels, form = 1) {
  const out = {};
  for (const [k, E] of Object.entries(R.abilities.effects)) {
    const share = Object.entries(E.of).reduce((s, [a, w]) => s + w * shareOf(R, a, levels[a] ?? startOf(R, a)), 0);
    out[k] = Math.round((E.at[0] + (E.at[1] - E.at[0]) * share) * (E.body ? form : 1) * 1e4) / 1e4;
  }
  return out;
}
//: The unlocks reached: {id: unlock}.
export function unlockedOf(R, levels) {
  const out = {};
  for (const [s, list] of Object.entries(R.abilities.unlocks)) for (const u of list) if ((levels[s] ?? 0) >= u.at) out[u.id] = u;
  return out;
}
export const nextUnlock = (R, s, level) => (R.abilities.unlocks[s] || []).find((u) => level < u.at) || null;
//: Everything about somebody at once: {levels, form, fx, can}.
export function ableOf(R, p, now) {
  const levels = levelsOf(R, p), form = formOf(R, p.vitals, mendingInjuries(p.injuries, now)), can = unlockedOf(R, levels), fx = effectsOf(R, levels, form.form);
  if (can.full_leap) fx.jump_keeps = 1;
  fx.reach_cm = Math.max(0, ...Object.values(can).map((u) => u.reach_cm || 0));
  return { levels, form, fx, can };
}

// ---- getting better ---------------------------------------------------------------------------------------

//: The points ``work`` is worth (1: what ``per`` in the rules says, as a beginner would have it).
//:   level, kind ("skill" | "attribute"); hard (1: ordinary) and well (0 to 1: how it went);
//:   been: how much of it was done here, or on this same thing, lately; got: the points had today; times: a lesson's
export function gainOf(R, { work, level, kind = "skill", hard = 1, well = 1, been = 0, again = 0, got = 0, times = 1 }) {
  const G = R.abilities.gain, h = clamp(hard, G.hard[0], G.hard[1]);
  const easy = clamp(G.easy * h - level / 100, 0.1, 1), room = Math.pow(clamp(1 - level / 100, 0, 1), G.room), fresh = 1 / (1 + again * been), soft = 1 / (1 + (got / G.soft[kind]) ** 2);
  return Math.max(0, work) * h * clamp(well, 0, 1) * easy * room * fresh * soft * Math.max(0, times);
}
const levelAt = (R, p, k) => (k === "strength" ? p.vitals.strength : isSkill(R, k) ? p.abilities.skill[k] : p.abilities.attr[k]);
//: So much better at ``k``, and what there is to say of it.
function add(R, p, k, by) {
  const a = p.abilities, was = levelAt(R, p, k), now = Math.min(100, was + by); if (!(now > was)) return 0;
  if (k === "strength") p.vitals = { ...p.vitals, strength: now }; else if (isSkill(R, k)) a.skill[k] = now; else a.attr[k] = now;
  if (!isSkill(R, k)) a.best[k] = Math.max(a.best[k] || 0, now);
  a.day.got[k] = (a.day.got[k] || 0) + now - was;
  const up = Math.floor(now + 1e-9) - Math.floor(was + 1e-9);
  if (up > 0) tell(a, { id: k, up, value: Math.floor(now + 1e-9) });
  if (isSkill(R, k)) grant(R, p, k, was, now, true);
  return now - was;
}
//: What a skill brings with it as it passes a mark: hours of work it counts as (careers.mjs hoursIn), and the word of it.
function grant(R, p, skill, was, now, say = false) {
  for (const u of R.abilities.unlocks[skill] || []) if (was < u.at && now >= u.at) {
    if (u.hours) { const c = (p.career ||= { ms: {}, total: 0, paid: [], held: {} }); c.skill = { ...(c.skill || {}), ...u.hours }; }
    if (say) tell(p.abilities, { id: skill, unlock: u.id });
  }
}
//: Strength that came by another way (walking, a workout: core.mjs applyExertion, applyUse): said as any other.
function strengthened(R, p, was, now) {
  const a = abilitiesOf(R, p), v = p.vitals.strength, up = Math.floor(v + 1e-9) - Math.floor(was + 1e-9); if (v > was) { a.used.strength = now; a.best.strength = Math.max(a.best.strength || 0, v); }
  if (up > 0) tell(a, { id: "strength", up, value: Math.floor(v + 1e-9) });
}
function tell(a, what) { a.news.push({ n: (a.n += 1), ...what }); if (a.news.length > 12) a.news.splice(0, a.news.length - 12); }

//: Practised: ``work`` of ``skill`` (in its own ``per``). ``place``: where, or on what: the same again teaches less. ``day``: the
//: game's. What the skill is fed by (an attribute) gains by the same work. Gives back the points of the skill.
export function practise(R, p, skill, work, { hard = 1, well = 1, place = null, day = 0, now = 0, times = 1 } = {}) {
  const S = R.abilities.skills[skill], G = R.abilities.gain; if (!S || !(work > 0)) return 0;
  const a = abilitiesOf(R, p), units = work / S.per;
  if (a.day?.n !== day) a.day = { n: day, got: {} };
  const list = (a.same[skill] ||= []); let here = null;
  if (place !== null && S.again) {
    // (What was done yesterday counts half, the day before a quarter.)
    for (const q of list) if (q[2] !== day) { q[1] *= 0.5 ** (Math.max(1, day - q[2]) / G.forget_half_days); q[2] = day; }
    here = list.find((q) => q[0] === String(place)); if (!here) { here = [String(place), 0, day]; list.push(here); }
  }
  const L = a.lesson && now < a.lesson.until && (!a.lesson.group || a.lesson.group === S.group) ? a.lesson.times : 1, t = times * L;
  const o = { hard, well, been: here ? here[1] : 0, again: S.again, times: t };
  const did = add(R, p, skill, gainOf(R, { ...o, work: units, level: a.skill[skill], got: a.day.got[skill] || 0 }));
  for (const [k, w] of Object.entries(S.feeds)) { a.used[k] = now; add(R, p, k, gainOf(R, { ...o, kind: "attribute", work: units * w, level: levelAt(R, p, k), got: a.day.got[k] || 0 })); }
  if (here) { here[1] = r3(here[1] + units); list.sort((x, y) => y[1] - x[1]); if (list.length > G.places) { const k = list.findLastIndex((q) => q !== here); list.splice(k, 1); } }
  return did;
}
//: An attribute trained by itself (a class at the gym).
export function train(R, p, k, by, { day = 0, now = 0 } = {}) { const a = abilitiesOf(R, p); if (a.day?.n !== day) a.day = { n: day, got: {} }; a.used[k] = now; return add(R, p, k, gainOf(R, { work: by, level: levelAt(R, p, k), kind: "attribute", got: a.day.got[k] || 0, hard: 1 })); }

//: Attributes not used for some days go down a little, never under a share of the best they have been, nor under where
//: everybody starts. ``from``..``now``: the time gone.
export function fade(R, p, from, now) {
  const F = R.abilities.fade, a = abilitiesOf(R, p), start = R.abilities.start.attribute;
  for (const k of R.abilities.axes.attributes) {
    const v = levelAt(R, p, k), best = (a.best[k] = Math.max(a.best[k] || 0, v)), since = (a.used[k] ??= now) + F.after_days * DAY, days = (now - Math.max(from, since)) / DAY, floor = start + F.keep * Math.max(0, best - start);
    if (!(days > 0) || v <= floor) continue;
    const to = Math.max(floor, v - F.per_day * days); if (k === "strength") p.vitals = { ...p.vitals, strength: to }; else a.attr[k] = to;
  }
}

// ---- the breath -----------------------------------------------------------------------------------------------

export const newBreath = () => ({ breath: 100, spent: false });
//: The most there is of it with so much energy left.
export function breathMost(R, energy) { const B = R.abilities.breath; return energy >= B.full ? 100 : B.least + (100 - B.least) * Math.max(0, energy) / B.full; }
//: ``dt`` real seconds of it. ``doing``: "still" | "walk" | "rest" | "sprint" | "swim" | "swim_fast" | "dive" | "bike" | "play"; ``climbed``
//: metres and ``jumps`` in this step besides. Gives back {breath, spent, most, energy (used of the day's)}.
export function breathStep(R, b, dt, { doing = "still", climbed = 0, jumps = 0, energy = 100, fx = {}, can = {} } = {}) {
  const B = R.abilities.breath, most = breathMost(R, energy), x = (k) => fx[k] ?? 1;
  const ease = { sprint: x("sprint_breath"), swim: x("swim_breath"), swim_fast: x("swim_breath"), dive: x("swim_breath") * (can.long_dive ? B.long_dive : 1), bike: x("bike_breath"), play: x("sprint_breath") }[doing];
  let v = Math.min(b.breath, most);
  // (Swimming easily you breathe: it takes you no lower than ``swim_holds``, and brings you back to that after a dive.)
  if (doing === "swim" && v < B.swim_holds) v = Math.min(B.swim_holds, v + B.back_walk * x("breath_back") * dt);
  else if (ease !== undefined) v -= B[doing] * ease * dt;
  else v += (doing === "rest" ? B.back_rest : doing === "walk" && !can.easy_breath ? B.back_walk : B.back_still) * x("breath_back") * (energy >= B.full ? 1 : B.back_least + (1 - B.back_least) * Math.max(0, energy) / B.full) * dt;
  v = clamp(v - climbed * B.climb_m * x("climb_breath") - jumps * B.jump, 0, most);
  // (Out of it you are out of it until some of it is back: with a second wind, until half as much is.)
  const spent = v <= 0 || (b.spent && v < Math.min(most, B.again * (can.second_wind ? 0.5 : 1)));
  return { breath: v, spent, most, energy: (B.energy[doing] || 0) * dt + climbed * B.energy.climb_m };
}

// ---- the world's side ------------------------------------------------------------------------------------------

//: What somebody can have done in a second (m), for each way of going.
const MOST = { run: 6, bike: 13, drive: 60 };
export function installAbilities(CityWorld) {
  const W = CityWorld.prototype, wrap = (name, after) => { const had = W[name]; if (!had) return; W[name] = function (pid, args = {}, ...more) { const before = { vitals: this.players.get(pid)?.vitals }; const out = had.call(this, pid, args, ...more); after.call(this, this.player(pid), args || {}, out || {}, before); return out; }; };
  const opts = (w, p, more = {}) => ({ day: w.time.day, now: w.now, ...more });
  //: {levels, form, fx, can} of a player now.
  W.able = function (p) { return ableOf(this.R, p, this.now); };
  W.fx = function (p) { return this.able(p).fx; };
  W.practise = function (p, skill, work, more = {}) { return practise(this.R, p, skill, work, opts(this, p, more)); };
  const cell = (w, p) => { const m = w.R.abilities.gain.cell_m; return p.x === undefined ? null : `${Math.round(p.x / m)},${Math.round(p.z / m)}`; };
  //: The first hours of a job, when somebody shows you: everything about it is learned faster.
  const shown = (w, p) => { const G = w.R.abilities.gain, c = p.career; return p.clocked && (c?.total || 0) < G.first_hours * HOUR ? G.first_times : 1; };

  //: What you have done since the last word of it. Besides the page's own (walked_m, sprint_s ...): ``run_m`` on foot outdoors,
  //: ``hard_s`` of the sprint short of breath, ``dive_s`` of the swim under water, ``bike_m``, ``drive_m``, ``jumps`` [{lead: out of a run}],
  //: ``climbs`` [{rise (m), key}], ``ball`` {s, made, threes, won, strong}, ``energy`` the day's strength it cost (held to what it can have).
  const exert = W.cmd_exert;
  W.cmd_exert = function (pid, args = {}) {
    const p = this.player(pid), real = this.clock.real(this.now), a = abilitiesOf(this.R, p), said = num(args.seconds, 60);
    //: (What a watch here says, and not only theirs: a hundred words a second of a minute each are worth a second.)
    const span = Math.min(said, Math.max(0, (real - (a.real ?? real - 10_000)) / 1000) + 0.5); a.real = real;
    const own = args.energy !== undefined, strong = p.vitals.strength, out = exert.call(this, pid, own ? { walked_m: args.walked_m, seconds: args.seconds } : args), R = this.R, B = R.abilities.breath;
    if (own) { const most = span * 0.4 + 2; p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - num(args.energy, most)) }; out.vitals = p.vitals; }
    strengthened(R, p, strong, this.now);
    const at = cell(this, p), go = (skill, work, more) => this.practise(p, skill, work, more), sprint = num(args.sprint_s, span), hard = num(args.hard_s, sprint);
    go("running", num(args.run_m ?? args.walked_m, span * MOST.run), { place: at });
    go("sprinting", sprint - hard, { place: at }); go("sprinting", hard, { place: at, hard: 1.6 });
    const dive = num(args.dive_s, span), fast = num(args.swim_sprint_s, span), swim = num(args.swim_s, span);
    go("swimming", Math.max(0, swim - dive), { place: at }); go("swimming", fast, { place: at, hard: 1.4 }); go("swimming", dive, { place: at, hard: 1.7 });
    go("cycling", num(args.bike_m, span * MOST.bike), { place: at });
    for (const j of (Array.isArray(args.jumps) ? args.jumps : []).slice(0, Math.ceil(span / 0.8))) go("jumping", 1, { place: at, hard: j?.lead ? 1.3 : 0.7 });
    for (const c of (Array.isArray(args.climbs) ? args.climbs : []).slice(0, Math.ceil(span / 1.2))) { const rise = num(c?.rise, 4.5); if (rise > 0.3) go("climbing", 1, { place: String(c.key ?? at).slice(0, 40), hard: rise / 1.3 }); }
    const b = args.ball; if (b && typeof b === "object") {
      const k = b.strong ? 1.6 : 1, many = Math.ceil(span / 3), made = num(b.made, many), far = Math.min(made, num(b.threes, many));
      go("basketball", num(b.s, span) / 60 + made * 0.5 + far * 0.3 + (b.won ? 3 : 0), { place: at, hard: k });
    }
    // Driving is learned by the clean half kilometre: run into something and the one you were in is not counted.
    a.clean = (a.clean || 0) + num(args.drive_m, span * MOST.drive); if (a.clean >= 500) { go("driving", a.clean, { place: at }); a.clean = 0; }
    return out;
  };
  wrap("cmd_collision", function (p, args) { if (args.kind !== "hit_by_car") abilitiesOf(this.R, p).clean = 0; });

  //: A workout or a class: what it makes faster for a day, and what it trains by itself.
  const use = W.useEffect;
  W.useEffect = function (p, spec) {
    const strong = p.vitals.strength, out = use.call(this, p, spec); if (!spec?.workout) return out;
    const id = Object.keys(this.R.items).find((k) => this.R.items[k] === spec), L = this.R.abilities.lessons[id], a = abilitiesOf(this.R, p); strengthened(this.R, p, strong, this.now);
    if (L) { a.lesson = { until: this.now + this.R.abilities.lessons.hours * HOUR, times: L.times, group: L.group, by: L.by }; for (const [k, by] of Object.entries(L.attribute || {})) train(this.R, p, k, by, opts(this, p)); }
    return out;
  };

  // ---- work
  //: How a plate comes out of these hands (kitchen.mjs), and what the guest leaves for it.
  W.cookedBy = function (p, score) { return score < 40 ? score : Math.round(score + (100 - score) * this.fx(p).plate); };
  W.tipFor = function (p, tip, ticket, waited) { const A = this.able(p), own = A.can.regulars && hashOf(ticket) % 4 === 0 ? 1.5 : 1; this._served = { ticket, waited: clamp(waited, 0, 1) }; return Math.round(tip * A.fx.tips * own); };
  wrap("cmd_kitchen_serve", function (p, args, out) {
    const parts = (args.plates || []).reduce((s, q) => s + (Array.isArray(q) ? q.length : 0), 0), plates = Math.max(1, (args.plates || []).length), raw = out.made ?? out.score ?? 0, what = (args.plates?.[0] || []).map((c) => c?.ing).filter(Boolean).sort().join("+").slice(0, 60);
    const S = this._served?.ticket === args.ticket ? this._served : { waited: 0.5 }, t = shown(this, p);
    this.practise(p, "cooking", Math.sqrt(plates), { place: what || "a plate", hard: clamp((parts / plates || 3) / 4, 0.6, 1.8), well: raw < 40 ? this.R.abilities.gain.fail : raw / 100, times: t });
    this.practise(p, "service", 1, { well: clamp(1.25 - S.waited, 0.3, 1), times: t });
  });
  wrap("cmd_work", function (p, args, out) {
    if (!out.finished) return;
    const hard = { board: 1.8, unload: 1.3, wash_car: 1.1, windows: 1.1, water: 0.8, litter: 0.6 }[args.act] ?? 0.9, t = shown(this, p);
    this.practise(p, "handiwork", 1, { place: args.act, hard, times: t });
    if (!out.task) return;
    this.practise(p, "service", 0.6, { times: t });
    if (this.able(p).can.shop_tips && p.job?.employer && !(out.tip > 0)) {
      const tip = this.R.money(1 + hashOf(`${p.id}:${p.clocked?.tasks_total}`) % 4), shop = this.ledger.open(p.job.employer, "business");
      this.ledger.mint(shop, tip, "npc_income", { at: this.now, memo: "tips" }); this.earnCash(shop, p, tip, { kind: "tip", memo: "a customer's thanks" }); out.tip = tip;
    }
  });

  // ---- a price to talk about (contacts.mjs)
  const asked = (w, p, does, id) => w.practise(p, "negotiation", does === "raise" ? 0.5 : 0.25, { place: id, hard: does === "raise" ? 1.2 : 0.8 });
  wrap("cmd_fence_more", function (p, args, out) { asked(this, p, out.does, out.id || "a thing"); });
  wrap("cmd_fence_sell", function (p, args, out) { if (out.face) this.practise(p, "negotiation", 1, { place: out.face, hard: clamp(0.7 + Math.log10(1 + (out.units || 0)) / 4, 0.7, 1.8) }); });
  const answer = W.mail_deal_answer;
  if (answer) W.mail_deal_answer = function (pid, args = {}) {
    const p = this.player(pid), id = this.thread(args.thread)?.data?.about?.id, was = id && p.trade?.offers?.[id]?.units, out = answer.call(this, pid, args);
    if (args.say === "more" && id) asked(this, p, (p.trade?.offers?.[id]?.units || 0) > was ? "raise" : "hold", id);
    return out;
  };

  // ---- a lock
  wrap("cmd_break_in", function (p, args, out) {
    const w = args.what || {}, value = w.kind === "cycle" ? 8000 : num(w.value ?? (w.kind === "door" ? 14_000 : 12_000), 150_000), fail = this.R.abilities.gain.fail;
    this.practise(p, "lockpicking", 1, { place: w.id, hard: clamp(Math.pow(Math.max(2000, value) / 14_000, 0.35), 0.6, 2), well: out.got === "in" ? 1 : fail });
  });

  //: Steadier on your feet, a blow costs you less.
  wrap("cmd_strike_person", function (p, args, out) { if (!p.counter || !out.hurt || p.counter.steadied) return; p.counter.hurt = Math.max(1, Math.round(p.counter.hurt * this.fx(p).steady)); p.counter.steadied = true; out.hurt = p.counter.hurt; });

  // ---- time
  const context = W.vitalsContext;
  W.vitalsContext = function (p) { return { ...context.call(this, p), lasts: this.R.abilities ? effectsOf(this.R, levelsOf(this.R, p)).day_energy : 1 }; };
  const step = W.step;
  W.step = function (now) { const from = this.now, out = step.call(this, now); for (const p of this.players.values()) if (p.vitals) fade(this.R, p, from, this.now); return out; };
  const status = W.cmd_status;
  W.cmd_status = function (pid) { const out = status.call(this, pid), p = this.player(pid), { levels, form } = this.able(p); return { ...out, abilities: { levels, form } }; };
}
function hashOf(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h ^ (h >>> 13)) >>> 0; }
