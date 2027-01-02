"""What a crash leaves is worked out in the tick of the blow, in Unreal (KerbsideCarCrush.cpp), and by the helper for the books (docs/city/car-crash.mjs).
The same 480 blows, three on top of each other on each car, go to both: every place of every car's line of the drawing has to be the same."""
import json
import shutil
import subprocess
from itertools import pairwise
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
CXX = next((c for c in ("clang++", "g++", "c++") if shutil.which(c)), None)


@pytest.fixture(scope="module")
def crush(tmp_path_factory):
    if not CXX or not shutil.which("node"):
        pytest.skip("no C++ compiler or node here")
    at = tmp_path_factory.mktemp("crush")
    subprocess.run([CXX, "-std=c++20", "-O2", "-I", ROOT / "tests/car_contact/shim", "-I", PLUGIN / "Public", ROOT / "tests/car_crush/crush.cpp", PLUGIN / "Private/KerbsideCarCrush.cpp", "-o", at / "crush"], check=True)
    cases = json.loads(subprocess.run(["node", ROOT / "tests/car_crush/cases.mjs"], check=True, capture_output=True, text=True).stdout)
    return lambda *how: subprocess.run([at / "crush", *how], input="\n".join(cases["lines"]) + "\n", check=True, capture_output=True, text=True).stdout.splitlines(), cases["want"]


def test_both_make_the_same_of_every_crash(crush):
    run, want = crush
    said = run()
    assert len(said) == 2 * len(want) == 320
    worst, bent = 0.0, 0
    for i, pair in enumerate(want):
        for got, line in zip(said[2 * i:2 * i + 2], pair, strict=True):
            if line is None:
                assert not got.strip()
                continue
            have = [float(n) for n in got.split()]
            assert len(have) == len(line) == 288 * 9 * 4
            worst = max(worst, max(abs(a - b) for a, b in zip(have, line, strict=True)))
            bent += any(abs(n) > 0.05 for n in line[:288 * 8 * 4])
    assert worst < 0.0021, worst      # (two millimeters: marks are kept to the millimeter, and a half falls either way)
    assert bent > 200


def test_it_goes_in_bit_by_bit_and_never_back(crush):
    run, _ = crush
    deep = 0
    for line in run("grow"):
        *steps, depth = map(float, line.split())
        assert all(b >= a - 1e-3 for a, b in pairwise(steps)), steps
        if depth > 0.1:
            deep += 1
            assert steps[0] == 0 and 0.1 < steps[3] / steps[-1] < 0.75, steps
    assert deep > 60
