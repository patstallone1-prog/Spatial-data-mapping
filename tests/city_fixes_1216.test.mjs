// Docs/134: stand-ins, the all-way-stop order, the bike's line along a stretch, the stand-in's pay.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StandIns, STAND_IN, standInPerson, standInSpot, standInWalk } from "../docs/city/stand-in.mjs";
import { tieFirst, TRAFFIC } from "../docs/city/fleet.mjs";
import { BIKE_LANE, bikeStretch } from "../docs/city/people.mjs";
import { hourOf } from "../docs/city/enterprise.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)));
const shopPlace = { id: "p1", inside: { x: 0, z: 0, nx: 0, nz: -1, half: 3, depth: 8 } };

test("a stand-in is found at the counter when nobody of the shop's own is in", () => {
  const S = new StandIns();
  assert.equal(S.step(shopPlace, false, 0), null, "not out before a moment's look");
  const r = S.step(shopPlace, false, STAND_IN.gone_s + 0.1);
  assert.equal(r.phase, "at");
  assert.equal(r.u, 1);
});

test("the stand-in comes out of the back room after the last of the shop's own leaves, and goes back when one comes", () => {
  const S = new StandIns();
  let t = 0;
  for (; t < 10; t += 0.1) assert.equal(S.step(shopPlace, true, t), null, "not out while its own are in");
  // The shift ends.
  let r = null;
  for (; t < 10 + STAND_IN.gone_s + 0.15; t += 0.1) r = S.step(shopPlace, false, t);
  assert.equal(r.phase, "coming", "out of the back, walking");
  assert.ok(r.u < 0.2);
  const walk = standInWalk(shopPlace);
  assert.ok(walk > 1, `a walk to the counter (${walk.toFixed(2)} m)`);
  for (let k = 0; k < 80 && r.phase === "coming"; k += 1) { t += 0.1; r = S.step(shopPlace, false, t); }
  assert.equal(r.phase, "at");
  // The next shift comes in.
  r = S.step(shopPlace, true, (t += 0.1));
  assert.equal(r.phase, "going");
  for (let k = 0; k < 80 && r; k += 1) { t += 0.1; r = S.step(shopPlace, true, t); }
  assert.equal(r, null, "gone into the back");
  assert.equal(S.tally.came, 1);
  assert.equal(S.tally.went, 1);
});

test("the stand-in walks from the back to the counter inside the shop, facing out over it when there", () => {
  const back = standInSpot(shopPlace, 0, 1), counter = standInSpot(shopPlace, 1, 0);
  assert.equal(back.indoors, "p1");
  // The front is -z (nz -1 is the way out): the back room is deeper (more +z... along -n).
  assert.ok(Math.abs(counter.x) < 0.01, "at the middle of the counter");
  assert.ok(back.moving && !counter.moving);
  assert.equal(counter.activity, "behind the counter");
  const who = standInPerson(shopPlace);
  assert.equal(who.id, "standin:p1");
  assert.equal(who.work, "p1");
  assert.deepEqual(standInPerson(shopPlace), who, "always the same one for the same shop");
});

test("at an all-way stop two through their stops together: the one on the right goes first, then straight over turning", () => {
  // Going north (-z) and going west (-x): the one going west comes from the north-going one's right.
  const north = { inU: [0, -1], outU: [0, -1], id: "a" }, west = { inU: [-1, 0], outU: [-1, 0], id: "b" };
  assert.equal(tieFirst(west, north, "a"), true, "the one on the right first");
  assert.equal(tieFirst(north, west, "b"), false);
  // Opposite ways: straight on before a left turn.
  const south = { inU: [0, 1], outU: [0, 1], id: "c" }, northLeft = { inU: [0, -1], outU: [-1, 0], id: "d" };
  assert.equal(tieFirst(south, northLeft, "d"), true);
  assert.equal(tieFirst(northLeft, south, "c"), false);
  assert.ok(TRAFFIC.approach_m >= 50, "cars are seen half a block out");
});

test("a bike keeps one line along a stretch of one street, whatever each segment says of its parking", () => {
  const pts = [[0, 0], [0, -40], [0, -80], [0, -120], [40, -120]];
  const route = { pts, s: [0, 40, 80, 120, 160], halves: [5, 5, 5, 5], classes: ["tertiary", "tertiary", "tertiary", "tertiary"], parks: [true, false, true, false], bikes: [null, null, null, null] };
  const line = bikeStretch(route);
  assert.equal(line[0], line[1]);
  assert.equal(line[1], line[2]);
  const raw = { ...route, pts: undefined };
  assert.notEqual(BIKE_LANE(5, "tertiary", true, 0, raw), BIKE_LANE(5, "tertiary", false, 1, raw), "the segments' own lines differ");
  assert.equal(BIKE_LANE(5, "tertiary", false, 1, route), line[1], "the stretch's line is the one ridden");
  // A corner is a new stretch.
  assert.ok(Number.isFinite(line[3]));
});

test("a city shop with nobody on pays its stand-in and still serves", () => {
  const kind = Object.keys(R.stores.kinds).find((k) => R.stores.kinds[k].items?.length) || "convenience";
  const b = { id: "x", kind, status: "open", hours: [0, 24], week: null, prices: {}, stock: {}, reputation: R.business.reputation.start, rivals: 0, chain: [], staff: [], duties: R.business.duties };
  const t = { hour: 12, ms: Date.UTC(2026, 0, 6, 20), day: 5, weekday: 2, minute: 720 };
  const without = hourOf(R, b, t, { unlimited: true });
  const withIn = hourOf(R, b, t, { unlimited: true, standIn: true });
  assert.equal(Object.keys(without.wages).length, 0);
  if (withIn.open) {
    assert.ok(withIn.wages["stand-in"] > 0, "paid as one of its own");
    assert.equal(withIn.stand_in, true);
    assert.ok(withIn.served >= without.served);
  }
});
