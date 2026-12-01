// Someone standing still in the roadway, not hurt, is walked to the nearest pavement after a few
// seconds (fleet.mjs City.offStreet, STREET_STILL), and eased back on to their way when their
// day moves them on; someone hurt is left where they are.
import test from "node:test";
import assert from "node:assert/strict";
import { City, STREET_STILL } from "../docs/city/fleet.mjs";

// The road is z < 0; the pavement is z >= 0.
const city = () => {
  const c = Object.create(City.prototype);
  c.kerbside = { onRoad: (x, z) => z < 0 };
  c.pavementBy = (x, z) => ({ x, z: 0.9 });
  return c;
};
const at = (c, p, ms, seg, x = 0, z = -3, extra = {}) => {
  const pos = { x, z, yaw: 0, moving: false, mode: "walk", ...extra };
  c.offStreet(p, pos, { ms }, seg);
  return pos;
};

test("still in the road for the wait: walked to the pavement and stood there", () => {
  const c = city(), p = { id: "a" }, seg = { kind: "go" };
  assert.equal(at(c, p, 0, seg).z, -3);
  assert.equal(at(c, p, STREET_STILL.wait_ms - 10, seg).z, -3, "not before the wait");
  at(c, p, STREET_STILL.wait_ms + 10, seg);
  const going = at(c, p, STREET_STILL.wait_ms + 900, seg);
  assert.ok(going.moving && going.z > -3 && going.z < 0.9, JSON.stringify(going));
  const there = at(c, p, STREET_STILL.wait_ms + 10000, seg);
  assert.ok(!there.moving && Math.abs(there.z - 0.9) < 1e-9);
  assert.equal(c.streetNudges, 1);
  // Their day moves on (a new part of it): eased back on to it, then theirs again.
  const next = { kind: "go" };
  const back = at(c, p, STREET_STILL.wait_ms + 10100, next, 5, -3, { moving: true });
  assert.ok(Math.abs(back.z - 0.9) < 0.05, "starts from where they stood");
  const later = at(c, p, STREET_STILL.wait_ms + 10100 + STREET_STILL.rejoin_ms + 10, next, 5, -3, { moving: true });
  assert.equal(later.z, -3);
});

test("someone walking, or on the pavement, is left alone", () => {
  const c = city(), seg = {};
  for (let ms = 0; ms < 10000; ms += 500) {
    assert.equal(at(c, { id: "w" }, ms, seg, ms / 1000, -3, { moving: true }).z, -3);
    assert.equal(at(c, { id: "s" }, ms, seg, 0, 2).z, 2);
  }
  assert.ok(!c.streetNudges);
  // And the hurt are never asked (personAt passes only those not down).
  const src = City.prototype.personAt.toString();
  assert.match(src, /!pos\.down\) this\.offStreet\(p, pos, t, seg\)/);
});

test("past the frame's allowance a new way on foot waits for a later frame, and one drawn stays put", () => {
  const c = Object.create(City.prototype);
  let calls = 0;
  c.placeOnFoot = function () { if (!this.mayPlan()) return null; calls += 1; return { x: calls, z: 5, mode: "walk", moving: true }; };
  c.offStreet = () => {}; c.keepOutside = () => false;
  const p = { id: "q" }, seg = {};
  assert.equal(c.personAt(p, { ms: 0 }, seg).x, 1, "no allowance set: no limit");
  c.budgetPlans(-1);   // spent
  assert.equal(c.mayPlan(), false);
  assert.equal(c.personAt(p, { ms: 100 }, seg).x, 1, "where they were drawn last");
  assert.equal(c.personAt({ id: "new" }, { ms: 100 }, seg), null, "a new one is not drawn yet");
  assert.equal(c.personAt(p, { ms: 5000 }, seg), null, "not held for long");
  c.budgetPlans(50);
  assert.equal(c.personAt(p, { ms: 5100 }, seg).x, 2);
});
