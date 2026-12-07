// Opening hours as the businesses really keep them: a week of open spells, from the city's record
// of real hours (docs/city/opening-hours.json, built by scripts/build_opening_hours.py from
// OpenStreetMap and the chains' own store finders), or -- for a business with none recorded -- a
// typical week for its kind, chosen per business from a few real patterns (one restaurant shuts
// on Mondays, another opens for dinner only).
//
// The record is canonical: nothing in the game writes to it. A player who buys or opens a
// business is given a copy (``b.week``) to change in City mode, and can put the real hours back.
//
// A week is seven days, Sunday first (a city time's ``weekday``), each a list of [from, to] in
// hours; ``to`` past 24 runs on after midnight ("Fr 18:00-02:00" is Friday [18, 26]).
// Pure (tests/city_opening_hours.test.mjs).

import { hash32 } from "./people.mjs";

export const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
//: Every business open round the clock (the owner, 12-06: "just leave them open 24 / 7 (keep the
//: info on each store's hours it may be useful later)"). The hours are still read, kept and
//: shown (formatWeek, the door's hours sign, ``kept`` in hoursNote); only the decisions -- may
//: you go in, does a shop sell this hour, does a person go there now -- ignore them while
//: ``roundTheClock`` is true. Set it false to have the real hours back (the tests do).
export const HOURS = { roundTheClock: true };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_RE = /^(Su|Mo|Tu|We|Th|Fr|Sa)(?:\s*-\s*(Su|Mo|Tu|We|Th|Fr|Sa))?$/;
const TIME_RE = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g;

//: The days a selector such as "Mo-We,Fr-Su" or "Sa, Su" names (indices, Sunday 0), or null if it
//: is not one.
function daysOf(sel) {
  const out = new Set();
  for (const part of sel.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = DAY_RE.exec(part);
    if (!m) return null;
    const a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a;
    for (let d = a, k = 0; k < 7; d = (d + 1) % 7, k += 1) { out.add(d); if (d === b) break; }
  }
  return out.size ? out : null;
}
//: The spells in "11:30-14:30,17:30-22:00" (closing at or before opening runs past midnight).
function spellsOf(text) {
  const out = [];
  for (const m of text.matchAll(TIME_RE)) {
    const from = +m[1] + +m[2] / 60;
    let to = +m[3] + +m[4] / 60;
    if (to <= from) to += 24;
    if (from < 24 && to > from) out.push([from, Math.min(from + 24, to)]);
  }
  return out;
}
//: An OpenStreetMap ``opening_hours`` value as a week, or null when none of it can be read.
//: Read: "24/7"; day selectors and ranges ("Mo-Fr", "Mo-We,Fr-Su", "Sa, Su"); several spells a day;
//: "off" / "closed"; a rule with no days (every day, or -- straight after a rule that named its
//: days -- more of that rule, as "Su 10:00-15:00; 16:30-22:00" is meant); a later rule replacing
//: an earlier one for the days it names; ", Sa-Su 11:00-15:00" adding to them. Public holidays
//: ("PH off") and anything else are left out.
export function parseHours(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const week = Array.from({ length: 7 }, () => []), ALL = new Set([0, 1, 2, 3, 4, 5, 6]);
  if (/^\s*24\/7\s*$/.test(text)) { for (const d of week) d.push([0, 24]); return week; }
  const complete = (s) => /\d:\d{2}|\b(off|closed)\b/i.test(s);
  let any = false, last = null;
  for (const raw of text.split(";")) {
    // A "," that begins a new day selector begins another rule, added to the days it names --
    // once the rule before it is whole ("Sa, Su 10:30-14:30" is one rule).
    const parts = [];
    for (const piece of raw.split(/,(?=\s*(?:Su|Mo|Tu|We|Th|Fr|Sa|PH)\b)/)) {
      if (parts.length && !complete(parts[parts.length - 1])) parts[parts.length - 1] += `,${piece}`;
      else parts.push(piece);
    }
    parts.forEach((part, i) => {
      const r = part.trim();
      if (!r || /^PH\b/.test(r)) return;
      const m = /^((?:Su|Mo|Tu|We|Th|Fr|Sa)(?:\s*-\s*(?:Su|Mo|Tu|We|Th|Fr|Sa))?(?:\s*,\s*(?:Su|Mo|Tu|We|Th|Fr|Sa)(?:\s*-\s*(?:Su|Mo|Tu|We|Th|Fr|Sa))?)*)\b(.*)$/.exec(r);
      const named = m ? daysOf(m[1]) : null;
      // No days: every day -- or, straight after a rule that named its days, more of that rule.
      const days = named || (last ? last.days : ALL), rest = named ? m[2] : r;
      const adding = i > 0 || (!named && last !== null);
      if (/^\s*(off|closed)\b/i.test(rest)) { for (const d of days) week[d] = []; last = { days }; any = true; return; }
      const spells = spellsOf(rest);
      if (!spells.length) return;
      for (const d of days) week[d] = adding ? [...week[d], ...spells] : [...spells];
      last = { days }; any = true;
    });
  }
  if (!any || week.every((d) => !d.length)) return null;
  for (const d of week) d.sort((x, y) => x[0] - y[0]);
  return week;
}

