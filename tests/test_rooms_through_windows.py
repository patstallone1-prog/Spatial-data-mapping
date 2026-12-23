"""Houses' real rooms built while walking and drawn from the pavement (docs/72-city-fixes-1126.md)."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULES = ROOT / "src/smc/renderer/page/module"


def test_houses_get_their_rooms_while_walking_not_only_when_stopped() -> None:
    src = (MODULES / "24-nearby-what-is-round-the.js").read_text()
    spec = re.search(r"const INTERIOR_ON_STOP = \{([^}]*)\}", src).group(1)
    # (Built further ahead since 2026-12-04, so they are there before they are seen: docs/102.)
    assert "walk_near_m: 44" in spec and "walk_most: 4" in spec and "walk_every_ms: 900" in spec
    body = src[src.index("function interiorsOnStop("):src.index("function interiorsOnStopReport(")]
    assert "!still && !driving" in body and "ahead(entry)" in body and "built_walking" in body


def test_rooms_are_drawn_from_the_pavement() -> None:
    src = (MODULES / "23-pins-1-2-and-3.js").read_text()
    assert "const INTERIOR_DRAW_M = 40;" in src


def test_the_city_can_ask_for_a_shops_fitted_interior() -> None:
    # Asked of the world that holds the building: this page's own, or the region attached to it
    # (in City mode the Marina, where no shop showed its stored interior while only this page's
    # world was asked).
    src = (MODULES / "30-the-living-city.js").read_text()
    hook = src[src.index("showFittedShop: id =>"):][:160]
    assert "const g = cityShopGuest(id); return g ? g.api.cityShop.show(id) : kbShowFittedShop(id);" in hook
    guest = src[src.index("function cityShopGuest(id)"):][:500]
    assert "g.api.cityShop.has(id)" in guest and "!hostWorldActive" in guest
    world = (MODULES / "29-one-world-a-region-built.js").read_text()
    shown = world[world.index("function kbShowFittedShop(id)"):][:260]
    assert "if (!entry.interior && entryRoomsPossible(entry)) buildInterior(entry);" in shown
    assert "generatedInteriorRef" in world[world.index("function kbFittedShopEntry(id)"):][:330]
    assert "show: kbShowFittedShop, backdrop: kbShopBackdrop, doors: kbShopDoors, windows: kbShopWindows, enter: kbEnterFittedShop," in world
    # A door or a window of the attached region is handed back in this page's metres.
    assert "{ ...w, x: g.ox + w.x * g.sx, z: g.oz + w.z }" in src and "placeWalkerAtDoor({ x: g.ox + done.at.x * g.sx" in src
