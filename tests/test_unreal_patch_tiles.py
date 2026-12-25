"""Some of a city's surfaces brought in anew (tools/unreal/patch_tiles.py)."""
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import patch_tiles  # noqa: E402
import pytest  # noqa: E402

SCRIPT = ROOT / "tools/unreal/patch_tiles.py"


def glb(surfaces):
    j = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": list(range(len(surfaces)))}],
         "nodes": [{"name": s, "mesh": i, "extras": {"surface": s}} for i, s in enumerate(surfaces)],
         "meshes": [{"name": s, "primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]} for s in surfaces],
         "accessors": [{"count": 4}, {"count": 6}]}
    text = json.dumps(j).encode()
    text += b" " * (-len(text) % 4)
    binary = struct.pack("<I4s", 8, b"BIN\0") + b"12345678"
    return struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(binary)) + struct.pack("<I4s", len(text), b"JSON") + text + binary


def test_only_what_changed_is_cut_out(tmp_path):
    new, out = tmp_path / "new", tmp_path / "patch"
    (new / "tiles").mkdir(parents=True)
    (new / "grass").mkdir()
    (new / "tiles/a.glb").write_bytes(glb(["hero:stone", "house_shell", "yard", "hero:glass"]))
    (new / "grass/a.sods").write_bytes(b"sods")
    (new / "edges").mkdir()
    (new / "edges/tile_-5_-5.glb").write_bytes(b"wear")
    tile = {"file": "tiles/a.glb", "ix": -5, "iz": -5, "surfaces": {}, "rooms": {"file": "x"}, "doors": {"file": "y"}, "grass": {"file": "grass/a.sods", "count": 1}}
    (new / "manifest.json").write_text(json.dumps({"schema_version": 2, "renderer_sha256": "f", "tiles": [tile, {**tile, "ix": 0}]}))
    assert patch_tiles.cut(new, out, "heroes2", "^(hero:|yard$)", ["-5:-5"]) == {"-5:-5": {"hero:stone": 2, "yard": 2, "hero:glass": 2}}
    (got,) = json.loads((out / "manifest.json").read_text())["tiles"]
    assert got["rooms"] is None and got["doors"] is None and got["triangles"] == 6 and (out / "grass/a.sods").read_bytes() == b"sods"
    assert got["edges"] and (out / "edges/tile_-5_-5.glb").read_bytes() == b"wear", "the corners' wear moves with the walls"
    data = (out / "tiles/a.glb").read_bytes()
    assert len(data) == got["bytes"] == struct.unpack_from("<I", data, 8)[0] and data.endswith(b"12345678")
    j = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    assert [m["name"] for m in j["meshes"]] == ["hero:stone", "yard", "hero:glass"] and [n["mesh"] for n in j["nodes"]] == [0, 1, 2]
    assert patch_tiles.folder_suffix(got) == "_heroes2" and patch_tiles.folder_suffix(tile) == "" and SCRIPT.exists()


def test_only_the_old_ones_are_taken_up():
    tile = {"ix": -5, "iz": -5, "grass": {"file": "g"}, "patch_surfaces": "^(hero:|yard$)"}
    for label in ("Kerbside -5,-5 — hero_stucco_-9_-10", "Kerbside -5,-5 — hero:glass", "Kerbside -5,-5 — yard_3", "Kerbside -5,-5 — yard_7f3447e83009c1b6e5d6eb2c8892f26f", "Kerbside grass -5,-5"):
        assert patch_tiles.is_old(label, tile), label
    for label in ("Kerbside -4,-5 — hero_stucco", "Kerbside -5,-5 — house_shell", "Kerbside -5,-5 — yard_wall_fence", "Kerbside lamps -5,-5", "Kerbside trees -5,-5"):
        assert not patch_tiles.is_old(label, tile), label
    assert re.compile(tile["patch_surfaces"]).search("yard")
    wear = "Kerbside edge wear -5,-5 - edge_wear_12"
    assert patch_tiles.is_old(wear, {**tile, "edges": True}) and not patch_tiles.is_old(wear, tile) and not patch_tiles.is_old(wear, {**tile, "ix": -4, "edges": True})


