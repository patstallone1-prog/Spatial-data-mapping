"""Cars do not go into each other: the game's own law (unreal/.../KerbsideCarContact.cpp), built without the engine and driven tick by tick.

Every kind of car you can hit (parked, standing in traffic, driving, one you left), from the front, behind, the side and over a corner, and one
that runs into you; at 15, 30 and 60 mph; at 20, 30 and 60 frames a second; light, middling and heavy either way; your foot down all along."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
HERE = ROOT / "tests/car_contact"
CXX = next((c for c in ("clang++", "g++", "c++") if shutil.which(c)), None)
LET = float(re.search(r"Let = ([\d.]+)", (PLUGIN / "Public/KerbsideCarContact.h").read_text()).group(1))


@pytest.fixture(scope="module")
def drive(tmp_path_factory):
    if not CXX:
        pytest.skip("no C++ compiler here")
    at = tmp_path_factory.mktemp("contact")
    text = (PLUGIN / "Private/KerbsidePlay.cpp").read_text()
    (at / "pedals.inc").write_text(re.search(r"^void AKerbsideCar::Pedals\(.*?^}$", text, re.S | re.M).group(0))
    subprocess.run([CXX, "-std=c++20", "-O2", "-I", HERE / "shim", "-I", PLUGIN / "Public", "-I", at, HERE / "drive.cpp", PLUGIN / "Private/KerbsideCarContact.cpp", "-o", at / "drive"], check=True)

    def run(law):
        rows, said = [], subprocess.run([at / "drive", law], check=True, capture_output=True, text=True).stdout.splitlines()
        if law == "wedged":
            return [float(n) for n in said[0].split()[1:]]
        for line in said:
            kind, way, *n = line.split()
            rows.append({"kind": kind, "way": way, **dict(zip(("mph", "fps", "mine", "theirs", "deep", "through", "shoved", "fast", "met"), map(float, n), strict=True))})
        return rows
    return run


def test_never_into_each_other_whatever_is_hit_and_how(drive):
    rows = drive("now")
    assert len(rows) == (4 * 4 + 1) * 81
    assert all(r["met"] for r in rows), [r for r in rows if not r["met"]][:3]
    worst = max(rows, key=lambda r: r["deep"])
    assert worst["deep"] <= LET + 0.1, (worst, sum(r["deep"] > LET + 0.1 for r in rows))
    # Nothing flies off: in the third of a second after, neither goes faster than the faster of them came (but for what the pedal adds).
    fast = max(rows, key=lambda r: r["fast"])
    assert fast["fast"] <= 120, fast


def test_the_heavier_shoves_the_lighter_further(drive):
    rows = {(r["kind"], r["way"], r["mph"], r["fps"], r["mine"], r["theirs"]): r["shoved"] for r in drive("now")}
    for kind in ("parked", "standing", "left"):
        for way in ("rear", "side"):
            for mph in (30, 60):
                light, same, heavy = (rows[kind, way, mph, 60, mine, 1500] for mine in (1100, 1500, 2900))
                assert light < same < heavy, (kind, way, mph, light, same, heavy)
                assert rows[kind, way, mph, 60, 1500, 1000] > rows[kind, way, mph, 60, 1500, 2600] > 0


def test_parked_with_no_room_the_others_make_it(drive):
    first, deepest, far = drive("wedged")
    assert first <= LET and deepest <= LET + 0.1 and far < 20


def test_this_is_the_fault_it_mends(drive):
    """The law of 1 January 2027, and that of 1.3.0, put through the same: this is what the first test is there to see."""
    before = drive("before")
    for kind in ("parked", "standing", "left"):
        assert any(r["through"] for r in before if r["kind"] == kind), kind
    old = drive("1.3.0")
    assert not any(r["through"] for r in old if r["kind"] == "parked")
    assert any(r["through"] for r in old if r["kind"] == "moving")
