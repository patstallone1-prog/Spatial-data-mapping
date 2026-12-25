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
  const S = { on: false, found_t: null, severity: 0, cars: 0, helicopter: false, most_s: 0, t: 0, unseen_s: 0, seen: null, about: null, found: false, arrived: false };
  const raise = (severity) => { const r = responseTo(R, severity); if (r) { S.severity = Math.max(S.severity, Math.min(6, severity)); S.cars = Math.max(S.cars, r.cars); S.helicopter ||= r.helicopter; S.most_s = Math.max(S.most_s, r.most_s); } return r; };
  return {
    state: S,
    //: Reported, or seen by an officer: ``about`` where that was. false: not grave enough.
    begin(severity, about) {
      if (S.on) return this.crime(severity, about);
      Object.assign(S, { found_t: null, severity: 0, cars: 0, helicopter: false, most_s: 0, t: 0, unseen_s: 0, seen: null, found: false, arrived: false, attacked: false, aiming: false, trail: null, was: null, way: null, pace: 0, runs: null, steps: null, shouted: 0, out_t: null });
      if (!raise(severity)) return false;
      S.on = true; S.about = { x: about.x, z: about.z }; S.called = this.due();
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
      if (sees) { S.seen = { x: sees.x, z: sees.z }; S.found = true; S.found_t ??= S.t; S.unseen_s = 0; } else if (S.arrived || S.found) S.unseen_s += dt;
      S.called = this.due();   // (those on it now, for the line on screen)
      return S.t >= S.most_s || (S.t >= C.least_s && S.unseen_s >= (S.found ? C.unseen_s : C.search_s)) ? "away" : null;
    },
    //: How many cars are on it by now, of those it will come to: they are called in, not all sent at once.
    due() { return Math.min(S.cars, C.first_cars + Math.floor(S.t / C.more_every_s) + (S.found_t === null ? 0 : 1 + Math.floor((S.t - S.found_t) / C.backup_s))); },
    //: How long till they give up as it stands (s), for the clock on screen, which ends when the chase does. null: not known, so no
    //: clock: they have you in sight, or nobody has come to look yet. (It counted down the longest a chase may last: it said
    //: 3:00 and was gone, Unreal, 12-25.)
    left() {
      if (!S.on || (S.found && S.unseen_s < 3)) return null; const wait = S.found ? C.unseen_s : C.search_s, least = C.least_s - S.t;
      if (!S.arrived && !S.found && least < wait) return null;
      return Math.max(0, Math.min(S.most_s - S.t, Math.max(least, wait - S.unseen_s)));
    },
    end() { S.on = false; },
  };
}

export function partsFor(n) { return Array.from({ length: Math.max(0, n) }, (_, i) => ["behind", "beside", "ahead"][i] || "closing"); }
//: ``you``: {x, z, yaw, speed (m/s), driving}. Ahead is (-sin yaw, -cos yaw).
//: ``loose``: the least a chase lasts is not up: in your way in front, but not close behind as well.
export function placeFor(part, you, k = 0, loose = false) {
  const fx = -Math.sin(you.yaw || 0), fz = -Math.cos(you.yaw || 0), v = Math.abs(you.speed || 0), at = (a, s) => ({ x: you.x + fx * a - fz * s, z: you.z + fz * a + fx * s });
  // (On foot and running: ahead of you, to get out in your way; the rest at the sides, or round you stood.)
  if (!you.driving && v < 2) { const a = k * 2.1 + 0.6; return part === "behind" ? { x: you.x, z: you.z } : { x: you.x + Math.cos(a) * 26, z: you.z + Math.sin(a) * 26 }; }
  if (!you.driving) return part === "behind" ? { x: you.x, z: you.z } : part === "ahead" ? at(70, 0) : part === "beside" ? at(35, 60) : at(20, k % 2 ? -60 : 60);
  // (Slowed right down in your car: they shut you in, before and behind.)
  if (v < 5) return part === "ahead" ? at(9, 0) : part === "beside" ? (loose ? at(-20, 0) : at(12, 0)) : loose ? at(-20, 0) : { x: you.x, z: you.z };
  if (part === "beside") return at(20 + v * 2, 95);
  if (part === "ahead") return at(70 + v * 8, 0);
  if (part === "closing") return at(v * 3, k % 2 ? -70 : 60);
  return { x: you.x, z: you.z };
}
//: Where a car makes for to be in front of someone driving: down the road they are on ("ahead"), or round
//: its next turn to the right ("beside") or left ("closing"), the first corner it can be at before them.
//: ``from`` {x, z}: the police car. null where the streets do not say (placeFor then).
export function cutAt(R, streets, part, you, from) {
  if (!streets?.edges || !you.driving || part === "behind" || Math.abs(you.speed || 0) < 5) return null;
  const v = Math.max(8, Math.abs(you.speed)), at = (i) => streets.nodes[i], fx = -Math.sin(you.yaw || 0), fz = -Math.cos(you.yaw || 0);
  let cur = streets.nearest(you.x + fx * 10, you.z + fz * 10, "drive", 60), hx = fx, hz = fz, d = 10, turned = part === "ahead", last = null, prev = null;
  if (cur === null || cur === undefined) return null;
  for (let n = 0; n < 60 && d < 420; n += 1) {
    let best = null, bs = -Infinity;
    for (const e of streets.edges[cur]) {
      if (!e.drive || e.to === prev) continue;
      const q = at(e.to), L = Math.hypot(q.x - at(cur).x, q.z - at(cur).z) || 1, ex = (q.x - at(cur).x) / L, ez = (q.z - at(cur).z) / L, on = ex * hx + ez * hz, right = -ex * hz + ez * hx;
      if (on < -0.6) continue;
      const s = turned ? on : Math.abs(right) > 0.6 && Math.sign(right) === (part === "beside" ? 1 : -1) ? 3 : on;
      if (s > bs) { bs = s; best = { e, ex, ez }; }
    }
    if (!best) break;
    if (bs === 3) turned = true;
    prev = cur; cur = best.e.to; hx = best.ex; hz = best.ez; d += best.e.length; last = at(cur);
    if (d > 45 && turned && Math.hypot(last.x - from.x, last.z - from.z) * 1.3 / R.law.chase.car_ms + 1.5 < d / v) return { x: last.x, z: last.z };
  }
  return last && { x: last.x, z: last.z };
}
export function roamTo(R, about, k, turn) {
  const [a, b] = R.law.chase.roam_m, w = turn * 1.9 + k * (Math.PI * 2 / 3.3), r = a + (b - a) * (((turn * 7 + k * 3) % 5) / 4);
  return { x: about.x + Math.cos(w) * r, z: about.z + Math.sin(w) * r };
}

