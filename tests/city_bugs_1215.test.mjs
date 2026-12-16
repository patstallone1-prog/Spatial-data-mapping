// The owner's bug list of 2026-12-14 (docs/132): City by default and nobody out in Explore; no car
// that is not drawn hits anyone; a rider gets off and locks the bicycle before walking; the first
// car in a line drives up to its crosswalk; the rush comes on and goes off smoothly; the loader's
// last stretch follows what it waits for.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Drivers, minuteFromCurve } from "../docs/city/fleet.mjs";

const RULES = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8"));
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("trips set off by the minute off a smooth curve: no step on the hour, the same share in each part of the day", () => {
  for (const kind of ["through", "commute", "delivery", "ride_hail"]) {
    const curve = RULES.traffic.by_hour[kind], total = curve.reduce((a, b) => a + b, 0);
    let s = 11; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const N = 120000, bins = new Array(24 * 6).fill(0);
    for (let i = 0; i < N; i += 1) {
      const m = minuteFromCurve(curve, r(), r());
      assert.ok(m >= 0 && m < 1440, `${kind}: minute ${m} in the day`);
      bins[Math.floor(m / 10)] += 1;
    }
    // Across each hour's turn (:50-:00 against :00-:10) the count changes by little; drawn by the
    // hour it leapt (0.28 -> 0.65 of the peak at 6:00 for the through traffic).
    const peak = Math.max(...bins);
    for (let h = 1; h < 24; h += 1) {
      const before = bins[h * 6 - 1], after = bins[h * 6];
      assert.ok(Math.abs(after - before) / peak < 0.12, `${kind} at ${h}:00: ${before} -> ${after} of ${peak}`);
    }
    // The rush hours carry what they did (within a few in a hundred).
    const share = (a, b) => bins.slice(a * 6, b * 6).reduce((x, y) => x + y, 0) / N;
    const was = (a, b) => curve.slice(a, b).reduce((x, y) => x + y, 0) / total;
    for (const [a, b] of [[7, 10], [16, 19], [0, 5]]) assert.ok(Math.abs(share(a, b) - was(a, b)) < 0.03, `${kind} ${a}-${b}h: ${share(a, b)} against ${was(a, b)}`);
  }
});

test("the first car in a line waits a few feet short of the crosswalk of the street ACROSS, not of the widest street there", () => {
  // A wide avenue (half width 9 m) east-west, a narrow side street (half width 4.5 m) north-south.
  const nodes = [{ x: 0, z: 0 }, { x: -100, z: 0 }, { x: 100, z: 0 }, { x: 0, z: -100 }, { x: 0, z: 100 }];
  const edges = [[{ to: 1, half: 9 }, { to: 2, half: 9 }, { to: 3, half: 4.5 }, { to: 4, half: 4.5 }], [{ to: 0, half: 9 }], [{ to: 0, half: 9 }], [{ to: 0, half: 4.5 }], [{ to: 0, half: 4.5 }]];
  const self = { streets: { nodes, edges }, boxes: new Map(), T: { stop_line_m: 5 } };
  self.boxOf = (n) => Drivers.prototype.boxOf.call(self, n);
  self.acrossOf = (n, u) => Drivers.prototype.acrossOf.call(self, n, u);
  const car = { length: 4.5 };
  const along = Drivers.prototype.stopLine.call(self, 0, car, [1, 0]);    // on the avenue: the side street across
  const widest = Drivers.prototype.stopLine.call(self, 0, car, null);     // as it was: the avenue's own width
  const side = Drivers.prototype.stopLine.call(self, 0, car, [0, 1]);     // on the side street: the avenue across
  assert.ok(widest - along >= 4, `on the avenue the line is ${widest - along} m further up than it was`);
  assert.equal(side, widest, "on the side street the avenue is what it crosses: as before");
  // Nose to the crosswalk's near edge: the box (the street across's half width + 1.5) less 1.5,
  // the pavement's width, 1.6 m short of it.
  assert.ok(along - car.length / 2 < 4.5 + 6, `nose ${along - car.length / 2} m from the middle`);
});

