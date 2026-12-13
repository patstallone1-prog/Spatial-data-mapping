"""tools/build_lot_lines.py: the city's parcels merged into blocks, one outline each."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("build_lot_lines", ROOT / "tools/build_lot_lines.py")
lot_lines_tool = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lot_lines_tool)


def square(lon, lat, d=0.0002):
    ring = [[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]
    return {"type": "Feature", "properties": {"blklot": f"{lon}{lat}"}, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def test_neighbouring_lots_are_one_block_and_a_street_apart_is_two():
    # Two lots sharing a side, and a third across a 20 m street.
    parcels = {"features": [square(-122.4400, 37.8000), square(-122.4398, 37.8000), square(-122.4400, 37.80038)]}
    payload = lot_lines_tool.lot_lines(parcels)
    assert payload["schema"] == "kerbside.lot_lines/1"
    assert payload["parcels"] == 3
    assert len(payload["rings"]) == 2
    longest = max(payload["rings"], key=len)
    lons = longest[0::2]
    # The merged block spans both lots, and its outline is simplified to its four corners.
    assert abs(min(lons) - -122.4400) < 1e-6 and abs(max(lons) - -122.4396) < 1e-6
    assert len(longest) // 2 == 5


def test_the_published_lot_lines_cover_the_corridor():
    import json

    payload = json.loads((ROOT / "docs/lot-lines.json").read_text())
    assert payload["schema"] == "kerbside.lot_lines/1"
    assert payload["license"] == "PDDL"
    assert len(payload["rings"]) > 500
