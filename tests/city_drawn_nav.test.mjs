// The drawn city's navigation map (docs/city/drawn-nav.mjs, docs/137a): lanes, bike lanes, parking
// lanes, stop bars, crossings and walks read from what the page drew, and the sim's lane functions
// answering with them (people.mjs drawnSeg), with the kill switch restoring the old offsets.
import assert from "node:assert/strict";
import test from "node:test";
import { DRAWN_NAV, DrawnNav } from "../docs/city/drawn-nav.mjs";
import { BIKE_LANE, DRIVE_LANE, Streets, alongRoute, drawnLane, drawnSeg, laneCount, laneOffset, pavementRoute, setDrawnNav } from "../docs/city/people.mjs";
import { Drivers, PARK_LANE, crosses, junctionPath } from "../docs/city/fleet.mjs";
import { busSide } from "../docs/city/transit.mjs";

// An east-west street 12 m wide from x 0 to 200 (x east, z south): parked on both sides (2.4 m),
// one lane each way, a double yellow down the middle; its walks 3 m wide beyond each kerb.
const PROFILE = { oneway: false, total: 2, forward: 1, backward: 1, opposing: true, road: 12, left: 3.6, right: -3.6 };
const raw = (extra = {}) => ({
  ways: [{ id: 1, pts: [[0, 0], [100, 0], [200, 0]], profile: PROFILE, oneway: 0 }],
  lines: [{ kind: "marking:centre", xz: [5, -0.1, 195, -0.1] }, { kind: "marking:centre", xz: [5, 0.1, 195, 0.1] }],
  bikeBands: [], bars: [], crossings: [],
  roadAt: (x, z) => Math.abs(z) < 6,
  walkAt: (x, z) => Math.abs(z) >= 6 && Math.abs(z) <= 9,
  junctionAt: () => false,
  ...extra,
});

test("a two-way street's lanes are the paint's: right of the middle line, clear of the parking lane", () => {
  const nav = new DrawnNav(raw());
  const east = nav.sectionAt(50, 0, 1, 0), west = nav.sectionAt(50, 0, -1, 0);
  // (Eastbound, right of travel is south: +z.)
  assert.deepEqual(east.lanes.map((v) => +v.toFixed(2)), [1.8]);
  assert.equal(+east.kerb.toFixed(2), 6);
  assert.equal(+east.park.toFixed(2), 4.8);
  assert.equal(+east.div.toFixed(2), 0);
  assert.deepEqual(west.lanes.map((v) => +v.toFixed(2)), [1.8]);
  // Asked from a point off the street's line, the same lane, as metres right of that point.
  const off = nav.sectionAt(50, 1, 1, 0);
  assert.equal(+off.lanes[0].toFixed(2), 0.8);
});

test("a lane sits between the lines as painted: a centre line laid off the layout moves it", () => {
  const nav = new DrawnNav(raw({ lines: [{ kind: "marking:centre", xz: [5, -0.6, 195, -0.6] }, { kind: "marking:centre", xz: [5, -0.4, 195, -0.4] }] }));
  const east = nav.sectionAt(50, 0, 1, 0);
  assert.equal(+east.lanes[0].toFixed(2), 1.3);
  assert.equal(east.src, "paint");
  // (A cross street's line, square to this one, is not one of its lines.)
  const cross = new DrawnNav(raw({ lines: [{ kind: "marking:centre", xz: [50, -10, 50, 10] }] }));
  assert.equal(+cross.sectionAt(50, 0, 1, 0).lanes[0].toFixed(2), 1.8);
});

test("a multi-lane one-way's lanes are spread over its travel span, kerb lane first", () => {
  const nav = new DrawnNav(raw({ ways: [{ id: 2, pts: [[0, 0], [100, 0]], profile: { oneway: true, total: 3, forward: 3, backward: 0, road: 12, left: 4.8, right: -4.8 }, oneway: 1 }], lines: [] }));
  const east = nav.sectionAt(50, 0, 1, 0);
  assert.deepEqual(east.lanes.map((v) => +v.toFixed(2)), [3.2, 0, -3.2]);
  // (Against a one-way's traffic its lanes are not given: the carriageway's split is.)
  const west = nav.sectionAt(50, 0, -1, 0, { lanes: 1, twoWay: false });
  assert.equal(west.src, "carriageway");
});