//: Whether a business keeping ``week`` is open on ``weekday`` at ``hour`` (0-24, a fraction for
//: the minutes): a spell of that day, or one of the day before that runs past midnight.
export function openAt(week, weekday, hour) {
  if (!week) return false;
  for (const [a, b] of week[weekday] || []) if (hour >= a && hour < b) return true;
  for (const [, b] of week[(weekday + 6) % 7] || []) if (b > 24 && hour < b - 24) return true;
  return false;
}
//: The first opening and the last closing on ``weekday`` ([from, to], ``to`` maybe past 24), or null.
export function daySpan(week, weekday) {
  const d = week?.[weekday];
  if (!d?.length) return null;
  return [d[0][0], Math.max(...d.map((s) => s[1]))];
}
//: The hours most days keep, as one [open, close] (the older ``hours`` of a business): the
//: commonest day's span, the earliest opening and latest closing on a tie.
export function weekSpan(week) {
  const spans = DAYS.map((_, d) => daySpan(week, d)).filter(Boolean);
  if (!spans.length) return null;
  const count = new Map();
  for (const s of spans) { const k = s.join(); count.set(k, (count.get(k) || 0) + 1); }
  const [best] = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const [o, c] = best[0].split(",").map(Number);
  return [Math.floor(o), Math.ceil(c)];
}
//: A week for the same [open, close] every day (a player's "open 9 to 6").
export const everyDay = (open, close) => Array.from({ length: 7 }, () => [[open, close]]);
//: An hour as the game writes it ("09:30"; a closing past midnight as the next day's "02:00").
const clock = (h) => {
  const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
//: One day's spells, touching ones joined ("11:00–15:00, 15:00–22:00" is "11:00–22:00").
function joined(day) {
  const out = [];
  for (const [a, b] of day) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
//: The week in a line: "Mon–Fri 09:00–17:00 · Sat 10:00–14:00 · Sun closed".
export function formatWeek(week) {
  if (!week) return "";
  const text = (d) => { const j = joined(week[d]); return !j.length ? "closed" : j.length === 1 && j[0][0] === 0 && j[0][1] >= 24 ? "open 24 hours" : j.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", "); };
  const order = [1, 2, 3, 4, 5, 6, 0], out = [];
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && text(order[j + 1]) === text(order[i])) j += 1;
    out.push(`${DAY_NAMES[order[i]]}${j > i ? `–${DAY_NAMES[order[j]]}` : ""} ${text(order[i])}`);
    i = j + 1;
  }
  if (out.length === 1 && out[0] === "Mon–Sun open 24 hours") return "Open 24 hours";
  return out.length === 1 && out[0].startsWith("Mon–Sun ") ? `Every day ${out[0].slice(8)}` : out.join(" · ");
}

