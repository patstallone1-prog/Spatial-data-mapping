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


def test_a_far_houses_paint_is_brought_back_from_being_made_linear_twice():
    code = far_city_setup.FAR_HOUSE
    assert "1.055 * pow(max(K, 0.0031308), 1.0 / 2.4) - 0.055" in code and "12.92 * K" in code
    # What the engine does to a stored value, and what the material's lines then do.
    for wanted in (0.002, 0.05, 0.361, 0.76):
        taken = wanted / 12.92 if wanted <= 0.04045 else ((wanted + 0.055) / 1.055) ** 2.4
        back = 12.92 * taken if taken <= 0.0031308 else 1.055 * taken ** (1 / 2.4) - 0.055
        assert abs(back - wanted) < 1e-6


def test_listed_pieces_are_taken_by_their_whole_names():
    far = far_city_setup
    names = far.listed({"pieces": [{"file": "far_plain_500_0_1.glb"}], "gone": ["far_house_500_m3_m2"]})
    assert names == {"far_plain_500_0_1", "far_house_500_m3_m2"}
    at = {n: far.is_of(f"{far.LABEL} - {n}", "listed", names) for n in ("far_plain_500_0_1", "far_plain_500_0_12", "far_house_500_m3_m2", "far_house_500_m3_m20")}
    assert at == {"far_plain_500_0_1": True, "far_plain_500_0_12": False, "far_house_500_m3_m2": True, "far_house_500_m3_m20": False}
    assert far.is_of(f"{far.LABEL} - far_house_500_0_0", "far_house", None) and far.is_of(f"{far.LABEL} - far_sea", "", None) and not far.is_of("Kerbside bay", "", None)


def test_every_listed_piece_has_to_stand_there_and_may_stand_twice():
    from far_city_setup import LABEL, missing
    names = {"far_land_8000_m1_m1", "far_plain_500_0_1"}
    assert missing([f"{LABEL} - far_land_8000_m1_m1"] * 2 + [f"{LABEL} - far_plain_500_0_1", "Kerbside sky"], names) == []
    assert missing([f"{LABEL} - far_land_8000_m1_m1"] * 2 + [f"{LABEL} - far_plain_500_0_12"], names) == ["far_plain_500_0_1"]
