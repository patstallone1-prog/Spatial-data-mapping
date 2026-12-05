// The fifteen situations the people's engine is tried in (docs/105), each a small world made from
// a seed and a number of people, the same every time for the same two.
//
// Each returns {sim, seconds, expect}: the world set going, how long to run it at most, and what
// the scenario itself is for (checked on top of the counts every scenario shares). People the
// scenario does not mean to be able to arrive are added ``feasible: false``: they are counted
// apart (the impossible cases), never as the engine's failures.

import { KIND as K } from "../../docs/city/npc-engine.mjs";
import { Sim, SimWorld, rng } from "../../docs/city/npc-sim.mjs";

//: A street along x: a pavement either side of a roadway, crosswalks where asked. The north
//: pavement is z in [-road/2 - walk, -road/2]; people walk its ``lineN`` and the south's ``lineS``.
function street(W, { x0 = -40, x1 = 40, road = 8, walk = 3, crossings = [], ramps = false, lineOff = null } = {}) {
  const h = road / 2;
  W.rect(K.SIDEWALK, x0, -h - walk, x1, -h).rect(K.ROAD, x0, -h, x1, h).rect(K.SIDEWALK, x0, h, x1, h + walk);
  const lineN = -h - (lineOff ?? walk / 2), lineS = h + (lineOff ?? walk / 2);
  for (const xc of crossings) {
    W.rect(K.CROSSWALK, xc - 1.5, -h, xc + 1.5, h);
    if (ramps) W.rect(K.RAMP, xc - 1, -h - 1, xc + 1, -h).rect(K.RAMP, xc - 1, h, xc + 1, h + 1);
    W.way([[xc, lineN], [xc, lineS]], "crossing");
  }
  const xs = [...new Set([x0 + 0.5, ...crossings, x1 - 0.5])].sort((a, b) => a - b);
  W.way(xs.map((x) => [x, lineN])).way(xs.map((x) => [x, lineS]));
  return { lineN, lineS, h, x0: x0 + 0.5, x1: x1 - 0.5 };
}
const world = (o) => new SimWorld({ x0: -50, z0: -30, x1: 50, z1: 30, ...o });
//: ``n`` people set off over the first ``over`` seconds, each from one of ``routes`` ([from, to]).
function crowd(sim, r, n, routes, { over = 30, prefix = "p", extra = () => ({}) } = {}) {
  for (let i = 0; i < n; i += 1) {
    const [from, to] = routes[i % routes.length];
    sim.addAgent({ id: `${prefix}${String(i).padStart(3, "0")}`, from: [from[0] + (r() - 0.5) * 0.6, from[1]], to, pace: 1.2 + 0.35 * r(), start: r() * over, ...extra(i, r) });
  }
}

