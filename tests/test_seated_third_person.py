"""Sat at a table indoors the view may be third person (docs/81): the page puts the view back in the
walker's eyes indoors (modules 24 and 29) except while the city says you are seated, and the city
itself only forces first person in a shop's room when you are not seated."""

from __future__ import annotations

from pathlib import Path

from tests.test_corridor_geometry_rules import _page_js

ROOT = Path(__file__).resolve().parents[1]


def test_indoor_first_person_spares_the_seated() -> None:
    js = _page_js()
    seated = '!(typeof livingCity !== "undefined" && livingCity?.seated?.())'
    assert f"if (said.indoors && !state.firstPerson && {seated})" in js
    assert f"if (insideId && insideEntry?.interior && !state.firstPerson && {seated})" in js
    view = (ROOT / "docs/city/view.mjs").read_text()
    assert "if (shop.place && !ctx.isFirstPerson?.() && !seated.on) ctx.firstPerson?.(true);" in view
    assert "ctx.limitCameraDist?.(SEATED_CAMERA_M)" in view
    assert "limitCameraDist: (m) =>" in js
