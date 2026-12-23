// Who knows whom among the city's people, and the days they spend some of together.
//
// Ties: a household (the family, the flatmates); the neighbours in the same building; the people
// they work with; a few friends -- of an age, living near, or met at work; the parents whose
// children are at the same school; and a regular's face at the café or grocer they use, known to
// its staff. Every tie is drawn from the pair (both people, in either order, the same seed), so it
// is the same both ways and the same in every browser and on the server, and nothing is stored.
//
// Meet-ups: now and then two friends meet -- coffee or lunch at the weekend, dinner or a drink on a
// weekday evening, or one goes round to the other's -- when both are at home and free then. The
// meeting is the pair's (the same day, time and place from either side), it is fitted only into
// time each of them would otherwise spend at home, at a place open for all of it, and it moves
// nothing else of their day. A host is at home "with a friend over"; the guest goes round.
//
// The ties are worked out a person at a time, when first asked for (relationsFor), from indexes made
// once a roster version. Pure but for that cache (tests/city_relations.test.mjs).

import { hash32 } from "./people.mjs";
import { openSpells, TASKS } from "./routines.mjs";

export const TIES = {
  //: Friends near home: how many on average (the pair's chance is scaled by how many could be one),
  //: how far their homes may be apart (m), and how fast the chance falls with years between them.
  friends: 2.6, reach_m: 200, age_years: 8, coworker_friend: 4, same_building: 2.5,
  //: Neighbours in the same building known by name (the pair's chance); parents at one school.
  neighbour: 0.45, school_parent: 0.35,
  //: How many of each are named at most (the panel, the voices).
  shown: { neighbour: 4, coworker: 5, friend: 6, school_parent: 3, regular: 4 },
  //: A pair of friends' chance of a meet-up on a given day, and how long each kind is (game min).
  meet_daily: 0.1,
  meet: {
    coffee: { keys: TASKS.coffee.keys, hours: [9.5, 11.5], len: [40, 70], weekend: true, label: "Coffee with" },
    lunch: { keys: TASKS.lunch.keys, hours: [12, 13.5], len: [50, 80], weekend: true, label: "Lunch with" },
    dinner: { keys: TASKS.dinner.keys, hours: [18.5, 19.75], len: [75, 105], label: "Dinner with" },
    drink: { keys: TASKS.drink.keys, hours: [19.5, 21.5], len: [60, 110], label: "Drinks with" },
    visit: { keys: [], hours: [14, 20.5], len: [60, 120], home: true, label: "Visiting" },
  },
};
const u01 = (...parts) => hash32(...parts) / 4294967296;
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const INDEX = new WeakMap();
//: The roster's indexes (made again when its version changes): who lives in each building, who
//: works at each place, whose home is in each square, each school's parents, each shop's regulars.
function indexOf(roster) {
  let ix = INDEX.get(roster);
  if (ix && ix.version === roster.version && ix.n === roster.people.size) return ix;
  const byHome = new Map(), byWork = new Map(), byCell = new Map(), bySchool = new Map(), byRegular = new Map(), regularOf = new Map(), schoolsOf = new Map(), C = TIES.reach_m;
  const homeOf = (p) => roster.places.get(p.home);
  const add = (m, k, v) => { if (k === null || k === undefined) return; let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(v); };
  // The cafés and grocers a regular is drawn from (the three nearest home).
  const shops = roster.list.filter((pl) => pl.keys?.has?.("shop:cafe") || pl.keys?.has?.("shop:grocery") || pl.keys?.has?.("shop:bakery") || pl.keys?.has?.("shop:deli"));
  const nearOf = new Map();
  for (const p of roster.people.values()) {
    if (p.visitor) continue;
    add(byHome, p.home, p);
    if (p.work && p.age >= 16 && p.role !== "student") add(byWork, p.work, p);
    const h = homeOf(p);
    if (h && p.age >= 16) add(byCell, `${Math.floor(h.x / C)},${Math.floor(h.z / C)}`, p);
    if (h && p.age >= 18 && shops.length) {
      // (Once a home, not once a person, and the three kept as they are come by: a sort of every
      // shop for every grown-up held a frame up for most of a second, 2026-12-22.)
      let near = nearOf.get(p.home);
      if (!near) {
        near = [];
        for (const s of shops) {
          const d = Math.hypot(s.x - h.x, s.z - h.z);
          if (near.length === 3 && !(d < near[2][0])) continue;
          let at = near.length; while (at > 0 && d < near[at - 1][0]) at -= 1;
          near.splice(at, 0, [d, s]); if (near.length > 3) near.pop();
        }
        nearOf.set(p.home, near);
      }
      if (near[0][0] < 700) { const at = near[hash32(p.id, "regular") % near.length][1].id; add(byRegular, at, p); regularOf.set(p.id, at); }
    }
  }
  // A school's parents: the adults of each household with a child there.
  for (const p of roster.people.values()) {
    if (!(p.age >= 5 && p.age < 18) || !p.work) continue;
    const school = roster.places.get(p.work);
    if (!school?.keys?.has?.("use:school")) continue;
    const hh = roster.householdOf?.(p);
    for (const m of hh?.members || []) if (m.adult) {
      const q = roster.people.get(`npc:${p.home}:${m.k}`);
      if (!q || bySchool.get(school.id)?.includes(q)) continue;
      add(bySchool, school.id, q); add(schoolsOf, q.id, school.id);
    }
  }
  // How many could be one's friend round each square (the nine squares' people), once.
  const counts = new Map();
  for (const key of byCell.keys()) {
    const [i, j] = key.split(",").map(Number);
    let n = 0;
    for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) n += byCell.get(`${i + a},${j + b}`)?.length || 0;
    counts.set(key, n);
  }
  // Each grown-up a number, with where they live, their age, household and work, for the friends'
  // test (run over hundreds of pairs a person: kept to plain numbers).
  const num = new Map(), hx = [], hz = [], age = [], hhOf = [], workOf = [], people = [];
  for (const p of roster.people.values()) {
    const h = homeOf(p);
    if (p.visitor || !h || !(p.age >= 16)) continue;
    num.set(p.id, people.length); people.push(p); hx.push(h.x); hz.push(h.z); age.push(p.age);
    hhOf.push(hash32(p.hh || p.id)); workOf.push(p.work && p.role !== "student" ? hash32(p.work) : -1);
  }
  const cellNums = new Map();
  for (const [key, list] of byCell) cellNums.set(key, Int32Array.from(list.filter((q) => num.has(q.id)).map((q) => num.get(q.id))));
  const workNums = new Map();
  for (const [key, list] of byWork) workNums.set(key, Int32Array.from(list.filter((q) => num.has(q.id)).map((q) => num.get(q.id))));
  ix = { version: roster.version, n: roster.people.size, byHome, byWork, byCell, bySchool, byRegular, regularOf, schoolsOf, counts, memo: new Map(),
    num, hx, hz, age, hhOf, workOf, people, cellNums, workNums, seeds: people.map((q) => hash32(q.id, "friend-seed")),
    nearN: Int32Array.from(people.map((q, i) => counts.get(`${Math.floor(hx[i] / C)},${Math.floor(hz[i] / C)}`) || 0)) };
  INDEX.set(roster, ix);
  return ix;
}
//: How many could be friends of someone living in a home's square (its nine squares' people).
function aroundCount(ix, roster, p) {
  const h = roster.places.get(p.home), C = TIES.reach_m;
  return h ? ix.counts.get(`${Math.floor(h.x / C)},${Math.floor(h.z / C)}`) || 0 : 0;
}
//: Whether people number i and j are friends: the pair's own draw (from both their seeds, in either
//: order) against a chance that is the same from either side -- the years between them, met at
//: work, the same building -- over how many each could have.
function friendsN(ix, i, j, ni, nj) {
  if (i === j || ix.hhOf[i] === ix.hhOf[j]) return false;
  const work = ix.workOf[i] !== -1 && ix.workOf[i] === ix.workOf[j];
  const dx = ix.hx[i] - ix.hx[j], dz = ix.hz[i] - ix.hz[j], d2 = dx * dx + dz * dz, R2 = (TIES.reach_m * 1.5) ** 2;
  if (!work && d2 > R2) return false;
  const f = Math.exp(-Math.abs(ix.age[i] - ix.age[j]) / TIES.age_years) * (work ? TIES.coworker_friend : 1) * (d2 < 1 ? TIES.same_building : 1);
  const lo = Math.min(ix.seeds[i], ix.seeds[j]), hi = Math.max(ix.seeds[i], ix.seeds[j]);
  let h = Math.imul(lo ^ 0x9e3779b9, 2654435761) ^ Math.imul(hi + 0x7f4a7c15, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296 < TIES.friends * FRIEND_SCALE * f / Math.sqrt(Math.max(1, ni) * Math.max(1, nj));
}
//: (The chance's scale: so that the friends near home come to about TIES.friends a grown-up,
//: measured on the City's Marina, 2026-12-02.)
const FRIEND_SCALE = 4;
//: Everyone a resident knows, by kind: [{id, kind, name}] -- household first, then friends,
//: neighbours, the people they work with, school parents; and ``regular`` (the shop they are a
//: regular at) and ``regulars`` (for those working at one: the faces they know).
export function relationsFor(roster, p) {
  if (!p || p.visitor) return { ties: [], regular: null, regulars: [] };
  const ix = indexOf(roster);
  if (ix.memo.has(p.id)) return ix.memo.get(p.id);
  const ties = [], seen = new Set([p.id]);
  const tie = (q, kind) => { if (q && !seen.has(q.id)) { seen.add(q.id); ties.push({ id: q.id, kind, name: q.name }); } };
  const hh = roster.householdOf?.(p);
  for (const m of hh?.members || []) tie(roster.people.get(`npc:${p.home}:${m.k}`), hh.kind === "flatmates" ? "flatmate" : "family");
  const me = ix.num.get(p.id);
  if (me !== undefined) {
    // The candidates: those living round them, and those they work with.
    const h = roster.places.get(p.home), C = TIES.reach_m, ci = Math.floor(h.x / C), cj = Math.floor(h.z / C), na = aroundCount(ix, roster, p);
    const fr = [];
    // (The squares do not overlap; a workmate living in them was looked at there already.)
    const near = (j) => Math.abs(Math.floor(ix.hx[j] / C) - ci) <= 1 && Math.abs(Math.floor(ix.hz[j] / C) - cj) <= 1;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const k of ix.cellNums.get(`${ci + i},${cj + j}`) || []) if (friendsN(ix, me, k, na, ix.nearN[k])) fr.push(ix.people[k]);
    for (const k of ix.workNums.get(p.work) || []) if (!near(k) && friendsN(ix, me, k, na, ix.nearN[k])) fr.push(ix.people[k]);
    fr.sort((x, y) => hash32(pairKey(p.id, x.id), "close") - hash32(pairKey(p.id, y.id), "close"));
    for (const q of fr.slice(0, TIES.shown.friend)) tie(q, "friend");
  }
  let n = 0;
  for (const q of ix.byHome.get(p.home) || []) if (q.hh !== p.hh && q.age >= 16 && p.age >= 16 && u01(pairKey(p.id, q.id), "neighbour") < TIES.neighbour && n < TIES.shown.neighbour) { tie(q, "neighbour"); n += 1; }
  n = 0;
  if (p.work && p.role !== "student") for (const q of ix.byWork.get(p.work) || []) if (n < TIES.shown.coworker && !seen.has(q.id)) { tie(q, "coworker"); n += 1; }
  n = 0;
  for (const school of ix.schoolsOf.get(p.id) || []) for (const q of ix.bySchool.get(school) || []) if (n < TIES.shown.school_parent && q.hh !== p.hh && u01(pairKey(p.id, q.id), "school") < TIES.school_parent && !seen.has(q.id)) { tie(q, "school_parent"); n += 1; }
  const regular = ix.regularOf.get(p.id) ?? null;
  const regulars = p.work && p.role !== "student" ? (ix.byRegular.get(p.work) || []).filter((q) => q.hh !== p.hh).slice(0, TIES.shown.regular).map((q) => ({ id: q.id, kind: "regular", name: q.name })) : [];
  const out = { ties, regular, regulars };
  ix.memo.set(p.id, out);
  return out;
}
//: What one person is to another, in a word ("friend", "neighbour"...), or null.
export function tieBetween(roster, a, b) {
  const r = relationsFor(roster, a);
  return r.ties.find((t) => t.id === b.id)?.kind || (r.regulars.some((t) => t.id === b.id) ? "regular" : null) || (relationsFor(roster, b).regulars.some((t) => t.id === a.id) ? "server" : null);
}

