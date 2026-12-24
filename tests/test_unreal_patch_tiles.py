"""Some of a city's surfaces brought in anew (tools/unreal/patch_tiles.py)."""
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import patch_tiles  # noqa: E402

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
    tile = {"file": "tiles/a.glb", "ix": -5, "iz": -5, "surfaces": {}, "rooms": {"file": "x"}, "doors": {"file": "y"}, "grass": {"file": "grass/a.sods", "count": 1}}
    (new / "manifest.json").write_text(json.dumps({"schema_version": 2, "renderer_sha256": "f", "tiles": [tile, {**tile, "ix": 0}]}))
    assert patch_tiles.cut(new, out, "heroes2", "^(hero:|yard$)", ["-5:-5"]) == {"-5:-5": {"hero:stone": 2, "yard": 2, "hero:glass": 2}}
    (got,) = json.loads((out / "manifest.json").read_text())["tiles"]
    assert got["rooms"] is None and got["doors"] is None and got["triangles"] == 6 and (out / "grass/a.sods").read_bytes() == b"sods"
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
