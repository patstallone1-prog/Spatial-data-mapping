"""Interchanges solved as a whole: decks on several levels clear each other, ramps meet their
parents exactly, no grade is steeper than the road allows, and a deck clears the street under it.

Run, not read: the page's own solveDeckLevels, on an interchange laid out like the Mission's
Hairball -- a freeway on layer 1, a connector over it on layer 2, and a flyover over both on
layer 3 -- and on the checks doc 34 asks of every interchange before it ships.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from test_street_infill import _extract, _page_js

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is needed to run the renderer's own code")


def _solve(body: str) -> dict:
    code = "\n".join([_extract("solveDeckLevels", _page_js()), body])
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-2000:]
    return json.loads(out.stdout)


HAIRBALL = """
const ground = () => 0;
// The freeway east-west, its ends on the street; a connector over it north-south, from the
// street up and back down; a flyover over both on the diagonal, its ends on the connector.
const decks = [
  { id: "freeway", pts: [[-300, 0], [300, 0]], layer: 1, highway: true, mainline: true, ends: ["W", "E"] },
  { id: "connector", pts: [[0, -260], [0, 260]], layer: 2, highway: true, mainline: false, ends: ["S", "N"] },
  { id: "flyover-a", pts: [[-280, -280], [0, 0]], layer: 3, highway: true, mainline: false, ends: ["SW", "mid"] },
  { id: "flyover-b", pts: [[0, 0], [280, 280]], layer: 3, highway: true, mainline: false, ends: ["mid", "NE"] },
];
const pins = new Map([["W", 0], ["E", 0], ["S", 0], ["N", 0], ["SW", 0], ["NE", 0]]);
const solved = solveDeckLevels(decks, { ground, pins });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
"""


def test_an_interchange_clears_every_level_and_keeps_every_grade() -> None:
    r = _solve(HAIRBALL + """
console.log(JSON.stringify({ report: solved.report,
  freeway: h("freeway", 0, 0), connector: h("connector", 0, 0), flyover: h("flyover-a", -0.01, -0.01),
  ends: [h("freeway", -300, 0), h("connector", 0, 260), h("flyover-a", -280, -280)],
  joint: [h("flyover-a", 0, 0), h("flyover-b", 0, 0)] }));
""")
    rep = r["report"]
    assert rep["crossings"] >= 3
    assert rep["minClearance"] >= 6.6 - 0.05            # every crossing a level apart
    assert rep["maxGradeOver"] <= 0.002                 # 6% on the freeway, 8% on ramps
    assert rep["endGap"] <= 1e-9                        # ramps meet their parents exactly
    # The levels stack in their order, and the ends stand on the street.
    assert 0 < r["freeway"] < r["connector"] - 6.5 < r["flyover"] - 13.1
    assert r["ends"] == [0, 0, 0]
    assert r["joint"][0] == pytest.approx(r["joint"][1], abs=1e-9)


def test_a_deck_clears_the_street_it_passes_over() -> None:
    r = _solve("""
const ground = () => 0;
const decks = [{ id: "bridge", pts: [[-150, 0], [150, 0]], layer: 1, highway: true, mainline: true, ends: ["a", "b"],
  controls: [{ x: 40, z: 0, target: 6.0 }] }];
const solved = solveDeckLevels(decks, { ground, pins: new Map([["a", 0], ["b", 0]]) });
console.log(JSON.stringify({ report: solved.report, at: solved.profiles.get("bridge")(40, 0) }));
""")
    assert r["report"]["streetControls"] == 1
    assert r["at"] >= 6.0 - 0.05 and r["report"]["minStreetMargin"] >= -0.05
    assert r["report"]["maxGradeOver"] <= 0.002


def test_a_short_ramp_held_far_apart_meets_both_ends_and_reports_the_grade() -> None:
    """docs/129: a 40 m deck between a street (0 m) and a deck held at 8 m. Held to 8% it stopped
    3.2 m short of one end, a step where it met its deck; it takes the grade it needs instead,
    and the report says by how much it is over."""
    r = _solve("""
