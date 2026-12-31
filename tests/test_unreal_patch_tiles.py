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


def two_faces():
    """A walk with one face in the square 0..10 and one past its edge, and a wall wholly past it."""
    points = struct.pack("<18f", 1, 0, 1, 2, 0, 1, 1, 0, 2, 11, 0, 1, 12, 0, 1, 11, 0, 2)
    faces = struct.pack("<6H", 0, 1, 2, 3, 4, 5) + struct.pack("<3H", 3, 4, 5) + b"\0\0"
    j = {"scene": 0, "scenes": [{"nodes": [0, 1]}], "nodes": [{"mesh": 0, "extras": {"surface": "walk"}}, {"mesh": 1, "extras": {"surface": "wall"}}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}, {"primitives": [{"attributes": {"POSITION": 0}, "indices": 2}]}],
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": 6, "type": "VEC3"}, {"bufferView": 1, "componentType": 5123, "count": 6, "type": "SCALAR"}, {"bufferView": 2, "componentType": 5123, "count": 3, "type": "SCALAR"}],
         "bufferViews": [{"buffer": 0, "byteLength": 72}, {"buffer": 0, "byteOffset": 72, "byteLength": 12}, {"buffer": 0, "byteOffset": 84, "byteLength": 6}], "buffers": [{"byteLength": 92}]}
    text = json.dumps(j).encode()
    text += b" " * (-len(text) % 4)
    body = points + faces
    return struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(body)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(body), b"BIN\0") + body


def test_only_what_lies_in_the_square_is_kept():
    assert patch_tiles.cut_glb(two_faces(), re.compile("wa"))[1] == {"walk": 2, "wall": 1}
    got, held = patch_tiles.cut_glb(two_faces(), re.compile("wa"), (0, 0, 10, 10))
    assert held == {"walk": 1}
    j = json.loads(got[20:20 + struct.unpack_from("<I", got, 12)[0]])
    assert len(j["nodes"]) == len(j["meshes"]) == 1 and j["accessors"][1]["count"] == 3


def test_a_house_stays_whole_over_a_line_inside_the_city():
    held = lambda surface, city: patch_tiles.cut_glb(two_faces().replace(b'"wall"', surface), re.compile("."), (0, 0, 10, 10), city)[1]  # noqa: E731
    # (The house's one face stands in the next square, 1:0: kept where that is the city's, left to the far city where it is not.)
    assert held(b'"roof"', {(0, 0), (1, 0)}) == {"walk": 1, "roof": 1}
    assert held(b'"roof"', {(0, 0)}) == {"walk": 1}
    assert held(b'"park"', {(0, 0), (1, 0)}) == {"walk": 1}, "the next square has its own ground"
    assert (-5, -3) in patch_tiles.city_squares() and (-20, 0) not in patch_tiles.city_squares()


def test_an_area_on_new_ground_comes_in_whole(tmp_path):
    new, out = tmp_path / "new", tmp_path / "patch"
    for folder in ("tiles", "rooms", "doors", "extras", "lines", "trees"):
        (new / folder).mkdir(parents=True)
    (new / "tiles/a.glb").write_bytes(glb(["house_shell", "walk", "tree:elm", "foliage:elm", "tree_pit"]))
    (new / "rooms/a.glb").write_bytes(b"rooms")
    (new / "doors/a.json").write_text(json.dumps({"leaves": {}}))
    (new / "extras/a.json").write_text("{}")
    (new / "lines/a.json").write_text("{}")
    tile = {"file": "tiles/a.glb", "ix": -5, "iz": 3, "surfaces": {}, **{k: {"file": f"{k}/a.{'glb' if k == 'rooms' else 'json'}"} for k in ("rooms", "doors", "extras", "lines")}}
    (new / "manifest.json").write_text(json.dumps({"schema_version": 2, "tiles": [tile]}))
    whole = lambda: patch_tiles.cut(new, out, "level", patch_tiles.WHOLE, ["-5:3"], indoors=True, whole=True)  # noqa: E731
    with pytest.raises(ValueError, match="quixel_plan"):
        whole()
    (new / "trees/tile_-5_3.json").write_text("{}")
    assert whole() == {"-5:3": {"house_shell": 2, "walk": 2, "tree_pit": 2}}, "the baked trees stay out"
    (got,) = json.loads((out / "manifest.json").read_text())["tiles"]
    assert got["lines"] == tile["lines"] and got["extras"] == tile["extras"] and (out / "trees/tile_-5_3.json").exists()
    for label in ("Kerbside lamps -5,3", "Kerbside street lines -5,3", "Kerbside trees -5,3 at -10,6", "Kerbside trees -5,3 elm", "Kerbside -5,3 — walk_-10_6"):
        assert patch_tiles.is_old(label, got), label
    for label in ("Kerbside lamps -5,31", "Kerbside trees -4,3 at -5,3", "Kerbside lamps -5,3.5", "Kerbside solids -5,3"):
        assert not patch_tiles.is_old(label, got), label


