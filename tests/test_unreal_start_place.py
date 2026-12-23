"""Where the Unreal player starts, the wall round the map, and the pictures kept through the import."""

import json
import math
import struct
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import start_place  # noqa: E402


def glb(path: Path, surfaces: list[tuple[str, float]]) -> Path:
    """A tile with a 10 m square of each surface at its height."""
    blob, views, accessors, materials, meshes, nodes = b"", [], [], [], [], []
    for i, (name, y) in enumerate(surfaces):
        points = [(0, y, 0), (10, y, 0), (10, y, 10), (0, y, 10)]
        order = (0, 1, 2, 0, 2, 3)
        views += [{"buffer": 0, "byteOffset": len(blob), "byteLength": 48}, {"buffer": 0, "byteOffset": len(blob) + 48, "byteLength": 12}]
        blob += b"".join(struct.pack("<3f", *p) for p in points) + struct.pack("<6H", *order)
        accessors += [{"bufferView": 2 * i, "componentType": 5126, "count": 4, "type": "VEC3", "min": [0, y, 0], "max": [10, y, 10]},
                      {"bufferView": 2 * i + 1, "componentType": 5123, "count": 6, "type": "SCALAR"}]
        materials.append({"name": name})
        meshes.append({"primitives": [{"attributes": {"POSITION": 2 * i}, "indices": 2 * i + 1, "material": i}]})
        nodes.append({"mesh": i})
    doc = json.dumps({"accessors": accessors, "bufferViews": views, "materials": materials, "meshes": meshes, "nodes": nodes}).encode()
    doc += b" " * (-len(doc) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(doc) + len(blob)) + struct.pack("<I4s", len(doc), b"JSON") + doc
                     + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    return path


def on_foot(name: str) -> bool:
    return name in ("walk", "road")


def test_the_ground_is_the_pavement_under_a_roof(tmp_path):
    tile = glb(tmp_path / "t.glb", [("road", 1.0), ("walk", 1.15), ("roof", 9.0)])
    assert start_place.ground_height(tile, 5, 5, on_foot) == pytest.approx(1.15)
    assert start_place.ground_height(tile, 5, 5, on_foot, below=1.1) == pytest.approx(1.0)
    assert start_place.ground_height(tile, 50, 5, on_foot) is None


def test_the_player_starts_outside_home_facing_the_street(tmp_path):
    glb(tmp_path / "t.glb", [("walk", 2.0)])
    manifest = {"tiles": [{"ix": 0, "iz": 0, "x0": 0, "x1": 20, "z0": 0, "z1": 20, "file": "t.glb"}]}
    # The page's yaw 0 faces -z (north): Unreal's -y, a yaw of -90.
    got = start_place.start(manifest, tmp_path, [1, 2, 3], on_foot, {"x": 4, "z": 5, "yaw": 0.0, "address": "1 Test Street"})
    assert got["xyz"] == [4, pytest.approx(2.0), 5] and got["yaw"] == pytest.approx(-90)
    assert "1 Test Street" in got["where"]
    # Facing east on the page (yaw -90 degrees) is Unreal's 0.
    assert start_place.start(manifest, tmp_path, [1, 2, 3], on_foot, {"x": 4, "z": 5, "yaw": -math.pi / 2})["yaw"] == pytest.approx(0)
    # Off the map, over no ground, or with no home known: the export's own spot.
    for at in ({"x": 400, "z": 5, "yaw": 0}, {"x": 15, "z": 15, "yaw": 0}, None):
        assert start_place.start(manifest, tmp_path, [1, 2, 3], on_foot, at)["xyz"] == [1, 2, 3]


def test_the_wall_goes_round_the_tiles_that_were_built():
    assert start_place.edge_tiles({"tiles": [{"ix": 1, "iz": -2}, {"ix": 0, "iz": -2}, {"ix": 1, "iz": -2}]}) == [(0, -2), (1, -2)]
    setup = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert "KerbsideWorldEdge" in setup and "start_place.edge_tiles(" in setup and "start_place.start(" in setup


def test_a_material_keeps_its_picture_when_the_copies_are_folded_together():
    setup = (ROOT / "tools/unreal/setup_world.py").read_text()
    share = setup.split("def share_pictures")[1].split("\ndef ")[0]
    assert share.index("material_pictures(folder)") < share.index("consolidate_assets") < share.index("keep_pictures(before)")
