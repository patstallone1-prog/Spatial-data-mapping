// How many cars stand in a street of the living city, and for how long: five minutes of its time at one place, one o'clock by its clock.
//
//   node --max-old-space-size=2048 tools/unreal/live_jam.mjs [area: built] [run: 1] [x: -1500] [z: -353]
//
// Says the mean of cars that move and of cars that have stood over a minute, of those within 250 m that are not parked (after the first
// minute), and every 50 s "moving/standing/standing over a minute". Runs differ much: Chestnut by Fillmore on 31 December 2026 had 7 to 21 of
// 70 standing. Compare the means of four runs a side at the least.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LiveSidecar } from "../../server/live/serve.mjs";

const [area = "built", run = "1", x = "-1500", z = "-353"] = process.argv.slice(2), X = Number(x), Z = Number(z);
let ms = Date.UTC(2026, 11, 17, 21) + Number(run) * 4_320_000;   // (Each run a day of the game later.)
const side = new LiveSidecar({ cachePath: join(mkdtempSync(join(tmpdir(), "kerbside-jam-")), "district.json"), state: null, economy: false, area, now: () => ms, log: () => {} }).load(), C = side.city;
for (let i = 0; i < 4320 && Math.abs((C.fleetAt(ms).gameMinute / 60) % 24 - 13) > 0.1; i += 1) ms += 1000;
const was = new Map(), held = new Map(), shown = [];
let moving = 0, stuck = 0, n = 0;
for (let i = 1; i <= 3000; i += 1) {
  ms += 100; C.setPlayer({ x: X, z: Z, y: null, yaw: 0, speed: 0, driving: false });
  const { vehicles } = side.step(); if (i % 100) continue;
  const near = vehicles.filter((v) => v.kind !== "bike" && !v.parked && Math.hypot(v.x - X, v.z - Z) < 250), go = near.filter((v) => Math.abs(v.speed || 0) > 0.5).length;
  let long = 0;
  for (const v of near) {
    const w = was.get(v.id), stood = w && Math.hypot(w.x - v.x, w.z - v.z) < 1 ? (held.get(v.id) || 0) + 10 : 0;
    held.set(v.id, stood); was.set(v.id, { x: v.x, z: v.z }); if (stood >= 60) long += 1;
  }
  if (i > 600) { moving += go; stuck += long; n += 1; }
  if (i % 500 === 0) shown.push(`${go}/${near.length - go}/${long}`);
}
console.log(`${area}, run ${run}, at ${X} ${Z}: ${(moving / n).toFixed(1)} move, ${(stuck / n).toFixed(1)} have stood over a minute | ${shown.join(" ")}`);
process.exit(0);
