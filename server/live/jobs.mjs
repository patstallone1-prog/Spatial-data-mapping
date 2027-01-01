// Where you can work, as the phone, the doors and the signs over the pavement tell it (play test, 29
// December 2026: "it was unclear in which restaurants I could work and no app showed a clear employment list").
// The rules are the web game's (docs/city/careers.mjs, world.mjs take_job, clock_in); this only finds the places.
//
//   jobsNear(play, n)      [{id, placeId, place, kind, title, pay, x, z, metres, here, open, can, why, hiring, mine, waiting, barred}], the nearest
//                          first: only shops whose door opens in Unreal (shop-doors.json) and that take a player on.
//                          ``pay``: an hour, in the game's money (R.fmt it). ``why``: why not just now, or null.
//   myJob(play)            null, or {title, place, placeId, x, z, metres, pay, clocked, task, next}
//   askForJob(play, id)    {ok, said | error}. By the door or in the shop: they will get back to you, on your phone
//                          (docs/city/hiring.mjs); where you have been taken on, your shift starts. From further off: the way there is marked, and you are told what to do when you get there.
//   whatNext(play)         {title, task, x, z, metres} where the marker stands when you are not on a shift, or null
import { readFileSync } from "node:fs";

import { inWords } from "../../docs/city/work-acts.mjs";

const DOORS = JSON.parse(readFileSync(new URL("./shop-doors.json", import.meta.url), "utf8")).shops;
//: So near a door you can ask there (m); so near it the line about it is shown; a goal is forgotten after so long (ms).
export const ASK_M = 9, TELL_M = 3, GOAL_MS = 30 * 60_000;
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), metres = (m) => (m < 1000 ? `${Math.max(1, Math.round(m))} m` : `${(m / 1000).toFixed(1)} km`);

//: The shops with a door that opens in Unreal and a trade for a player: [{place, role, shop, doors, name}], found once.
export function workplaces(play) {
  const places = play.live.roster.places; if (play.workplaces?.of === places) return play.workplaces.list;
  const list = [];
  for (const [id, doors] of Object.entries(play.shopDoors || DOORS)) {
    const place = places.get(id), role = place && play.crime.work.trade(place); if (!role) continue;
    const own = play.R.jobs.roles[role].at, k = Math.max(0, place.shops.findIndex((s) => own.includes(`shop:${s}`)));
    list.push({ place, role, shop: place.shops[k], name: nameAt(place, k), doors: doors.map(([x, z, nx, nz]) => ({ x, z, nx, nz })) });
  }
  play.workplaces = { of: places, list }; return list;
}
//: What a shop is called: the name over its door, else its street and number.
function nameAt(place, k) {
  const T = place.tenants || [], t = (T.length === place.shops.length ? T[k] : T[0])?.n; if (t) return t;
  return String(place.name || place.address || "").replace(/^(\d+)(?:[;,-]\d+)+/, "$1").split(",")[0].trim() || "a shop";
}
const doorTo = (q, at) => q.doors.reduce((a, d) => (far(d, at) < far(a, at) ? d : a));
//: Where you have been taken on: the job you hold, or a place that would have you whenever you come in. {role, title, pay} or null.
export function takenOn(play, id) { const p = play.self(), j = p?.job; return j && String(j.place?.id) === String(id) ? j : p?.welcome?.[String(id)] || null; }
//: You have asked there, and they have not answered yet.
export const askedAt = (play, id) => Boolean(play.self()?.applied?.[String(id)]);
const kindOf = (R, shop) => R.stores.kinds[shop]?.name || "Shop";

function told(play, q) {
  const { R } = play, w = play.world(), p = play.self(), d = doorTo(q, play.at), J = R.jobs.roles[q.role], id = String(q.place.id), own = takenOn(play, id), mine = Boolean(own);
  const rung = w?.rungReached && p ? w.rungReached(p, q.role) : null, shut = play.shopping?.shutWord(q.place) || w?.workShut?.({ ...q.place, id }) || null; let why = shut ? `Shut: ${shut}` : null, barred = false;
  if (!p) why ||= "Not yet: the city is still starting";
  else if (!why && !mine) { try { w?.recordCheck?.(p, q.role); } catch (e) { barred = true; why = e.message.replace(/^./, (c) => c.toUpperCase()); } }
  // (Seats nobody holds today: the city's own staff list, docs/city/staffing.mjs.)
  return { id, placeId: id, place: q.name, kind: kindOf(R, q.shop), role: own?.role || q.role, title: inWords(own?.title || rung?.title || J.title), pay: own?.pay || rung?.pay || J.pay,
    x: d.x, z: d.z, metres: Math.round(far(d, play.at)), here: String(placeIn(play)) === id || far(d, play.at) <= ASK_M, open: !shut, can: !why, why, hiring: seats(play).has(`${id}|${q.role}`), mine, waiting: askedAt(play, id), barred };
}
function seats(play) {
  const S = play.live.roster.staffing?.(); if (!S) return new Set();
  if (play.seats?.of !== S) play.seats = { of: S, set: new Set(S.openings().map((o) => `${o.place}|${o.role}`)) }; return play.seats.set;
}
//: A shop another player runs, or yours, takes nobody on over its counter: it is not on the list.
const run = (play, q) => Boolean(play.world()?.bizAt?.(q.place.id));