//: A kind's typical weeks where the record has none: a few real patterns each (San Francisco shops
//: as they commonly keep them), one chosen per business, so the street's restaurants do not all
//: open at the same minute. Hours in the OpenStreetMap form, read by parseHours.
export const TYPICAL_HOURS = {
  cafe: ["Mo-Fr 06:30-17:00; Sa-Su 07:30-17:00", "Mo-Su 07:00-16:00", "Mo-Fr 06:00-18:00; Sa-Su 07:00-18:00"],
  bakery: ["Mo-Su 07:00-16:00", "Tu-Su 07:30-15:00", "Mo-Sa 07:00-18:00; Su 08:00-15:00"],
  restaurant: ["Mo-Th 11:30-21:30; Fr-Sa 11:30-22:30; Su 11:30-21:00", "Tu-Su 17:00-22:00", "Tu-Th 11:30-14:30,17:00-21:30; Fr-Sa 11:30-14:30,17:00-22:30; Su 10:00-15:00,17:00-21:00"],
  diner: ["Mo-Su 07:00-15:00", "Mo-Fr 07:00-15:00; Sa-Su 08:00-16:00"],
  american: ["Mo-Su 11:00-22:00", "Mo-Th 11:30-21:30; Fr-Sa 11:30-23:00; Su 11:30-21:00"],
  mexican: ["Mo-Su 10:00-22:00", "Mo-Th 11:00-21:30; Fr-Sa 11:00-23:00; Su 11:00-21:00"],
  pizza: ["Mo-Su 11:00-22:00", "Su-Th 11:00-22:00; Fr-Sa 11:00-24:00"],
  ice_cream: ["Mo-Su 12:00-22:00", "Mo-Th 13:00-21:00; Fr-Su 12:00-22:30"],
  deli: ["Mo-Sa 08:00-18:00; Su 09:00-16:00", "Mo-Fr 07:00-16:00; Sa 09:00-15:00"],
  bar: ["Mo-Th 16:00-02:00; Fr 15:00-02:00; Sa-Su 12:00-02:00", "Mo-Su 17:00-02:00", "Tu-Sa 17:00-01:00"],
  grocery: ["Mo-Su 07:00-22:00", "Mo-Su 08:00-21:00"],
  convenience: ["Mo-Su 07:00-24:00", "Mo-Su 06:00-02:00"],
  liquor: ["Mo-Su 09:00-24:00", "Mo-Su 08:00-02:00"],
  wine_shop: ["Mo-Sa 11:00-20:00; Su 12:00-18:00", "Tu-Su 12:00-20:00"],
  smoke_shop: ["Mo-Su 10:00-21:00"],
  pharmacy: ["Mo-Fr 08:00-21:00; Sa-Su 09:00-18:00", "Mo-Fr 09:00-19:00; Sa 09:00-17:00"],
  clinic: ["Mo-Fr 08:00-17:00", "Mo-Fr 08:30-17:30; Sa 09:00-13:00"],
  dentist: ["Mo-Fr 08:00-17:00", "Mo-Th 08:00-17:00; Fr 08:00-14:00"],
  optician: ["Tu-Sa 10:00-18:00", "Mo-Fr 10:00-18:00; Sa 10:00-17:00"],
  vet: ["Mo-Fr 08:00-18:00; Sa 09:00-14:00"],
  gym: ["Mo-Fr 05:00-22:00; Sa-Su 07:00-20:00", "Mo-Fr 06:00-21:00; Sa-Su 08:00-18:00"],
  hardware: ["Mo-Sa 08:00-19:00; Su 09:00-18:00"],
  auto_parts: ["Mo-Sa 08:00-19:00; Su 09:00-17:00"],
  clothing: ["Mo-Sa 10:00-19:00; Su 11:00-18:00", "Mo-Sa 11:00-19:00; Su 11:00-17:00", "Tu-Sa 11:00-18:00; Su 12:00-17:00"],
  shoes: ["Mo-Sa 10:00-19:00; Su 11:00-18:00"],
  books: ["Mo-Sa 10:00-20:00; Su 10:00-18:00"],
  florist: ["Mo-Sa 09:00-18:00; Su 10:00-16:00", "Mo-Fr 09:00-18:00; Sa 10:00-17:00"],
  salon: ["Tu-Sa 10:00-19:00; Su 10:00-17:00", "Tu-Fr 10:00-20:00; Sa 09:00-18:00"],
  barber: ["Tu-Sa 09:00-19:00; Su 10:00-16:00", "Mo-Sa 09:00-19:00"],
  nail_salon: ["Mo-Sa 10:00-19:30; Su 10:00-18:00"],
  spa: ["Mo-Su 10:00-20:00", "Mo-Su 09:00-21:00"],
  beauty: ["Mo-Sa 10:00-19:00; Su 11:00-18:00"],
  laundry: ["Mo-Su 07:00-22:00", "Mo-Su 06:00-23:00"],
  dry_cleaner: ["Mo-Fr 07:00-19:00; Sa 09:00-17:00"],
  hotel: ["24/7"],
  fuel: ["Mo-Su 06:00-23:00", "24/7"],
  pet: ["Mo-Sa 09:00-20:00; Su 10:00-18:00"],
  pet_grooming: ["Tu-Sa 08:00-17:00"],
  phone_store: ["Mo-Sa 10:00-20:00; Su 11:00-18:00"],
  electronics: ["Mo-Sa 10:00-20:00; Su 11:00-18:00"],
  gifts: ["Mo-Sa 10:00-19:00; Su 11:00-18:00", "Mo-Su 11:00-18:00"],
  gallery: ["We-Sa 11:00-18:00; Su 12:00-17:00", "Tu-Sa 10:00-17:00"],
  jewelry: ["Tu-Sa 11:00-18:00; Su 12:00-17:00", "Mo-Sa 10:00-18:00"],
  toys: ["Mo-Sa 10:00-18:00; Su 11:00-17:00"],
  bike: ["Mo-Fr 10:00-19:00; Sa-Su 10:00-17:00"],
  home: ["Mo-Sa 10:00-18:00; Su 11:00-17:00"],
  print_ship: ["Mo-Fr 08:30-18:30; Sa 09:00-16:00"],
  general: ["Mo-Sa 10:00-19:00; Su 11:00-18:00"],
  law_office: ["Mo-Fr 09:00-17:00"],
  staffing: ["Mo-Fr 09:00-17:00"],
  bank: ["Mo-Fr 09:00-17:00; Sa 09:00-13:00", "Mo-Fr 09:00-17:00"],
};
//: The restaurant kinds keep a restaurant's patterns unless they have their own.
const FOOD_KINDS = new Set(["japanese", "chinese", "thai", "vietnamese", "indian", "korean", "italian", "mediterranean", "seafood"]);
const PARSED = new Map();
const parsed = (text) => { if (!PARSED.has(text)) PARSED.set(text, parseHours(text)); return PARSED.get(text); };
//: A kind's typical week for one business (``seed``: its id), or null for a kind with none.
export function typicalWeek(kind, seed = "") {
  const list = TYPICAL_HOURS[kind] || (FOOD_KINDS.has(kind) ? TYPICAL_HOURS.restaurant : null);
  if (!list) return null;
  return parsed(list[hash32(String(seed), "hours", kind) % list.length]);
}

