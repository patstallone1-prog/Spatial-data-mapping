// events.mjs: the weekend's events -- where, when, who goes (households together), where they
// are at the venue -- and the market's stalls.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cityTime, loadRules } from "../docs/city/core.mjs";
import { clockOf, fleetTime } from "../docs/city/clock.mjs";
import { Streets } from "../docs/city/people.mjs";
import { EVENT_WALK_SEEN_M, KEPT_STOPS, Roster, City } from "../docs/city/fleet.mjs";
import { ROW_M, WEEKEND_EVENTS, alongWay, eventVenues, eventsNear, goesTo, lonLatToXZ, spotAt, stallsOf, wayIn, wayLength } from "../docs/city/events.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const C = JSON.parse(readFileSync(new URL("../server/city/canon/marina.json", import.meta.url)));

test("the venues are put on the district's ground from their lon/lat", () => {
  const f = lonLatToXZ(C.places);
  const sw = C.places.find((p) => p.name === "Safeway");
  const at = f(sw.lon, sw.lat);
  assert.ok(Math.hypot(at.x - sw.x, at.z - sw.z) < 1, "the fit puts a place back where it is");
  const v = eventVenues(C.places);
  assert.equal(v.length, WEEKEND_EVENTS.length);
  assert.ok(v.every((q) => q.id.startsWith("event:") && q.event));
});

test("who goes: a household together, more of those it is for, fewer from further away; never on a weekday", () => {
  const v = eventVenues(C.places), home = { x: v[1].x + 300, z: v[1].z };
  const soccer = eventsNear(v, 6, home).find((e) => e.ev.id === "moscone-soccer");
  assert.ok(soccer);
  assert.equal(eventsNear(v, 3, home).length, 0);
  let withKids = 0, without = 0;
  for (let i = 0; i < 4000; i += 1) {
    if (goesTo(soccer.ev, { id: `k${i}`, members: [{ age: 40 }, { age: 8 }] }, 20000, 300)) withKids += 1;
    if (goesTo(soccer.ev, { id: `n${i}`, members: [{ age: 40 }, { age: 38 }] }, 20000, 300)) without += 1;
  }
  assert.ok(withKids > without * 8, `${withKids} families, ${without} without children`);
  const near = [0, 0];
  for (let i = 0; i < 4000; i += 1) { if (goesTo(soccer.ev, { id: `a${i}`, members: [{ age: 30 }] }, 1, 100)) near[0] += 1; if (goesTo(soccer.ev, { id: `a${i}`, members: [{ age: 30 }] }, 1, 1400)) near[1] += 1; }
  assert.ok(near[0] > near[1]);
  const g = goesTo(soccer.ev, { id: "k1", members: [{ age: 8 }] }, 20000, 300) || goesTo(soccer.ev, { id: "k2", members: [{ age: 8 }] }, 20000, 300) || goesTo(soccer.ev, { id: "k3", members: [{ age: 8 }] }, 20000, 300);
  assert.ok(g && g.at >= soccer.ev.from && g.at + g.stay <= soccer.ev.to);
});

