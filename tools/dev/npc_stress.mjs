#!/usr/bin/env node
// The people's engine in its fifteen situations (tests/fixtures/npc_scenarios.mjs), run over
// several seeds and several numbers of people, and what it did counted (docs/106 has the table).
//
//     node tools/dev/npc_stress.mjs                       every scenario, 8 seeds, 8 / 24 / 60 people
//     node tools/dev/npc_stress.mjs --seeds 3 --n 24      quicker
//     node tools/dev/npc_stress.mjs --only narrow_crowds --seeds 1 --n 24 --verbose
//     node tools/dev/npc_stress.mjs --json out.json
import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { SCENARIOS, SCENARIO_LABELS, runScenario } from "../../tests/fixtures/npc_scenarios.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : fallback; };
const seeds = Number(arg("seeds", 8)), densities = String(arg("n", "8,24,60")).split(",").map(Number), only = arg("only", ""), verbose = process.argv.includes("--verbose");
const names = Object.keys(SCENARIOS).filter((k) => !only || only.split(",").includes(k));
const rows = [], all = { aware: [], review: [] };
for (const name of names) for (const n of densities) {
  const sum = { name, n, runs: 0, trips: 0, feasible: 0, completed: 0, impossible: 0, impossible_handled: 0, stops: 0, stop_road: 0, stop_crosswalk: 0, stop_invalid: 0, bumps: 0, wall_hits: 0, vehicle_hits: 0, replans: 0, replans_back: 0, deadlocks: 0, long_waits: 0, orbits: 0, side_swings: 0, agent_minutes: 0, expect: 0, replay: 0, wall_ms: 0, recovered: 0, temporary_trips: 0 };
  for (let s = 0; s < seeds; s += 1) {
    const seed = `${name}:${s}`, t0 = performance.now();
    const run = runScenario(name, seed, n, { clock: () => performance.now() });
    sum.wall_ms += performance.now() - t0;
    const again = runScenario(name, seed, n);
    const m = run.metrics;
    sum.runs += 1; sum.replay += again.metrics.trace === m.trace && again.metrics.seconds === m.seconds ? 1 : 0; sum.expect += run.expect ? 1 : 0;
    for (const k of ["trips", "feasible", "completed", "impossible", "impossible_handled", "stops", "stop_road", "stop_crosswalk", "stop_invalid", "bumps", "wall_hits", "vehicle_hits", "replans", "replans_back", "deadlocks", "long_waits", "orbits", "side_swings", "agent_minutes"]) sum[k] += m[k];
    if (run.temporary) { sum.temporary_trips += m.feasible; sum.recovered += m.completed; }
    for (const t of run.sim.engine.times.aware) all.aware.push(t);
    for (const t of run.sim.engine.times.review) all.review.push(t);
    if (verbose) console.log(seed, n, JSON.stringify({ ...m, stop_kinds: undefined }), JSON.stringify(run.stats.counts), JSON.stringify(run.stats.life));
    else if (m.completed < m.feasible || m.stop_invalid || m.deadlocks || !run.expect || again.metrics.trace !== m.trace) console.log("  !", seed, n, JSON.stringify({ done: `${m.completed}/${m.feasible}`, invalid: m.stop_invalid, road: m.stop_road, xw: m.stop_crosswalk, deadlocks: m.deadlocks, expect: run.expect, unfinished: m.unfinished, invalid_log: m.invalid_log, deadlock_log: m.deadlock_log }));
  }
  rows.push(sum);
  console.log(`${(SCENARIO_LABELS[name] || name).padEnd(36)} n=${String(n).padStart(3)} trips ${String(sum.trips).padStart(5)} done ${sum.completed}/${sum.feasible} imposs ${sum.impossible_handled}/${sum.impossible} stops ${sum.stops} road ${sum.stop_road} xwalk ${sum.stop_crosswalk} invalid ${sum.stop_invalid} bumps ${sum.bumps} veh ${sum.vehicle_hits} replans ${sum.replans} back ${sum.replans_back} deadlocks ${sum.deadlocks} orbits ${sum.orbits} swings ${sum.side_swings} longwait ${sum.long_waits} expect ${sum.expect}/${sum.runs} replay ${sum.replay}/${sum.runs} ${(sum.wall_ms / sum.runs).toFixed(0)}ms`);
}
const p = (list, q) => { if (!list.length) return 0; const s = Float64Array.from(list).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
const total = rows.reduce((a, r) => { for (const k of Object.keys(r)) if (typeof r[k] === "number") a[k] = (a[k] || 0) + r[k]; return a; }, {});
const out = { seeds, densities, rows, total, decide_ms: { aware_p50: p(all.aware, 0.5), aware_p95: p(all.aware, 0.95), aware_p99: p(all.aware, 0.99), aware_n: all.aware.length, review_p50: p(all.review, 0.5), review_p95: p(all.review, 0.95), review_p99: p(all.review, 0.99), review_n: all.review.length } };
console.log("TOTAL", JSON.stringify(total));
console.log("decide_ms", JSON.stringify(out.decide_ms));
if (arg("json", "")) fs.writeFileSync(arg("json"), JSON.stringify(out, null, 1));
