"""Run the renderer's geometry rules, rather than reading them.

Every check on this renderer so far has been a search for a string in its source, and a string
in a source file is not a guarantee about anything. It cannot tell a guard that keeps pavement
off the road from a guard so tight it deletes the pavement, because both contain the words. Two
regressions in a row got through that way: a carriageway guard that erased 63 of the 201 km of
mapped footway in the corridor and left black along the kerb, and ground cover with no guard at
all that laid front paths down the middle of the street. Both passed every test in the file.

So these extract the actual functions out of the page and execute them, against a street whose
geometry is known, and assert what ends up on the ground. They are slower and they are worth it:
they fail when the behaviour changes, which is the only time a test about behaviour should fail.
"""

from __future__ import annotations

import itertools
import json
import math
import re
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

from smc.renderer.template import RENDERER_SOURCE, renderer_source

ROOT = Path(__file__).resolve().parents[1]
SOURCE = RENDERER_SOURCE
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node is needed to run the renderer's own code")


def _page_js() -> str:
    """The JavaScript the page ships, out of the Python that writes it."""
    text = SOURCE.read_text(encoding="utf-8")
    start = text.index('<script type="module">')
    return text[start:text.index("</script>", start)]


def _extract(name: str, js: str) -> str:
    """One top-level function, by brace matching from its body.

    From its body, not from its declaration: a destructured parameter puts a brace in the
    signature, and matching from the first one closes the function before it has started.
    """
    # A generator (function*) is extracted with its star. An async function is extracted without
    # its "async" (callers that need it add it).
    heads = [h for h in (f"function {name}(", f"function* {name}(") if h in js]
    assert heads, f"{name} not found"
    head = heads[0]
    i = js.index(head)
    depth = 0
    body = -1
    for k in range(i + len(head) - 1, len(js)):        # walk the parameter list to its close
        if js[k] == "(":
            depth += 1
        elif js[k] == ")":
            depth -= 1
            if depth == 0:
                body = js.index("{", k)
                break
    assert body > 0, f"{name} has no body"
    depth = 0
    for k in range(body, len(js)):
        if js[k] == "{":
            depth += 1
        elif js[k] == "}":
            depth -= 1
            if depth == 0:
                return js[i:k + 1]
    raise AssertionError(f"{name} is not closed")


def test_avatar_speed_tracks_orbit_pixel_scale_but_not_first_person_zoom() -> None:
    """One walking pace at every zoom the City allows, a quarter slower than it was (the owner,
    2026-11-24); past 90 m of zoom -- Explore's map view -- it still grows with the distance.
    A sprint keeps the full speed."""
    js = _page_js()
    script = "\n".join([
        "const STREET_SPEED=8.94, FIRST_PERSON_SPEED=5.36, WALK_PACE=0.75, WALK_CONSTANT_TO_M=90;",
        "const state={dist:45,firstPerson:false};",
        _extract("avatarMoveSpeed", js),
        "const speeds=[]; for (const dist of [20,45,90,180]) {state.dist=dist; speeds.push(avatarMoveSpeed());}",
        "state.dist=45; speeds.push(avatarMoveSpeed(true));",
        "state.firstPerson=true; speeds.push(avatarMoveSpeed());",
        "console.log(JSON.stringify(speeds));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == pytest.approx([6.705, 6.705, 6.705, 13.41, 8.94, 4.02])


def test_facade_window_rows_end_at_roof_even_on_fractional_storeys() -> None:
    js = _page_js()
    start = js.index("const FACADE_UV = {")
    end = js.index("\n};", start) + 3
    script = "\n".join([
        "const STOREY_M=3.2, BAY_M=4.0;",
        "const THREE={Vector2:class {constructor(x,y){this.x=x;this.y=y;}}};",
        _extract("facadeStoreyMetres", js), js[start:end],
        "const wall=[0,0,1.7,4,0,1.7,4,0,8.9,0,0,8.9];",
        "console.log(JSON.stringify(FACADE_UV.generateSideWallUV(null,wall,0,1,2,3).map(v=>v.y)));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == pytest.approx([0, 0, 2, 2])


def test_tactile_warning_is_refined_and_settled_above_ramp_and_sidewalk() -> None:
    js = _page_js()
    assert 'above: { tactile_warning: 0.030, curb_ramp: 0.012 }, grid: 0.18' in js
    assert 'if (rule.grid) o.geometry = await runStepsSliced(refineForTerrainSteps(o.geometry, rule.grid, 0));' in js


def test_inferred_vehicle_access_keeps_five_metre_clear_width() -> None:
    js = _page_js()
    script = "\n".join([
        'const SERVICE_ROAD_M={access:5.0};',
        'const MEASURED_ROAD_SOURCES=new Set(["curb_geometry"]);',
        'const MIN_RENDER_ROAD_M=2.8,MAX_RENDER_ROAD_M=24,MAX_INFERRED_ROAD_M=16.5;',
        _extract("onewaySign", js), _extract("laneCountForWay", js), _extract("nominalRoadWidth", js),
        'console.log(JSON.stringify([nominalRoadWidth({service:"access",road_source:"class_prior",road_m:3.3,lanes:1}),'
        'nominalRoadWidth({service:"access",road_source:"curb_geometry",road_m:3.3,lanes:1})]));',
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == pytest.approx([5.0, 3.3])


def test_avatar_sweep_stops_at_building_even_when_one_frame_crosses_it() -> None:
    js = _page_js()
    script = "\n".join([
        "const FOOTPRINT_CELL=60, footprintGrid=new Map();",
        _extract("insideFootprint", js),
        _extract("firstBuildingCollision", js),
        "const entry={minX:10,maxX:11,minZ:-1,maxZ:1,local:[[10,-1],[11,-1],[11,1],[10,1],[10,-1]]};",
        "footprintGrid.set('0:0',[entry]); footprintGrid.set('0:-1',[entry]);",
        "console.log(JSON.stringify([firstBuildingCollision(0,0,100,0),",
        "firstBuildingCollision(0,2,100,2), firstBuildingCollision(10.5,0,20,0)]));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    hits = json.loads(out.stdout)
    assert hits[0] == pytest.approx(0.1)
    assert hits[1:] == [None, None]


#: Everything the carriageway rules need, and nothing else. Pulled by name so that renaming one
#: breaks the test loudly instead of silently skipping the thing it was meant to check.
CARRIAGEWAY_FUNCTIONS = (
    "distanceToSegmentSquared",
    "insideCarriageway",
    "insideStreetCarriageway",
    "pavementSurroundedByStreet",
    "addCarriagewaySegment",
    "lerpLonLat",
    "wayLength",
    "pavementRunsOutsideCarriageway",
    "settleRunEnd",
    "lonLatFromXZ",
)

#: A flat local frame, the same shape as the page's, with the origin at the test street.
PREAMBLE = """
// Driveways, lot entrances and parking aisles: a pavement carries on across them
// (insideStreetCarriageway). The page's own set, for harnesses that do not extract it.
function isUnmarkedService(way) { return Boolean(way && ["driveway", "drive-through", "parking_aisle", "access"].includes(way.service)); }
const CARRIAGEWAY_CELL = 30;
const carriagewayGrid = new Map();
const OFFICIAL_CURB_CELL_M = 20.0;
const officialCurbGrid = new Map();
const officialIslandCurbGrid = new Map();
const crossingIslandCurbGrid = new Map();
const mappedDividerCurbGrid = new Map();
const officialMedianGrid = new Map();
const CROSSING_BRIDGE_GAP_M = 2.0;
const CROSSING_LEG_MIN_M = 0.7;
const CROSSING_STEP_M = 0.25;
const CROSSING_END_WALK_BACK_M = 1.5;
const CROSSING_END_STEP_M = 0.05;
const CROSSING_MIN_ON_ROAD_M = 2.5;
const RAMP_NODE_CELL_M = 40.0;
const RAMP_NODE_REACH_M = 22.0;
const rampNodeGrid = new Map();
const osmRampNodes = [];
const metersPerLat = 111320;
const metersPerLon = 88000;
const SIDEWALK_INTERSECTION_CUT_EXTRA_M = 3.0;
const SIDEWALK_INTERSECTION_CUT_MAX_M = 10.5;
const RUN_END_BACK_M = 2.6;
const RUN_END_ON_M = 2.2;
const RUN_END_STEP_M = 0.2;
function xy(lon, lat) { return [lon * metersPerLon, lat * metersPerLat]; }
// Junction boxes are not built in the harness; nothing here is inside one.
function insideJunctionBox() { return false; }
// Flat ground, no tunnel cuts: every leg is on one level.
function wayFollowsCut() { return false; }
function cutLiftAt() { return 0; }
function sameLevelLegs() { return true; }
"""


FLAT_GROUND = "function groundLiftAt() { return 0; }\n"


def _run(js_body: str) -> dict:
    js = _page_js()
    parts = [PREAMBLE, FLAT_GROUND]
    parts += [_extract(name, js) for name in CARRIAGEWAY_FUNCTIONS]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _run_crossing(js_body: str) -> dict:
    js = _page_js()
    functions = (
        "distanceToSegmentSquared",
        "insideCarriageway",
    "insideStreetCarriageway",
        "pavementSurroundedByStreet",
        "addCarriagewaySegment",
        "lerpLonLat",
        "wayLength",
        "trimWayEnds",
        "lonLatFromXZ",
        "intersectionWalkwayCutback",
        "addOfficialCurbGridSegment",
        "closedPhysicalRing",
        "closedOfficialIslandRing",
        "indexMappedDividerGeometry",
        "indexOfficialCurbGeometry",
        "rayCurbIntersections",
        "officialCurbCrossingSpan",
        "endCrossingOnDrawnKerb",
        "indexOsmCurbRamps",
        "nearestOsmRamp",
        "snapCrossingEndsToOsmRamps",
        "indexCurbRamps",
        "cornerOf",
        "rampRecordAt",
        "crossingPaintLegs",
        "acrossTheWholeRoad",
        "crossingRoadSpanPoints",
        "crossingRectanglePoints",
        "sidewalkCrossingReplacementSpans",
        "trimWalkwayForCorners",
        "crossingDrawPose",
        "crossingBearingDifference",
        "indexMappedCrossing",
        "nearMappedCrossing",
    )
    parts = [PREAMBLE, FLAT_GROUND, """
    const CROSSING_DEDUPE_CELL_M = 4.0;
    const MAPPED_CROSSING_YIELD_M = 6.0;
    const MAPPED_CROSSING_YIELD_DEG = 30.0;
    const mappedCrossingGrid = new Map();
    const CROSSING_LINE_CLEAR_M = 0.6, CROSSING_COVER_ALONG_M = 2.5, CROSSING_COVER_ACROSS_M = 2.2;
    const mappedCrossingCover = new Map();
    """]
    parts += [_extract(name, js) for name in functions]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


#: A single east-west street, twelve metres of carriageway, one kilometre long. Everything below
#: is measured against it, in metres, so the numbers in the assertions are street dimensions.
STREET = """
const ROAD_W = 12.0;
for (let x = -500; x < 500; x += 20) {
  addCarriagewaySegment(x, 0, x + 20, 0, ROAD_W / 2);
}
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
"""


def test_a_footway_against_the_kerb_is_not_deleted() -> None:
    """The regression that left black along every kerb.

    A pavement abuts the carriageway -- that is what a pavement is. Its inner edge sits on the
    kerb line and its centreline is only half its width clear of the road. A guard that inflates
    the carriageway and then asks about the centreline deletes it, and deleted it for 63 km.
    """
    result = _run(STREET + """
    const walk = 3.6;
    // The centreline of a footway laid immediately outside a six metre half-carriageway.
    const centre = ROAD_W / 2 + walk / 2;
    const points = [];
    for (let x = -400; x <= 400; x += 25) points.push(asLonLat(x, centre));
    const runs = pavementRunsOutsideCarriageway(points, walk);
    const kept = runs.reduce((sum, run) => sum + wayLength(run), 0);
    console.log(JSON.stringify({ kept: Math.round(kept), asked: Math.round(wayLength(points)) }));
    """)
    # Nearly all of it: a footway that touches the kerb is a footway, not an obstruction.
    assert result["kept"] > result["asked"] * 0.95, result


def test_mapped_footway_can_reach_ramp_inside_generous_junction_hull() -> None:
    """A convex asphalt backstop may include a sidewalk outside the actual carriageway.

    Mapped paving must reach its curb-ramp endpoint there, while inferred paving is still
    trimmed by the junction box and even a mapped walk cannot lie across road asphalt.
    """
    result = _run(STREET + """
insideJunctionBox = () => true;
const mapped = [asLonLat(-40, 7.8), asLonLat(40, 7.8)];
const onRoad = [asLonLat(-40, 0), asLonLat(40, 0)];
const length = (runs) => Math.round(runs.reduce((sum, run) => sum + wayLength(run), 0));
console.log(JSON.stringify({
  mapped: length(pavementRunsOutsideCarriageway(mapped, 3.6, true)),
  inferred: length(pavementRunsOutsideCarriageway(mapped, 3.6, false)),
  onRoad: length(pavementRunsOutsideCarriageway(onRoad, 3.6, true)),
}));
""")
    assert result["mapped"] > 75, result
    assert result["inferred"] == 0, result
    assert result["onRoad"] == 0, result


def test_a_footway_laid_across_the_road_is_removed() -> None:
    """The opposite regression, and the reason the guard exists at all."""
    result = _run(STREET + """
    const walk = 3.6;
    const points = [];
    for (let x = -400; x <= 400; x += 25) points.push(asLonLat(x, 0));   // straight down the road
    const runs = pavementRunsOutsideCarriageway(points, walk);
    const kept = runs.reduce((sum, run) => sum + wayLength(run), 0);
    console.log(JSON.stringify({ kept: Math.round(kept) }));
    """)
    assert result["kept"] == 0, result


def test_a_footway_crossing_the_road_keeps_only_the_part_outside_it() -> None:
    """It splits, rather than surviving whole or vanishing whole."""
    result = _run(STREET + """
    const walk = 3.0;
    // Runs along well clear of the road, cuts across it, and comes back out the far side.
    const points = [];
    for (let x = -300; x <= -60; x += 20) points.push(asLonLat(x, 30));
    points.push(asLonLat(-20, 0));
    points.push(asLonLat(20, 0));
    for (let x = 60; x <= 300; x += 20) points.push(asLonLat(x, 30));
    const runs = pavementRunsOutsideCarriageway(points, walk);
    console.log(JSON.stringify({
      runs: runs.length,
      kept: Math.round(runs.reduce((s, r) => s + wayLength(r), 0)),
    }));
    """)
    assert result["runs"] >= 2, result
    assert result["kept"] > 400, result


def test_short_sidewalk_remnants_cut_off_by_a_road_are_not_rendered_as_tiles() -> None:
    result = _run("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(0, -5, 0, 5, 2);
const sidewalk = [asLonLat(-5, 0), asLonLat(5, 0)];
const runs = pavementRunsOutsideCarriageway(sidewalk, 3.6, true);
console.log(JSON.stringify({runs: runs.length,
  kept: runs.reduce((sum, run) => sum + wayLength(run), 0)}));
""")
    assert result == {"runs": 0, "kept": 0}, result


def test_the_carriageway_guard_never_widens_the_road() -> None:
    """A negative slack is the bug, stated directly.

    ``insideCarriageway`` takes a slack that shrinks the carriageway before testing. Passing a
    negative one widens it instead, and that single sign is what erased the footways. Nothing in
    the pavement rules is allowed to ask the question that way.
    """
    js = _page_js()
    body = _extract("pavementRunsOutsideCarriageway", js)
    # (The street's carriageway: insideStreetCarriageway, which a driveway does not cut.)
    calls = re.findall(r"inside(?:Street)?Carriageway\([^;]*?\)", body, flags=re.S)
    assert calls, "the guard no longer asks about the carriageway at all"
    for call in calls:
        slack = call.rsplit(",", 1)[-1].strip(" )\n")
        assert not slack.startswith("-"), f"guard widens the carriageway: {call}"


def test_crosswalk_geometry_is_straight_and_clipped_to_curbs() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
const crossing = [
  asLonLat(-20, 12),
  asLonLat(0, 8),
  asLonLat(0, -8),
  asLonLat(20, -12),
];
const clipped = crossingRectanglePoints(crossing);
const pts = clipped.map(([lon, lat]) => {
  const [x, y] = xy(lon, lat);
  return [+x.toFixed(2), +(-y).toFixed(2)];
});
console.log(JSON.stringify({ count: clipped.length, pts, len: +wayLength(clipped).toFixed(2) }));
""")

    assert result["count"] == 2, result
    assert abs(result["pts"][0][0]) < 0.15, result
    assert abs(result["pts"][1][0]) < 0.15, result
    assert 9.6 <= result["len"] <= 10.4, result


def test_crosswalk_uses_sfmta_bulb_out_curbs_and_preserves_supported_skew() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 7);
indexOfficialCurbGeometry([
  {r: "block", p: [asLonLat(-20, 6), asLonLat(20, 6)]},
  {r: "block", p: [asLonLat(-20, -4), asLonLat(20, -4)]},
]);
const crossing = [asLonLat(-3, 10), asLonLat(3, -10)];
const clipped = crossingRectanglePoints(crossing);
const pts = clipped.map(([lon, lat]) => {
  const [x, y] = xy(lon, lat);
  return [+x.toFixed(2), +(-y).toFixed(2)];
});
console.log(JSON.stringify({pts, provenance: clipped.provenance,
  len: +wayLength(clipped).toFixed(2)}));
""")
    assert result["provenance"] == "sfmta_curbs", result
    assert result["pts"] == [[-1.8, 6], [1.2, -4]], result
    assert 10.3 <= result["len"] <= 10.6, result


def test_crosswalk_paint_splits_around_an_official_refuge_island() -> None:
    """A refuge island in the middle of one carriageway still parts the paint.

    The legs of a crossing are the runs of its span that stand on roadway. A divided street
    leaves a gap in the carriageway where its median is, and the legs part there of their own
    accord; a refuge island set into a single carriageway does not, so the island's own kerbs
    have to take the span off the road between them.
    """
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
indexOfficialCurbGeometry([{r: "island", p: [
  asLonLat(-2, -1), asLonLat(2, -1), asLonLat(2, 1),
  asLonLat(-2, 1), asLonLat(-2, -1),
]}]);
const legs = crossingPaintLegs([asLonLat(0, -5), asLonLat(0, 5)]);
console.log(JSON.stringify({count: legs.length,
  lengths: legs.map((leg) => +wayLength(leg).toFixed(2)),
  points: legs.flat().map((point) => {
    const [x, y] = xy(point[0], point[1]);
    return [+x.toFixed(3), +(-y).toFixed(3)];
  })}));
""")
    assert result["count"] == 2, result
    assert all(3.7 <= length <= 4.1 for length in result["lengths"]), result
    assert all(abs(point[0]) <= 0.001 for point in result["points"]), result
    assert [point[1] for point in result["points"]] == sorted(
        point[1] for point in result["points"]
    ), result


def test_open_island_curbs_do_not_cut_crosswalk_paint() -> None:
    """Paired but open surveyed curb fragments do not establish a refuge footprint."""
    result = _run_crossing("""
    const ll = (x, z) => [x / metersPerLon, -z / metersPerLat];
    addCarriagewaySegment(-30, 0, 30, 0, 5);
    indexOfficialCurbGeometry([
      {r: "island", p: [ll(-2, -0.75), ll(2, -0.75)]},
      {r: "island", p: [ll(-2, 0.75), ll(2, 0.75)]},
    ]);
    const legs = crossingPaintLegs([ll(0, -5), ll(0, 5)]);
    console.log(JSON.stringify({count: legs.length,
      length: +wayLength(legs[0]).toFixed(2),
      envelopeSegments: officialIslandCurbGrid.size,
      refugeSegments: crossingIslandCurbGrid.size}));
    """)
    assert result["count"] == 1, result
    assert 9.7 <= result["length"] <= 10.1, result
    assert result["envelopeSegments"] > 0, result
    assert result["refugeSegments"] == 0, result


def test_only_closed_non_degenerate_islands_form_concrete_footprints() -> None:
    result = _run_crossing("""
    const ll = (x, z) => [x / metersPerLon, -z / metersPerLat];
    const closed = {r: "island", p: [ll(-2, -1), ll(2, -1), ll(2, 1),
      ll(-2, 1), ll(-2, -1)]};
    const open = {r: "island", p: [ll(-2, -1), ll(2, -1), ll(2, 1)]};
    const folded = {r: "island", p: [ll(-2, -1), ll(2, -1),
      ll(2, 1), ll(2, -1), ll(-2, -1)]};
    console.log(JSON.stringify({closed: closedOfficialIslandRing(closed)?.length,
      open: closedOfficialIslandRing(open), folded: closedOfficialIslandRing(folded)}));
    """)
    assert result == {"closed": 5, "open": None, "folded": None}


def test_mapped_concrete_divider_parts_crosswalk_without_official_curb() -> None:
    result = _run_crossing("""
    const ll = (x, z) => [x / metersPerLon, -z / metersPerLat];
    addCarriagewaySegment(-30, 0, 30, 0, 5);
    indexMappedDividerGeometry([{kind: "divider", points: [ll(-2, -1), ll(2, -1),
      ll(2, 1), ll(-2, 1), ll(-2, -1)]}]);
    const legs = crossingPaintLegs([ll(0, -5), ll(0, 5)]);
    console.log(JSON.stringify({count: legs.length,
      lengths: legs.map((leg) => +wayLength(leg).toFixed(2))}));
    """)
    assert result["count"] == 2, result
    assert all(3.7 <= length <= 4.1 for length in result["lengths"]), result


def test_crosswalk_geometry_does_not_draw_where_no_carriageway_is_crossed() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
const sidewalkConnector = [asLonLat(-10, 11), asLonLat(10, 11)];
const clipped = crossingRectanglePoints(sidewalkConnector);
console.log(JSON.stringify({ count: clipped.length }));
""")

    assert result["count"] == 0, result


def test_a_corner_link_tagged_as_a_crossing_is_not_a_crossing_of_the_road() -> None:
    """OpenStreetMap draws a short footway=crossing from the kerb corner off across the corner
    at forty-five degrees at many a junction: the link between two kerb ramps. A metre of it
    touches the asphalt. Matched to the road as if it crossed it, it was drawn as a second
    ladder at a skew over the real crossing (Stockton at Sutter). A way crosses a road only
    when enough of it lies on the road."""
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);            // a road 10 m wide along x, kerbs at z = +-5
const cornerLink = [asLonLat(0, 5.2), asLonLat(6, 11.2)];    // from the kerb, away at 45 degrees
const real = [asLonLat(0, 7), asLonLat(0, -7)];              // kerb to kerb
console.log(JSON.stringify({ link: crossingRectanglePoints(cornerLink).length, real: crossingRectanglePoints(real).length }));
""")
    assert result["link"] == 0 and result["real"] == 2, result


def test_crosswalk_geometry_uses_the_local_kerb_bearing_not_global_axes() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
// A street rotated thirty degrees from the map axes, with a deliberately skewed OSM crossing.
const angle = Math.PI / 6;
const along = [Math.cos(angle), Math.sin(angle)];
const normal = [-along[1], along[0]];
addCarriagewaySegment(-along[0] * 30, -along[1] * 30,
                       along[0] * 30,  along[1] * 30, 5);
const crossing = [
  asLonLat(normal[0] * -18 - along[0] * 3, normal[1] * -18 - along[1] * 3),
  asLonLat(normal[0] * 18 + along[0] * 7, normal[1] * 18 + along[1] * 7),
];
const clipped = crossingRectanglePoints(crossing);
const pts = clipped.map(([lon, lat]) => {
  const [x, y] = xy(lon, lat);
  return [+x.toFixed(2), +(-y).toFixed(2)];
});
const vx = pts[1][0] - pts[0][0];
const vz = pts[1][1] - pts[0][1];
console.log(JSON.stringify({
  count: clipped.length,
  pts,
  len: +wayLength(clipped).toFixed(2),
  parallelToRoad: +Math.abs(vx * along[0] + vz * along[1]).toFixed(3),
}));
""")

    assert result["count"] == 2, result
    assert result["parallelToRoad"] < 0.05, result
    assert 9.6 <= result["len"] <= 10.4, result


def test_sidewalk_crossing_replacement_spans_are_direct_curb_to_curb() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
const sidewalk = [
  asLonLat(0, 14),
  asLonLat(3, 6),
  asLonLat(-2, -6),
  asLonLat(0, -14),
];
const spans = sidewalkCrossingReplacementSpans(sidewalk, 3.7);
const pts = spans[0].map(([lon, lat]) => {
  const [x, y] = xy(lon, lat);
  return [+x.toFixed(2), +(-y).toFixed(2)];
});
console.log(JSON.stringify({
  spans: spans.length,
  pts,
  len: +wayLength(spans[0]).toFixed(2),
}));
""")

    assert result["spans"] == 1, result
    assert abs(result["pts"][0][0] - result["pts"][1][0]) < 0.05, result
    assert 9.6 <= result["len"] <= 10.4, result


def test_a_sidewalk_stand_in_crossing_yields_to_the_mapped_one() -> None:
    """OpenStreetMap draws many sidewalks straight through a junction; where one crosses the
    road with no crossing way of its own, a plain two-line crossing stands in for it. Sidewalks
    are laid before crossings, and the stand-in used to claim the spot first, so at Grant and
    Clay two of the city's four continental crossings were thrown out as duplicates of a pair
    of lines drawn 2 m inside the box. A mapped crossing within MAPPED_CROSSING_YIELD_M,
    running the same way, means no stand-in; one across the other street does not."""
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
// The city's crossing, 3 m along the street from where the sidewalk line crosses.
indexMappedCrossing([asLonLat(3, -5), asLonLat(3, 5)]);
// And one on the cross street, running the other way, right where the sidewalk crosses.
indexMappedCrossing([asLonLat(-5, 0), asLonLat(5, 0)]);
const standIn = [asLonLat(0, -5), asLonLat(0, 5)];
const farAway = [asLonLat(12, -5), asLonLat(12, 5)];
console.log(JSON.stringify({
  yields: nearMappedCrossing(standIn),
  farAwayYields: nearMappedCrossing(farAway),
}));
""")
    assert result["yields"] is True, result
    assert result["farAwayYields"] is False, result
    js = _page_js()
    # Indexed before any way is drawn, and asked before the stand-in is laid.
    assert js.index("indexMappedCrossing(span, crossingWidth);") < js.index("const DRAW_ORDER = DATA.ways")
    replacements = _extract("addSidewalkCrossingReplacements", js)
    assert "if (nearMappedCrossing(span)) continue;" in replacements


def test_intersection_sidewalk_cutback_is_property_edge_plus_three_metres() -> None:
    result = _run_crossing("""
console.log(JSON.stringify({
  standard: +intersectionWalkwayCutback(3.6).toFixed(1),
  narrow: +intersectionWalkwayCutback(1.2).toFixed(1),
  capped: +intersectionWalkwayCutback(12.0).toFixed(1),
}));
""")

    assert result == {"standard": 6.6, "narrow": 4.2, "capped": 10.5}


def test_sidewalk_tile_surrounded_by_street_on_three_sides_is_removed() -> None:
    result = _run("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-5, -3, 5, -3, 1.1);
addCarriagewaySegment(-5, 3, 5, 3, 1.1);
addCarriagewaySegment(3, -5, 3, 5, 1.1);
const island = [asLonLat(-1, 0), asLonLat(1, 0)];
const runs = pavementRunsOutsideCarriageway(island, 2.0);
console.log(JSON.stringify({
  surrounded: pavementSurroundedByStreet(0, 0, 2.0),
  runs: runs.length,
}));
""")

    assert result["surrounded"] is True, result
    assert result["runs"] == 0, result


def test_midblock_sidewalk_way_ends_are_not_cut_back() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
const sidewalk = [asLonLat(-20, 8), asLonLat(20, 8)];
const trimmed = trimWalkwayForCorners(sidewalk, 3.6);
console.log(JSON.stringify({ before: +wayLength(sidewalk).toFixed(2),
                             after: +wayLength(trimmed).toFixed(2) }));
""")
    assert result["after"] == result["before"], result


def test_crosswalks_do_not_cut_holes_out_of_sidewalk_landings() -> None:
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);
// No synthetic crosswalk mask is allowed to shorten the sidewalk before the curb.
const sidewalk = [asLonLat(0, 6), asLonLat(0, 26)];
const trimmed = trimWalkwayForCorners(sidewalk, 3.6);
console.log(JSON.stringify({ before: +wayLength(sidewalk).toFixed(2),
                             after: +wayLength(trimmed).toFixed(2) }));
""")
    assert result["after"] == result["before"], result


def test_corridor_wide_geometry_audit_runs_and_keeps_crosswalks_and_footways() -> None:
    """Keep the executable audit in lockstep with the renderer it is meant to protect."""
    out = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "audit_corridor_render.py")],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert out.returncode == 0, out.stderr
    report = json.loads(out.stdout)
    assert report["crosswalk"]["rendered"] > 2500, report["crosswalk"]
    # Uniform-road paint must not quietly consult the alternative surveyed
    # boundary. Test attachment instead; the survey-mode fixtures still check
    # actual official-curb resolution independently.
    assert report["crosswalk"]["kerbPolicy"] == "uniform_drawn_road"
    assert report["crosswalk"]["officialResolved"] == 0, report["crosswalk"]
    assert report["crosswalk"]["attachedShare"] >= 0.93, report["crosswalk"]
    assert report["crosswalk"]["officialResolved"] + report["crosswalk"]["fallbackResolved"] \
        == report["crosswalk"]["rendered"], report["crosswalk"]
    assert report["footway"]["keptShare"] > 0.89, report["footway"]


