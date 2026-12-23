"""The street doors' import (tools/unreal/doors_setup.py): what the exporter wrote, as Unreal hangs it."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import doors_setup
import merge_exports
import streaming_setup
import upload_world

ROW = {"id": "7/0", "building": "7", "kind": "home", "state": "opens", "at": [10.0, 3.0, 20.0], "into": [0.0, 1.0], "width": 0.9, "floor": 3.0,
       "leaves": [{"leaf": "wood_plank_25423a", "at": [9.55, 3.0, 20.05], "yaw": 0.0, "swing": 1, "width": 0.9, "scale": 0.9}]}


def _export(tmp_path, rows=(ROW,), schema=doors_setup.SCHEMA):
    (tmp_path / "doors").mkdir()
    leaf = tmp_path / "doors/leaf_wood_plank_25423a_0.glb"
    leaf.write_bytes(b"glTF leaf")
    text = json.dumps({"schema": schema, "leaves": {"wood_plank_25423a": {"file": "doors/leaf_wood_plank_25423a_0.glb", "surfaces": {"door:wood": 156},
                       "sha256": hashlib.sha256(b"glTF leaf").hexdigest()}}, "rooms": {"7": {"floor": 3.0, "lights": [[11, 5.4, 24]]}}, "doors": list(rows)})
    (tmp_path / "doors/tile_0_0.json").write_text(text)
    return {"file": "tiles/tile_0_0.glb", "ix": 0, "iz": 0, "doors": {"file": "doors/tile_0_0.json", "leaves": ["doors/leaf_wood_plank_25423a_0.glb"],
            "sha256": hashlib.sha256(text.encode()).hexdigest()}}


def test_a_door_is_hung_where_the_page_hangs_it(tmp_path):
    data = doors_setup.tile_doors(_export(tmp_path), tmp_path)
    door = doors_setup.door_values(data["doors"][0])
    # x east, z south, y up in metres: x east, y south, z up in centimetres.
    assert door["at"] == (1000.0, 2000.0, 300.0) and door["floor_z"] == 300.0
    assert door["leaves"][0]["hinge"] == pytest.approx((955.0, 2005.0, 300.0)) and door["leaves"][0]["sliding"] is False
    assert door["ramp"] == (0.0, 0.0, 0.0)
    assert doors_setup.door_values({**ROW, "ramp": {"out": 0.95, "y": 2.4, "top": 3.0}})["ramp"] == pytest.approx((95.0, 240.0, 300.0))
    assert doors_setup.lights(data) == [(1100.0, 2400.0, 540.0)]


def test_a_changed_or_outside_file_is_refused(tmp_path):
    tile = _export(tmp_path)
    leaf = {"file": "doors/leaf_wood_plank_25423a_0.glb", "sha256": "0" * 64}
    with pytest.raises(ValueError, match="Stale"):
        doors_setup.verified(leaf, tmp_path)
    with pytest.raises(ValueError, match="escapes"):
        doors_setup.verified({"file": "../x.glb", "sha256": ""}, tmp_path)
    (tmp_path / "doors/tile_0_0.json").write_text("{}")
    with pytest.raises(ValueError, match="Stale"):
        doors_setup.tile_doors(tile, tmp_path)
    assert doors_setup.tile_doors({"file": "tiles/tile_1_0.glb"}, tmp_path) is None


def test_an_export_carries_its_doors_and_their_leaves(tmp_path):
    tile = _export(tmp_path)
    want = {"doors/tile_0_0.json", "doors/leaf_wood_plank_25423a_0.glb"}
    assert want <= set(merge_exports._files(tile)) and want <= set(upload_world._tile_files(tile))


def test_a_tiles_doors_stream_with_it_and_stand_in_its_far_one():
    assert streaming_setup.streamed("Kerbside -6,-2 — doors")
    assert streaming_setup.hlod_kind(["building.door"], None) == "buildings"


def test_the_rooms_floors_are_solid_and_catalogued():
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    catalogue = json.loads((root / "docs/object-catalogue.json").read_text())
    text = (root / "docs/object-catalogue.json").read_text()
    assert f'"{doors_setup.STRUCTURE}": "interior.floor"' in text
    assert catalogue["version"]
    exporter = (root / "tools/unreal/export_tiles.mjs").read_text()
    assert f'"{doors_setup.STRUCTURE}"' in exporter
    importer = (root / "tools/unreal/setup_world.py").read_text()
    assert 'component.set_collision_profile_name("BlockAll" if holds else "NoCollision")' in importer
