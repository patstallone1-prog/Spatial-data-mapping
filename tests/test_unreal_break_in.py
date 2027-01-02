"""What is seen of the break-in bar is what it is judged by: the game's law (unreal/.../KerbsideBreakInBar.h), built without the engine, and the
helper's (docs/city/break-in.mjs corrected), put to the same tries."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CXX = next((c for c in ("clang++", "g++", "c++") if shutil.which(c)), None)


def test_the_game_and_the_helper_correct_a_hand_the_same_way(tmp_path):
    if not CXX or not shutil.which("node"):
        pytest.skip("no C++ compiler or node here")
    bar = tmp_path / "bar"
    subprocess.run([CXX, "-std=c++20", "-I", ROOT / "tests/car_contact/shim", "-I", ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public", ROOT / "tests/break_in/bar.cpp", "-o", bar], check=True)
    cases = json.loads(subprocess.run(["node", ROOT / "tests/break_in/cases.mjs"], check=True, capture_output=True, text=True).stdout)
    said = subprocess.run([bar], input="\n".join(cases["lines"]), check=True, capture_output=True, text=True).stdout.splitlines()
    assert len(said) == len(cases["want"]) == 600
    for got, want in zip(said, cases["want"], strict=True):
        assert [float(n) for n in got.split()] == pytest.approx(want, abs=1e-7)
