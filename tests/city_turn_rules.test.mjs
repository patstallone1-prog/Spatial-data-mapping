// The City's turn law (docs/128): tools/build_turn_rules.py's docs/city/turn-rules.json laid on the
// streets (Streets.applyTurnRules), bans by the hour, and turns on red by the Vehicle Code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { Streets, ruleInForce } from "../docs/city/people.mjs";

// A crossing: Main Street north-south, Cross Street east-west (x east, z south: north is -z).
const cross = ({ mainOneway = 0, crossOneway = 0 } = {}) => new Streets([
  { kind: "street", name: "Main Street", lanes: 2, oneway: mainOneway, pts: [[0, 200], [0, 100], [0, 0], [0, -100], [0, -200]] },
  { kind: "street", name: "Cross Street", lanes: 2, oneway: crossOneway, pts: [[-200, 0], [-100, 0], [0, 0], [100, 0], [200, 0]] },
]);
const id = (S, x, z) => S.nearest(x, z, "drive", 5);
const rules = (approach) => ({ junctions: [{ at: [0, 0], approaches: [approach] }] });
const project = (lon, lat) => [lon, lat];

test("a timed rule is in force only on its days and hours", () => {
  const w = { days: [0, 1, 2, 3, 4], from: "16:00", to: "18:00" };
  assert.equal(ruleInForce(null, 6, 3), true);
  assert.equal(ruleInForce(w, 2, 17), true);
  assert.equal(ruleInForce(w, 2, 15.9), false);
  assert.equal(ruleInForce(w, 5, 17), false, "not on Saturday");
  assert.equal(ruleInForce({ days: [4], from: "22:00", to: "06:00" }, 5, 2), true, "past midnight runs on");
});

test("a posted no-left ban is never planned; a timed one only in its hours", () => {
  const S = cross(), south = id(S, 0, 100), mid = id(S, 0, 0), west = id(S, -100, 0), north = id(S, 0, -100);
  const base = S.turnCost(south, mid, west);
  assert.ok(base < 100, "a left is an ordinary turn without the rule");
  const info = S.applyTurnRules(rules({ street: "Main Street", heading: 0, ban: [{ move: "left", when: null, source: "sfmta_sign:X", grade: "surveyed" }] }), project);
  assert.equal(info.unmatched, 0);
  assert.ok(S.turnCost(south, mid, west) >= 900, "banned");
  assert.ok(S.turnCost(south, mid, north) < 100, "straight on is not");
  // Coming the other way (heading south) the left is east, and nothing bans it.
  assert.ok(S.turnCost(north, mid, id(S, 100, 0)) < 100);
  const T = cross();
  T.applyTurnRules(rules({ street: "Main", heading: 5, ban: [{ move: "left", when: [{ days: [0, 1, 2, 3, 4], from: "16:00", to: "18:00" }] }] }), project);
  T.setRuleClock({ day: 2, hour: 12 });
  assert.ok(T.turnCost(id(T, 0, 100), id(T, 0, 0), id(T, -100, 0)) < 100, "midday: allowed");
  T.setRuleClock({ day: 2, hour: 17 });
  assert.ok(T.turnCost(id(T, 0, 100), id(T, 0, 0), id(T, -100, 0)) >= 900, "rush hour: banned");
  // ... and the route is planned again round it: from the south to the west, not by that left.
  const r = T.route(id(T, 0, 200), id(T, -200, 0), "drive");
  assert.ok(r && !r.ids.some((n, k) => k > 0 && r.ids[k - 1] === id(T, 0, 100) && n === id(T, 0, 0) && r.ids[k + 1] === id(T, -100, 0)), "the banned left is not in the route");
});

test("turns on red: right after a stop unless posted (CVC 21453(b)); left only one-way onto one-way (21453(c))", () => {
  const S = cross(), south = id(S, 0, 100), mid = id(S, 0, 0), east = id(S, 100, 0), west = id(S, -100, 0);
  assert.equal(S.redTurnOK(south, mid, "R", mid, east), true);
  assert.equal(S.redTurnOK(south, mid, "L", mid, west), false, "two-way streets: no left on red");
  S.applyTurnRules(rules({ street: "Main Street", heading: 0, red: { right: { allowed: false, when: null, grade: "surveyed" }, left: { allowed: false, grade: "law" } } }), project);
  assert.equal(S.redTurnOK(south, mid, "R", mid, east), false, "NO TURN ON RED posted");
  // Main one-way north (as drawn), Cross one-way west (against its drawing): a left from Main onto
  // Cross on red is lawful.
  const O = cross({ mainOneway: 1, crossOneway: -1 });
  assert.equal(O.redTurnOK(id(O, 0, 100), id(O, 0, 0), "L", id(O, 0, 0), id(O, -100, 0)), true);
});

test("the built rule file says where each rule came from", () => {
  const doc = JSON.parse(readFileSync(new URL("../docs/city/turn-rules.json", import.meta.url)));
  assert.equal(doc.schema, "kerbside.turn-rules/1");
  const grades = new Set();
  for (const J of doc.junctions) for (const A of J.approaches) {
    for (const b of A.ban || []) { assert.ok(["left", "right", "through", "u"].includes(b.move)); assert.ok(b.source); grades.add(b.grade); }
    if (A.red) for (const k of ["right", "left"]) { assert.equal(typeof A.red[k].allowed, "boolean"); assert.ok(A.red[k].source); }
  }
  assert.ok(grades.has("surveyed") && grades.has("mapped"));
  assert.ok(doc.counts.bans_surveyed > 0 && doc.law.right_on_red.code === "CVC 21453(b)");
});
