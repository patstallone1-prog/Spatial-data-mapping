// Which way the traffic runs (docs/160-counterflow.md): a quarter of it at least against the main
// direction at every hour, by moving commuters there already were into flats that stood empty --
// nobody made for it, and the flats off the homes to let -- and work at night in bars, kitchens
// and hospitals keeping a few cars about till morning. On the real district.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { homeListings } from "../docs/city/market.mjs";
import { householdsFor } from "../docs/city/households.mjs";
import { tractAt } from "../docs/city/neighbourhoods.mjs";
import { against, tideOf, waysOf } from "../docs/city/tide.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity();
const T0 = Date.UTC(2026, 11, 17, 19, 0);
const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: join(mkdtempSync(join(tmpdir(), "kerbside-tide-")), "district.json") }), now: () => T0, transit: false });
const { city, roster } = live, t = city.timeAt(T0);
roster.staffing(t.day);
const movers = () => [...roster.commuters.values()].filter((p) => p.flat);

test("a drive's ways: into the district or out, and across it", () => {
  assert.deepEqual(waysOf({ x: 0, z: 0 }, { x: 100, z: 10 }, { gateFrom: true }), { edge: "in", across: "east", along: null });
  assert.deepEqual(waysOf({ x: 0, z: 0 }, { x: 10, z: -90 }, { gateTo: true }), { edge: "out", across: null, along: "north" });
  assert.equal(waysOf({ x: 0, z: 0 }, { x: 10, z: 0 }, { gateFrom: true, gateTo: true }).edge, null);
});

test("at every hour a quarter of the traffic or near it goes against the rest", () => {
  const all = [...roster.visitors.values(), ...roster.commuters.values(), ...roster.people.values()];
  const hours = tideOf(city, all, t, { toGame: t.toGame }), least = R.density.commuters.against_min;
  for (let h = 0; h < 24; h += 1) {
    // (From eight in the evening till six a fifth will do: the visitors go home, and of those left most are on their way home from work, or in to it.)
    // (Three hours together: one hour of the game's is three real minutes, and a few cars.)
    const run = [hours[(h + 23) % 24], hours[h], hours[(h + 1) % 24]];
    for (const [k, a] of Object.entries(against(run))) assert.ok(a.share >= (h >= 20 || h <= 5 ? 0.2 : least), `${h}:00 ${k}: ${(a.share * 100).toFixed(1)}% against ${a.main} (${a.n} drives)`);
    // (Enough of them to say so; at night, when the visitors have gone home -- rules.json made_by_hour -- fewer are.)
    assert.ok(hours[h].drives >= (h >= 22 || h < 6 ? 100 : 400), `${h}:00: ${hours[h].drives} drives`);
  }
});

test("the commuters themselves: none went against the rush before any had moved here", () => {
  const hours = tideOf(city, roster.commuters.values(), t, { toGame: t.toGame });
  const morning = against(hours.slice(7, 10)).edge, evening = against(hours.slice(17, 20)).edge;
  assert.ok(morning.share >= 0.25, `${(morning.share * 100).toFixed(0)}% against ${morning.main} in the morning`);
  assert.ok(evening.share >= 0.12, `${(evening.share * 100).toFixed(0)}% against ${evening.main} in the evening`);
});

test("nobody is made for it, each has a flat of their own that nobody lived in, and it is not to let", () => {
  assert.equal(roster.commuters.size, R.density.commuters.count);
  const all = movers(), flats = new Set(all.map((p) => p.flat));
  assert.ok(all.length > R.density.commuters.count * 0.4, `${all.length} moved`);
  assert.equal(flats.size, all.length, "a flat each");
  for (const p of all.slice(0, 200)) {
    const home = roster.places.get(p.home), [lon, lat] = roster.toLonLat(home.x, home.z);
    assert.ok(!householdsFor(R, home, { cap: Infinity, tract: tractAt(R, home.lon ?? lon, home.lat ?? lat) }).some((hh) => hh.unit === p.flat), `${p.flat} was lived in`);
  }
  // The week's homes to let, less the ones moved into.
  const moved = city.settleMovers(t), listed = homeListings(R, all.map((p) => roster.places.get(p.home)), { week: Math.floor(t.day / 7) });
  assert.ok([...moved.keys()].every((u) => flats.has(u) || movers().some((p) => p.flat === u)));
  assert.ok(listed.some((l) => moved.has(l.home)), "some of them were on the market");
  assert.ok(listed.filter((l) => !moved.has(l.home)).every((l) => !flats.has(l.home)));
});

test("bars, kitchens and wards at night: people on their way to and from work till morning", () => {
  const nights = [...roster.commuters.values()].filter((p) => p.pattern === "works" && city.planOf(p, t).drives.some((s) => { const h = t.toGame(s.t0) / 60; return h < 5 || h >= 22; }));
  assert.ok(nights.length >= 60, `${nights.length} drive to or from work here between ten and five`);
  const trades = new Set(nights.map((p) => p.trade).filter(Boolean));
  assert.ok(["bartender", "cook", "server"].some((x) => trades.has(x)), [...trades].join());
  // At work at midnight where their shift runs past it, the car at the kerb there; the same work tomorrow.
  const late = nights.filter((p) => { const x = city.planOf(p, t); return x.start === p.work; });
  assert.ok(late.length >= 20, `${late.length} at work at midnight`);
  const next = city.timeAt(T0 + live.CLOCK.cycle);
  for (const p of late.slice(0, 20)) assert.equal(city.planOf(p, next).segs.at(-1)?.place ?? p.work, city.planOf(p, t).segs.at(-1).place, p.id);
});

test("a home a player has is not given to anyone", () => {
  const p = [...roster.commuters.values()].find((x) => x.flat), had = p.flat;
  roster.moved.delete(had); p.flat = null; p.home = undefined;
  roster.homeTaken = (u) => u === had;
  assert.notEqual(roster.flatOf(p), had);
  roster.homeTaken = null;
});
