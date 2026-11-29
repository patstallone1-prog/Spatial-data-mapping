// The Maps app's ways there (docs/city/phone/routes.mjs) on a small grid of streets: walking,
// cycling, driving and a taxi along the streets with their times, and the bus from a stop you
// can walk to, by its line's timeline, with the wait and the walks either side.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { Streets } from "../docs/city/people.mjs";
import { buildLines } from "../docs/city/transit.mjs";
import { busOption, driveSeconds, minutesText, metresText, routeOptions, streetRoute, taxiOption } from "../docs/city/phone/routes.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
//: Streets every 100 m, 0..600 each way, two lanes, named.
function grid() {
  const ways = [];
  for (let i = 0; i <= 6; i += 1) {
    ways.push({ kind: "street", id: `ew${i}`, name: `${i} Street`, lanes: 2, pts: Array.from({ length: 7 }, (_, k) => [k * 100, i * 100]) });
    ways.push({ kind: "street", id: `ns${i}`, name: `${i} Avenue`, lanes: 2, pts: Array.from({ length: 7 }, (_, k) => [i * 100, k * 100]) });
  }
  return new Streets(ways);
}
const S = grid();
const from = { x: 5, z: 3 }, to = { x: 595, z: 597 };

test("a street route joins its ends to the points asked, and is as long as the way", () => {
  const r = streetRoute(S, from, to, "walk");
  assert.ok(r);
  assert.deepEqual(r.pts[0], [5, 3]);
  assert.deepEqual(r.pts.at(-1), [595, 597]);
  assert.ok(r.metres > 1190 && r.metres < 1230, r.metres);
  assert.equal(streetRoute(S, { x: 9000, z: 9000 }, to, "walk"), null, "no street near");
});

test("walk, bike, drive and taxi: times by their speeds, the fastest marked", () => {
  const opts = routeOptions(R, S, [], from, to, 0, { car: true });
  const by = Object.fromEntries(opts.map((o) => [o.mode, o]));
  assert.deepEqual(Object.keys(by), ["walk", "bike", "drive", "taxi"]);
  assert.ok(Math.abs(by.walk.seconds - by.walk.metres / R.phone.walk_ms) < 1e-6);
  assert.ok(Math.abs(by.bike.seconds - by.bike.metres / R.phone.bike_ms) < 1e-6);
  assert.ok(by.drive.seconds < by.bike.seconds && by.drive.seconds > by.drive.metres / 29, "a car at street speeds, with its junctions");
  assert.ok(by.taxi.seconds > by.drive.seconds, "a taxi has to come first");
  assert.equal(by.taxi.fare, R.transit.taxi_flag + Math.round(R.transit.taxi_per_km * by.taxi.km));
  assert.equal(opts.filter((o) => o.best).length, 1);
  assert.equal(by.drive.best, true);
  assert.equal(by.drive.own, true);
});

test("driving through more junctions takes longer than the same length without them", () => {
  const r = streetRoute(S, from, to, "drive");
  const s = driveSeconds(R, S, r);
  const junctions = r.route.ids.filter((id) => S.edges[id].filter((e) => e.drive).length > 2).length;
  assert.ok(junctions >= 5);
  assert.ok(s >= junctions * R.phone.junction_s);
  assert.equal(taxiOption(R, null, 0), null);
});

test("the bus: a stop you can walk to, the next bus by the timeline, the ride and the walks", () => {
  // A line along 3 Street (z = 300), stops every 200 m.
  const stops = [0, 200, 400, 600].map((x, i) => ({ id: `s${i}`, name: `Stop ${i}`, lon: x, lat: 300, modes: ["bus"], routes: ["30"] }));
  const lines = buildLines(R, stops, S, (lon, lat) => [lon, lat]);
  assert.equal(lines.length, 1);
  const a = { x: 10, z: 320 }, b = { x: 590, z: 280 };
  const bus = busOption(R, S, lines, a, b, 1_000_000);
  assert.ok(bus, "a bus there");
  assert.equal(bus.route, "30");
  // The fastest in all: the nearest stop, or the next one along if its bus comes that much sooner.
  assert.ok(["Stop 0", "Stop 1"].includes(bus.board), bus.board);
  assert.ok(["Stop 3", "Stop 2"].includes(bus.alight), bus.alight);
  assert.deepEqual(bus.legs.map((l) => l.kind), ["walk", "wait", "ride", "walk"]);
  assert.ok(bus.legs[2].pts.length > 2, "the bus's own way drawn");
  assert.ok(Math.abs(bus.seconds - bus.legs.reduce((s, l) => s + l.seconds, 0)) < 1e-6);
  assert.ok(bus.departs >= 1_000_000);
  // Too far from any stop: no bus.
  assert.equal(busOption(R, S, lines, { x: 10, z: -200 }, { x: 590, z: -200 }, 1_000_000), null);
  const opts = routeOptions(R, S, lines, a, b, 1_000_000);
  assert.ok(opts.some((o) => o.mode === "bus"), "offered with the others");
});

test("times and distances in plain words", () => {
  assert.equal(minutesText(20), "under a minute");
  assert.equal(minutesText(300), "5 min");
  assert.equal(minutesText(3900), "1 h 5 min");
  assert.equal(minutesText(3600), "1 h");
  assert.equal(metresText(344), "340 m");
  assert.equal(metresText(1260), "1.3 km");
});

test("on foot from beside a scrap of path that leads nowhere: from the nearest street instead", () => {
  const ways = [];
  for (let i = 0; i <= 3; i += 1) {
    ways.push({ kind: "street", id: `e${i}`, name: `${i} St`, lanes: 2, pts: Array.from({ length: 4 }, (_, k) => [k * 100, i * 100]) });
    ways.push({ kind: "street", id: `n${i}`, name: `${i} Ave`, lanes: 2, pts: Array.from({ length: 4 }, (_, k) => [i * 100, k * 100]) });
  }
  ways.push({ kind: "path", pts: [[48, 52], [52, 52]] });   // a scrap in the middle of a block
  const S2 = new Streets(ways);
  const r = streetRoute(S2, { x: 50, z: 50 }, { x: 290, z: 290 }, "walk");
  assert.ok(r, "a way on foot");
  assert.ok(r.metres > 300, r.metres);
});

test("the fastest is of what you can take: no car, no driving it", () => {
  const opts = routeOptions(R, S, [], from, to, 0, { car: false, bike: false });
  const best = opts.find((o) => o.best);
  assert.ok(best && !["drive", "bike"].includes(best.mode), best?.mode);
  assert.equal(opts.find((o) => o.mode === "drive").own, false);
});
