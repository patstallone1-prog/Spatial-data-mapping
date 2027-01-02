// The break-in bar: a black bar with white stripes, a line that crosses it once, a key held on the
// white and let go on the black (docs/171 section 4; numbers in rules.json ``crime.break_in``).
//
//   barOf(R, seed, value)     {stripes: [[from, to], ...] of 0..1, cross_s}: a dearer thing's line is quicker
//   marksOf(stripes, holds)   how it went: the bar in pieces [{from, to, white, held}], and the shares
//                             of the white held and of the black left alone
//   judge(R, stripes, holds)  {white, black, ok, words, pieces}; with the crossing's seconds, a hand's lateness forgiven
//
// The world's side: ``break_in`` books what a try came to -- nothing for a quiet miss, an offence
// for getting in or for the alarm. Who sees it, and what comes of it, is the law's (law.mjs, police.mjs).
// Pure but for the command (tests/city_break_in.test.mjs).
import { carOf } from "./cars.mjs";
import { hash32 } from "./people.mjs";

export const BREAK_IN_COMMANDS = ["break_in"];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), round = (v) => Math.round(v * 1e4) / 1e4;

//: One crossing (s) for something worth ``value``: even steps for each doubling of the price.
export function crossingS(R, value) {
  const B = R.crime.break_in, k = Math.log(clamp(Number(value) || 0, B.slow_value, B.fast_value) / B.slow_value) / Math.log(B.fast_value / B.slow_value);
  return Math.round((B.slow_s + (B.fast_s - B.slow_s) * k) * 100) / 100;
}
export function barOf(R, seed, value) {
  const B = R.crime.break_in, u = (k) => (hash32(String(seed), String(k)) % 100003) / 100003, cross_s = crossingS(R, value);
  // No stripe and no gap is over quicker than a hand can press and let go (least_s): on a quick line they are wider, and fewer.
  const [white, black] = [Math.max(B.stripe[0], B.least_s[0] / cross_s), Math.max(B.gap[0], B.least_s[1] / cross_s)];
  const n = Math.min(B.stripes[0] + Math.floor(u("n") * (B.stripes[1] - B.stripes[0] + 1)), Math.max(3, Math.floor((1 - black) / (white + black))));
  const room = Math.max(0, 1 - n * white - (n + 1) * black), more = Math.min(Math.max(0, B.stripe[1] - white), (room * 0.6) / n);
  const wide = Array.from({ length: n }, (_, i) => white + u(`w${i}`) * more);
  // What is left is black, shared out unevenly.
  const spare = 1 - wide.reduce((a, b) => a + b, 0) - black * (n + 1), share = Array.from({ length: n + 1 }, (_, i) => 0.15 + u(`g${i}`)), all = share.reduce((a, b) => a + b, 0);
  const stripes = []; let at = 0;
  for (let i = 0; i < n; i += 1) { at += black + (spare * share[i]) / all; stripes.push([round(at), round(at + wide[i])]); at += wide[i]; }
  return { stripes, cross_s };
}
//: Holds as they were sent, made plain: inside the bar, in order, none over another.
export function plainHolds(holds) {
  const all = (Array.isArray(holds) ? holds : []).slice(0, 64).map((h) => [clamp(Number(h?.[0]) || 0, 0, 1), clamp(Number(h?.[1]) || 0, 0, 1)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]), out = [];
  for (const h of all) { const last = out[out.length - 1]; if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else out.push([...h]); }
  return out;
}
export function marksOf(stripes, holds) {
  const H = plainHolds(holds), cuts = [...new Set([0, 1, ...stripes.flat(), ...H.flat()])].sort((a, b) => a - b), pieces = [], sum = { white: 0, held: 0, black: 0, left: 0 };
  const within = (list, x) => list.some(([a, b]) => x > a && x < b);
  for (let i = 0; i + 1 < cuts.length; i += 1) {
    const from = cuts[i], to = cuts[i + 1], mid = (from + to) / 2, white = within(stripes, mid), held = within(H, mid), last = pieces[pieces.length - 1];
    if (white) { sum.white += to - from; if (held) sum.held += to - from; } else { sum.black += to - from; if (!held) sum.left += to - from; }
    if (last && last.white === white && last.held === held) last.to = to; else pieces.push({ from, to, white, held });
  }
  return { white: sum.white ? sum.held / sum.white : 0, black: sum.black ? sum.left / sum.black : 1, pieces };
}
//: Nobody is told: what a hand, a keyboard and a picture on its way to the eye are late (or early) by is not counted. All of a try
//: may be off by up to lag_s the same way, and each press and each letting go by pad_s more: that near a stripe's edge, it was on it.
export function forgiven(R, stripes, holds, cross_s, ease = 1) {
  const B = R.crime.break_in, H = plainHolds(holds); if (!(cross_s > 0) || !H.length) return H;
  const pad = B.pad_s * ease / cross_s, lag = B.lag_s * ease / cross_s; let best = H, most = -1;
  for (let k = -4; k <= 4; k += 1) {
    const by = (lag * k) / 4, near = (x, side) => { let to = x - by, d = pad; for (const s of stripes) if (Math.abs(s[side] - (x - by)) < d) { d = Math.abs(s[side] - (x - by)); to = s[side]; } return to; };
    const moved = plainHolds(H.map(([a, b]) => [near(a, 0), near(b, 1)])), m = marksOf(stripes, moved), good = Math.min(m.white / B.white, 1) + Math.min(m.black / B.black, 1) + (m.white + m.black) / 100 - Math.abs(k) / 1000;
    if (good > most) { most = good; best = moved; }
  }
  return best;
}
//: ``ease``: how much more a practiced hand is forgiven (abilities.mjs pick_ease).
export function judge(R, stripes, holds, cross_s = 0, ease = 1) {
  const B = R.crime.break_in, m = marksOf(stripes, forgiven(R, stripes, holds, cross_s, ease)), white = Math.round(m.white * 100), black = Math.round(m.black * 100);
  return { white, black, ok: white >= B.white * 100 && black >= B.black * 100, words: `${white}% on white, ${black}% on black`, pieces: m.pieces };
}
//: What a car is worth now (dollars): the price of that very car (cars.mjs, by its number ``shade``; without one, its kind's) by its
//: age, a few years as its plate has it.
export function carValue(R, model, plate, shade = null) {
  const V = R.vehicles, m = (shade === null ? null : carOf(R, model, shade)) || V.models[model] || V.models.sedan, age = hash32(String(plate || model), "age") % 13; let share = 1;
  const S = V.used_share_by_age; for (let i = 0; i + 1 < S.length; i += 1) if (age >= S[i][0]) { const k = clamp((age - S[i][0]) / (S[i + 1][0] - S[i][0]), 0, 1); share = S[i][1] + (S[i + 1][1] - S[i][1]) * k; }
  return Math.round(m.price / (R.money?.(1) || 1) * share / 100) * 100;   // (the rules keep prices in cents once loaded)
}
//: The grade of a door's lock, by what is behind it.
export const lockOf = (R, kind) => R.crime.break_in.locks[kind === "shop" ? "shop" : kind === "good" ? "good" : "home"];

