"""window_openings.py: a missing window copied from the one beside it, and what must go out of the wall for it."""
import json
import struct
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import window_openings as wo  # noqa: E402

GLASS, FRAME, SKIN, LINING = (("window", "window|g"), ("house_shell", "house_shell|frame"), ("house_shell", "house_shell|skin"), ("room_structure", "room_structure|w"))


def panel(u0, u1, v0, v1, d):
    """Page places: the wall runs along x, up is y, inwards is z."""
    a, b, c, e = [u0, v0, d], [u1, v0, d], [u1, v1, d], [u0, v1, d]
    return [[a, b, c], [a, c, e]]


def write(path, parts):
    body, j = b"", {"asset": {"version": "2.0"}, "nodes": [], "meshes": [], "materials": [{"name": "m"}], "accessors": [], "bufferViews": []}
    for (surface, key), faces in parts.items():
        p = np.array(faces, "<f4").reshape(-1, 3)
        for data, kind in ((p, "VEC3"), (p[:, :2].copy(), "VEC2")):      # (the photograph lies on the wall as it is: s = u, t = v)
            j["bufferViews"].append({"buffer": 0, "byteOffset": len(body), "byteLength": data.nbytes})
            j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": 5126, "count": len(p), "type": kind, "min": data.min(0).tolist(), "max": data.max(0).tolist()})
            body += data.tobytes()
        index = np.arange(len(p), dtype="<u4")
        j["bufferViews"].append({"buffer": 0, "byteOffset": len(body), "byteLength": index.nbytes})
        j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": 5125, "count": len(p), "type": "SCALAR"})
        body += index.tobytes()
        n = len(j["accessors"])
        j["meshes"].append({"primitives": [{"attributes": {"POSITION": n - 3, "TEXCOORD_0": n - 2}, "indices": n - 1, "material": 0}]})
        j["nodes"].append({"name": surface, "mesh": len(j["meshes"]) - 1, "extras": {"surface": surface, "material_key": key}})
    head = json.dumps(j).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(head) + len(body), len(head), b"JSON") + head + struct.pack("<I4s", len(body), b"BIN\0") + body)
    return path


def row(u):
    return {"edge": 0, "u": u, "v": 1.0, "w": 1.0, "h": 1.5, "a": [0, 0], "u_dir": [1, 0], "n": [0, 1], "length": 7}


@pytest.fixture
def house(tmp_path):
    """A wall 7 m long and 3 m high with one window at u 1..2; the other's place, u 4..5, is in a panel from 3.5 to 7."""
    def build(behind=()):
        wall = [f for d in (0.0, 0.08) for q in ((0, 1, 0, 3), (1, 2, 0, 1), (1, 2, 2.5, 3), (2, 3.5, 0, 3), (3.5, 7, 0, 3)) for f in panel(*q, d)]
        tile = write(tmp_path / "tile.glb", {GLASS: panel(1, 2, 1, 2.5, 0.05), FRAME: panel(0.95, 1.05, 0.95, 2.55, -0.02) + panel(1.95, 2.05, 0.95, 2.55, -0.02), SKIN: wall})
        lining = [f for q in ((0, 1, 0, 3), (1, 2, 0, 1), (1, 2, 2.5, 3), (2, 3.5, 0, 3), (3.5, 7, 0, 3)) for f in panel(*q, 0.084)]
        rooms = write(tmp_path / "rooms.glb", {LINING: lining + list(behind)})
        return [wo.Models([tile], False), wo.Models([rooms], True)]
    return build


def test_the_window_is_as_its_neighbour_and_the_rest_of_the_panel_stays(house):
    got, why = wo.one(row(4.0), 0.0, [row(1.0)], house())
    assert why is None and got["shift"] == (3.0, 0.0)
    assert {(y["surface"], y["count"]) for y in got["layers"]} == {("house_shell", 4), ("room_structure", 2)}
    same, looks = wo.as_its_neighbour(got)
    assert looks > 300 and same == looks
    left = np.concatenate([r for p, r in got["back"] if p["surface"] == "house_shell"])
    size = lambda f: abs((f[:, 1, 0] - f[:, 0, 0]) * (f[:, 2, 1] - f[:, 0, 1]) - (f[:, 1, 1] - f[:, 0, 1]) * (f[:, 2, 0] - f[:, 0, 0])).sum() / 2   # noqa: E731
    assert size(left) == pytest.approx(2 * (3.5 * 3 - 1 * 1.5), abs=1e-3)
    assert np.allclose(left[:, :, 3:5], left[:, :, :2], atol=1e-5), "the photograph goes on over the cut"


def test_without_a_window_beside_it_or_with_one_already_there_nothing_is_done(house):
    assert wo.one(row(4.0), 0.0, [], house())[0] is None
    assert "already" in wo.one(row(1.25), 0.0, [row(1.0)], house())[1]


def test_a_wall_close_behind_is_seen(house):
    assert wo.shut_behind(wo.one(row(4.0), 0.0, [row(1.0)], house())[0]) == 0
    assert wo.shut_behind(wo.one(row(4.0), 0.0, [row(1.0)], house(panel(3.6, 6, 0, 3, 0.4)))[0]) == 1


def test_the_boxes_hold_exactly_what_they_say(house):
    models = house()
    got, _ = wo.one(row(4.0), 0.0, [row(1.0)], models)
    for layer in got["layers"]:
        n = 0
        for m in models:
            for p in m.near(np.full(3, -99.0), np.full(3, 99.0)) if m.rooms == layer["rooms"] else ():
                t = p["corners"]["POSITION"]
                inside = [((abs(t - np.array(b["middle"])) <= np.array([b["half"][0], b["half"][1], b["half"][2]])).all(2)).all(1) for b in layer["boxes"]]
                n += int(np.any(inside, axis=0).sum()) if p["surface"] == layer["surface"] else 0
        assert n == layer["count"]


def test_a_room_s_piece_carries_its_own_surface_s_name_everywhere(house, tmp_path):
    models = house()
    got, _ = wo.one(row(4.0), 0.0, [row(1.0)], models)
    data, told = wo.glb(models, [(p, r, got["wall"]) for p, r in got["back"] + got["new"] if p["rooms"]], "room_lining")
    j = json.loads(data[20:20 + struct.unpack("<I", data[12:16])[0]])
    assert set(told) == {"room_lining"} and b"room_structure" not in data
    assert {x["name"].split("@")[0] for k in ("nodes", "meshes", "materials") for x in j[k]} == {"room_lining"}
