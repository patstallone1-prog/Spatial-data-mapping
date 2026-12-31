"""tools/unreal/dress_bare.py: a model without a material is known by its name and its box in the export."""

import json
import struct
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
from dress_bare import FOLDER, WAYS, base, laid, numbered, piece_of, pieces


def glb(path: Path, rows) -> Path:
    j, body = {"nodes": [], "meshes": [], "accessors": [], "bufferViews": []}, b""
    for i, (name, lo, hi, material, faces) in enumerate(rows):
        for kind, count, part in ((5126, 4, struct.pack("<12f", *lo, *hi, *lo, 999, 999, 999)), (5125, 3 * faces, struct.pack("<3I", 0, 1, 2) * faces)):
            j["bufferViews"].append({"byteOffset": len(body), "byteLength": len(part)})
            j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": kind, "count": count})
            body += part
        j["meshes"].append({"primitives": [{"attributes": {"POSITION": 2 * i}, "indices": 2 * i + 1, "material": material}]})
        j["nodes"].append({"name": name, "mesh": i})
    text = json.dumps(j).encode()
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(body)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(body), 0x4E4942) + body)
    return path


def test_a_point_no_face_uses_does_not_widen_the_box(tmp_path):
    assert pieces(glb(tmp_path / "a.glb", [("wall", [0, 1, 2], [3, 4, 6], 7, 5)])) == [{"name": "wall", "box": ([0, 1, 2], [3, 4, 6]), "material": 7, "faces": 5}]


def test_namesakes_are_told_apart_by_their_boxes(tmp_path):
    all_ = pieces(glb(tmp_path / "a.glb", [("house_shell@-8_-5", [0, 1, 2], [3, 4, 6], 449, 12), ("house_shell@-8_-5", [0, 1, 2], [3, 4, 7], 450, 12)]))
    way = WAYS["x z y"]
    name = "house_shell_-8_-5_" + "0123456789abcdef" * 2
    assert base(name) == "house_shell_-8_-5" and base("house_shell_-8_-5") == "house_shell_-8_-5"
    assert laid(([0, 1, 2], [3, 4, 6]), way) == (0, 200, 100, 300, 600, 400)
    assert piece_of(name, (0, 200, 100, 300, 600, 400), 12, all_, way)["material"] == 449
    assert piece_of(name, (0, 200, 100, 300, 700.9, 400), 12, all_, way)["material"] == 450
    assert piece_of(name, (0, 200, 100, 300, 650, 400), 12, all_, way) is None
    assert piece_of("wall", (0, 200, 100, 300, 600, 400), 12, all_, way) is None


def test_twins_in_one_box_are_told_apart_by_their_faces_or_not_at_all(tmp_path):
    row, way = ("wall", [0, 0, 0], [1, 1, 1]), WAYS["-z x y"]
    box = laid(([0, 0, 0], [1, 1, 1]), way)
    twins = pieces(glb(tmp_path / "a.glb", [(*row, 1, 224), (*row, 2, 42)]))
    assert [piece_of("wall", box, n, twins, way)["material"] for n in (224, 42)] == [1, 2]
    assert piece_of("wall", box, 6, pieces(glb(tmp_path / "b.glb", [(*row, 1, 6), (*row, 2, 6)])), way) is None
    assert piece_of("wall", box, 5, pieces(glb(tmp_path / "c.glb", [(*row, 1, 6)])), way)["material"] == 1


def test_a_material_says_its_number_in_the_export(tmp_path):
    for name, n in (("wall", 0), ("wall1", 12)):
        (tmp_path / f"{name}.uasset").write_bytes(b"..Factory_\\Shaders\\tile_-4_-3_material_%d\0.." % n)
    assert numbered(tmp_path) == {0: "wall", 12: "wall1"}
    (tmp_path / "wall2.uasset").write_bytes(b"nothing")
    with pytest.raises(RuntimeError):
        numbered(tmp_path)


def test_a_folder_says_its_square_and_whether_it_holds_rooms():
    assert FOLDER.match("tile_-4_-3_v3a").groups() == ("-4_-3", None)
    assert FOLDER.match("tile_-4_-3_rooms_v3a").groups() == ("-4_-3", "_rooms")
