"""The numbers the map's start is moved by (tools/unreal/move_start.py)."""

import pytest
from move_start import asked


def test_four_numbers_and_no_others():
    assert asked("-169155 -67657 350 120.5") == (-169155.0, -67657.0, 350.0, 120.5)
    for wrong in ("1 2 3", "1 2 3 4 5", "1 2 nan 4", "9e6 0 0 0", "0 0 50000 0"):
        with pytest.raises(ValueError):
            asked(wrong)
