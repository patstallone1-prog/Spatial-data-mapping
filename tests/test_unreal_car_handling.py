"""How every car of the table steers, grips and slides: the game's own law (unreal/.../KerbsideCarHandling.cpp), built without the engine.

What the owner asked for on 2 January 2027: sharper turns at speed, and a car that loses its hold and drifts like a real one. Each car keeps
its own ways: front wheels that pull run wide, back wheels that push come round on the gas, a truck does neither quickly."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
HERE = ROOT / "tests/car_handling"
CXX = next((c for c in ("clang++", "g++", "c++") if shutil.which(c)), None)
#: What each held in a bend up to 1.4.0 (m/s2): the "old" law is driven with these.
WAS = {"economy.cuore": 4.9, "sedan.sonata": 5.4, "economy.civic": 6.3, "compact_ev.sonata": 5.6, "compact_ev.civic": 6.6, "sedan.civic": 7.3, "suv.jeep": 5.0, "suv.glk": 5.9,
       "pickup.frontier": 4.5, "delivery_van.promaster": 4.2, "box_truck.truck": 3.6, "sports.porsche": 8.7, "taxi.sonata": 5.2, "patrol.sonata": 6.9, "ambulance.e450": 3.9, "tow_truck.frontier": 4.1, "bus.bus": 3.3}


@pytest.fixture(scope="module")
def drive(tmp_path_factory):
    if not CXX or not shutil.which("node"):
        pytest.skip("no C++ compiler or node here")
    at = tmp_path_factory.mktemp("handling")
    subprocess.run([CXX, "-std=c++20", "-O2", "-I", ROOT / "tests/car_contact/shim", "-I", PLUGIN / "Public", HERE / "drive.cpp", PLUGIN / "Private/KerbsideCarHandling.cpp", "-o", at / "drive"], check=True)
    rows = subprocess.run(["node", HERE / "rows.mjs"], check=True, capture_output=True, text=True).stdout

    def run(what, old=False):
        given = rows
        if old:
            lines = [line.split() for line in rows.splitlines()]
            given = "\n".join(" ".join([*w[:5], str(WAS[w[0]]), *w[6:]]) for w in lines)
        said = subprocess.run([at / "drive", what, *(["old"] if old else [])], input=given, check=True, capture_output=True, text=True).stdout
        return [(w[0], *map(float, w[1:])) for w in (line.split() for line in said.splitlines())]
    run.ids = [line.split()[0] for line in rows.splitlines()]
    return run


def test_a_quarter_turn_at_speed_is_far_sharper_than_it_was(drive):
    now, was = ({(r[0], r[1]): r for r in drive("corner", old) if r[2] == 60} for old in (False, True))
    assert len(now) == len(was) == 4 * len(WAS)
    for key, r in now.items():
        if key[1] > 15:
            assert r[3] < was[key][3] * (0.84 if key[0] == "bus.bus" else 0.73), (key, r[3], was[key][3])      # (seconds to a quarter turn)
            assert r[5] < was[key][5] * (0.9 if key[0] in ("bus.bus", "box_truck.truck", "ambulance.e450") else 0.8), (key, r[5], was[key][5])      # (the radius it went round by, m)
    # Round an ordinary corner of the city at 25 mph, by the key alone: from one street's lane into the other's.
    wide = ("bus.bus", "box_truck.truck", "ambulance.e450", "tow_truck.frontier", "delivery_van.promaster", "pickup.frontier")
    assert all(r[5] < (20 if who in wide else 12.5) for (who, mph), r in now.items() if mph == 25)


def test_the_same_at_any_frame_rate(drive):
    by = {(r[0], r[1], r[2]): r for r in drive("corner")}
    for (who, mph, fps), r in by.items():
        sixty = by[who, mph, 60]
        assert abs(r[3] - sixty[3]) <= 0.11 and abs(r[5] - sixty[5]) < 0.06 * sixty[5] and abs(r[7] - sixty[7]) < 1.5, (who, mph, fps)
    hand = {(r[0], r[1]): r for r in drive("hand")}
    for (who, _), r in hand.items():
        assert abs(r[2] - hand[who, 60][2]) < 8, (who, r)


def test_by_the_wheel_alone_it_holds(drive):
    """No spin for turning a corner: the back wheels are never more than a few degrees out of their way, and a touch of the key is a touch."""
    assert max(r[7] for r in drive("corner")) < 9
    for who, _, turned, turns in drive("tap"):
        assert 0.15 < turned < 2.6 and turns < 0.01, who


def test_it_slides_and_is_caught(drive):
    """The hand brake in a bend at 40 mph lets the back go; steered against it, it is straight again in a second and a half."""
    for who, fps, most, against, *_ in drive("hand"):
        if fps == 60:
            assert most > (8 if who == "bus.bus" else 35), (who, most)
            # (What works for its living swings further and is slower to catch.)
            assert against < (50 if who in ("pickup.frontier", "tow_truck.frontier") else 10), (who, against)


def test_what_stands_stands(drive):
    """With the wheel over it neither turns nor creeps; braked to a stand it waits there before it backs; and the hand brake has a car well round in .8 s."""
    for who, turned, went, creeps, round_ in drive("still"):
        assert turned == went == creeps == 0, (who, turned, went, creeps)
        assert round_ > (40 if who in WAS and who.split(".")[1] in ("civic", "sonata", "porsche", "glk", "jeep", "cuore") else 8), (who, round_)


def test_each_by_what_it_is(drive):
    """Full gas and full wheel for three seconds: front wheels that pull do not let the back go; back wheels that push do, a strong car's far out, and it does not spin."""
    gas = {r[0]: r for r in drive("power")}
    for front in ("sedan.sonata", "economy.civic", "sedan.civic", "economy.cuore", "delivery_van.promaster"):
        assert gas[front][1] < 6
    for back in ("sports.porsche", "patrol.sonata", "pickup.frontier", "compact_ev.sonata"):
        assert 12 < gas[back][1] < 55, (back, gas[back][1])
    for who, r in gas.items():
        assert r[2] < 6, (who, "off the gas it holds")
        assert r[5] < 30, (who, "braked hard into a bend its back comes out, and no further than can be caught")
    assert gas["suv.jeep"][5] > 10 > gas["compact_ev.sonata"][5]      # (high and short; low and long)
    corner = {(r[0], r[1]): r for r in drive("corner") if r[2] == 60}
    assert min(WAS, key=lambda who: corner[who, 55][3]) == "sports.porsche" and max(WAS, key=lambda who: corner[who, 55][3]) == "bus.bus"


def test_round_cones_faster_than_it_was(drive):
    now, was = ({(r[0], r[1]): r[2] for r in drive("slalom", old)} for old in (False, True))
    assert all(now[k] > was[k] for k in now), {k: (now[k], was[k]) for k in now if now[k] <= was[k]}


def test_pedals(drive):
    top = dict(line for line in ((w[0], float(w[1])) for w in (x.split() for x in subprocess.run(["node", HERE / "rows.mjs"], capture_output=True, text=True, check=True).stdout.splitlines())))
    for who, _, sixty, brake, hand, held, backs in drive("stand"):
        assert top[who] * 2.2369 - 0.7 < sixty <= top[who] * 2.2369 + 0.1, who
        assert held < brake < hand < 45, who      # (the hand brake is no brake to stop by)
        assert -9.5 < backs < -3, who
