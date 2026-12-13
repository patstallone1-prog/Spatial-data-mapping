// A cyclist's way (docs/city/people.mjs Streets.search "bike", docs/120): lawful as a car's, but
// weighed for a rider -- by the bike lanes, off the busy streets that have none -- and the
// residents' bicycles are routed by it (fleet.mjs legRoute).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BIKE_ROUTE, Streets } from "../docs/city/people.mjs";

// Two cross streets (x = 0 and x = 400) and three streets between them: an arterial with no bike
// lane (z = 0), a quiet street with a lane each way (z = ``lane_z``), and a one-way the wrong way.
const town = (lane_z = 100) => new Streets([
  { kind: "street", id: "west", name: "West", pts: [[0, -200], [0, 0], [0, lane_z]], road_m: 10, lanes: 2, highway: "residential" },
  { kind: "street", id: "east", name: "East", pts: [[400, -200], [400, 0], [400, lane_z]], road_m: 10, lanes: 2, highway: "residential" },
  { kind: "street", id: "main", name: "Main", pts: [[0, 0], [200, 0], [400, 0]], road_m: 20, lanes: 4, highway: "primary" },
  { kind: "street", id: "quiet", name: "Quiet", pts: [[0, lane_z], [200, lane_z], [400, lane_z]], road_m: 11, lanes: 2, highway: "residential", bike: { right: "lane", left: "lane" } },
  { kind: "street", id: "oneway", name: "One Way", pts: [[400, -200], [200, -200], [0, -200]], road_m: 9, lanes: 1, highway: "residential", oneway: 1, bike: { right: "track", left: null } },
]);
const onStreet = (route, z) => route.pts.filter((p) => Math.abs(p[1] - z) < 0.5).length;

test("a rider goes round by the bike lane where a driver takes the busy street", () => {
  const S = town(), a = S.nearest(0, 0, "drive"), b = S.nearest(400, 0, "drive");
  const car = S.route(a, b, "drive"), bike = S.route(a, b, "bike");
  assert.ok(car && bike);
  assert.ok(onStreet(car, 0) === car.pts.length, "the car straight along Main");
  assert.ok(bike.pts.some((p) => Math.abs(p[1] - 100) < 0.5 && p[0] > 50 && p[0] < 350), "the bicycle along Quiet's lane");
  assert.ok(bike.length > car.length && bike.length <= car.length * 2, "longer, but not twice as long");
  assert.ok(bike.bikes.filter(Boolean).length >= 2, "and its way says where the lane is (BIKE_LANE rides in it)");
  assert.equal(bike.mode ?? "drive", car.mode ?? "drive");
});

test("efficiency still counts: a lane far out of the way is not gone round by", () => {
  const S = town(700), a = S.nearest(0, 0, "drive"), b = S.nearest(400, 0, "drive");
  const bike = S.route(a, b, "bike");
  assert.ok(onStreet(bike, 0) === bike.pts.length, "along Main: the lane is 1.4 km out of the way");
  // ... and what "far" means is the weights: a busy block is worth BIKE_ROUTE.busy quiet ones.
  assert.ok(BIKE_ROUTE.busy > BIKE_ROUTE.wide && BIKE_ROUTE.wide > BIKE_ROUTE.quiet && BIKE_ROUTE.quiet > BIKE_ROUTE.lane && BIKE_ROUTE.lane > BIKE_ROUTE.track);
});

test("a rider keeps the law a driver keeps: a one-way is ridden one way", () => {
  const S = town(), a = S.nearest(0, -200, "drive"), b = S.nearest(400, -200, "drive");
  const bike = S.route(a, b, "bike");
  assert.ok(bike, "there is a lawful way");
  assert.ok(!bike.pts.some((p) => Math.abs(p[1] + 200) < 0.5 && p[0] > 50 && p[0] < 350), "not up One Way against its traffic, track or no track");
  // The other way it is the best street there is.
  const back = S.route(b, a, "bike");
  assert.ok(back.pts.some((p) => Math.abs(p[1] + 200) < 0.5 && p[0] > 50 && p[0] < 350));
});

test("the residents' bicycles are routed as riders, the cars as drivers", () => {
  const fleet = readFileSync(new URL("../docs/city/fleet.mjs", import.meta.url), "utf8");
  assert.match(fleet, /const mode = v\?\.bike \? "bike" : "drive";/);
  assert.match(fleet, /s\.search\(start, goal, mode, \{ from: behind \}\)\) \|\| s\.route\(start, goal, mode\)/);
});

test("a rider stays on a bicycle that has stopped at a light or in a queue", () => {
  // (They were on it only while it moved: at every stop the rider vanished and the bicycle stood
  // alone in the lane -- a parked one to the cars behind it. docs/120.)
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /const owner = b\.moving \|\| \(!b\.parked && b\.routeRef\) \? c\.roster\.people\.get\(b\.vehicle\.owner\) : null;/);
});
