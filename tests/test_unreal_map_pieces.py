"""A model's faces read from its .uasset, and whether they are an export's."""
import struct
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import map_pieces as mp


def values(name, rows, wide):
    name += b"\0"
    rows = np.asarray(rows)
    split = name.startswith(b"Position")            # (a position is one value of 12 bytes, an index three of 4)
    width, size = (1, 12) if split else (wide, 4)
    return struct.pack("<I", len(name)) + name + struct.pack("<7I", 0, width, len(rows), 1, width, size, len(rows) * width) + rows.tobytes()


def piece(points, tris):
    corners = np.array(tris, "<i4").reshape(-1, 1)
    mesh = b"Vertices" + values(b"Position", np.array(points, "<f4"), 3) + b"VertexInstances" + values(b"VertexIndex", corners, 1)
    mesh += b"Triangles" + values(b"VertexInstanceIndex", np.arange(len(corners), dtype="<i4").reshape(-1, 3), 3)
    return b"head" + mp.MAGIC + bytes(4) + bytes([0, 0, 0, 18]) + struct.pack(">IQQ", 1, len(mesh), len(mesh)) + bytes(32) + mesh + b"tail"


POINTS = [[100, 200, 300], [500, 200, 300], [500, 900, 300], [100, 900, 300]]


def test_the_faces_come_out_in_the_page_s_metres():
    got = mp.faces(piece(POINTS, [[0, 1, 2], [0, 2, 3]]))
    assert got.shape == (2, 3, 3) and np.allclose(got[0], [[1, 3, 2], [5, 3, 2], [5, 3, 9]])


def test_rooms_at_another_height_are_told_apart():
    here = mp.faces(piece(POINTS, [[0, 1, 2], [0, 2, 3]]))
    assert mp.unlike(here, here + np.array([0, 0.005, 0])) == 0
    assert mp.unlike(here, here + np.array([0, 0.13, 0])) == 2


def test_another_layout_is_an_error_and_not_a_wrong_face():
    bad = piece(POINTS, [[0, 1, 2]]).replace(struct.pack("<7I", 0, 1, 4, 1, 1, 12, 4), struct.pack("<7I", 0, 1, 4, 2, 1, 12, 4))
    with pytest.raises(ValueError, match="another way"):
        mp.faces(bad)
