"""Walking on steps (KerbsideStairs.h): up and down flights of every kind this city has, at both paces and any frame rate, every sole
comes down whole on a tread, none goes through a step, no step is stood on twice or passed over, and the body goes up evenly."""
import itertools
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
HEADER = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public"
MAIN = r"""
#include "KerbsideStairs.h"
#include <cstdio>
#include <cstdlib>
#include <vector>
// argv: riser tread steps way(1 up, -1 down) speed fps [seconds after which the pace changes over, walking and running]
int main(int n, char** v)
{
    const float R = atof(v[1]), T = atof(v[2]); const int N = atoi(v[3]); const int Way = atoi(v[4]); float Speed = atof(v[5]); const float Fps = atof(v[6]), Turns = n > 7 ? atof(v[7]) : 0.f;
    const float First = 200.f;
    auto Ground = [&](float X) { int K = X < First ? 0 : 1 + int((X - First) / T); if (K > N) K = N; return Way * R * K; };
    FKerbsideStairs S; float X = 0.f, WasZ = 0.f; bool bWas = false; float For = 0.f, Lag = 0.f, LastX = 0.f; const float Run = Way > 0 ? 150.f : 115.f; if (Speed > 110.f) Speed = Run;
    const auto Line = [&](float At) { return Way * R * ((At - First) / T + .5f); };      // (through the middles of the treads)
    float Through = 0.f, Jerk = 0.f, Off = 0.f, High = 0.f, Reach = 0.f; bool Down[2] = { true, true }; std::vector<int> On; int Frames = 0;
    while (X < First + N * T + 200.f)
    {
        if (Turns > 0.f && (For += 1.f / Fps) > Turns) { For = 0.f; Speed = Speed > 110.f ? 80.f : Run; }
        const bool bRuns = Speed > 110.f;
        FKerbsideStairs::FFlight F; const float By = Speed / Fps, Went = X - LastX; LastX = X;
        if (!FKerbsideStairs::Read([&](float A) { return Ground(X + A); }, S.bOn, F)) { S.Leave(); bWas = false; X += By; continue; }
        S.Step(F, bWas ? Went : 0.f, bRuns); ++Frames;
        if (bWas) { const float J = std::fabs(S.BodyZ - WasZ) - 1.25f * R / T * Went; if (J > Jerk) Jerk = J; }
        WasZ = S.BodyZ;
        if (X > First + T && X < First + (N - 2) * T) Lag = std::fmax(Lag, std::fabs(S.BodyZ - Line(X)));
        for (int I = 0; I < 2; ++I)
        {
            const auto& A = S.Feet[I]; const float At = X + A.At;
            const float Under = std::fmax(Ground(At - 11.f), Ground(At + 11.f)); if (Under - A.Z > Through) Through = Under - A.Z;
            if (std::fabs(A.At) > Reach) Reach = std::fabs(A.At);
            if (A.bDown)
            {
                const float E = std::fabs(A.Z - Ground(At)); if (E > High) High = E;
                const float Edge = std::fabs(Ground(At - 11.f) - Ground(At + 11.f)); if (Edge > 1.f) Off = std::fmax(Off, Edge);
                if (!Down[I] || On.empty()) On.push_back(int(std::lround(Way * A.Z / R)));
            }
            Down[I] = A.bDown;
        }
        bWas = true; X += By;
    }
    printf("%d %.3f %.3f %.3f %.3f %.3f %.3f |", Frames, Through, Jerk, Off, High, Reach, Lag); for (int K : On) printf(" %d", K); printf("\n");
}
"""