test("at the venue: at a stall in an aisle (never in a stall), on the sideline, on the grass; household members a step apart", () => {
  const v = eventVenues(C.places), market = v.find((q) => q.event.layout === "market"), field = v.find((q) => q.event.layout === "field");
  const stalls = stallsOf(market);
  assert.ok(stalls.length > 20);
  for (let i = 0; i < 300; i += 1) {
    const s = spotAt(market, { seed: `p${i}`, group: `h${i}`, k: 0 }, 0, (i % 50) * 1.3);
    if (s.moving) continue;
    // Not inside any stall (each 3 m along its row by 2.4 deep).
    for (const st of stalls) {
      const dx = s.x - st.x, dz = s.z - st.z, fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
      const along = Math.abs(dx * fz - dz * fx), deep = Math.abs(dx * fx + dz * fz);
      assert.ok(!(along < 1.5 && deep < 1.2), "stood in a stall");
    }
  }
  // Walking from one aisle to another: round the end of the rows, never through a stall.
  let crossings = 0;
  for (let i = 0; i < 300; i += 1) for (let m = 0; m < 4; m += 0.05) {
    const w = spotAt(market, { seed: `w${i}`, group: `g${i}` }, 0, m);
    if (!w.moving) continue;
    crossings += 1;
    for (const st of stalls) {
      const dx = w.x - st.x, dz = w.z - st.z, fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
      assert.ok(!(Math.abs(dx * fz - dz * fx) < 1.5 && Math.abs(dx * fx + dz * fz) < 1.2), "walked through a stall");
    }
  }
  assert.ok(crossings > 100);
  // In from the street and out again the same: round the end of the rows (gates on every side).
  for (const [gx, gz] of [[0, 60], [0, -60], [60, 0], [-60, 0], [40, 40]]) {
    const gate = { x: market.x + gx, z: market.z + gz };
    for (let i = 0; i < 60; i += 1) {
      const way = wayIn(market, spotAt(market, { seed: `in${i}`, group: `gi${i}` }, 0, 0), gate), L = wayLength(way);
      for (let d = 0; d < L; d += 0.5) {
        const w = alongWay(way, d);
        for (const st of stalls) {
          const dx = w.x - st.x, dz = w.z - st.z, fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
          assert.ok(!(Math.abs(dx * fz - dz * fx) < 1.5 && Math.abs(dx * fx + dz * fz) < 1.2), "walked in through a stall");
        }
      }
    }
  }
  // Two of a household: near each other, not on the same spot.
  const a = spotAt(market, { seed: "x", group: "hh", k: 0 }, 0, 1), b = spotAt(market, { seed: "y", group: "hh", k: 1 }, 0, 1);
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(d > 0.4 && d < 2.5, `${d}`);
  // On the sideline, facing the field; a child on it, running.
  const side = spotAt(field, { seed: "m", group: "f", k: 0 }, 0, 1);
  assert.ok(Math.hypot(side.x - field.x, side.z - field.z) > field.event.r * 0.6);
  const toField = Math.atan2(-(field.x - side.x), -(field.z - side.z));
  assert.ok(Math.abs(Math.atan2(Math.sin(side.yaw - toField), Math.cos(side.yaw - toField))) < Math.PI / 2 + 0.2, "facing the field");
  assert.ok(ROW_M > 5);
});

test("on the Marina a Saturday has people at the events, households together; a weekday none", () => {
  const ro = new Roster(R, { seed: "marina" });
  ro.add(C.places.map((p) => ({ ...p, keys: new Set(p.keys) })));
  assert.ok(ro.venuesAt?.length >= 3);
  const fake = { R, roster: ro };
  for (const k of ["baseDay", "meetingToday", "meetingCandidates", "withMeetings"]) fake[k] = City.prototype[k].bind(fake);
  // (A day number of its own each: the plans are kept by day.)
  const count = (weekday, day) => {
    const by = new Map();
    let n = 0, k = 0;
    for (const p of ro.people.values()) {
      if (k++ > 3000) break;
      for (const a of fake.withMeetings(p, { day, weekday }, fake.baseDay(p, { day, weekday }))) {
        if (a.kind !== "event") continue;
        n += 1;
        const hh = ro.householdOf(p)?.id;
        if (!by.has(`${hh}:${a.event}`)) by.set(`${hh}:${a.event}`, new Set());
        by.get(`${hh}:${a.event}`).add(Math.round(a.start));
      }
    }
    return { n, by };
  };
  const sat = count(6, 20426);
  assert.ok(sat.n > 50, `${sat.n} at events on a Saturday`);
  // A household's members there arrive together (the same minute, or the one stayed for a meeting).
  const together = [...sat.by.values()].filter((s) => s.size === 1).length / Math.max(1, sat.by.size);
  assert.ok(together > 0.9, `${together}`);
  assert.equal(count(3, 20429).n, 0);
});

