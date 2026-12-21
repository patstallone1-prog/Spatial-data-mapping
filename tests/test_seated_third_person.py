"""Indoors the view stays behind the walker, the owner's Spawn way (module 21 indoorCamera); sat at a
table the city sets its own seated view (docs/81)."""

from __future__ import annotations

from pathlib import Path

from tests.test_corridor_geometry_rules import _page_js

ROOT = Path(__file__).resolve().parents[1]


def test_indoors_nothing_forces_the_eyes_and_a_seat_keeps_its_own_view() -> None:
    js = _page_js()
    # Indoors the view stays behind the walker (module 21 indoorCamera): neither a house (module 24)
    # nor a guest's region (module 29) puts it in the eyes any more.
    assert "if (said.indoors && !state.firstPerson" not in js
    assert "if (insideId && insideEntry?.interior && !state.firstPerson" not in js
    view = (ROOT / "docs/city/view.mjs").read_text()
    assert "if (shop.place && !ctx.isFirstPerson?.() && !seated.on) ctx.firstPerson?.(true);" in view
    assert "if (ctx.indoorView) ctx.indoorView(shop.room); else ctx.firstPerson?.(true);" in view
    assert "indoorView: (room) =>" in js
    assert "ctx.limitCameraDist?.(SEATED_CAMERA_M)" in view
    assert "limitCameraDist: (m) =>" in js


def test_eyes_near_plane_can_be_set_out_while_the_body_is_drawn() -> None:
    js = _page_js()
    assert "(state.eyeNear || 0.12) : Math.max(0.5" in js
    assert "camera.near = on ? (state.eyeNear || 0.12) : 0.5;" in js
    assert "setEyeNear: (m) => { state.eyeNear = m || null;" in js