// ---- the record ----------------------------------------------------------------------------------

//: The record (docs/city/opening-hours.json) put where the rules are, read once: building id ->
//: its tenants' real hours [{n (name), t (kind), oh, week, src}].
export function attachRealHours(R, json) {
  const byPlace = new Map();
  for (const [id, list] of Object.entries(json?.places || {})) {
    const rows = list.map((x) => ({ n: x.n, t: x.t || null, oh: x.oh, src: x.src, week: parseHours(x.oh) })).filter((x) => x.week);
    if (rows.length) byPlace.set(String(id), Object.freeze(rows));
  }
  Object.defineProperty(R, "realHours", { value: byPlace, enumerable: false, configurable: true });
  return byPlace;
}
//: A place's real hours, for one of its tenants: the one of that ``kind`` or ``name`` if it has
//: several, else its first. {week, oh, src, name} or null.
export function realHoursOf(R, place, { kind = null, name = null } = {}) {
  const rows = R?.realHours?.get(String(place?.id ?? place));
  if (!rows?.length) return null;
  const row = (name && rows.find((x) => x.n === name)) || (kind && rows.find((x) => x.t === kind)) || rows[0];
  return { week: row.week, oh: row.oh, src: row.src, name: row.n };
}
//: The hours a place keeps for ``kind``: its real ones where recorded ({real: true}), else its
//: kind's typical week ({real: false}); null for a kind that has neither.
export function hoursOfPlace(R, place, kind, { name = null } = {}) {
  const real = realHoursOf(R, place, { kind, name });
  if (real) return { ...real, real: true };
  const week = typicalWeek(kind, place?.id ?? place);
  return week ? { week, real: false, src: "typical", oh: null, name: null } : null;
}
//: Whether a place is open for ``task``-like visits at a city time: open for any of its kinds
//: (``kinds``, the shop kinds it has). A place with no hours for any of them is taken as open.
export function placeOpenAt(R, place, kinds, weekday, hour) {
  if (HOURS.roundTheClock) return true;
  let known = false;
  for (const kind of kinds) {
    const h = hoursOfPlace(R, place, kind);
    if (!h) continue;
    known = true;
    if (openAt(h.week, weekday, hour)) return true;
  }
  return !known;
}

