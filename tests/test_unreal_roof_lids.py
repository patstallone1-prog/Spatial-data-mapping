"""A house's top ceiling let down clear of its roof (tools/unreal/roof_lids.py, docs/176)."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import roof_lids  # noqa: E402

CREAM = roof_lids.linear(0xF0ECE2)


def test_a_flat_ceiling_nothing_lies_over_goes_down_whole():
    sheet = {"z": 900.0, "m2": 80.0, "top": True, "colour": CREAM, "at": (0.0, 0.0)}
    house = [{**sheet, "colour": (1, 1, 1), "top": False}, {**sheet, "top": False}, sheet, {**sheet, "m2": 0.5}, {**sheet, "colour": (0.94, 0.92, 0.88)}]
    assert roof_lids.lids(house) == [(2, roof_lids.DOWN_CM)]


def test_a_ceiling_slab_gets_thin_from_above_and_a_sub_floor_is_left():
    top = {"z": 900.0, "m2": 80.0, "top": True, "colour": (0.61, 0.52, 0.42), "at": (0.0, 0.0)}
    under = {**top, "z": 885.0, "top": False}
    assert roof_lids.lids([top, under]) == [(0, 14.0)]
    assert roof_lids.lids([top, {**under, "z": 885.5}]) == [], "a sub-floor, 14.5 cm"
    assert roof_lids.lids([top, {**under, "at": (300.0, 0.0)}]) == [], "another house's"


def test_every_ceiling_paint_of_the_page_is_known_and_a_carpet_is_not():
    page = next((ROOT / "src/smc/renderer/page/module").glob("25-one-*.js")).read_text()
    listed = re.search(r"CEILING_NEUTRALS = \[([^\]]+)\]", page).group(1)
    assert {int(v, 16) for v in listed.split(",")} == set(roof_lids.PAINTS)
    assert int(re.search(r"const ceilingMaterial = .*color: (0x[0-9a-f]+)", page).group(1), 16) in roof_lids.PAINTS
    assert not roof_lids.ceiling_paint((1.0, 1.0, 1.0)) and not roof_lids.ceiling_paint((0.93, 0.89, 0.86))


def test_the_page_hangs_them_as_low_as_this_lets_them_down():
    pages = {f: next((ROOT / "src/smc/renderer/page/module").glob(f"{f}-*.js")).read_text() for f in ("25-one", "26")}
    over = float(re.search(r"ROOF_OVER_CEILING_M = ([0-9.]+)", pages["25-one"]).group(1))
    assert abs(over - 0.06 - roof_lids.DOWN_CM / 100) < 1e-6
    assert pages["26"].count("ROOF_OVER_CEILING_M") == 2
    rooms = (ROOT / "docs/inferred-interiors/renderer.mjs").read_text()
    assert float(re.search(r"TOP_CEILING_M=([0-9.]+)", rooms).group(1)) * 100 == roof_lids.LEFT_CM and rooms.count("TOP_CEILING_M") == 2
