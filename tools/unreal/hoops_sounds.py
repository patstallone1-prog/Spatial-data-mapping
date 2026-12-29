"""A court's sounds as files: three of each kind for Unreal, and the board, the rim and the net for the page too.

``hoops_sounds.py <out folder>``: three of each kind (``hoops_rim_1.wav``...), 48 kHz mono, quiet at both ends.
``hoops_sounds.py --page docs/city/hoops/sounds``: the page's board, rim and net (``rim_1.ogg``...): 1 to 3 are the
very takes Unreal has, 4 to 6 are a hard hit or a fast clean shot. Needs ffmpeg.

The board, the rim and the net are worked out from the things themselves (docs/180 section 8): the ways each can
shake, struck by a ball. The rest are docs/city/hoops/sound.mjs's own tones and hisses, made the same way.
"""
from __future__ import annotations

import subprocess
import sys
import tempfile
import wave
from collections.abc import Callable
from pathlib import Path

import numpy as np

HZ = 48000
TAKES = 3
#: kind: tones (from Hz, to Hz, seconds, loud, shape) and hisses (Hz, how narrow, seconds, loud), as the page has them.
KINDS = {
    "ground": ([(150, 62, .13, .9, "sine")], [(900, .8, .03, .35)]),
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


def shaken(seconds: float, freqs: np.ndarray, dies: np.ndarray, loud: np.ndarray) -> np.ndarray:
    """What rings when struck once: a sine for each way of shaking, each dying (to a thousandth) in its own time."""
    t = np.arange(int(HZ * seconds)) / HZ
    out = np.zeros(len(t))
    for f, d, a in zip(freqs, dies, loud, strict=True):
        if 20 < f < 16000:
            out += a * np.exp(-6.91 * t / d) * np.sin(2 * np.pi * f * t)
    return out


def struck(x: np.ndarray, ms: float) -> np.ndarray:
    """``x`` as a push of ``ms`` milliseconds sets it off, not an instant: a softer ball pushes for longer."""
    push = np.hanning(max(3, int(HZ * ms / 1000)) + 2)
    return np.convolve(x, push / push.sum())[: len(x)]


def between(x: np.ndarray, low: float, high: float) -> np.ndarray:
    """``x`` with little under ``low`` Hz or over ``high`` Hz, falling away gently past both."""
    n = 2 * len(x)
    f = np.fft.rfftfreq(n, 1 / HZ)
    return np.fft.irfft(np.fft.rfft(x, n) / np.sqrt((1 + (low / np.maximum(f, 1)) ** 4) * (1 + (f / high) ** 4)), n)[: len(x)]


def burst(rng: np.random.Generator, seconds: float, dies: float, low: float, high: float) -> np.ndarray:
    """A knock's own noise: over at once, loudest 1, between two pitches."""
    t = np.arange(int(HZ * seconds)) / HZ
    x = between(rng.normal(size=len(t)) * (1 - np.exp(-t / .0004)) * np.exp(-6.91 * t / dies), low, high)
    return x / np.abs(x).max()


def loudest(x: np.ndarray) -> np.ndarray:
    return x / np.abs(x).max()


def ball(rng: np.random.Generator, seconds: float) -> np.ndarray:
    """The ball itself, hollow: its skin's thump, and the ping of the air shut in it (a sphere 0.24 m across)."""
    air = 343 / (2 * np.pi * .115) * np.array([2.082, 3.342, 4.493, 4.514]) * rng.uniform(.985, 1.015)
    skin = np.array([118, 171, 236]) * rng.uniform(.95, 1.05, 3)
    return loudest(shaken(seconds, np.r_[skin, air], np.r_[.09, .075, .06, .085, .06, .045, .045], np.r_[.3, .32, .34, .6, .36, .16, .14] * rng.uniform(.8, 1.2, 7)))


def lay(out: np.ndarray, x: np.ndarray, at: float, loud: float) -> None:
    i = int(at * HZ)
    n = min(len(x), len(out) - i)
    if n > 0:
        out[i : i + n] += x[:n] * loud


def rattle(rng: np.random.Generator, out: np.ndarray, start: float, lasts: float, loud: float, tones: np.ndarray) -> None:
    """Loose steel tapping steel: small uneven taps, weaker and closer together, each a tick with a little steel in it."""
    at, gap = start, .021
    while at < start + lasts:
        left = 1 - (at - start) / lasts
        ring = shaken(.05, tones * rng.uniform(.96, 1.04, len(tones)), rng.uniform(.012, .038, len(tones)), rng.uniform(.3, 1, len(tones)))
        lay(out, loudest(loudest(struck(ring, .25)) + .5 * burst(rng, .05, .008, 1800, 7500)), at, loud * left**1.5 * rng.uniform(.35, 1))
        at += gap * (.45 + .55 * left) * rng.uniform(.6, 1.5)


def rim(rng: np.random.Generator, hard: bool) -> np.ndarray:
    """A 16 mm steel rod bent to a ring 0.47 m across, hung by one bracket.

    A free ring shakes n waves round at n(n2 - 1)/sqrt(n2 + 1) of one pitch, so nothing in it is in tune. The bracket
    parts each into two a little way apart, and takes the low ones' strength; the net's hooks soon stop the high ones.
    """
    secs = 1.05 if hard else .8
    n = np.arange(2, 11)
    free = 5050 * .004 / .235**2 / (2 * np.pi) * n * (n**2 - 1) / np.sqrt(n**2 + 1) * rng.uniform(.988, 1.012)
    apart = 1 + rng.uniform(.012, .045, len(n))
    dies = np.array([.16, .34, .44, .40, .33, .25, .18, .13, .09]) * (1.2 if hard else 1)
    many = np.array([.3, .7, 1, 1, .95, .8, .6, .42, .28]) * (np.linspace(1, 1.6, len(n)) if hard else 1)
    # Where on the ring it lands is how much of each it sets going, and which of the two.
    where, turn = rng.uniform(0, np.pi), rng.uniform(.75, 1.25, len(n))
    one, two = np.abs(np.cos(n * where)) * .8 + .2, np.abs(np.sin(n * where)) * .8 + .2
    ring = shaken(secs, np.r_[free, free * apart], np.r_[dies, dies * .8], np.r_[many * one * turn, many * two * turn])
    arm = shaken(secs, np.array([212, 347, 593, 1090, 1730]) * rng.uniform(.96, 1.04, 5), np.array([.09, .08, .06, .05, .04]), np.array([1, .9, .7, .5, .35]))
    out = .8 * loudest(struck(ring, .25 if hard else .4)) + .26 * loudest(struck(arm, 1))
    lay(out, struck(ball(rng, .2), 1.6), 0, .34)
    lay(out, burst(rng, .06, .02, 420, 4600), 0, .38)
    rattle(rng, out, rng.uniform(.028, .04), rng.uniform(.38, .5) if hard else rng.uniform(.14, .22), .26 if hard else .16, np.array([1870, 2640, 3710, 5230]))
    return out


def board(rng: np.random.Generator, hard: bool) -> np.ndarray:
    """A stiff panel, 1.8 by 1.05 m, on a steel frame: a hundred ways of shaking crowded together, all soon over."""
    secs = .42 if hard else .34
    m, k = (g.ravel() for g in np.meshgrid(np.arange(1, 16), np.arange(1, 10)))
    freqs = 45 * ((m / 1.8) ** 2 + (k / 1.05) ** 2) * rng.uniform(.97, 1.03, m.size)
    # Near the painted square, a little to a side: what has a still line there is not set going.
    x, y = .5 + rng.uniform(.06, .17) * rng.choice([-1, 1]), rng.uniform(.3, .46)
    loud = np.abs(np.sin(m * np.pi * x) * np.sin(k * np.pi * y)) * (freqs / 240) ** 1.1 / (1 + (freqs / (1700 if hard else 1300)) ** 2)
    panel = shaken(secs, freqs, np.clip(.2 * (220 / freqs) ** .4, .05, .2), loud)
    out = .85 * loudest(struck(panel, .35 if hard else .5))
    lay(out, burst(rng, .05, .018, 600, 5600 if hard else 4200), 0, .42)
    lay(out, struck(ball(rng, .2), .8), 0, .36)
    rattle(rng, out, rng.uniform(.03, .045), .15 if hard else .08, .1 if hard else .05, np.array([1240, 2150, 3380]))
    return out


def net(rng: np.random.Generator, hard: bool) -> np.ndarray:
    """Nylon cord: hundreds of small snaps and rubs as the ball drags through, then the foot of the net flicking back."""
    lasts, top, bright = (.27, .062, 1.3) if hard else (.33, .09, 1.0)
    out = np.zeros(int(HZ * (lasts + .09)))
    # When each comes: soon more and more, then fewer.
    t = np.linspace(0, lasts, 400)
    often = (t / top) ** 1.4 * np.exp(1.4 * (1 - t / top)) * np.clip((lasts - t) / (lasts * .4), 0, 1)
    whens = np.interp(rng.uniform(0, 1, 260), np.cumsum(often) / often.sum(), t)
    flick = top + rng.uniform(.045, .065)
    whens = np.r_[whens, flick + np.abs(rng.normal(0, .012, 34))]
    for i, at in enumerate(whens):
        strong = np.interp(at, t, often)
        f = bright * rng.uniform(1300, 3000) * (1 + 1.1 * strong * rng.uniform(.4, 1))
        n = int(HZ * rng.uniform(.0014, .0052))
        snap = between(rng.normal(size=n) * np.hanning(n + 2)[1:-1], f * .72, f * 1.5) * np.hanning(n + 2)[1:-1]
        loud = np.exp(rng.normal(0, .85)) * (.15 + .85 * strong) * (1.4 if i >= 260 else 1)
        lay(out, loudest(snap), at, loud)
    # The cloth of it, moving air: low, soft, and only while the ball is in it.
    whole = np.arange(len(out)) / HZ
    out = loudest(out) + .16 * loudest(between(rng.normal(size=len(out)), 330, 900) * np.interp(whole, t, often, right=0))
    return between(out, 260, 9500)


#: The three that are struck or dragged through, and how loud each take's loudest moment is (``levelled``).
CLIPS: dict[str, tuple[Callable[[np.random.Generator, bool], np.ndarray], float]] = {"board": (board, -20.0), "rim": (rim, -18.5), "net": (net, -23.5)}


def heard(x: np.ndarray) -> float:
    """How loud its loudest 50 ms are as the ear weighs them (A), in dB of a full square wave."""
    n = len(x) + HZ // 10
    f2 = np.maximum(np.fft.rfftfreq(n, 1 / HZ), 1) ** 2
    ear = 1.2589 * 12194**2 * f2**2 / ((f2 + 20.6**2) * np.sqrt((f2 + 107.7**2) * (f2 + 737.9**2)) * (f2 + 12194**2))
    y = np.fft.irfft(np.fft.rfft(x, n) * ear, n) ** 2
    return 10 * float(np.log10(np.convolve(y, np.ones(HZ // 20) / (HZ // 20)).max() + 1e-12))


def clip(kind: str, take: int, hard: bool = False) -> np.ndarray:
    """A take of the board, the rim or the net: always the same one for the same number."""
    make, loud = CLIPS[kind]
    x = make(np.random.default_rng([180, sorted(CLIPS).index(kind), take, int(hard)]), hard)
    a, b = int(HZ * .0004), int(HZ * .03)
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= .5 + .5 * np.cos(np.linspace(0, np.pi, b))
    x *= 10 ** ((loud - heard(x)) / 20)
    return x * min(1, .89 / np.abs(x).max())


def write(path: Path, x: np.ndarray) -> None:
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1), f.setsampwidth(2), f.setframerate(HZ)
        f.writeframes((x * 32000).astype("<i2").tobytes())


def main(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(181)
    for kind in KINDS:
        for n in range(1, TAKES + 1):
            write(folder / f"hoops_{kind}_{n}.wav", made(kind, rng))
        if kind == "ground":
            # (What the old board, rim and net drew: the kinds after them stay the files they were, to the byte.)
            rng.bit_generator.advance(53292)
    for kind in CLIPS:
        for n in range(1, TAKES + 1):
            write(folder / f"hoops_{kind}_{n}.wav", clip(kind, n))


def page(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as scratch:
        for kind in CLIPS:
            for n in range(1, 2 * TAKES + 1):
                wav = Path(scratch) / f"{kind}_{n}.wav"
                write(wav, clip(kind, n, n > TAKES))
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-map_metadata", "-1", "-fflags", "+bitexact", "-c:a", "libopus", "-b:a", "80k", str(folder / f"{kind}_{n}.ogg")], check=True)


if __name__ == "__main__":
    if sys.argv[1] == "--page":
        page(Path(sys.argv[2]))
    else:
        main(Path(sys.argv[1]))