def test_ground_cover_is_clipped_off_the_carriageway() -> None:
    """Parcels are surveyed to the property line, which is often inside the kerb.

    A thousand ground rings in this corridor reach into the roadway and 753 of them are front
    frontages that draw with the pavement texture -- the concrete slabs in the middle of the
    street. The renderer has to refuse them however good the data claims to be.
    """
    js = _page_js()
    body = _extract("ringGeometry", js)
    assert "clipToRoad" in body, "ring geometry no longer has a carriageway clip"
    assert "insideCarriageway" in body, "the clip does not consult the carriageway"
    # Paving that only straddles the edge is left for the fine cut (recutGroundOffRoads): dropped
    # here three metres at a time, it left teeth of bare ground down both sides of an alley.
    assert "(ra + rb + rc) >= (slabs ? 3 : 2)" in body
    # And it is on by default, because the caller that forgets is the one that puts a garden in
    # the road.
    assert re.search(r"function ringGeometry\(rings, y, clipToRoad = true, excludeAt = null, slabs = false\)", js)


def test_every_concrete_pour_is_scored_in_the_walks_three_foot_squares() -> None:
    """The lot paving drawn under the walk was scored in two-metre squares, square to the map.

    Where it showed between the walk and a house front (or under the walk's edge) it read as an
    older, larger pavement under the walk's own three-foot squares. Every ground ring drawn with
    the sidewalk's map is scored in WALK_UV_M (three feet a square), square to its frontage.
    """
    js = _page_js()
    body = _extract("ringGeometry", js)
    assert "(x * fu + yy * fv) / WALK_UV_M" in body
    assert "uvs.push(...uvAt(" in body and "/ 8, pos.getY(i) / 8" not in body
    for caller in [
        "ringGeometry((ground.front_walks || []).map((y) => y.p), FRONT_WALK_Y, true, null, true)",
        ".map((y) => y.p), PLAZA_Y, true, null, true)",
        "ringGeometry(neutralService.map((y) => y.p), SERVICE_YARD_Y, true, null, true)",
        'INFERRED_Y, false, null, k === "paving" || k === "service")',
        'ringGeometry(rings, PLAYGROUND_Y, true, null, finish === "skate")',
    ]:
        assert caller in js, caller
    # The islands and the concrete footways too.
    assert "quad(island, ring, top, WALK_UV_M)" in js
    assert 'pedestrianTexture(surface.slice(5)) === SIDEWALK) return [WALK_UV_M, WALK_UV_M]' in js


def test_a_surveyed_tree_has_a_real_opening_unless_it_stands_on_grass() -> None:
    """A tree the city surveyed is there whatever the placement rules say.

    Its opening is slid along the walk a square or two to where the Public Works distances hold;
    where none does it is cut where the tree stands. A tree with no curb-side opening of its own
    has one of the walk's squares if it stands in paving, and none on grass (a park, a yard).
    """
    js = _page_js()
    # (A tree that several records were merged into may slide further: up to four squares.)
    assert ": [0, SLAB_M, -SLAB_M, 2*SLAB_M, -2*SLAB_M])" in js
    assert "for (const d of tree.merged ? [0, SLAB_M, -SLAB_M, 2*SLAB_M, -2*SLAB_M, 3*SLAB_M, -3*SLAB_M, 4*SLAB_M, -4*SLAB_M]" in js
    assert "if (!placed) { placed = plot; treeSquareStats.asSurveyed += 1; }" in js
    assert "const impossible = ([x,z]) => insideJunctionBox(x,z) || overWaterAt(x,z) || inDriveway(x,z);" in js
    # (A lidar tree is no longer passed over: on hard ground it needs an opening as any other does.)
    assert 'if (tree.src?.startsWith("lidar_canopy")) continue;' not in js
    assert "if (survey || tree.src) continue;" not in js
    assert "if (!open(square)) { if (!hardOpening(tree, tx, tz) && survey) treeSquareStats.onGrass += 1; continue; }" in js


def test_lane_markings_are_painted_with_a_width() -> None:
    """A marking one pixel wide is not a marking.

    The double yellow down the middle of every two-way street was two THREE.Line objects, which
    are one pixel wide at any distance. Two threads with dark road between them is what the
    centre of a wide street looked like, and it was read -- correctly -- as a missing separator.
    """
    js = _page_js()
    assert "function paintedLine(points, width, color, y" in js
    marking = _extract("paintedLine", js)
    assert "mitredEdges(run, width)" in marking, "the marking has no width"
    assert "new THREE.Mesh(" in marking, "the marking is not geometry"
    # Every marking -- lane line, both halves of the double yellow, taper -- is one paint from
    # laneMarkingPaints handed to paintedLine at MARK_W, per junction-clear run.
    # (Since 12-04 each run is densified, offset per mark and led round the islands it meets
    # (kbPaintAroundIslands, docs/99), and every piece of it painted at MARK_W.)
    assert "const dense = densifyWay(run, ISLAND_PAINT.step_m)" in js
    assert "kbPaintAroundIslands(offsetWay(dense, mark.offset)" in js
    # (Each piece carried on to the island nose it heads for first: kbPaintToNoses, docs/136a.)
    # (Laid through kbPaintLine, which queues it to be aligned with the rest: docs/137c.)
    assert "kbPaintLine(toNoses(piece), MARK_W, mark.color" in js
    assert "const line = paintedLine(points, width, color, y, opts || {});" in js
    assert "paintedLine(run, MARK_W, mark.color" in js
    # Four inches, which is what the MUTCD says and what San Francisco paints.
    assert re.search(r"const MARK_W = 0\.10\d?;", js)
    # And the double yellow is two four-inch lines with four inches of road between them.
    paints = _lane_paints({"kind": "street", "name": "Polk Street", "road_m": 13.4,
                           "road_source": "curb_geometry", "lanes": 2})
    centre = sorted(m["offset"] for m in paints if m["kind"] == "centre")
    assert len(centre) == 2, paints
    assert abs((centre[1] - centre[0]) - 0.204) < 0.002, centre


