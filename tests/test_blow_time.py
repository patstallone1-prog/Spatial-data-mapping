"""The player is never locked out of a fight, and nobody waits for the end of a swing (docs/199-fight.md): KerbsideBlowTime.h, as
it stands, compiled and tried on every blow and every answer of the library (not in the repo: KERBSIDE_MOVES; else on made-up ones)."""

from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public"
MOVES = Path(os.environ.get("KERBSIDE_MOVES", "/Volumes/HP P700 1/Kerbside/moves-0101/moves.bin"))
CXX = shutil.which("clang++") or shutil.which("g++")
MAIN = """
#include <cstdio>
#include "KerbsideBlowTime.h"
using B = FKerbsideBlowTime;
int main() { float h, p, s, in, since; int k; while (scanf("%f %f %f %d %f %f", &h, &p, &s, &k, &in, &since) == 6) {
  const B t = B::Of(h, p, s, k != 0), a = B::Air(h, k != 0);
  printf("%f %f %f %f %f %f %f %f %f %f\\n", t.Begins, t.Lands, t.There, t.Free, t.OtherBegins, t.OtherIn, t.Rate, a.Free, B::At(0.f, t.Lands - t.Begins, t.Rate, h), B::At(in, since, t.Rate, h)); } }
"""
STEPS = (0.04, 0.12, 0.2, 0.3)


def blows():
    """(id, seconds, hit, early, pair at, kick)"""
    if not MOVES.exists():
        return [("Jab", 0.67, 0.27, 0.25, a, False) for a in (-0.2, 0.0, 0.25)] + [("Kick", 1.3, 0.73, 0.25, 0.7, True)]
    b = MOVES.read_bytes()
    head = json.loads(b[16 : 16 + struct.unpack("<I", b[8:12])[0]])
    of = {m["id"]: m for m in head["moves"] if m["group"] == "blow"}
    return [(p["a"], m["seconds"], m["hit"]["t"], m.get("early", 0), p["b_at"], m["hit"]["limb"].endswith("Foot")) for p in head["pairs"] if (m := of.get(p["a"])) and p["end"] != "cuff"]


@pytest.fixture(scope="module")
def times(tmp_path_factory):
    if not CXX:
        pytest.skip("no C++ compiler")
    at = tmp_path_factory.mktemp("blow")
    (at / "main.cpp").write_text(MAIN)
    subprocess.run([CXX, "-std=c++17", f"-I{PUBLIC}", str(at / "main.cpp"), "-o", str(at / "main")], check=True)
    asked = [(b, s) for b in blows() for s in STEPS]
    said = subprocess.run([str(at / "main")], input="\n".join(f"{b[2]} {b[4]} {s} {int(b[5])} 0.1 0.2" for b, s in asked), capture_output=True, text=True, check=True).stdout
    keys = ("begins", "lands", "there", "free", "other", "other_in", "rate", "air_free", "hit_at", "later")
    return [(b, s, dict(zip(keys, map(float, line.split()), strict=True))) for (b, s), line in zip(asked, said.splitlines(), strict=True)]


def test_the_keys_are_back_within_half_a_second_of_the_press(times):
    for (name, _sec, _hit, _early, _at, kick), step, t in times:
        # (The swing begins as the key goes down, or a tenth of a second into the longest steps; a kick after all but its last step.)
        assert t["begins"] <= (0.13 if not kick else max(0.021, step)), name
        assert t["free"] - t["lands"] < 0.18, name
        assert t["free"] <= (0.46 if not kick else 0.88), (name, step, t["free"])
        if step <= 0.12:
            assert t["free"] <= (0.46 if not kick else 0.7), (name, step, t["free"])


def test_a_fist_at_the_air_takes_no_keys(times):
    assert all(t["air_free"] == 0 for b, _s, t in times if not b[5])


def test_the_feet_are_there_before_it_lands_and_both_meet_then(times):
    for (name, _sec, hit, _early, at, _kick), _step, t in times:
        assert t["there"] <= t["lands"] - 0.059, name
        assert t["hit_at"] == pytest.approx(hit, abs=1e-3), name            # (the blow is at its landing when it lands)
        # The other's own move is as far on then as it was in the pair.
        assert t["lands"] - t["other"] + t["other_in"] == pytest.approx(hit - at, abs=1e-3), name
        assert t["other"] >= 0 and t["other_in"] >= 0


def test_the_other_answers_while_you_are_still_at_it(times):
    for (name, sec, _hit, early, _at, _kick), step, t in times:
        # As it was: the steps, the whole move but its last quarter of a second, and its fade; and nobody came back at you before that.
        was = step + sec - early + 0.16
        assert t["other"] <= t["lands"] + 0.04, name
        assert t["free"] < was - 0.1 or was < 0.66, (name, t["free"], was)