//: Open or shut now, in a few words, for one or more weeks kept at one door (a place with two
//: tenants is open while either is): {open, text} -- "open till 21:00", "open 24 hours",
//: "opens 07:00", "opens Tue 11:00". Null with no week at all.
export function hoursNote(weeks, weekday, hour) {
  const kept = keptHoursNote(weeks, weekday, hour);
  // (Round the clock: open, and the hours it keeps as ``kept``, for later.)
  return kept && HOURS.roundTheClock ? { open: true, text: "open 24 hours", kept } : kept;
}
function keptHoursNote(weeks, weekday, hour) {
  const isWeek = (x) => Array.isArray(x) && x.length === 7 && x.every((d) => Array.isArray(d) && d.every((sp) => typeof sp?.[0] === "number"));
  const list = (isWeek(weeks) ? [weeks] : weeks || []).filter(isWeek);
  if (!list.length) return null;
  // Every spell of the coming week as [start, end] in hours from this day's midnight.
  const spells = [];
  for (const w of list) for (let k = -1; k < 8; k += 1) for (const [a, b] of w[(weekday + k + 7) % 7] || []) spells.push([a + 24 * k, b + 24 * k]);
  spells.sort((x, y) => x[0] - y[0]);
  const now = spells.filter(([a, b]) => hour >= a && hour < b);
  if (now.length) {
    // Till when, following spells that run into one another (two tenants, or one past midnight).
    let end = Math.max(...now.map((s) => s[1]));
    for (let moved = true; moved;) { moved = false; for (const [a, b] of spells) if (a <= end && b > end) { end = b; moved = true; } }
    return { open: true, text: end - hour >= 24 * 7 ? "open 24 hours" : `open till ${clock(end)}` };
  }
  const next = spells.find(([a]) => a > hour);
  if (!next) return { open: false, text: "closed" };
  const day = Math.floor(next[0] / 24);
  return { open: false, text: day === 0 ? `opens ${clock(next[0])}` : day === 1 && next[0] - hour < 12 ? `opens ${clock(next[0])}` : `opens ${DAY_NAMES[(weekday + day) % 7]} ${clock(next[0])}` };
}