export function installBreakIn(CityWorld, CityError) {
  const W = CityWorld.prototype;
  //: ``got``: "in" or "alarm" (the last try missed). ``what``: {kind: "car"|"cycle"|"door", id, plate, owner, ownerName, name, x, z}.
  W.cmd_break_in = function (pid, { got, what = {} } = {}) {
    const p = this.player(pid), car = what.kind !== "door";
    if (!what.id || !["in", "alarm"].includes(got)) throw new CityError("nothing there to break into");
    if (p.x !== undefined && Number.isFinite(what.x) && Math.hypot(p.x - what.x, p.z - what.z) > this.R.crime.break_in.reach_m + 5) throw new CityError("out of reach");
    const alarm = got === "alarm", crime = alarm ? "break_in" : what.kind === "cycle" ? "theft" : car ? "car_theft" : "burglary", name = String(what.name || (car ? "a car" : "a door")).slice(0, 80);
    const o = this.offence(p, crime, { memo: alarm ? `trying to break into ${name}` : car ? `taking ${name}` : `breaking into ${name}`, alarm, x: what.x, z: what.z,
      npc: what.owner ? { id: what.owner, name: what.ownerName || null } : null, ...(car ? { vehicle: { id: what.id, plate: what.plate || null, owner: what.owner || null } } : {}) });
    this.log("break_in", { player: pid, got, kind: what.kind, what: what.id });
    return { got, offence: { id: o.id, crime: o.crime, severity: o.severity, alarm } };
  };
}
