"""The way the body itself went in the captured climbs, for KerbsideClimb.cpp (docs/200-play.md).

    python tools/moves/ways.py <library folder> <takes.json> <KerbsideClimbWays.inl>

build.py takes the way out of a climb ("carried": the lower foot stays at the body's feet, the hips over it), so that whoever
climbs can carry the body up any fence. How the hips went over the top is what makes it a climb, though: here it is, picture by
picture as the packed move has them, measured from the edge the hands were on (cm, for a body 1.75 m tall).
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

sys.path.insert(0, str(Path(__file__).parent))
import build as B  # noqa: E402
import canon as C  # noqa: E402
import takes as T  # noqa: E402
from canon import I  # noqa: E402

#: Where the edge was in each (m from where the hips were at the capture's start: ahead, up), by where the hands rest and the feet pass.
EDGE = {"FenceClimb": (3.00, 2.50), "FenceVault": (3.65, 0.90), "StepOver": (0.80, 0.50)}


def way(name: str, src: Path, body: B.Body) -> np.ndarray:
    """Per picture: the body ahead of the edge, its feet over it, its hips over it."""
    m = T.MOVES[name]
    raw = C.load(src / m["src"])
    P = body.stand(raw["hips"], raw["R"])
    k0, k1 = (min(len(P) - 1, int(t * raw["fps"])) for t in m["t"])
    g = P[k1, 0] - P[k0, 0]
    turn = B.turn_y(-float(np.arctan2(g[0], g[2])))
    c = B.cut(raw, *m["t"], m.get("rate", 1.0))
    hips = c["hips"] @ turn.T
    Q = body.stand(c["hips"], c["R"]) @ turn.T
    start = float((P[0 if m.get("root") == "carried" else k0, 0] @ turn.T)[2])
    low = gaussian_filter1d(np.minimum(Q[:, I["LeftFoot"], 1], Q[:, I["RightFoot"], 1]), 0.1 * B.FPS, mode="nearest") - body.ankle
    if m.get("root") != "carried":
        # (One that keeps its own ground: a foot is always on it.)
        low[:] = 0.0
    ahead = gaussian_filter1d(hips[:, 2], (0.15 if m.get("root") == "carried" else 0.12) * B.FPS, mode="nearest")
    ez, ey = EDGE[name]
    return np.stack([(ahead - start - ez) * 100, (low - ey) * 100, (Q[:, 0, 1] - ey) * 100], 1)


def main() -> None:
    lib, dumped, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    C.takes_from(dumped)
    body = B.Body(C._takes["bodies"]["male"])
    text = ["// Made by tools/moves/ways.py from the captures themselves (do not edit): thirty pictures a second, cm from the edge.", "// { the body ahead of it, its feet over it, its hips over it }"]
    for name in EDGE:
        w = way(name, lib / "src", body)
        rows = ["{%.1ff,%.1ff,%.1ff}" % tuple(r) for r in w]
        text.append(f"const FClimbWay {name}Way[] = {{")
        text += ["    " + ", ".join(rows[i:i + 8]) + "," for i in range(0, len(rows), 8)]
        text.append("};")
        print(name, len(w), "pictures")
    out.write_text("\n".join(text) + "\n")


if __name__ == "__main__":
    main()
