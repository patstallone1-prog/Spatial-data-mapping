"""STOP before the crosswalk, floodlights off the courts, and the estuary drawn as water."""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from tests.test_corridor_geometry_rules import _extract, _page_js

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is needed to run the renderer's own code")


def _node(parts: list[str]) -> dict:
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@needs_node
def test_the_crosswalk_an_approach_stops_behind_is_a_painted_one_across_it() -> None:
    js = _page_js()
    result = _node([
        "const CROSSING_DEDUPE_CELL_M = 4; const crossingDrawGrid = new Map();",
        "const add = (pose) => { const k = `${Math.floor(pose.x / 4)}:${Math.floor(pose.z / 4)}`;"
        " if (!crossingDrawGrid.has(k)) crossingDrawGrid.set(k, []); crossingDrawGrid.get(k).push(pose); };",
        _extract("crossingBearingDifference", js),
        _extract("approachCrosswalk", js),
        # An approach from the east (u points east, out of the junction), 5 m to the kerb.
        "const a = { jx: 0, jz: 0, ux: 1, uz: 0, half: 5 };",
        "const none = approachCrosswalk(a);",
        # Unmarked, and one running along the street: neither is a crosswalk to stop behind.
        "add({ x: 8, z: 0, bearing: Math.PI / 2, length: 10, width: 3, tag: 'unmarked' });",
        "add({ x: 12, z: 0, bearing: 0, length: 10, width: 3 });",
        "const ignored = approachCrosswalk(a);",
        "add({ x: 9, z: 0.5, bearing: Math.PI / 2, length: 10, width: 3.7 });",
        "add({ x: 30, z: 0, bearing: Math.PI / 2, length: 10, width: 3 });",
        "console.log(JSON.stringify({ none, ignored, found: approachCrosswalk(a) }));",
    ])
    assert result["none"] is None and result["ignored"] is None
    found = result["found"]
    assert found["along"] == 9 and found["width"] == 3.7 and abs(found["side"]) == 0.5
    # Square across the street: no skew for the bar to follow.
    assert abs(found["slope"]) < 1e-9


def test_a_bar_behind_a_skewed_crosswalk_runs_parallel_to_it() -> None:
    # MUTCD 3B.16: the stop line is parallel to the crosswalk it stands behind. At a skewed
    # junction (-1970, -880) it was laid square to the lane and ran diagonally across the bars.
    js = _page_js()
    result = _node([
        "const CROSSING_DEDUPE_CELL_M = 4; const crossingDrawGrid = new Map();",
        "const add = (pose) => { const k = `${Math.floor(pose.x / 4)}:${Math.floor(pose.z / 4)}`;"
        " if (!crossingDrawGrid.has(k)) crossingDrawGrid.set(k, []); crossingDrawGrid.get(k).push(pose); };",
        _extract("crossingBearingDifference", js),
        _extract("approachCrosswalk", js),
        "const a = { jx: 0, jz: 0, ux: 1, uz: 0, half: 5 };",
        "add({ x: 9, z: 0, bearing: Math.PI / 2 + 0.3, length: 10, width: 3.7 });",
        "console.log(JSON.stringify({ found: approachCrosswalk(a) }));",
    ])
    slope = result["found"]["slope"]
    assert abs(abs(slope) - __import__("math").tan(0.3)) < 0.02
    paint = _extract("paintRoadLegends", js)
    assert "skew = crosswalk.slope" in paint and "(side - skewAt) * skew" in paint


def test_stop_and_signal_approaches_get_their_paint_after_the_furniture() -> None:
    js = _page_js()
    paint = _extract("paintRoadLegends", js)
    # The bar behind the crosswalk's near line; STOP behind the bar, on stop approaches only.
    assert "crosswalk.along + (crosswalk.width / 2 + ROAD_LEGEND.barBehindCrossing) * Math.hypot(1, skew)" in paint
    assert 'if (kind !== "stop") continue;' in paint
    # Claimed on the paint plan; laid, settled, by layStreetPaint (docs/street-paint.mjs).
    lay = _extract("layStreetPaint", js)
    assert "groundLiftAt(x, z) + ROAD_TOP_M + lift" in lay and "/ 0.5" in lay
    assert 'noteLegendApproach(junction, leg, "stop")' in _extract("expandApproachSigns", js)
    assert 'noteLegendApproach(junction, leg, "signal")' in _extract("expandSignalApproaches", js)
    furniture = _extract("renderStreetFurniture", js)
    assert "noteOfficialStopApproach(x, z)" in furniture and "road_legends: paintRoadLegends(paintPlan)" in furniture
    assert '"furniture:road_legend": 600' in js
    # Unmarked crossings are kept in the crossing index, tagged.
    assert 'shouldDrawCrossing(surfacePoints, widthMeters, surfaceKind ? null : "unmarked")' in js


