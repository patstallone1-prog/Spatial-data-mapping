// The break-in bar: a black bar with white stripes, a line that crosses it once, a key held on the
// white and let go on the black (docs/171 section 4; numbers in rules.json ``crime.break_in``).
//
//   barOf(R, seed, value)     {stripes: [[from, to], ...] of 0..1, cross_s}: a dearer thing's line is quicker
//   marksOf(stripes, holds)   how it went: the bar in pieces [{from, to, white, held}], and the shares
//                             of the white held and of the black left alone
//   judge(R, stripes, holds)  {white, black, ok, words, pieces}; with the crossing's seconds and a grace (graceS), a hand is forgiven that much at each edge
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
  const [white, black] = [B.stripe[0], B.gap[0]], n = B.stripes[0] + Math.floor(u("n") * (B.stripes[1] - B.stripes[0] + 1));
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
//: A press or a letting go within the grace (graceS) of a stripe's edge, early or late, was on it (the owner, 2 January 2027). Holds that no white is near are
//: left as they were. So how a place of the bar counts is settled that long after the line has gone over it, by what the key had done till then, and
//: nothing after that changes it: the game fills the bar that far behind the line (KerbsideBreakInBar.h, the same law; tests/test_unreal_break_in.py).
export function corrected(stripes, holds, grace) {
  const near = (x, side, after) => { let to = x, d = grace; for (const s of stripes) if (s[side] > after && Math.abs(s[side] - x) <= d) { d = Math.abs(s[side] - x); to = s[side]; } return to; };
  // (One press more than there are stripes: from then on it is tapping, and stays where it was.)
  return plainHolds(plainHolds(holds).map(([from, upto], i) => { if (i > stripes.length) return [from, upto]; const a = near(from, 0, -1); return [a, near(upto, 1, a)]; }));
}
//: A try's grace (s) at something worth ``value``: with the line's speed it is what makes a used car open to an ordinary hand's one try about 60 times in a
//: hundred and a dear new one about 35 (the owner, 2 January 2027; tests/city_break_in.test.mjs has the hand): 60 up to 20,000, evenly down to 35 at 80,000, and
//: that above. With a quicker line and more of it for the dearest, blind tapping would be nearly as good as trying. ``ease``: how much more a practiced hand is forgiven (abilities.mjs pick_ease).
export function graceS(R, value, ease = 1) {
  const G = R.crime.break_in.grace, v = clamp(Number(value) || 0, G[0][0], G[G.length - 1][0]), i = Math.max(1, G.findIndex(([at]) => at >= v)), [a, b] = [G[i - 1], G[i]];
  return Math.round((a[1] + ((b[1] - a[1]) * Math.log(v / a[0])) / Math.log(b[0] / a[0])) * ease * 1000) / 1000;
}
export function judge(R, stripes, holds, cross_s = 0, grace_s = 0) {
  const B = R.crime.break_in, m = marksOf(stripes, cross_s > 0 && grace_s > 0 ? corrected(stripes, holds, grace_s / cross_s) : holds), white = Math.round(m.white * 100), black = Math.round(m.black * 100);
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
