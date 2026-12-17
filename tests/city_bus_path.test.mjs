// A bus is driven as a bus (docs/city/bus-path.mjs, docs/135d-bus-rules.md): its back axle follows
// its front as a trailer does, so it cuts inside a turn as a real one does -- and each corner is
// planned for that, the front swinging wide and turning late so the back wheels clear the inside
// kerb; it slows for the turn; it pulls in to the kerb at a stop with its door by the pole, clear
// of the junction, and back out; and nothing about where it is drawn ever jumps.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BUS_PATH, busPath, busTrack, joinRoutes, longBody, planCorners, trackAt } from "../docs/city/bus-path.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { Streets, alongRoute, carriagewayGen, laneIslandsGen, planTurn } from "../docs/city/people.mjs";
import { buildLines, busSide, busesAt } from "../docs/city/transit.mjs";

const ROOT = new URL("../", import.meta.url);
const R = loadRules(JSON.parse(readFileSync(new URL("docs/city/rules.json", ROOT), "utf8")));
const BUS = longBody("bus");

//: An L of two streets ``half`` m either side of the middle, meeting at (0, 0): in from z = 200 to
//: the corner (facing -z), out along x (``dir`` 1: a right turn, -1: a left).
function corner(half, dir = 1, cls = "tertiary", park = false) {
  return { pts: [[0, 200], [0, 0], [200 * dir, 0]], s: [0, 200, 400], length: 400, halves: [half, half, half], classes: [cls, cls, cls], parks: [park, park, park],
    lanes: [2, 2, 2], oneways: [false, false, false], ids: [0, 1, 2], twins: [null, null, null], bikes: [null, null, null] };
}
// How far (m) a point is over the kerb of the L (0 on the carriageway).
const overKerb = (half, dir) => (x, z) => {
  const a = z >= -half ? Math.abs(x) - half : Math.hypot(Math.max(0, Math.abs(x) - half), -half - z);
  const b = x * dir >= -half ? Math.abs(z) - half : Math.hypot(Math.max(0, Math.abs(z) - half), -half - x * dir);
  return Math.max(0, Math.min(a, b));
};
// The worst of the body's outline (every 0.25 m round it) over the kerb, at each pose of ``poses``.
function worstOver(poses, over, body = BUS) {
  let worst = 0;
  for (const p of poses) {
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = -fz, rz = fx, w = body.width / 2, l = body.length / 2;
    for (let f = -l; f <= l + 1e-9; f += 0.25) for (const s of [-w, w]) worst = Math.max(worst, over(p.x + fx * f + rx * s, p.z + fz * f + rz * s));
    for (let s = -w; s <= w + 1e-9; s += 0.25) for (const f of [-l, l]) worst = Math.max(worst, over(p.x + fx * f + rx * s, p.z + fz * f + rz * s));
  }
  return worst;
}
const posesOf = (tr) => Array.from({ length: tr.n }, (_, k) => ({ x: tr.x[k], z: tr.z[k], yaw: tr.yaw[k], v: tr.v[k], t: tr.t[k] }));

test("round a right-angle turn on two-lane streets the bus's swept body clears the inside kerb; a car's line does not", () => {
  for (const half of [4.5, 5, 6, 7]) {
    const route = corner(half, 1);
    const path = busPath(route, BUS, []);
    const tr = busTrack(path, 120, 300, 60);
    const worst = worstOver(posesOf(tr), overKerb(half, 1));
    assert.ok(worst < 0.1, `${half * 2} m street, right turn: ${worst.toFixed(2)} m over the kerb`);
    // It swings wide and turns late for it: the plan's curve begins in the junction, and its swing
    // out is toward the middle (left of a right turn).
    const c = path.corners[1];
    assert.ok(c.za > 200 - half - 4 && c.swingOut < 0, JSON.stringify(c));
  }
  // The same body with its front on a car's curve (the corner a car plans in the kerb lane) cuts
  // across the inside kerb with its back wheels: the off-tracking a bus has and a car's line does not allow for.
  const half = 6, route = corner(half, 1), path = busPath(route, BUS, []);
  planCorners(path);
  const oa = path.lane[0], legs = planTurn(route, 1, oa, oa, 4.5, 1.9);
  path.corners[1] = { za: 200 - legs, zb: 200 + legs, swingIn: 0, swingOut: 0, aheadIn: 0, backOut: 0 };
  path.gen = `${carriagewayGen()}:${laneIslandsGen()}`;
  const carLine = worstOver(posesOf(busTrack(path, 120, 300, 60)), overKerb(half, 1));
  assert.ok(carLine > 0.5, `a car's curve: ${carLine.toFixed(2)} m over`);
  // (And the old way -- the body held along the lane's line at its middle -- was no body at all:
  // its back half swung out of the turn instead of in. Kept only as the line the timetable used.)
  assert.ok(alongRoute(route, 200, busSide(0)));
});

