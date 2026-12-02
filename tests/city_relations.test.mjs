// Who knows whom, and friends meeting (docs/city/relations.mjs, fleet.mjs City.meetingToday): every
// tie is the pair's own draw, so it reads the same from either side and the same in every browser
// and on the server; a meet-up is in both friends' days, at one place and hour, fitted only into
// time each would have spent at home, at a place open the whole time.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { attachBlocks } from "../docs/city/blocks.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { City, Roster } from "../docs/city/fleet.mjs";
import { attachNeighbourhoods } from "../docs/city/neighbourhoods.mjs";
import { attachRealHours } from "../docs/city/opening-hours.mjs";
import { freeAtHome, meetingOf, relationsFor, tieBetween, withMeeting } from "../docs/city/relations.mjs";
import { openSpells } from "../docs/city/routines.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const R = loadRules(json("../docs/city/rules.json"));
attachNeighbourhoods(R, json("../docs/city/neighbourhoods.json"));
attachBlocks(R, json("../docs/city/blocks.json"));
attachRealHours(R, json("../docs/city/opening-hours.json"));
const CANON = json("../server/city/canon/marina.json");
const ro = new Roster(R, { seed: "marina" });
ro.add(CANON.places.map((p) => ({ ...p, keys: new Set(p.keys) })));
// The City's day planning, without its streets.
const city = { R, roster: ro };
for (const k of ["baseDay", "meetingToday", "meetingCandidates", "withMeetings"]) city[k] = City.prototype[k].bind(city);
const people = [...ro.people.values()];

test("ties read the same from either side: a friend, a neighbour, a workmate know each other back", () => {
  let friends = 0, oneSided = 0, adults = 0;
  for (const p of people) {
    const r = relationsFor(ro, p);
    if (p.age >= 16) { adults += 1; friends += r.ties.filter((t) => t.kind === "friend").length; }
    for (const t of r.ties) {
      assert.notEqual(t.id, p.id);
      const q = ro.people.get(t.id);
      assert.ok(q, `${t.id} is someone`);
      if (t.kind === "family" || t.kind === "flatmate") assert.equal(q.home, p.home);
      if (t.kind === "coworker") assert.equal(q.work, p.work);
      if (t.kind === "friend" && !relationsFor(ro, q).ties.some((x) => x.id === p.id)) oneSided += 1;
    }
  }
  const mean = friends / adults;
  assert.ok(mean > 1.5 && mean < 4.5, `friends a grown-up ${mean}`);
  // (Only the shown cap -- six closest -- leaves a friendship named on one side.)
  assert.ok(oneSided < friends * 0.08, `${oneSided} of ${friends} one-sided`);
  const p = people.find((x) => relationsFor(ro, x).ties.some((t) => t.kind === "friend"));
  const q = ro.people.get(relationsFor(ro, p).ties.find((t) => t.kind === "friend").id);
  assert.equal(tieBetween(ro, p, q), "friend");
});

test("a pair's meeting is the pair's own: the same whichever way round", () => {
  const [a, b] = people.filter((p) => p.age >= 18).slice(0, 2);
  let some = 0;
  for (let day = 20400; day < 20460; day += 1) {
    const m = meetingOf(a, b, day, day % 7), n = meetingOf(b, a, day, day % 7);
    assert.deepEqual(m, n);
    if (m) { some += 1; assert.ok(m.end > m.start && m.start >= 7 * 60 && m.end <= 24 * 60, JSON.stringify(m)); }
  }
  assert.ok(some > 0 && some < 30, `${some} meetings in 60 days`);
});

test("free time at home is the time at home, and a meeting put in keeps the day in order", () => {
  const plan = [
    { kind: "home", start: 0, end: 480, place: "h" },
    { kind: "work", start: 510, end: 1050, place: "w" },
    { kind: "home", start: 1080, end: 1440, place: "h" },
  ];
  const free = freeAtHome(plan, "h", () => 20);
  assert.ok(free.every(([a, b]) => b > a));
  assert.ok(free.some(([a, b]) => a <= 1080 + 1 && b >= 1380), JSON.stringify(free));
  assert.ok(!free.some(([a, b]) => a < 1050 && b > 510), "never in working hours");
  const out = withMeeting(plan, { kind: "meal", start: 1140, end: 1230, place: "cafe" }, "h", 15, 15);
  for (let i = 1; i < out.length; i += 1) assert.ok(out[i].start >= out[i - 1].end - 0.01, JSON.stringify(out));
  assert.ok(out.some((a) => a.place === "cafe" && a.start === 1140));
  assert.equal(plan.length, 3, "the plan given is not changed");
});

for (const [day, weekday] of [[20424, 3], [20427, 6]]) test(`friends meet on ${weekday === 6 ? "a Saturday" : "a Wednesday"}: both days agree, in free time, somewhere open`, () => {
  const t = { day, weekday };
  let met = 0;
  for (const p of people) {
    const plan = city.withMeetings(p, t, city.baseDay(p, t));
    for (let i = 1; i < plan.length; i += 1) assert.ok(plan[i].start >= plan[i - 1].end - 0.01, `${p.id} overlaps`);
    const g = city.meetingToday(p, t);
    if (!g) continue;
    met += 1;
    const back = city.meetingToday(g.q, t);
    assert.ok(back && back.q === p && back.m.start === g.m.start && back.place === g.place, "the friend's day has it too");
    assert.equal(tieBetween(ro, p, g.q), "friend");
    // Fitted into the time they would have been at home.
    const walk = (a, b) => { const A = ro.places.get(a), B = ro.places.get(b); return A && B && a !== b ? Math.min(45, 3 + Math.ceil(Math.hypot(A.x - B.x, A.z - B.z) / ((p.pace || 1.3) * 60))) : 0; };
    assert.ok(freeAtHome(city.baseDay(p, t), p.home, walk).some(([a, b]) => g.m.start - g.mine >= a && g.m.end + g.mine <= b));
    assert.ok(plan.some((a) => a.with === g.q.id && a.start === g.m.start));
    // Somewhere open the whole time (or someone's home).
    if (!g.m.host) {
      const pl = ro.places.get(g.place), spells = openSpells(R, pl, { keys: g.m.keys }, weekday);
      assert.ok(!spells || spells.some(([a, b]) => a <= g.m.start && b >= g.m.end), `${g.place} open ${JSON.stringify(spells)} for ${g.m.start}-${g.m.end}`);
    }
  }
  assert.ok(met > 50 && met < people.length * 0.1, `${met} meeting`);
});