test("the people at an event are in the crowd's scan near its venue: it is out in the open, not indoors", () => {
  const venue = { id: "event:x", x: 500, z: 500, event: { ...WEEKEND_EVENTS[0], r: 38 }, outdoor: true, keys: new Set(["use:park"]) };
  const there = { kind: "stay", t0: 600, t1: 700, place: venue.id, act: { kind: "event", label: venue.event.label } };
  const p = { id: "npc:h1:0" }, roster = { people: new Map([[p.id, p]]), visitors: new Map(), commuters: new Map(), vehicles: new Map(), places: new Map([[venue.id, venue]]) };
  const city = Object.create(City.prototype);
  Object.assign(city, { R, roster, timeAt: (ms) => ({ ms, minute: 660, day: 20427, weekday: 0 }), harm: () => null, plans: new Map(), planOf: () => ({ segs: [there] }) });
  city.scanBegin(0, { x: 530, z: 480 }, 120);
  assert.equal(city.scanMore(Infinity, true).people.length, 1, "at the market, seen from beside it");
  city.scanBegin(0, { x: 900, z: 900 }, 120);
  assert.equal(city.scanMore(Infinity, true).people.length, 0, "not from across the district");
});

//: The Marina's people on the game's clock (clock.mjs fleetTime): ``city`` and the fleet time at
//: ``hour`` on the first ``weekday`` after the clock's start.
function marinaOnClock(weekday, hour) {
  const CL = clockOf(R), fleetAt = (ms) => fleetTime(CL, ms, R.clock.zone);
  const ro = new Roster(R, { seed: "marina" });
  ro.add(C.places.map((p) => ({ ...p, keys: new Set(p.keys) })));
  // (Streets: a 100 m grid over the district, for where a walk is split.)
  const ways = [];
  for (let x = -3200; x <= 200; x += 100) ways.push({ kind: "street", pts: Array.from({ length: 17 }, (_, j) => [x, -1500 + j * 100]), lanes: 2, oneway: 0, id: `v${x}`, name: `V${x}` });
  for (let z = -1500; z <= 100; z += 100) ways.push({ kind: "street", pts: Array.from({ length: 35 }, (_, j) => [-3200 + j * 100, z]), lanes: 2, oneway: 0, id: `h${z}`, name: `H${z}` });
  const city = new City(R, ro, new Streets(ways), { seed: "marina", timeAt: fleetAt });
  let k = 3; while (cityTime(CL.sun(k).noon).weekday !== weekday) k += 1;
  return { ro, city, t: fleetAt(CL.real(CL.sun(k).noon + (hour - 12) * 3600_000)) };
}

test("on the game's clock a household at the market is there for it: not walked off to their next stop before it began", () => {
  // The day is planned in game minutes and walked in real ones: a walk on to the next stop is game
  // hours long, and leaving early for it took the whole of a market's few real minutes.
  const { ro, city, t } = marinaOnClock(0, 10);
  let planned = 0, kept = 0, there = 0, gap = 0, n = 0;
  for (const p of ro.people.values()) {
    if (n++ > 2500) break;
    if (!city.withMeetings(p, t, city.baseDay(p, t)).some((a) => a.kind === "event" && a.place === "event:fort-mason-market")) continue;
    planned += 1;
    const segs = city.planOf(p, t).segs, i = segs.findIndex((s) => s.act?.kind === "event");
    if (i < 0) continue;
    kept += 1;
    if (t.minute >= segs[i].t0 && t.minute < segs[i].t1) there += 1;
    // In at the gate as they get there: no time out of sight between the walk there and the stay.
    if (segs[i - 1]?.kind === "go" && segs[i].t0 - segs[i - 1].t1 > 0.01) gap += 1;
  }
  assert.ok(planned > 40 && kept / planned > 0.8, `${kept} of ${planned} who planned the market had it in their day`);
  assert.ok(there > 15, `${there} at the market at ten`);
  // (Nearly none: of the larger households now followed -- rules.json households.cap 8 -- a
  // seventh or eighth member who is driven there can be set down a quarter of an hour early and
  // is out of sight until the market opens. Known, docs/116; it was nobody with six followed.)
  assert.ok(gap <= Math.ceil(kept * 0.03), `${gap} of ${kept} out of sight between the way there and the market`);
});