test("a left turn across from the kerb lane clears the kerbs too; on a wide street the swing keeps to its own side", () => {
  for (const half of [5, 7]) {
    const tr = busTrack(busPath(corner(half, -1), BUS, []), 120, 300, 60);
    const worst = worstOver(posesOf(tr), overKerb(half, -1));
    assert.ok(worst < 0.25, `${half * 2} m street, left turn: ${worst.toFixed(2)} m over`);
  }
  // Four lanes each way: it clears the inside kerb, and its swing never takes it over the middle
  // line into the oncoming lanes (in on x > 0, out on z > 0).
  const half = 12, wide = busPath(corner(half, 1, "primary"), BUS, []);
  const poses = posesOf(busTrack(wide, 120, 300, 60));
  assert.ok(worstOver(poses, overKerb(half, 1)) < 0.1);
  let across = 0;
  for (const p of poses) {
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = -fz, rz = fx, w = BUS.width / 2, l = BUS.length / 2;
    for (let f = -l; f <= l + 1e-9; f += 0.5) for (const sd of [-w, w]) {
      const x = p.x + fx * f + rx * sd, z = p.z + fz * f + rz * sd;
      if (z > half) across = Math.max(across, -x);
      if (x > half) across = Math.max(across, -z);
    }
  }
  assert.ok(across < 0.05, `${across.toFixed(2)} m over the middle line`);
});

test("it slows for the turn, to what a standing passenger takes, and pulls away and stops smoothly", () => {
  const tr = busTrack(busPath(corner(6, 1), BUS, []), 60, 340, 70);
  const poses = posesOf(tr);
  const near = poses.filter((p) => Math.hypot(p.x, p.z) < 12), far = poses.filter((p) => Math.hypot(p.x, p.z) > 80);
  const slowest = Math.min(...near.map((p) => p.v)), cruise = Math.max(...far.map((p) => p.v));
  assert.ok(slowest < 4.5 && slowest < cruise * 0.7, `${slowest.toFixed(2)} m/s round the corner, ${cruise.toFixed(2)} between`);
  // Its sideways acceleration (speed x rate of turn) held near a_lat; its speed from 0 to 0.
  let lat = 0;
  for (let k = 2; k < poses.length - 2; k += 1) {
    const a = poses[k - 2], b = poses[k + 2], ds = Math.hypot(b.x - a.x, b.z - a.z);
    if (ds < 0.5) continue;
    let dy = b.yaw - a.yaw; dy = ((dy + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    lat = Math.max(lat, poses[k].v ** 2 * Math.abs(dy) / ds);
  }
  assert.ok(lat < BUS_PATH.a_lat * 1.35, `lateral ${lat.toFixed(2)} m/s2`);
  assert.equal(tr.v[0], 0); assert.equal(tr.v[tr.n - 1], 0);
  assert.ok(Math.abs(tr.t[tr.n - 1] - 70) < 1e-6, "the timetable's time");
});

test("nothing jumps: every tenth of a second it moves as fast as it goes, and turns no faster than a bus can", () => {
  const tr = busTrack(busPath(corner(5, 1), BUS, []), 60, 340, 60);
  let prev = trackAt(tr, 0);
  for (let t = 0.1; t <= 60; t += 0.1) {
    const q = trackAt(tr, t), moved = Math.hypot(q.x - prev.x, q.z - prev.z), want = (q.speed + prev.speed) / 2 * 0.1;
    let dy = q.yaw - prev.yaw; dy = ((dy + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    assert.ok(Math.abs(moved - want) < 0.12, `at ${t.toFixed(1)} s moved ${moved.toFixed(2)} m, ${want.toFixed(2)} at its speed`);
    assert.ok(Math.abs(dy) / 0.1 < 0.8, `at ${t.toFixed(1)} s turning ${(Math.abs(dy) / 0.1).toFixed(2)} rad/s`);
    prev = q;
  }
});

test("a way doubling back to a stop's node down a side street is cut off where it turns", () => {
  const a = { pts: [[0, 0], [0, -100], [0, -110]], ids: [1, 2, 3], halves: [5, 5, 5], classes: ["tertiary", "tertiary", "tertiary"] };
  const b = { pts: [[0, -110], [0, -100], [100, -100]], ids: [3, 2, 4], halves: [5, 5, 5], classes: ["tertiary", "tertiary", "tertiary"] };
  const { route, joins } = joinRoutes([a, b]);
  assert.deepEqual(route.pts, [[0, 0], [0, -100], [100, -100]]);
  assert.equal(route.length, 200);
  assert.ok(Math.abs(joins[1] - 100) < 1e-6);
});

// The stops: a grid of streets (as tests/city_muni_timetable.test.mjs), the 22 along 9 Street.
const N = 12, STEP = 100;
function town(park) {
  const ways = [];
  for (let i = 0; i <= N; i += 1) {
    const along = Array.from({ length: N + 1 }, (_, j) => j * STEP);
    ways.push({ kind: "street", pts: along.map((v) => [i * STEP, v]), lanes: 2, oneway: 0, id: `v${i}`, name: `${i} Avenue`, road_m: 12, parking: park });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * STEP]), lanes: 2, oneway: 0, id: `h${i}`, name: `${i} Street`, road_m: 12, parking: park });
  }
  return new Streets(ways);
}
const XS = [0, 300, 600, 900];
const TIMETABLE = { zone: "America/Los_Angeles", lines: [{ route: "22", name: "Fillmore", direction: 1, headsign: "Bay Street", colour: null,
  // The poles at the kerb on the bus's right going east along z = 900 (right of +x is +z), 30 m
  // past each corner (a far-side stop) -- and the last one 25 m before its corner (a near-side one).
  stops: XS.map((x, k) => ({ id: `s${k}`, name: `Stop ${k}`, lon: k === XS.length - 1 ? x - 25 : x + 30, lat: 9 * STEP + 6.3 })),
  minutes: [0, 2, 4, 6], departs: { weekday: [600], saturday: [600], sunday: [] } }] };