def test_a_street_is_never_drawn_wider_than_the_room_it_has() -> None:
    """The cause of most of the black along the kerb, and of pavement laid over roads.

    Widths come from the recorded right of way wherever the kerbs were not surveyed, and a right
    of way is the whole street -- carriageway, footways and setbacks. Drawn as carriageway it
    reaches over whatever is beside it, and beside it is very often another street: an alley in
    the block, a service road along an avenue, the far half of a divided road. Trenton Street's
    pavement was sitting four metres inside a neighbour's carriageway, and being deleted for it.
    """
    js = _page_js()
    assert "function clampRoadWidthsToNeighbours(ways)" in js
    assert "clampRoadWidthsToNeighbours(DATA.ways);" in js, "the clamp is defined but never run"
    body = _extract("clampRoadWidthsToNeighbours", js)
    assert "laneCountForWay(way)" in body, "a street with stated lanes must keep room for them"

    functions = ("onewaySign", "distanceToSegmentSquared", "laneCountForWay", "nominalRoadWidth",
                 "renderedRoadWidth", "segmentRunsAlongside", "sameLevel",
                 "clampRoadWidthsToNeighbours")
    parts = ["""
    const metersPerLat = 111320;
    const metersPerLon = 88000;
    function xy(lon, lat) { return [lon * metersPerLon, lat * metersPerLat]; }
    const MIN_RENDER_ROAD_M = 2.8;
    const MAX_RENDER_ROAD_M = 24.0;
    const MAX_INFERRED_ROAD_M = 16.5;
    const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", "divided_half", "tunnel_cut"]);
    const SERVICE_ROAD_M = { driveway: 3.4, "drive-through": 3.4, parking_aisle: 6.0 };
    const NEIGHBOUR_PARALLEL_DEG = 30;
    // No buildings in this harness: the facade clamp finds nothing.
    function roomBetweenFacades() { return null; }
    function isUndergroundWay(way) { return way.tunnel_kind === "underground"; }
    function isTunnelWay(way) { return Boolean(way.tunnel_kind) && way.tunnel_kind !== "underpass"; }
    """]
    parts += [_extract(name, js) for name in functions]
    parts.append("""
    const at = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    // An avenue whose recorded right of way is 16.5 m, with an alley eight metres off it. The
    // avenue drawn at 16.5 would cover the alley and both of their pavements.
    const avenue = { kind: "street", road_m: 16.5,
                     points: [at(-200, 0), at(200, 0)] };
    const alley = { kind: "street", road_m: 4.0,
                    points: [at(-200, 8), at(200, 8)] };
    // And a four lane street with a service road beside it, which keeps its four lanes.
    const boulevard = { kind: "street", road_m: 16.0, lanes: 4,
                        points: [at(-200, 400), at(200, 400)] };
    const service = { kind: "street", road_m: 4.0,
                      points: [at(-200, 407), at(200, 407)] };
    // A tunnel under a street on the hill above it: the street is not beside it, and the
    // bore keeps the width the city measured for it.
    const bore = { kind: "street", name: "Stockton Tunnel", road_m: 14.0, road_source: "curb_geometry",
                   tunnel_kind: "road", layer: -1, points: [at(-200, 5200), at(200, 5200)] };
    const hill = { kind: "street", name: "Stockton Street", road_m: 12.0, road_source: "curb_geometry",
                   points: [at(-200, 5203), at(200, 5203)] };
    // A driveway and a lone parking aisle with nothing measured: neither gets the street
    // default of eight metres.
    const driveway = { kind: "street", service: "driveway",
                       points: [at(-200, 800), at(200, 800)] };
    const aisle = { kind: "street", service: "parking_aisle",
                    points: [at(-200, 1200), at(200, 1200)] };
    // A measured 7.36 m street leaving a crossroads, split at the node the way OpenStreetMap
    // splits it, with a short first segment: Grant Avenue out of Clay Street.
    const clay = { kind: "street", road_m: 9.0, lanes: 2,
                   points: [at(-100, 2000), at(100, 2000)] };
    const grantSouth = { kind: "street", road_m: 7.36, road_source: "curb_geometry",
                         points: [at(0, 2000), at(0, 2004.75), at(0, 2040)] };
    const grantNorth = { kind: "street", road_m: 7.36, road_source: "curb_geometry",
                         points: [at(0, 1960), at(0, 2000)] };
    // And the same measured street tagged lanes=1, which it is: one lane of traffic between
    // two lanes of parked cars. The lane cap is for inferred widths, not measured ones.
    const grantParked = { kind: "street", road_m: 7.36, road_source: "curb_geometry", lanes: 1,
                          points: [at(0, 3000), at(0, 3040)] };
    const inferredNarrow = { kind: "street", road_m: 12.0, road_source: "row_minus_footways",
                             lanes: 1, points: [at(0, 4000), at(0, 4040)] };
    const ways = [avenue, alley, boulevard, service, driveway, aisle, clay, grantSouth, grantNorth,
                  grantParked, inferredNarrow, bore, hill];
    clampRoadWidthsToNeighbours(ways);
    console.log(JSON.stringify({
      bore: +renderedRoadWidth(bore).toFixed(2),
      hill: +renderedRoadWidth(hill).toFixed(2),
      avenue: +renderedRoadWidth(avenue).toFixed(2),
      alley: +renderedRoadWidth(alley).toFixed(2),
      boulevard: +renderedRoadWidth(boulevard).toFixed(2),
      driveway: +renderedRoadWidth(driveway).toFixed(2),
      aisle: +renderedRoadWidth(aisle).toFixed(2),
      grant: +renderedRoadWidth(grantSouth).toFixed(2),
      clay: +renderedRoadWidth(clay).toFixed(2),
      parked: +renderedRoadWidth(grantParked).toFixed(2),
      inferred: +renderedRoadWidth(inferredNarrow).toFixed(2),
    }));
    """)
    out = subprocess.run([NODE, "-e", "\n".join(textwrap.dedent(p) for p in parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    widths = json.loads(out.stdout)

    # The avenue may not reach the alley eight metres away.
    assert widths["avenue"] <= 8.0 + 0.01, widths
    # And it is still a street, not a footpath.
    assert widths["avenue"] >= 4.0, widths
    # The alley keeps its own narrow width; nothing widens it.
    assert widths["alley"] <= 4.0 + 0.01, widths
    # Four stated lanes keep room for four stated lanes even with something seven metres away.
    assert widths["boulevard"] >= 12.0, widths
    # A driveway is one car wide and an aisle two; neither is an eight metre street.
    assert widths["driveway"] <= 3.4 + 0.01, widths
    assert widths["aisle"] <= 6.0 + 0.01, widths
    # The cross street at a junction and the same street carrying on are not neighbours: a
    # measured width survives leaving a crossroads. It was clamped to 4.75, the distance of the
    # way's second point from the node, and the pavement laid from that kerb crossed the road.
    assert abs(widths["grant"] - 7.36) < 0.01, widths
    assert widths["clay"] >= 8.0, widths          # its two-lane cap, not a junction clamp
    # Measured kerb to kerb outranks the lane count; an inferred width does not.
    assert abs(widths["parked"] - 7.36) < 0.01, widths
    assert abs(widths["inferred"] - 4.75) < 0.01, widths
    # A street on the hill over a tunnel is not beside it: the bore keeps its measured 14 m
    # and the street its 12. Each was being clamped to the other's centreline three metres off.
    assert abs(widths["bore"] - 14.0) < 0.01 and abs(widths["hill"] - 12.0) < 0.01, widths


def test_every_roof_use_has_a_stated_frequency_and_variants() -> None:
    """How common each is, written down, rather than a coin flip per building."""
    js = _page_js()
    assert "const ROOF_USE = {" in js
    table = js[js.index("const ROOF_USE = {"):js.index("};", js.index("const ROOF_USE = {"))]
    for archetype in ("residential", "office", "hotel", "industrial"):
        assert archetype in table, archetype
    # Solar is rare in this part of the city and must be stated as rare.
    residential = re.search(r"residential:\s*\[(.*?)\]\s*,\s*\n", table, flags=re.S)
    assert residential, table
    solar = re.search(r'\["solar",\s*([0-9.]+)\]', residential.group(1))
    assert solar and float(solar.group(1)) <= 0.10, residential.group(1)
    # Two to five renderings of each, so a street does not repeat one garden down its length.
    body = _extract("roofGarden", js)
    assert "variant === 0" in body and "variant === 1" in body
    # Decks come from a roof plan: a deck fitted to the roof's own outline with glass railings
    # (wood screens between row houses).
    plan = _extract("planRoof", js)
    assert "roofInset(ring, 1.0)" in plan and "clipRing(" in plan and '"screen" : "glass"' in plan


def test_no_room_is_invented_on_a_roof() -> None:
    """A stair house or a windowed penthouse drawn by chance is a storey the house does not have."""
    js = _page_js()
    plan = _extract("planRoof", js)
    assert "plan.rooms" not in plan and "rooms: []" not in plan and '"penthouse" : "stair"' not in plan
    assert "return plan.deck ? plan : null;" in plan
    assert "ROOM_SHAPES" not in js and "for (const room of plan.rooms)" not in js


def test_a_flat_roof_stands_inside_a_parapet_in_the_house_colours() -> None:
    """The walls run on past a flat roof, capped by a cornice, so the roof is part of the house."""
    js = _page_js()
    assert "const PARAPET = {" in js and "function parapetGeometry(" in js
    build = _extract("buildingMesh", js)
    assert 'if (kind === "building" && !shaped && (!measured || measured.flat)) {' in build
    assert "parapetGeometry(roofRing(feature), hillLift + height, spec, wallColour, trim)" in build
    # Merged with the roofs, so a house shell opening for the walker never hides it.
    # A house's parapet goes with its walls when its shell is drawn (docs/101): in their plane.
    assert "const mesh = new THREE.Mesh(parapet, parapetMaterial());" in build
    assert "if (isHome) mesh.userData.withHomeWalls = true;" in build
    assert 'addMerged("roof", mesh, "building");' in build


def test_no_roof_is_drawn_green() -> None:
    """Haze removal leaves grey roofs leaning green; a roof read through trees is the trees."""
    js = _page_js()
    sat = _extract("roofSaturation", js)
    assert "ROOF_GREEN_HUE" in sat and "ROOF_MAX_SATURATION" in sat
    assert "roofSaturation(hsl.h, hsl.s)" in _extract("correctedRoofColour", js)
    assert "read.green >= ROOF_UNDER_TREES" in _extract("roofFinishFor", js)


def test_mapped_shops_use_the_city_signage_renderer():
    js = _page_js()
    assert "function addShopSeating(" in js
    assert "function addShopfronts(" not in js
    city = (ROOT / "docs/city/view.mjs").read_text()
    assert "buildSignage(THREE, tradeSignage(" in city
    # A designed front carries its own sign and window display: the city draws nothing over it.
    # A designed front draws nothing over itself but the hours on its door (docs/102).
    assert "if (pl.designedFront) {" in city and "if (bay === 0) addDoorHours(g, pl, kind, name, door, door, 0);" in city
    assert "const g = !name ? new THREE.Group() : buildSignage(" in city


def test_every_street_tree_is_instanced_far_and_drawn_in_full_near():
    js = _page_js()
    # One prototype a kind for the far tier; every card for the near one, from the same draws.
    assert 'function treeVariant(kind, detail = "far")' in js
    assert 'const cardShare = detail === "near" ? 1 : 0.65' in js
    assert "if (i < keep) leaves.push(card); else card.dispose();" in js
    # No per-tree LOD objects: the measured trees are instances too, each turned at random.
    assert "new THREE.LOD();\n        lod.position.set(x,base,z);" not in js
    assert "dummy.rotation.set(0, random(i * 7 + kind.length) * Math.PI * 2, 0);" in js
    # Only the measured top height is used (2026-11-25): the kind's drawing scaled evenly to it, no
    # measured crown spread and no crown shaped to the lidar's.
    scale = _extract("treeScale", js)
    assert "return [up, up];" in scale and "crown_m" not in scale
    near = _extract("treeNearBuild", js)
    assert "shapeCrown" not in near and "new THREE.Vector3(t.across, t.up, t.across)" in near
    # Near trees share the far kind's materials: cut at walls and swayed the same.
    assert "new THREE.Mesh(geometry, farPart.material)" in near
    assert "mesh.customDepthMaterial = farPart.userData.treeDepth" in near
    step = _extract("treeNearStep", js)
    assert "TREE_NEAR_ZERO" in step and "mesh.setMatrixAt(i, matrix)" in step
    assert "treeNearStep(at, performance.now()" in js  # an attached region's too


def test_a_tree_opening_is_one_of_the_walks_own_squares():
    js = _page_js()
    plot = _extract("walkSquarePlot", js)
    assert "count % 2 ? Math.floor(at.s) + 0.5 : Math.round(at.s)" in plot
    assert "square * 0.5 + 0.01" in plot
    assert "markStreetSurfacesLaid?.();" in js
    assert "walkSquarePlot(walkSquares, plot)" in js


def test_a_tree_pit_needs_pavement_under_the_tree_not_near_it() -> None:
    """A pit is a hole cut in a footway. On a lawn it is a hole in the grass."""
    js = _page_js()
    stamp = _extract("stampPaved", js)
    # The ribbon's real footprint, walked along and across, rather than a square dilation.
    assert "const along =" in stamp and "const across =" in stamp
    assert "pavedGrid.set(key, top)" in stamp, "the pavement's height is not recorded"
    assert "const PAVED_CELL = 1.5;" in js
    # And the pit sits on the pavement it is cut into, whatever that pavement's kerb height is.
    # (Walk built out over the road has its own heights: asked only where the tree stands on such a bulge.)
    assert "const bulge = onWalkBulge(tx, tz), top = pavementTopAt(tx, tz) ?? (bulge ? pavementSurfaceAt(tx, tz, walkBulgeGrid) : undefined);" in js
    # No pavement square under it: an opening of its own if the ground there is hard, none on grass.
    assert "if (top === undefined) { hardOpening(tree, tx, tz); continue; }" in js
    assert "top + PIT_LIFT_M" in js


def test_the_sun_in_the_sky_is_the_sun_that_lights_the_city() -> None:
    js = _page_js()
    assert "const SUN_AZIMUTH_DEG" in js and "const SUN_ELEVATION_DEG" in js
    assert "sun.position.copy(sunDirection()).multiplyScalar(900);" in js
    sky = _extract("skyTexture", js)
    # The disc is placed from the same two angles the light is.
    assert "SUN_AZIMUTH_DEG / 360" in sky
    assert "SUN_ELEVATION_DEG / 180" in sky
    # Sky, sun, glow and cirrus, and the sky is the background rather than a flat colour.
    assert "scene.background = SKY;" in js
    assert "cirrus" in sky.lower() or "wisp" in sky.lower()


# ---------------------------------------------------------------- bike lanes


#: The lane rules, and everything they lean on.
BIKE_FUNCTIONS = (
    "distanceToSegmentSquared",
    "insideCarriageway",
    "insideStreetCarriageway",
    "addCarriagewaySegment",
    "crosswiseCarriagewayAt",
    "bikeCrossingBreakAt",
    "lerpLonLat",
    "wayLength",
    "densifyWay",
    "offsetWay",
    "trimWay",
    "trimWayEnds",
    "cyclewayIsLane",
    "cyclewaySides",
    "onewaySign",
    "laneFlow",
    "laneCountForWay",
    "nominalRoadWidth",
    "renderedRoadWidth",
    "bikeLaneOffset",
    "bikeLaneCentreLine",
    "indexBikeLaneEnds",
    "indexLaneEnds",
    "laneEndDirection",
    "laneEndsFace",
    "bikeLaneJoinTarget",
    "bikeLaneEndsAt",
    "dashRuns",
    "bikeLaneZones",
)

BIKE_PREAMBLE = PREAMBLE + """
const MIN_RENDER_ROAD_M = 2.8;
const MAX_RENDER_ROAD_M = 24.0;
const MAX_INFERRED_ROAD_M = 16.5;
const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", "divided_half", "tunnel_cut"]);
const SERVICE_ROAD_M = { driveway: 3.4, "drive-through": 3.4, parking_aisle: 6.0 };
function isUndergroundWay(way) { return way.tunnel_kind === "underground"; }
function isTunnelWay(way) { return Boolean(way.tunnel_kind) && way.tunnel_kind !== "underpass"; }
function isRoadTunnel(way) { return way.tunnel_kind === "road"; }
const BIKE_LANE_M = 1.75;
const BIKE_JOIN_M = 2.5;
const BIKE_END_TRIM_M = 2.0;
const BIKE_CROSS_ANGLE_DEG = 25.0;
const BIKE_JOIN_FACING = -0.5;
const BIKE_MIXING_M = 7.6;
const BIKE_KERB_STEP_M = 2.0, BIKE_TAPER_M = 6.0, BIKE_KERB_TRUST_M = 5.0, BIKE_FAR_JOIN_M = 9, BIKE_FAR_SIDE_M = 11.5;
const BIKE_WIDER_M = 2.0, BIKE_DRIFT_MAX_M = 45, BIKE_DRIFT_RATIO = 1.5, BIKE_BOX_STEP_MIN_M = 8;
const bikeLaneStats = { lanes: 0, kerbFollowed: 0, stations: 0, read: 0, farJoins: 0 };
const bikeJoinGrid = new Map();
const BIKE_AREA_CELL = 4.0;
const bikeAreaGrid = new Map();
"""


def _run_bike(js_body: str) -> dict:
    js = _page_js()
    parts = [BIKE_PREAMBLE]
    parts += [_extract(name, js) for name in BIKE_FUNCTIONS]
    parts += [_extract("stampBikeLane", js), _extract("insideBikeLane", js)]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


#: One street carrying one lane, delivered the way OpenStreetMap delivers it: in pieces. Howard
#: Street is twenty ways over a kilometre and every one of them carries the same
#: cycleway:right=track, which is the situation this is a small copy of.
SPLIT_STREET = """
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
function pieces(count, spanM) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const a = i * spanM;
    out.push({ kind: "street", name: "Test Street", road_m: 14.0,
               cycleway_right: "lane",
               points: [asLonLat(a, 0), asLonLat(a + spanM / 2, 0), asLonLat(a + spanM, 0)] });
  }
  return out;
}
"""


def test_a_lane_split_into_pieces_is_still_one_lane() -> None:
    """The gap at every join, which is what "the bike lane cuts out randomly" was.

    Each way used to be pulled back from both of its own ends so as not to run out into a
    crossroads. Most of those ends are not crossroads -- they are where the tagging changed, or
    where a mapper stopped -- so the trim opened a hole in the middle of a continuous lane, once
    per split, and the holes appeared wherever OpenStreetMap happened to have divided the street.
    """
    result = _run_bike(SPLIT_STREET + """
    const ways = pieces(10, 40);            // 400 m of lane in ten forty-metre ways
    indexBikeLaneEnds(ways);
    let drawn = 0;
    let mapped = 0;
    for (const way of ways) {
      const offset = bikeLaneOffset(renderedRoadWidth(way));
      const centre = offsetWay(way.points, -offset);
      mapped += wayLength(centre);
      const [sx, sy] = xy(centre[0][0], centre[0][1]);
      const [ex, ey] = xy(centre[centre.length - 1][0], centre[centre.length - 1][1]);
      const cutStart = bikeLaneEndsAt(sx, -sy) > 1 ? 0 : BIKE_END_TRIM_M;
      const cutEnd = bikeLaneEndsAt(ex, -ey) > 1 ? 0 : BIKE_END_TRIM_M;
      drawn += wayLength(trimWayEnds(centre, cutStart, cutEnd));
    }
    console.log(JSON.stringify({ mapped: +mapped.toFixed(1), drawn: +drawn.toFixed(1) }));
    """)
    # Only the two ends of the whole run are ends. The eighteen interior way-ends are joins, and
    # a join is a fact about the data rather than anything on the ground.
    assert result["mapped"] > 395
    assert result["drawn"] >= result["mapped"] - 2 * 2.0 - 0.5


def test_only_a_lane_that_really_stops_is_pulled_back() -> None:
    """The other half of the same rule: a lane that ends must not run into the crossroads."""
    result = _run_bike(SPLIT_STREET + """
    const ways = pieces(1, 60);
    indexBikeLaneEnds(ways);
    const way = ways[0];
    const centre = offsetWay(way.points, -bikeLaneOffset(renderedRoadWidth(way)));
    const [sx, sy] = xy(centre[0][0], centre[0][1]);
    console.log(JSON.stringify({
      endsHere: bikeLaneEndsAt(sx, -sy),
      mapped: +wayLength(centre).toFixed(1),
      drawn: +wayLength(trimWayEnds(centre, BIKE_END_TRIM_M, BIKE_END_TRIM_M)).toFixed(1),
    }));
    """)
    assert result["endsHere"] == 1          # nothing else reaches it, so it is a real end
    assert abs(result["mapped"] - result["drawn"] - 2 * 2.0) < 0.6


def test_a_lane_ending_at_a_t_junction_is_an_end_not_a_join() -> None:
    """Battery's lane meets Market's cycle track at a right angle. The two ends stand within a
    join's reach of each other, and eased onto each other the one bent across the junction. A
    join is two ends that face each other; ends that meet at an angle are a T, and the lane
    that stops is pulled back from the crossroads like any other."""
    result = _run_bike(SPLIT_STREET + """
    const ways = pieces(1, 60);                       // a lane running east
    const way = ways[0];
    const centre = offsetWay(way.points, -bikeLaneOffset(renderedRoadWidth(way)));
    const [ex, ey] = xy(centre[centre.length - 1][0], centre[centre.length - 1][1]);
    const end = centre[centre.length - 1];
    // A track starting where the lane ends and running north: a T.
    const across = { kind: "cycleway", points: [end, asLonLat(ex, -ey - 30)] };
    // A track starting where the lane ends and carrying on east: the lane continues.
    const onward = { kind: "cycleway", points: [end, asLonLat(ex + 60, -ey)] };
    const dir = laneEndDirection(centre, false);
    indexBikeLaneEnds([...ways, across]);
    const atT = { ends: bikeLaneEndsAt(ex, -ey, ...dir), join: bikeLaneJoinTarget(ex, -ey, ...dir) !== null,
                  blind: bikeLaneEndsAt(ex, -ey) };
    indexBikeLaneEnds([...ways, onward]);
    const on = { ends: bikeLaneEndsAt(ex, -ey, ...dir), join: bikeLaneJoinTarget(ex, -ey, ...dir) !== null };
    console.log(JSON.stringify({ atT, on, dir }));
    """)
    assert result["dir"][0] > 0.99                     # the lane points east at its end
    assert result["atT"]["blind"] >= 2                 # without the direction the T looked like a join
    assert result["atT"]["ends"] == 1 and result["atT"]["join"] is False
    assert result["on"]["ends"] >= 2 and result["on"]["join"] is True


def test_a_street_crossing_the_lane_is_a_crossing_and_a_bend_is_not() -> None:
    """Where the green stops, and why it is not simply "wherever a road is".

    A lane is inside its own carriageway for every metre of its length, so insideCarriageway
    cannot find a junction. What marks one is a carriageway lying across the lane rather than
    along it -- and a street that merely bends is still the same street.
    """
    result = _run_bike("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    // East-west street, and one north-south street crossing it at x = 100.
    for (let x = -200; x < 300; x += 20) addCarriagewaySegment(x, 0, x + 20, 0, 7.0);
    for (let z = -200; z < 200; z += 20) addCarriagewaySegment(100, z, 100, z + 20, 6.0);
    const along = 0;                                   // bearing of the east-west street
    console.log(JSON.stringify({
      atTheJunction: crosswiseCarriagewayAt(100, 5.0, along, 0.2),
      midBlock: crosswiseCarriagewayAt(40, 5.0, along, 0.2),
      farSide: crosswiseCarriagewayAt(160, 5.0, along, 0.2),
      // The same point asked about by the crossing street itself: its own carriageway runs
      // along it, and the east-west one runs across it, so this is a junction for it too.
      askedTheOtherWay: crosswiseCarriagewayAt(100, 5.0, Math.PI / 2, 0.2),
    }));
    """)
    assert result["atTheJunction"] is True
    assert result["midBlock"] is False
    assert result["farSide"] is False
    assert result["askedTheOtherWay"] is True


def test_the_lane_is_lane_then_mixing_then_crossing_through_a_junction() -> None:
    """The three treatments, in the order a rider meets them.

    Solid lines down the block; the line between the lane and the traffic broken for the
    twenty-five feet in which right-turning traffic has to cross it; no lines at all across the
    mouth of the junction, where the lane has no priority and San Francisco paints a crossbike.
    """
    result = _run_bike("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    for (let x = -200; x < 300; x += 20) addCarriagewaySegment(x, 0, x + 20, 0, 7.0);
    for (let z = -200; z < 200; z += 20) addCarriagewaySegment(100, z, 100, z + 20, 6.0);
    const lane = [];
    for (let x = 0; x <= 200; x += 2) lane.push(asLonLat(x, 5.0));
    const runs = bikeLaneZones(lane);
    const metres = { lane: 0, mixing: 0, crossing: 0 };
    for (const run of runs) metres[run.label] += wayLength(run.points);
    console.log(JSON.stringify({
      order: runs.map((r) => r.label),
      metres: Object.fromEntries(Object.entries(metres).map(([k, v]) => [k, Math.round(v)])),
    }));
    """)
    # Ordinary lane, then a mixing zone, the junction, another mixing zone, ordinary lane.
    assert result["order"] == ["lane", "mixing", "crossing", "mixing", "lane"]
    # The crossing is about as wide as the street it crosses, and each mixing zone is the
    # MUTCD's twenty-five feet.
    assert 8 <= result["metres"]["crossing"] <= 16
    assert 6 <= result["metres"]["mixing"] / 2 <= 10


def test_a_t_junction_keeps_the_bike_lane_continuous() -> None:
    """A side street turning through the lane is not the same as a four-way crossing.

    At a four-way junction the bike lane breaks at the end of the block. At a T-junction the
    tagged lane usually carries through and turning cars cross it, so a one-sided cross street
    must not turn the lane into crossbike dashes.
    """
    result = _run_bike("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    for (let x = -100; x < 220; x += 20) addCarriagewaySegment(x, 0, x + 20, 0, 7.0);
    for (let z = 5; z < 180; z += 20) addCarriagewaySegment(100, z, 100, z + 20, 6.0);
    const lane = [];
    for (let x = 0; x <= 200; x += 2) lane.push(asLonLat(x, 5.0));
    const runs = bikeLaneZones(lane);
    console.log(JSON.stringify({ order: runs.map((r) => r.label) }));
    """)
    assert result["order"] == ["lane"]


def test_a_lane_rounding_a_same_street_bend_is_not_a_crossbike() -> None:
    """A sharp curve is not an intersection with itself.

    The crossing detector reads carriageway angle, which is right at real intersections but
    wrong at bends unless the street's own carriageway is ignored. Otherwise the green lane
    breaks into crossbike dashes at exactly the corners where it should curve continuously.
    """
    result = _run_bike("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    const way = { kind: "street", road_m: 14.0, cycleway_right: "lane",
      points: [asLonLat(0, 0), asLonLat(60, 0), asLonLat(60, 60)] };
    for (let i = 1; i < way.points.length; i += 1) {
      const [ax, ay] = xy(way.points[i - 1][0], way.points[i - 1][1]);
      const [bx, by] = xy(way.points[i][0], way.points[i][1]);
      addCarriagewaySegment(ax, -ay, bx, -by, 7.0, way);
    }
    const lane = densifyWay(offsetWay(way.points, -bikeLaneOffset(renderedRoadWidth(way))), 2.0);
    const runs = bikeLaneZones(lane, way);
    console.log(JSON.stringify({ order: runs.map((r) => r.label) }));
    """)
    assert result["order"] == ["lane"], result


def test_a_dashed_marking_is_cut_at_the_pattern_not_sampled_by_it() -> None:
    """Why the crossbike came out as bare asphalt with one stray block in it.

    The lane is densified every two metres and a crossbike is 0.9 m of paint to 0.9 m of road.
    Keeping or dropping whole segments against that cycle aliases: segment after segment landed
    in a gap. Cut at the pattern, half the run is painted whatever the samples happen to be.
    """
    result = _run_bike("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    const out = {};
    for (const step of [2.0, 5.0, 0.5]) {
      const pts = [];
      for (let x = 0; x <= 40; x += step) pts.push(asLonLat(x, 0));
      const runs = dashRuns(pts, 0.9, 0.9);
      out[String(step)] = {
        painted: +runs.reduce((s, r) => s + wayLength(r), 0).toFixed(2),
        blocks: runs.length,
        longest: +Math.max(...runs.map((r) => wayLength(r))).toFixed(2),
      };
    }
    console.log(JSON.stringify(out));
    """)
    for step, got in result.items():
        # Half the forty metres, however the polyline was sampled.
        assert abs(got["painted"] - 20.0) < 1.2, (step, got)
        # And no block is longer than the mark it is meant to be.
        assert got["longest"] <= 0.95, (step, got)


def test_nothing_else_is_laid_inside_a_bike_lane() -> None:
    """The tree pit rule. A pit belongs to the footway and a lane belongs to the carriageway."""
    result = _run_bike(SPLIT_STREET + """
    const ways = pieces(1, 100);
    indexBikeLaneEnds(ways);
    const way = ways[0];
    const offset = bikeLaneOffset(renderedRoadWidth(way));
    console.log(JSON.stringify({
      onTheLane: insideBikeLane(50, offset, 0.15),
      justOutside: insideBikeLane(50, offset + BIKE_LANE_M, 0.15),
      onThePavement: insideBikeLane(50, 9.5, 0.15),
      elsewhere: insideBikeLane(50, -40, 0.15),
    }));
    """)
    assert result["onTheLane"] is True
    assert result["justOutside"] is False
    assert result["onThePavement"] is False
    assert result["elsewhere"] is False


# ---------------------------------------------------------------- the tile tree


TILE_PREAMBLE = """
// The tree's own decisions, with the scene stubbed: what refines, what stays up, what is
// fetched first. No THREE, no network -- these are the rules, not the rendering.
const TILES = new Map();
let VIEW = { fov: 50, position: { x: 0, y: 0, z: 0 } };
const camera = VIEW;
const renderer = { domElement: { clientHeight: 900 } };
let inView = () => true;
function tileInView(tile) { return inView(tile); }
const asked = [];
function requestTile(tile, screenError, onScreen = true, aheadness = 0, eye = camera) {
  asked.push({ id: tile.id, priority: tilePriority(tile, screenError, onScreen, aheadness, eye) });
}
let motion = { x: 0, z: 0 };
function tileAheadness(tile, eye = camera) {
  if (!motion.x && !motion.z) return 0;
  const dx = tile.cx - eye.position.x, dz = tile.cz - eye.position.z;
  const len = Math.hypot(dx, dz) || 1;
  return (dx / len) * motion.x + (dz / len) * motion.z;
}
function tile(id, depth, error, cx, cz, radius, children, state) {
  const t = { id, depth, error, cx, cy: 0, cz, radius, children: children || [], state: state || "unavailable" };
  TILES.set(id, t);
  return t;
}
"""


def _run_tiles(js_body: str) -> dict:
    js = _page_js()
    names = ("tileFocalPx", "tileScreenErrorPx", "tilePriority", "tileHasContent",
             "tilePending", "tileRect", "tileRingDistance", "tileFillDepth", "tileRingDepth", "selectTiles",
             "tileHeldByCity")
    parts = [TILE_PREAMBLE]
    parts.append(re.search(r"const TILE_MAX_SCREEN_ERROR_PX = [0-9.]+;", js).group(0))
    for constant in ("TILE_FULL_DEPTH", "TILE_CORE_DEPTH", "TILE_FULL_RING_M", "TILE_CORE_RING_M",
                     "TILE_FILL_FAR_DEPTH"):
        parts.append(re.search(rf"const {constant} = [0-9.]+;", js).group(0))
    # The rings are off unless a test turns them on: up high, the screen-error rule alone.
    parts.append("const tileFocus = { x: 0, y: 0, z: 0 };\nlet tileRingsActive = false;")
    # The region's fill, empty unless a test grows it; the zoom at the street.
    parts.append("const tileFill = { rect: null, radius: 0 };\nlet zoomTier = 4;")
    # Explore (no City area held), and the fill's geometry well under its share.
    parts.append("let cityLock = null, tileGeometryResident = 0;\nconst TILE_FILL_GEOMETRY_BYTES = 300 * 1048576;")
    parts += [_extract(name, js) for name in names]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_a_tile_refines_by_the_pixels_it_is_wrong_by_not_by_how_far_away_it_is() -> None:
    """The whole point of the hierarchy. A tile is asked what its own error would look like
    from where the camera is -- error times focal over distance -- and refines only when that
    is more than a few pixels. So the same tile is good enough at ten kilometres and not at
    one, and a coarser tile refines sooner than a finer one at the same distance."""
    result = _run_tiles("""
    const coarse = tile("1/0/0", 1, 25.0, 0, 0, 100, []);
    const fine = tile("6/0/0", 6, 1.2, 0, 0, 100, []);
    const at = (d) => { VIEW.position = { x: 0, y: 0, z: d }; };
    const errors = {};
    for (const d of [200, 1000, 8000, 30000]) {
      at(d + 100);
      errors[d] = { coarse: +tileScreenErrorPx(coarse).toFixed(2), fine: +tileScreenErrorPx(fine).toFixed(2) };
    }
    console.log(JSON.stringify({ errors, focal: +tileFocalPx().toFixed(1) }));
    """)
    focal = result["focal"]
    assert 950 < focal < 980                       # 900 px at 50 degrees
    errors = result["errors"]
    # Inversely with distance, exactly.
    assert errors["200"]["coarse"] == pytest.approx(errors["1000"]["coarse"] * 5, rel=0.02)
    # The coarse tile is over budget at a kilometre and under it at thirty; the fine one is
    # under budget at a kilometre -- which is why the skyline is enough from far off.
    assert errors["1000"]["coarse"] > 3.0 and errors["30000"]["coarse"] < 3.0
    assert errors["1000"]["fine"] < 3.0 and errors["200"]["fine"] > 3.0


def test_near_the_ground_the_walkers_block_and_its_neighbours_load_in_full_whichever_way_it_faces() -> None:
    """The simplified rule near the walker. The finest tiles within the full ring are wanted
    even off screen; beyond it, out to the core ring, nothing finer than core building shapes,
    however much the screen error asks for; and up high the screen-error rule is unchanged."""
    result = _run_tiles("""
    // A depth-5 tile over the walker, its depth-6 child, and that child's depth-7/8 descendants.
    const r = (x0, z0, x1, z1) => [x0, z0, x1, z1];
    const t5 = tile("5/0/0", 5, 3.0, 0, 0, 1700, ["6/0/0", "6/9/9"]); t5.rect = r(-1200, -1200, 1200, 1200);
    const near6 = tile("6/0/0", 6, 1.2, 0, 0, 860, ["7/0/0"]); near6.rect = r(-600, -600, 600, 600);
    const far6 = tile("6/9/9", 6, 1.2, 1000, 0, 860, ["7/9/9"]); far6.rect = r(700, -600, 1900, 600);
    const near7 = tile("7/0/0", 7, 0.5, 0, 0, 430, ["8/0/0"]); near7.rect = r(-300, -300, 300, 300);
    const far7 = tile("7/9/9", 7, 0.5, 1000, 0, 430, []); far7.rect = r(850, -300, 1450, 300);
    const near8 = tile("8/0/0", 8, 0.15, 0, 0, 215, []); near8.rect = r(-150, -150, 150, 150);
    for (const t of TILES.values()) t.state = "cpu";
    inView = (t) => t.id !== "8/0/0" && t.id !== "7/0/0";   // the walker faces away from its block
    VIEW.position = { x: 0, y: 2, z: 0 };
    const draw = () => { const out = []; selectTiles(t5, out); return out.map((t) => t.id).sort(); };
    tileRingsActive = true;
    const rings = draw();
    tileRingsActive = false;
    const high = draw();
    console.log(JSON.stringify({ rings, high }));
    """)
    # Its own block in full though it is behind the camera; the far tile only as core shapes.
    assert result["rings"] == ["6/9/9", "8/0/0"], result
    # With the rings off, what is off screen is not drawn and the far tile refines by error.
    assert "8/0/0" not in result["high"], result


def test_the_region_fill_brings_the_finest_tiles_out_past_the_rings_leaning_the_way_you_go() -> None:
    """Once the window round the walker is built, the region fills at its finest depth a ring
    at a time (growTileFill): a tile inside the fill's radius and the region is drawn to the
    finest depth even off screen; past the radius, or outside the region, the rings decide;
    ahead of a moving walker counts nearer; and right out over the region it is still filled,
    a depth up (the houses' colours, streets and pavements, without the lane paint)."""
    result = _run_tiles("""
    const far = tile("8/9/9", 8, 0.15, 900, 0, 215, []); far.rect = [750, -150, 1050, 150];
    const behind = tile("8/1/1", 8, 0.15, -900, 0, 215, []); behind.rect = [-1050, -150, -750, 150];
    const out = tile("8/7/7", 8, 0.15, 3000, 0, 215, []); out.rect = [2850, -150, 3150, 150];
    tileFill.rect = [-1200, -1200, 1200, 1200];
    const depths = () => [far, behind, out].map((t) => tileFillDepth(t));
    const result = {};
    tileFill.radius = 500; result.small = depths();
    motion = { x: 1, z: 0 }; result.moving = depths();
    motion = { x: 0, z: 0 }; tileFill.radius = 800; result.grown = depths();
    zoomTier = 0; result.bay = depths();
    console.log(JSON.stringify(result));
    """)
    # 750 m off: not within 500 m standing still, but ahead of a walker moving its way it is,
    # and the one behind is not; at 800 m both; never a tile outside the region.
    assert result["small"] == [None, None, None]
    assert result["moving"] == [8, None, None]
    assert result["grown"] == [8, 8, None]
    assert result["bay"] == [7, 7, None]


def test_a_parent_stays_drawn_until_every_child_on_screen_has_its_geometry() -> None:
    """What makes the swap silent. A tile whose error is too big wants its children, but until
    each child that is actually on screen has been built the parent is what is drawn -- and
    the moment they are all there, the parent goes and the children are drawn instead. Drawing
    the children as they arrive is how a hole opens and fills in, one quarter at a time."""
    result = _run_tiles("""
    const parent = tile("1/0/0", 1, 25.0, 0, 0, 500, ["2/0/0", "2/1/0", "2/0/1", "2/1/1"]);
    for (const id of parent.children) tile(id, 2, 15.0, 0, 0, 250, []);
    VIEW.position = { x: 0, y: 0, z: 900 };       // close enough that 25 m of error is too much
    const steps = [];
    const draw = () => { const out = []; selectTiles(parent, out); return out.map((t) => t.id); };
    steps.push({ when: "nothing loaded", drawn: draw(), asked: asked.map((a) => a.id) });
    TILES.get("2/0/0").state = "cpu";
    TILES.get("2/1/0").state = "cpu";
    steps.push({ when: "half loaded", drawn: draw() });
    for (const id of parent.children) TILES.get(id).state = "cpu";
    steps.push({ when: "all loaded", drawn: draw() });
    // A child that is off screen need not be there for the others to be drawn.
    for (const id of parent.children) TILES.get(id).state = "unavailable";
    TILES.get("2/0/0").state = "cpu";
    inView = (t) => t.id !== "2/1/0" && t.id !== "2/0/1" && t.id !== "2/1/1";
    steps.push({ when: "only the visible child loaded", drawn: draw() });
    console.log(JSON.stringify({ steps }));
    """)
    steps = {s["when"]: s for s in result["steps"]}
    assert steps["nothing loaded"]["drawn"] == ["1/0/0"]
    assert sorted(steps["nothing loaded"]["asked"]) == ["2/0/0", "2/0/1", "2/1/0", "2/1/1"]
    assert steps["half loaded"]["drawn"] == ["1/0/0"], "half the children is still the parent"
    assert sorted(steps["all loaded"]["drawn"]) == ["2/0/0", "2/0/1", "2/1/0", "2/1/1"]
    assert steps["only the visible child loaded"]["drawn"] == ["2/0/0"]


def test_empty_streamed_tile_layer_never_adds_undefined() -> None:
    """Three.js add() with no arguments logs an invalid-object error."""
    js = _page_js()
    helper = _extract("addTileMeshes", js)
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", "\n".join([
            helper,
            "const calls = [];",
            "const group = {add(...meshes) { if (!meshes.length) throw Error('empty add'); calls.push(meshes); }};",
            "addTileMeshes(group, []);",
            "addTileMeshes(group, [{isObject3D: true}]);",
            "console.log(JSON.stringify({calls: calls.length, count: calls[0].length}));",
        ])],
        capture_output=True, text=True, timeout=30,
    )
    assert run.returncode == 0, run.stderr
    assert json.loads(run.stdout) == {"calls": 1, "count": 1}
    build = _extract("buildTile", js)
    assert "group.add(...tile" not in build


def test_every_road_in_a_tile_is_its_own_ribbon_not_stitched_to_the_first() -> None:
    """One buffer a tile, so a road's triangles have to be indexed from where its own vertices
    start. Indexed from zero, the first road was a road and every other one was a sliver
    stitched back to its first two vertices -- which from above is a city with no streets in
    it, and from the side a few black streaks across the bay."""
    js = _page_js()
    body = _extract("tileRoads", js)
    parts = ["const TILE_GROUND_Y = 0;\nconst TILE_ROAD_Y = 0.15;\n"
             "function tileOwnGround() { return false; }\nfunction earthDrop() { return 0; }\n"
             # With no region drawn in full, every station is outside it: one run, whole.
             "const TILE_OWN_BOX = null;\n",
             _extract("tileOutsideRuns", _page_js()),
             """
function tileNormals() {}
const THREE = { BufferGeometry: class { constructor() { this.attributes = {}; }
                  setAttribute(n, a) { this.attributes[n] = a; }
                  setIndex(i) { this.index = i; } computeVertexNormals() {} computeBoundingSphere() {} },
                Float32BufferAttribute: class { constructor(a) { this.array = a; } },
                Mesh: class { constructor(g) { this.geometry = g; } } };
""", body, """
// Two separate roads, four vertices each, in one tile.
const f = { x0: 0, y0: 0, sx: 0.01, sy: 0.01 };
const rows = [[1000, 0, 0, 10000, 0], [1000, 0, 50000, 10000, 50000]];   // two centrelines with a width
const out = tileRoads(rows, f, () => -122.4, () => 37.8, {});
const g = out[0].geometry;
const pos = g.attributes.position.array, idx = g.index;
// Every index has to point at a vertex of the road it belongs to.
let crossed = 0;
for (let t = 0; t < idx.length; t += 3) {
  const rowsOf = [idx[t], idx[t + 1], idx[t + 2]].map((v) => (v < 4 ? 0 : 1));
  if (rowsOf[0] !== rowsOf[1] || rowsOf[1] !== rowsOf[2]) crossed += 1;
}
console.log(JSON.stringify({ vertices: pos.length / 3, triangles: idx.length / 3, crossed,
                             maxIndex: Math.max(...idx) }));
"""]
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    assert result["vertices"] == 8, result          # two roads, two vertices a station
    assert result["triangles"] == 4, result          # two triangles each
    assert result["maxIndex"] == 7, result           # the second road's own vertices are used
    assert result["crossed"] == 0, "a triangle stitched across two roads is a sliver"


def test_tile_building_wall_indices_never_become_wall_elevations() -> None:
    """A building wall has two coordinate systems: metres for vertex positions and integer
    offsets for triangle indices.  Reusing ``base`` for both made each successive wall begin
    at y=0, 4, 8... vertices, stretching later buildings into the sky.  Exercise multiple
    buildings so this fails as soon as a vertex offset leaks into a y coordinate."""
    js = _page_js()
    body = _extract("tileBuildings", js)
    parts = ["""
const TILE_GROUND_Y = 7;
const TILE_ARCHETYPES = ["residential"];
function tileOwnGround() { return false; }
function earthDrop() { return 2; }
const THREE = {
  Color: class {
    constructor() { this.r = 0.5; this.g = 0.5; this.b = 0.5; }
    setHex() { return this; }
    clone() { const c = new THREE.Color(); c.r = this.r; c.g = this.g; c.b = this.b; return c; }
    multiplyScalar(n) { this.r *= n; this.g *= n; this.b *= n; return this; }
  },
  Vector2: class { constructor(x, y) { this.x = x; this.y = y; } },
  ShapeUtils: { triangulateShape() { return []; }, isClockWise() { return false; } },
  BufferGeometry: class {
    constructor() { this.attributes = {}; }
    setAttribute(n, a) { this.attributes[n] = a; }
    setIndex(i) { this.index = i; }
    computeVertexNormals() {}
    computeBoundingSphere() {}
  },
  Float32BufferAttribute: class { constructor(a) { this.array = a; } },
  Mesh: class { constructor(g) { this.geometry = g; } },
};
""", body, """
const f = { x0: 0, y0: 0, sx: 0.01, sy: 0.01 };
const square = (x) => [1000, 0x998877, 0,
  x, 0, x + 1000, 0, x + 1000, 1000, x, 1000, x, 0];
const out = tileBuildings([square(0), square(3000)], f, () => -122.4, () => 37.8, {});
const pos = out[0].geometry.attributes.position.array;
const ys = pos.filter((_, i) => i % 3 === 1);
const bottoms = [];
for (let wall = 0; wall < ys.length / 4; wall += 1) {
  bottoms.push(ys[wall * 4], ys[wall * 4 + 1]);
}
console.log(JSON.stringify({ bottoms: [...new Set(bottoms)], minY: Math.min(...ys),
                             maxY: Math.max(...ys), vertices: ys.length }));
"""]
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    assert result["vertices"] == 32, result          # two four-wall buildings
    assert result["bottoms"] == [5], result          # TILE_GROUND_Y minus earth drop
    assert result["minY"] == 5, result
    assert result["maxY"] == 15, result              # ground plus ten-metre height


def test_a_tile_line_remains_complete_for_dynamic_fragment_ownership() -> None:
    """Inside the region this page draws in full the street renderer already has the real
    thing, so a tile's copy of it has to stop at the boundary. Kept or dropped by its first
    vertex alone, every street and footway that crossed the boundary was drawn whole -- a
    second carriageway over the real one. Ownership now clips fragments using a shared,
    moving rectangle: keep geometry complete so moving that rectangle needs no rebuild.
    test_streaming_regressions checks the actual composed shader and moving uniform."""
    js = _page_js()
    parts = ["""
const TILE_GROUND_Y = 0;
const TILE_ROAD_Y = 0.15;
function earthDrop() { return 0; }
let TILE_OWN_BOX = [0, 0, 1, 1];          // the region drawn in full: 0..1 in lon and lat
function tileNormals() {}
const THREE = { BufferGeometry: class { constructor() { this.attributes = {}; }
                  setAttribute(n, a) { this.attributes[n] = a; }
                  setIndex(i) { this.index = i; } computeVertexNormals() {} computeBoundingSphere() {} },
                Float32BufferAttribute: class { constructor(a) { this.array = a; } },
                Mesh: class { constructor(g) { this.geometry = g; } } };
"""]
    parts += [_extract(name, js) for name in ("tileOwnGround", "tileOutsideRuns", "tileRoads")]
    parts.append("""
const f = { x0: 0, y0: 0, sx: 0.01, sy: 0.01 };
const lonOf = (cm) => cm / 100, latOf = (cm) => cm / 100;
const xsOf = (rows) => {
  const out = tileRoads(rows, f, lonOf, latOf, {});
  if (!out.length) return [];
  const pos = out[0].geometry.attributes.position.array;
  const xs = [];
  for (let i = 0; i < pos.length; i += 3) xs.push(+pos[i].toFixed(2));
  return xs;
};
// A centreline running from lon 5 through the region and out to lon -6.
const ribbon = xsOf([[1000, 500, 50, 300, 50, 50, 50, -300, 50, -600, 50]]);
// The same in the measured-kerb form: [0, lx, ly, rx, ry, ...].
const strip = xsOf([[0, 500, 40, 500, 60, 300, 40, 300, 60, 50, 40, 50, 60,
                     -300, 40, -300, 60, -600, 40, -600, 60]]);
console.log(JSON.stringify({ ribbon, strip }));
""")
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    for name in ("ribbon", "strip"):
        xs = result[name]
        assert xs, f"{name}: the parts outside the region are still drawn"
        assert any(0 <= x <= 1 for x in xs), (name, xs)  # retained, but masked by the shader
        assert max(xs) > 1 and min(xs) < 0, f"{name}: both sides of the region are kept"


def test_a_tile_with_no_children_is_drawn_however_wrong_it_is() -> None:
    """The floor. Past the deepest tile that was built there is nothing better to ask for, and
    the answer is to draw what there is -- never to draw nothing, which is the hole this whole
    structure exists to close."""
    result = _run_tiles("""
    const leaf = tile("6/0/0", 6, 1.2, 0, 0, 150, []);
    VIEW.position = { x: 0, y: 0, z: 155 };        // a metre away: wrong by hundreds of pixels
    const out = [];
    selectTiles(leaf, out);
    console.log(JSON.stringify({ error: Math.round(tileScreenErrorPx(leaf)), drawn: out.map((t) => t.id) }));
    """)
    assert result["error"] > 100
    assert result["drawn"] == ["6/0/0"]


def test_what_is_ahead_and_visibly_wrong_is_fetched_before_what_is_behind() -> None:
    """The order things are asked for. A tile on screen that is about to be visibly wrong beats
    an equally distant one behind you; the way you are moving is worth something; and distance
    only breaks ties. Fetching nearest-first alone sent the six slots to the square you were
    leaving."""
    result = _run_tiles("""
    VIEW.position = { x: 0, y: 0, z: 0 };
    motion = { x: 1, z: 0 };                        // moving east
    const ahead = tile("6/1/0", 6, 1.2, 1000, 0, 150, []);
    const behind = tile("6/0/0", 6, 1.2, -1000, 0, 150, []);
    const far = tile("6/2/0", 6, 1.2, 4000, 0, 150, []);
    const score = (t, err, onScreen) => +tilePriority(t, err, onScreen, tileAheadness(t)).toFixed(2);
    console.log(JSON.stringify({
      aheadOnScreen: score(ahead, 8, true),
      behindOnScreen: score(behind, 8, true),
      aheadOffScreen: score(ahead, 8, false),
      aheadButFine: score(ahead, 0.5, true),
      farAhead: score(far, 8, true),
    }));
    """)
    assert result["aheadOnScreen"] > result["behindOnScreen"], "the way you are going comes first"
    assert result["aheadOnScreen"] > result["aheadOffScreen"], "what is on screen comes first"
    assert result["aheadOnScreen"] > result["aheadButFine"], "what is about to be wrong comes first"
    assert result["aheadOnScreen"] > result["farAhead"], "distance breaks the tie"


# ---------------------------------------------------------------- the ground stack


def test_no_two_ground_layers_share_a_plane() -> None:
    """The glitch at the swimming pool, as a rule rather than as a picture.

    The paved frontage went in at ``YARD_Y + 0.004`` and PARK_Y was 0.020, so the two were the
    same number and neither file said so. Wherever a parcel and a park overlapped -- Joe DiMaggio
    Playground is one lot, laid over the whole block -- two large flat polygons occupied one
    plane and the depth buffer chose between them per pixel: green tearing through grey in
    stripes, across a playground, with nothing in either source to point at.
    """
    js = _page_js()
    declared = dict(re.findall(r"^const ([A-Z_]+_Y) = ([0-9.]+);", js, re.M))
    # The stack this is about is the one the page checks at load: the layers laid on the
    # region's own ground. The tile tree has a stack of its own (TILE_*), on the atlas's
    # surface and a couple of metres below this one -- a different plane, not a rival for it.
    stack = {name: value for name, value in declared.items()
             if name in _page_js().split("const GROUND_STACK = {")[1].split("};")[0]}
    for name in ("YARD_Y", "SERVICE_YARD_Y", "PARK_Y", "FRONT_WALK_Y", "COURT_Y",
                 "COURT_LINE_Y"):
        assert name in stack, f"{name} is not declared as its own height"
    assert not any(name.startswith("TILE_") for name in stack), "the tile tree is not this stack"
    heights = {name: float(value) for name, value in stack.items()}
    assert len(set(heights.values())) == len(heights), (
        f"two ground layers share a height: {sorted(heights.items(), key=lambda kv: kv[1])}")
    # Every one of them is under the carriageway's own top, and separated enough to resolve.
    ordered = sorted(heights.values())
    assert ordered[-1] < 0.06
    assert min(b - a for a, b in itertools.pairwise(ordered)) >= 0.002
    # And the page checks it too, at load, rather than trusting this test to be run.
    assert "const GROUND_STACK = {" in js
    assert "are both at" in js


def test_a_tree_pit_is_square_to_the_pavement_it_is_cut_into() -> None:
    """A pit is an opening left in the paving, and paving is laid square to the kerb.

    Each was being turned by up to five degrees at random, which reads as a brown square dropped
    on the pavement rather than as a hole in it -- and the pit next to it was turned differently.
    """
    js = _page_js()
    assert "const pavedBearing = new Map();" in js
    assert "function pavementBearingAt(x, z)" in js
    assert "const bearing = pavementBearingAt(tx, tz);" in js
    # No random turn left anywhere in the pit block.
    pit = js[js.index("// ---- tree pits ----"):js.index("// Trees, one instanced mesh per")]
    assert "random(" not in pit, "the pit is still being turned by a die roll"
    # And the whole pit is tested against the roadway, not only the tree in the middle of it.
    assert "q.every(([x,z])=>pavementSurfaceAt(x,z)!==null && !insideCarriageway(x,z,0)" in pit
    assert "insideBikeLane(x,z" in pit


#: A stand-in for THREE.Color that behaves the way the page's does.
#:
#: This matters more than it looks. three.js runs with colour management on, so a Color holds
#: linear-light channels and ``getHSL`` answers in linear unless it is told which space to use --
#: and linear lightness is nothing like sRGB lightness: #3f5670 is 0.34 in one and 0.11 in the
#: other. The first version of this shim was plain sRGB, so it agreed with a lift that was
#: reading linear lightness against an sRGB floor and pronounced it correct. A test whose stand-in
#: is easier than the real thing tests the stand-in.
THREE_COLOR_SHIM = """
const SRGBColorSpace = "srgb";
const LinearSRGBColorSpace = "srgb-linear";
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSRGB = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
class Color {
  constructor(hex) { if (hex !== undefined) this.setHex(hex); }
  setHex(hex) {
    this.r = toLinear(((hex >> 16) & 255) / 255);
    this.g = toLinear(((hex >> 8) & 255) / 255);
    this.b = toLinear((hex & 255) / 255);
    return this;
  }
  getHex() {
    const c = (v) => Math.max(0, Math.min(255, Math.round(toSRGB(v) * 255)));
    return (c(this.r) << 16) | (c(this.g) << 8) | c(this.b);
  }
  _channels(space) {
    return space === SRGBColorSpace
      ? [toSRGB(this.r), toSRGB(this.g), toSRGB(this.b)]
      : [this.r, this.g, this.b];
  }
  getHSL(out, space = LinearSRGBColorSpace) {
    const [r, g, b] = this._channels(space);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    out.h = h; out.s = s; out.l = l;
    return out;
  }
  setHSL(h, s, l, space = LinearSRGBColorSpace) {
    const f = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3);
    }
    if (space === SRGBColorSpace) { r = toLinear(r); g = toLinear(g); b = toLinear(b); }
    this.r = r; this.g = g; this.b = b;
    return this;
  }
}
const THREE = { Color, SRGBColorSpace, LinearSRGBColorSpace };
"""


def _run_colour(js_body: str, *names: str) -> dict:
    js = _page_js()
    parts = [THREE_COLOR_SHIM]
    parts += [_extract(name, js) for name in names]
    for constant in ("SAMPLED_LIGHTNESS_FLOOR", "ROOF_LIGHTNESS_FLOOR", "NEAR_BLACK"):
        found = re.search(rf"const {constant} = [0-9.]+;", js)
        assert found, f"{constant} is gone"
        parts.append(found.group(0))
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_a_sampled_facade_colour_is_lifted_off_the_floor_but_not_repainted() -> None:
    """What a street photograph measures about a wall is its hue, not its exposure.

    Street-level frames are exposed for the sky above the street, so facades come back dark: of
    the 3,518 colours sampled off this corridor's own photographs, 1,135 were under 0.30
    lightness and the darkest was zero. The lift moves only that end, and only the lightness.
    """
    result = _run_colour("""
      const lightness = (hex) => { const o = {}; new THREE.Color(hex).getHSL(o, THREE.SRGBColorSpace); return o; };
      const out = {};
      for (const [name, hex] of [["black", 0x000000], ["dark", 0x52625b],
                                 ["mid", 0x8a7f6c], ["pale", 0xe8e0d2]]) {
        const was = lightness(hex);
        const now = lightness(liftSampledColour(hex));
        out[name] = { l0: +was.l.toFixed(3), l1: +now.l.toFixed(3),
                      h0: +was.h.toFixed(3), h1: +now.h.toFixed(3),
                      s0: +was.s.toFixed(3), s1: +now.s.toFixed(3) };
      }
      console.log(JSON.stringify(out));
    """, "liftSampledColour")
    # Nothing in this city is black, and the floor is a floor in the space it is written in.
    assert result["black"]["l1"] >= 0.33
    # The dark end is lifted...
    assert result["dark"]["l1"] > result["dark"]["l0"] + 0.05
    # ...and what the photographs agree is pale is left exactly as it was. This is the assertion
    # the linear-space version could not have passed: reading a linear lightness against an sRGB
    # floor lifted even a pale wall.
    assert abs(result["pale"]["l1"] - result["pale"]["l0"]) < 1e-3
    assert result["mid"]["l1"] >= result["mid"]["l0"] - 1e-3
    # Hue and saturation are the measurement and survive. The tolerance is one 8-bit step.
    for name in ("dark", "mid", "pale"):
        assert abs(result[name]["h1"] - result[name]["h0"]) < 0.01, name
        assert abs(result[name]["s1"] - result[name]["s0"]) < 0.02, name


def test_a_near_black_sample_is_not_lifted_into_a_bright_colour() -> None:
    """A pale tower in its own shade was read #161a2b, and stood bright blue; the clearer sample of the two is taken."""
    result = _run_colour("""
      const of = (hex) => { const o = {}; new THREE.Color(hex).getHSL(o, THREE.SRGBColorSpace); return o; };
      console.log(JSON.stringify({ tower: of(liftSampledColour(0x161a2b)).s, wall: of(0x161a2b).s,
        clear: clearerSample(0x161a2b, 0x706c6a), kept: clearerSample(0x52625b, 0xe8e0d2), only: clearerSample(undefined, 5),
        sky: clearerSample(0x609ee3, 0x767164), alone: of(clearerSample(0x609ee3)).s, blue: clearerSample(0x4a6178, 0x767164) }));
    """, "clearerSample", "liftSampledColour")
    assert result["tower"] < 0.15 < 0.3 < result["wall"]
    assert (result["clear"], result["kept"], result["only"]) == (0x706C6A, 0x52625B, 5)
    # A garage was read #609ee3, the sky's blue over it; a house painted a quiet blue keeps it.
    assert (result["sky"], result["blue"]) == (0x767164, 0x4A6178) and result["alone"] < 0.25


def test_the_lift_is_done_in_srgb_and_says_so() -> None:
    """The colour space is not optional here, and leaving it out is silent.

    getHSL and setHSL both default to the working space, which is linear. A floor of 0.34 read
    against linear lightness is sRGB 0.62: it does not stop dark walls going black, it repaints
    pale ones. Nothing errors and nothing looks obviously wrong until a whole city is grey.
    """
    js = _page_js()
    for name in ("liftSampledColour",):
        body = _extract(name, js)
        assert "THREE.SRGBColorSpace" in body, f"{name} does not name a colour space"
        assert body.count("THREE.SRGBColorSpace") >= 2, f"{name} names it for only one of get/set"
    # And the place that darkens a building for its roof. (A guessed height no longer greys a
    # building out at all: it keeps its colour.)
    mesh = _extract("buildingMesh", js)
    assert "roofTint.getHSL(hsl, THREE.SRGBColorSpace)" in mesh
    assert "hsl.s * 0.35" not in mesh


def test_a_roof_is_darker_than_its_walls_and_never_a_hole() -> None:
    result = _run_colour("""
      const hsl = (c) => { const o = {}; c.getHSL(o, THREE.SRGBColorSpace); return o; };
      const roofOf = (hex) => {
        const roofTint = new THREE.Color(hex);
        const o = hsl(roofTint);
        roofTint.setHSL(o.h, o.s, Math.max(ROOF_LIGHTNESS_FLOOR, o.l * 0.86), THREE.SRGBColorSpace);
        return roofTint;
      };
      const out = {};
      for (const [name, hex] of [["pale", 0xe4d9c2], ["mid", 0x9c5540], ["dark", 0x2f4858]]) {
        out[name] = { wall: +hsl(new THREE.Color(hex)).l.toFixed(3),
                      roof: +hsl(roofOf(hex)).l.toFixed(3) };
      }
      console.log(JSON.stringify(out));
    """)
    for name in ("pale", "mid"):
        assert result[name]["roof"] < result[name]["wall"], name
    # No roof, however dark the wall under it, goes below the floor.
    for name in result:
        assert result[name]["roof"] >= 0.30 - 1e-6, (name, result[name])
    # And a pale roof is not dragged up to the same grey as a dark one, which is what a floor
    # written in the wrong space did: every roof in the city arrived at mid grey together.
    assert result["pale"]["roof"] > result["dark"]["roof"] + 0.15


def test_a_house_the_city_has_an_address_for_is_not_a_garden_shed() -> None:
    """"We had to infer the height" is not evidence of an outbuilding.

    The standard San Francisco lot is twenty-five feet by a hundred, so the house on it covers
    well under the 150 m2 floor this used to fall through. 348 footprints reached the inferred
    branch and were called outbuildings; 318 had a street address, 326 a city land use and 16 a
    shop inside. They were drawn with the dark tar-paper shed roof that goes with a shed, and
    from above a house wearing one reads as a hole in the block.
    """
    js = _page_js()
    body = "\n".join([
        "const CANOPY_TAGS = new Set(['roof', 'canopy', 'carport']);",
        "const OUTBUILDING_TAGS = new Set(['shed', 'garage', 'hut', 'cabin', 'outbuilding']);",
        re.search(r"const SLENDER_LIMIT = [0-9.]+;", js).group(0),
        re.search(r"const STRUCTURE_MAX_M2 = [0-9.]+;", js).group(0),
        _extract("structureClass", js),
        """
        const house = { tags: { building: 'yes' }, height_source: 'inferred_default',
                        height_m: 10.5, address: { formatted: '2048 Larkin St' },
                        land_use: 'RESIDENTIAL- HOUSE, THREE FAMILY' };
        const shop = { tags: { building: 'yes' }, height_source: 'inferred_default',
                       height_m: 9.0, shops: [{ n: 'a shop', t: 'shop' }] };
        const nothing = { tags: { building: 'yes' }, height_source: 'inferred_default',
                          height_m: 3.0 };
        const taggedShed = { tags: { building: 'shed' }, height_source: 'osm_height',
                             height_m: 3.0, address: { formatted: '1 Somewhere' } };
        const canopy = { tags: { building: 'roof' }, height_source: 'osm_height', height_m: 4.0 };
        console.log(JSON.stringify({
          house: structureClass(house, 84),
          shop: structureClass(shop, 90),
          nothing: structureClass(nothing, 84),
          taggedShed: structureClass(taggedShed, 12),
          canopy: structureClass(canopy, 40),
          bigAnonymous: structureClass({ tags: {}, height_source: 'inferred_default' }, 400),
          // Moscone's mast: the park's parcel address and land use, on 4.4 m2.
          mast: structureClass({ tags: { building: 'yes' }, height_source: 'inferred_default',
                                 address: { formatted: '1800 Chestnut St' }, land_use: 'PUBLIC' }, 4.4),
        }));
        """,
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", body],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    assert got["house"] == "building"
    assert got["shop"] == "building"
    assert got["bigAnonymous"] == "building"
    # A footprint the city has no record of, small and with a guessed height, still reads as an
    # outbuilding -- the rule adds evidence, it does not remove the fallback.
    assert got["nothing"] == "outbuilding"
    # And an explicit OpenStreetMap tag still wins over an address, because somebody looked.
    assert got["taggedShed"] == "outbuilding"
    assert got["canopy"] == "canopy"
    # A footprint too small to be a room is a structure, whatever records it carries.
    assert got["mast"] == "structure"


def test_an_outbuilding_roof_is_dark_but_not_a_hole() -> None:
    js = _page_js()
    body = _extract("outbuildingRoofTexture", js)
    fills = re.findall(r'ctx\.fillStyle = key\.endsWith\("0"\) \? "(#[0-9a-f]{6})" : "(#[0-9a-f]{6})"',
                       body)
    assert fills, "the shed roof no longer names its two colours"
    for hexes in fills[0]:
        r, g, b = (int(hexes[i:i + 2], 16) / 255 for i in (1, 3, 5))
        lightness = (max(r, g, b) + min(r, g, b)) / 2
        assert lightness >= 0.30, f"{hexes} is dark enough to read as a hole from above"
        assert lightness <= 0.55, f"{hexes} is too pale for a shed roof"


# ---------------------------------------------------------------- pavement, laid once


PAVEMENT_FUNCTIONS = (
    "distanceToSegmentSquared",
    "insideCarriageway",
    "insideStreetCarriageway",
    "pavementSurroundedByStreet",
    "addCarriagewaySegment",
    "lerpLonLat",
    "wayLength",
    "offsetWay",
    "trimWay",
    "trimWayEnds",
    "densifyWay",
    "pavementRunsOutsideCarriageway",
    "settleRunEnd",
    "lonLatFromXZ",
    "kerbsideRoad",
    "walkFitsAt",
    "kerbsideBlockedAt",
    "streetContinuationsAt",
    "streetCarriesOn",
    "cornerLegAt",
    "kerbsideTrims",
    "mappedWalkBeyondKerb",
    "rayFootprintDistance",
    "bulbDepthAt",
    "halfWidthAt",
    "addBulbOuts",
    "worldMetresPerDegree",
    "worldLocalToPage",
    "worldSweepLevel",
    "worldClaims",
    "kerbClaimedAt",
    "unclaimedKerbRuns",
    "addKerbsidePavement",
)

PAVEMENT_PREAMBLE = PREAMBLE + """
const MIN_RENDER_WALK_M = 0.9;
const NARROW_WALK_M = 1.6;
const WALK_ENOUGH = 0.55;
const WALK_FALLBACK_WIDTHS_M = [1.0, 0.72, 0.52, 0.36, 0.24];
const WALK_WIDTH_RUN_M = 6.0;
const KERB_LIP_M = 0.1016;
// No reconstructed objects: every kerb line comes back untouched (the production path).
const WORLD_OBJECTS = { objects: [] };
const WORLD_CLAIM_CELL_M = 10;
const WORLD_CLAIM_ALIGN_COS = Math.cos(35 * Math.PI / 180);
let WORLD_CLAIMS = null;
const KERBSIDE_BLOCK_PROBE_M = 1.8;
const STREET_JOIN_M = 3.0;
const STREET_JOIN_DEG = 34.0;
const streetEndGrid = new Map();
const CORNER_JOIN_M = 1.0;
const CORNER_CELL_M = 4.0;
const cornerLegGrid = new Map();
const pavementCornerCuts = new Map();
const pavementCornerLaid = new Map();
// The ribbon is not built; what it was asked to build is recorded instead.
const LAID = [];
function addPavementRibbon(points, width) {
  LAID.push({ width, points, length: wayLength(points) });
  return wayLength(points);
}
function stampPaved() {}
// No buildings in the harness unless a test puts some in the grid.
const FOOTPRINT_CELL = 60;
const footprintGrid = new Map();
const FACADE_GAP_M = 0.3;
const WALK_TO_FACADE_MAX_M = 7.0;
// No mapped footways, no city kerbs and no bulb-outs in the harness.
const MAPPED_WALK_CELL = 40;
const mappedWalkGrid = new Map();
const MAPPED_WALK_ABUT_M = 7.0;
const MAPPED_WALK_GAP_MIN_M = 0.35;
const BULB_STATION_M = 2.0;
const KERB_FALLBACK = 0.126;
const KERB_RENDER_MAX_M = 0.2;
const ROAD_TOP_M = 0.06;
function surfaceMaterial() { return {}; }
function ribbon(points, width) { return { points, width }; }
function addMerged(key, mesh) {
  LAID.push({ width: mesh.width, points: mesh.points, length: wayLength(mesh.points) });
}
"""


def _run_pavement(js_body: str) -> dict:
    js = _page_js()
    parts = [PAVEMENT_PREAMBLE]
    parts += [_extract(name, js) for name in PAVEMENT_FUNCTIONS]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


#: A street whose pavement has room for only part of its length: an avenue runs alongside it and
#: its carriageway reaches far enough across that a full-width pavement's own centreline would
#: stand on it. An alley beside an avenue is the ordinary case the width ladder exists for.
#: Side 1 is to the left of travel, which for a west-to-east spine is negative z here.
PINCHED_STREET = """
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
const ROAD_W = 10.0;
for (let x = -200; x < 200; x += 10) addCarriagewaySegment(x, 0, x + 10, 0, ROAD_W / 2);
for (let x = -60; x < 60; x += 10) addCarriagewaySegment(x, -9.25, x + 10, -9.25, 2.75);
const spine = [];
for (let x = -160; x <= 160; x += 10) spine.push(asLonLat(x, 0));
"""


def test_pavement_width_changes_are_stable_runs_not_stacked_tiles() -> None:
    """The regression that broke the pavement into mismatched tiles.

    The ladder used to lay a ribbon at every width it tried and return only when one of them
    covered enough of the side; every width before that one had already been drawn. A narrow
    strip fits everywhere a wide one does and more, so each narrower pass re-covered the ground
    the wider passes had just covered -- up to five slabs of different widths stacked in the same
    plane, each with its own tile origin, fighting for depth. Nineteen per cent of the paved
    ground in the corridor carried more than one slab.

    Trying a width and committing to one are different things, and this is the difference.
    The current renderer may change width along a side when geometry pinches, but each change
    must be a stable run and the inner edge must stay on the kerb.
    """
    result = _run_pavement(PINCHED_STREET + """
    addKerbsidePavement(spine, 1, ROAD_W / 2, 4.0, 0xffffff, 1.0, 0.12, 0.12);
    console.log(JSON.stringify({
      ribbons: LAID.length,
      widths: [...new Set(LAID.filter((r) => r.width > KERB_LIP_M + 0.01)
                              .map((r) => +r.width.toFixed(3)))],
      lengths: LAID.map((r) => +r.length.toFixed(1)),
      coveredM: +LAID.reduce((s, r) => s + r.length, 0).toFixed(1),
    }));
    """)
    assert result["ribbons"] == len(result["lengths"]), result
    assert result["ribbons"] >= 1
    assert len(result["widths"]) == 1, result
    assert all(length >= 6.0 for length in result["lengths"]), result
    assert result["coveredM"] > 160, result


def test_a_pinch_does_not_end_the_pavement() -> None:
    """The other regression, from the other direction: 237 kerb sides came out bare because the
    strip was laid at one width and dropped wherever it did not fit."""
    result = _run_pavement(PINCHED_STREET + """
    const laid = addKerbsidePavement(spine, 1, ROAD_W / 2, 4.0, 0xffffff, 1.0, 0.12, 0.12);
    console.log(JSON.stringify({ laid: Math.round(laid), asked: Math.round(wayLength(spine)),
                                 width: +LAID[0].width.toFixed(2) }));
    """)
    assert result["laid"] > 0, result
    # Something is laid along most of the side, at some width.
    assert result["laid"] > result["asked"] * 0.5, result


def test_a_driveway_mouth_does_not_break_the_pavement() -> None:
    """A driveway runs from the kerb under the pavement to its garage (docs/135b). The stations at
    its mouth were asked of every carriageway, the driveway's too, and refused: a gap in the
    pavement as wide as the driveway, which the kerbside fill then laid as asphalt."""
    result = _run_pavement("""
    const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
    const ROAD_W = 10.0;
    for (let x = -200; x < 200; x += 10) addCarriagewaySegment(x, 0, x + 10, 0, ROAD_W / 2);
    // A driveway off side 1 (negative z), from the kerb back past the pavement.
    addCarriagewaySegment(0.5, -5, 0.5, -14, 1.7, { service: "driveway" });
    const spine = [];
    for (let x = -100; x <= 100; x += 10) spine.push(asLonLat(x, 0));
    addKerbsidePavement(spine, 1, ROAD_W / 2, 4.0, 0xffffff, 1.0, 0.12, 0.12);
    const spans = LAID.filter((r) => r.width > 1).map((r) => r.points.map((p) => p[0] * metersPerLon))
      .map((xs) => [Math.min(...xs), Math.max(...xs)]);
    console.log(JSON.stringify({ across: spans.some(([a, b]) => a < -4 && b > 4), spans }));
    """)
    assert result["across"], result


def test_the_inner_edge_of_the_pavement_sits_on_the_kerb() -> None:
    """A narrower pavement is the same pavement with less of it, not one somewhere else."""
    result = _run_pavement(PINCHED_STREET + """
    addKerbsidePavement(spine, 1, ROAD_W / 2, 4.0, 0xffffff, 1.0, 0.12, 0.12);
    const inner = LAID.map((r) => {
      const zs = r.points.map((p) => -p[1] * metersPerLat);
      const mid = zs.reduce((a, b) => a + b, 0) / zs.length;
      // The pavement is on the negative-z side, so its inner edge is half a width back toward
      // the street, which is the +z direction.
      return +(mid + r.width / 2).toFixed(2);
    });
    console.log(JSON.stringify({ innerEdges: inner, kerb: -ROAD_W / 2 }));
    """)
    for edge in result["innerEdges"]:
        assert abs(edge - result["kerb"]) < 0.35, result


def test_lane_markings_stop_at_every_junction_not_only_at_a_way_s_ends() -> None:
    """Paint is not carried through a crossroads.

    Lane lines and centrelines are painted between junctions, never across them -- a driver reads
    the empty box as the place where the lanes give way to each other. This used to be handled by
    trimming the two ends of each OpenStreetMap way, which misses every junction in the middle of
    one, and OpenStreetMap splits a street where its tagging changes rather than where it meets
    another street. Gough Street runs through Green as a single way, so two double yellows met at
    right angles in the middle of the box.

    The test that stood here asserted the exact text of one paintedLine call. It passed happily
    while the markings crossed each other, because the literal was still in the file.
    """
    js = _page_js()
    body = _extract("markingRunsClearOfJunctions", js)
    # Every point is asked whether a street crosses there, not just the two ends.
    assert "crosswiseCarriagewayAt(" in body
    assert "for (let i = 0; i < dense.length; i += 1)" in body
    # And the paint stops short of the junction rather than at its edge, leaving room for the
    # crosswalk and the stop bar.
    assert "JUNCTION_CLEAR_M" in body
    clear = re.search(r"const JUNCTION_CLEAR_M = ([0-9.]+);", js)
    assert clear and 3.0 <= float(clear.group(1)) <= 8.0
    # The lane dividers, the centreline and the transition tapers all go through it.
    assert "const markingRuns = markingRunsClearOfJunctions(markingPoints, way);" in js
    assert "for (const run of markingRuns) {" in js
    assert "for (const run of markingRunsClearOfJunctions(points, way))" in js
    for caller in ("kbPaintAroundIslands(offsetWay(dense, mark.offset)",
                   "paintedLine(run, MARK_W, mark.color"):
        assert caller in js, caller


def test_curb_paint_is_snapped_to_the_kerb_the_model_drew() -> None:
    """SFMTA digitises against its own centrelines; this model derives kerbs from measured curb
    geometry. Drawn where the published line falls, a red zone lands in the traffic lanes."""
    js = _page_js()
    snap = _extract("nearestKerbAt", js)
    # A candidate that is still inside a roadway is not a kerb, whatever it is nearest to.
    assert "insideCarriageway(kerbX, kerbZ" in snap
    # And a kerb running crosswise to the policy line is a different kerb.
    assert "CURB_ALIGN_DEG" in snap
    runs = _extract("kerbRunsFor", js)
    assert "CURB_RUN_BREAK_M" in runs
    # The bus box breaks where the kerb turns, because a bus zone does not wrap a corner.
    assert "kerbRunsFor(record, BUS_ZONE_MAX_TURN_DEG)" in js


# ---------------------------------------------------------------- the corners


CORNER_FUNCTIONS = (
    *PAVEMENT_FUNCTIONS,
    "onewaySign", "laneCountForWay", "nominalRoadWidth", "renderedRoadWidth", "renderedWalkWidth",
    "cornerLegsAt", "cornerNeighbour", "cornerFrame", "cornerCutFor",
    "reconcilePavementCorners", "indexPavementCorners", "cornerQuad", "junctionClusters",
    "junctionBoxHull", "pointInRing", "convexHull", "indexJunctionBox",
    "streetCarryOn", "legBulb", "legInner", "rayCurbIntersections",
)

CORNER_PREAMBLE = PAVEMENT_PREAMBLE + """
const MIN_RENDER_ROAD_M = 2.8;
const MAX_RENDER_ROAD_M = 24.0;
const MAX_INFERRED_ROAD_M = 16.5;
const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", "divided_half", "tunnel_cut"]);
const MAX_RENDER_WALK_M = 6.0;
const SERVICE_ROAD_M = { driveway: 3.4, "drive-through": 3.4, parking_aisle: 6.0 };
const UNMARKED_SERVICE = new Set(Object.keys(SERVICE_ROAD_M));
const CORNER_MIN_DEG = 20;
const CORNER_MAX_DEG = 150;
const JUNCTION_CLUSTER_M = 16.0;
const JUNCTION_BOX_CELL_M = 30;
function groundLiftAt() { return 0; }   // flat ground
const cornerLegs = [];
const junctionBoxHulls = [];
const junctionBoxGrid = new Map();
function isTunnelWay(way) { return Boolean(way.tunnel_kind) && way.tunnel_kind !== "underpass"; }
const BULB_MIN_M = 0.5;
const BULB_MAX_M = 5.0;
const BULB_RETURN_M = 6.0;
const BULB_CORNER_M = 16.0;
function isDividedHalf() { return false; }
"""


def _run_corners(js_body: str) -> dict:
    js = _page_js()
    parts = [CORNER_PREAMBLE]
    parts += [_extract(name, js) for name in CORNER_FUNCTIONS]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


#: A crossroads: an east-west street 10 m wide with 4 m footways and a north-south street 8 m
#: wide with 3 m footways, each split at the junction node the way OpenStreetMap splits them.
CROSSROADS = """
const asLonLat = (xm, ym) => [xm / metersPerLon, ym / metersPerLat];
const west  = { kind: "street", name: "Post Street", road_m: 10, walk_m: 4,
                points: [asLonLat(-100, 0), asLonLat(0, 0)] };
const east  = { kind: "street", name: "Post Street", road_m: 10, walk_m: 4,
                points: [asLonLat(0, 0), asLonLat(100, 0)] };
const south = { kind: "street", name: "Hyde Street", road_m: 8, walk_m: 3,
                points: [asLonLat(0, -100), asLonLat(0, 0)] };
const north = { kind: "street", name: "Hyde Street", road_m: 8, walk_m: 3,
                points: [asLonLat(0, 0), asLonLat(0, 100)] };
const ways = [west, east, south, north];
for (const w of ways) w._renderRoadM = w.road_m;
const valid = indexPavementCorners(ways);
"""


def test_a_crossroads_cuts_each_pavement_where_the_crossing_pavement_ends() -> None:
    """The corner square is bounded by the two kerbs and the two pavements' starts.

    A pavement was pulled back from the junction by seven tenths of its own width past the
    other street's kerb. Both pavements at a corner did that, so the square between the kerbs
    had nothing on it and the small square beyond it had both. The cut is now where the other
    pavement's outer edge is: for the east-west street, half the north-south road plus its
    footway -- 4 + 3 = 7 m -- and 5 + 4 = 9 m the other way round.
    """
    result = _run_corners(CROSSROADS + """
    const legs = cornerLegs.map((leg) => ({
      name: leg.way.name, x: +leg.x.toFixed(1), y: +leg.y.toFixed(1),
      cuts: [1, -1].map((side) => {
        const c = pavementCornerCuts.get(`${leg.id}:${side}`);
        return c ? { cut: +c.cut.toFixed(2), valid: c.valid, tK: +c.tK.toFixed(2),
                     with: c.B.way.name } : null;
      }),
    }));
    // And the trim the pavement pass asks for, per side, at the junction end of the west leg.
    const back = 99;
    const trims = [1, -1].map((side) =>
      kerbsideTrims(west.points, back, side).map((v) => +v.toFixed(2)));
    const quad = cornerQuad(cornerLegs.find((leg) => leg.way === east && leg.end === 0), 1);
    console.log(JSON.stringify({ valid, legs, trims, quad: quad && {
      K: quad.K.map((v) => +v.toFixed(2)), A1: quad.A1.map((v) => +v.toFixed(2)),
      C: quad.C.map((v) => +v.toFixed(2)), B1: quad.B1.map((v) => +v.toFixed(2)) } }));
    """)
    assert result["valid"] == 8, result
    for leg in result["legs"]:
        if leg["x"] != 0 or leg["y"] != 0:
            # The dead ends have no corners.
            assert leg["cuts"] == [None, None], leg
            continue
        for corner in leg["cuts"]:
            assert corner is not None and corner["valid"], (leg, corner)
            if leg["name"] == "Post Street":
                assert corner["with"] == "Hyde Street"
                assert abs(corner["cut"] - 7.0) < 0.01, corner
                assert abs(corner["tK"] - 4.0) < 0.01, corner
            else:
                assert corner["with"] == "Post Street"
                assert abs(corner["cut"] - 9.0) < 0.01, corner
                assert abs(corner["tK"] - 5.0) < 0.01, corner
    # The west leg's far end is the junction; its near end is a dead end and keeps the flat
    # pull-back. Both sides ask and both get the corner's own cut.
    assert result["trims"] == [[99, 7.0], [99, 7.0]], result["trims"]
    # The corner piece for the east leg's left (north) side: kerb corner at (4, 5) inset by the
    # kerb tile, its own cut on the kerb line at x = 7, the cut lines meeting at (7, 9), and
    # Hyde's cut on Hyde's kerb line at y = 9.
    quad = result["quad"]
    assert quad is not None
    assert abs(quad["K"][0] - 4.1) < 0.02 and abs(quad["K"][1] - 5.1) < 0.02, quad
    assert abs(quad["A1"][0] - 7.0) < 0.02 and abs(quad["A1"][1] - 5.1) < 0.02, quad
    assert abs(quad["C"][0] - 7.0) < 0.02 and abs(quad["C"][1] - 9.0) < 0.02, quad
    assert abs(quad["B1"][0] - 4.1) < 0.02 and abs(quad["B1"][1] - 9.0) < 0.02, quad


def test_a_stub_between_two_junctions_shares_itself_between_its_corners() -> None:
    """A way too short for the corners at both ends gives them what it has, kerb corners first.
    And a way that only joins two nodes of one junction is the junction: it gets no corners
    and no pavement of its own."""
    result = _run_corners("""
    const asLonLat = (xm, ym) => [xm / metersPerLon, ym / metersPerLat];
    const mk = (name, a, b, road, walk) => ({ kind: "street", name, road_m: road, walk_m: walk,
      points: [asLonLat(...a), asLonLat(...b)], _renderRoadM: road });
    // A 20 m stub of an east-west street between two 16 m wide north-south streets: each
    // corner wants 11 m of it.
    const ways = [
      mk("Stub", [0, 0], [20, 0], 10, 4),
      mk("Stub", [-100, 0], [0, 0], 10, 4), mk("Stub", [20, 0], [120, 0], 10, 4),
      mk("Left", [0, -100], [0, 0], 16, 3), mk("Left", [0, 0], [0, 100], 16, 3),
      mk("Right", [20, -100], [20, 0], 16, 3), mk("Right", [20, 0], [20, 100], 16, 3),
      // And a 9 m connector between two nodes of what is one junction.
      mk("Link", [0, 1000], [9, 1000], 10, 4),
      mk("A", [0, 900], [0, 1000], 8, 3), mk("A", [0, 1000], [0, 1100], 8, 3),
      mk("B", [9, 900], [9, 1000], 8, 3), mk("B", [9, 1000], [9, 1100], 8, 3),
    ];
    const valid = indexPavementCorners(ways);
    const stub = cornerLegs.filter((leg) => leg.way === ways[0]);
    const cuts = stub.map((leg) => [1, -1].map((side) => {
      const c = pavementCornerCuts.get(`${leg.id}:${side}`);
      return c ? [+c.cut.toFixed(2), c.valid] : null;
    }));
    const link = cornerLegs.filter((leg) => leg.way === ways[7]);
    console.log(JSON.stringify({ valid, cuts, linkInternal: !!ways[7]._junctionInternal,
      linkCuts: link.map((leg) => [1, -1].map((side) => pavementCornerCuts.has(`${leg.id}:${side}`))),
      stubInternal: !!ways[0]._junctionInternal }));
    """)
    assert not result["stubInternal"]
    # Each end wanted 11 m; the stub is 20. Both keep their kerb corner (8 m) and share the rest.
    for end in result["cuts"]:
        for corner in end:
            assert corner is not None, result
            assert 9.5 <= corner[0] <= 10.05, result
    assert result["cuts"][0][0][0] + result["cuts"][1][1][0] <= 20.0 + 0.01, result
    assert result["linkInternal"], result
    assert result["linkCuts"] == [[False, False], [False, False]], result


def test_corner_neighbours_are_adjacent_and_reciprocal_at_a_fork() -> None:
    """A corner is the wedge between adjacent legs, never a jump across another leg.

    Skipping a same-named fork while searching made the approach select the cross street, while
    the cross street selected the fork.  Neither directed cut could then produce a corner slab.
    The fork consumes that angular sector: it owns the physical corner beside the cross street,
    and the other branch must not bridge across it.
    """
    result = _run_corners("""
    const asLonLat = (xm, ym) => [xm / metersPerLon, ym / metersPerLat];
    const ray = (name, degrees) => {
      const angle = degrees * Math.PI / 180;
      return { kind: "street", name, road_m: 10, walk_m: 4, _renderRoadM: 10,
        points: [asLonLat(0, 0), asLonLat(100 * Math.cos(angle), 100 * Math.sin(angle))] };
    };
    // Main Street forks 30 degrees left; Cross Street is another 60 degrees round the node.
    const approach = ray("Main Street", 0);
    const fork = ray("Main Street", 30);
    const cross = ray("Cross Street", 90);
    indexPavementCorners([approach, fork, cross]);
    const leg = cornerLegs.find((item) => item.way === approach && item.end === 0);
    const neighbour = cornerNeighbour(leg, 1);
    const pairs = [];
    for (const item of cornerLegs) for (const side of [1, -1]) {
      const candidate = pavementCornerCuts.get(`${item.id}:${side}`);
      if (!candidate) continue;
      const reverse = pavementCornerCuts.get(`${candidate.B.id}:${-side}`);
      pairs.push({ reciprocal: !!reverse && reverse.B === item,
                   names: [item.way.name, candidate.B.way.name] });
    }
    console.log(JSON.stringify({ name: neighbour && neighbour.way.name, pairs }));
    """)
    assert result["name"] is None, result
    assert result["pairs"], result
    assert all(pair["reciprocal"] for pair in result["pairs"]), result
    assert any(set(pair["names"]) == {"Main Street", "Cross Street"}
               for pair in result["pairs"]), result


def test_the_corner_pieces_are_laid_once_every_pavement_is_down() -> None:
    js = _page_js()
    assert "indexPavementCorners(DATA.ways);" in js
    assert "const cornersLaid = addPavementCorners();" in js
    body = _extract("addPavementCorners", js)
    # The slab merges with the pavements it joins, and runs square out to both kerb lines with
    # its own kerb faces: no rounded kerb strip is laid round the return, where its curve met
    # the measured pavement in steps and slivers.
    assert ('addMerged(`walk:walk:${(Math.round(thickness / 0.05) * 0.05).toFixed(2)}`, '
            'mesh, "walk");') in body
    assert "squarePavementMesh([K0, A0, C, B0], [[0, 1], [3, 0]]" in body
    assert "unclaimedKerbRuns" not in body and '"kerb");' not in body
    # A piece on a third road is not laid; its own two legs' carriageways and their end caps
    # are never the reason, which is what refused 403 corners and lost the corner chunks.
    assert "onAnotherCarriageway(sx, -sy, 0.15, legs)" in body
    assert "const legs = [leg.way, corner.B.way];" in body
    another = _extract("onAnotherCarriageway", js)
    assert "if (source && exclude.includes(source)) continue;" in another
    assert "if (t <= 0 || t >= 1) continue;" in another
    # Two legs of one street forking are not a corner, and a corner never jumps across the fork.
    neighbour = _extract("cornerNeighbour", js)
    assert "if (leg.way.name && best.way.name === leg.way.name) return null;" in neighbour


def test_lanes_are_only_guessed_for_a_street_with_a_name() -> None:
    """A nameless way is a connector through a junction, and its width says nothing about lanes.

    A 17.6 m piece of the Embarcadero's junction with Broadway, drawn by OpenStreetMap as its
    own unnamed way, was guessed to have four lanes and painted three white lines diagonally
    through the crossroads. The paint reads the one profile the trims and transitions read.
    """
    js = _page_js()
    profiles = {
        key: _lane_profile(way) for key, way in {
            "connector": {"kind": "street", "road_m": 17.6, "road_source": "curb_geometry"},
            "avenue": {"kind": "street", "name": "Van Ness Avenue", "road_m": 17.6,
                       "road_source": "curb_geometry"},
            "tagged": {"kind": "street", "road_m": 17.6, "lanes": 4,
                       "road_source": "curb_geometry"},
        }.items()
    }
    assert profiles["connector"]["total"] == 0 and not profiles["connector"]["opposing"]
    # (The lane rule, docs/126: a street the map counts no lanes on has one each way and no
    # centre line, however wide -- it used to be guessed four lanes and a double yellow.)
    assert profiles["avenue"]["total"] == 2 and not profiles["avenue"]["opposing"]
    assert profiles["tagged"]["total"] == 4, "a lanes tag is believed whatever the name"
    # And the draw loop reads that profile rather than its own arithmetic.
    assert "laneMarkingPaints(laneMarkingProfile(way, road))" in js
    assert js.count("travel >= 13.8 ? 4 : travel >= 9.0 ? 2") == 1
    assert "road >= 13.8 ? 4" not in js


LANE_PREAMBLE = """
const MIN_RENDER_ROAD_M = 2.8;
const MAX_RENDER_ROAD_M = 24.0;
const MAX_INFERRED_ROAD_M = 16.5;
const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", "divided_half", "tunnel_cut"]);
const SERVICE_ROAD_M = { driveway: 3.4, "drive-through": 3.4, parking_aisle: 6.0 };
const PARKING_LANE_M = 2.4;
const BIKE_LANE_M = 1.5;
const MARK_W = 0.102;
const DOUBLE_GAP_M = 0.102;
const CROSS_SECTION_KIND = { p: "parking", b: "bike", f: "buffer", x: "transit", t: "travel",
                             n: "turn", m: "median", h: "shoulder", l: "loading", u: "unresolved" };
const CROSS_SECTION_LANE_MIN_M = 2.55;
const CROSS_SECTION_LANE_MAX_M = 5.2;
const PARKING_STALL_M = 2.4;
const LANE_FIT_MIN_M = 2.9;
function isUndergroundWay(way) { return way.tunnel_kind === "underground"; }
function isTunnelWay(way) { return Boolean(way.tunnel_kind) && way.tunnel_kind !== "underpass"; }
function isRoadTunnel(way) { return way.tunnel_kind === "road"; }
"""

LANE_FUNCTIONS = ("onewaySign", "laneCountForWay", "nominalRoadWidth", "renderedRoadWidth", "kerbDeltaAt", "halfWidthAt",
                  "crossSectionRowAt", "parkingSidesAt", "fitLaneBands", "crossSectionBands", "crossSectionBandsNearMiddle",
                  "crossSectionMarkKind", "travelSpanAt",
                  "travelSpan", "laneOffsets", "laneMarkingProfile", "laneMarkingPaints",
                  "bikeLaneOffset")


def _run_lanes(js_body: str) -> dict:
    js = _page_js()
    parts = [PREAMBLE, FLAT_GROUND, LANE_PREAMBLE]
    parts += [_extract(name, js) for name in LANE_FUNCTIONS]
    parts.append(js_body)
    out = subprocess.run([NODE, "-e", "\n".join(textwrap.dedent(p) for p in parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _lane_profile(way: dict) -> dict:
    return _run_lanes(f"console.log(JSON.stringify(laneMarkingProfile({json.dumps(way)})));")


def _lane_paints(way: dict) -> list[dict]:
    return _run_lanes(
        f"console.log(JSON.stringify(laneMarkingPaints(laneMarkingProfile({json.dumps(way)}))));")


def test_lane_lines_are_spaced_over_the_travel_lanes_not_the_parked_cars() -> None:
    """A street with parking down one side has its lanes on the other side of it.

    Lane lines and the double yellow used to be spaced over the whole width between the kerbs,
    as if the parked cars were a lane of traffic: on Polk, where the east kerb is a parking
    lane and the west kerb a bike lane, the yellow ran 1.2 m off the middle of the traffic and
    the bike lane stood in the parked cars. The parking sides come from SFMTA's parking block
    faces (annotate_parking_lanes), and everything laid across the road -- lane lines, the
    centre pair, turn arrows, bike lanes -- is laid across the travel span they leave.
    """
    bare = {"kind": "street", "name": "Polk Street", "road_m": 12.0,
            "road_source": "curb_geometry", "lanes": 2}
    parked_right = dict(bare, parking_sides=[-1])
    parked_both = dict(bare, parking_sides=[1, -1])
    result = _run_lanes(f"""
    const bare = {json.dumps(bare)}, right = {json.dumps(parked_right)},
          both = {json.dumps(parked_both)};
    const centre = (way) => laneMarkingPaints(laneMarkingProfile(way))
      .filter((m) => m.kind === "centre").map((m) => m.offset);
    console.log(JSON.stringify({{
      bare: travelSpan(bare, 12.0), right: travelSpan(right, 12.0), both: travelSpan(both, 12.0),
      narrow: travelSpan(both, 7.0),
      centreBare: centre(bare), centreRight: centre(right),
      arrowsRight: laneOffsets(12.0, 2, right),
      bikeBare: bikeLaneOffset(12.0, bare, -1), bikeParked: bikeLaneOffset(12.0, right, -1),
      bikeOtherSide: bikeLaneOffset(12.0, right, 1),
    }}));
    """)
    assert result["bare"] == [6.0, -6.0]
    assert result["right"] == [6.0, -3.6], "the parked cars are still a lane"
    assert result["both"] == [3.6, -3.6]
    # Too narrow to park both sides and still drive: the lanes are what the kerbs leave.
    assert result["narrow"] == [3.5, -3.5]
    # The yellow sits in the middle of the traffic, which is 1.2 m left of the road's middle.
    assert abs(sum(result["centreBare"]) / 2) < 1e-9
    assert abs(sum(result["centreRight"]) / 2 - 1.2) < 1e-9, result["centreRight"]
    # Turn arrows are in the travel lanes too.
    assert all(-3.6 < o < 6.0 for o in result["arrowsRight"]), result["arrowsRight"]
    # A bike lane runs between the parked cars and the traffic, not under the parked cars.
    assert abs(result["bikeBare"] - result["bikeParked"] - 2.4) < 1e-9
    assert result["bikeOtherSide"] == result["bikeBare"]


def test_a_street_is_moved_to_the_middle_of_the_citys_kerbs() -> None:
    """OpenStreetMap's centreline for Grant Avenue runs 1.75 m west of the road the city
    surveyed; everything laid from it stood 1.75 m west of where it is. A way is moved sideways
    onto the midline of the official kerbs it runs between -- one offset for the whole way --
    and an inferred width becomes the measured one. Stations that do not agree leave it alone.
    """
    js = _page_js()
    parts = [PREAMBLE, FLAT_GROUND, """
    const MIN_RENDER_ROAD_M = 2.8;
    const MAX_RENDER_ROAD_M = 24.0;
    const MAX_INFERRED_ROAD_M = 16.5;
    const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", "divided_half", "tunnel_cut"]);
    const SERVICE_ROAD_M = { driveway: 3.4, "drive-through": 3.4, parking_aisle: 6.0 };
    const UNMARKED_SERVICE = new Set(Object.keys(SERVICE_ROAD_M));
    function isUndergroundWay(way) { return way.tunnel_kind === "underground"; }
    function isTunnelWay(way) { return Boolean(way.tunnel_kind) && way.tunnel_kind !== "underpass"; }
    function isRoadTunnel(way) { return way.tunnel_kind === "road"; }
    const RECENTRE_END_MARGIN_M = 8.0;
    const RECENTRE_STATION_M = 4.0;
    const RECENTRE_MAX_SPREAD_M = 0.5;
    const RECENTRE_MAX_SHIFT_M = 4.0;
    const RECENTRE_MIN_SHIFT_M = 0.12;
    const RECENTRE_VERTEX_REACH_M = 12.0;
    const STREET_JOIN_M = 3.0;
    const STREET_JOIN_DEG = 34.0;
    const ENVELOPE_VERTEX_M = 24.0;
    const ENVELOPE_MIN_EDGE_M = 0.6;
    const ENVELOPE_MIN_SPAN_M = 2.4;
    const ENVELOPE_MAX_SPREAD_M = 0.9;
    const ENVELOPE_MIN_WAY_M = 10.0;
    const ROW_MISMATCH_FACTOR = 2.0;
    const ENVELOPE_RELABEL_M = 1.0;
    """]
    parts += [_extract(name, js) for name in (
        "isUnmarkedService", "wayLength", "offsetWay", "densifyWay", "lerpLonLat",
        "addOfficialCurbGridSegment", "rayCurbIntersections", "officialKerbOffsetsAt",
        "onewaySign", "laneCountForWay", "isDividedHalf", "dividedHalfWidth", "envelopeEdgesAt",
        "recentreOnKerbEnvelope", "inheritRecentring", "recentreStreetsOnOfficialKerbs")]
    parts.append("""
    const at = (xm, ym) => [xm / metersPerLon, ym / metersPerLat];
    // A street drawn along y = 0 from x = -60 to 60; the city's kerbs at y = -2 and y = +5.5,
    // so the road is 7.5 m wide and its middle is at y = 1.75. In the x/z frame z = -y.
    addOfficialCurbGridSegment(officialCurbGrid, -80, 2.0, 80, 2.0);
    addOfficialCurbGridSegment(officialCurbGrid, -80, -5.5, 80, -5.5);
    const grant = { kind: "street", name: "Grant Avenue", road_m: 12.0,
                    road_source: "row_minus_footways", points: [at(-60, 0), at(60, 0)] };
    // A street whose kerbs wander: one side steps two metres halfway along.
    addOfficialCurbGridSegment(officialCurbGrid, -80, 1002.0, 0, 1002.0);
    addOfficialCurbGridSegment(officialCurbGrid, 0, 1004.0, 80, 1004.0);
    addOfficialCurbGridSegment(officialCurbGrid, -80, 994.5, 80, 994.5);
    const wobbly = { kind: "street", name: "Wobbly Street", road_m: 7.5,
                     road_source: "curb_geometry", points: [at(-60, -1000), at(60, -1000)] };
    // An alley matched to the avenue's record: 3 m between its kerbs, 26 m on paper.
    addOfficialCurbGridSegment(officialCurbGrid, -80, 2001.5, 80, 2001.5);
    addOfficialCurbGridSegment(officialCurbGrid, -80, 1998.5, 80, 1998.5);
    const alley = { kind: "street", name: "Ophir Alley", road_m: 26.0,
                    road_source: "row_minus_footways", points: [at(-60, -2000), at(60, -2000)] };
    const moved = recentreStreetsOnOfficialKerbs([grant, wobbly, alley]);
    console.log(JSON.stringify({
      moved,
      grantY: grant.points.map((p) => +(p[1] * metersPerLat).toFixed(2)),
      grantRoad: grant.road_m, grantSource: grant.road_source, shift: grant.recentred_m,
      node: grant._node && grant._node.map((p) => +(p[1] * metersPerLat).toFixed(2)),
      wobblyY: wobbly.points.map((p) => +(p[1] * metersPerLat).toFixed(2)),
      wobblyWidths: wobbly._spans && [wobbly._spans[0][1], wobbly._spans[wobbly._spans.length - 1][1]].map((v) => +v.toFixed(2)),
      alleyRoad: alley.road_m, alleyRejected: alley.road_record_rejected, alleySource: alley.road_source,
    }));
    """)
    out = subprocess.run([NODE, "-e", "\n".join(textwrap.dedent(p) for p in parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    # (The kerbs' profiles along the block are settled after this, and are not in this harness:
    # tests/kerb_lines.test.mjs.)
    moved = {key: value for key, value in result["moved"].items() if key != "profiles"}
    assert moved == {"moved": 2, "widened": 2, "inherited": 0}, result  # the alley was already centred
    assert all(abs(y - 1.75) < 0.01 for y in result["grantY"]), result
    assert abs(result["grantRoad"] - 7.5) < 0.01 and result["grantSource"] == "official_curbs"
    assert abs(result["shift"] - 1.75) < 0.01
    # Where it stood is kept, for the junctions it shares with the streets that meet it.
    assert result["node"] == [0, 0], result
    # The kerb envelope is read vertex by vertex, so a street whose kerb steps two metres is
    # followed: 7.5 m wide at one end, 9.5 at the other, its middle moved to match.
    assert result["wobblyWidths"][0] < result["wobblyWidths"][1], result
    assert abs(result["wobblyWidths"][0] - 7.5) < 0.3 and abs(result["wobblyWidths"][1] - 9.5) < 0.3, result
    assert result["wobblyY"][0] > -1000.5 and result["wobblyY"][-1] < result["wobblyY"][0], result
    # A right of way twice what the kerbs allow is another street's record, and is rejected.
    assert abs(result["alleyRoad"] - 3.0) < 0.05 and result["alleyRejected"] == 26.0, result
    assert result["alleySource"] == "official_curbs", result


def test_a_bend_is_drawn_as_a_curve_and_a_band_round_it_does_not_cross_itself() -> None:
    """OpenStreetMap draws a curving street as straight pieces meeting at an angle, and every
    band laid from it -- kerb, pavement, paint -- met at the same angle. A bend of up to
    seventy degrees inside a way becomes an arc tangent to both legs; a sharper turn is a
    corner and stays one; the ends of a way are never moved. And a band mitred round any of
    them keeps its two edges apart."""
    js = _page_js()
    parts = [PREAMBLE, FLAT_GROUND, """
    const FILLET_MIN_DEG = 8.0;
    const FILLET_MAX_DEG = 70.0;
    const FILLET_LEG_MAX_M = 8.0;
    const FILLET_STEP_M = 1.5;
    const MAX_MITRE = 2.6;
    const midLon = 0, midLat = 0;
    function lonLatFromXZ(x, z) { return [x / metersPerLon, -z / metersPerLat]; }
    """]
    parts += [_extract(name, js) for name in ("wayLength", "norm", "mitredEdges", "filletBends")]
    parts.append("""
    const at = (xm, ym) => [xm / metersPerLon, ym / metersPerLat];
    const bend = (deg) => {
      const a = deg * Math.PI / 180;
      return [at(-30, 0), at(0, 0), at(30 * Math.cos(a), 30 * Math.sin(a))];
    };
    const turnsOf = (points) => {
      const out = [];
      for (let i = 1; i + 1 < points.length; i += 1) {
        const [ax, ay] = xy(points[i - 1][0], points[i - 1][1]);
        const [x, y] = xy(points[i][0], points[i][1]);
        const [bx, by] = xy(points[i + 1][0], points[i + 1][1]);
        const l1 = Math.hypot(x - ax, y - ay), l2 = Math.hypot(bx - x, by - y);
        const dot = ((x - ax) * (bx - x) + (y - ay) * (by - y)) / (l1 * l2);
        out.push(Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI);
      }
      return out;
    };
    const crosses = (p, q, r, s) => {
      const d = (b, a, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
      return (d(q, p, r) > 0) !== (d(q, p, s) > 0) && (d(s, r, p) > 0) !== (d(s, r, q) > 0);
    };
    const selfCrossing = (edge) => {
      for (let i = 1; i < edge.length; i += 1)
        for (let j = i + 2; j < edge.length; j += 1)
          if (crosses(edge[i - 1], edge[i], edge[j - 1], edge[j])) return true;
      return false;
    };
    const result = {};
    for (const deg of [30, 60, 90, 120]) {
      const raw = bend(deg);
      const smooth = filletBends(raw);
      const edges = mitredEdges(smooth, 6.0);
      result[deg] = {
        vertices: smooth.length,
        maxTurn: +Math.max(...turnsOf(smooth)).toFixed(1),
        endsKept: smooth[0] === raw[0] && smooth[smooth.length - 1] === raw[raw.length - 1],
        crossing: selfCrossing(edges.left) || selfCrossing(edges.right),
      };
    }
    console.log(JSON.stringify(result));
    """)
    out = subprocess.run([NODE, "-e", "\n".join(textwrap.dedent(p) for p in parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    for deg in ("30", "60"):
        assert result[deg]["vertices"] > 3 and result[deg]["maxTurn"] < 15, result[deg]
        assert result[deg]["endsKept"], result[deg]
    for deg in ("90", "120"):
        assert result[deg]["vertices"] == 3, result[deg]      # a corner stays a corner
    for deg in ("30", "60", "90", "120"):
        assert not result[deg]["crossing"], (deg, result[deg])


# ---------------------------------------------------------------- the tunnels


TUNNEL_PREAMBLE = """
const TUNNEL_CROWN_M = 6.4;
const TUNNEL_WALL_M = 4.2;
const TUNNEL_SHELL_M = 0.6;
const TUNNEL_FLOOR_M = 0.06;
const TUNNEL_ROOF_UNDER_M = 0.4;
const TUNNEL_STATION_M = 3.0;
const TUNNEL_WALK_H_M = 0.3;
const TUNNEL_ARCH_SEGMENTS = 14;
const tunnelBores = [];
// A hill: 20 m high in the middle of a 300 m bore, flat ground at 0 at both mouths.
function terrainHeightAt(x, z) { return Math.max(0, 20 * (1 - Math.abs(x - 150) / 150)); }
function groundLiftAt(x, z) { return terrainHeightAt(x, z); }
"""


def _run_tunnel(js_body: str) -> dict:
    js = _page_js()
    parts = [PREAMBLE, TUNNEL_PREAMBLE]
    names = ("wayLength", "lonLatFromXZ", "tunnelSectionPoints", "tunnelCoverAlong",
             "tunnelStations", "tunnelFloorAt", "walkerGroundAt", "walkerGroundInfo", "outsideTerrainGrid",
             "drawnGroundAt")
    parts += [_extract(name, js) for name in names]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_a_bore_runs_through_the_hill_at_the_level_the_lidar_read_for_its_road() -> None:
    """The ground is measured now, so the bore goes through it: the floor at each station is
    the ground less the cover the portal profile measured over the road there, which meets
    the approach road at both mouths; without a profile the floor runs straight between the
    mouths. Under thin cover near a mouth the roof is held below the ground. The walker's
    feet follow the floor inside the bore and the hill outside it."""
    result = _run_tunnel("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
const centre = [asLonLat(0, 0), asLonLat(300, 0)];
// Cover profile: the road stays level at 0 while the hill rises to 20 m over the middle.
const cover = [];
for (let s = 0; s <= 300; s += 10) cover.push([s, Math.max(0, 20 * (1 - Math.abs(s - 150) / 150))]);
const stations = tunnelStations(centre, cover);
const straight = tunnelStations(centre, null);
const at = (list, s) => list.reduce((best, st) => Math.abs(st.s - s) < Math.abs(best.s - s) ? st : best);
tunnelBores.push({ stations, half: 5.5 });
const roof = (st) => tunnelSectionPoints(5.5, st.cap).reduce((m, [, y]) => Math.max(m, y), 0);
console.log(JSON.stringify({
  count: stations.length,
  mouth: at(stations, 0).floor, middle: at(stations, 150).floor, far: at(stations, 300).floor,
  groundMiddle: at(stations, 150).ground,
  nearMouthRoof: roof(at(stations, 6)), deepRoof: roof(at(stations, 150)),
  straightMiddle: at(straight, 150).floor,
  underfoot: tunnelFloorAt(150, 0), beside: tunnelFloorAt(150, 7), hill: walkerGroundAt(150, 9),
  walker: walkerGroundAt(150, 0),
  // With the road level the lidar fitted at each mouth, the floor is that line whatever the
  // grid says at the mouths -- the grid under a deck over a portal is filled from the hill.
  measuredMouth: at(tunnelStations(centre, cover, { start: 29.3, end: 40.8 }), 0).floor,
  measuredMiddle: at(tunnelStations(centre, cover, { start: 29.3, end: 40.8 }), 150).floor,
}));
""")
    assert abs(result["measuredMouth"] - 29.36) < 1e-6
    assert abs(result["measuredMiddle"] - (29.3 + 11.5 / 2 + 0.06)) < 1e-6
    assert result["count"] >= 100
    # The floor stays at road level under the hill, and the ground over it is the hill.
    assert abs(result["mouth"] - 0.06) < 1e-6 and abs(result["middle"] - 0.06) < 1e-6
    assert abs(result["far"] - 0.06) < 1e-6 and abs(result["groundMiddle"] - 20) < 1e-6
    # Six metres in the cover is 0.8 m: the roof is held down; deep in, the whole arch.
    assert result["nearMouthRoof"] < 6.4 and abs(result["deepRoof"] - 6.4) < 1e-9
    # Without a profile the floor runs straight between the mouths (both at 0 here).
    assert abs(result["straightMiddle"] - 0.06) < 1e-6
    # The walker: on the floor inside, on the hill outside.
    assert abs(result["underfoot"] - 0.06) < 1e-6 and result["walker"] == result["underfoot"]
    assert result["beside"] is None and abs(result["hill"] - 20) < 1e-6
    js = _page_js()
    assert "avatar.position.y = AVATAR_STAND_Y + walkerGroundAt(avatar.position.x, avatar.position.z);" in js
    assert "const lift = moving ?" not in js
    pointer_look = js.split('canvas.addEventListener("pointerdown", (e) => {', 1)[1].split("});", 1)[0]
    # Turning the view while walking keeps the walk going; a drag never starts one.
    assert "held.clear();" not in pointer_look and "held.add" not in pointer_look
    # The eye follows the walker's ground (or, inside a shop, the living city's own floor).
    assert "eye.y = AVATAR_EYE_Y + (Number.isFinite(state.floorY) ? state.floorY : walkerGroundAt(avatar.position.x, avatar.position.z));" in js


def test_the_approach_outside_a_mouth_is_the_cut_the_city_drew() -> None:
    """The open street outside a mouth is a piece of the tunnel's OpenStreetMap way -- for
    Broadway the westbound bore's own line, off the axis of the cut -- and drawn about that
    line it stood across the mouth of the other bore. It is moved onto the cut's midline at
    the cut's width, the same reading the portal is built from, and the kerb envelope and the
    neighbour clamp leave it there."""
    js = _page_js()
    align = _extract("alignTunnelApproaches", js)
    assert "tunnelApproach({ x: m[0], z: m[1] }, { x: dx / len, z: dz / len })" in align
    assert 'way.road_source = "tunnel_cut";' in align
    assert "alignTunnelApproaches(DATA.ways);" in js
    aligned = js.index("alignTunnelApproaches(DATA.ways);")
    assert aligned < js.index("recentreStreetsOnOfficialKerbs(DATA.ways);")
    assert "if (way.tunnel_approach) continue;" in _extract("recentreStreetsOnOfficialKerbs", js)
    clamp = _extract("clampRoadWidthsToNeighbours", js)
    assert 'if (way.road_source === "tunnel_cut") continue;' in clamp
    measured = re.search(r"const MEASURED_ROAD_SOURCES = new Set\(\[(.*?)\]\);", js)
    assert '"tunnel_cut"' in measured.group(1)


def test_the_page_reads_its_paint_from_the_cross_sections_and_closes_them_to_its_own_kerbs():
    """A way carrying `xs` (smc.facts.cross_section) gets its lane lines, centre pair, arrows
    and bike lane from the bands, not from a count divided into a width. The page's drawn
    width can differ from the facts' by a few centimetres, so the fixed bands keep their
    widths and the travel lanes take the difference; an unresolved station paints nothing, and
    so does one whose lanes would have to leave the plausible range to close."""
    way = {"kind": "street", "name": "Polk Street", "road_m": 13.4, "road_source": "curb_geometry",
           "lanes": 2, "xs": [
               [2.0, 6.7, -6.7, "S", "r", [["p", 2.3, "N", 0.5, 0, "parallel"], ["b", 1.7, "M", 0.75, 0, "lane"],
                                           ["t", 3.55, "M", 0.8, -1], ["t", 3.55, "M", 0.8, 1],
                                           ["p", 2.3, "N", 0.5, 0, "parallel"]]],
               [6.0, 6.7, -6.7, "S", "u", [["u", 13.4, "N", 0.0, 0]], ["nohyp"]],
           ]}
    result = _run_lanes(f"""
    const way = {json.dumps(way)};
    const bands = crossSectionBands(way, 2.0, 6.7);
    const wider = crossSectionBands(way, 2.0, 7.0);        // the page drew it 60 cm wider
    const absurd = crossSectionBands(way, 2.0, 10.0);      // 6.6 m wider: no lane closes that
    // A recorded width far narrower than the section (Telegraph's 9 m against 18 m of bands):
    // the section's own widths stand, rather than leaving the block unpainted.
    const narrower = crossSectionBands(way, 2.0, 4.0);
    const marks = [];
    for (let k = 0; k < bands.length - 1; k += 1) marks.push(crossSectionMarkKind(bands[k], bands[k + 1]));
    console.log(JSON.stringify({{
      kinds: bands.map((b) => b.kind), edges: bands.map((b) => [+b.left.toFixed(2), +b.right.toFixed(2)]),
      widerLane: +(wider[2].left - wider[2].right).toFixed(2), widerParking: +(wider[0].left - wider[0].right).toFixed(2),
      absurd, narrower: narrower && narrower.map((b) => [+b.left.toFixed(2), +b.right.toFixed(2)]),
      unresolved: crossSectionBands(way, 6.0, 6.7), marks,
      span: travelSpanAt(way, 2.0, 6.7), profile: laneMarkingProfile(way, 13.4),
      bike: bikeLaneOffset(13.4, way, 1),
    }}));
    """)
    assert result["kinds"] == ["parking", "bike", "travel", "travel", "parking"]
    assert result["edges"][0] == [6.7, 4.4] and result["edges"][1] == [4.4, 2.7]
    # The travel lanes absorb the page's extra 60 cm; the parking band does not.
    assert result["widerLane"] == 3.85 and result["widerParking"] == 2.3
    assert result["absurd"] is None and result["unresolved"] is None
    assert result["narrower"] == result["edges"], result["narrower"]
    assert result["marks"] == ["edge", "edge", "centre", None]  # both edges of the bike lane; none at the parking
    assert result["span"] == [2.7, -4.4]
    assert result["profile"]["total"] == 2 and result["profile"]["opposing"] is True
    assert result["profile"]["fromCrossSection"] is True
    # The bike lane sits in its band: centre at (4.4 + 2.7) / 2 = 3.55 left of the way.
    assert abs(result["bike"] - 3.55) < 1e-9
    js = _page_js()
    assert "for (const mark of crossSectionMarks(way, markingPoints, markCutStart) || [])" in js


def test_a_row_solved_against_another_width_or_count_is_read_for_its_fixed_bands_only() -> None:
    """docs/127. Most streets' rows did not close to the width the page draws (the City's Marina:
    171 of 301 streets painted by the fallback). Lombard's one-way halves were solved against the
    whole right of way -- kerbs at +-7.48 m, three 4.99 m lanes -- and are drawn 9.9 m; most other
    rows are "partial", their lane count from the width disagreeing with the map's. Where no row
    closes as it stands, the row nearest the drawn width gives its fixed bands and the lane rule
    lays the lanes: the map's count, in what is left."""
    lombard = {"kind": "street", "name": "Lombard Street", "oneway": "yes", "lanes": 3, "road_m": 14.955,
               "road_source": "row_minus_footways", "xs": [
                   [10.0, 7.48, -7.48, "N", "r", [["t", 4.99, "M", 0.8, 1], ["t", 4.99, "M", 0.8, 1], ["t", 4.99, "M", 0.8, 1]]],
                   [14.0, 7.48, -7.48, "N", "r", [["t", 4.99, "M", 0.8, 1], ["t", 4.99, "M", 0.8, 1], ["t", 4.99, "M", 0.8, 1]]]]}
    # Partial: the solver's widths said three lanes where the map says two.
    union = {"kind": "street", "name": "Union Street", "lanes": 2, "road_m": 12.0, "road_source": "curb_geometry",
             "parking_sides": [1, -1], "xs": [
                 [10.0, 6.0, -6.0, "S", "p", [["p", 2.3, "N", 0.5, 0, "parallel"], ["t", 2.47, "M", 0.8, -1],
                                             ["t", 2.47, "M", 0.8, 1], ["t", 2.47, "M", 0.8, 1],
                                             ["p", 2.3, "N", 0.5, 0, "parallel"]], ["count"]]]}
    # Narrow, the parking recorded at both kerbs: one lane both ways use, no line down it.
    casa = {"kind": "street", "name": "Casa Way", "lanes": 2, "road_m": 8.6, "road_source": "curb_geometry",
            "parking_sides": [1, -1], "xs": [
                [10.0, 4.3, -4.3, "S", "p", [["p", 2.3, "N", 0.5, 0, "parallel"], ["t", 4.0, "M", 0.8, 0, "shared"],
                                            ["p", 2.3, "N", 0.5, 0, "parallel"]], ["count"]]]}
    # Narrow, the parking only the solver's guess: given back, the left kerb's first.
    guess = dict(casa, name="Guess Way", parking_sides=[])
    # Drawn narrower than its record (11.8 m on record, 8.1 m drawn by the lane cap): the
    # narrowness is the drawing's, so no shared lane -- the fallback keeps the map's two lanes.
    capped = dict(casa, name="Baker Street", road_m=11.8, road_source="row_minus_footways")
    # A named alley the solver left open: its open band is the lanes' room.
    alley = {"kind": "street", "name": "Bergen Alley", "road_m": 3.3, "road_source": "curb_geometry",
             "xs": [[2.0, 1.65, -1.65, "S", "u", [["u", 3.3, "N", 0.0, 0]], ["noroom"]]]}
    nameless = dict(alley, name=None)
    result = _run_lanes(f"""
    const KERB_RENDER_UNIFORM = true;
    const shape = (w, half) => {{ const b = crossSectionBandsNearMiddle(w, half); if (!b) return null;
      const marks = []; for (let k = 0; k < b.length - 1; k += 1) marks.push(crossSectionMarkKind(b[k], b[k + 1]));
      return {{ kinds: b.map((x) => x.kind[0] + (x.dir > 0 ? ">" : x.dir < 0 ? "<" : "") + (x.sub === "shared" ? "=" : "")).join(" "),
               widths: b.map((x) => +(x.left - x.right).toFixed(2)), marks }}; }};
    console.log(JSON.stringify({{ lombard: shape({json.dumps(lombard)}, 4.95), union: shape({json.dumps(union)}, 6.0),
      casa: shape({json.dumps(casa)}, 4.3), guess: shape({json.dumps(guess)}, 4.3), capped: shape({json.dumps(capped)}, 4.05),
      alley: shape({json.dumps(alley)}, 1.65), nameless: shape({json.dumps(nameless)}, 1.65) }}));
    """)
    assert result["lombard"]["kinds"] == "t> t> t>" and result["lombard"]["widths"] == [3.3, 3.3, 3.3]
    assert result["lombard"]["marks"] == ["lane", "lane"]
    assert result["union"]["kinds"] == "p t< t> p" and result["union"]["widths"] == [2.3, 3.7, 3.7, 2.3]
    assert result["union"]["marks"] == [None, "centre", None]
    assert result["casa"]["kinds"] == "p t= p" and result["casa"]["widths"] == [2.3, 4.0, 2.3]
    assert result["casa"]["marks"] == [None, None]
    assert result["guess"]["kinds"] == "t< t> p" and result["guess"]["widths"] == [3.15, 3.15, 2.3]
    assert result["capped"] is None
    assert result["alley"]["kinds"] == "t=" and result["alley"]["widths"] == [3.3]
    assert result["nameless"] is None


def test_a_bike_lane_sfmta_records_takes_the_width_the_map_left_to_the_traffic_lanes() -> None:
    """docs/127. Lanes over 4.5 m were width nothing explained; where SFMTA's Bikeway Network has
    a class II lane the map does not tag (applyBikeways sets ``_bikeRecorded``), the lane goes in
    beside the parked cars at that kerb -- only where the traffic lanes still fit beside it."""
    way = {"kind": "street", "name": "North Point Street", "lanes": 2, "road_m": 14.9, "road_source": "curb_geometry",
           "parking_sides": [1, -1], "_bikeRecorded": [1, -1], "xs": [
               [10.0, 7.45, -7.45, "S", "r", [["p", 2.3, "N", 0.5, 0, "parallel"], ["t", 5.15, "M", 0.8, -1],
                                             ["t", 5.15, "M", 0.8, 1], ["p", 2.3, "N", 0.5, 0, "parallel"]]]]}
    tight = dict(way, road_m=9.8, xs=[[10.0, 4.9, -4.9, "S", "r", [["p", 2.3, "N", 0.5, 0, "parallel"],
                                                                   ["t", 2.6, "M", 0.8, -1], ["t", 2.6, "M", 0.8, 1],
                                                                   ["p", 2.3, "N", 0.5, 0, "parallel"]]]])
    result = _run_lanes(f"""
    const KERB_RENDER_UNIFORM = true;
    const shape = (w, half) => {{ const b = crossSectionBandsNearMiddle(w, half); if (!b) return null;
      const marks = []; for (let k = 0; k < b.length - 1; k += 1) marks.push(crossSectionMarkKind(b[k], b[k + 1]));
      return {{ kinds: b.map((x) => x.kind[0]).join(""), widths: b.map((x) => +(x.left - x.right).toFixed(2)), marks }}; }};
    console.log(JSON.stringify({{ wide: shape({json.dumps(way)}, 7.45), tight: shape({json.dumps(tight)}, 4.9) }}));
    """)
    assert result["wide"]["kinds"] == "pbttbp"
    assert result["wide"]["widths"] == [2.3, 1.7, 3.45, 3.45, 1.7, 2.3]
    assert result["wide"]["marks"] == ["edge", "edge", "centre", "edge", "edge"]
    # No room: the record's lane is not squeezed in under the least a traffic lane may be.
    assert result["tight"]["kinds"] == "pttp"


def test_a_crossing_ends_on_the_kerb_the_model_drew_not_on_the_curb_return() -> None:
    """The ray through the city's kerb lines, cast along the crossing, meets the curb return
    at a corner a metre or so beyond the straight kerb the carriageway is drawn to. Each end
    is walked back in until it stands on the drawn roadway; an end already on it stays, and
    one that finds no roadway within a metre and a half is left where the city put it."""
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
addCarriagewaySegment(-30, 0, 30, 0, 5);          // kerbs at z = +-5
const overshot = endCrossingOnDrawnKerb([asLonLat(0, -6.2), asLonLat(0, 5.9)]);
const exact = endCrossingOnDrawnKerb([asLonLat(0, -5), asLonLat(0, 5)]);
const lost = endCrossingOnDrawnKerb([asLonLat(0, -9), asLonLat(0, 5)]);
const z = (pts) => pts.map((p) => +(-xy(p[0], p[1])[1]).toFixed(2));
console.log(JSON.stringify({ overshot: z(overshot), walked: overshot.walkedBackM, exact: z(exact),
                             lost: z(lost) }));
""")
    assert abs(result["overshot"][0] + 5) <= 0.1 and abs(result["overshot"][1] - 5) <= 0.1, result
    assert result["walked"] == [1.2, 0.9]
    assert result["exact"] == [-5, 5]
    assert result["lost"][0] == -9 and abs(result["lost"][1] - 5) <= 0.1


def test_a_crossing_end_is_checked_against_the_ramp_inventorys_corner() -> None:
    """Public Works lists every corner leg at the intersection's own position, named by
    corner, with or without a ramp. A crossing end in that corner's quadrant finds the
    record; a single-letter leg (N) belongs to both corners it touches; a place with no
    intersection record within reach is no record at all."""
    result = _run_crossing("""
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
indexCurbRamps([
  { p: asLonLat(0, 0), c: "NE", f: [] },
  { p: asLonLat(0, 0), c: "SW", f: ["no_ramp"] },
  { p: asLonLat(0, 0), c: "N", f: [] },
]);
console.log(JSON.stringify({
  ne: rampRecordAt(6, -6), sw: rampRecordAt(-6, 6), nw: rampRecordAt(-6, -6), se: rampRecordAt(6, 6),
  far: rampRecordAt(60, 60), corner: cornerOf(0, 0, 3, -4),
}));
""")
    assert result == {"ne": "ramp", "sw": "no_ramp", "nw": "ramp", "se": None, "far": None,
                      "corner": "NE"}, result


def test_municipal_ramp_points_are_not_treated_as_sf_intersection_centres() -> None:
    result = _run_crossing("""
const ll = (x, z) => [x / metersPerLon, -z / metersPerLat];
indexCurbRamps([
  { p: ll(15, 5), c: null, f: [], position_basis: "physical_point" },
]);
console.log(JSON.stringify({
  actual: rampRecordAt(15, 5), near: rampRecordAt(16, 5),
  unrelatedCorner: rampRecordAt(5, 5), far: rampRecordAt(100, 100),
}));
""")
    assert result == {"actual": "ramp", "near": "ramp", "unrelatedCorner": None, "far": None}


def test_non_sf_crossing_end_uses_only_mapped_accessible_kerb_lips() -> None:
    result = _run_crossing("""
const ll = (x, z) => [x / metersPerLon, -z / metersPerLat];
addCarriagewaySegment(-20, 0, 20, 0, 6);
indexOsmCurbRamps([
  {kind: "curb_ramp", point: ll(0, 5.5), kerb_type: "lowered", accessible_lip: true},
  {kind: "curb_ramp", point: ll(0, -5.5), kerb_type: "raised", accessible_lip: false},
]);
const span = endCrossingOnDrawnKerb([ll(0, 6), ll(0, -6)]);
console.log(JSON.stringify({
  north: +(-xy(...span[0])[1]).toFixed(2),
  south: +(-xy(...span[1])[1]).toFixed(2),
  northRamp: rampRecordAt(0, 5.5), southRamp: rampRecordAt(0, -5.5),
  provenance: span.provenance,
}));
""")
    assert result["north"] == 5.5
    assert result["south"] <= -5.9
    assert result["northRamp"] == "ramp"
    assert result["southRamp"] == "no_ramp"
    assert result["provenance"].endswith("+osm_kerb_node")


def test_nothing_runs_at_the_top_level_before_the_bindings_it_reads_exist() -> None:
    """The page ran `indexCurbRamps(...)` a hundred lines above `const rampNodeGrid`, and every
    test here passed while the browser threw a ReferenceError and drew nothing: the tests pull
    functions out by name and never run the script top to bottom. This walks the top-level
    statements in order and, for each call made there, follows the called functions two levels
    down for a `const` or `let` the top level has not reached yet."""
    js = _page_js()
    lines = js.split("\n")
    declared_at: dict[str, int] = {}
    for n, line in enumerate(lines):
        m = re.match(r"(?:const|let) ([A-Za-z_$][\w$]*)\b", line)
        if m:
            declared_at[m.group(1)] = n
    function_names = set(re.findall(r"^(?:async )?function ([A-Za-z_$][\w$]*)\(", js, re.M))

    def body_identifiers(name: str, depth: int, seen: set[str]) -> set[str]:
        if name in seen or name not in function_names:
            return set()
        seen.add(name)
        body = re.sub(r"//[^\n]*", "", _extract(name, js))   # prose is not a read
        # `data.bbox` is a property, not the top-level `bbox`.
        words = set(re.findall(r"(?<![\w$.])[A-Za-z_$][\w$]*\b", body))
        # A name the function declares for itself shadows the top-level one; a name it asks
        # `typeof` about before reading is a guard, and the guard runs first.
        words -= set(re.findall(r"\b(?:const|let|var|function) ([A-Za-z_$][\w$]*)", body))
        words -= set(re.findall(r"typeof ([A-Za-z_$][\w$]*)", body))
        if depth > 0:
            for called in set(re.findall(r"\b([A-Za-z_$][\w$]*)\(", body)) & function_names:
                words |= body_identifiers(called, depth - 1, seen)
        return words

    offences = []
    brace_depth = 0
    for n, line in enumerate(lines):
        at_top = brace_depth == 0
        brace_depth += line.count("{") - line.count("}")
        m = re.match(r"([A-Za-z_$][\w$]*)\(.*\);\s*$", line)
        if not at_top or not m or m.group(1) not in function_names:
            continue
        reads = body_identifiers(m.group(1), 2, set())
        late = sorted(v for v in reads if v in declared_at and declared_at[v] > n)
        if late:
            offences.append(f"line {n}: {line.strip()} reads {late} declared later")
    assert not offences, "\n".join(offences)


def test_the_ground_in_an_approach_cut_never_climbs_onto_the_deck_over_the_portal() -> None:
    """Bush Street stands on the Stockton Tunnel's south portal. The terrain grid has no
    ground returns under that deck and was filled from the hill either side, so the cut's
    last metres stood seven metres up on the deck and the road ramped onto it. Inside the
    cut the ground is held to the road line from the mouth's fitted level to the grid's own
    level at the cut's far end; beside the cut the hill is the hill."""
    js = _page_js()
    # The preamble's flat-ground stand-ins give way to the real functions under test.
    core = "\n".join(line for line in PREAMBLE.split("\n")
                     if not any(name in line for name in ("wayFollowsCut", "cutLiftAt", "sameLevelLegs")))
    parts = [core, """
const TERRAIN_FRAME = {};
// The grid: the hill at 36 m everywhere except a 40 m open cut, whose floor descends from
// 28 m to the mouth at x = 100 -- and whose last 10 m are under the deck, read as 36 m.
function terrainHeightAt(x, z) {
  if (Math.abs(z) < 6 && x >= 60 && x < 90) return 28 + (x - 60) * 0.03;
  return 36;
}
const asLonLat = (xm, zm) => [xm / metersPerLon, -zm / metersPerLat];
// Bush Street, across the cut on the deck over the mouth.
const DATA = { ways: [{ tunnel_approach: "start", tunnel_approach_road_z: 29.3, road_m: 14,
                        points: [asLonLat(60, 0), asLonLat(100, 0)] },
                      { kind: "street", road_m: 10, points: [asLonLat(97, -30), asLonLat(97, 30)] }] };
"""]
    parts += [_extract(name, js) for name in ("approachRoadAt", "groundLiftAt", "cutLiftAt", "wayFollowsCut")]
    parts.append(re.search(r"const CUT_ALONG_COS = [^;]+;", js).group(0))
    for constant in ("APPROACH_CUT_MARGIN_M",):
        found = re.search(rf"const {constant} = [0-9.]+;", js)
        assert found, constant
        parts.append(found.group(0))
    cuts = js[js.index("const APPROACH_CUT_REACH_M = "):]
    # The cuts, the mouths given cuts of their own, and how far a crossing street's deck reaches.
    parts.append(cuts[:cuts.index("//: The cut's road level at a point inside a cut")])
    parts.append("""
console.log(JSON.stringify({
  underDeck: cutLiftAt(97, 0), atMouth: cutLiftAt(100, 0), farEnd: cutLiftAt(61, 0),
  midCut: cutLiftAt(80, 0), beside: cutLiftAt(97, 15), hill: cutLiftAt(200, 0),
  // The deck itself keeps the grid: one point, two heights, the way decides.
  deckOverPortal: groundLiftAt(97, 0),
  // Well outside the mouth everything stands on the cut's road line, whatever the grid's fill
  // says: a cross street there met the approach road a metre or two up.
  crossStreetInCut: groundLiftAt(80, 0),
  alongCut: wayFollowsCut({ kind: "street", points: [asLonLat(40, 1), asLonLat(99, 1)] }),
  acrossCut: wayFollowsCut({ kind: "street", points: [asLonLat(97, -30), asLonLat(97, 30)] }),
  elsewhere: wayFollowsCut({ kind: "street", points: [asLonLat(300, 0), asLonLat(400, 0)] }),
}));
""")
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    # Under the deck the ground is the road line, not the 36 m fill; at the mouth, the
    # fitted level; where the grid has the cut floor, the lower of the two.
    assert 29.0 < result["underDeck"] < 29.4, result
    assert abs(result["atMouth"] - 29.3) < 1e-6, result
    assert result["midCut"] <= 28 + 20 * 0.03 + 1e-9, result
    assert abs(result["farEnd"] - 28.0) < 0.05, result
    assert result["beside"] == 36 and result["hill"] == 36, result
    assert result["deckOverPortal"] == 36, result
    assert result["crossStreetInCut"] <= 28 + 20 * 0.03 + 1e-9, result
    assert result["alongCut"] is True and result["acrossCut"] is False and result["elsewhere"] is False, result


def test_a_surface_is_refined_until_it_can_follow_the_hill() -> None:
    """A yard drawn as one polygon, a fence panel, a block's pavement underlay: lifted at their
    corners alone they cut through the hill between them. Every triangle with an edge over
    TERRAIN_REFINE_M is bisected along its longest edge until none is; a long thin strip splits
    along its length only; two triangles sharing a split edge share the new vertex."""
    js = _page_js()
    parts = ["""
class Float32BufferAttribute {
  constructor(array, itemSize) { this.array = Float32Array.from(array); this.itemSize = itemSize; this.count = this.array.length / itemSize; }
}
class BufferGeometry {
  constructor() { this.attributes = {}; this.index = null; this.groups = []; this.userData = {}; }
  setAttribute(n, a) { this.attributes[n] = a; return this; }
  getAttribute(n) { return this.attributes[n]; }
  setIndex(i) { this.index = i.isBufferAttribute ? i : { array: Uint32Array.from(i), count: i.length }; return this; }
  dispose() {}
}
class BufferAttribute {
  constructor(array, itemSize) { this.isBufferAttribute = true; this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
const THREE = { Float32BufferAttribute, BufferAttribute, BufferGeometry };
"""]
    # The desktop's cut (the headset's is coarser).
    parts.append("const HEADSET = false;")
    for constant in ("TERRAIN_REFINE_M", "TERRAIN_CHORD_M", "TERRAIN_REFINE_MIN_M", "TERRAIN_REFINE_GROWTH"):
        parts.append(re.search(rf"const {constant} = (?:HEADSET \? [0-9.]+ : )?[0-9.]+;", js).group(0))
    # The hard cap on how far a mesh may be cut, which the lattice branch is held to.
    parts.append(re.search(r"const REFINE_VERTEX_CAP = [0-9_]+;", js).group(0))
    # Flat ground first: nothing bends, only length splits.
    parts.append("let TERRAIN_FRAME = null; let terrainHeightAt = () => 0; "
                 "let groundLiftAt = (x, z) => terrainHeightAt(x, z);")
    parts.append(re.search(r"const REFINE_TRIANGLES_PER_STEP = [0-9]+;", js).group(0))
    parts += [_extract(name, js) for name in ("runSteps", "refineForTerrainSteps", "refineForTerrain")]
    parts.append("""
// Two triangles making a 40 m x 2 m strip, sharing the diagonal.
const g = new BufferGeometry();
g.setAttribute("position", new Float32BufferAttribute([0,0,0, 40,0,0, 40,0,2, 0,0,2], 3));
g.setAttribute("uv", new Float32BufferAttribute([0,0, 1,0, 1,1, 0,1], 2));
g.setIndex([0, 1, 2, 0, 2, 3]);
const r = refineForTerrain(g);
const p = r.getAttribute("position"), idx = r.index.array;
let longest = 0;
const edges = new Set();
for (let t = 0; t < idx.length; t += 3) {
  for (const [a, b] of [[idx[t], idx[t+1]], [idx[t+1], idx[t+2]], [idx[t+2], idx[t]]]) {
    longest = Math.max(longest, Math.hypot(p.array[a*3] - p.array[b*3], p.array[a*3+2] - p.array[b*3+2]));
    edges.add(a < b ? `${a}:${b}` : `${b}:${a}`);
  }
}
// Every vertex is used by an index; no vertex stands alone.
const used = new Set(idx);
// Now a hill: a 4 m x 4 m square (under the length limit) over ground that bumps 0.6 m in
// the middle is split until its edges follow the bump; the same square on flat ground is not.
const square = () => { const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([0,0,0, 6,0,0, 6,0,6, 0,0,6], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const flat = refineForTerrain(square()).index.array.length / 3;
TERRAIN_FRAME = {}; terrainHeightAt = (x, z) => Math.max(0, 1.2 - 0.3 * Math.hypot(x - 3, z - 3));
const bumped = refineForTerrain(square()).index.array.length / 3;
// A tunnel approach changes the actual ground height without changing the raw terrain grid.
// Refinement must use the same lift that the finished mesh receives.
terrainHeightAt = () => 0;
groundLiftAt = (x, z) => Math.max(0, 1.2 - 0.3 * Math.hypot(x - 3, z - 3));
const approachBumped = refineForTerrain(square()).index.array.length / 3;
// Two parts meeting along the line z = 2 -- the strip above and a wider slab below, built
// with different vertices -- are cut at the same x along it, so the seam between them has
// no T-junction to open on a hill.
TERRAIN_FRAME = null; terrainHeightAt = () => 0; groundLiftAt = () => 0;
const cutsAlong = (geom, zLine) => { const q = refineForTerrain(geom); const pp = q.getAttribute("position"); const xs = new Set();
  for (let i = 0; i < pp.count; i += 1) if (Math.abs(pp.array[i * 3 + 2] - zLine) < 1e-6) xs.add(pp.array[i * 3].toFixed(3));
  return [...xs].sort(); };
const upper = new BufferGeometry();
upper.setAttribute("position", new Float32BufferAttribute([1,0,2, 41,0,2, 41,0,4, 1,0,4], 3)); upper.setIndex([0, 1, 2, 0, 2, 3]);
const lower = new BufferGeometry();
lower.setAttribute("position", new Float32BufferAttribute([1,0,-30, 41,0,-30, 41,0,2, 1,0,2], 3)); lower.setIndex([0, 2, 1, 0, 3, 2]);
const seamUpper = cutsAlong(upper, 2), seamLower = cutsAlong(lower, 2);
console.log(JSON.stringify({ tris: idx.length / 3, vertices: p.count, longest, used: used.size,
  uvMid: Array.from(r.getAttribute("uv").array).slice(8, 10), unrefined: refineForTerrain(new BufferGeometry()) instanceof BufferGeometry,
  flat, bumped, approachBumped, seamUpper, seamLower }));
""")
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    limit = float(re.search(r"const TERRAIN_REFINE_M = ([0-9.]+);", js).group(1))
    # Edges are cut where they cross the lines of a world lattice TERRAIN_REFINE_M apart, so
    # no edge is longer than a lattice cell's diagonal.
    assert result["longest"] <= limit * math.sqrt(2) + 1e-6, result
    # Bisection along the longest edge each time: a strip this long ends as a few dozen small
    # triangles -- at least a pair per limit-length of strip -- not the tens of thousands a
    # grid over its bounding box would be.
    assert 2 * math.ceil(40 / limit) <= result["tris"] <= 200, result
    assert result["vertices"] == result["used"], result
    # The shared diagonal was split once for both triangles: fewer vertices than 3 per triangle.
    assert result["vertices"] < result["tris"] * 1.2, result
    # Interpolated attributes: the first midpoint's uv lies between its ends'.
    assert 0 <= result["uvMid"][0] <= 1 and 0 <= result["uvMid"][1] <= 1, result
    # Where the ground bends under a short edge it is split; where it is flat it is left --
    # as its two triangles when the square's diagonal is under the length limit, as four when
    # the diagonal alone is over it.
    flat_expected = 2 if math.hypot(6, 6) <= limit else 4
    assert result["flat"] == flat_expected and result["bumped"] > result["flat"], result
    assert result["approachBumped"] > result["flat"], result
    # The seam: both parts cut the shared line at the lattice's x = 12, 24, 36 and nowhere else.
    assert result["seamUpper"] == result["seamLower"], result
    assert set(result["seamUpper"]) >= {f"{k * limit:.3f}" for k in range(1, 4) if 1 < k * limit < 41}, result


def test_grass_excludes_paved_paths_and_hard_courts_but_not_sports_grass() -> None:
    js = _page_js()
    script = "\n".join([
        "const HARD_GROUND_CELL_M = 16;",
        "const HEADSET = false;",
        "const xy = (x, y) => [x, y];",
        "const clipRingToBox = (ring) => ring;",
        "const pavementTopAt = (x, z) => x > 10 && x < 11 ? 0.2 : undefined;",
        "const COURT_STYLE = {tennis: {surround: 1}, soccer: {surround: null}};",
        _extract("pointInRing", js),
        _extract("hardGroundExclusion", js),
        _extract("hardCourtFootprints", js),
        "const square = (x) => [[x,1],[x+2,1],[x+2,3],[x,3],[x,1]];",
        "const DATA = {ways:[{kind:'parking_lot',points:square(16)}]};",
        "const mask = hardGroundExclusion({front_walks:[{p:square(1)}], "
        "plazas:[{p:square(12)}], pitches:[{s:'tennis',p:square(4)}, "
        "{s:'soccer',p:square(7)}]});",
        "console.log(JSON.stringify([mask(2,-2),mask(5,-2),mask(8,-2),"
        "mask(10.5,-2),mask(13,-2),mask(15,-2),mask(17,-2)]));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [True, True, False, True, True, False, True]
    assert "ringGeometry(rings, PARK_Y, true, excludeParkAt)" in js
    assert "ringGeometry(rings, YARD_Y, true, excludeGrassAt)" in js
    # Grass is clipped to road geometry on the CPU; a fine GPU mask removes paths
    # and courts without deleting whole boundary triangles from the lawn.
    assert "const blockedAt = (x, y) => insideCarriageway(x, -y, 0.15);" in js
    assert "if (!(centre && (ra + rb + rc) >= (slabs ? 3 : 2))) kept.push(a, b, c);" in js
    assert 'maskedGrassMaterial(grassTexture("park", variant), grassMask' in js
    assert 'maskedGrassMaterial(grassTexture("yard", variant), grassMask' in js


def test_grass_fragment_mask_catches_paths_inside_large_triangles() -> None:
    js = _page_js()
    script = "\n".join([
        "const bbox = {west:0,east:2,south:0,north:2};",
        "const RING_BOX_MARGIN_M = 0; const xy = (x,y) => [x,y];",
        "const parkPavementAt = (x,z) => x < 1 && -z > 1;",
        "const insideCarriageway = (x,z) => x < 0.5 && -z < 0.5;",
        "const THREE = {RedFormat:'red',NearestFilter:'nearest',DoubleSide:2,",
        "DataTexture: class {constructor(data,width,height,format) {"
        "this.data=data;this.width=width;this.height=height;this.format=format;}},",
        "MeshStandardMaterial: class {constructor(options){this.options=options;}}};",
        "async function maybeYield(){}",
        "async " + _extract("grassHardMask", js), _extract("maskedGrassMaterial", js),
        "const mask=await grassHardMask((x,z)=>x>1 && -z>1);",
        "const material=maskedGrassMaterial(null,mask,0.97);",
        "const parkMaterial=maskedGrassMaterial(null,mask,0.97,true);",
        "const shader={uniforms:{},vertexShader:'#include <common>\\n#include <begin_vertex>',"
        "fragmentShader:'#include <common>\\n#include <clipping_planes_fragment>'};",
        "material.onBeforeCompile(shader);",
        "const parkShader={uniforms:{},vertexShader:'#include <common>\\n#include <begin_vertex>',"
        "fragmentShader:'#include <common>\\n#include <clipping_planes_fragment>'};",
        "parkMaterial.onBeforeCompile(parkShader);",
        "console.log(JSON.stringify({pixels:[...mask.texture.data],"
        "vertex:shader.vertexShader,fragment:shader.fragmentShader,"
        "parkFragment:parkShader.fragmentShader,uniform:!!shader.uniforms.groundHardMask,"
        "depthTest:material.options.depthTest}));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    assert result["pixels"] == [0, 255, 255, 128, 0, 0, 128, 0, 0]
    assert result["depthTest"] is False
    assert "vGroundHardUv" in result["vertex"]
    assert ").r < 0.25" in result["fragment"] and result["uniform"]
    assert ").r < 0.75" in result["parkFragment"]


def test_property_underlay_clips_park_without_erasing_front_lawns() -> None:
    js = _page_js()
    script = "\n".join([
        "const UNDERLAY_CELL_M = 16; const underlayGrid = new Map();",
        "const MAX_MITRE = 2.6;",
        "const xy = (x,y) => [x,y];",
        _extract("norm", js), _extract("mitredEdges", js), _extract("pointInRing", js),
        _extract("stampParkPavement", js), _extract("parkPavementAt", js),
        "stampParkPavement([[0,0],[10,0]], 4);",
        "console.log(JSON.stringify([parkPavementAt(5,0),parkPavementAt(5,1.9),"
        "parkPavementAt(5,2.1),parkPavementAt(11,0)]));",
    ])
    out = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [True, True, False, False]
    assert "data[iy * width + ix] = hard ? 0 : parkPavementAt(x, z) ? 128 : 255" in js


def test_a_facade_matched_from_its_photographs_outranks_the_die() -> None:
    """A building whose photographs were read (facade_fingerprints.json, smc.facades.match)
    carries the closest render's name and a confidence; at or above the threshold the
    renderer draws that material, below it the seeded die still chooses."""
    js = _page_js()
    parts = []
    for constant in ("MATERIALS", "ARCHETYPE_STYLE"):
        start = js.index(f"const {constant} = ")
        end = js.index("\n};\n", start) if constant == "ARCHETYPE_STYLE" else js.index("\n];\n", start)
        parts.append(js[start:end + 4])
    parts.append(re.search(r"const FACADE_MATCH_MIN_CONFIDENCE = [0-9.]+;", js).group(0))
    parts.append(js[js.index("const PHOTO_CLASS_TO_MATERIAL = "):js.index("};", js.index("const PHOTO_CLASS_TO_MATERIAL = ")) + 2])
    parts.append(re.search(r'const DEFAULT_CLADDING = "[a-z_]+";', js).group(0))
    parts.append("""const MATERIAL_ASSIGNMENTS = {
  assigned: { "42": { class: "wood_siding", confidence: 0.4, basis: "opus_wall_reading", colour: "#8a6f52" } },
  walls: { "43": ["stucco_render", 0.45, "t"] },
  wall_bases: { t: "business_type_prior_from_opus_reads" },
  type_priors: { restaurant: { class: "stucco_render", confidence: 0.45, colours: ["#d9d2c3"] } },
};""")
    parts += [_extract(name, js) for name in ("typePriorFor", "pickMaterial", "wallReadFor", "random")]
    parts.insert(0, "const SKIN_FROM_M = 15;")
    parts.append("""
console.log(JSON.stringify({
  opusRead: pickMaterial(7, 8, "restaurant", { m: "glass", conf: 2 }, 42).name,
  restaurantGlass: pickMaterial(7, 8, "restaurant", { m: "glass", conf: 2 }, 43).name,
  officeGlass: pickMaterial(7, 30, "office", { m: "glass", conf: 2 }).name,
  believed: pickMaterial(7, 12, "residential", { m: "brick", conf: 2 }).name,
  doubted: pickMaterial(7, 12, "residential", { m: "brick", conf: 0.2 }).name === pickMaterial(7, 12, "residential").name,
  unknownRender: pickMaterial(7, 12, "residential", { m: "thatch", conf: 0.9 }).name === pickMaterial(7, 12, "residential").name,
  glassOnAHouse: pickMaterial(7, 8, "residential", { m: "glass", conf: 2 }).name,
  nothingRead: pickMaterial(7, 12, "residential").name,
}));
""")
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    result = json.loads(out.stdout)
    assert result["believed"] == "brick" and result["doubted"] and result["unknownRender"], result
    # The matcher read the windows for the wall: with no window painted on it, a low building of
    # "glass" was a blank blue mirror. Only a tower's skin is believed (pickMaterial, 2026-12-23).
    assert result["glassOnAHouse"] == "concrete" and "const SKIN_FROM_M = 15;" in js, result
    # Nothing read off the building: concrete, not a die's throw.
    assert result["nothingRead"] == "concrete", result
    # Opus read the wall apart from its windows: that is the shell, whatever the matcher said.
    assert result["opusRead"] == "wood", result
    # A restaurant's glass is its windows; it takes its kind's read wall. An office's is a skin.
    assert result["restaurantGlass"] == "stucco" and result["officeGlass"] == "glass", result


# ---- a mapped footway does not pave the roadway ------------------------------------------


FIT_FUNCTIONS = (*CARRIAGEWAY_FUNCTIONS, "insideMeasuredCarriageway", "walkWidthAgainstMeasuredKerbs")


def _run_fit(js_body: str) -> dict:
    js = _page_js()
    parts = [PREAMBLE, FLAT_GROUND,
             "const WALK_FIT_SAMPLE_M = 2.0;", "const WALK_FIT_MIN_M = 1.2;",
             'const MEASURED_ROAD_SOURCES = new Set(["curb_geometry", "official_curbs", '
             '"divided_half", "tunnel_cut", "curb_profile", "lidar_profile"]);']
    parts += [_extract(name, js) for name in FIT_FUNCTIONS]
    parts.append(js_body)
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_a_footway_is_narrowed_to_the_measured_kerb_rather_than_paved_over_the_road():
    """14th Street in Oakland: the lidar measured 18.16 m across, the mapped footway sits closer.

    A mapped footway carries no width in most cities, so it is drawn at the 3.6 m fallback,
    centred on a line drawn by eye. Where that line runs inside a measured kerb the slab went
    on the asphalt -- and not far enough in for the carriageway guard to drop the run, which
    asks about the centreline and about both edges together and rightly keeps a pavement that
    merely abuts a kerb. Deleting it is the wrong answer: at every tolerance that caught this,
    a third of the corridor's 200 km of footway went with it. The strip is narrowed instead.
    """
    body = """
    const lon = (x) => x / metersPerLon;
    const lat = (y) => y / metersPerLat;
    // A measured carriageway 18.16 m across: the kerb stands at 9.08 m.
    const measured = { road_source: "lidar_profile" };
    for (let x = 0; x < 120; x += 10) addCarriagewaySegment(x, 0, x + 10, 0, 18.16 / 2, measured);
    // A footway centred 10.2 m out: at 3.6 m wide its inner edge reaches 8.4 m, which is
    // 0.68 m inside the kerb.
    const over = [[lon(0), lat(10.2)], [lon(60), lat(10.2)], [lon(120), lat(10.2)]];
    // And one centred 11.0 m out, whose inner edge sits on the kerb.
    const beside = [[lon(0), lat(11.0)], [lon(60), lat(11.0)], [lon(120), lat(11.0)]];
    console.log(JSON.stringify({
      over: +walkWidthAgainstMeasuredKerbs(over, 3.6).toFixed(2),
      beside: +walkWidthAgainstMeasuredKerbs(beside, 3.6).toFixed(2),
    }));
    """
    out = _run_fit(body)
    # Narrowed by twice the intrusion, so the edge clears the kerb.
    assert 2.4 < out["over"] < 2.7, out
    # The one that only abuts is left exactly as it was.
    assert out["beside"] == 3.6, out


def test_a_footway_beside_an_inferred_width_is_left_alone():
    """Where the carriageway width is our guess, the mapper's pavement is not narrowed for it.

    Villa Terrace is drawn 53 m across because its right of way minus footways says so. A
    pavement inside that is our error, not the mapper's, and narrowing it would be believing
    the wrong number twice.
    """
    body = """
    const lon = (x) => x / metersPerLon;
    const lat = (y) => y / metersPerLat;
    const inferred = { road_source: "row_minus_footways" };
    for (let x = 0; x < 120; x += 10) addCarriagewaySegment(x, 0, x + 10, 0, 53.4 / 2, inferred);
    const walk = [[lon(0), lat(10.2)], [lon(120), lat(10.2)]];
    console.log(JSON.stringify({ width: +walkWidthAgainstMeasuredKerbs(walk, 3.6).toFixed(2) }));
    """
    assert _run_fit(body)["width"] == 3.6


# ---- a name on the map is a name, not a board lying over the blocks -----------------------


def test_a_label_keeps_its_size_on_screen_rather_than_in_the_world():
    """A district name was a 145-metre sprite and a street name a 78-metre one.

    From two hundred metres up over Palo Alto the region's own title covered the block it
    named; from a low camera in San Jose a street name filled the view. A name belongs to the
    reader rather than to the ground, so it is drawn at a fixed share of the viewport and
    hidden past the distance its kind is worth reading at.
    """
    js = _page_js()
    assert "labelScreenH" in js, "labels are still sized in world metres"
    assert "LABEL_SCREEN_H" in js and "LABEL_RANGE_M" in js
    # Nothing left that scales a label by a count of metres.
    assert "sprite.scale.set(scale, scale * 0.25, 1)" not in js
    # And the ranges are sane: a street name goes before a district name does.
    street = float(re.search(r"LABEL_RANGE_M = \{ street: ([0-9.]+)", js).group(1))
    district = float(re.search(r"LABEL_RANGE_M = \{ street: [0-9.]+, district: ([0-9.]+)", js).group(1))
    assert 100 < street < district


def test_a_long_name_is_fitted_rather_than_chopped_at_a_fixed_count():
    """"University Avenue and the st" is not the name of anywhere."""
    js = _page_js()
    assert "text.slice(0, 28)" not in js, "names are still cut at a fixed character count"
    assert "\\u2026" in js or "…" in js, "a shortened name should say that it was shortened"


# ---- a right of way is not a carriageway -------------------------------------------------


def test_a_right_of_way_far_over_the_class_prior_is_another_streets_record():
    """Villa Terrace is about eight metres across and took a 53.4 m right of way.

    A right of way is the whole legal strip -- setbacks, stairs, the slope easement on a hill
    -- so it is always larger than the roadway, and the builder took it as the roadway wherever
    the kerbs had not been surveyed. The kerb envelope already catches this for the streets it
    can check: Brant Alley carrying 27.7 m between kerbs 4 m apart, because the centreline
    index matched it to the avenue it leaves from. On a street with no measured kerb there was
    nothing to catch it, and 496 ways across three San Francisco districts drew at the 16.5 m
    cap on an inferred width.
    """
    import importlib
    import sys as _sys

    _sys.path.insert(0, str(ROOT / "scripts"))
    builder = importlib.import_module("build_sf_corridor_3d")
    assert builder.ROW_PRIOR_MAX_FACTOR > 1.0, "a right of way is always larger than its roadway"

    from smc.facts.build_cross_sections import prior_width_m

    residential = {"highway": "residential"}
    prior = prior_width_m(residential)
    # Villa Terrace's record, through the same arithmetic the builder uses.
    row_m = 59.0
    walk = min(3.0, row_m * 0.18)
    from_row = max(2.5, row_m - 2.0 * walk)
    assert from_row > prior * builder.ROW_PRIOR_MAX_FACTOR, (from_row, prior)
    # And a right of way that is merely generous is still believed.
    ordinary = 14.0
    ordinary_road = max(2.5, ordinary - 2.0 * min(3.0, ordinary * 0.18))
    assert ordinary_road <= prior * builder.ROW_PRIOR_MAX_FACTOR, (ordinary_road, prior)


def test_the_survey_layers_stand_on_the_ground_with_the_streets():
    """The measured-kerb bands lay 74 m under the Sunset.

    They are built in the flat model's frame beside the streets and were left out of the lift
    that puts the streets on the hill, so the layer sat at the flat height while the city
    around it had been raised. Nobody had seen it because the layer is off until asked for.
    """
    js = _page_js()
    lift = js[js.index('liftOntoGroundAsync(groups.streets'):]
    lift = lift[:lift.index("settleOntoPavement()")]
    for group in ("kerbs", "official", "chunks"):
        assert f'"{group}"' in lift, f"groups.{group} is still left off the ground"


# ---- the kerb everybody gets, the bench, and the bore ------------------------------------


def test_every_kerb_is_drawn_the_way_an_unmeasured_one_is():
    """The measurements stay on the way; they are not what the renderer draws from.

    A measured kerb and an inferred one were drawn by two different paths, and the measured
    one breaks: at Pine and Stockton the corner is assembled from the two legs' own kerb lines,
    the lines disagree where the survey put them, and the corner is dropped -- a staircase of
    disconnected slabs with the road showing between them. An inferred kerb has no disagreement
    to have.
    """
    js = _page_js()
    assert "const KERB_RENDER_UNIFORM = true;" in js
    # Nothing reads the per-way height directly any more.
    assert "way.kerb_m || KERB_FALLBACK" not in js
    assert "function renderedKerbHeight(way)" in js
    # And the per-station envelope is not what the width comes from while it is on.
    fn = _extract("halfWidthAt", js)
    assert "KERB_RENDER_UNIFORM" in fn, "halfWidthAt still widens along the block"


def test_a_bench_is_drawn_where_the_map_has_one():
    """242 in downtown Berkeley, 139 in Palo Alto, 98 in Oakland, in every catalogue from the
    start because a bench carries an amenity tag -- and nothing drew them."""
    js = _page_js()
    assert "function addBenches(records)" in js
    assert "benches: addBenches(inferred.benches || [])" in js
    for part in ("BENCH_LENGTH_M", "BENCH_SEAT_Y_M", "BENCH_BACK_H_M"):
        assert part in js, part
    collected = (ROOT / "scripts" / "build_street_furniture.py").read_text()
    assert 'tags.get("amenity") == "bench"' in collected
    assert '"benches"' in collected


def test_the_bore_carries_the_road_through_it():
    """The markings were painted over the lining's own concrete: the road stopped at the portal.

    A carriageway is its surface, its centre line and its two edges. Inside the tunnel only the
    centre line was there.
    """
    js = _page_js()
    for piece in ("tunnel_road", "TUNNEL_ROAD_Y_M", "TUNNEL_EDGE_INSET_M"):
        assert piece in js, piece
    # And the lamps are fittings with dark between them, not one lit seam.
    assert "TUNNEL_LAMP_GAP_M" in js and "TUNNEL_LAMP_M" in js


def test_the_street_furniture_the_map_has_is_actually_asked_for():
    """A bus stop is a highway tag, not an amenity, and was never fetched in any region."""
    source = renderer_source()
    query = source[source.index("def overpass_query"):source.index('");out geom;"')]
    for tag in ('node["highway"="bus_stop"]', 'node["traffic_sign"]',
                'node["highway"="street_lamp"]', 'public_transport'):
        assert tag in query, tag


def test_a_pavement_is_not_one_slab_stamped_across_the_city():
    """Tiled edge to edge, one scored slab puts its aggregate, its staining and its broom
    marks in the same place on every slab in the city, and a pavement reads from above as a
    chequerboard of one square. Each slab in the block is poured off its own seed."""
    js = _page_js()
    assert "const SLAB_BLOCK" in js
    assert "function sidewalkSlab(variant, size, seed)" in js
    assert "const grit = (n) => random(n + seed * 977);" in js
    # The grain only: every slab is the one pour's colour, no slab a shade off the next.
    slab = js[js.index("function sidewalkSlab("):js.index("function sidewalkTexture(")]
    assert "const base = [0x69, 0x6d, 0x65];" in slab and "tone" not in slab
    # And every UV written for a pavement is in units of the block, not of the slab: divide by
    # the slab and one slab's ground shows the whole block squeezed into it.
    # (walkRowM counts the rows across a walk in slabs; it writes no UV.)
    row_fn = js[js.index("function walkRowM("):js.index("\n}\n", js.index("function walkRowM("))]
    assert "/ SLAB_M" not in js.replace(row_fn, ""), "a pavement UV is still in slab units"
    assert "const WALK_UV_M = SLAB_M * SLAB_BLOCK;" in js


def test_inland_water_lies_at_its_own_level_and_its_own_size():
    """A pond, a fountain or a reservoir above the sea is drawn at its shore's level, not
    the sea's: its bed is cut below that level and the water is its mapped shape. A body too
    small for the 2 m grid to draw is a round basin with a kerb of the same area, never a
    square block of one or two grid cells."""
    js = _page_js()
    assert "const INLAND_WATER_MIN_ABOVE_SEA_M = 3.0" in js
    assert "function inlandWaterAt(x, z)" in js
    assert "const inland = apron > 0 ? 0 : inlandWaterAt(x, z);" in js
    assert "if (inland === 1) return { y: edge - TERRAIN_MESH_UNDER_M - earthDrop(x, z), colour: TERRAIN_BED };" in js
    assert "INLAND_WATER_BASIN_CELLS" in js and "water.basin" in js
    assert '"inland-water-rims"' in js


def test_the_page_draws_no_loader_of_its_own():
    """The app shell's "Entering the world" cover is the only loader; the page's own progress
    line stays in the document for the shell to read but is never drawn."""
    js = _page_js()
    page = renderer_source()
    assert "#progress { position:fixed; width:1px; height:1px; overflow:hidden;" in page
    shell = (ROOT / "tools" / "app_template.html").read_text()
    assert "Entering the world" in shell and "const drawBar = () =>" in shell
    assert "fill.style.width" not in shell
    assert js


def test_the_census_parks_a_block_and_the_lanes_are_rebuilt_from_its_edge() -> None:
    """SFMTA's parking census says which blocks of a way are parked (docs/75). On a parked block
    the kerb travel lanes give way to parking lanes and the lanes left are rebuilt between them;
    off the block the way's own sides hold. A one-sided census block takes the side the map or
    the meters already park rather than adding a second."""
    way = {"kind": "street", "name": "Test Street", "road_m": 14.0, "road_source": "curb_geometry", "lanes": 4,
           "xs": [[a, 7.0, -7.0, "M", "r", [["t", 3.5, "M", 0.8, -1], ["t", 3.5, "M", 0.8, -1],
                                            ["t", 3.5, "M", 0.8, 1], ["t", 3.5, "M", 0.8, 1]]] for a in (10, 50, 150)],
           "_parkingBlocks": [{"from": 0, "to": 100, "sides": [1, -1], "sure": 0.77, "cnn": "1"}]}
    one_sided = dict(way, parking_sides=[-1], _parkingOwn=[-1],
                     _parkingBlocks=[{"from": 0, "to": 100, "sides": [1], "sure": 0.55, "cnn": "2"}])
    result = _run_lanes(f"""
    const way = {json.dumps(way)}, one = {json.dumps(one_sided)};
    const kinds = (w, a) => (crossSectionBands(w, a, 7.0) || []).map((b) => b.kind);
    console.log(JSON.stringify({{
      on: kinds(way, 50), off: kinds(way, 150), sidesOn: parkingSidesAt(way, 50), sidesOff: parkingSidesAt(way, 150),
      span: travelSpanAt(way, 50, 7.0), oneSides: parkingSidesAt(one, 50),
    }}));
    """)
    assert result["on"] == ["parking", "travel", "travel", "parking"], result["on"]
    assert result["off"] == ["travel"] * 4
    assert result["sidesOn"] == [1, -1] and result["sidesOff"] == []
    # The travel lanes run from the parked cars' edge: 14 m less two 2.4 m lanes (the test's own
    # constant), shared by the two left.
    assert abs(result["span"][0] - (7.0 - 2.4)) < 1e-9 and abs(result["span"][1] + (7.0 - 2.4)) < 1e-9
    assert result["oneSides"] == [-1]



def test_the_lane_rule_counts_from_the_map_and_sizes_from_what_is_left() -> None:
    """docs/126: a street the map counts no lanes on has one each way and no centre line; lanes
    wider than a lane is put parking at a bare kerb; a tagged street keeps its count where the
    lanes fit and keeps its lane lines; a two-way left-turn lane has its own yellow pair."""
    def row(bands):
        return [[a, 5.8, -5.8, "M", "r", bands] for a in (10, 50)]
    t = lambda d, k="t": [k, 2.9, "M", 0.8, d]  # noqa: E731
    untagged = {"kind": "street", "name": "Test Street", "road_m": 11.6, "road_source": "curb_geometry",
                "xs": row([t(-1), t(-1), t(1), t(1)])}
    oneway3 = dict(untagged, xs=row([t(1), t(1), t(1)]))
    tagged = dict(untagged, lanes=4)
    turn = {"kind": "street", "name": "Test Street", "road_m": 12.0, "road_source": "curb_geometry", "lanes": 3,
            "xs": [[a, 6.0, -6.0, "M", "r", [["t", 4.0, "M", 0.8, -1], ["n", 4.0, "M", 0.8, 0], ["t", 4.0, "M", 0.8, 1]]] for a in (10, 50)]}
    wide = {"kind": "street", "name": "Test Street", "road_m": 18.0, "road_source": "curb_geometry", "lanes": 4}
    parked = dict(wide, road_m=14.0, parking_sides=[1, -1])
    result = _run_lanes(f"""
    const shape = (w, half) => {{ const b = crossSectionBands(w, 10, half); if (!b) return null;
      const marks = []; for (let k = 0; k < b.length - 1; k += 1) marks.push(crossSectionMarkKind(b[k], b[k + 1]));
      return {{ kinds: b.map((x) => x.kind + (x.dir > 0 ? '+' : x.dir < 0 ? '-' : '')), marks,
                lanes: b.filter((x) => x.kind === 'travel').map((x) => +(x.left - x.right).toFixed(2)) }}; }};
    console.log(JSON.stringify({{
      untagged: shape({json.dumps(untagged)}, 5.8), threeOneWay: shape({json.dumps(oneway3)}, 5.8),
      tagged: shape({json.dumps(tagged)}, 5.8), turn: shape({json.dumps(turn)}, 6.0),
      wide: laneMarkingProfile({json.dumps(wide)}, 18.0), parked: laneMarkingProfile({json.dumps(parked)}, 14.0),
      parkedPaints: laneMarkingPaints(laneMarkingProfile({json.dumps(parked)}, 14.0)).map((m) => m.kind),
    }}));
    """)
    # Four guessed lanes on an untagged street: one each way, parking at both kerbs, no centre line.
    assert result["untagged"]["kinds"] == ["parking", "travel-", "travel+", "parking"], result["untagged"]
    assert result["untagged"]["marks"] == [None, None, None]
    assert all(2.75 <= w <= 4.3 for w in result["untagged"]["lanes"]), result["untagged"]["lanes"]
    # Three lanes all one way guessed on a two-way untagged street: the same.
    assert result["threeOneWay"]["kinds"] == ["parking", "travel-", "travel+", "parking"]
    # The same street tagged four lanes keeps them, with the double yellow and two lane lines.
    assert result["tagged"]["kinds"] == ["travel-", "travel-", "travel+", "travel+"]
    assert result["tagged"]["marks"] == ["lane", "centre", "lane"]
    # A two-way left-turn lane: a yellow pair each side, broken toward the turn lane.
    assert result["turn"]["marks"] == ["turn-right", "turn-left"], result["turn"]
    # No cross-section: the tagged count while the lanes fit beside the parking, a pair fewer when not,
    # and the lane lines are still painted (they were dropped under 2.6 m, leaving the yellow alone).
    assert result["wide"]["total"] == 4 and result["wide"]["opposing"]
    assert result["parked"]["total"] == 2 and result["parked"]["tagged"] == 4 and result["parked"]["forward"] == 1
    assert result["parkedPaints"] == ["centre", "centre"]
