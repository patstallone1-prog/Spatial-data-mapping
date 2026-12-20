"""scripts/build_street_objects.py: OpenStreetMap nodes to the page's street objects -- only what
stands on the street, each node once, in id order."""
from __future__ import annotations

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/build_street_objects.py"


def _module():
    spec = importlib.util.spec_from_file_location("build_street_objects", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_kinds_keep_only_what_stands_on_the_street():
    kind_of = _module().kind_of
    assert kind_of({"emergency": "fire_hydrant"}) == "hydrant"
    assert kind_of({"emergency": "fire_hydrant", "fire_hydrant:type": "underground"}) is None
    assert kind_of({"amenity": "post_box"}) == "post_box"
    assert kind_of({"amenity": "drinking_water"}) == "drinking_fountain"
    assert kind_of({"amenity": "drinking_water", "indoor": "yes"}) is None
    assert kind_of({"barrier": "bollard"}) == "bollard"
    assert kind_of({"amenity": "telephone"}) == "phone_box"
    assert kind_of({"vending": "newspapers"}) == "news_rack"
    assert kind_of({"amenity": "bench"}) is None


def test_objects_are_nodes_once_in_id_order():
    elements = [
        {"type": "node", "id": 9, "lat": 37.8, "lon": -122.43, "tags": {"emergency": "fire_hydrant", "colour": "yellow"}},
        {"type": "node", "id": 3, "lat": 37.81, "lon": -122.44, "tags": {"amenity": "post_box"}},
        {"type": "node", "id": 3, "lat": 37.81, "lon": -122.44, "tags": {"amenity": "post_box"}},
        {"type": "way", "id": 4, "tags": {"barrier": "bollard"}},
        {"type": "node", "id": 5, "lat": 37.8, "lon": -122.4, "tags": {"shop": "bakery"}},
    ]
    rows = _module().objects(elements)
    assert [r["id"] for r in rows] == ["node:3", "node:9"]
    assert rows[1] == {"id": "node:9", "p": [-122.43, 37.8], "kind": "hydrant", "colour": "yellow"}
