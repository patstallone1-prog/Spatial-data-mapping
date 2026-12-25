// A chase as a whole (docs/171 section 7; numbers in rules.json ``law.chase``): how many cars a crime
// brings and for how long at most, the part each takes, where they look when they have lost sight of
// you, and which of the four endings it comes to. police.mjs drives the cars and walks the officers;
// what each is there for is decided here. Pure (tests/city_chase.test.mjs).
//
//   responseTo(R, severity)          {cars, helicopter, most_s} | null (a small crime: court mail)
//   createChase(R)                   the one going on: begin, crime (another on the way), step, end
//   partsFor(n)                      ["behind", "beside", "ahead", "closing", ...]
//   placeFor(part, you, k)           where the car with that part makes for
//   roamTo(R, about, k, turn)        the next corner of a round about the place it was reported from
//   armedStep(R, w, dt, now)         called to, closed in on, "Drop it!", two seconds, and then they fire

export function responseTo(R, severity) {
  const C = R.law.chase, s = Math.min(6, Math.round(Number(severity) || 0));
  return s >= C.from_severity ? { ...C.by_severity[String(s)] } : null;
}

export function createChase(R) {
  const C = R.law.chase;
  const S = { on: false, severity: 0, cars: 0, helicopter: false, most_s: 0, t: 0, unseen_s: 0, seen: null, about: null, found: false, arrived: false };
  const raise = (severity) => { const r = responseTo(R, severity); if (r) { S.severity = Math.max(S.severity, Math.min(6, severity)); S.cars = Math.max(S.cars, r.cars); S.helicopter ||= r.helicopter; S.most_s = Math.max(S.most_s, r.most_s); } return r; };
  return {
    state: S,
    //: Reported, or seen by an officer: ``about`` where that was. false: not grave enough.
    begin(severity, about) {
      if (S.on) return this.crime(severity, about);
      Object.assign(S, { severity: 0, cars: 0, helicopter: false, most_s: 0, t: 0, unseen_s: 0, seen: null, found: false, arrived: false });
      if (!raise(severity)) return false;
      S.on = true; S.about = { x: about.x, z: about.z };
      return true;
    },
    //: Another crime on the way: a minute more, up to the most there is.
    crime(severity, about) {
      if (!raise(severity)) return false;
      S.most_s = Math.min(C.most_s, S.most_s + C.more_s); S.about = { x: about.x, z: about.z };
      return true;
    },
    //: ``sees``: where one of them has you in sight now ({x, z}), or null. ``there``: a car has got to
    //: where it was reported. What came of it: "away", or null.
    step(dt, { sees = null, there = false } = {}) {
      if (!S.on) return null;
      S.t += dt; S.arrived ||= there;
      if (sees) { S.seen = { x: sees.x, z: sees.z }; S.found = true; S.unseen_s = 0; } else if (S.arrived || S.found) S.unseen_s += dt;
      return S.t >= S.most_s || S.unseen_s >= (S.found ? C.unseen_s : C.search_s) ? "away" : null;
    },
    end() { S.on = false; },
  };
}

export function partsFor(n) { return Array.from({ length: Math.max(0, n) }, (_, i) => ["behind", "beside", "ahead"][i] || "closing"); }
//: ``you``: {x, z, yaw, speed (m/s), driving}. Ahead is (-sin yaw, -cos yaw).
export function placeFor(part, you, k = 0) {
  const fx = -Math.sin(you.yaw || 0), fz = -Math.cos(you.yaw || 0), v = Math.abs(you.speed || 0), at = (a, s) => ({ x: you.x + fx * a - fz * s, z: you.z + fz * a + fx * s });
  if (!you.driving) { const a = k * 2.1 + 0.6; return part === "behind" ? { x: you.x, z: you.z } : { x: you.x + Math.cos(a) * 26, z: you.z + Math.sin(a) * 26 }; }
  if (part === "beside") return at(20 + v * 2, 95);
  if (part === "ahead") return at(70 + v * 8, 0);
  if (part === "closing") return at(v * 3, k % 2 ? -70 : 60);
  return { x: you.x, z: you.z };
}
export function roamTo(R, about, k, turn) {
  const [a, b] = R.law.chase.roam_m, w = turn * 1.9 + k * (Math.PI * 2 / 3.3), r = a + (b - a) * (((turn * 7 + k * 3) % 5) / 4);
  return { x: about.x + Math.cos(w) * r, z: about.z + Math.sin(w) * r };
}

//: Whether officers may shoot at all: never at someone unarmed, whatever else they have done.
export function mayFire(R, { armed = false, severity = 0, attacked = false } = {}) { return Boolean(armed) && (attacked || severity >= R.law.chase.armed_from); }
//: One officer on foot and someone armed: ``w`` {t, called, out} is kept between steps. Someone who has not
//: attacked them is called to first ("call"), and nothing more till the officer has had ``call_s`` of
//: it and is within ``near_m``: run, and they have it to do again. Then "warn" once, "fire" two seconds
//: on; put down in time, it is over (null). At someone shooting at them, "warn" at once.
export function armedStep(R, w, dt, now) {
  const C = R.law.chase;
  if (!mayFire(R, now)) { w.t = null; w.called = false; return null; }
  if (!now.sees || now.gap_m > C.fire_m) { w.t = null; return null; }
  if (!now.attacked) {
    if (!w.called) { w.called = true; w.out = 0; w.t = null; return "call"; }
    w.out += dt;
    if (w.out < C.call_s || now.gap_m > C.near_m) { w.t = null; return null; }
  }
  if (w.t === null || w.t === undefined) { w.t = 0; return "warn"; }
  w.t += dt;
  if (w.t < R.law.chase.drop_s) return null;
  w.t = 0; return "fire";
}
//: A hand on you: stood still you have given yourself up; else you are held down, and it is three seconds.
export function caughtStep(R, w, dt, { gap_m, still }) {
  if (gap_m > R.law.pursuit.catch_m + (w.held ? 1.2 : 0)) { w.held = false; w.t = 0; return null; }
  if (!w.held && still) return "surrender";
  if (!w.held) { w.held = true; w.t = 0; return "held"; }
  w.t += dt; return w.t >= R.law.chase.pin_s ? "pinned" : null;
}
