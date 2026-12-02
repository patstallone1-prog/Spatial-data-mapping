// Who lives where (docs/city/neighbourhoods.mjs, docs/city/neighbourhoods.json) and how many really
// do (fleet.mjs occupancyOf, Roster.occupancy): each home's people are drawn by its census tract's
// profile, a building's ledger counts every lived-in flat whatever the simulation follows, and a
// followed resident stands for the real ones.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { HOME_CAP, Roster, occupancyOf } from "../docs/city/fleet.mjs";
import { HOUSEHOLD_RULES, householdStats, householdsFor } from "../docs/city/households.mjs";
import { attachNeighbourhoods, householdRulesFor, roleWeightsFor, tractAt } from "../docs/city/neighbourhoods.mjs";
import { looksOf } from "../docs/city/wardrobe.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const HOODS = json("../docs/city/neighbourhoods.json");
const R = loadRules(json("../docs/city/rules.json"));
attachNeighbourhoods(R, HOODS);
const PLAIN = loadRules(json("../docs/city/rules.json"));
const tract = (id) => R.neighbourhoods.tracts.find((t) => t.tract === id);
// A point inside a tract: the middle of its first ring's box, nudged until inside.
function inTract(t) {
  const [x0, y0, x1, y1] = t.box;
  for (let i = 1; i < 20; i += 1) for (let j = 1; j < 20; j += 1) { const x = x0 + (x1 - x0) * i / 20, y = y0 + (y1 - y0) * j / 20; if (tractAt(R, x, y) === t) return [x, y]; }
  throw new Error(`no point in ${t.tract}`);
}

test("the record: each tract's profile from the census, with its shares whole and its outline", () => {
  assert.equal(HOODS.schema, "kerbside.neighbourhoods/1");
  assert.match(HOODS.basis, /American Community Survey/);
  assert.ok(R.neighbourhoods.tracts.length >= 8);
  for (const t of R.neighbourhoods.tracts) {
    const P = t.profile;
    for (const k of ["size_share", "commute", "heritage", "ages"]) {
      const sum = Object.values(P[k]).reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1) < 0.02, `${t.tract} ${k} sums to ${sum}`);
    }
    assert.ok(P.occupancy > 0.5 && P.occupancy <= 1 && P.car_share > 0.3 && P.car_share <= 1, t.tract);
    const [x, y] = inTract(t);
    assert.equal(tractAt(R, x, y), t);
  }
  assert.equal(tractAt(R, -122.2, 37.9), null, "outside every tract");
  assert.equal(tractAt(PLAIN, -122.44, 37.80), null, "no record attached: none");
});

test("outside every tract the city's rules are used exactly as before", () => {
  const H = { ...HOUSEHOLD_RULES };
  assert.equal(householdRulesFor(R, H, null), H);
  const home = { id: "w1", floors: 4, area: 600, tag: "apartments" };
  assert.deepEqual(householdsFor(PLAIN, home, { cap: Infinity }), householdsFor(R, home, { cap: Infinity }));
});

test("a tract's households follow its own shares: more living alone where more do, more cars where more have them", () => {
  const H = { ...HOUSEHOLD_RULES };
  const alone = R.neighbourhoods.tracts.reduce((a, b) => (a.profile.size_share["1"] > b.profile.size_share["1"] ? a : b));
  const fam = R.neighbourhoods.tracts.reduce((a, b) => (a.profile.size_share["1"] < b.profile.size_share["1"] ? a : b));
  assert.ok(householdRulesFor(R, H, alone).size_share["1"] > householdRulesFor(R, H, fam).size_share["1"]);
  const blocks = Array.from({ length: 160 }, (_, i) => ({ id: `blk${i}`, floors: 4, area: 520, tag: "apartments" }));
  const share = (t) => { const s = householdStats(blocks.flatMap((b) => householdsFor(R, b, { cap: Infinity, tract: t }))); return s.by_size[1] / s.households; };
  assert.ok(share(alone) > share(fam) + 0.03, `${share(alone)} alone in ${alone.tract} against ${share(fam)} in ${fam.tract}`);
  const cars = R.neighbourhoods.tracts.reduce((a, b) => (a.profile.car_share > b.profile.car_share ? a : b));
  const few = R.neighbourhoods.tracts.reduce((a, b) => (a.profile.car_share < b.profile.car_share ? a : b));
  const carShare = (t) => { const all = blocks.flatMap((b) => householdsFor(R, b, { cap: Infinity, tract: t })); return all.filter((h) => h.cars > 0).length / all.length; };
  assert.ok(carShare(cars) > carShare(few), `${carShare(cars)} with cars in ${cars.tract} against ${carShare(few)} in ${few.tract}`);
});