//: The corner of a main road nearest (x, z): those looking for you go round by them. null: none within 250 m.
const MAIN = new WeakMap();
export function mainRoad(streets, x, z) {
  if (!streets?.nodes) return null;
  if (!MAIN.has(streets)) MAIN.set(streets, streets.nodes.filter((n, i) => n.drive && (!streets.reach || streets.reach.has(i)) && streets.edges[i].some((e) => e.drive && e.cls !== "residential" && e.cls !== "shared" && e.cls !== "service")));
  let best = null, bd = 250; for (const n of MAIN.get(streets)) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
  return best && { x: best.x, z: best.z };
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
//: An officer's pace, ``ran`` s after setting off: quicker than you for a moment, a little slower after.
//: ``yours``: how fast you have really been running (m/s): round corners, between cars or on a slow machine that is less
//: than the sprint they are set against, and they are slower by as much.
export function runPace(R, ran, yours = null) { const C = R.law.chase, k = yours ? Math.max(C.your_least, Math.min(1, yours / C.your_run_ms)) : 1; return (ran < C.burst_s ? C.burst_ms : C.run_ms) * k; }
//: A hand on you: kept there half a second it holds (a whole one at a run: run by one and it slips), you are down, and it is
//: three seconds. Standing about is not giving up: only your hands in the air are (police.mjs surrender).
//: ``early``: the least a chase lasts is not up yet: whoever still moves at all slips the hand each time, and standing it takes
//: eight seconds, with a shout first ("shout"): found where you hid, or stopped by a pole or a parked car, you can still be off.
//: ``past``: how long the three minutes have been up (s): the eight seconds wear down to half a one over the next two minutes.
export function caughtStep(R, w, dt, { gap_m, pace = 0, early = false, past = Infinity }) {
  if (gap_m > R.law.pursuit.catch_m + (w.held ? 1.2 : 0)) { w.held = false; w.t = 0; w.on = 0; return null; }
  if (!w.held && early && pace > R.law.chase.grab_early_ms) { w.on = 0; return null; }
  if (!w.held && early && !w.on) { w.on = dt; return "shout"; }
  const C = R.law.chase, stood = early ? C.grab_early_s : Math.max(C.grab_s, C.grab_early_s - (C.grab_early_s - C.grab_s) * Math.max(0, past) / C.grab_ease_s);
  if (!w.held && (w.on = (w.on || 0) + dt) < (pace > C.grab_run_ms ? C.grab_run_s : stood)) return null;
  if (!w.held) { w.held = true; w.t = 0; return "held"; }
  w.t += dt; return w.t >= R.law.chase.pin_s ? "pinned" : null;
}
