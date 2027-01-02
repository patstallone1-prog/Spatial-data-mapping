// The Hush Hush Racing Club in the city's books (docs/222-racing.md): who founded it, whether you are in it, what you have raced and
// won, its conversation on the phone, and its money. The race itself is driven elsewhere (racing.mjs, server/live/play-race.mjs).
//
// ``p.racing``: {asked, no, joined, founder {id, name}, races, wins, best {course: seconds}, last [course], next {course, n}, on}.
// Commands: ``race_asked`` {npc}, ``race_join`` {npc, yes}; ``race_next`` {skip} (what the phone's "Race" does: a course is chosen and
// its meeting place written to you), ``race_off``; ``race_move`` {x, z}: over to a course's start with the club; ``race_start`` {course},
// which takes the fee; ``race_finish`` {place, of, time, average, top} and ``race_quit``.
//
// A race after the first costs 5 on the Kerbcard, a win pays 20, both through the ledger. Money back where no race came of it
// (``race_quit`` before the start).
import { RACE_PLACES } from "./race-places.mjs";
import { RACE } from "./racing.mjs";

export const RACING_COMMANDS = ["race_asked", "race_join", "race_next", "race_off", "race_move", "race_start", "race_finish", "race_quit"];
//: The parts of the city that are built do not touch each other: a course in another part than yours is met for by the Green.
export const partOf = (x, z) => (z > -250 ? "heights" : x >= 0 ? "lombard" : x > -520 ? "wharf" : "marina");
const byId = new Map(RACE_PLACES.map((c) => [c.id, c])), FIRST = "marina-green";
//: Nobody gets round a course faster than this (m/s): a time better than that is not one.
const FASTEST = 42, MOVE_M = 90;
export const raceById = (id) => byId.get(id) || null;
//: Where you meet for a course: at its start, or, where no street leads there, at the first one's, and the club drives over together.
export function meetingFor(id, at) { const c = byId.get(id), home = byId.get(FIRST), here = Number.isFinite(at?.x) ? partOf(at.x, at.z) : "marina", over = partOf(c.x, c.z) !== here, m = over && here === "marina" ? home : over ? [...RACE_PLACES].filter((q) => partOf(q.x, q.z) === here)[0] || home : c; return { x: m.x, z: m.z, street: m.street, over: m !== c }; }
//: Which courses somebody is asked to: the long one once they have won some, Lombard after a race or two; not the last two again.
export function coursesFor(r) { return RACE_PLACES.filter((c) => (!c.wins || (r.wins || 0) >= c.wins) && (!c.duel || (r.races || 0) >= 2)); }

