import base64
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
from kerbs_as_drawn import CELL_M, corrected

BOX = [0, 0, 40, 20]


def b64(a, t):
    return base64.b64encode(np.asarray(a, t).tobytes()).decode()


def ground():
    """A road at z < 10 with its kerb at z = 10, a point each metre; the walk drawn 1.5 m out over the road at
    x 20..30, and an alley (its kerbs along x = 5) with the walk across its mouth."""
    street = [(x + 0.5, 10.0, np.pi / 2) for x in range(8, 40)]
    alley = [(5.0, z + 0.5, 0.0) for z in range(11, 19)]
    pts = street + alley
    road = np.zeros((40, 80), np.uint8)
    road[:20] = 1
    doc = {"box": BOX, "road_m": 0.5, "w": 80, "h": 40, "reasons": [None, "driveway", "red kerb"], "road": b64(np.packbits(road.ravel(), bitorder="little"), "u1"),
           "kerb_at": b64([[round(x * 100), round(z * 100)] for x, z, _ in pts], "<i4"), "kerb_face": b64([round(f * 1e4) for *_, f in pts], "<i2"),
           "kerb_why": b64([2] + [0] * (len(pts) - 1), "u1")}
    z, x = np.mgrid[0:200, 0:400] * CELL_M + CELL_M / 2
    walk = ((z > 9.95) & (z < 14)) | ((x > 20) & (x < 30) & (z > 8.5) & (z < 14))
    return doc, {"walk": walk, "road": ~walk & (z < 14)}, len(street)


def read(doc):
    at = np.frombuffer(base64.b64decode(doc["kerb_at"]), "<i4").reshape(-1, 2) / 100
    why = np.frombuffer(base64.b64decode(doc["kerb_why"]), "u1")
    road = np.unpackbits(np.frombuffer(base64.b64decode(doc["road"]), "u1"), bitorder="little")[: 80 * 40].reshape(40, 80)
    return at, why, road


def test_a_kerb_inside_the_drawn_walk_goes_to_its_edge_and_the_others_stay():
    doc, drawn, n = ground()
    out, said = corrected(doc, drawn)
    at, _, road = read(out)
    built_out = (at[:n, 0] > 20) & (at[:n, 0] < 30)
    assert np.allclose(at[:n][built_out, 1], 8.5, atol=0.11)
    assert np.allclose(at[:n][~built_out, 1], 10.0)
    assert said["moved"] == built_out.sum() == 10
    assert not road[18:20, 42:58].any() and road[:16].all() and road[18:20, :38].all()


def test_nobody_parks_where_the_walk_crosses_an_alleys_mouth():
    doc, drawn, n = ground()
    at, why, _ = read(corrected(doc, drawn)[0])
    mouth = at[n:, 1] < 14
    assert (why[n:][mouth] == 1).all() and (why[n:][~mouth] == 0).all()
    assert why[0] == 2 and (why[1:n] == 0).all(), "a reason it had is kept"


def test_done_twice_is_done_once():
    doc, drawn, _ = ground()
    once = corrected(doc, drawn)[0]
    twice, said = corrected(once, drawn)
    assert said["moved"] == 0 and said["walk_before_it"] == 0 and twice == once
