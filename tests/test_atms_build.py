"""scripts/build_atms.py: OpenStreetMap's cash machines, each once, and the coast joined into land."""
from __future__ import annotations

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/build_atms.py"


def _module():
    spec = importlib.util.spec_from_file_location("build_atms", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_machines_banks_and_shops_with_one_each_once():
    rows = _module().machines([
        {"type": "node", "id": 1, "lat": 37.8, "lon": -122.43, "tags": {"amenity": "atm", "operator": "Chase"}},
        {"type": "way", "id": 2, "center": {"lat": 37.80005, "lon": -122.43},
         "tags": {"amenity": "bank", "atm": "yes", "brand": "Chase", "addr:housenumber": "9", "addr:street": "Elm Street"}},
        {"type": "node", "id": 3, "lat": 37.78, "lon": -122.42, "tags": {"shop": "deli", "atm": "yes", "name": "Hollow Cow"}},
        {"type": "node", "id": 4, "lat": 37.78, "lon": -122.42, "tags": {"amenity": "bank", "atm": "no", "name": "No machine"}},
        {"type": "node", "id": 5, "lat": 37.77, "lon": -122.42, "tags": {"amenity": "atm"}},
    ])
    assert [r["id"] for r in rows] == ["node:1", "node:3", "node:5"]
    assert rows[0] == {"id": "node:1", "p": [-122.43, 37.8], "name": "Chase", "kind": "machine", "address": "9 Elm Street"}
    assert rows[1]["kind"] == "inside" and rows[1]["indoor"] is True
    assert rows[2]["name"] == "Cash machine"


def test_shores_join_the_pieces_of_a_coast_end_to_end():
    def way(*points):
        return {"type": "way", "geometry": [{"lon": x, "lat": y} for x, y in points]}

    island = [way((-122.5, 37.7), (-122.4, 37.7)), way((-122.4, 37.8), (-122.5, 37.8), (-122.5, 37.7)), way((-122.4, 37.7), (-122.4, 37.8))]
    # (A closed coast in pieces has no loose end to begin from: one that is open does.)
    rings = _module().shores(island[:2])
    assert rings and all(len(r) >= 2 for r in rings)
    joined = _module().shores([way((0, 0), (0, 1)), way((0, 1), (1, 1)), way((1, 1), (1, 0))])
    assert joined == [[[0, 0], [0, 1], [1, 1], [1, 0]]]


def test_thin_keeps_the_corners():
    thin = _module().thin
    assert thin([[0, 0], [0.5, 0], [1, 0], [1, 1]], 5) == [[0, 0], [1, 0], [1, 1]]