const ground = () => 0;
const decks = [
  { id: "high", pts: [[0, 0], [200, 0]], layer: 2, highway: true, mainline: false, ends: ["J", "far"] },
  { id: "short", pts: [[-40, 0], [0, 0]], layer: 1, highway: true, mainline: false, ends: ["street", "J"] },
];
const pins = new Map([["street", 0], ["J", 8]]);
const solved = solveDeckLevels(decks, { ground, pins });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
console.log(JSON.stringify({ report: solved.report, joint: [h("short", 0, 0), h("high", 0, 0)], foot: h("short", -40, 0) }));
""")
    assert r["joint"][0] == pytest.approx(8, abs=1e-6) and r["joint"][1] == pytest.approx(8, abs=1e-6)
    assert r["foot"] == pytest.approx(0, abs=1e-6)
    assert r["report"]["endGap"] <= 1e-9
    assert 0.19 < r["report"]["maxGrade"] < 0.21            # 8 m in 40 m, said, not hidden
    assert r["report"]["maxGradeOver"] > 0.03


def test_a_short_deck_off_the_street_brings_the_decks_it_joins_down_to_its_grade() -> None:
    """docs/129: a 41 m layer-3 deck from a street (a ramp on fill, 0 m) to the node two long
    layer-3 connectors share. Tied to them at 19.8 m it climbed at 36%; the shared node is held
    within the short deck's 8% of the street, and the connectors descend to it."""
    r = _solve("""
const ground = () => 0;
const decks = [
  { id: "short", pts: [[-41, 0], [0, 0]], layer: 3, highway: true, mainline: false, ends: ["street", "J"] },
  { id: "a", pts: [[0, 0], [300, 40]], layer: 3, highway: true, mainline: false, ends: ["J", "aE"] },
  { id: "b", pts: [[0, 0], [300, -40]], layer: 3, highway: true, mainline: false, ends: ["J", "bE"] },
  { id: "under", pts: [[200, -150], [200, 150]], layer: 1, highway: true, mainline: true, ends: ["uS", "uN"] },
];
const pins = new Map([["street", 0], ["uS", 0], ["uN", 0]]);
const solved = solveDeckLevels(decks, { ground, pins });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
console.log(JSON.stringify({ report: solved.report, joint: [h("short", 0, 0), h("a", 0, 0), h("b", 0, 0)] }));
""")
    assert r["report"]["maxGrade"] <= 0.0801 and r["report"]["maxGradeOver"] <= 1e-4
    assert r["joint"][0] == pytest.approx(41 * 0.08, abs=0.05)
    assert max(r["joint"]) - min(r["joint"]) < 1e-6 and r["report"]["endGap"] <= 1e-9
    assert r["report"]["minClearance"] >= 6.6 - 0.05      # the connectors still clear the freeway


def test_two_decks_on_one_layer_that_cross_still_clear_each_other() -> None:
    """docs/129: OpenStreetMap puts some crossing ramps on the same layer; they were let through
    each other. They cross a level apart now, and which is on top is settled by the solve."""
    r = _solve("""
const ground = () => 0;
const decks = [
  { id: "a", pts: [[-300, 0], [300, 0]], layer: 2, highway: true, mainline: false, ends: ["aW", "aE"] },
  { id: "b", pts: [[0, -300], [0, 300]], layer: 2, highway: true, mainline: false, ends: ["bS", "bN"] },
];
const pins = new Map([["aW", 0], ["aE", 0], ["bS", 0], ["bN", 0]]);
const solved = solveDeckLevels(decks, { ground, pins });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
console.log(JSON.stringify({ report: solved.report, a: h("a", 0, 0.01), b: h("b", 0.01, 0) }));
""")
    assert r["report"]["crossings"] == 1
    assert abs(r["a"] - r["b"]) >= 6.6 - 0.05
    assert r["report"]["minClearance"] >= 6.6 - 0.05 and r["report"]["maxGradeOver"] <= 0.002


