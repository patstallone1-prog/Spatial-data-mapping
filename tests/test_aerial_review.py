"""What was read off the aerial photographs is laid over the data under strict rules."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.test_corridor_geometry_rules import _extract, _page_js

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is needed to run the renderer's own code")


def _apply(data: dict, islands: dict, review: dict) -> dict:
    js = _page_js()
    parts = [_extract("crossingReviewKind", js), _extract("kbApplyAerialReview", js),
             f"const data = {json.dumps(data)}, islands = {json.dumps(islands)}, review = {json.dumps(review)};",
             "const report = kbApplyAerialReview(data, islands, review);",
             "console.log(JSON.stringify({ report, data, islands }));"]
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _way(osm_id: int, **more) -> dict:
    return {"kind": "crossing", "osm_id": osm_id, "points": [[-122.44, 37.80], [-122.4401, 37.80]], **more}


@needs_node
def test_a_photograph_settles_what_no_record_says_and_never_overrules_the_city() -> None:
    data = {"ways": [
        _way(1, crossing_markings="zebra", resolved_crossing_marking="continental"),
        _way(2, crossing_markings="lines", resolved_crossing_marking="parallel", marking_provenance="osm_crossing_tags"),
        # The city's inventory says this one is plain: a photograph does not change it.
        _way(3, crossing_markings="lines", resolved_crossing_marking="parallel", continental=False, continental_source="sfmta_inventory"),
        _way(4, crossing_markings="zebra", resolved_crossing_marking="continental", continental=True, continental_source="sfmta_inventory"),
        _way(5, crossing_markings="no", resolved_crossing_marking="unmarked"),
    ]}
    islands = {"schema": "kerbside.islands/1", "islands": [
        {"basis": "aerial", "p": [[-122.4400, 37.8000], [-122.44002, 37.8000], [-122.44002, 37.80002], [-122.4400, 37.80002]]},
        {"basis": "survey_aerial_confirmed", "p": [[-122.44003, 37.80001], [-122.44005, 37.80001], [-122.44005, 37.80003], [-122.44003, 37.80003]]},
        {"basis": "aerial", "p": [[-122.4500, 37.8100], [-122.45002, 37.8100], [-122.45002, 37.81002]]},
    ]}
    review = {"schema": "kerbside.aerial_review/1",
              "crossings": [{"ways": [1, 99], "colour": "yellow"}, {"ways": [2, 3], "marking": "continental"},
                            {"ways": [4, 5], "confirmed": True}],
              "islands": [{"at": [-122.44001, 37.80001], "within_m": 8, "verdict": "absent"}]}
    got = _apply(data, islands, review)
    ways = {w["osm_id"]: w for w in got["data"]["ways"]}
    assert ways[1]["crossing_colour"] == "yellow"
    assert ways[2]["resolved_crossing_marking"] == "continental" and ways[2]["marking_provenance"] == "aerial_review"
    assert ways[3]["resolved_crossing_marking"] == "parallel" and "marking_provenance" not in ways[3]
    # Confirmed where a record already has a marked crossing; a photograph alone marks nothing.
    assert ways[4]["aerial_confirmed"] is True and "aerial_confirmed" not in ways[5]
    # The photograph's own outline goes; the surveyed island beside it and the far one stay.
    drawn = [i.get("rejected_by") for i in got["islands"]["islands"]]
    assert drawn == ["aerial_review", None, None]
    assert got["report"] == {"crossings": {"colour": 1, "continental": 1, "confirmed": 1, "held": 2},
                             "islands": {"dropped": 1, "held": 1}, "missing": ["99"]}


@needs_node
def test_without_a_review_nothing_changes() -> None:
    data = {"ways": [_way(1, crossing_markings="lines")]}
    for review in (None, {"schema": "something else", "crossings": [{"ways": [1], "colour": "yellow"}]}):
        got = _apply(data, {"islands": []}, review)
        assert got["data"] == data and got["report"]["crossings"]["colour"] == 0


def test_the_review_names_real_crossings_and_the_page_draws_what_it_says() -> None:
    review = json.loads((ROOT / "docs/aerial-review.json").read_text())
    assert review["schema"] == "kerbside.aerial_review/1" and review["imagery"]["gsd_m"] == 0.25
    ways = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())["ways"]
    crossings = {w["osm_id"]: w for w in ways if w.get("kind") == "crossing" and "osm_id" in w}
    for row in review["crossings"]:
        assert row["seen"] and all(way in crossings for way in row["ways"]), row["place"]
    # The long ladder at Marina Boulevard is one the city's inventory has: the photograph confirms it.
    long_one = crossings[302293976]
    assert long_one["continental_source"] == "sfmta_inventory"
    # Every disagreement with a record is written down with which side was kept.
    assert all(c["seen"] and c["record"] and c["kept"] for c in review["conflicts"])
    js = _page_js()
    assert "kbApplyAerialReview(DATA, ORTHO_ISLANDS, AERIAL_REVIEW)" in js
    assert "way.crossing_colour === \"yellow\" ? CROSSING_SCHOOL_YELLOW : 0xffffff" in js
    assert "wayLength(way.points) > (way.aerial_confirmed ? CROSSING_CONFIRMED_MAX_M : 40)" in js
    assert "if (island.rejected_by) return false;" in _extract("surveyedIslandKept", js)