export function installRacing(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const rec = (p) => (p.racing ||= { asked: 0, no: 0, joined: null, founder: null, races: 0, wins: 0, best: {}, last: [], next: null, on: null, n: 0 });
  const thread = (w, p) => w.openThread(`club:race:${p.id}`, () => ({ tab: "npc", kind: "club", name: "Hush Hush Racing Club", members: [p.id] }));
  const RACE_NOW = [{ id: "race", label: "Race", act: { cmd: "race_next", args: {} } }];
  const say = (w, p, text, choices = RACE_NOW) => { const t = thread(w, p); for (const m of t.msgs) if (m.choices) m.expired = true; return w.post(t, { from: "npc", name: "Hush Hush", text, choices }); };
  const person = (q) => { if (!q?.id) fail("nobody there"); return { id: String(q.id).slice(0, 80), name: String(q.name || "Someone").slice(0, 60) }; };

  W.racingOf = function (pid) { return this.player(pid).racing || null; };
  W.cmd_race_asked = function (pid, { npc } = {}) { const r = rec(this.player(pid)); r.asked = this.now; r.founder ||= person(npc); return { founder: r.founder }; };
  W.cmd_race_join = function (pid, { npc, yes = true } = {}) {
    const p = this.player(pid), r = rec(p); r.founder ||= person(npc); r.asked = this.now;
    if (!yes) { r.no = (r.no || 0) + 1; this.log("race_declined", { player: pid }); return { joined: false }; }
    if (!r.joined) { r.joined = this.now; this.log("race_joined", { player: pid, founder: r.founder.id }); }
    r.next = { course: FIRST, n: (r.n = (r.n || 0) + 1) };
    say(this, p, `${r.founder.name.split(" ")[0]} here. This is the club. Text us when you want to race: we send you a place and you drive there. ${this.R.fmt(this.R.money(RACE.fee))} a race from your Kerbcard, ${this.R.fmt(this.R.money(RACE.prize))} if you win. The first one is free.`);
    return { joined: true, next: r.next };
  };
  W.cmd_race_next = function (pid, { skip = false, course = null } = {}) {
    const p = this.player(pid), r = rec(p); if (!r.joined) fail("you are not in the club"); if (r.on) fail("you are racing");
    const all = coursesFor(r), had = r.next?.course, fresh = all.filter((c) => c.id !== had && !r.last.slice(-2).includes(c.id)), pool = fresh.length ? fresh : all.filter((c) => c.id !== had);
    const near = pool.filter((c) => partOf(c.x, c.z) === partOf(p.x ?? -1700, p.z ?? -900)), from = near.length && (r.n || 0) % 3 !== 2 ? near : pool;
    const c = (course && all.find((q) => q.id === course)) || (!r.races && !skip ? byId.get(FIRST) : from[(r.n || 0) % from.length]) || byId.get(FIRST), at = meetingFor(c.id, p);
    r.next = { course: c.id, n: (r.n = (r.n || 0) + 1) };
    const miles = Math.round(c.length / 160.934) / 10;
    say(this, p, `${c.name}. ${c.about}. ${miles} miles${c.duel ? ", one against one" : ""}. ${at.over ? `Meet by ${at.street} and we drive over together.` : `Meet on ${at.street}.`} It is on your map.`, [{ id: "other", label: "Somewhere else", act: { cmd: "race_next", args: { skip: true } } }, { id: "off", label: "Not now", act: { cmd: "race_off", args: {} } }]);
    return { course: c.id, name: c.name, x: at.x, z: at.z, street: at.street };
  };
  W.cmd_race_off = function (pid) { const p = this.player(pid), r = rec(p); if (r.on) fail("you are racing"); if (!r.next) return {}; r.next = null; say(this, p, "All right. Text us when you want to race."); return {}; };
  //: With the club to the start of a course that is being raced, or back from it: the one way to be somewhere else at once.
  W.cmd_race_move = function (pid, { x, z, back = false } = {}) {
    const p = this.player(pid), r = rec(p), c = byId.get(r.on?.course || r.next?.course); if (!r.joined || (!c && !back)) fail("nobody is racing");
    if (!Number.isFinite(x) || !Number.isFinite(z)) fail("where to?");
    p.sent_race = { x, z, t: this.now }; return { x, z };
  };
  W.cmd_race_start = function (pid, { course, vehicle = null } = {}) {
    const p = this.player(pid), r = rec(p), c = byId.get(course); if (!r.joined) fail("you are not in the club"); if (!c) fail("nobody races there"); if (r.on) fail("you are racing already");
    const fee = r.races ? this.R.money(RACE.fee) : 0;
    if (fee) { if (this.ledger.balance(p.account) < fee) fail(`a race is ${this.R.fmt(fee)}, and your Kerbcard has less`); this.ledger.transfer(p.account, this.ledger.open("business:race_club", "business"), fee, { kind: "race", memo: `Hush Hush: ${c.name}`, at: this.now }); }
    r.on = { course: c.id, at: this.now, fee, vehicle }; r.next = null; this.log("race_start", { player: pid, course: c.id, fee });
    return { fee, first: !r.races, course: c.id };
  };
  W.cmd_race_finish = function (pid, { place, of = 2, time, average = 0, top = 0 } = {}) {
    const p = this.player(pid), r = rec(p), on = r.on, c = on && byId.get(on.course); if (!c) fail("nobody is racing");
    const t = Number(time), rank = Math.round(Number(place)); if (!(t > c.length / FASTEST) || !(rank >= 1)) fail("that is not a race that was driven");
    const won = rank === 1, prize = won ? this.R.money(RACE.prize) : 0, was = r.best[c.id] || null;
    // (What the others put in, out of what they live on, as an errand's pay is: world.mjs npc_income.)
    if (prize) { const club = this.ledger.open("business:race_club", "business"), lack = prize - this.ledger.balance(club); if (lack > 0) { this.ledger.mint("business:residents", lack, "npc_income", { at: this.now, memo: "the others' stake in a race" }); this.ledger.transfer("business:residents", club, lack, { kind: "race", memo: "the others' stake", at: this.now }); } this.ledger.transfer(club, p.account, prize, { kind: "race_prize", memo: `Hush Hush: won ${c.name}`, at: this.now }); }
    const first = !r.races; r.races += 1; if (won) r.wins += 1; if (!was || t < was) r.best[c.id] = Math.round(t * 100) / 100; r.last = [...r.last, c.id].slice(-6); r.on = null; r.streak = won ? (r.streak || 0) + 1 : 0;
    this.log("race_finish", { player: pid, course: c.id, place: rank, of, time: t, prize });
    const clock = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
    say(this, p, won ? `You won ${c.name} in ${clock}. ${this.R.fmt(prize)} is on your Kerbcard. Text us when you want the next one.` : `${c.name}: number ${rank} of ${of} in ${clock}. Text us when you want to try again.`);
    return { prize, won, first, best: r.best[c.id], record: !was || t < was, races: r.races, wins: r.wins, average, top };
  };
  //: Given up. Before the start the fee is given back; after it, it is not.
  W.cmd_race_quit = function (pid, { before = false } = {}) {
    const p = this.player(pid), r = rec(p), on = r.on; r.on = null; if (!on) return { back: 0 };
    const back = before ? on.fee : 0; if (back) this.ledger.transfer(this.ledger.open("business:race_club", "business"), p.account, back, { kind: "race", memo: "Hush Hush: not raced", at: this.now });
    if (!before) { if (on.fee || r.races) r.races += 1; say(this, p, "No problem. Text us when you want to race again."); }
    this.log("race_quit", { player: pid, course: on.course, back }); return { back };
  };
}
