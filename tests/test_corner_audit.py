"""tools/dev/corner_audit.py: a whole corner passes, and each fault is found (docs/184)."""
import gzip
import json

import numpy as np
import pytest

from tools.dev import corner_audit as A


def quad(x0, z0, x1, z1, y):
    return [[(x0, y, z0), (x1, y, z0), (x1, y, z1)], [(x0, y, z0), (x1, y, z1), (x0, y, z1)]]


def city(folder, extra=(), kerb_from=0.0, walk_from=0.0):
    """A square corner at (100, 100): the walk to the south-east of it, roads along its north and west."""
    parts = {"road": quad(80, 80, 130, 100, 0.06) + quad(80, 100, 100, 130, 0.06), "walk_fill_underlay": quad(100, 100, 130, 130, 0.01),
             "walk": quad(100.15 + walk_from, 100.15 + walk_from, 120, 120, 0.186) + (quad(103, 100.15, 120, 103, 0.186) + quad(100.15, 103, 103, 120, 0.186) if walk_from else []),
             "kerb": quad(100 + kerb_from, 100, 120, 100.15, 0.186) + quad(100, 100 + kerb_from, 100.15, 120, 0.186)}
    for name, tris in extra:
        parts[name] = parts.get(name, []) + tris
    folder.mkdir()
    head = {"tile": [0, 0], "tile_m": 250, "parts": [{"surface": k, "triangles": len(v)} for k, v in parts.items()]}
    data = np.array([t for v in parts.values() for t in v]) * 1000
    (folder / "ground_0_0.bin.gz").write_bytes(gzip.compress(json.dumps(head).encode() + b"\n" + data.round().astype("<i4").tobytes()))
    def leg(dx, dz):
        return {"dx": dx, "dz": dz, "name": "x"}

    corner = {"x": 100, "z": 100, "turn": 90, "island": False, "a": leg(1, 0), "b": leg(0, 1),
              "kerbA": [[100 + d / 2, 100, 0, 1] for d in range(33)], "kerbB": [[100, 100 + d / 2, 1, 0] for d in range(33)]}
    (folder / "corners.json.gz").write_bytes(gzip.compress(json.dumps({"corners": [corner]}).encode()))
    return A.audit(folder, 1)


def test_a_whole_corner_is_not_bad(tmp_path):
    got = city(tmp_path / "a")
    assert got["corners"] == 1 and got["bad"] == 0, got["rows"]


@pytest.mark.parametrize("fault, more", [
    ("out", {"extra": [("walk", quad(103, 99, 104, 100, 0.186))]}),
    ("pit", {"walk_from": 0.8}),
    ("gap", {"kerb_from": 2.5}),
    ("step", {"extra": [("walk", quad(101, 101, 102, 102, 0.26))]}),
])
def test_each_fault_is_found(tmp_path, fault, more):
    got = city(tmp_path / "a", **more)
    assert fault in got["rows"][0]["bad"], got["rows"]
