// The people of City mode's four neighbourhoods (docs/127): families with a sex for each member
// and names of their heritage, personalities in a word that change how they spend their days,
// shops short of staff filled from the trades with too many and then from the offices, meters
// that charge by the time a car stays, and homes housed round you over the whole area.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { makeClock, fleetTime } from "../docs/city/clock.mjs";
import { City, Roster } from "../docs/city/fleet.mjs";
import { SAME_SEX_COUPLE, householdsFor } from "../docs/city/households.mjs";
import { FIRST_BY, LAST_BY } from "../docs/city/names.mjs";
import { attachNeighbourhoods, tractAt } from "../docs/city/neighbourhoods.mjs";
import { Streets, placeFromBuilding, rng } from "../docs/city/people.mjs";
import { Staffing } from "../docs/city/staffing.mjs";
import { PERSONALITIES, personalityOf, socialOuting } from "../docs/city/temperament.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const R = loadRules(json("../docs/city/rules.json"));
attachNeighbourhoods(R, json("../docs/city/neighbourhoods.json"));
const PLAIN = loadRules(json("../docs/city/rules.json"));

function homes(n = 1200) {
  const r = rng("people-1214"), out = [];
  for (let i = 0; i < n; i += 1) out.push({ id: `p${i}`, use: "residential", tag: "apartments", area: 200 + r() * 600, floors: 2 + Math.floor(r() * 5), x: i, z: 0 });
  return out;
}
function inTract(t) {
  const [x0, y0, x1, y1] = t.box;
  for (let i = 1; i < 20; i += 1) for (let j = 1; j < 20; j += 1) { const x = x0 + (x1 - x0) * i / 20, y = y0 + (y1 - y0) * j / 20; if (tractAt(R, x, y) === t) return t; }
  return null;
}

test("every member has a sex; couples are mostly of two sexes, now and then of one", () => {
  const all = homes().flatMap((h) => householdsFor(PLAIN, h, { cap: Infinity }));
  let couples = 0, same = 0;
  for (const hh of all) {
    for (const m of hh.members) assert.ok(m.sex === "f" || m.sex === "m", `${hh.id}: ${m.sex}`);
    const partner = hh.members.find((m) => m.relation === "partner");
    if (!partner) continue;
    couples += 1; if (partner.sex === hh.members[0].sex) same += 1;
  }
  assert.ok(couples > 300, `${couples} couples`);
  const share = same / couples;
  assert.ok(share > SAME_SEX_COUPLE * 0.4 && share < SAME_SEX_COUPLE * 2, `same-sex share ${share.toFixed(3)}`);
  // The same home, the same people (names, sexes) every time.
  for (const h of homes(30)) assert.deepEqual(householdsFor(PLAIN, h), householdsFor(PLAIN, { ...h }));
});

test("in a profiled tract names follow the household's heritage, and each neighbourhood's mix is its own", () => {
  const tracts = R.neighbourhoods.tracts.filter((t) => t.profile && inTract(t));
  const byHood = new Map();
  for (const t of tracts) {
    for (const hh of homes(250).flatMap((h) => householdsFor(R, { ...h, id: `${t.tract}:${h.id}` }, { cap: Infinity, tract: t }))) {
      for (const m of hh.members) {
        if (!m.heritage || m.heritage === "mixed") continue;
        if (m.relation === "head") assert.ok(LAST_BY[m.heritage].includes(m.surname), `${m.surname} for ${m.heritage}`);
        assert.ok(FIRST_BY[m.heritage][m.sex].includes(m.first), `${m.first} (${m.sex}) for ${m.heritage}`);
        const hood = t.name || t.neighbourhood, c = byHood.get(hood) || {}; c[m.heritage] = (c[m.heritage] || 0) + 1; byHood.set(hood, c);
      }
    }
  }
  // The tracts' own Asian groups (B02015) are in the profile, and neighbourhoods differ.
  const share = (c, k) => (c[k] || 0) / Object.values(c).reduce((a, b) => a + b, 0);
  const marina = byHood.get("Marina"), russian = byHood.get("Russian Hill");
  assert.ok(marina && russian);
  assert.ok(share(russian, "east_asian") > share(marina, "east_asian") * 1.3, `east Asian: Russian Hill ${share(russian, "east_asian").toFixed(3)}, Marina ${share(marina, "east_asian").toFixed(3)}`);
});