// ---- meet-ups ------------------------------------------------------------------------------------

//: Whether a pair of friends meet on ``day``, and if so the kind, the hour and how long: the pair's
//: own draw, the same from either side. Null on other days.
export function meetingOf(a, b, day, weekday) {
  const key = pairKey(a.id, b.id);
  if (u01(key, day, "meet") >= TIES.meet_daily) return null;
  const weekend = weekday === 0 || weekday === 6;
  const kinds = Object.entries(TIES.meet).filter(([, m]) => (weekend ? true : !m.weekend));
  const [kind, M] = kinds[hash32(key, day, "kind") % kinds.length];
  const start = Math.round((M.hours[0] + u01(key, day, "at") * (M.hours[1] - M.hours[0])) * 60 / 5) * 5;
  const len = Math.round(M.len[0] + u01(key, day, "len") * (M.len[1] - M.len[0]));
  // A visit is to the home of one of them (the pair's draw): the other goes round.
  const host = M.home ? (u01(key, day, "host") < 0.5 ? (a.id < b.id ? a : b) : (a.id < b.id ? b : a)) : null;
  return { kind, start, end: start + len, label: M.label, keys: M.keys, host: host?.id ?? null };
}
//: The stretches of a day's plan (routines.mjs dayPlan's activities, game minutes) a person has
//: nothing on: the home stops (not getting ready); the time after something at home until they
//: set out for the next thing (``travel(from, to)``); and the evening after the day's last
//: outing, once whatever it was is over, until they are home for the night.
export function freeAtHome(plan, home, travel) {
  const out = [];
  for (let i = 0; i < plan.length; i += 1) {
    const a = plan[i], b = plan[i + 1];
    if (a.kind === "sleep") continue;
    if (a.place !== home) {
      if (b && b.place === home && (b.kind === "sleep" || b.kind === "home")) out.push([a.end, b.start]);
      continue;
    }
    if (a.kind === "home" && a.label !== "Getting ready") out.push([a.start, a.end]);
    if (b) out.push([a.end, b.start - travel(home, b.place)]);
  }
  out.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const [s, e] of out) { if (!(e > s)) continue; const l = merged[merged.length - 1]; if (l && s <= l[1]) l[1] = Math.max(l[1], e); else merged.push([s, e]); }
  return merged;
}
const within = (spans, s, e) => spans.some(([a, b]) => s >= a && e <= b);
//: A meeting put into a day's plan: the meeting itself (``act``) in the place of the time at home
//: it takes (a home stop cut round it). Returns a new plan; the one given is not changed.
export function withMeeting(plan, act, home, before, after) {
  const out = [];
  for (const a of plan) {
    if (a.place === home && a.kind === "home" && a.start < act.end + after && a.end > act.start - before) {
      if (a.start < act.start - before) out.push({ ...a, end: act.start - before });
      if (a.end > act.end + after) out.push({ ...a, start: act.end + after });
      continue;
    }
    out.push(a);
  }
  out.push(act);
  return out.sort((x, y) => x.start - y.start);
}
//: The place two friends meet at for a meeting: of its kind, open the whole time (its real hours or
//: its kind's typical week), the nearest to halfway between their homes -- or the host's home.
export function meetingPlace(R, places, A, B, m, weekday) {
  if (m.host) return m.host;
  const mid = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 }, task = { keys: m.keys };
  let best = null, bd = Infinity;
  for (const pl of places) {
    if (!m.keys.some((k) => pl.keys?.has?.(k))) continue;
    const d = Math.hypot(pl.x - mid.x, pl.z - mid.z);
    if (d >= bd || d > 900) continue;
    const sp = openSpells(R, pl, task, weekday);
    if (sp && !within(sp, m.start, m.end)) continue;
    best = pl; bd = d;
  }
  return best ? best.id : null;
}
