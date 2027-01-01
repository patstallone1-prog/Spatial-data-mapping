"""What the kitchen's import brings in (tools/unreal/kitchen_setup.py)."""
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
import kitchen_setup  # noqa: E402
import play_setup  # noqa: E402


def told(data):
    assert data[:4] == b"glTF" and struct.unpack("<I", data[8:12])[0] == len(data)
    return json.loads(data[20:20 + struct.unpack("<I", data[12:16])[0]])


def test_an_oven_and_its_door_are_one_model_and_stand_as_they_did(tmp_path):
    for name, high, points in (("kay_oven", 2.01998 * 0.42592, 152 + 827), ("kay_fridge_a", 2.5 * 0.76, None)):
        doc = told(kitchen_setup.model_file(name, tmp_path).read_bytes())
        at = doc["accessors"][doc["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
        assert abs(at["max"][1] - high) < 0.01 and abs(at["min"][1]) < 0.001, (name, at)
        assert points is None or at["count"] == points
        assert len(doc["images"]) == 1


def test_every_model_is_there_and_is_cooked(tmp_path):
    assert len(set(kitchen_setup.MODELS)) == len(kitchen_setup.MODELS) > 30
    for name in (*kitchen_setup.MODELS, kitchen_setup.PANEL[0]):
        doc = told(kitchen_setup.model_file(name, tmp_path).read_bytes())
        assert len(doc["meshes"]) == 1 and len(doc["meshes"][0]["primitives"]) == 1, f"{name} comes in as one"
    assert kitchen_setup.FOLDER in play_setup.COOK
