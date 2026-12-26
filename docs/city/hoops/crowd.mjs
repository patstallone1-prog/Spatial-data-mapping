// Who is on a court, and when (docs/180 section 7). The court's own people, never the residents the city
// walks about: each comes at a time of their own and leaves at another, so the numbers go up and down one or
// two at a time, odd or even, nought to ten, and quite often nobody. A pure function of the court, the day
// and the hour: everyone who looks sees the same people.

import { looksOf } from "../wardrobe.mjs";

export const MOST = 10, HOMES_FULL = 4500;                 // (people living within 400 m of a court as busy as they get)
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngOf(s) { let a = hash(s) || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const bell = (r) => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(2 * Math.PI * r());
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

//: When people turn up, by the hour (6 to 21): after school and work in the week, most of the day at the weekend.
const WEEK = [0.15, 0.3, 0.3, 0.25, 0.25, 0.35, 0.7, 0.6, 0.6, 1.2, 2.2, 2.8, 2.4, 1.6, 0.7, 0.2], WEEKEND = [0.1, 0.3, 0.8, 1.4, 1.8, 1.9, 1.7, 1.8, 2, 2, 1.9, 1.6, 1.2, 0.8, 0.4, 0.1];
export function profile(id) {
  const r = rngOf(id + "|who"), female = r() < 1 / 7, age = Math.round(16 + 29 * r() ** 2.3), talent = clamp(0.5 + bell(r) * 0.19, 0.08, 0.95), of = (k = 0.15) => clamp(talent + bell(r) * k, 0.05, 0.97), old = clamp((age - 30) / 30, 0, 0.5);
  const height = clamp(female ? 1.68 + bell(r) * 0.065 : 1.8 + bell(r) * 0.075, 1.52, 2.03), { heritage, skin, hair } = looksOf({ id }, {});
  const pick = (l) => l[Math.floor(r() * l.length) % l.length], bottom = pick(["#16181d", "#1d2433", "#2b2e34", "#5a1f24", "#23355a", "#3a3d42", "#1c1c1c", "#6b6f76"]);
  const look = { top: pick(["#f1efe9", "#1c1d20", "#23355a", "#7a2026", "#4b5560", "#c9a23a", "#1f4d3a", "#8d9399", "#5b2f6b", "#c4571d", "#dfe3e6", "#2a2d33"]), bottom, shoes: pick(["#f2f2f0", "#1a1a1c", "#c33a2c", "#2c4f8f", "#e6e2d8", "#3a3a3e"]), hair, skin, heritage, garment: "tee", legs: "shorts", wear: { top: female ? /crude_t-shirt|casualsuit0[12]/ : /polo_shirt|casualsuit0[46]/, bottom: /hoops_shorts/, shoes: /^shoes0/ }, shoe: "sneaker", cut: female ? pick(["long", "long", "collar", "short"]) : r() < 0.9 ? "short" : "collar", bald: !female && age > 32 && r() < 0.2, age, sport: true };
  // (Quick feet and a high jump go before a good shot does.)
  return { id, female, age, height, hand: r() < 0.89 ? 1 : 2, look, build: female ? 0.9 : 0.96 + r() * 0.08, skill: { shoot: of(), handle: of(), pass: of(), defend: of(), speed: clamp(of(0.12) - old * 0.8, 0.05, 0.95), jump: clamp(of(0.14) - old, 0.05, 0.95) } };
}
//: Everyone who comes to court ``c`` ({id, s}) on day ``day`` ({key: a name for the day, weekend}), with ``near`` people
//: living within 400 m: [{id, in, out (hours)}], as they come.
export function comers(c, day, near = 1500) {
  const r = rngOf(`${c.id}|${day.key}`), busy = clamp(near / HOMES_FULL, 0.03, 1) ** 0.8, size = c.s === "basketball" ? 1 : c.s === "basketball_half" ? 0.72 : 0.45;
  // Some days a court fills; some days it does not, for no reason anyone knows.
  const mean = (day.weekend ? 58 : 40) * busy * size * Math.exp(bell(r) * 0.55 - 0.12), n = Math.max(0, Math.round(mean + bell(r) * Math.sqrt(mean))), H = day.weekend ? WEEKEND : WEEK, sum = H.reduce((a, b) => a + b, 0), out = [];
  for (let i = 0; i < n; i += 1) {
    let u = r() * sum, k = 0; while (u > H[k] && k < H.length - 1) { u -= H[k]; k += 1; } const at = 6 + k + u / H[k], stay = clamp(0.32 + -Math.log(1 - r() * 0.95) * 0.55, 0.3, 2.4), pals = r() < 0.34 ? 1 : 0;
    for (let j = 0; j <= pals && i + j < n; j += 1) out.push({ id: `hoops:${c.id}:${Math.floor(r() * 90)}:${out.length}`, in: at + j * 0.012 + r() * 0.01, out: at + stay * (0.85 + r() * 0.3) }); i += pals;
  }
  return out.sort((a, b) => a.in - b.in);
}
//: Who is there at ``hour`` (0 to 24): never more than ten (one who finds it full goes home), nobody in the
//: rain or once it is dark (``light`` {rise, set, lit}).
export function present(list, hour, { rain = 0, light = { rise: 6.5, set: 19.5, lit: false } } = {}) {
  if (rain > 0.12) return []; const out = [], here = []; const last = light.lit ? 22 : light.set + 0.35, first = light.rise;
  if (hour < first || hour > last) return out;
  for (const p of list) { for (let i = here.length - 1; i >= 0; i -= 1) if (here[i].out <= p.in) here.splice(i, 1); if (here.length < MOST) here.push(p); if (p.in <= hour && p.out > hour && here.includes(p)) out.push(p); }
  return out.filter((p) => p.in <= hour && p.out > hour).slice(0, MOST);
}
//: When it is light in San Francisco on ``date`` (local hours): {rise, set, lit}.
export function daylight(date, lit = false) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0), n = (date.getTime() - start) / 864e5, tilt = -0.4093 * Math.cos((2 * Math.PI * (n + 10)) / 365.25), h = (Math.acos(clamp(-Math.tan(0.6597) * Math.tan(tilt), -1, 1)) * 12) / Math.PI;
  // (Clocks go on an hour from the second Sunday of March to the first of November.)
  const first = (m, k) => { const d = new Date(Date.UTC(date.getUTCFullYear(), m, 1)).getUTCDay(); return Date.UTC(date.getUTCFullYear(), m, 1 + ((7 - d) % 7) + 7 * (k - 1)); }, summer = date.getTime() > first(2, 2) && date.getTime() < first(10, 1), noon = 12.17 + (summer ? 1 : 0);
  return { rise: noon - h, set: noon + h, lit };
}
