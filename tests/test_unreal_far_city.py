"""tools/unreal/far_city_setup.py: what it will bring in is checked before the map is touched."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import far_city_setup


def _manifest(**row):
    return {"schema": "kerbside.far_city/1", "pieces": [{"file": "a.glb", "material": "far_plain", "size": 500, "bytes": 3, "triangles": 1, **row}]}


def test_the_pieces_are_there_and_whole(tmp_path):
    (tmp_path / "a.glb").write_bytes(b"abc")
    assert [r["name"] for r in far_city_setup.plan(_manifest(), tmp_path)] == ["a"]


def test_a_piece_cut_short_missing_or_elsewhere_is_refused(tmp_path):
    (tmp_path / "a.glb").write_bytes(b"ab")
    for bad in (_manifest(), _manifest(file="b.glb"), _manifest(file="../a.glb"), {"schema": "other", "pieces": []}):
        with pytest.raises(ValueError):
            far_city_setup.plan(bad, tmp_path)


def test_the_far_parks_are_as_dark_as_the_lawns_they_meet():
    r, g, b = far_city_setup.FAR_LAWN
    assert g > r > b and 0.03 < g < 0.08 and f"{r}, {g}, {b}" in far_city_setup.FAR_PLAIN
