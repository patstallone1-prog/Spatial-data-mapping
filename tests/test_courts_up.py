"""tools/unreal/courts_up.py: the play over its slab, the lines over the play."""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "unreal"))

import courts_up


def _square(x0: float, z0: float, side: float, y: float) -> np.ndarray:
    a, b, c, d = [x0, y, z0], [x0 + side, y, z0], [x0 + side, y, z0 + side], [x0, y, z0 + side]
    return np.array([[a, b, c], [a, c, d]], float)


def _glb(pieces: list[tuple[str, np.ndarray]]) -> bytearray:
    doc: dict = {"nodes": [], "meshes": [], "accessors": [], "bufferViews": []}
    data = b""
    for i, (surface, tri) in enumerate(pieces):
        raw = tri.reshape(-1, 3).astype("<f4").tobytes()
        doc["bufferViews"].append({"byteOffset": len(data), "byteLength": len(raw)})
        doc["accessors"].append({"bufferView": i, "count": tri.shape[0] * 3, "type": "VEC3", "componentType": 5126})
        doc["meshes"].append({"primitives": [{"attributes": {"POSITION": i}}]})
        doc["nodes"].append({"mesh": i, "extras": {"surface": surface}})
        data += raw
    text = json.dumps(doc).encode()
    text += b" " * (-len(text) % 4)
    body = struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(data), 0x004E4942) + data
    return bytearray(b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body)


def _with_bounds(raw: bytearray) -> list[float | None]:
    size = struct.unpack("<I", raw[12:16])[0]
    assert struct.unpack("<I", raw[8:12])[0] == len(raw)
    return [round(a["max"][1], 4) if "max" in a else None for a in json.loads(raw[20:20 + size])["accessors"]]


def test_play_is_the_smaller_piece_lying_on_a_bigger_one():
    slab, play, beside = _square(0, 0, 20, 1), _square(4, 4, 8, 1.002), _square(50, 0, 5, 1)
    assert courts_up.play_of([slab, play, beside]) == [False, True, False]


def test_each_layer_goes_clear_of_the_one_below():
    pieces = [("court", _square(0, 0, 20, 1)), ("court", _square(4, 4, 8, 1.002)), ("court_line:geometry", _square(5, 5, 1, 1.01)), ("park", _square(0, 0, 40, 1))]
    out, moved = courts_up.raise_tile(_glb(pieces))
    assert moved == {"slab": 1, "play": 1, "line": 1}
    assert _with_bounds(out) == [1.025, 1.047, 1.059, None], "and the park is left alone"
    out, _ = courts_up.raise_tile(_glb(pieces), 0.0)
    assert _with_bounds(out)[:3] == [1.0, 1.022, 1.034]