def test_what_stands_there_is_counted_by_kind_and_nothing_twice():
    tile = {"ix": -5, "iz": 3}
    for label, kind in {"Kerbside -5,3 — walk@-10_6_7f3447e83009c1b6e5d6eb2c8892f26f": "walk", "Kerbside -5,3 — tree_pit_soil_-10_6": "tree_pit_soil", "Kerbside -5,3 — furniture_meter_12": "furniture_meter",
                        "Kerbside rooms -5,3 — solids": "solids", "Kerbside rooms -5,3 — room_structure_1": "rooms", "Kerbside trees -5,3 at -10,6": "trees", "Kerbside -5,3 — doors": "doors",
                        "Kerbside bus stop 1021, -33": "Kerbside bus stop # #"}.items():
        assert patch_tiles.kind_of(label, tile) == kind, label
    assert patch_tiles.tally([("walk", 1, 10), ("trees", 5, 50), ("walk", 1, 7)]) == {"trees": [1, 5, 50], "walk": [2, 2, 17]}
    rows = [("a", "/m", 1, 2, 3), ("b", "/m", 1, 2, 4), ("c", "/m", 1, 2, 3), ("d", "/n", 1, 2, 3)]
    assert patch_tiles.twice(rows) == ["c on a"] and patch_tiles.twice(rows[:2]) == []


def test_an_area_without_trees_in_its_plan_is_not_called_wrong(tmp_path):
    (tmp_path / "trees").mkdir()
    for ix, cells in ((-4, {}), (-7, {"-14:-4": [1, 2, 3]})):
        (tmp_path / f"trees/tile_{ix}_-6.json").write_text(json.dumps({"cells": cells}))
    pier, street = {"ix": -4, "iz": -6}, {"ix": -7, "iz": -6}
    got = {"terrain": [4, 4, 5715]}
    assert patch_tiles.wrong_in(got, [], patch_tiles.trees_planned(tmp_path, pier)) is None
    assert "trees None" in patch_tiles.wrong_in(got, [], patch_tiles.trees_planned(tmp_path, street))
    assert patch_tiles.trees_planned(tmp_path, {"ix": 0, "iz": 0}), "no plan at all: trees are asked for, as before"
    assert "stand twice" in patch_tiles.wrong_in(got, [("a", "m", 1, 2, 3), ("b", "m", 1, 2, 3)], False)


def test_what_is_added_to_the_rooms_takes_up_only_itself():
    rails = {"ix": -6, "iz": -2, "rooms_only": True, "patch_surfaces": "^stair_guard"}
    assert patch_tiles.is_old("Kerbside rooms -6,-2 — stair_guard_3", rails)
    for label in ("Kerbside rooms -6,-2 — joined -24,-7 3", "Kerbside rooms -6,-2 — room_structure_12", "Kerbside -6,-2 — doors", "Kerbside rooms -6,-2 — solids",
                  "Kerbside rooms -6,-3 — stair_guard_3", "Kerbside -6,-2 — building_4"):
        assert not patch_tiles.is_old(label, rails), label
    assert patch_tiles.is_old("Kerbside rooms -6,-2 — stair_guard_3", {"ix": -6, "iz": -2, "patch_indoors": True, "patch_surfaces": "x"}), "new rooms bring their own"
