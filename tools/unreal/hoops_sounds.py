"""A court's sounds as files for Unreal: what docs/city/hoops/sound.mjs makes in the page, made the same way.

``hoops_sounds.py <out folder>``: three of each kind (``hoops_rim_1.wav``...), 48 kHz mono, quiet at both ends.
"""
from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

HZ = 48000
#: kind: tones (from Hz, to Hz, seconds, loud, shape) and hisses (Hz, how narrow, seconds, loud), as the page has them.
KINDS = {
    "ground": ([(150, 62, .13, .9, "sine")], [(900, .8, .03, .35)]),
    "board": ([(210, 120, .16, .8, "triangle")], [(420, 1.2, .08, .5)]),
    "rim": ([(392, 380, .42, .3, "triangle"), (913, 900, .30, .18, "sine"), (1480, 1460, .20, .10, "sine")], [(1800, 1, .03, .3)]),
    "net": ([], [(3300, .7, .26, .55)]),
    "pole": ([(250, 210, .30, .4, "triangle")], []),
    "fence": ([], [(2400, 1.5, .30, .35)]),
    "catch": ([], [(1300, .9, .05, .5)]),
    "steal": ([], [(1500, .8, .06, .7)]),
    "block": ([(180, 90, .10, .5, "sine")], [(1000, .8, .07, .9)]),
    "body": ([(120, 70, .10, .3, "sine")], []),
}


def band(x: np.ndarray, f: float, q: float) -> np.ndarray:
    """Web Audio's bandpass: a biquad, no louder than it was at its middle."""
    w = 2 * np.pi * f / HZ
    a = np.sin(w) / (2 * q)
    b0, a0, a1, a2 = a, 1 + a, -2 * np.cos(w), 1 - a
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        y[i] = o = (b0 * v - b0 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, v, y1, o
    return y


def made(kind: str, rng: np.random.Generator) -> np.ndarray:
    tones, hisses = KINDS[kind]
    n = int(HZ * (max(s for *_, s, _ in [(0, 0, t[2], 0) for t in tones] + [(0, 0, h[2], 0) for h in hisses]) + .02))
    out = np.zeros(n)
    for f0, f1, secs, loud, shape in tones:
        t = np.arange(int(HZ * secs)) / HZ
        f = f0 * (f1 / f0) ** (t / secs) * rng.uniform(.985, 1.015)
        p = 2 * np.pi * np.cumsum(f) / HZ
        out[: len(t)] += (np.sin(p) if shape == "sine" else 2 / np.pi * np.arcsin(np.sin(p))) * loud * (1e-4 / loud) ** (t / secs)
    for f, q, secs, loud in hisses:
        t = np.arange(int(HZ * secs)) / HZ
        out[: len(t)] += band(rng.uniform(-1, 1, len(t)), f, q) * loud * (1e-4 / loud) ** (t / secs)
    edge = int(HZ * .001)
    out[:edge] *= np.linspace(0, 1, edge)
    out[-edge:] *= np.linspace(1, 0, edge)
    return np.clip(out, -1, 1)


def main(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(181)
    for kind in KINDS:
        for n in (1, 2, 3):
            with wave.open(str(folder / f"hoops_{kind}_{n}.wav"), "wb") as f:
                f.setnchannels(1), f.setsampwidth(2), f.setframerate(HZ)
                f.writeframes((made(kind, rng) * 32000).astype("<i2").tobytes())


if __name__ == "__main__":
    main(Path(sys.argv[1]))