def test_two_decks_on_one_layer_out_of_one_node_are_a_gore_not_a_crossing() -> None:
    """docs/129: a ramp leaving its deck on the same layer, its centre line moved a metre or two
    (recentred on its kerbs) so it crosses the deck's 40 m from the node. Side by side at the gore,
    not one over the other: no crossing, both stay level with each other."""
    r = _solve("""
const ground = () => 0;
const decks = [
  { id: "main", pts: [[0, 0], [300, 0]], layer: 2, highway: true, mainline: true, ends: ["N", "mE"] },
  { id: "ramp", pts: [[0, 0], [20, 2], [40, -1], [300, -60]], layer: 2, highway: true, mainline: false, ends: ["N", "rE"] },
];
const solved = solveDeckLevels(decks, { ground });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
console.log(JSON.stringify({ report: solved.report, main: h("main", 36, 0), ramp: h("ramp", 36, -0.4) }));
""")
    assert r["report"]["crossings"] == 0
    assert abs(r["main"] - r["ramp"]) < 1.0
    assert r["report"]["maxGradeOver"] <= 0.002


def test_a_deck_held_at_both_ends_still_clears_the_deck_under_it() -> None:
    """docs/129: a 100 m layer-4 deck held at 8 m at both ends by the decks it joins, over a
    layer-3 deck that stands 6.4 m where it crosses. At its 8% it reached 12 m, 5.6 m over the
    lower deck where 6.6 m is wanted; it takes the steeper grade and says so."""
    r = _solve("""
const ground = () => 0;
const decks = [
  { id: "up", pts: [[-50, 0], [50, 0]], layer: 4, highway: true, mainline: false, ends: ["W", "E"] },
  { id: "lo", pts: [[0, -30], [0, 30]], layer: 3, highway: true, mainline: false, ends: ["S", "N"] },
];
const pins = new Map([["W", 8], ["E", 8], ["S", 4], ["N", 4]]);
const solved = solveDeckLevels(decks, { ground, pins, level: 6.6 });
const h = (id, x, z) => solved.profiles.get(id)(x, z);
console.log(JSON.stringify({ report: solved.report, ends: [h("up", -50, 0), h("up", 50, 0)] }));
""")
    assert r["report"]["minClearance"] >= 6.6 - 0.05
    assert r["ends"][0] == pytest.approx(8, abs=1e-6) and r["ends"][1] == pytest.approx(8, abs=1e-6)
    assert 0.08 < r["report"]["maxGrade"] <= 0.15 and r["report"]["maxGradeOver"] > 0.005


PIER_SPOT = """
// A deck along x; a road 10 m wide under it along x from x = -50 to 50 (z in [-5, 5]) except where
// noted; ux, uz = 1, 0.
const roadAlong = (x, z) => Math.abs(z) < 5 && x > -50 && x < 50;
const roadAcross = (x, z) => Math.abs(x) < 6;
const none = () => false;
"""


def _spot(body: str) -> dict:
    code = "\n".join([_extract("deckPierSpot", _page_js()), PIER_SPOT, body])
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-2000:]
    return json.loads(out.stdout)


def test_a_pier_stands_clear_of_the_roads_under_its_deck() -> None:
    """docs/129: piers stood in the lanes of a road running under a ramp and through the lower deck
    of a stack. Clear ground: where it was asked. A road across: slid along the deck past it. A
    road along under the deck: a straddle bent, a column either side of the road."""
    r = _spot("""
console.log(JSON.stringify({
  open: deckPierSpot(0, 0, 1, 0, none, { along: 4 }),
  across: deckPierSpot(0, 0, 1, 0, roadAcross, { along: 4 }),
  along: deckPierSpot(0, 0, 1, 0, roadAlong, { along: 4 }),
  nowhere: deckPierSpot(0, 0, 1, 0, () => true, { along: 4 }) }));
""")
    assert r["open"] == {"kind": "pier", "x": 0, "z": 0}
    assert r["across"]["kind"] == "pier" and abs(r["across"]["x"]) >= 6 + 2 and abs(r["across"]["x"]) <= 12
    assert r["along"]["kind"] == "straddle"
    zs = sorted(c[1] for c in r["along"]["columns"])
    assert zs[0] <= -5 - 0.6 and zs[1] >= 5 + 0.6 and zs[1] - zs[0] < 14
    assert r["nowhere"] is None