export const SCENARIOS = {
  // 1. The pavement shut right across (works): round by the far side, over at the crosswalks.
  sidewalk_blocked(seed, n) {
    const r = rng(seed, "s1"), W = world(), S = street(W, { crossings: [-20, 20] });
    W.rect(K.BLOCKED, -1.5 + Math.round(r() * 6 - 3), -7, 1.5, -4);
    const sim = new Sim(W, { seed });
    crowd(sim, r, n, [[[S.x0, S.lineN], [S.x1, S.lineN]], [[S.x1, S.lineN], [S.x0, S.lineN]], [[S.x0, S.lineS], [S.x1, S.lineS]], [[S.x1, S.lineS], [S.x0, S.lineS]]]);
    return { sim, seconds: 300 };
  },
  // 2. Two crowds meeting where the pavement is a metre wide for twenty metres.
  narrow_crowds(seed, n) {
    const r = rng(seed, "s2"), W = world();
    W.rect(K.SIDEWALK, -40, -3, 40, 0).rect(K.BLOCKED, -10, -3, 10, -1).rect(K.ROAD, -40, 0, 40, 6);
    W.way([[-39.5, -0.5], [-10, -0.5], [10, -0.5], [39.5, -0.5]]);
    const sim = new Sim(W, { seed });
    crowd(sim, r, n, [[[-39.5, -0.5], [39.5, -0.5]], [[39.5, -0.5], [-39.5, -0.5]]], { over: 40 });
    return { sim, seconds: 900 };
  },
  // 3. Two who meet in the middle of a passage only one can walk: one backs out.
  no_passing_room(seed, n) {
    const r = rng(seed, "s3"), W = world();
    W.rect(K.SIDEWALK, -40, -3, 40, 0).rect(K.BLOCKED, -14, -3, 14, -1);
    W.way([[-39.5, -0.5], [-14, -0.5], [14, -0.5], [39.5, -0.5]]);
    const sim = new Sim(W, { seed });
    // Pairs let in from both ends at once, a pair every twenty seconds.
    const pairs = Math.max(1, Math.round(n / 4));
    for (let i = 0; i < pairs; i += 1) {
      const t = i * 20 + r() * 2, lead = 16 + Math.floor(r() * 4);
      sim.addAgent({ id: `e${i}`, from: [-lead, -0.5], to: [39.5, -0.5], start: t, pace: 1.25 + 0.2 * r() });
      sim.addAgent({ id: `w${i}`, from: [lead, -0.5], to: [-39.5, -0.5], start: t + r(), pace: 1.25 + 0.2 * r() });
    }
    return { sim, seconds: 720 };
  },
  // 4. Friends who see each other in a crowd: a word, somewhere there is room for it; or not now.
  friends_in_crowd(seed, n) {
    const r = rng(seed, "s4"), W = world(), S = street(W, { walk: 4 });
    const sim = new Sim(W, { seed });
    crowd(sim, r, n, [[[S.x0, S.lineN], [S.x1, S.lineN]], [[S.x1, S.lineN], [S.x0, S.lineN]]], { over: 25 });
    const pairs = Math.max(2, Math.round(n / 6));
    for (let i = 0; i < pairs; i += 1) {
      const t = 4 + i * 6 + r() * 3;
      sim.addAgent({ id: `fa${i}`, from: [-12 - r() * 6, S.lineN], to: [S.x1, S.lineN], start: t });
      sim.addAgent({ id: `fb${i}`, from: [12 + r() * 6, S.lineN], to: [S.x0, S.lineN], start: t });
      sim.know(`fa${i}`, `fb${i}`, 0.95);
    }
    return { sim, seconds: 360, expect: (m, s) => { const c = s.engine.stats().counts; return (c.met || 0) + Object.keys(c).filter((k) => k.startsWith("meet_deferred")).reduce((a, k) => a + c[k], 0) >= 1; } };
  },
  // 5. A shop that is full, a queue at its door, and more people coming than the queue has room for.
  shop_queue(seed, n) {
    const r = rng(seed, "s5"), W = world(), S = street(W, { walk: 3 });
    // Two doors in the north wall: the busy shop at x = 0, another along the street at x = 22.
    W.rect(K.DOORWAY, -0.5, -8, 0.5, -7).rect(K.DOORWAY, 21.5, -8, 22.5, -7);
    W.way([[0, S.lineN], [0, -7.5]]).way([[22, S.lineN], [22, -7.5]]);
    W.ways.splice(W.ways.findIndex((w) => w.pts[0][1] === S.lineN && w.pts.length === 2 && w.pts[0][0] === S.x0), 1, { id: "north", kind: "path", pts: [[S.x0, S.lineN], [0, S.lineN], [22, S.lineN], [S.x1, S.lineN]] });
    const busy = W.place("busy", { capacity: 4, inside: 4 }), other = W.place("other", { capacity: 40, inside: 3 });
    const sim = new Sim(W, { seed });
    const shop = { id: "busy", x: 0, z: -7.5, door: { x: 0, z: -7.5 }, queueDir: [1, 0] };
    const alt = { id: "other", x: 22, z: -7.5, door: { x: 22, z: -7.5 } };
    const customers = Math.max(3, Math.round(n * 0.6));
    for (let i = 0; i < customers; i += 1) sim.addAgent({ id: `c${String(i).padStart(3, "0")}`, from: [i % 2 ? S.x0 : S.x1, S.lineN], to: [0, -7.5], dest: shop, alternatives: [alt], start: r() * 40, pace: 1.2 + 0.3 * r() });
    // Someone comes out every fifteen seconds or so, so the queue moves.
    for (let i = 0; i < 6; i += 1) sim.addAgent({ id: `out${i}`, from: [0, -7.6], to: [i % 2 ? S.x0 : S.x1, S.lineN], dest: { id: "busy" }, leaving: true, start: 12 + i * 15 + r() * 4 });
    crowd(sim, r, n - customers, [[[S.x0, S.lineN], [S.x1, S.lineN]], [[S.x1, S.lineN], [S.x0, S.lineN]]], { over: 60, prefix: "w" });
    void busy; void other;
    return { sim, seconds: 420, expect: (m, s) => s.agents.filter((a) => a.id.startsWith("w")).every((a) => a.arrived !== null) };
  },
  // 6. The crosswalk shut (a trench across it) while people are on their way to it.
  crosswalk_unavailable(seed, n) {
    const r = rng(seed, "s6"), W = world(), S = street(W, { crossings: [0, 30] });
    const sim = new Sim(W, { seed });
    crowd(sim, r, n, [[[S.x0, S.lineN], [S.x0 + 4, S.lineS]], [[S.x0 + 6, S.lineS], [S.x0 + 2, S.lineN]], [[-6, S.lineN], [6, S.lineS]]], { over: 30 });
    // (From the start for some seeds, a few seconds in for others; nobody is on it when it shuts.)
    const at = r() < 0.5 ? 0 : 6 + r() * 6;
    sim.shutAt = at;
    return { sim, seconds: 420, before: (s) => { if (s.t >= at && !s.shut && !s.agents.some((a) => a.active && a.arrived === null && W.kindAt(a.x, a.z) === K.CROSSWALK && Math.abs(a.x) < 2)) { s.shut = true; W.rect(K.BLOCKED, -1.5, -1, 1.5, 1); } } };
  },
  // 7. A car left across the kerb ramp at the far side of a crossing.
  vehicle_on_ramp(seed, n) {
    const r = rng(seed, "s7"), W = world(), S = street(W, { crossings: [0, 30], ramps: true });
    const sim = new Sim(W, { seed });
    // Half on the pavement at the south end of the crossing: across all of it, or leaving a way by.
    const whole = r() < 0.5;
    sim.addVehicle({ id: "van", x: whole ? 0 : 1.2 + r() * 0.3, z: S.h + 0.6, yaw: Math.PI / 2, len: whole ? 5.2 : 3.4, wid: 1.9 });
    crowd(sim, r, n, [[[-8, S.lineN], [8, S.lineS]], [[8, S.lineS], [-8, S.lineN]], [[S.x0, S.lineN], [S.x0 + 6, S.lineS]]], { over: 30 });
    return { sim, seconds: 420 };
  },
  // 8. A way that turns out to be a dead end (a gate shut at the far end of an alley).
  dead_end(seed, n) {
    const r = rng(seed, "s8"), W = world();
    // A block walked round on three sides, and an alley through its middle that is shut.
    W.rect(K.SIDEWALK, -30, -12, 30, -9).rect(K.SIDEWALK, -30, 9, 30, 12).rect(K.SIDEWALK, -30, -12, -27, 12).rect(K.SIDEWALK, 27, -12, 30, 12).rect(K.SIDEWALK, -1.5, -9, 1.5, 9);
    W.rect(K.BLOCKED, -1.5, 5 + Math.round(r() * 2), 1.5, 8);
    W.way([[-28.5, -10.5], [0, -10.5], [28.5, -10.5]]).way([[-28.5, 10.5], [0, 10.5], [28.5, 10.5]]).way([[-28.5, -10.5], [-28.5, 10.5]]).way([[28.5, -10.5], [28.5, 10.5]]).way([[0, -10.5], [0, 10.5]]);
    const sim = new Sim(W, { seed });
    crowd(sim, r, n, [[[-6, -10.5], [4, 10.5]], [[6, -10.5], [-4, 10.5]], [[-28.5, -10.5], [28.5, -10.5]], [[28.5, 10.5], [-28.5, 10.5]]], { over: 30 });
    return { sim, seconds: 420 };
  },
  // 9. The place they are going shuts while they are on their way.
  destination_unavailable(seed, n) {
    const r = rng(seed, "s9"), W = world(), S = street(W, {});
    W.rect(K.DOORWAY, -0.5, -8, 0.5, -7).rect(K.DOORWAY, 19.5, -8, 20.5, -7);
    W.ways.splice(W.ways.findIndex((w) => w.pts[0][1] === S.lineN), 1, { id: "north", kind: "path", pts: [[S.x0, S.lineN], [0, S.lineN], [20, S.lineN], [S.x1, S.lineN]] });
    W.way([[0, S.lineN], [0, -7.5]]).way([[20, S.lineN], [20, -7.5]]);
    const a = W.place("a", { capacity: 99 }); W.place("b", { capacity: 99 });
    const sim = new Sim(W, { seed });
    const shop = { id: "a", x: 0, z: -7.5, door: { x: 0, z: -7.5 } }, alt = { id: "b", x: 20, z: -7.5, door: { x: 20, z: -7.5 } };
    const shutAt = 15 + r() * 15;
    for (let i = 0; i < n; i += 1) {
      const has = i % 4 !== 3;
      // (Those with nowhere else that would do are the impossible ones: they cannot arrive.)
      sim.addAgent({ id: `d${String(i).padStart(3, "0")}`, from: [i % 2 ? S.x0 : S.x1, S.lineN], to: [0, -7.5], dest: shop, alternatives: has ? [alt] : [], start: r() * 30, feasible: has, tags: has ? "alt" : "none" });
    }
    return { sim, seconds: 420, before: (s) => { if (s.t >= shutAt) a.open = false; },
      // (Anyone who got in before it shut arrived; nobody goes in after.)
      expect: (m, s) => s.agents.every((p) => p.arrived === null || p.arrived <= shutAt + 4 || p.subbed) };
  },
  // 10. Far behind where their day needs them: quicker, no stopping for a word, somewhere nearer.
  behind_schedule(seed, n) {
    const r = rng(seed, "s10"), W = world(), S = street(W, { walk: 4 });
    W.rect(K.DOORWAY, 9.5, -9, 10.5, -8);
    W.ways.splice(W.ways.findIndex((w) => w.pts[0][1] === S.lineN), 1, { id: "north", kind: "path", pts: [[S.x0, S.lineN], [10, S.lineN], [S.x1, S.lineN]] });
    W.way([[10, S.lineN], [10, -8.5]]);
    W.place("near", { capacity: 99 });
    const sim = new Sim(W, { seed });
    const near = { id: "near", x: 10, z: -8.5, door: { x: 10, z: -8.5 } };
    for (let i = 0; i < n; i += 1) {
      const late = i % 2 === 0;
      // Late: due two minutes ago; one in four of them hopelessly (ten), with a nearer place that would do.
      const hopeless = late && i % 8 === 0;
      const a = sim.addAgent({ id: `${late ? "late" : "calm"}${String(i).padStart(3, "0")}`, from: [S.x0, S.lineN], to: [S.x1, S.lineN], pace: 1.3, start: r() * 30, due: late ? (hopeless ? -600 : -120) : null, alternatives: hopeless ? [near] : null, tags: hopeless ? "hopeless" : late ? "late" : "calm" });
      if (late && i + 1 < n) sim.know(a.id, `calm${String(i + 1).padStart(3, "0")}`, 0.95);
    }
    return { sim, seconds: 300, expect: (m, s) => {
      const time = (tag) => { const list = s.agents.filter((a) => a.tags === tag && a.arrived !== null); return list.reduce((t, a) => t + (a.arrived - a.t0), 0) / Math.max(1, list.length); };
      return time("late") < time("calm") && s.agents.filter((a) => a.tags === "hopeless").every((a) => a.subbed);
    } };
  },
  // 11. What is in the way goes: a van across the pavement that drives off, a barrier taken away.
  obstruction_disappears(seed, n) {
    const r = rng(seed, "s11"), W = world();
    W.rect(K.SIDEWALK, -40, -2.5, 40, 0).rect(K.ROAD, -40, 0, 40, 6);
    W.way([[-39.5, -1], [39.5, -1]]);
    const sim = new Sim(W, { seed });
    const until = 20 + r() * 30, van = r() < 0.5;
    if (van) sim.addVehicle({ id: "van", x: 0, z: -1.2, yaw: 0, len: 4.6, wid: 2.0, until }).stillFor = 0;
    else W.rect(K.BLOCKED, -1, -2.5, 1, 0);
    crowd(sim, r, n, [[[-39.5, -1], [39.5, -1]], [[39.5, -1], [-39.5, -1]]], { over: 25 });
    return { sim, seconds: 420, temporary: true, before: (s) => { if (!van && s.t >= until && !s.cleared) { s.cleared = true; W.rect(K.SIDEWALK, -1, -2.5, 1, 0); } } };
  },
  // 12. More people than there are places to wait: a kerb with room for three, and steady traffic.
  one_waiting_place(seed, n) {
    const r = rng(seed, "s12"), W = world(), S = street(W, { crossings: [0], walk: 2 });
    const sim = new Sim(W, { seed });
    // Cars each way until the fortieth second; then a gap.
    for (let i = 0; i < 6; i += 1) {
      sim.addVehicle({ id: `e${i}`, x: -45 + i * 15, z: 2, yaw: -Math.PI / 2, speed: 9, until: 38 + r() * 4, wrap: 90 });
      sim.addVehicle({ id: `w${i}`, x: 45 - i * 15, z: -2, yaw: Math.PI / 2, speed: 9, until: 38 + r() * 4, wrap: 90 });
    }
    crowd(sim, r, n, [[[-10, S.lineN], [4, S.lineS]], [[10, S.lineN], [-4, S.lineS]], [[-10, S.lineS], [4, S.lineN]]], { over: 20 });
    return { sim, seconds: 360 };
  },
  // 13. A party coming out of a building as another goes in, and people walking past the door.
  groups_at_door(seed, n) {
    const r = rng(seed, "s13"), W = world(), S = street(W, { walk: 3.5 });
    W.rect(K.DOORWAY, -0.5, -9.5, 0.5, -7.5);
    W.ways.splice(W.ways.findIndex((w) => w.pts[0][1] === S.lineN), 1, { id: "north", kind: "path", pts: [[S.x0, S.lineN], [0, S.lineN], [S.x1, S.lineN]] });
    W.way([[0, S.lineN], [0, -9]]);
    W.place("hall", { capacity: 99, inside: 20 });
    const sim = new Sim(W, { seed });
    const hall = { id: "hall", x: 0, z: -9, door: { x: 0, z: -8 } };
    const g = Math.max(3, Math.round(n / 4));
    for (let i = 0; i < g; i += 1) sim.addAgent({ id: `out${String(i).padStart(2, "0")}`, from: [0, -9], to: [S.x1, S.lineN], dest: { id: "hall" }, leaving: true, group: "out", start: 6 + i * 1.2 });
    for (let i = 0; i < g; i += 1) sim.addAgent({ id: `in${String(i).padStart(2, "0")}`, from: [-14 - i * 0.9, S.lineN], to: [0, -9], dest: hall, group: "in", start: 0.5 + i * 0.3, pace: 1.3 });
    crowd(sim, r, Math.max(0, n - 2 * g), [[[S.x0, S.lineN], [S.x1, S.lineN]], [[S.x1, S.lineN], [S.x0, S.lineN]]], { over: 30, prefix: "w" });
    return { sim, seconds: 300 };
  },
  // 14. A corner where two streets cross: everyone going every way, and cars on both.
  intersection(seed, n) {
    const r = rng(seed, "s14"), W = world();
    // Roadways 8 m wide crossing at the origin; 3 m pavements round each of the four blocks.
    W.rect(K.SIDEWALK, -40, -7, 40, 7).rect(K.SIDEWALK, -7, -28, 7, 28).rect(K.ROAD, -40, -4, 40, 4).rect(K.ROAD, -4, -28, 4, 28);
    for (const s of [-1, 1]) { W.rect(K.CROSSWALK, s * 4, -4, s * 7, 4).rect(K.CROSSWALK, -4, s * 4, 4, s * 7); }
    for (const s of [-1, 1]) for (const q of [-1, 1]) W.rect(K.SIDEWALK, s * 4, q * 4, s * 7, q * 7);
    const c = 5.5;
    for (const q of [-1, 1]) {
      W.way([[-39.5, q * c], [-c, q * c]]).way([[c, q * c], [39.5, q * c]]).way([[-c, q * c], [c, q * c]], "crossing");
      W.way([[q * c, -27.5], [q * c, -c]]).way([[q * c, c], [q * c, 27.5]]).way([[q * c, -c], [q * c, c]], "crossing");
    }
    const sim = new Sim(W, { seed });
    for (let i = 0; i < 3; i += 1) {
      sim.addVehicle({ id: `e${i}`, x: -45 + i * 30, z: 2, yaw: -Math.PI / 2, speed: 8, wrap: 90, from: r() * 10 });
      sim.addVehicle({ id: `n${i}`, x: 2, z: 28 - i * 19, yaw: 0, speed: 8, wrap: 56, from: r() * 10 });
    }
    const ends = [[-39.5, -c], [-39.5, c], [39.5, -c], [39.5, c], [-c, -27.5], [c, -27.5], [-c, 27.5], [c, 27.5]];
    const routes = [];
    for (let i = 0; i < 24; i += 1) { const a = ends[Math.floor(r() * 8)], b = ends[Math.floor(r() * 8)]; if (a !== b) routes.push([a, b]); }
    crowd(sim, r, n, routes, { over: 40 });
    return { sim, seconds: 480 };
  },
  // 15. No way there at all, and for some nowhere good to stand either. (The impossible cases.)
  no_route_no_place(seed, n) {
    const r = rng(seed, "s15"), W = world(), S = street(W, { crossings: [0] });
    // The only crossing shut for good, and the north pavement walled off either side beyond it.
    W.rect(K.BLOCKED, -1.5, -1, 1.5, 1).rect(K.BLOCKED, -31, -7, -30, -4).rect(K.BLOCKED, 30, -7, 31, -4);
    // A strip half a metre wide along a wall, shut at both ends: nowhere on it is a place to wait.
    W.rect(K.SIDEWALK, -20, 14, 20, 14.5).rect(K.BLOCKED, -0.5, 14, 0.5, 14.5);
    W.way([[-19.5, 14.25], [19.5, 14.25]]);
    const sim = new Sim(W, { seed });
    for (let i = 0; i < n; i += 1) {
      const strip = i % 4 === 3;
      sim.addAgent(strip
        ? { id: `strip${String(i).padStart(3, "0")}`, from: [-15 + r() * 8, 14.25], to: [15, 14.25], start: r() * 20, feasible: false }
        : { id: `over${String(i).padStart(3, "0")}`, from: [-20 + r() * 40, S.lineN], to: [-20 + r() * 40, S.lineS], start: r() * 20, feasible: false });
    }
    return { sim, seconds: 240, impossible: true };
  },
};

