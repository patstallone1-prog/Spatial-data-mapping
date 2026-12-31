"""How still somebody stands, from a tour's log (docs/202-ground.md has -KerbsideFeet).

    python tools/unreal/shiver.py <Kerbside.log>

One line a stop: head, chest and hands in the body's own space, how far they go in a frame (mm, mean and most) and how often a
second they turn back on themselves. Standing, 31 December 2026: before 1.2-5.2 mm and 11-18 times; since then .1-.6 mm and under 1.
"""
import re
import sys

import numpy as np

LINE = re.compile(r"Kerbside body (\S+) ([\d.]+):(.*) gait ([\d.]+)")
PART = re.compile(r"(\w+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+),")


def read(text: str) -> dict:
    stops: dict = {}
    for name, dt, parts, gait in LINE.findall(text):
        stop = stops.setdefault(name, {"dt": [], "gait": [], "at": {}})
        stop["dt"].append(float(dt)); stop["gait"].append(float(gait))
        for part, *p in PART.findall(parts):
            stop["at"].setdefault(part, []).append([float(v) for v in p])
    return stops


def tell(points, dt) -> tuple[float, float, float]:
    by = np.diff(np.asarray(points), axis=0)
    far = np.linalg.norm(by, axis=1) * 10
    back = ((by[1:] * by[:-1]).sum(1) < 0).sum() / max(1e-6, sum(dt[1:]))
    return float(far.mean()), float(far.max()), float(back)


if __name__ == "__main__":
    for name, stop in read(open(sys.argv[1], errors="replace").read()).items():
        if len(stop["dt"]) < 5:
            continue
        said = "; ".join("%s %.2f/%.2f mm, back %.1f/s" % (part, *tell(at, stop["dt"])) for part, at in stop["at"].items())
        print(f"{name}: {len(stop['dt'])} frames, legs at {np.mean(stop['gait']):.0f} cm/s: {said}")
