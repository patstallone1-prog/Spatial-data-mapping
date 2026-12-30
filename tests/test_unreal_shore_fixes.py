"""tools/unreal/shore_fixes.py: which meshes are decks, and where a tree out of the bay goes."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
from over_water import SHORE, Grid  # noqa: E402
from shore_fixes import BANK_M, Bank, deck, dips  # noqa: E402


def test_decks_are_told_by_name():
    assert deck("pier") == 42 and deck("walk_-5_-10") == 50 and deck("walk_underlay_-6_-10") == 34 and deck("plaza_-6_-10") == 46
    assert deck("terrain_-5_-10") is None and deck("walkway_sign") is None
    row = {"mesh": "pier", "instances": 0, "low": -0.13, "wet": 1.0}
    assert dips(row) and not dips({**row, "low": 0.52}) and not dips({**row, "mesh": "beach"}) and not dips({**row, "wet": 0.1})


def test_the_two_trees_seen_in_the_bay_find_a_bank():
    bank = Bank(ROOT)
    for x, z in ((-1098.0, -917.6), (-2231.6, -893.7)):
        assert bank.at(x, z) == 1
        p, q = bank.near(x, z)
        assert bank.at(p, q) == 0 and 0.4 <= bank.height(p, q) < 8 and BANK_M <= ((p - x) ** 2 + (q - z) ** 2) ** 0.5 <= 40


def test_the_grid_knows_the_bay_from_the_marina():
    grid = Grid(ROOT)
    assert grid.at(-1500, -1200) == 1 and grid.at(-1800, -700) in (0, 2) and grid.at(9e5, 0) is None
    assert grid.wet(-1600, -1300, -1400, -1150) == 1.0 and SHORE[0] < -2231
