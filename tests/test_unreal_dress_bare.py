"""tools/unreal/dress_bare.py: a model without a material is known by its name and its box in the export."""

import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
from dress_bare import FOLDER, WAYS, base, laid, piece_of, pieces


def glb(path: Path, rows) -> Path:
    j = {"nodes": [], "meshes": [], "accessors": [], "materials": []}
    for i, (name, lo, hi, material, tint) in enumerate(rows):
        j["accessors"].append({"min": lo, "max": hi})
        j["materials"].append({"name": material, "pbrMetallicRoughness": {"baseColorFactor": [*tint, 1]}})
        j["meshes"].append({"primitives": [{"attributes": {"POSITION": i}, "material": i}]})
        j["nodes"].append({"name": name, "mesh": i})
    text = json.dumps(j).encode()
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 20 + len(text)) + struct.pack("<II", len(text), 0x4E4F534A) + text)
    return path


def test_namesakes_are_told_apart_by_their_boxes(tmp_path):
    all_ = pieces(glb(tmp_path / "a.glb", [("house_shell@-8_-5", [0, 1, 2], [3, 4, 6], "house_shell__kb1x", (0.6, 0.2, 0.1)),
                                           ("house_shell@-8_-5", [0, 1, 2], [3, 4, 7], "house_shell__kb1x", (0.9, 0.9, 0.9))]))
    way = WAYS["x z y"]
    name = "house_shell_-8_-5_" + "0123456789abcdef" * 2
    assert base(name) == "house_shell_-8_-5" and base("house_shell_-8_-5") == "house_shell_-8_-5"
    assert laid(([0, 1, 2], [3, 4, 6]), way) == (0, 200, 100, 300, 600, 400)
    assert piece_of(name, (0, 200, 100, 300, 600, 400), all_, way)["tint"] == (0.6, 0.2, 0.1)
    assert piece_of(name, (0, 200, 100, 300, 700.9, 400), all_, way)["tint"] == (0.9, 0.9, 0.9)
    assert piece_of(name, (0, 200, 100, 300, 650, 400), all_, way) is None
    assert piece_of("wall", (0, 200, 100, 300, 600, 400), all_, way) is None


def test_two_that_look_different_in_one_box_are_nobody(tmp_path):
    row = ("wall", [0, 0, 0], [1, 1, 1])
    way = WAYS["-z x y"]
    box = laid(([0, 0, 0], [1, 1, 1]), way)
    assert piece_of("wall", box, pieces(glb(tmp_path / "a.glb", [(*row, "wall", (1, 0, 0)), (*row, "wall", (0, 1, 0))])), way) is None
    assert piece_of("wall", box, pieces(glb(tmp_path / "b.glb", [(*row, "wall", (1, 0, 0)), (*row, "wall", (1, 0, 0))])), way)["tint"] == (1, 0, 0)


def test_a_folder_says_its_square_and_whether_it_holds_rooms():
    assert FOLDER.match("tile_-4_-3_v3a").groups() == ("-4_-3", None)
    assert FOLDER.match("tile_-4_-3_rooms_v3a").groups() == ("-4_-3", "_rooms")
