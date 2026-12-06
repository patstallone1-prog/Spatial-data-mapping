// The people's engine in its fifteen situations (docs/106), at two numbers of people and two
// seeds each, run twice over: what it must never do, and what it did when this was written, with
// a little slack, so a change that makes it worse is seen. (The whole table, at three densities
// and eight seeds: node tools/dev/npc_stress.mjs; docs/106 has it as measured.)
import assert from "node:assert/strict";
import test from "node:test";
import { SCENARIOS, SCENARIO_LABELS, runScenario } from "./fixtures/npc_scenarios.mjs";
import { NPC } from "../docs/city/npc-engine.mjs";

const DENSITIES = [8, 24], SEEDS = [0, 1];
//: What each scenario did when measured (DENSITIES x SEEDS summed), as the least it may do now:
//: done (share of the trips meant to be possible that arrived), and the most of each thing that
//: should not happen. A scenario not named holds the defaults.
const DEFAULT = { done: 1, invalid: 0, deadlocks: 0, bumps: 3, back: 0, road: 0, handled: 0.7 };
//: Measured 2026-12-05 (these densities and seeds summed; node 25): arrived / invalid stops /
//: deadlocks / bumps, in the comment (a way changed and changed back is nought everywhere, by rule: a way once left is not retaken); the limit beside it leaves room for a
//: run on another machine's arithmetic to differ a little, and none where the measure is nought
//: and must stay so.
const LIMITS = {
  sidewalk_blocked: { invalid: 8, bumps: 6 },                                        // 64/64, 4, 0, 3
  narrow_crowds: { deadlocks: 2 },                                                   // 64/64, 0, 0, 0
  no_passing_room: { deadlocks: 3 },                                                 // 32/32, 0, 1, 0
  friends_in_crowd: { deadlocks: 10, bumps: 4 },                                     // 88/88, 0, 6, 1
  shop_queue: { done: 0.97, invalid: 20, deadlocks: 4 },                             // 88/88, 10, 1, 0
  crosswalk_unavailable: { invalid: 20 },                                            // 64/64, 11, 0, 0
  vehicle_on_ramp: { done: 0.8, invalid: 120, deadlocks: 9, bumps: 6, road: 1 },     // 54/64, 78, 5, 3
  dead_end: { done: 0.97, deadlocks: 2 },                                            // 64/64, 0, 0, 0
  destination_unavailable: { done: 0.97, deadlocks: 20 },                            // 48/48, 0, 15, 1
  behind_schedule: {},                                                               // 64/64, 0, 0, 0
  obstruction_disappears: { done: 0.97, deadlocks: 2 },                              // 64/64, 0, 0, 0
  one_waiting_place: { done: 0.92, invalid: 75, deadlocks: 14, road: 1 },            // 64/64, 45, 9, 1
  groups_at_door: { done: 0.97, deadlocks: 2, invalid: 2 },                          // 64/64, 0, 0, 0
  intersection: { done: 0.82, invalid: 22, deadlocks: 8, bumps: 6, road: 1 },        // 56/64, 12, 4, 3
  no_route_no_place: { deadlocks: 10, handled: 0.7 },                                // (all impossible) 53/64 settled; 0, 6, 0
};

const results = new Map();
function measure(name) {
  if (results.has(name)) return results.get(name);
  const sum = { runs: 0, trips: 0, feasible: 0, completed: 0, impossible: 0, impossible_handled: 0, stop_road: 0, stop_crosswalk: 0, stop_invalid: 0, bumps: 0, vehicle_hits: 0, deadlocks: 0, replans: 0, replans_back: 0, replay: 0, expect: 0, aware: [], review: [] };
  for (const n of DENSITIES) for (const s of SEEDS) {
    const seed = `${name}:${s}`, run = runScenario(name, seed, n, { clock: () => performance.now() }), again = runScenario(name, seed, n);
    const m = run.metrics;
    sum.runs += 1;
    sum.replay += again.metrics.trace === m.trace && again.metrics.seconds === m.seconds && again.metrics.completed === m.completed ? 1 : 0;
    sum.expect += run.expect ? 1 : 0;
    for (const k of ["trips", "feasible", "completed", "impossible", "impossible_handled", "stop_road", "stop_crosswalk", "stop_invalid", "bumps", "vehicle_hits", "deadlocks", "replans", "replans_back"]) sum[k] += m[k];
    for (const t of run.sim.engine.times.aware) sum.aware.push(t);
    for (const t of run.sim.engine.times.review) sum.review.push(t);
  }
  results.set(name, sum);
  return sum;
}

for (const name of Object.keys(SCENARIOS)) {
  test(`${SCENARIO_LABELS[name]}`, () => {
    const m = measure(name), L = { ...DEFAULT, ...LIMITS[name] };
    // The same seed, the same run: every time.
    assert.equal(m.replay, m.runs, "deterministic replay");
    assert.equal(m.expect, m.runs, "what the scenario itself is for");
    // Nobody stands in a roadway (a crosswalk's stops are counted with the rest, below).
    assert.ok(m.stop_road <= L.road, `stops in the roadway: ${m.stop_road} (at most ${L.road})`);
    if (m.feasible) assert.ok(m.completed / m.feasible >= L.done - 1e-9, `arrived ${m.completed}/${m.feasible}, at least ${L.done}`);
    assert.ok(m.stop_invalid <= L.invalid, `stops where nobody may stand: ${m.stop_invalid} (at most ${L.invalid})`);
    assert.ok(m.deadlocks <= L.deadlocks, `stuck past ${NPC.deadlock_s} s: ${m.deadlocks} (at most ${L.deadlocks})`);
    assert.ok(m.bumps <= L.bumps, `walked into someone: ${m.bumps} (at most ${L.bumps})`);
    assert.ok(m.replans_back <= L.back, `ways changed and changed back: ${m.replans_back} (at most ${L.back})`);
    // The impossible cases are not the engine's failures, but it must do something sane with them.
    if (m.impossible) assert.ok(m.impossible_handled / m.impossible >= L.handled, `impossible cases settled ${m.impossible_handled}/${m.impossible}`);
  });
}

test("deciding stays inside its budget", () => {
  const aware = [], review = [];
  for (const name of Object.keys(SCENARIOS)) { const m = measure(name); for (const t of m.aware) aware.push(t); for (const t of m.review) review.push(t); }
  const p95 = (list) => Float64Array.from(list).sort()[Math.floor(list.length * 0.95)];
  // The budget: a look round (2 to 5 times a second each) within a tenth of a millisecond at the
  // 95th percentile, a think (every 2 to 5 seconds) within a twentieth -- on the machine this was
  // written on they are about 0.02 and 0.004 ms. A shared CI machine is given ten times that.
  assert.ok(aware.length > 10000 && review.length > 1000);
  assert.ok(p95(aware) < 1.0, `aware p95 ${p95(aware).toFixed(4)} ms`);
  assert.ok(p95(review) < 0.5, `review p95 ${p95(review).toFixed(4)} ms`);
});