@pytest.fixture(scope="module")
def walk(tmp_path_factory):
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx:
        pytest.skip("no C++ compiler")
    d = tmp_path_factory.mktemp("stairs")
    (d / "main.cpp").write_text(MAIN)
    subprocess.run([cxx, "-std=c++17", "-O1", "-Wall", "-Werror", "-I", str(HEADER), str(d / "main.cpp"), "-o", str(d / "walk")], check=True)

    def go(*a):
        out = subprocess.run([str(d / "walk"), *map(str, a)], check=True, capture_output=True, text=True, timeout=20).stdout
        nums, on = out.split("|")
        frames, through, jerk, off, high, reach, lag = map(float, nums.split())
        return {"frames": frames, "through": through, "jerk": jerk, "off": off, "high": high, "reach": reach, "lag": lag, "on": [int(x) for x in on.split()]}
    return go


#: Indoor stairs (new and old), front steps, park stairs: riser and tread, cm.
KINDS = [(17.5, 28), (16.5, 28), (18, 28), (17.3, 27), (19, 25.4), (15, 30), (14, 36), (12, 45), (17, 33)]


@pytest.mark.parametrize("riser,tread", KINDS)
@pytest.mark.parametrize("way", [1, -1])
def test_every_sole_lands_whole_on_a_tread(walk, riser, tread, way):
    for speed, fps, n in itertools.product((80, 150), (30, 60, 120), (3, 9, 16)):
        got, what = walk(riser, tread, n, way, speed, fps), f"{riser}/{tread} x{n} way {way} at {speed} cm/s, {fps} fps"
        assert got["frames"] > 0, what
        assert got["off"] == 0, (what, "a sole over an edge", got)
        assert got["high"] < 0.5, (what, "a sole not on its tread", got)
        assert got["through"] < 1.0, (what, "a sole through a step", got)
        assert got["jerk"] < 0.6, (what, "the body jumps", got)
        assert got["reach"] < 62, (what, "a leg too far out", got)
        assert got["lag"] < 3.0, (what, "the body off its line", got)
        on, most = got["on"], 1 if speed < 110 else 2
        assert on[-1] == n and all(0 <= b - a <= most for a, b in itertools.pairwise(on)), (what, "steps taken", on)
        if speed < 110:
            assert set(range(n + 1)) <= set(on), (what, "a step passed over", on)
            assert all(on.count(k) == 1 for k in range(1, n)), (what, "a step stood on twice", on)


@pytest.mark.parametrize("riser,tread", KINDS)
@pytest.mark.parametrize("way", [1, -1])
def test_from_a_walk_to_a_run_and_back_on_the_steps(walk, riser, tread, way):
    for after, fps in itertools.product((0.4, 0.9, 1.3), (30, 60)):
        got, what = walk(riser, tread, 16, way, 80, fps, after), f"{riser}/{tread} way {way}, changed every {after} s, {fps} fps"
        assert got["off"] == 0 and got["high"] < 0.5 and got["through"] < 1.0 and got["jerk"] < 0.6 and got["reach"] < 62, (what, got)
        assert got["on"][-1] == 16 and all(0 <= b - a <= 2 for a, b in zip(got["on"], got["on"][1:], strict=False)), (what, got["on"])


LIBRARY = Path("/Volumes/HP P700 1/Kerbside/playtest-0102/body-work/moves")


@pytest.mark.skipif(not (LIBRARY / "moves.json").is_file(), reason="the library of moves is not on this machine")
def test_the_strides_are_the_captured_ones():
    import json
    import re
    said = {m["id"]: m for m in json.loads((LIBRARY / "moves.json").read_text())["moves"]}
    text = (HEADER / "KerbsideStairs.h").read_text()
    for name, clip in (("StairsUp", "Climbs"), ("StairsDown", "Goes"), ("StairsLeap", "Leaps")):
        down, up = re.search(clip + r" = \{ \{ ([^}]+) \}, \{ ([^}]+) \}", text).groups()
        want = said[name]["stands"]
        for foot, d, u in zip(("LeftFoot", "RightFoot"), down.split(","), up.split(","), strict=False):
            for got, is_ in ((float(d.strip().rstrip("f")), want[foot][0]), (float(u.strip().rstrip("f")), want[foot][1])):
                assert abs((got - is_ + 0.5) % 1 - 0.5) < 0.07, (name, foot, got, is_)
