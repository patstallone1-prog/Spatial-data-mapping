"""Sitting down on every kind of seat, and a jump's beginning (docs/213-body.md), measured on people of the city in their
clothes: the hips come down on the seat at its own height, the soles stand on the floor, and a foot that stands stays. Needs
the library and the people's own files (neither is in the repo: KERBSIDE_MOVES, KERBSIDE_HUMANS); without them, only that
the game's rule and the measured one are the same."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/moves"))
CODE = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
SEAT = (CODE / "Private/KerbsideSeat.cpp").read_text()
SEAT_H = (CODE / "Public/KerbsideSeat.h").read_text()
JUMP_H = (CODE / "Public/KerbsideJump.h").read_text()
MOVES = Path(os.environ.get("KERBSIDE_MOVES", "/Volumes/HP P700 1/Kerbside/moves-0101/moves.bin"))
HUMANS = Path(os.environ.get("KERBSIDE_HUMANS", ROOT / "build/unreal-humans"))
real = pytest.mark.skipif(not (MOVES.exists() and HUMANS.exists()), reason="the library of moves and the people's files are not here")


def number(text: str, name: str) -> float:
    return float(re.search(rf"\b{name} = ([.\d]+)f?", text).group(1))


def test_the_game_and_the_measure_have_one_rule():
    sit = pytest.importorskip("sit", reason="numpy and scipy")
    for name, want in {"DROP": sit.DROP, "SOLE": sit.SOLE, "TOE": sit.TOE, "PALM": sit.PALM, "HAND_ON": sit.ON, "HAND_OFF": sit.OFF,
                       "RUNG_DOWN0": sit.RUNG["down"][0], "RUNG_DOWN1": sit.RUNG["down"][1], "RUNG_SITS1": sit.RUNG["sits"][1],
                       "RUNG_UPR1": sit.RUNG["upR"][1], "RUNG_UPL0": sit.RUNG["upL"][0], "RUNG_UPL1": sit.RUNG["upL"][1]}.items():
        assert number(SEAT, name) == want, name
    assert (number(SEAT_H, "UnderLeast"), number(SEAT_H, "UnderMost")) == sit.UNDER
    assert (number(SEAT_H, "RungFrom"), number(SEAT_H, "RungLeast")) == (sit.RUNG_FROM, sit.RUNG_LEAST)


def test_every_seat_of_the_city_has_a_height_of_its_own():
    shapes = json.loads((ROOT / "server/live/seat-shapes.json").read_text())
    assert len(shapes) > 30
    assert all(0.2 <= q["at"] <= 0.8 if "at" in q else 0.1 < q["h"] < 1 and 20 <= q["cm"] <= 85 for q in shapes.values())


def test_every_kind_of_seat_has_its_way_down_and_up():
    said = json.loads((ROOT / "server/live/moves.json").read_text())
    assert said
    index = (ROOT / "tools/moves/INDEX.md").read_text()
    for kind in re.findall(r'TEXT\("(Right|Left|Sofa|Bench|Stool|Chair2?)"\)', SEAT):
        for part in ("Down", "Sits", "Up"):
            assert f"`Seat{kind}{part}`" in index
    for move in ("EatStand", "DrinkStand", "SitEat", "SitDrink", "JumpStand", "JumpLeft", "JumpRight"):
        assert f"`{move}`" in index


@real
def test_they_sit_on_the_seat_with_their_feet_on_the_floor():
    import sit
    import touch

    rows = sit.tried(touch.Book(MOVES), HUMANS)
    assert len(rows) > 80
    for r in rows:
        who = f"{r['kind']} at {r['high'] * 100:.0f} cm, {r['who']}"
        assert -0.035 < r["gap"] < 0.03, f"{who}: {r['gap'] * 100:.1f} cm off the seat"
        assert r["under"] > -0.02, f"{who}: {r['under'] * 100:.1f} cm in the floor"
        assert r["slid"] < 0.03, f"{who}: a foot that stands goes {r['slid'] * 100:.1f} cm in a tenth of a second"
        if r["high"] < 0.5:
            assert r["over"] < 0.03, f"{who}: {r['over'] * 100:.1f} cm over the floor"


@real
def test_the_knees_bend_before_a_jump_and_the_feet_stay():
    import numpy as np
    import touch
    from touch import I

    book = touch.Book(MOVES)
    girth = json.loads(touch.GIRTH.read_text())
    who = touch.person(HUMANS, "male_01", girth)
    for name in ("JumpStand", "JumpLeft", "JumpRight"):
        m = book.moves[name]
        off, top, down = m["jump"]
        assert 0.1 < off < top < down < m["seconds"] - 0.2
        knee = lambda t, name=name: max(np.linalg.norm(np.cross(R[I[s + "UpLeg"]] @ [0, 1, 0], R[I[s + "Leg"]] @ [0, 1, 0])) for s in ("Left", "Right") for _, R, _ in [book.at(who, name, t)])  # noqa: E731
        foot = {"JumpStand": ("LeftFoot", "RightFoot"), "JumpLeft": ("LeftFoot",), "JumpRight": ("RightFoot",)}[name]
        hips = [book.at(who, name, t)[0][0, 1] for t in np.linspace(0, off, 9)]
        assert min(hips) < who.stand[0][0, 1] - 0.08, f"{name}: the hips go down first"
        assert knee(off * 0.5) > 0.5, f"{name}: the knees are bent"
        # (Nothing leaves the ground before the push is over.)
        for f in foot:
            y = [book.at(who, name, t)[0][I[f], 1] for t in np.linspace(0.05, off * 0.85, 7)]
            assert max(y) - min(y) < 0.05, f"{name}: {f} stays down"


def test_a_climb_is_fitted_by_the_rule_that_was_measured():
    climb = pytest.importorskip("climb", reason="numpy and scipy")
    fit = (CODE / "Private/KerbsideClimbFit.cpp").read_text()
    for name in ("PALM", "UNDER", "APART", "SOLE", "TOE", "HEEL", "LEG", "KNEE", "CLEAR", "GAP", "FOOT", "FACE", "GRIPS", "SINK", "HANGS", "FOLD", "RAISE", "LIFT", "NEARS", "RUNG", "STEPS", "GOES"):
        assert number(fit, name) == getattr(climb, name), name

    def table(name):
        body = re.search(rf"\b{name}(?:\[\d\])+ = (\{{.*?\}})(?:, [A-Z]|;)", fit).group(1)
        return [float(v) for v in re.findall(r"[.\d]+(?=f)", body)]

    both = lambda d: [*d["Left"], *d["Right"]]  # noqa: E731
    assert table("PASSED") == both(climb.PASSED)
    assert (table("SINKS_VAULT"), table("SINKS_CLIMB")) == ([*climb.SINKS["FenceVault"]], [*climb.SINKS["FenceClimb"]])
    assert (table("CROSS_VAULT"), table("CROSS_STEP")) == (both(climb.CROSS["FenceVault"]), both(climb.CROSS["StepOver"]))
    code, head = (CODE / "Private/KerbsideClimb.cpp").read_text(), (CODE / "Public/KerbsideClimb.h").read_text()
    assert (number(code, "KneeOff"), number(code, "BackOff"), number(code, "ReachS"), number(code, "PerMetreS")) == (climb.KNEE_OFF, climb.BACK, climb.REACH_S, climb.PER_M)
    assert tuple(number(head, n) for n in ("StepCm", "VaultCm", "DropCm", "HangCm")) == (climb.STEP, climb.VAULT, climb.DROP, climb.HANG)


@real
@pytest.mark.parametrize("low", [0.0, 40.0])
def test_hands_are_on_the_rail_and_legs_just_over_it_at_every_height(low):
    import climb
    import touch

    for r in climb.tried(touch.Book(MOVES), HUMANS, rises=range(32, 263, 10), low=low):
        who = f"{r['rise']} cm, {r['who']}"
        if r["rise"] > climb.STEP:
            assert -0.025 < r["in"] and r["hand"] < 0.01, f"{who}: a palm {r['hand'] * 100:.1f} cm off the rail"
        assert r["deep"] > -0.03, f"{who}: a leg {-r['deep'] * 100:.1f} cm in the rail"
        assert r["through"] < 0.02, f"{who}: a leg {r['through'] * 100:.1f} cm through the fence"
        assert r["hands through"] < 0.03, f"{who}: a hand {r['hands through'] * 100:.1f} cm through the fence"
        assert r["least"] < 0.13 and r["most"] < 0.19, f"{who}: the legs go {r['most'] * 100:.1f} cm over it"
