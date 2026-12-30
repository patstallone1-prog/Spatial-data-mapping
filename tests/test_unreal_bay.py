"""The bay in Unreal (tools/unreal/water_setup.py BAY): over the shore, past the far sheet's hole, its island on dry land."""
import re
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _setup(monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", types.ModuleType("unreal"))
    monkeypatch.syspath_prepend(str(ROOT / "tools/unreal"))
    sys.modules.pop("water_setup", None)
    import water_setup
    return water_setup


def test_the_bay_reaches_past_the_far_sheets_hole(monkeypatch):
    bay = _setup(monkeypatch).BAY
    said = re.search(r"BAY_TILES = \{ x: \[(-?\d+), (-?\d+)\], z: \[(-?\d+), (-?\d+)\] \}", (ROOT / "tools/unreal/far_city.mjs").read_text())
    x, z = [int(v) for v in said.groups()[:2]], [int(v) for v in said.groups()[2:]]
    assert bay[0] < x[0] * 250 and bay[2] > (x[1] + 1) * 250
    assert bay[1] < z[0] * 250 and bay[3] > (z[1] + 1) * 250


def test_the_island_is_inside_and_the_marinas_water_is_not(monkeypatch):
    w = _setup(monkeypatch)
    ix, iz, size = w.ISLAND
    assert w.in_bay(ix - size, iz - size) and w.in_bay(ix + size, iz + size)
    water = w.Water.__new__(w.Water)
    water.data = {"sea_y": -0.022}
    aquatic = {"surface_y": -0.02, "outline": [[-908, -1250], [-750, -1250], [-750, -1120]]}
    pond = {"surface_y": 3.1, "outline": [[-908, -1250], [-750, -1250], [-750, -1120]]}
    assert water.is_bay(aquatic) and not water.is_bay(pond)
    assert not (abs(ix + 829) < 100 and abs(iz + 1185) < 100)


def test_only_the_shores_ground_goes_down(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools/unreal"))
    from seabed_setup import shore_piece
    assert shore_piece("terrain_-8_-10") and shore_piece("terrain_1_-7")
    assert not shore_piece("terrain_-8_-6") and not shore_piece("terrain_-8_2") and not shore_piece("terrain")


def test_the_bay_is_drawn_by_the_zone_laid_for_it(monkeypatch):
    """A bay tied to another zone (the one just taken up) is never drawn: the script must not call that done."""
    import pytest
    w = _setup(monkeypatch)
    said = {"zone": None, "takes": True, "covers": True}

    class Lib:
        spread_bay = staticmethod(lambda actor, size: said["zone"] is not None and said["covers"])

        @staticmethod
        def draw_in(actor, zone):
            said["zone"] = zone
            return said["takes"]

    w.unreal.WaterBodyOcean, w.unreal.KerbsideWaterWaves, w.unreal.Vector2D = object, Lib, lambda x, y: (x, y)
    monkeypatch.setattr(w, "_body", lambda *a: "bay")
    monkeypatch.setattr(w.Water, "_chop", lambda self, actor: True)
    monkeypatch.setattr(w.Water, "_look", lambda self, actor: None)
    water = w.Water.__new__(w.Water)
    water.counts = {"oceans": 0}
    assert water.lay_bay(None, -0.022, "the new zone") == "bay" and said["zone"] == "the new zone"
    said["takes"] = False
    with pytest.raises(RuntimeError, match="not drawn by the zone"):
        water.lay_bay(None, -0.022, "the new zone")
    said.update(takes=True, covers=False)
    with pytest.raises(RuntimeError, match="does not lie over"):
        water.lay_bay(None, -0.022, "the new zone")


def test_the_bay_lies_calm(monkeypatch):
    """The owner found 9 cm waves "very choppy" (29 December 2026): low, long and gentle, whatever else changes."""
    w = _setup(monkeypatch)
    c = w.CHOP
    assert c["max_amplitude"] <= 4 and c["min_wavelength"] >= 250 and c["max_wavelength"] >= 1500
    assert max(c["small_wave_steepness"], c["large_wave_steepness"]) <= 0.2
    assert all(w.BAY_LOOK[k] <= 0.15 for k in w.BAY_LOOK if "Normal Strength" in k)
