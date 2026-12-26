"""Contact sheets of captured clips: stick people (right side orange, left blue, palms magenta, ball red).

    sheet.py out.png [--n 14] [--view side|front] clip[:t0-t1] ...      (times in seconds)
"""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
import mocap as M


def strip(c, n=14, w=130, h=210, t0=0., t1=None, view="side"):
    P, f = M.fk(c["hips"], c["R"]), c["fps"]
    T = len(P)
    fr = np.linspace(int(t0 * f), min(T - 1, int(t1 * f) if t1 else T - 1), n).astype(int)
    im = Image.new("RGB", (w * n, h), "white")
    d, S = ImageDraw.Draw(im), h / 3.0
    for k, t in enumerate(fr):
        fw = c["R"][t, 0] @ np.array([0, 0, 1.])
        yaw = np.arctan2(fw[0], fw[2])
        ax = np.array([np.sin(yaw), 0, np.cos(yaw)]) if view == "side" else np.array([np.cos(yaw), 0, -np.sin(yaw)])

        def X(p, o=P[t, 0], k=k, ax=ax):
            return (w * k + w / 2 + (p - o) @ ax * S, h - 14 - p[1] * S)
        d.line([(w * k, h - 14), (w * k + w, h - 14)], fill="#bbb")
        for j in range(1, 22):
            col = "#e07010" if "Right" in M.J[j] else "#2070d0" if "Left" in M.J[j] else "#333"
            d.line([X(P[t, M.PARENT[j]]), X(P[t, j])], fill=col, width=3)
        for s, col, e in (("Left", "#2070d0", 1), ("Right", "#e07010", -1)):
            i = M.I[s + "Hand"]
            d.line([X(P[t, i]), X(P[t, i] + c["R"][t, i] @ np.array([.17 * e, 0, 0]))], fill=col, width=2)
            mid = P[t, i] + c["R"][t, i] @ np.array([.09 * e, 0, 0])
            d.line([X(mid), X(mid + c["R"][t, i] @ np.array([0, -.08, 0]))], fill="#c0c", width=2)
        hd, r = X(P[t, 13] + c["R"][t, 13] @ np.array([0, .1, .02])), .1 * S
        d.ellipse([hd[0] - r, hd[1] - r, hd[0] + r, hd[1] + r], outline="#333")
        if c["ball"] is not None:
            b, r = X(c["ball"][t]), .12 * S
            d.ellipse([b[0] - r, b[1] - r, b[0] + r, b[1] + r], outline="#d02020", width=2)
        d.text((w * k + 3, 2), f"{t / f:.2f}", fill="#666")
    d.text((3, 14), c["name"][-22:], fill="#000")
    return im


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("out")
    p.add_argument("clips", nargs="+")
    p.add_argument("--n", type=int, default=14)
    p.add_argument("--view", default="side")
    a = p.parse_args()
    ims = []
    for spec in a.clips:
        path, _, span = spec.partition(":")
        t0, t1 = (float(x) for x in span.split("-")) if span else (0., None)
        ims.append(strip(M.load(path), a.n, t0=t0, t1=t1, view=a.view))
    o = Image.new("RGB", (max(i.width for i in ims), sum(i.height for i in ims)), "white")
    y = 0
    for i in ims:
        o.paste(i, (0, y))
        y += i.height
    o.save(a.out)