test("at a stop it stands at the kerb with the pole by its front door, on the pole's side, clear of the junction, and pulls out again", () => {
  const S = town(null), lines = buildLines(R, [], S, (lon, lat) => [lon, lat], TIMETABLE), line = lines[0];
  assert.ok(line.path, "the line has its own path");
  const START = Date.UTC(2026, 9, 6, 7, 0) / 1000 + 600 * 60 - R.transit_lines.dwell_s;
  const dwells = line.timeline.filter((s) => s.kind === "dwell");
  for (const seg of dwells) {
    const b = busesAt([line], (START + seg.t0 + 2) * 1000)[0];
    assert.ok(b?.dwelling, `standing at stop ${seg.stop}`);
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = -fz, rz = fx;
    const dx = seg.pole.x - b.x, dz = seg.pole.z - b.z, side = dx * rx + dz * rz, along = dx * fx + dz * fz;
    assert.ok(side > BUS.width / 2, `stop ${seg.stop}: the pole on its right (${side.toFixed(2)} m)`);
    // Its door (door_m behind its nose) within a metre and a half of the pole.
    const door = BUS.length / 2 - BUS_PATH.door_m;
    assert.ok(Math.abs(along - door) < 1.5, `stop ${seg.stop}: pole ${along.toFixed(2)} m ahead of its middle, door ${door.toFixed(2)}`);
    // Square to the street (east: yaw -pi/2), and at the kerb (6 m half; its middle 1.45 m in from the edge).
    assert.ok(Math.abs(Math.abs(b.yaw) - Math.PI / 2) < 0.02, `stop ${seg.stop}: yaw ${b.yaw.toFixed(3)}`);
    assert.ok(Math.abs(b.z - (9 * STEP + 6 - 1.45)) < 0.15, `stop ${seg.stop}: ${(b.z - 9 * STEP).toFixed(2)} m right of the middle`);
    // Its body clear of the junction either side (the avenue's 6 m half and BUS_PATH.junction_clear_m).
    const corner = Math.round(b.x / STEP) * STEP;
    assert.ok(Math.abs(b.x - corner) - BUS.length / 2 >= 6 + BUS_PATH.junction_clear_m - 0.6, `stop ${seg.stop}: ${(b.x - corner).toFixed(1)} m from the corner`);
  }
  // Coming in and going out: never across the lane faster than its own heading allows (it goes in
  // at the angle of its path), and its lane between.
  const run = [];
  for (let t = dwells[1].t0 - 30; t < dwells[1].t1 + 30; t += 0.25) run.push(busesAt([line], (START + t) * 1000)[0]);
  for (let k = 1; k < run.length; k += 1) {
    const a = run[k - 1], b = run[k], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d < 0.05) continue;
    const heading = Math.atan2(-dx, -dz);
    let off = heading - b.yaw; off = ((off + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    assert.ok(Math.abs(off) < 0.12, `moving ${(off * 180 / Math.PI).toFixed(1)} degrees off its heading`);
  }
  const lane = Math.min(...run.map((b) => b.z)) - 9 * STEP;
  assert.ok(lane < 6 - 1.45 - 0.5, `out in its lane between (${lane.toFixed(2)} m)`);
});
