"""Pictures of captured moves as stick people, one row a clip: right side orange, left blue; the second of a pair grey-green.

    sheet.py out.jpg [--n 14] [--view side|front|top] [--follow] <clip>[+<clip of the other person>][:t0-t1] ...
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
import canon as C  # noqa: E402


def strip(clips, n=14, w=130, h=200, t0=0.0, t1=None, view="side", name="", follow=False):
    P, f = [C.fk(c["hips"], c["R"]) for c in clips], clips[0]["fps"]
    T = min(len(p) for p in P)
    fr = np.linspace(int(t0 * f), min(T - 1, int(t1 * f) if t1 else T - 1), n).astype(int)
    im = Image.new("RGB", (w * n, h), "white")
    d, S = ImageDraw.Draw(im), h / 2.6
    if len(P) > 1:
        g = P[1][fr[0], 0] - P[0][fr[0], 0]
        yaw = np.arctan2(g[0], g[2])
        S *= 0.8
    else:
        yaw = C.heading(clips[0]["R"][fr[0], 0])
    ax = {"side": np.array([np.sin(yaw), 0, np.cos(yaw)]), "front": np.array([np.cos(yaw), 0, -np.sin(yaw)])}.get(view, np.array([np.sin(yaw), 0, np.cos(yaw)]))
    ay = np.array([0, 1.0, 0]) if view != "top" else np.array([np.cos(yaw), 0, -np.sin(yaw)])
    for k, t in enumerate(fr):
        o = np.mean([p[t, 0] for p in P], 0)
        base = h - 14 if view != "top" else h / 2
        zero = (o[1] - 1.0 if follow else 0) if view != "top" else o @ ay
        X = lambda p: (w * k + w / 2 + (p - o) @ ax * S, base - (p @ ay - zero) * S)  # noqa: E731
        d.line([(w * k, h - 14), (w * k + w, h - 14)], fill="#bbb")
        for q, p in enumerate(P):
            for j in range(1, 22):
                nm = C.J[j]
                col = ("#e07010" if "Right" in nm else "#2070d0" if "Left" in nm else "#333") if q == 0 else ("#9a8a10" if "Right" in nm else "#109a6a" if "Left" in nm else "#999")
                d.line([X(p[t, C.mocap.PARENT[j]]), X(p[t, j])], fill=col, width=3)
            for s, e in (("Left", 1), ("Right", -1)):
                i = C.I[s + "Hand"]
                d.line([X(p[t, i]), X(p[t, i] + clips[q]["R"][t, i] @ np.array([0.13 * e, 0, 0]))], fill="#c0c", width=2)
            hd, r = X(p[t, 13] + clips[q]["R"][t, 13] @ np.array([0, 0.1, 0.02])), 0.1 * S
            d.ellipse([hd[0] - r, hd[1] - r, hd[0] + r, hd[1] + r], outline="#333" if q == 0 else "#999")
        d.text((w * k + 3, 2), f"{t / f:.2f}", fill="#666")
        if follow:
            d.text((w * k + 3, h - 12), f"hips {P[0][t, 0, 1]:.2f} m", fill="#a00")
    d.text((3, 14), name[-34:], fill="#000")
    return im


def main():
    p = argparse.ArgumentParser()
    p.add_argument("out")
    p.add_argument("clips", nargs="+")
    p.add_argument("--n", type=int, default=14)
    p.add_argument("--view", default="side")
    p.add_argument("--follow", action="store_true", help="the picture goes up and down with the hips, and says how high they are")
    p.add_argument("--takes", help="the page's own takes, dumped (tools/unreal/dump_takes.mjs): then take:<name> is one of them")
    a = p.parse_args()
    if a.takes:
        C.takes_from(a.takes)
    ims = []
    for spec in a.clips:
        head, _, rest = spec.partition("take:")
        files, _, span = (rest if not head and rest else spec).partition(":")
        files = f"take:{files}" if not head and rest else files
        t0, t1 = (float(x) for x in span.split("-")) if span else (0.0, None)
        one, _, two = files.partition("+")
        clips = list(C.load_pair(one, two)) if two else [C.load(one)]
        ims.append(strip(clips, a.n, t0=t0, t1=t1, view=a.view, follow=a.follow, name="+".join(Path(q).stem for q in (one, two) if q)))
    o = Image.new("RGB", (max(i.width for i in ims), sum(i.height for i in ims)), "white")
    y = 0
    for i in ims:
        o.paste(i, (0, y))
        y += i.height
    o.save(a.out, quality=80)


if __name__ == "__main__":
    main()
