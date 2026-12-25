// What crime says to the rest of the city: the two events others wait on (``robbery``, ``glass``)
// and the mark on a thing that was stolen (``item.hot``). docs/171-crime-clothes-work-plan.md
// section 11 has the names; docs/174-crime-in-unreal.md says how the parts fit.
//
//   W.emit("robbery", {stage, who, by, cash})   stage: ROBBERY_STAGES. ``who`` the one robbed ({id, name}),
//                                               ``by`` the robber ({id, name}), ``cash`` minor units, so far
//   W.emit("glass", {pane, state})              state: PANE_STATES. ``pane`` {id, x, y, z, w, h, nx, nz, kind, place}
//   thing.hot = {from, owner, at, value, home}  from: the place or person it came from; owner: their account;
//                                               at: when (game ms); value: new, minor units; home: brought home
//
// Who hears it. A command of the world's runs on a copy that is dropped or saved (server/city/
// authority.mjs), so nobody can listen to the world itself: what a command emitted comes back with its
// answer as ``emitted: [{kind, ...}]``. The sidecar tells its own listeners (play.mjs ``on(kind, fn)``)
// and Unreal (the snapshot's ``play.crime.events``). A page that keeps its own world uses ``W.on``.
// Pure (tests/city_crime.test.mjs).

export const ROBBERY_STAGES = Object.freeze(["threat", "comply", "refuse", "open_till", "flee"]);
export const PANE_STATES = Object.freeze(["broken", "boarded", "whole"]);

const person = (q) => (q && q.id ? { id: String(q.id), name: q.name ? String(q.name) : null } : null);
//: An event's data as agreed, or a TypeError: a wrong shape is found where it is said.
export const EVENTS = {
  robbery({ stage, who, by, cash = 0, ...more }) {
    if (!ROBBERY_STAGES.includes(stage)) throw new TypeError(`robbery: no stage "${stage}"`);
    if (!person(who) || !person(by)) throw new TypeError("robbery: who, and by whom");
    return { ...more, stage, who: person(who), by: person(by), cash: Math.max(0, Math.round(Number(cash) || 0)) };
  },
  glass({ pane, state, ...more }) {
    if (!PANE_STATES.includes(state)) throw new TypeError(`glass: no state "${state}"`);
    if (!pane?.id) throw new TypeError("glass: which pane");
    return { ...more, pane: { ...pane, id: String(pane.id) }, state };
  },
};

//: The mark on something stolen.
export function hotMark({ from, owner, at, value = 0, home = false }) {
  if (!from || !owner) throw new TypeError("hot: from where, and whose");
  return { from: String(from), owner: String(owner), at: Number(at) || 0, value: Math.max(0, Math.round(Number(value) || 0)), home: Boolean(home) };
}
export const isHot = (thing) => Boolean(thing?.hot);

//: Listeners by kind: {on(kind, fn) -> off, tell(event)}. One that throws does not stop the others.
export function bus(log = () => {}) {
  const all = new Map();
  return {
    on(kind, fn) { if (!all.has(kind)) all.set(kind, new Set()); all.get(kind).add(fn); return () => all.get(kind).delete(fn); },
    tell(event) { for (const fn of all.get(event.kind) || []) { try { fn(event); } catch (error) { log(`${event.kind}: ${error.message}`); } } },
  };
}

export function installCrime(CityWorld) {
  const W = CityWorld.prototype;
  W.on = function (kind, fn) { return (this._bus ||= bus()).on(kind, fn); };
  W.emit = function (kind, data) {
    const event = { kind, at: this.now, ...EVENTS[kind](data) };
    (this._emitted ||= []).push(event);
    this._bus?.tell(event);
    return event;
  };
  const submit = W.submit;
  W.submit = function (pid, command, args = {}) {
    this._emitted = [];
    const out = submit.call(this, pid, command, args), said = this._emitted;
    this._emitted = [];
    // (Refused: nothing of it happened, so nothing was said.)
    return out.ok && said.length ? { ...out, emitted: said } : out;
  };
}