test("on the game's clock the shopping, a meal and an evening out are stayed at, not walked to the door and away", () => {
  // (Before: walked to the shop's door, out of sight there two minutes, and straight on to the
  // next stop -- 1 errand in 100 was ever in the shop.)
  const { ro, city, t } = marinaOnClock(3, 12);
  const by = {}; let n = 0, gaps = 0;
  for (const p of ro.people.values()) {
    if (n++ > 1500) break;
    const sched = city.withMeetings(p, t, city.baseDay(p, t)), segs = city.planOf(p, t).segs;
    for (const a of sched) {
      if (!KEPT_STOPS.has(a.kind)) continue;
      const b = (by[a.kind] ||= { planned: 0, kept: 0 });
      b.planned += 1;
      const i = segs.findIndex((s) => s.act && s.act.kind === a.kind && Math.abs((s.act.gameStart ?? -9) - a.start) < 1e-6);
      if (i < 0) continue;
      b.kept += 1;
      // All of it, from when they get there.
      assert.ok(segs[i].t1 >= t.toFleet(a.end) - 1e-6, `${p.id} stays at ${a.kind} to its end`);
      if (segs[i - 1]?.kind === "go" && segs[i].t0 - segs[i - 1].t1 > 0.01) gaps += 1;
    }
  }
  for (const k of ["errand", "meal"]) assert.ok(by[k].kept / by[k].planned > 0.55, `${k}: ${by[k].kept} of ${by[k].planned}`);
  assert.ok(gaps / Math.max(1, by.errand.kept) < 0.05, `${gaps} out of sight between the walk and the stop`);
});

test("the way into a weekend event is walked in sight for its last stretch, and the way out for its first", () => {
  // Nobody comes out of the open air near you (close-lock.mjs): with the walks there unseen, those
  // arriving were never drawn while you were at the market, and those leaving stood at its gate.
  const { ro, city, t } = marinaOnClock(0, 10);
  const V = ro.places.get("event:fort-mason-market");
  let into = 0, out = 0, far = 0;
  for (const p of ro.people.values()) {
    for (const s of city.planOf(p, t).segs) {
      if (s.kind !== "go" || s.mode !== "walk") continue;
      if (s.to === V.id && !s.toXZ) {
        into += 1;
        assert.ok(!s.unseen, `${p.id} walks in in sight`);
        // (From down the street -- or from the bus stop, or a cab, beside it.)
        if (s.fromXZ) { const d = Math.hypot(s.fromXZ[0] - V.x, s.fromXZ[1] - V.z); assert.ok(d < EVENT_WALK_SEEN_M + 120, `from ${d.toFixed(0)} m out`); if (d > 120) far += 1; }
      }
      if (s.from === V.id && !s.fromXZ) { out += 1; assert.ok(!s.unseen, `${p.id} walks away in sight`); }
    }
  }
  assert.ok(into > 100 && out > 100 && far > into / 2, `${into} in (${far} from down the street), ${out} out`);
});

test("the Marina Green's afternoon is on its grass, not over the boulevard: a strip along the water, and nobody is sat where there is no seat", () => {
  const green = WEEKEND_EVENTS.find((e) => e.id === "marina-green"), venue = { x: -1775, z: -978, event: green };
  for (let i = 0; i < 400; i += 1) {
    const q = spotAt(venue, { seed: `p${i}`, group: `h${i >> 1}`, k: i % 2, sits: false }, 0, (i % 40) * 2.5);
    assert.ok(q.x > -1842 && q.x < -1708 && q.z > -996 && q.z < -960, `${q.x.toFixed(0)}, ${q.z.toFixed(0)}`);
    assert.ok(!q.gesture);
  }
  assert.ok(Array.from({ length: 50 }, (_, i) => spotAt(venue, { seed: `p${i}` }, 0, 0)).some((q) => q.gesture?.kind === "sit"), "on the page they do sit");
});
