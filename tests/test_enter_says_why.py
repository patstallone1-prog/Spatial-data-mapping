"""Enter with nothing in reach says why (2026-11-28 controls audit: it used to say nothing): the
page's Enter asks the city first (enterKey), then the doors (enterOrLeave), and in the game says
what Enter is for when neither took it."""

from __future__ import annotations

from tests.test_corridor_geometry_rules import _page_js


def test_enter_with_nothing_in_reach_notifies() -> None:
    js = _page_js()
    at = js.index('if (e.key !== "Enter" || e.repeat) return;')
    handler = js[at : js.index("});", at)]
    city = handler.index("livingCity?.enterKey?.(")
    doors = handler.index("if (enterOrLeave()) e.preventDefault();")
    told = handler.index('else if (cityGame() && typeof livingCity !== "undefined") livingCity?.notify?.(')
    assert city < doors < told
    assert "nothing here to go into" in handler[told:]
