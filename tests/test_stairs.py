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
// argv: riser tread steps way(1 up, -1 down) speed fps
int main(int, char** v)
{
    const float R = atof(v[1]), T = atof(v[2]); const int N = atoi(v[3]); const int Way = atoi(v[4]); const float Speed = atof(v[5]), Fps = atof(v[6]);
    const float First = 200.f;
    auto Ground = [&](float X) { int K = X < First ? 0 : 1 + int((X - First) / T); if (K > N) K = N; return Way * R * K; };
    FKerbsideStairs S; float X = 0.f, WasZ = 0.f; bool bWas = false; const bool bRuns = Speed > 110.f;
    float Through = 0.f, Jerk = 0.f, Off = 0.f, High = 0.f, Reach = 0.f; bool Down[2] = { true, true }; std::vector<int> On; int Frames = 0;
    while (X < First + N * T + 200.f)
    {
        float G[FKerbsideStairs::Num]; for (int I = 0; I < FKerbsideStairs::Num; ++I) G[I] = Ground(X + FKerbsideStairs::OffsetOf(I));
        FKerbsideStairs::FFlight F; const float By = Speed / Fps;
        if (!FKerbsideStairs::Read(G, S.bOn, F)) { S.Leave(); bWas = false; X += By; continue; }
        S.Step(F, bWas ? By : 0.f, bRuns); ++Frames;
        if (bWas) { const float J = std::fabs(S.BodyZ - WasZ) - 1.25f * R / T * By; if (J > Jerk) Jerk = J; }
        WasZ = S.BodyZ;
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
    printf("%d %.3f %.3f %.3f %.3f %.3f |", Frames, Through, Jerk, Off, High, Reach); for (int K : On) printf(" %d", K); printf("\n");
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
        frames, through, jerk, off, high, reach = map(float, nums.split())
        return {"frames": frames, "through": through, "jerk": jerk, "off": off, "high": high, "reach": reach, "on": [int(x) for x in on.split()]}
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
        assert got["reach"] < 75, (what, "a leg too far out", got)
        on, most = got["on"], 1 if speed < 110 else 2
        assert on[-1] == n and all(0 <= b - a <= most for a, b in zip(on, on[1:])), (what, "steps taken", on)
        if speed < 110:
            assert set(range(n + 1)) <= set(on), (what, "a step passed over", on)
            assert all(on.count(k) == 1 for k in range(1, n)), (what, "a step stood on twice", on)
