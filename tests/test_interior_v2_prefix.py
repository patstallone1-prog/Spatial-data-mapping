"""A rerun of the interiors goes under a versioned prefix (interiors/v2) that only newer page code
reads, never over the live objects; its tiles list the buildings it tried and did not accept as
``retired`` (docs/84-buildings.md)."""

from __future__ import annotations

import gzip
import json

import pytest

from tests.test_interior_publish import _batch, _engine


def test_a_versioned_rerun_never_writes_the_live_keys_and_lists_what_it_retired(tmp_path) -> None:
    from smc.cloud.store import LocalStore
    engine = _engine()
    out, store = tmp_path / "build", LocalStore(tmp_path / "store")
    with pytest.raises(ValueError):
        engine.use_prefix("houses-new")          # only interiors/v<N>
    engine.use_prefix("interiors/v2")
    try:
        good = {"grade": "inferred", "validation": {"passed": True}}
        _batch(out / "sf-corridor/batch-000", {"1": good, "3": {"grade": "inferred", "validation": {"passed": False}}})
        rows = [{"osm_id": i, "origin_lon_lat": [-122.4, 37.8]} for i in ("1", "3", "5")]
        (out / "sf-corridor/batch-000/request.json").write_text(json.dumps(rows))
        assert engine.publish_to_store(out / "sf-corridor/batch-000", store, out) == 1
        keys = sorted(p.relative_to(tmp_path / "store").as_posix() for p in (tmp_path / "store").rglob("*") if p.is_file() and not p.name.endswith(".meta.json"))
        assert keys and all(k.startswith("interiors/v2/") for k in keys), keys
        tile = json.loads(gzip.decompress(store.get(f"interiors/v2/overlay/{engine.tile_key(-122.4, 37.8)}.json")))
        assert set(tile["buildings"]) == {"1"} and tile["buildings"]["1"]["file"] == "interiors/v2/houses/sf-corridor/osm-1.json"
        assert tile["retired"] == ["3", "5"]
        # Accepted later, a retired house leaves the list.
        _batch(out / "sf-corridor/batch-001", {"3": good})
        (out / "sf-corridor/batch-001/request.json").write_text(json.dumps(rows[1:2]))
        engine.publish_to_store(out / "sf-corridor/batch-001", store, out)
        tile = json.loads(gzip.decompress(store.get(f"interiors/v2/overlay/{engine.tile_key(-122.4, 37.8)}.json")))
        assert set(tile["buildings"]) == {"1", "3"} and tile["retired"] == ["5"]
    finally:
        engine.use_prefix("interiors")
    assert engine.STORE_HOUSES == "interiors/houses" and not engine.versioned()


def test_a_shop_rerun_takes_its_door_and_windows_from_todays_front() -> None:
    import importlib.util

    from tests.test_interior_publish import ROOT
    pytest.importorskip("shapely")
    spec = importlib.util.spec_from_file_location("run_shop_interiors", ROOT / "scripts/run_shop_interiors.py")
    shops = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(shops)
    row = {"id": "restaurant-1", "origin_lon_lat": [-122.44, 37.80],
           "footprint": {"type": "Polygon", "coordinates": [[[0, 0], [8, 0], [8, 20], [0, 20], [0, 0]]]}}
    # The front on the north wall (y = 20), its door 2 m in from the west end.
    plan = {"origin_lon_lat": [-122.44, 37.80], "facades": [{"id": "1:facade:0", "a": [8, 20], "b": [0, 20], "role": "public",
            "openings": [{"kind": "door", "u": 5.5, "w": 1.0, "v": 0, "h": 2.3}, {"kind": "window", "u": 0.5, "w": 4.5, "v": 0.4, "h": 2.2}]}]}
    entrance, windows = shops.todays_front(row, plan)
    assert entrance == pytest.approx([2.0, 20.0])
    assert len(windows) == 1 and windows[0]["edge"] == 2 and windows[0]["grade"] == "designed_storefront_today"
    # Along the footprint's own edge (8,20) -> (0,20): the window from 0.5 m to 5 m.
    assert windows[0]["u"] == pytest.approx(0.5) and windows[0]["w"] == pytest.approx(4.5)
    assert shops.todays_front(row, None) == (None, [])


def test_a_rerun_that_keeps_older_rooms_retires_nothing(tmp_path) -> None:
    """interiors/v3 (rooms dressed from the library) only adds: a house it did not accept keeps the
    older run's rooms rather than being left unfurnished."""
    from smc.cloud.store import LocalStore
    engine = _engine()
    out, store = tmp_path / "build", LocalStore(tmp_path / "store")
    engine.use_prefix("interiors/v3")
    engine.KEEP_OLDER = True
    try:
        _batch(out / "sf-corridor/batch-000", {"1": {"grade": "inferred", "validation": {"passed": True}},
                                               "3": {"grade": "inferred", "validation": {"passed": False}}})
        rows = [{"osm_id": i, "origin_lon_lat": [-122.4, 37.8]} for i in ("1", "3")]
        (out / "sf-corridor/batch-000/request.json").write_text(json.dumps(rows))
        assert engine.publish_to_store(out / "sf-corridor/batch-000", store, out) == 1
        tile = json.loads(gzip.decompress(store.get(f"interiors/v3/overlay/{engine.tile_key(-122.4, 37.8)}.json")))
        assert set(tile["buildings"]) == {"1"} and not tile.get("retired")
    finally:
        engine.KEEP_OLDER = False
        engine.use_prefix("interiors")