test("no hidden car hits anyone; a car is let near you only once its body has loaded", () => {
  const view = src("docs/city/view.mjs");
  assert.match(view, /async function carHit\(hit, people\) \{\n\s+\/\/[^\n]*\n\s+if \(undrawnCars\.has\(hit\.car\) \|\| \(listedCars\.size && !listedCars\.has\(hit\.car\)\)\)/);
  assert.match(view, /if \(!D\.stateOf\(v\.id\) && !drawn && !bodyLoaded\(v\)\) continue;/);
  assert.match(view, /if \(!standIn\) undrawnCars\.delete\(v\.id\);/);
});

test("a rider gets off, steps aside, crouches to lock the bicycle, then walks", () => {
  const view = src("docs/city/view.mjs");
  assert.match(view, /function dismountFrom\(pos, person, id, tier, now, dt, c\)/);
  for (const phase of ['"riding"', '"off"', '"lock"']) assert.ok(view.includes(`st.phase === ${phase}`), phase);
  assert.match(view, /move: "Crouch", moveKey: `lock:\$\{key\}`/);
  assert.match(view, /String\(pos\.fromCar\)\.startsWith\("bike:"\) \? dismountFrom\(/);
});

test("City is the default mode; Explore only when chosen, and then nobody is out", () => {
  const m30 = src("src/smc/renderer/page/module/30-the-living-city.js");
  assert.match(m30, /localStorage\.getItem\(CHOSEN_MODE_KEY\) === "explore" \? "explore" : "city"/);
  assert.match(m30, /enabled: \(\) => appMode === "city" && !state\.explore && !homeScreenUp\(\)/);
  const m00 = src("src/smc/renderer/page/module/00-boot.js");
  assert.match(m00, /localStorage\.getItem\("kerbside:mode-chosen"\) !== "explore"/);
});

test("the loader's last stretch is three parts, each by what is waited for", () => {
  const m00 = src("src/smc/renderer/page/module/00-boot.js");
  const stages = JSON.parse(m00.match(/const CITY_LOAD_STAGES = (\[[^;]+\]);/)[1]);
  assert.equal(stages.length, 5);
  for (let i = 1; i < stages.length; i += 1) assert.equal(stages[i][0], stages[i - 1][1], "each part starts where the last ended");
  assert.equal(stages.at(-1)[1], 1);
  // (cityLoadStage, run here as written.)
  const body = m00.match(/function cityLoadStage\(waiting, built\) \{[\s\S]*?\n\}/)[0];
  const cityLoadStage = new Function(`${body}; return cityLoadStage;`)();
  assert.equal(cityLoadStage([], false), 0);
  assert.equal(cityLoadStage(["ground (3 tiles)"], true), 1);
  assert.equal(cityLoadStage(["the city's people and traffic"], true), 2);
  assert.equal(cityLoadStage(["vehicles (4)"], true), 2);
  assert.equal(cityLoadStage(["the houses round you"], true), 3);
  assert.equal(cityLoadStage(["the first view"], true), 4);
  assert.equal(cityLoadStage([], true), 4);
});

test("a walker whose own line runs into a wall is not stood there for ever: off the rails after a few seconds, and kept off a while", async () => {
  const { RAILS, createRails } = await import("../docs/city/walk-rails.mjs");
  const pts = [[0, 0], [40, 0]], s = [0, 40];
  const pave = { pts, s, length: 40 };
  const at = (w, d) => ({ x: Math.max(0, Math.min(40, d)), z: 0 });
  // A wall across the line at x 10..13 (thicker than RAILS.thin_m: not gone through).
  const rails = createRails({ at, ground: (x) => (x >= 10 && x <= 13 ? 2 : 0) });
  const walk = { key: "w:0", pave, d: 6, dir: 1, pace: 1.35 };
  let now = 1000, first = null, lastOn = null;
  for (let f = 0; f < 30 * 20; f += 1) {
    now += 1000 / 30;
    const b = rails.step("w", walk, { pace: 1.35, slow: 0, others: [], wait: false, fresh: true }, 1 / 30, now);
    if (!b) { first ??= now; break; }
    lastOn = b;
    walk.d = Math.min(40, walk.d + 1.35 / 30);
  }
  assert.ok(first, "let off the rails");
  assert.ok(lastOn.x < 10, "never walked into the wall");
  assert.ok(rails.stats.wall_let_go >= 1);
  // Kept off while the host walks them past it.
  assert.equal(rails.step("w", walk, { pace: 1.35, slow: 0, others: [], wait: false }, 1 / 30, first + 1000), null);
  assert.ok(RAILS.wall_s <= 4 && RAILS.wall_off_s >= 3);
});