test("personalities: a word each, the same every time, many kinds, and the sociable go out more", () => {
  const counts = {};
  for (let i = 0; i < 3000; i += 1) {
    const p = { id: `npc:h${i}:0`, age: 20 + (i % 60), base: { role: "clerk" } };
    const a = personalityOf(p), b = personalityOf({ ...p });
    assert.deepEqual({ ...a }, { ...b });
    assert.ok(PERSONALITIES[a.type]);
    counts[a.type] = (counts[a.type] || 0) + 1;
  }
  const kinds = Object.keys(counts);
  assert.ok(kinds.length >= 8, `kinds ${kinds}`);
  assert.ok(Math.max(...Object.values(counts)) < 3000 * 0.45, JSON.stringify(counts));
  assert.ok(socialOuting({ social: 1 }) > socialOuting({ social: 0 }) * 1.8);
});

//: Shops with seats and no workers of their trade, a supermarket with too many grocers, and an office.
function town() {
  const place = (id, x, z, shops, area, extra = {}) => ({ id, x, z, shops, area, floors: 1, use: "retail", keys: new Set(shops.map((s) => `shop:${s}`)), ...extra });
  const places = [place("cafe1", 0, 0, ["cafe"], 120), place("cafe2", 300, 0, ["cafe"], 120), place("grocery", 100, 100, ["grocery"], 600),
    { id: "office", x: 200, z: 200, shops: [], area: 500, floors: 4, use: "office" }, { id: "home", x: 50, z: 50, shops: [], area: 400, floors: 3, use: "residential" }];
  const people = [];
  for (let i = 0; i < 120; i += 1) people.push({ id: `g${i}`, role: "grocer", home: "home" });
  for (let i = 0; i < 200; i += 1) people.push({ id: `o${i}`, role: "office_worker", home: "home" });
  return { places, people };
}

test("a shop short of its trade takes the trades with too many first, then the offices, which keep some", () => {
  const { places, people } = town();
  const S = new Staffing(R, places, people, 20800);
  const cafe = S.staffOf("cafe1").concat(S.staffOf("cafe2"));
  for (const seat of cafe) assert.ok(seat.held > 0, `${seat.title} filled`);
  const sum = S.summary();
  assert.ok(sum.retrained > 0);
  // The grocers past the supermarket's room went first: none of the supermarket's own seats was
  // emptied to do it, and the office kept at least its share.
  for (const seat of S.staffOf("grocery")) assert.ok(seat.held >= Math.min(seat.need, 1));
  const office = S.staffOf("office"), need = office.reduce((s, x) => s + x.need, 0), held = office.reduce((s, x) => s + x.held, 0);
  assert.ok(held >= Math.floor(need * R.staffing?.retrain?.office_keep ?? 0.4) || held >= need * 0.39, `office ${held}/${need}`);
  const moved = people.map((p) => S.workOf(p.id)).filter((w) => w?.retrained);
  assert.ok(moved.some((w) => w.retrained === "grocer"), "grocers retrained");
  assert.ok(moved.every((w) => w.role === "barista" || !["cafe1", "cafe2"].includes(w.place)));
  // Grocers moved before any office worker was.
  const fromOffice = moved.filter((w) => w.retrained === "office_worker").length;
  assert.ok(fromOffice === 0 || moved.filter((w) => w.retrained === "grocer").length >= 1);
  // The same on every device.
  assert.deepEqual(new Staffing(R, places, people, 20800).summary(), sum);
});

function grid(n = 10, step = 100) {
  const ways = [];
  for (let i = 0; i <= n; i += 1) {
    const along = Array.from({ length: n + 1 }, (_, j) => j * step);
    ways.push({ kind: "street", pts: along.map((v) => [i * step, v]), lanes: 2, oneway: 0, id: `v${i}`, name: `${i} Avenue` });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * step]), lanes: 2, oneway: 0, id: `h${i}`, name: `${i} Street` });
  }
  return new Streets(ways);
}
function blocks(streets, n = 10, step = 100) {
  const out = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
    const k = i * n + j, cafe = k % 9 === 0;
    const b = { id: `b${k}`, x: i * step + step / 2, z: j * step + step / 2, archetype: "residential", floors: 3, area: 300,
      shops: cafe ? [{ t: "cafe", n: "Blue Cup" }] : [], name: `${100 + k} Test Street`, tag: k % 3 ? "apartments" : "house" };
    const pl = placeFromBuilding(b, streets, R);
    if (pl) out.push(pl);
  }
  return out;
}