@needs_node
def test_a_window_cuts_the_landscape_only_over_its_own_terrain() -> None:
    js = _page_js()
    result = _node([
        "const midLon = -122.27, midLat = 37.80, metersPerLon = 88000, metersPerLat = 111320;",
        "const TERRAIN_MESH_STRIDE = 2;",
        "const TERRAIN_FRAME = { mid_lon: -122.27, mid_lat: 37.80, metres_per_lon: 88000, metres_per_lat: 111320,"
        " x0: -100, y0: -100, step_m: 2, cols: 101, rows: 101 };",
        _extract("terrainToPage", js),
        _extract("terrainPageRect", js),
        _extract("clipToTerrain", js),
        "console.log(JSON.stringify({ rect: terrainPageRect().map(Math.round),"
        " clipped: clipToTerrain([-300, -50, 50, 400]).map(Math.round) }));",
    ])
    assert result["rect"] == [-99, -101, 101, 99]
    # Past the terrain's south and west edges the landscape (and its water) is left alone.
    assert result["clipped"] == [-99, -50, 50, 99]
    page = js
    assert "groundBoxes:BUILD_WINDOW ? BUILD_WINDOW.boxes.map((b)=>{const a=xy(b[0],b[1]),c=xy(b[2],b[3]);" \
        "return clipToTerrain([a[0],-c[1],c[0],-a[1]]);})" in page
    assert "new THREE.Vector4(...clipToTerrain([b.x,b.y,b.z,b.w]))" in page


def test_water_comes_out_of_the_inferred_ground_and_parcel_plazas() -> None:
    sys.path.insert(0, str(ROOT / "tools"))
    import strip_ground_water
    from shapely.geometry import box

    frame = {"metres_per_lon": 88000.0, "metres_per_lat": 111320.0}
    water = box(0.0, 0.0, 0.001, 0.001)
    lawn = [[-0.0005, 0.0002], [0.0005, 0.0002], [0.0005, 0.0004], [-0.0005, 0.0004], [-0.0005, 0.0002]]
    # A plaza with the water in its middle: the cut leaves a hole, split into rings without one.
    plaza = [[-0.002, -0.002], [0.003, -0.002], [0.003, 0.003], [-0.002, 0.003], [-0.002, -0.002]]
    dry = [[0.002, 0.002], [0.0025, 0.002], [0.0025, 0.0025], [0.002, 0.002]]
    ground = {"inferred": [{"k": "grass", "p": lawn}, {"k": "paving", "p": dry}],
              "plazas": [{"id": "p1", "p": plaza}], "parks": [{"p": lawn}]}
    report = strip_ground_water.strip(ground, water, frame)
    assert report["inferred"]["touched"] == 1 and report["plazas"]["touched"] == 1
    from shapely.geometry import Polygon
    for row in ground["inferred"] + ground["plazas"]:
        assert Polygon(row["p"]).intersection(water).area < 1e-12
    assert ground["inferred"][0]["k"] == "grass" and Polygon(ground["inferred"][0]["p"]).bounds[2] <= 0.0
    assert {r["id"].split("~")[0] for r in ground["plazas"]} == {"p1"} and len(ground["plazas"]) >= 2
    assert ground["parks"] == [{"p": lawn}]                     # mapped parks are left alone
    # Future gap fills take the water out as they are written.
    assert "strip_ground_water.strip(ground, water, water_frame)" in (ROOT / "tools/infer_ground_gaps.py").read_text()


@needs_node
def test_a_floodlight_mapped_on_a_court_stands_just_off_it_aimed_at_it() -> None:
    js = _page_js()
    result = _node([
        "const COURT_LIGHT_OUT_M = 0.8;",
        _extract("pointInRing", js),
        "function distanceToSegmentSquared(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az;"
        " const L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;"
        " const x = ax + dx * t - px, z = az + dz * t - pz; return x * x + z * z; }",
        _extract("courtLightSpot", js),
        "const pad = { local: [[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]], cx: 10, cz: 5 };",
        "console.log(JSON.stringify({ inside: courtLightSpot(18, 5, [pad]), beside: courtLightSpot(25, 5, [pad]),"
        " far: courtLightSpot(200, 5, [pad]) }));",
    ])
    inside = result["inside"]
    assert abs(inside["x"] - 20.8) < 1e-9 and inside["z"] == 5 and inside["aim"] == [10, 5]
    assert result["beside"] == {"x": 25, "z": 5, "aim": [10, 5]}
    assert result["far"]["aim"] is None


