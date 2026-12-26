"""tools/dev/ground_sweep.py finds each fault it is for, and none in whole ground (docs/183)."""
import numpy as np

from tools.dev import ground_sweep as G
from tools.dev.corner_audit import LOW, ROAD, WALK


def quad(x0, z0, x1, z1, y):
    return [[(x0, y, z0), (x1, y, z0), (x1, y, z1)], [(x0, y, z0), (x1, y, z1), (x0, y, z1)]]


def look(monkeypatch, parts):
    tris = np.array([t for _, ts in parts for t in ts], np.float32)
    kinds = np.concatenate([np.full(len(ts), k, np.int8) for k, ts in parts])
    monkeypatch.setattr(G, "read_tile", lambda path: (tris, kinds, None, None))
    from pathlib import Path
    return G.sweep(Path("ground_0_0.bin.gz"))


def test_whole_ground_has_no_fault(monkeypatch):
    got = look(monkeypatch, [(LOW, quad(0, 0, 60, 60, 0)), (ROAD, quad(0, 0, 60, 30, 0.06)), (WALK, quad(0, 30, 60, 60, 0.186))])
    assert not (got["bare"] or got["low"] or got["flicker"] or got["spike"]), got


def test_a_hole_a_flicker_and_a_spike_are_found_where_they_are(monkeypatch):
    road = quad(0, 0, 60, 10, 0.06) + quad(0, 10, 20, 11, 0.06) + quad(21, 10, 60, 11, 0.06) + quad(0, 11, 60, 30, 0.06)
    got = look(monkeypatch, [(LOW, quad(0, 0, 60, 5, 0) + quad(0, 9, 60, 60, 0)), (ROAD, road), (WALK, quad(40, 5, 43, 8, 0.063) + quad(50, 20, 50.5, 20.4, 0.4))])
    assert [round(got["low"][0][k]) for k in ("m2", "x", "z")] == [1, 20, 10] or abs(got["low"][0]["x"] - 20.5) < 0.2
    assert abs(got["flicker"][0]["x"] - 41.5) < 0.2 and abs(got["flicker"][0]["m2"] - 9) < 0.5
    assert abs(got["spike"][0]["x"] - 50.25) < 0.2