def test_the_old_ones_files_go_and_nothing_else_does(tmp_path):
    package = "/Game/__ExternalActors__/KerbsideRuntime/Maps/City_x/9/VB/FJ46"
    kept = tmp_path / "KerbsideRuntime/Maps/City_x.uasset"
    for f in (patch_tiles.file_of(package, tmp_path), kept):
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"x")
    assert patch_tiles.forget([package, package + "9"], tmp_path) == 1 and kept.exists()
    with pytest.raises(ValueError):
        patch_tiles.forget(["/Game/KerbsideRuntime/Maps/City_x"], tmp_path)


def test_faces_with_no_size_are_left_out_and_not_counted():
    points = struct.pack("<12f", 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0)     # (the fourth stands on the second)
    faces = struct.pack("<9H", 0, 1, 2, 1, 3, 2, 2, 1, 0) + b"\0\0"
    j = {"scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "extras": {"surface": "walk"}}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": 4, "type": "VEC3"}, {"bufferView": 1, "componentType": 5123, "count": 9, "type": "SCALAR"}],
         "bufferViews": [{"buffer": 0, "byteLength": 48}, {"buffer": 0, "byteOffset": 48, "byteLength": 18}], "buffers": [{"byteLength": 68}]}
    text = json.dumps(j).encode()
    text += b" " * (-len(text) % 4)
    body = points + faces
    data = struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(body)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(body), b"BIN\0") + body
    got, held = patch_tiles.cut_glb(data, re.compile("walk"))
    assert held == {"walk": 2}
    n = struct.unpack_from("<I", got, 12)[0]
    assert json.loads(got[20:20 + n])["accessors"][1]["count"] == 6
    assert struct.unpack_from("<6H", got, 28 + n + 48) == (0, 1, 2, 2, 1, 0)


def test_houses_made_over_bring_their_rooms_and_doors(tmp_path):
    new, out = tmp_path / "new", tmp_path / "patch"
    for folder in ("tiles", "rooms", "doors"):
        (new / folder).mkdir(parents=True)
    (new / "tiles/a.glb").write_bytes(glb(["house_shell", "walk"]))
    (new / "rooms/a.glb").write_bytes(b"rooms")
    (new / "doors/leaf_1.glb").write_bytes(b"leaf")
    (new / "doors/a.json").write_text(json.dumps({"leaves": {"front_1": {"file": "doors/leaf_1.glb"}}}))
    tile = {"file": "tiles/a.glb", "ix": -7, "iz": -3, "surfaces": {}, "rooms": {"file": "rooms/a.glb"}, "doors": {"file": "doors/a.json"}}
    (new / "manifest.json").write_text(json.dumps({"schema_version": 2, "tiles": [tile]}))
    assert patch_tiles.cut(new, out, "fronts", "^(?!walk)", ["-7:-3"], indoors=True) == {"-7:-3": {"house_shell": 2}}
    (got,) = json.loads((out / "manifest.json").read_text())["tiles"]
    assert got["rooms"] == tile["rooms"] and got["doors"] == tile["doors"]
    assert (out / "rooms/a.glb").read_bytes() == b"rooms" and (out / "doors/leaf_1.glb").read_bytes() == b"leaf" and (out / "doors/a.json").exists()
    rooms, doors = "Kerbside rooms -7,-3 — room_structure_1", "Kerbside -7,-3 — doors"
    for label in (rooms, doors):
        assert patch_tiles.is_old(label, got) and not patch_tiles.is_old(label, {**got, "ix": -8})
        assert not patch_tiles.is_old(label, {**got, "patch_indoors": False}), "a patch of walls alone leaves them hanging"