export function jobsNear(play, n = 40) {
  return workplaces(play).filter((q) => !run(play, q)).map((q) => ({ q, d: far(doorTo(q, play.at), play.at) })).sort((a, b) => a.d - b.d).slice(0, n).map(({ q }) => told(play, q));
}
//: One place's job, or null when it has none for you.
export function jobAt(play, id) { const q = workplaces(play).find((o) => String(o.place.id) === String(id)); return q && !run(play, q) ? told(play, q) : null; }

export function myJob(play) {
  const p = play.self(), j = p?.job; if (!j) return null;
  const q = workplaces(play).find((o) => String(o.place.id) === String(j.place?.id)), d = q ? doorTo(q, play.at) : play.crime.work.front(play.live.roster.places.get(String(j.place?.id))) || j.place;
  const c = p.clocked || null, m = far(d, play.at), name = q?.name || String(j.place?.name || "your work").split(",")[0], task = c?.floor ? play.crime.work.goal(c.task) : null;
  return { title: inWords(j.title), place: name, placeId: String(j.place?.id), x: d.x, z: d.z, metres: Math.round(m), pay: j.pay, clocked: Boolean(c), task: c ? inWords(task?.task || c.task?.label || null) : null, next: c ? play.crime.work.nextWord() : m > ASK_M ? `Go to ${name}, ${metres(m)}. Go in as an employee` : "Go in as an employee: the door asks" };
}

export async function askForJob(play, id) {
  const q = workplaces(play).find((o) => String(o.place.id) === String(id)); if (!q) return { ok: false, error: "They have no work here." };
  if (run(play, q)) return { ok: false, error: "Somebody runs this place and is not taking anybody on." };
  const j = told(play, q), p = play.self(); if (!j.can && !j.barred) return { ok: false, error: j.why };
  if (p.clocked && String(p.job?.place?.id) === j.id) return { ok: false, error: "You are at work here already." };
  if (!j.here) { play.jobGoal = { id: j.id, t: play.now() }; return { ok: true, going: true, said: `${j.title} at ${j.place}: ${metres(j.metres)}. The way is marked. Ask there at the counter.` }; }
  return start(play, j, q.place);
}
//: There already: at work where they have you, else asked for. ``j`` one of jobsNear's.
export async function start(play, j, place) {
  if (j.mine) { const r = await play.crime.work.clockIn({ role: j.role, place, quiet: true }); return r.ok ? { ok: true, said: r.said } : { ok: false, error: r.error }; }
  const r = await play.send("ask_for_work", { place: { id: j.id, x: place.x, z: place.z }, role: j.role, name: j.place }); await play.fresh?.();
  return r.ok ? { ok: true, applied: true, said: "\"We'll get back to you.\"" } : { ok: false, error: r.error.replace(/^./, (c) => c.toUpperCase()) + (/[.!?]$/.test(r.error) ? "" : ".") };
}

export function whatNext(play) {
  const g = play.jobGoal, p = play.self(); if (!g || !p) return null;
  if (g.spot) { const m = far(g.spot, play.at); if (m < 2 || p.clocked || play.now() - g.t > GOAL_MS) { play.jobGoal = null; return null; } return { title: g.word, task: g.word, ...g.spot, metres: Math.round(m) }; }
  const j = jobAt(play, g.id); if (!j || p.clocked || play.now() - g.t > GOAL_MS) { play.jobGoal = null; return null; }
  return { title: j.title, task: j.metres > ASK_M ? `Go to ${j.place}` : `Go in to the counter at ${j.place}`, x: j.x, z: j.z, metres: j.metres };
}
//: The place whose floor you stand on (its id), or null: the shop with its goods out, else whose walls are round you.
export function placeIn(play) { return play.shopping?.now?.id || play.live.city.footprintAt(play.at.x, play.at.z)?.pl?.id || null; }
//: What is said outside a door that has work for you: {id, word, x, z}, or null.
export function signNear(play) {
  if (play.car?.active || placeIn(play)) return null; const at = play.at; let best = null, bd = TELL_M;
  for (const q of workplaces(play)) { const m = far(doorTo(q, at), at); if (m < bd && !run(play, q)) { best = q; bd = m; } }
  if (!best) return null; const j = told(play, best), p = play.self(); if (!j.can || p?.clocked || j.waiting) return null;
  return { id: j.id, word: j.mine ? `You work here: ${j.title}. Go in as an employee to start` : `Hiring: ${j.title}, ${play.R.fmt(j.pay)} an hour. Ask at the counter`, x: j.x, z: j.z };
}