def test_the_page_solves_its_interchanges_and_reports_what_it_reached() -> None:
    js = _page_js()
    assert "const solved = solveDeckLevels(decks, { ground: (x, z) => groundLiftAt(x, z), pins, level: DECK_LEVEL_M," in js
    assert "if (CENTRAL_SOLVED.has(way)) return CENTRAL_SOLVED.get(way);" in js
    # Stacked connectors (layer 2 and up) are decks now, not street on the ground.
    assert "!/Transbay|Bus Ramp/i.test(way.name || \"\"));" in js
    assert "get deckLevels() { return DECK_LEVEL_REPORT; }," in js
    # A deck's edge stops the walker on that deck, and only there.
    assert "function deckEdgeSegmentsNear(x, z, feet)" in js


def test_a_decks_edges_stop_the_walker_on_it_and_nowhere_else() -> None:
    """On a deck 8 m up: both edges are walls. On the street under it: none. Where a ramp carries
    on beside the deck at its height: that edge is open."""
    js = _page_js()
    code = "\n".join([
        "const ROAD_TOP_M = 0.06; var ELEVATED_ROADS;",
        "function groundLiftAt() { return 0; }",
        *(_extract(n, js) for n in ["elevatedCellM", "registerElevatedSegment", "elevatedDecksAt", "deckEdgeSegmentsNear"]),
        """
registerElevatedSegment(0, 0, 8, 60, 0, 8, 4, { kind: "highway", reach: 4 });
const on = deckEdgeSegmentsNear(30, 0, 8), under = deckEdgeSegmentsNear(30, 0, 0.1);
const side = (segs) => [...new Set(segs.map((s) => Math.sign(s[1])))].sort();
// A ramp leaving along the north edge, at the deck's height, from x = 20 to 40.
registerElevatedSegment(20, 9, 8, 40, 9, 8, 4, { kind: "highway", reach: 4 });
const withRamp = deckEdgeSegmentsNear(30, 0, 8).filter((s) => Math.abs(s[1]) < 4.5 && Math.abs(s[3]) < 4.5);
const northOpen = !withRamp.some((s) => s[1] > 0 && s[0] >= 21 && s[2] <= 39);
console.log(JSON.stringify({ on: on.length, sides: side(on), under: under.length, northOpen,
  southStill: withRamp.some((s) => s[1] < 0 && s[0] >= 21 && s[2] <= 39) }));
""",
    ])
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-2000:]
    r = json.loads(out.stdout)
    assert r["on"] > 0 and r["sides"] == [-1, 1]
    assert r["under"] == 0
    assert r["northOpen"] and r["southStill"]


def test_decks_are_joined_by_the_nodes_the_map_ended_them_on() -> None:
    """docs/129: keyed by its recentred ends, a deck moved onto its kerbs lost the decks and
    streets it joins (free ends, steps of metres where a ramp met its deck). The page keys deck
    ends, groups and ground pins by the mapped node (way._node, set where a way is recentred)."""
    js = _page_js()
    assert "const mappedEnds = (way) => way._node || [way.points[0], way.points[way.points.length - 1]];" in js
    assert "const keys = mappedEnds(way).map(bridgeNodeKey);" in js
    assert "for (const p of way._node) groundJoins.add(bridgeNodeKey(p));" in js
    assert "way._node = [way.points[0].slice(), way.points[way.points.length - 1].slice()];" in js