test("a bike lane as laid is the bike's line, and the cars' lanes keep off it", () => {
  const nav = new DrawnNav(raw({ ways: [{ id: 3, pts: [[0, 0], [100, 0]], profile: { ...PROFILE, left: 6, right: -6 }, oneway: 0 }],
    bikeBands: [{ x: 50, z: 4.6, ux: 1, uz: 0, along: 4, across: 0.7 }] }));
  const east = nav.sectionAt(50, 0, 1, 0);
  assert.equal(+east.bike.toFixed(2), 4.6);
  // (The lane spread between the middle and the bike lane's inner line: 0 to 3.75.)
  assert.equal(+east.lanes[0].toFixed(1), 1.9);
  assert.equal(nav.sectionAt(50, 0, -1, 0).bike, null);
});

test("the carriageway as drawn is split by the lanes where the paint has no layout", () => {
  const nav = new DrawnNav(raw({ ways: [], lines: [] }));
  const east = nav.sectionAt(50, 0, 1, 0, { lanes: 1, twoWay: true });
  assert.equal(east.src, "carriageway");
  assert.ok(Math.abs(east.kerb - 5.75) < 0.3 && Math.abs(east.lanes[0] - 2.9) < 0.3, JSON.stringify(east));
  // Not built (roadAt null): nothing.
  assert.equal(new DrawnNav(raw({ ways: [], roadAt: () => null })).sectionAt(50, 0, 1, 0), null);
});

test("stop bars and crossings as drawn say where a car stops; the walk drawn where a walker goes", () => {
  const nav = new DrawnNav(raw({ bars: [{ x: 88, z: 3, ax: 88, az: 0.2, bx: 88, bz: 5.8 }], crossings: [{ x: 120, z: 0, ux: 0, uz: 1, length: 12, width: 3 }] }));
  assert.equal(nav.stopBefore(100, 0, 1, 0, 6), 12);
  // (Westbound into the node at 100 the bar is on the far side: the crossing at 120, before it, is
  // where it stops -- its near edge; into the node at 80 nothing is drawn before it.)
  assert.equal(nav.stopBefore(100, 0, -1, 0, 6), 21.5);
  assert.equal(nav.stopBefore(80, 0, 1, 0, 6), null);
  assert.equal(nav.walkLine({ x: 0, z: 0, ux: 1, uz: 0, len: 100, side: 1 }), 7.5);
  assert.equal(nav.walkLine({ x: 0, z: 0, ux: 1, uz: 0, len: 100, side: -1 }), 7.5);
  // A walk's crossing over a street, two metres off the crossing drawn: put on it.
  const sh = nav.crossingShift([118, -7], [118, 7]);
  assert.deepEqual(sh.map((v) => +v.toFixed(2)), [2, 0]);
  assert.ok(DRAWN_NAV.bar_gap_m > 0);
});

