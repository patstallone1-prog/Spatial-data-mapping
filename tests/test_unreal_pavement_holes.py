"""Holes in an export's pavement (tools/unreal/pavement_holes.py) and its squares cut again (recut_squares.mjs), docs/190."""

from __future__ import annotations

import importlib.util
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools/unreal"
SLOPE = 0.05


def _holes():
    spec = importlib.util.spec_from_file_location("pavement_holes", TOOLS / "pavement_holes.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["pavement_holes"] = module
    spec.loader.exec_module(module)
    return module


def _slab(x0, z0, x1, z1, y):
    a, b, c, d = ([x, y + SLOPE * x, z] for x, z in ((x0, z0), (x0, z1), (x1, z1), (x1, z0)))
    return [a, b, c, a, c, d]


def _export(folder: Path, surfaces: dict[str, list]) -> dict:
    """An export of one 40 m tile: {surface: [corners...]}."""
    doc = {"asset": {"version": "2.0"}, "accessors": [], "bufferViews": [], "meshes": [], "nodes": [], "buffers": []}
    body = b""

    def put(array, kind, component):
        nonlocal body
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(body), "byteLength": array.nbytes})
        doc["accessors"].append({"bufferView": len(doc["bufferViews"]) - 1, "componentType": component, "count": len(array), "type": kind})
        body += array.tobytes()
        return len(doc["accessors"]) - 1

    for name, corners in surfaces.items():
        places = np.array(corners, "<f4")
        at = put(places, "VEC3", 5126)
        doc["accessors"][at].update(min=places.min(axis=0).tolist(), max=places.max(axis=0).tolist())
        zero = np.zeros((len(places), 2), "<f4")
        part = {"attributes": {"POSITION": at, "TEXCOORD_0": put(zero, "VEC2", 5126), "TEXCOORD_1": put(zero, "VEC2", 5126),
                               "COLOR_0": put(np.full((len(places), 4), 65535, "<u2"), "VEC4", 5123)},
                "indices": put(np.arange(len(places), dtype="<u4"), "SCALAR", 5125)}
        doc["meshes"].append({"primitives": [part]})
        doc["nodes"].append({"name": name, "mesh": len(doc["meshes"]) - 1,
                             "extras": {"surface": name, "material_key": f"{name}|ffffff|o|p" + ("|squares|skin:a" if name == "walk" else "")}})
    doc["buffers"] = [{"byteLength": len(body)}]
    text = json.dumps(doc).encode()
    text += b" " * (-len(text) % 4)
    (folder / "tiles").mkdir(parents=True)
    (folder / "tiles/t.glb").write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(body)) + struct.pack("<I4s", len(text), b"JSON")
                                         + text + struct.pack("<I4s", len(body), b"BIN\0") + body)
    counts = {k: len(v) // 3 for k, v in surfaces.items()}
    tile = {"file": "tiles/t.glb", "ix": 0, "iz": 0, "x0": 0, "z0": 0, "x1": 40, "z1": 40, "surfaces": counts, "triangles": sum(counts.values()), "patch": "old"}
    (folder / "manifest.json").write_text(json.dumps({"tiles": [tile], "skins": {"a": {"near": {"slab_m": 0.9144}}}}))
    return tile


def _pavement(under: str) -> dict[str, list]:
    # A walk 5 m by 20 with 2 m by 1 left out of its middle; road all round and under it.
    walk = _slab(10, 10, 30, 12, 1) + _slab(10, 13, 30, 15, 1) + _slab(10, 12, 18, 13, 1) + _slab(20, 12, 30, 13, 1)
    return {"walk": walk, "terrain": _slab(0, 0, 40, 40, 0), under: _slab(9, 9, 31, 16, 0.7)}


def test_a_hole_closed_in_by_pavement_is_filled_level_with_it(tmp_path):
    holes = _holes()
    tile = _export(tmp_path / "a", _pavement("walk_underlay"))
    [hole] = holes.fills(tile, tmp_path / "a/tiles/t.glb")
    assert hole["m2"] == pytest.approx(2, abs=0.35) and hole["at"] == pytest.approx([19, 12.5], abs=0.15)
    corners = np.array(hole["triangles"]).reshape(-1, 3)
    # In under the pavement's edge, and nowhere above it.
    assert corners[:, 0].min() < 17.95 and corners[:, 0].max() > 20.05 and corners[:, 2].min() < 11.95 and corners[:, 2].max() > 13.05
    off = corners[:, 1] - (1 + SLOPE * corners[:, 0])
    assert np.abs(off).max() < 0.03
    # Facing up, as the walk does.
    a, b, c = np.array(hole["triangles"]).transpose(1, 0, 2)
    assert (np.cross(b - a, c - a)[:, 1] > 0).all()


def test_the_rim_of_the_layer_under_the_walk_is_part_of_the_hole(tmp_path):
    # It reaches 20 cm out from under the walk, dark and lower: a fill as far as its edge left it showing all round.
    holes = _holes()
    pavement = _pavement("walk_underlay")
    pavement["walk_fill_underlay"] = _slab(17, 12, 18.2, 13, 0.95) + _slab(19.8, 12, 21, 13, 0.95)
    tile = _export(tmp_path / "a", pavement)
    [hole] = holes.fills(tile, tmp_path / "a/tiles/t.glb")
    assert hole["m2"] == pytest.approx(2, abs=0.35)
    assert holes.fills(tile, tmp_path / "a/tiles/t.glb", [hole]) == []


def test_a_bed_of_soil_and_the_open_road_are_no_holes(tmp_path):
    holes = _holes()
    bed = _pavement("walk_underlay")
    del bed["walk_underlay"]
    bed["road"] = _slab(0, 30, 40, 40, 0.5)
    assert holes.fills(_export(tmp_path / "bed", bed), tmp_path / "bed/tiles/t.glb") == []
    walk = {"walk": _slab(10, 10, 30, 12, 1), "road": _slab(0, 0, 40, 40, 0.8)}
    assert holes.fills(_export(tmp_path / "road", walk), tmp_path / "road/tiles/t.glb") == []


def test_the_squares_cut_again_with_the_hole_in_them(tmp_path):
    holes = _holes()
    tile = _export(tmp_path / "a", _pavement("walk_underlay"))
    fills = {"0:0": holes.fills(tile, tmp_path / "a/tiles/t.glb")}
    (tmp_path / "fills.json").write_text(json.dumps(fills))
    spine = [[10 + 2 * i, 12.5] for i in range(11)]
    line = {"c": spine, "left": [[x, 10] for x, _ in spine], "right": [[x, 15] for x, _ in spine], "street": 1, "under": False}
    (tmp_path / "walks.json").write_text(json.dumps({"lines": [line], "grid_ways": [0]}))
    subprocess.run(["node", str(TOOLS / "recut_squares.mjs"), str(tmp_path / "a"), str(tmp_path / "b"), str(tmp_path / "walks.json"),
                    "--fills", str(tmp_path / "fills.json"), "--name", "new"], check=True, capture_output=True, text=True)
    made = json.loads((tmp_path / "b/manifest.json").read_text())["tiles"][0]
    assert made["patch"] == "new" and made["triangles"] == sum(made["surfaces"].values())
    assert made["surfaces"]["walk"] == tile["surfaces"]["walk"] + len(fills["0:0"][0]["triangles"])
    seen = dict(holes.surfaces(tmp_path / "b/tiles/t.glb"))
    assert len(seen["walk"]) == made["surfaces"]["walk"] and len(seen["walk_underlay"]) == 2
    assert holes.fills(made, tmp_path / "b/tiles/t.glb") == []
