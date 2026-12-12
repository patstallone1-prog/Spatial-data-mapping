// Turn boxes (docs/118): every corner surveyed against the kerbs as drawn; a turn no car can make
// is planned round (straight on, turn at the next block); trips out of a garage drive straight out
// to the street, not through the houses to the corner.
import test from "node:test";
import assert from "node:assert/strict";
import { Streets, TURN_BOX, routeTurnBox, setCarriageway, surveyTurns, turnBox } from "../docs/city/people.mjs";

// A grid: streets along x at z = 0 and z = 100, along z at x = 0 and x = 60, each 8 m wide.
const street = (id, pts) => ({ kind: "street", id, name: id, pts, road_m: 8, lanes: 2, highway: "residential" });
const ways = [street("south", [[-100, 0], [0, 0], [60, 0], [160, 0]]), street("north", [[-100, 100], [0, 100], [60, 100], [160, 100]]),
  street("west", [[0, -100], [0, 0], [0, 100], [0, 200]]), street("east", [[60, -100], [60, 0], [60, 100], [60, 200]])];
// Drawn: each street's carriageway, less four kerb bulbs cut into the corners of the junction at
// (0, 0) -- no car can turn there inside them; straight across is as before.
const bulb = (x, z) => [[7, 7], [-7, 7], [7, -7], [-7, -7]].some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 6.4);
const drawn = (x, z) => !bulb(x, z) && ((Math.abs(z) < 4 || Math.abs(z - 100) < 4) || (Math.abs(x) < 4 || Math.abs(x - 60) < 4));

test("every corner is surveyed into a box: its lanes, where the turn starts, its radius and speed", () => {
  const S = new Streets(ways);
  setCarriageway(drawn);
  let survey; do survey = surveyTurns(S, { ms: 50 }); while (!survey.done);
  assert.ok(survey.stats.corners >= 4 && survey.stats.turns >= 16, JSON.stringify(survey.stats));
  const n = (x, z) => S.nearest(x, z, "drive");
  const free = turnBox(S, n(-100, 100), n(0, 100), n(0, 200));
  assert.ok(free && free.clear && free.legs > 0 && free.radius > 2 && free.speed >= TURN_BOX.speed_min && free.speed <= TURN_BOX.speed_max, JSON.stringify(free));
  assert.ok(free.entry_m >= TURN_BOX.entry_min_m);
  const cut = survey.boxes.get(`${n(-100, 0)}>${n(0, 0)}>${n(0, 100)}`);
  assert.ok(cut && !cut.clear && cut.banned, JSON.stringify(cut));
  setCarriageway(null);
});

test("a turn no car can make is planned round: straight on, and the turn at the next block", () => {
  const S = new Streets(ways);
  setCarriageway(drawn);
  let survey; do survey = surveyTurns(S, { ms: 50 }); while (!survey.done);
  const n = (x, z) => S.nearest(x, z, "drive");
  const route = S.route(n(-100, 0), n(0, 100), "drive");
  assert.ok(route, "a way");
  for (let v = 1; v < route.pts.length - 1; v += 1) {
    const box = routeTurnBox(S, route, v);
    assert.ok(!box?.banned, `no banned turn on the way (at ${route.pts[v]})`);
  }
  assert.ok(route.pts.some(([x, z]) => x === 60 && z === 0), "on past the cut corner to the next block");
  setCarriageway(null);
});

test("out of a garage a car is driven straight out to the nearest street, not to the corner through the houses", async () => {
  const { City } = await import("../docs/city/fleet.mjs");
  const S = new Streets(ways);
  // The door 6 m off the south street, 30 m from either corner.
  const f = S.nearestDriveEdge(30, 6);
  assert.ok(f && Math.abs(f.x - 30) < 1e-6 && Math.abs(f.z) < 1e-6 && f.off < 6.01, JSON.stringify(f));
  const self = { streets: S }, garage = { garage: true, door: { x: 30, z: 6 } };
  // Going east: out at (30, 0), on to the corner at x = 60.
  const east = City.prototype.driveOut.call(self, { ...garage }, { x: 150, z: 0 }, "out");
  assert.ok(east && east.x === 30 && east.z === 0 && S.nodes[east.node].x === 60, JSON.stringify(east));
  // Going west: the corner at x = 0.
  const west = City.prototype.driveOut.call(self, { ...garage }, { x: -90, z: 0 }, "out");
  assert.equal(S.nodes[west.node].x, 0);
  // Nothing within reach: none (the corner node, as before).
  assert.equal(City.prototype.driveOut.call(self, { garage: true, door: { x: -60, z: 50 } }, { x: 0, z: 0 }, "out"), null);
});