test("the sim's lane functions answer from the drawn map, and the kill switch restores them", () => {
  const streets = new Streets([{ kind: "street", id: 1, pts: [[0, 0], [100, 0], [200, 0]], lanes: 2, name: "Test St", oneway: 0, road_m: 12, parking_sides: [1, -1] }]);
  const route = streets.route(streets.nearest(0, 0, "drive"), streets.nearest(200, 0, "drive"), "drive");
  assert.ok(route && route.pts.length >= 2);
  const half = route.halves[0], cls = route.classes[0], park = route.parks[0];
  const before = laneOffset(half, cls, park, 0, route, 0);
  try {
    setDrawnNav(new DrawnNav(raw()));
    assert.ok(drawnSeg(route, 0));
    assert.equal(+laneOffset(half, cls, park, 0, route, 0).toFixed(2), 1.8);
    assert.equal(laneCount(route, 0), 1);
    assert.equal(+DRIVE_LANE(half, cls, park, 0, route).toFixed(2), 1.8);
    assert.equal(+PARK_LANE(half, cls, park, 0, route).toFixed(2), 4.8);
    // (A bike with no bike lane: the kerb's side of the kerb lane, short of the parked cars.)
    assert.equal(+BIKE_LANE(half, cls, park, 0, route).toFixed(2), 2.85);
    // The bus in its lane, and in to the kerb drawn at a stop.
    assert.equal(+busSide(0)(half, cls, park, 0, route).toFixed(2), 1.8);
    assert.equal(+busSide(1)(half, cls, park, 0, route).toFixed(2), 4.55);
    const at = alongRoute(route, 50, DRIVE_LANE);
    assert.equal(+at.z.toFixed(2), 1.8);
    globalThis.__kerbsideDrawnNav1218 = false;
    assert.equal(drawnSeg(route, 0), null);
    assert.equal(laneOffset(half, cls, park, 0, route, 0), before);
  } finally { delete globalThis.__kerbsideDrawnNav1218; setDrawnNav(null); }
});

test("a walk over a street at a corner goes over on the crossing drawn there", () => {
  // A cross street north-south at x 100; the walk east along the south side crosses it.
  const ways = [{ kind: "street", id: 1, pts: [[0, 0], [100, 0], [200, 0]], lanes: 2, road_m: 12, oneway: 0 },
    { kind: "street", id: 5, pts: [[100, -100], [100, 0], [100, 100]], lanes: 2, road_m: 12, oneway: 0 }];
  const streets = new Streets(ways);
  const walk = streets.route(streets.nearest(20, 0, "walk"), streets.nearest(180, 0, "walk"), "walk");
  const plain = pavementRoute(streets, walk, { side: 1 });
  assert.ok(plain.crossings.length >= 1);
  try {
    setDrawnNav(new DrawnNav(raw({ ways: [], crossings: [{ x: 100, z: 10.5, ux: 1, uz: 0, length: 12, width: 3 }] })));
    const drawn = pavementRoute(streets, walk, { side: 1 });
    const c = drawn.crossings[0], mid = alongRoute(drawn, (c.s0 + c.s1) / 2);
    assert.ok(Math.abs(mid.z - 10.5) < 0.05, `crossing walked at z ${mid.z}`);
    // (To it and from it by the corners, along the pavement's line: the corners are still walked.)
    const corner = plain.pts.find((p) => Math.abs(p[0] - 100) > 3 && Math.abs(p[0] - 100) < 12 && p[1] > 0);
    assert.ok(drawn.pts.some((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1]) < 0.05), "the corner is kept");
  } finally { setDrawnNav(null); }
});

test("a car follows its lane where the paint bends along the stretch, and comes back to it", () => {
  // The middle line laid a metre north for thirty metres (round an island on its left), then back.
  const bent = { kind: "marking:centre", xz: [5, 0, 58, 0, 62, -1, 88, -1, 92, 0, 195, 0] };
  const streets = new Streets([{ kind: "street", id: 1, pts: [[0, 0], [100, 0], [200, 0]], lanes: 2, name: "Test St", oneway: 0, road_m: 12, parking_sides: [1, -1] }]);
  const route = streets.route(streets.nearest(0, 0, "drive"), streets.nearest(200, 0, "drive"), "drive");
  try {
    setDrawnNav(new DrawnNav(raw({ lines: [bent] })));
    const seg = drawnSeg(route, 0);
    assert.ok(seg.bends, "the stretch knows its lane bends");
    assert.ok(Math.abs(alongRoute(route, 25, DRIVE_LANE).z - 1.8) < 0.05);
    assert.ok(Math.abs(alongRoute(route, 75, DRIVE_LANE).z - 0.8) < 0.1, `at 75: ${alongRoute(route, 75, DRIVE_LANE).z}`);
    // (Faded out at the segment's end, where the corner takes over.)
    assert.ok(Math.abs(alongRoute(route, 99.9, DRIVE_LANE).z - 1.8) < 0.05);
  } finally { setDrawnNav(null); }
});