test("a family shares a heritage; a partner now and then has another, and then their children are of both", () => {
  const t = tract("127");
  let families = 0, mixed = 0;
  for (let i = 0; i < 400; i += 1) for (const hh of householdsFor(R, { id: `fam${i}`, floors: 1, area: 160, tag: "house" }, { cap: Infinity, tract: t })) {
    const head = hh.members.find((m) => m.relation === "head"), partner = hh.members.find((m) => m.relation === "partner");
    for (const m of hh.members) assert.ok(m.heritage, "everyone in a profiled tract has one");
    if (hh.kind !== "family" || !partner) continue;
    families += 1;
    const kids = hh.members.filter((m) => m.relation === "child");
    if (partner.heritage === head.heritage) for (const k of kids) assert.equal(k.heritage, head.heritage);
    else { mixed += 1; for (const k of kids) assert.equal(k.heritage, "mixed"); }
  }
  assert.ok(families > 20 && mixed > 0 && mixed < families * 0.35, `${mixed} of ${families} families mixed`);
  // And the looks follow it.
  assert.equal(looksOf({ id: "x", heritage: "black" }).heritage, "black");
  assert.ok(looksOf({ id: "x" }).heritage, "anyone else: the city's shares");
});

test("the ledger counts every lived-in home; the followed are a few of the real ones", () => {
  const block = { id: "tall1", floors: 6, area: 1400, tag: "apartments", lon: NaN };
  const occ = occupancyOf(R, block);
  const kept = householdsFor(R, block, { cap: HOME_CAP });
  const all = householdsFor(R, block, { cap: Infinity });
  assert.ok(occ.residents > 20 && occ.residents === all.reduce((s, h) => s + h.size, 0));
  assert.ok(kept.reduce((s, h) => s + h.size, 0) <= HOME_CAP);
  const ids = new Set(all.map((h) => h.id));
  for (const h of kept) assert.ok(ids.has(h.id), "a followed household is one of the real ones");
  // A house is one home, whatever its size.
  assert.equal(occupancyOf(R, { id: "h1", floors: 2, area: 150, tag: "house" }).units, 1);
});

test("a roster's ledger, tracts and how many each followed resident stands for", () => {
  const t = tract("126.01"), [lon, lat] = inTract(t);
  const places = [
    { id: "big", x: 0, z: 0, lon, lat, use: "residential", floors: 5, area: 1800, tag: "apartments", keys: new Set(["use:residential"]), shops: [] },
    { id: "house", x: 30, z: 0, lon, lat, use: "residential", floors: 2, area: 140, tag: "house", keys: new Set(["use:residential"]), shops: [] },
    { id: "shop", x: 60, z: 0, lon, lat, use: "retail", floors: 1, area: 120, keys: new Set(["use:retail", "shop:cafe"]), shops: ["cafe"] },
  ];
  const ro = new Roster(R, { seed: "t" });
  ro.add(places);
  const big = ro.occupancy.get("big"), house = ro.occupancy.get("house");
  assert.equal(big.tract, "126.01"); assert.equal(big.neighbourhood, "Marina");
  assert.ok(big.residents > big.followed && big.stands > 2, JSON.stringify(big));
  assert.ok(house.stands >= 1 && house.stands < big.stands);
  const pop = ro.population();
  assert.equal(pop.homes, 2); assert.equal(pop.residents, big.residents + house.residents);
  assert.equal(pop.followed, [...ro.people.values()].length);
  for (const p of ro.people.values()) { assert.equal(p.tract, "126.01"); assert.ok(p.heritage); assert.ok(p.stands >= 1); }
  // Their walks are seen as often as those they stand for (rules.json density.represent).
  const REP = R.density.represent;
  assert.ok(REP.lo * REP.scale * R.density.walks_seen > 0 && REP.hi * REP.scale * R.density.walks_seen <= 1);
});

test("working from home and being out of work are as common as in the tract", () => {
  const t = tract("128.02"), base = Object.fromEntries(roleWeightsFor(PLAIN, null)), here = Object.fromEntries(roleWeightsFor(R, t));
  const P = t.profile, C = R.neighbourhoods.city;
  assert.equal(here.remote_worker.share > base.remote_worker.share, P.commute.home > C.commute.home);
  assert.equal(here.unemployed.share < base.unemployed.share, P.unemployment < C.unemployment);
  assert.equal(here.office_worker.share, base.office_worker.share);
});
