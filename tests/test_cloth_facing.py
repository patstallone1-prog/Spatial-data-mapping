"""Cloth whose shading looks into its own faces is black from every side (the seat of the jeans, 2 January 2027)."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
from facing import OUT, against, faced


def fold():
    """A strip folded sharply, and a flat face turned over beside it."""
    p = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [.2, .9, -.8], [3, 0, 0], [4, 0, 0], [3, 1, 0]], float) / 50
    tri = np.array([[0, 1, 2], [1, 3, 2], [2, 3, 4], [5, 7, 6]])
    up = np.tile([0., 0., 1.], (8, 1))
    up[2:5] = [0., -.9, .43]   # (the cloth's direction as it was before it was cut down: into the last face)
    return p, up, tri


def test_no_corner_looks_into_its_face():
    p, n, tri = fold()
    assert against(p, n, tri).tolist() == [0, 0, 3, 3]
    n1, tri1 = faced(p, n, tri)
    assert not against(p, n1, tri1).any()
    g = np.cross(p[tri1[:, 1]] - p[tri1[:, 0]], p[tri1[:, 2]] - p[tri1[:, 0]])
    g /= np.linalg.norm(g, axis=1, keepdims=True)
    assert ((n1[tri1] * g[:, None]).sum(-1) >= OUT - 1e-3).all()
    assert np.allclose(np.linalg.norm(n1, axis=1), 1, atol=1e-5)


def test_what_is_right_stays_as_it_is():
    p, _, tri = fold()
    n = np.tile([0., 0., 1.], (4, 1))
    n1, tri1 = faced(p[:4], n, tri[:2])
    assert np.allclose(n1, n) and (tri1 == tri[:2]).all()


def test_a_face_turned_over_keeps_its_corners():
    p, n, tri = fold()
    assert sorted(faced(p, n, tri)[1][3]) == [5, 6, 7]