test("nothing is read off a carriageway the street's line is not on", () => {
  const nav = new DrawnNav(raw({ ways: [], lines: [] }));
  // (Its line in the walk, eight metres south of the middle: the road found would be another's.)
  assert.equal(nav.sectionAt(50, 8, 1, 0, { lanes: 1, twoWay: true }), null);
  // And a layout whose lanes would lie off the carriageway drawn is not used.
  const narrow = new DrawnNav(raw({ roadAt: (x, z) => Math.abs(z) < 1.5 }));
  assert.notEqual(narrow.sectionAt(50, 0, 1, 0)?.src, "profile");
});

test("the drawn streets' stretches are read ahead, a slice at a time, and kept by stretch", () => {
  const streets = new Streets([{ kind: "street", id: 1, pts: [[0, 0], [100, 0], [200, 0]], lanes: 2, name: "Test St", oneway: 0, road_m: 12 },
    { kind: "street", id: 9, pts: [[0, 500], [100, 500]], lanes: 2, name: "Not Drawn St", oneway: 0, road_m: 12 }]);
  const nav = new DrawnNav(raw());
  const step = nav.warm(streets, 50);
  let guard = 0;
  while (!step() && guard++ < 100);
  // (Both ways of the drawn street's two pieces; none of the street not drawn.)
  assert.equal(nav.stats.warm.edges, 4);
  assert.equal(nav.stats.warm.done, 4);
  const seg = nav.segment(0, 0, 100, 0, { lanes: 3, twoWay: true });
  assert.equal(+seg.lanes[0].toFixed(2), 1.8);
  assert.equal(nav.stats.segments, 4);
  // Nothing found is asked again after a while, not kept for good.
  const gone = new DrawnNav(raw({ ways: [], roadAt: () => null }));
  assert.equal(gone.segment(0, 0, 100, 0, null, 1000), null);
  assert.equal(gone.segment(0, 0, 100, 0, null, 2000), null);
  assert.equal(gone.stats.segments, 1);
  gone.segment(0, 0, 100, 0, null, 1000 + DRAWN_NAV.retry_ms + 1);
  assert.equal(gone.stats.segments, 2);
});

test("a dogleg of a few metres is driven in the lane of the street come off, not the link's own", () => {
  // East along y 0, a 5 m jog south at x 100, then east again along z 5.
  const streets = new Streets([{ kind: "street", id: 1, pts: [[0, 0], [100, 0]], lanes: 2, name: "A St", oneway: 0, road_m: 12 },
    { kind: "street", id: 2, pts: [[100, 0], [100, 5]], lanes: 2, name: "", oneway: 0, road_m: 12 },
    { kind: "street", id: 3, pts: [[100, 5], [200, 5]], lanes: 2, name: "A St", oneway: 0, road_m: 12 }]);
  const route = streets.route(streets.nearest(0, 0, "drive"), streets.nearest(200, 5, "drive"), "drive");
  const link = route.s.findIndex((v, k) => k + 1 < route.s.length && route.s[k + 1] - v < 6);
  assert.ok(link > 0, "the route has the 5 m link");
  try {
    setDrawnNav(new DrawnNav(raw({ ways: [{ id: 1, pts: [[0, 0], [100, 0]], profile: PROFILE, oneway: 0 }, { id: 2, pts: [[100, -20], [100, 25]], profile: { ...PROFILE, left: 1, right: -1, road: 4 }, oneway: 0 }, { id: 3, pts: [[100, 5], [200, 5]], profile: PROFILE, oneway: 0 }],
      roadAt: () => true })));
    assert.deepEqual(drawnSeg(route, link).lanes, drawnSeg(route, link - 1).lanes);
  } finally { setDrawnNav(null); }
});

