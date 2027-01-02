"""The crossings' stripes read out of an exported tile, and the sidewalks between them (docs/222)."""

from __future__ import annotations

import io
import json
import struct

import numpy as np
import pytest
from PIL import Image

from tools.unreal import stripes_as_drawn as S

ndimage = pytest.importorskip("scipy.ndimage")
from tools.unreal import block_walks as B  # noqa: E402


def tile(path, meshes):
    """A .glb with one mesh a surface: (surface, color, corners xz of a quad, uv, picture)."""
    views, accessors, data = [], [], b""
    doc = {"nodes": [], "meshes": [], "materials": [], "textures": [], "images": []}

    def put(raw):
        nonlocal data
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(raw)})
        data += raw + b"\0" * (-len(raw) % 4)
        return len(views) - 1

    for surface, color, quad, uv, picture in meshes:
        pos = np.array([[quad[i][0], 0.1, quad[i][1]] for i in (0, 1, 2, 0, 2, 3)], "<f4")
        tex = np.array([uv[i] for i in (0, 1, 2, 0, 2, 3)], "<f4")
        for a, kind in ((pos, "VEC3"), (tex, "VEC2")):
            accessors.append({"bufferView": put(a.tobytes()), "componentType": 5126, "count": 6, "type": kind})
        png = io.BytesIO()
        Image.fromarray(picture).save(png, "PNG")
        doc["images"].append({"bufferView": put(png.getvalue()), "mimeType": "image/png"})
        n = len(doc["meshes"])
        doc["textures"].append({"source": n})
        doc["materials"].append({"pbrMetallicRoughness": {"baseColorTexture": {"index": n}}})
        doc["meshes"].append({"primitives": [{"attributes": {"POSITION": len(accessors) - 2, "TEXCOORD_0": len(accessors) - 1}, "material": n}]})
        doc["nodes"].append({"name": surface, "mesh": n, "extras": {"surface": surface, "material_key": f"{surface}|{color}|o|x"}})
    doc.update(bufferViews=views, accessors=accessors)
    head = json.dumps(doc).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(b"glTF" + struct.pack("<II", 2, 0) + struct.pack("<I", len(head)) + b"JSON" + head + struct.pack("<I", len(data)) + b"BIN\0" + data)


BARS = np.zeros((8, 8, 4), np.uint8)
BARS[:, :4] = 255                                   # half of it a bar, half of it asphalt
PAD = np.full((8, 8, 4), (217, 172, 38, 255), np.uint8)


def test_the_stripes_of_a_crossing_and_never_its_pads(tmp_path):
    f = tmp_path / "tile_0_0.glb"
    tile(f, [
        ("crossing", "ffd937", [(20, 50), (30, 50), (30, 54), (20, 54)], [(0, 0), (8, 0), (8, 1), (0, 1)], BARS),
        ("crossing", "ffffff", [(60, 50), (80, 50), (80, 54), (60, 54)], [(0, 0), (0.45, 0), (0.45, 1), (0, 1)], BARS),
        ("tactile_warning", "ffffff", [(18, 50), (19, 50), (19, 54), (18, 54)], [(0, 0), (1, 0), (1, 1), (0, 1)], PAD),
    ])
    grids, colors, pads = S.read([f])
    at = lambda x, z: grids["0:0"][int(z / S.CELL_M), int(x / S.CELL_M)]  # noqa: E731
    assert colors == ["#ffd937", "#ffffff"]
    assert at(25, 52) == 1 and at(25.7, 52) == 1, "a bar, and the asphalt between two bars"
    assert at(70, 52) == 2
    assert at(18.5, 52) == 0, "a pad is no stripe"
    assert pads == ["#d9ac26"]
    assert not grids["0:0"][:, int(31 / S.CELL_M) :][: int(49 / S.CELL_M)].any()


def test_a_crossing_laid_with_no_paint_on_it_is_none(tmp_path):
    f = tmp_path / "tile_0_0.glb"
    tile(f, [("crossing", "ffffff", [(20, 50), (40, 50), (40, 54), (20, 54)], [(0.6, 0), (0.9, 0), (0.9, 1), (0.6, 1)], BARS)])
    assert not S.read([f])[0]["0:0"].any()


def ground(crossings, painted, houses=(), ways=()):
    """A 250 m square with a street 10 m wide along x in the middle of it, sidewalks 4 m wide."""
    w = h = 500
    z = (np.arange(h) + 0.5) / 2
    road = np.repeat((abs(z - 125) < 5)[:, None], w, 1)
    for x in ways:
        road[int(2 * 130) : int(2 * 150), int(2 * x) : int(2 * (x + 4))] = True
    walk = np.repeat(((abs(z - 125) > 5) & (abs(z - 125) < 9))[:, None], w, 1)
    pack = lambda a: B.base64.b64encode(np.packbits(a, bitorder="little").tobytes()).decode()  # noqa: E731
    doc = {"box": [0, 0, 250, 250], "w": w, "h": h, "road": pack(road), "drawn": {"walk": pack(walk), "crossings": [{"x": x, "z": 125, "ux": 0, "uz": 1, "length": 10, "width": 3.7} for x in crossings], "streets": []}}
    grid = np.zeros((1000, 1000), np.uint8)
    for x in painted:
        grid[480:520, int((x - 1.8) * 4) : int((x + 1.8) * 4)] = 1
    stripes = json.loads(B.gzip.decompress(S.packed({"0:0": grid}, ["#ffffff"], [])))
    lanes = [{"id": "s", "xz": [(0, 125), (250, 125)], "road_m": 10, "service": None}] + [{"id": x, "xz": [(x + 2, 128), (x + 2, 150)], "road_m": 4, "service": "driveway"} for x in ways]
    return B.Ground([doc], stripes, houses, ["0:0"], lanes)


def test_sidewalks_are_tied_only_where_stripes_are_painted():
    g = ground([60, 180], [180])
    rings, ties, joined, steps, refused, loose = B.network(g)
    assert len(rings) == 2 and len(ties) == 1 and len(refused) == 1
    assert refused[0][0] == 60
    (a, b) = ties[0]["ends"]
    assert abs(a[0] - 180) < 1 and {round(a[1]) > 125, round(b[1]) > 125} == {True, False}
    assert all(ties[0]["on"]), "it comes up on a sidewalk at both ends"
    for p, *_ in rings:
        assert (abs(p[:, 1] - 125) > 5.5).all() and (abs(p[:, 1] - 125) < 9).all(), "the line is on the sidewalk"


def test_the_line_goes_on_over_a_driveway_and_keeps_out_of_the_houses():
    g = ground([], [], houses=[[(100, 133), (150, 133), (150, 160), (100, 160)]], ways=[40])
    south = next(p for p, *_ in B.network(g)[0] if p[:, 1].mean() > 125)
    beside = south[(south[:, 0] > 36) & (south[:, 0] < 48)]
    assert len(beside) > 2 and (beside[:, 1] < 135).all(), "straight over the mouth, not round the driveway"
    assert (south[(south[:, 0] > 102) & (south[:, 0] < 148)][:, 1] < 133).all()
    assert g.at(g.lane, 42, 140) and not g.at(g.street, 42, 140) and g.at(g.street, 42, 125)