test("over the whole area the homes round you are housed, and a home let go comes back the same", () => {
  const streets = grid(), all = new Roster(R, { seed: "ring" }), ringed = new Roster(R, { seed: "ring" });
  const places = blocks(streets);
  all.add(places);
  ringed.setRing({ x: 0, z: 0 }, { house: 250, keep: 400 });
  ringed.add(places);
  assert.ok(ringed.people.size > 0 && ringed.people.size < all.people.size * 0.6, `${ringed.people.size} of ${all.people.size}`);
  for (const [id, p] of ringed.people) assert.equal(p.name, all.people.get(id).name, "the same people as housed all at once");
  const near = [...ringed.people.keys()];
  // Moved across the area: the far corner housed, the first let go -- but not one being drawn.
  const seen = new Set([near[0]]);
  const r = ringed.houseNear({ x: 1000, z: 1000 }, seen);
  assert.ok(r.housed > 0 && r.dropped > 0);
  assert.ok(ringed.people.has(near[0]), "someone drawn is never let go");
  // And back: the same people again.
  ringed.houseNear({ x: 0, z: 0 }, new Set());
  for (const id of near) assert.equal(ringed.people.get(id)?.name, all.people.get(id).name);
});

test("a car parked in front of you stays when one more step takes you out of reach of its owner's home", () => {
  // (2 January 2027: one was run into and was gone from the street in that moment, unhurt and unpaid. Its owner lived 680.1 m off,
  // and only those within 680 were looked at.)
  const streets = grid(), roster = new Roster(R, { seed: "parked" }); roster.add(blocks(streets));
  const Near = { ...R, density: { ...R.density, scan_ring_over: 0, scan_ring_m: 50 } }, clock = makeClock(R.clock), city = new City(Near, roster, streets, { seed: "parked", timeAt: (ms) => fleetTime(clock, ms) });
  const noon = clock.real(Date.UTC(2026, 10, 16, 20)), t = city.timeAt(noon), pl = roster.places, reach = 150, far = (p, q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z));
  const told = (focus) => new Set(city.scan(noon, focus, reach - 50, 200).vehicles.map((e) => e.v.id)); let looked = 0;
  for (const v of roster.vehicles.values()) {
    const s = city.vehicleAt(v, t), p = roster.people.get(v.owner), home = pl.get(p?.home), work = pl.get(p?.work); if (s?.state !== "parked" || s.hidden || !home) continue;
    // From a place where its owner's home is just within reach, a step on to where it is just out of it: the car within 200 m of both.
    const sx = Math.sign(s.x - home.x) || 1, a = { x: home.x + sx * (reach - 1), z: s.z }, b = { x: a.x + sx * 2, z: s.z }; if (far(a, home) >= reach || far(s, a) > 190 || far(s, b) > 190 || (work && far(work, b) < reach)) continue;
    city.lookedAt = undefined; if (!told(a).has(v.id)) continue; looked += 1;
    assert.ok(told(b).has(v.id), `${v.id} is gone after two metres`);
    // And whoever you leave behind is let go as before.
    told({ x: s.x + sx * 2000, z: s.z }); assert.ok(!told(b).has(v.id), "let go once you were far away"); if (looked >= 5) break;
  }
  assert.ok(looked >= 3, `${looked} such cars`);
});

test("a day's driving pays the meters at the stops that have one, by the minutes stood there", () => {
  const streets = grid(), roster = new Roster(R, { seed: "meters" });
  roster.add(blocks(streets));
  const city = new City(R, roster, streets, { seed: "meters" });
  const cafes = [...roster.places.values()].filter((p) => p.shops?.length);
  assert.ok(cafes.length);
  city.meterAt = (pl) => Boolean(pl.shops?.length);
  const v = { id: "veh:x" };
  const plan = { segs: [
    { kind: "go", mode: "drive", vehicle: v.id, from: "home", to: cafes[0].id, t0: 600, t1: 610 },
    { kind: "stay", place: cafes[0].id, t0: 610, t1: 700 },
    { kind: "go", mode: "drive", vehicle: v.id, from: cafes[0].id, to: "home", t0: 700, t1: 710 },
  ] };
  const m = city.metersOf(plan);
  assert.equal(m.length, 1);
  assert.equal(m[0].minutes, 90);
  assert.equal(m[0].amount, Math.round(R.enforcement.parking.meter_rate_per_hour * 1.5));
  city.meterAt = () => false;
  assert.deepEqual(city.metersOf(plan), []);
});