test("two lanes are never nearer than a car and its room: lines that would squeeze them are not followed", () => {
  // Two lanes each way on a 16 m street (no parking): eastbound lanes at 5.7 and 2.1 right of the
  // middle. A stray line at 1.4 pushes the inner one out to 3.2, 2.2 m from the kerb lane.
  const P2 = { oneway: false, total: 4, forward: 2, backward: 2, opposing: true, road: 16, left: 7.2, right: -7.2 };
  const nav = new DrawnNav(raw({ ways: [{ id: 1, pts: [[0, 0], [200, 0]], profile: P2, oneway: 0 }], roadAt: (x, z) => Math.abs(z) < 8,
    lines: [{ kind: "marking:lane", xz: [5, 1.4, 195, 1.4] }] }));
  const east = nav.sectionAt(50, 0, 1, 0);
  assert.equal(east.lanes.length, 2);
  assert.ok(east.lanes[0] - east.lanes[1] >= DRAWN_NAV.lane_gap_m, `lanes ${east.lanes}`);
});

test("a jog of a few metres between two corners is driven in single file, never folding back", () => {
  // East along z 0 (two lanes each way), a 5 m jog south at x 100, east again along z 5.
  const P2 = { oneway: false, total: 4, forward: 2, backward: 2, opposing: true, road: 14, left: 6.4, right: -6.4 };
  const streets = new Streets([{ kind: "street", id: 1, pts: [[0, 0], [100, 0]], lanes: 4, name: "A St", oneway: 0, road_m: 14 },
    { kind: "street", id: 2, pts: [[100, 0], [100, 5]], lanes: 4, name: "", oneway: 0, road_m: 14 },
    { kind: "street", id: 3, pts: [[100, 5], [200, 5]], lanes: 4, name: "A St", oneway: 0, road_m: 14 }]);
  const route = streets.route(streets.nearest(0, 0, "drive"), streets.nearest(200, 5, "drive"), "drive");
  const link = route.s.findIndex((v, k) => k + 1 < route.s.length && route.s[k + 1] - v < 6);
  try {
    setDrawnNav(new DrawnNav(raw({ ways: [{ id: 1, pts: [[0, 0], [100, 0]], profile: P2, oneway: 0 }, { id: 3, pts: [[100, 5], [200, 5]], profile: P2, oneway: 0 }], roadAt: () => true })));
    assert.equal(drawnSeg(route, link - 1).lanes.length, 2);
    assert.equal(laneCount(route, link), 1);
    // (The kerb lane, 4.8 m out, held to half the 5 m link less 0.3 m: no fold round the corners.)
    assert.ok(drawnSeg(route, link - 1).lanes[0] > 4);
    assert.equal(+drawnSeg(route, link).lanes[0].toFixed(2), 2.2);
    let back = 0, prev = null;
    for (let d = route.s[link] - 6; d <= route.s[link + 1] + 6; d += 0.25) {
      const p = alongRoute(route, d, DRIVE_LANE);
      if (prev && (p.x - prev.x) * -Math.sin(p.yaw) + (p.z - prev.z) * -Math.cos(p.yaw) < -0.01) back += 1;
      prev = p;
    }
    assert.equal(back, 0, "the path through the jog never goes backwards");
  } finally { setDrawnNav(null); }
});

test("walkers spread over the walk as laid, not over the planting strip between it and the kerb", async () => {
  const { City } = await import("../docs/city/fleet.mjs");
  // The kerb at 6 m, a 1.5 m planting strip, then a walk 3 m wide (7.5 to 10.5 m out).
  const nav = new DrawnNav(raw({ walkAt: (x, z) => Math.abs(z) >= 7.5 && Math.abs(z) <= 10.5 }));
  const band = nav.walkBand({ x: 20, z: 0, ux: 1, uz: 0, len: 60, side: 1 }, 6);
  assert.ok(Math.abs(band.a - 7.5) < 0.3 && Math.abs(band.b - 10.5) < 0.3, JSON.stringify(band));
  assert.ok(band.mid > 7.5 && band.mid < 10.5);
  assert.equal(typeof City.prototype.walkBandOf, "function");
});