export const SCENARIO_LABELS = {
  sidewalk_blocked: "1 Sidewalk fully blocked", narrow_crowds: "2 Two crowds on a narrow pavement", no_passing_room: "3 Two NPCs, no passing room",
  friends_in_crowd: "4 Friends meeting in a crowd", shop_queue: "5 Shop entrance blocked by a queue", crosswalk_unavailable: "6 Crosswalk unavailable",
  vehicle_on_ramp: "7 Vehicle on a curb ramp", dead_end: "8 Dead end", destination_unavailable: "9 Destination becomes unavailable",
  behind_schedule: "10 Far behind schedule", obstruction_disappears: "11 Obstruction disappears", one_waiting_place: "12 Several NPCs, one waiting place",
  groups_at_door: "13 Groups entering and leaving", intersection: "14 Several NPCs at one intersection", no_route_no_place: "15 No viable route or safe place",
};

//: One scenario run to its end (everyone arrived, or its time up): {name, seed, n, metrics, stats, ok}.
export function runScenario(name, seed, n, { clock = null } = {}) {
  const made = SCENARIOS[name](seed, n);
  const sim = made.sim;
  if (clock) sim.engine.host.clock = clock;
  const steps = Math.round(made.seconds / 0.1);
  for (let i = 0; i < steps; i += 1) {
    if (made.before) made.before(sim);
    sim.step();
    if (sim.allDone) break;
    // (The impossible cases: run until everyone has settled, not for ever.)
    if (made.impossible && sim.t > 200) break;
  }
  const metrics = sim.metrics();
  return { name, seed, n, metrics, stats: sim.engine.stats(), expect: made.expect ? Boolean(made.expect(metrics, sim)) : true, temporary: Boolean(made.temporary), impossible: Boolean(made.impossible), sim };
}
