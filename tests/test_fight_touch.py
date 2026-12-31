"""A blow touches (docs/199-fight.md): every pair of captured moves on small, tall, heavy, thin and thickly dressed people of
the city, measured on their skin and clothes: never more than 6 cm off as it lands, never deeper than 4 cm in. Needs the
library and the people's own files (neither is in the repo: KERBSIDE_MOVES, KERBSIDE_HUMANS); without them, only that the
game's rule and the measured one are the same."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/moves"))
CPP = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideMoves.cpp").read_text()
HEAD = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideMoves.h").read_text()
MOVES = Path(os.environ.get("KERBSIDE_MOVES", "/Volumes/HP P700 1/Kerbside/moves-1230/moves.bin"))
HUMANS = Path(os.environ.get("KERBSIDE_HUMANS", ROOT / "build/unreal-humans"))


def test_how_thick_people_are_is_measured_for_every_outfit():
    said = json.loads((ROOT / "tools/moves/girth.json").read_text())
    assert len(said["people"]) >= 100 and len(said["cast"]) == 5
    assert all(len(v) == len(said["at"]) and all(0.02 < x < 0.4 for x in v) for v in said["people"].values())
    # (In the game's own order.)
    spots = re.search(r"enum ESpot : int32 \{ ([^}]+), Num \}", HEAD).group(1)
    assert [s.strip().lower() for s in spots.split(",")] == [s.lower() for s in said["at"]]


def test_the_game_and_the_measure_have_one_rule():
    touch = pytest.importorskip("touch", reason="numpy and scipy")
    assert float(re.search(r"MissMostM = ([.\d]+)f", HEAD).group(1)) == touch.MOST_MISS
    assert float(re.search(r"ReachMostM = ([.\d]+)f", CPP).group(1)) == 0.5
    assert float(re.search(r"Lift > ([.\d]+)f\)", CPP).group(1)) == touch.MOST_LIFT
    assert float(re.search(r"OnBody\(B\.Stand, B\.Girth, Was, 1\.0, ([.\d]+)\)", CPP).group(1)) == touch.SHORT
    # Where on a body each blow goes: the joint, inside it, and the way out.
    rows = re.findall(r"\{ M::(\w+), FVector\(([^)]+)\), FVector\(([^)]+)\) \}", CPP)
    assert len(rows) == len(touch.SPOT)
    for (joint, at, way), (name, want) in zip(rows, touch.SPOT.items()):
        assert joint == want[0] and [float(v) for v in at.split(",")] == list(want[1]) and [float(v) for v in way.split(",")] == list(want[2]), name


@pytest.mark.skipif(not (MOVES.exists() and HUMANS.exists()), reason="the library of moves and the people's files are not here")
def test_every_blow_touches_and_none_goes_in():
    import touch

    rows, left, left_for = touch.tried(touch.Book(MOVES), HUMANS)
    landed = [r for r in rows if r[2]["end"] != "dodge"]
    assert len(landed) > 3000
    far = [(round(r[0], 3), r[2]["a"], r[2]["b"], r[3], r[4]) for r in landed if r[0] > 0.06 or r[0] < -0.04]
    assert not far, far[:10]
    # A slipped one grazes at most.
    assert min(r[0] for r in rows if r[2]["end"] == "dodge") > -0.03
    # And whoever meets whom, there is a choice of blows for every way it can end.
    for who, ends in left_for.items():
        assert all(len(ends.get(e, ())) >= 5 for e in ("hit", "hard", "fall", "behind", "block", "dodge")), (who, ends)