test("a lane as drawn keeps clear of the cars parked along its kerb", () => {
  // A 9 m residential street, parked both sides: the paint's lane middle 2.2 m out, the kerb 4.5 m.
  const seg = { lanes: [2.2], kerb: 4.5, park: 3.4, div: 0 };
  assert.equal(+drawnLane(seg, 0, "residential", null).toFixed(2), 1.2);
  // (Not where nobody parks; nor where the lane is already clear.)
  assert.equal(drawnLane({ ...seg, park: null }, 0, "arterial", false), 2.2);
  assert.equal(drawnLane({ lanes: [1.8], kerb: 6, park: 4.8, div: 0 }, 0, "residential", null), 1.8);
  // (Two lanes moved in together, the inner one never over the middle, nor nearer the other than 2.5 m.)
  const two = { lanes: [4.6, 2.0], kerb: 6.5, park: 5.4, div: 0 };
  assert.deepEqual([0, 1].map((k) => +drawnLane(two, k, "arterial", true).toFixed(2)), [3.65, 1.15]);
});

test("two cars from opposite ways, neither turning across the other, go through side by side, not in turns", () => {
  // The lanes drawn on a narrow street, 1.4 m off its middle: 2.8 m apart, under CLEAR_M.
  const n = { x: 0, z: 0 }, E = [1, 0], W = [-1, 0], S = [0, 1], N = [0, -1];
  const way = (inU, outU, k = 1.4) => ({ inU, outU, path: junctionPath(n, inU, outU, k, k, 6.5) });
  assert.equal(crosses(way(E, E), way(W, W)), false, "straight on, both ways");
  assert.equal(crosses(way(E, E), way(W, N)), false, "straight on, and a right turn from the other side");
  assert.equal(crosses(way(E, N), way(W, W)), true, "a left turn across the way coming");
  assert.equal(crosses(way(E, W), way(W, W)), true, "a U turn");
  assert.equal(crosses(way(E, E), way(S, S)), true, "across each other");
  assert.equal(crosses(way(E, E, 0.9), way(W, W, 0.9)), true, "bodies that would touch still meet");
  // Two at an all-way stop on a 9.4 m street parked both sides, at it together: both go on at once.
  const run = () => {
    const streets = new Streets([["ew", [[-150, 0], [0, 0], [150, 0]]], ["ns", [[0, -150], [0, 0], [0, 150]]]].map(([id, pts]) => ({ kind: "street", id, pts, lanes: 2, oneway: 0, road_m: 9.4, parking_sides: [1, -1] })));
    const D = new Drivers(streets), at = (x, z) => streets.nearest(x, z, "drive");
    const cars = [[-150, 150], [150, -150]].map(([a, b], k) => {
      const route = streets.route(at(a, 0), at(b, 0), "drive");
      return { id: `c${k}`, key: `c${k}:1`, route, limit: 11, cruise: 9, length: 4.6, width: 1.85, sched: (ts) => Math.min(route.length, 100 + ts * 9), unsched: (d) => (d - 100) / 9 };
    });
    const out = {};
    for (let t = 0; t < 25; t += 0.05) { D.step(0.05, t, cars, []); for (const c of cars) if (out[c.id] === undefined && D.stateOf(c.id).d > 160) out[c.id] = t; }
    assert.ok(out.c0 !== undefined && out.c1 !== undefined, "both through");
    return Math.abs(out.c0 - out.c1);
  };
  assert.ok(run() < 1, "through together");
  try {
    globalThis.__kerbsideOpposedPass1218 = false;
    assert.ok(run() > 2, "the kill switch: one waits for the other to clear the junction, as before");
  } finally { delete globalThis.__kerbsideOpposedPass1218; }
});
