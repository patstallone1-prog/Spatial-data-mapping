"""The homes' inputs with the windows, floors and heights of the houses as they are drawn.

    python tools/interiors/home_inputs.py inputs.json windows.json out.json

``windows.json`` comes from the page itself (home_windows.mjs). A house's floor in the Unreal city is the one it was last exported with
(tools/unreal/house-floors.json): heights are counted from that one.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FLAT = 0.25  # m: a house may be taller than its plan's storeys by this before they are made higher


def drawn(home: dict, seen: dict, floor: float) -> dict:
    """``home`` with its envelope as the page draws it; ``floor``: what it stands on, in the page's height."""
    e = json.loads(json.dumps(home["envelope"]))
    old = {}
    for w in e["windows"]:
        old.setdefault(w["edge"], w)
    edges = {x["edge"]: x for x in seen["edges"]}
    like = {"designed": True, "confidence": 0.25, "measured": False, "freshness": None, "corroboration_count": 0}
    windows = []
    for n, edge in edges.items():
        wall = old.get(n) or _wall(e, n)
        if not wall:
            continue
        for i, o in enumerate(edge["windows"]):
            windows.append({**like, **{k: o[k] for k in ("u", "w", "h", "kind", "grade") if k in o}, "v": o["v"] - floor, "id": f"{home['id']}:window:{n}:{i}", "edge": n,
                            "a": wall["a"], "b": wall["b"], "normal": wall["normal"]})
    shift = e["floor_y_m"] - floor
    e["windows"] = windows
    e["garages"] = [{**g, "v": g["v"] + shift} for g in e.get("garages", [])]
    e["balconies"] = [{**b, "elevation_m": b["elevation_m"] + shift} for b in e.get("balconies", [])]
    count = max(1, seen["storeys"])
    e["storeys"] = [{"height_m": (seen["top"] - floor) / count} for _ in range(count)]
    e["floor_y_m"], e["shell_base_y_m"], e["shell_top_y_m"] = floor, seen["base"], seen["top"]
    return {**home, "envelope": e, "height_m": round(seen["top"] - seen["base"], 3)}


def _wall(e: dict, n: int) -> dict | None:
    ring = e["footprint"]["coordinates"][0]
    if n + 1 >= len(ring):
        return None
    a, b = ring[n], ring[n + 1]
    length = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
    if length < 0.01:
        return None
    area = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(ring, ring[1:], strict=False))
    s = 1 if area > 0 else -1
    return {"a": a, "b": b, "normal": [s * (b[1] - a[1]) / length, -s * (b[0] - a[0]) / length]}


def main() -> None:
    homes, seen = (json.loads(Path(p).read_text()) for p in sys.argv[1:3])
    floors, out, missing = json.loads((ROOT / "tools/unreal/house-floors.json").read_text())["floors"], {}, []
    for i, home in homes.items():
        s = seen["homes"].get(i)
        if not home.get("envelope") or not s or "failed" in s or i not in floors:
            missing.append(i) if home.get("envelope") else None
            out[i] = home
            continue
        out[i] = drawn(home, s, floors[i])
    Path(sys.argv[3]).write_text(json.dumps(out))
    print(f"{len(out) - len(missing)} homes, {len(missing)} without an answer: {missing[:8]}")


if __name__ == "__main__":
    main()