@needs_node
def test_stop_paint_follows_the_street_where_it_bends() -> None:
    # A way that leaves its junction heading east and bends 20 degrees after ten metres. On the
    # straight ray from the junction a bar 16 m out lay square to the mouth's direction, at a
    # slant to the lanes it crossed; in the way's own frame it is square to the street there.
    js = _page_js()
    result = _node([
        "const KB_LEG_FRAME = { reach_m: 90, smooth_m: 2.5 };",
        _extract("kbLegFrame", js),
        "const bend = 20 * Math.PI / 180;",
        "const pts = [[-30, 0], [0, 0], [10, 0], [10 + 40 * Math.cos(bend), 40 * Math.sin(bend)]];",
        "const f = kbLegFrame({ pts, i: 1, step: 1 });",
        "const back = kbLegFrame({ pts, i: 1, step: -1 });",
        "const [tx, tz] = f.tangent(20);",
        "const centre = f.at(20, 0), right = f.at(20, 3), seen = f.project(right[0], right[1]);",
        "console.log(JSON.stringify({ tangent: [tx, tz], centre, right, seen,",
        "  near: f.at(4, 2), backAt: back.at(12, 2), none: kbLegFrame({ pts, i: 1, step: 0 }), short: kbLegFrame({ pts: [[0, 0]], i: 0, step: 1 }) }));",
    ])
    bend = math.radians(20)
    # The street's direction past the bend, and a point three metres to the arriving drivers' right.
    assert abs(result["tangent"][0] - math.cos(bend)) < 1e-6 and abs(result["tangent"][1] - math.sin(bend)) < 1e-6
    cx, cz = result["centre"]
    assert abs(cx - (10 + 10 * math.cos(bend))) < 1e-6 and abs(cz - 10 * math.sin(bend)) < 1e-6
    rx, rz = result["right"]
    assert abs((rx - cx) * math.cos(bend) + (rz - cz) * math.sin(bend)) < 1e-6      # square to the street
    assert abs(math.hypot(rx - cx, rz - cz) - 3) < 1e-6
    # Read back in the same frame.
    assert abs(result["seen"]["along"] - 20) < 1e-6 and abs(result["seen"]["side"] - 3) < 1e-6
    # Before the bend it is the old straight ray: the right of traffic arriving westward is -z.
    assert result["near"] == [4, -2]
    # The same way's other leg runs west: its right-hand side is the other side of the street.
    assert result["backAt"] == [-12, 2]
    assert result["none"] is None and result["short"] is None
    paint = _extract("paintRoadLegends", js)
    assert "frame ? frame.at(s2, side)" in paint and "ux: -wtx, uz: -wtz" in paint


@needs_node
def test_a_bar_is_square_behind_a_crossing_laid_far_off_square_and_never_on_one() -> None:
    js = _page_js()
    result = _node([
        "const CROSSING_DEDUPE_CELL_M = 4; const crossingDrawGrid = new Map();",
        "const add = (pose) => { const k = `${Math.floor(pose.x / 4)}:${Math.floor(pose.z / 4)}`;"
        " if (!crossingDrawGrid.has(k)) crossingDrawGrid.set(k, []); crossingDrawGrid.get(k).push(pose); };",
        _extract("crossingBearingDifference", js),
        _extract("approachCrosswalk", js),
        "const a = { jx: 0, jz: 0, ux: 1, uz: 0, half: 5 };",
        # Eighteen degrees off square is still taken for this approach's crossing.
        "add({ x: 9, z: 0, bearing: Math.PI / 2 + 0.31, length: 12, width: 3.7 });",
        "console.log(JSON.stringify({ found: approachCrosswalk(a) }));",
    ])
    found = result["found"]
    # What a bar may follow is held to 0.4; the crossing's true slant is kept beside it.
    assert abs(found["slope"]) <= 0.4 and abs(abs(found["steep"]) - math.tan(0.31)) < 0.02
    paint = _extract("paintRoadLegends", js)
    # Past 0.4 the bar is square to the lanes, behind the crossing's far end across them.
    assert "Math.abs(crosswalk.steep ?? crosswalk.slope) > 0.4" in paint
    assert "Math.max((o0 - crosswalk.side) * steep, (o1 - crosswalk.side) * steep)" in paint
    # And whatever placed it, the line and the word are kept off every crossing's paint.
    assert "while (pushed < ROAD_LEGEND.barPushMax && !clearAt(b0)) { b0 += 0.5; pushed += 0.5; }" in paint
    assert paint.count("onCrossingGround(x, z, ROAD_LEGEND.barOffCrossing)") == 2
