#!/usr/bin/env python3
"""The city's sounds: fetched from FSD50K's public-domain (CC0) clips, measured, trimmed and levelled.

    python tools/sounds/build_sounds.py --work "/Volumes/HP P700 1/Kerbside/sounds-1223"

``--work`` holds the dataset's own lists (meta/), the clips as fetched (clips/) and the full-length
masters Unreal imports (masters/). Writes docs/city/sounds/*.ogg, docs/city/sounds.json and
docs/city/sounds/CREDITS.md. Fetched clips are kept, so a second run costs only the encoding.

No clip is made here, only chosen: ``PICKS`` lists the candidates of each sound, by their Freesound
numbers, and the best few by measurement are kept (docs/164-sound.md).
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import subprocess
import sys
import urllib.request
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/city/sounds"
LIST = ROOT / "docs/city/sounds.json"
SOURCE = "https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips"
AGENT = {"User-Agent": "KerbsideSounds/1.0"}
RATE = 44100

#: name -> (loop, keep, seconds at most, loudness in LUFS-like dB, candidates).
#: ``loop``: true for a steady sound that goes round, "steps" for a walk cut into single steps.
#: ``keep``: how many different recordings are kept, so nothing sounds the same twice running.
PICKS: dict[str, tuple[bool | str, int, float, float, list[int]]] = json.loads((Path(__file__).with_name("picks.json")).read_text())


def fetch(clip: int, part: str, into: Path) -> Path:
    path = into / f"{clip}.wav"
    if not path.exists() or path.stat().st_size < 1000:
        request = urllib.request.Request(f"{SOURCE}/{part}/{clip}.wav", headers=AGENT)
        with urllib.request.urlopen(request, timeout=90) as answer:
            data = answer.read()
        path.with_suffix(".part").write_bytes(data)
        path.with_suffix(".part").rename(path)
    return path


def read(path: Path) -> np.ndarray:
    """A clip as mono floats at RATE, without the rumble under what a speaker plays (wind on the
    microphone, handling): left in, a clip was levelled by what nobody hears and came out faint."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-af", "highpass=f=55,highpass=f=55", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def frames(x: np.ndarray, ms: float = 20) -> np.ndarray:
    n = int(RATE * ms / 1000)
    k = max(1, len(x) // n)
    return np.sqrt(np.mean(x[: k * n].reshape(k, -1) ** 2, axis=1) + 1e-12) if len(x) >= n else np.array([np.sqrt(np.mean(x**2) + 1e-12)])


def db(v: float) -> float:
    return 20 * float(np.log10(max(v, 1e-9)))


def by_ear(x: np.ndarray) -> np.ndarray:
    """What is heard of a sound, roughly as the ear weighs it: less of the lows, for its level."""
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(x) * (f / 180) ** 2 / (1 + (f / 180) ** 2), len(x))


def measure(x: np.ndarray) -> dict:
    env = frames(x)
    loud, quiet = np.percentile(env, 95), np.percentile(env, 8)
    slow = frames(x, 400)
    return {"seconds": len(x) / RATE, "peak": float(np.max(np.abs(x))), "clipped": float(np.mean(np.abs(x) > 0.995)), "loud_db": db(loud),
            "over_noise_db": db(loud) - db(quiet), "steady_db": float(np.std([db(v) for v in slow]))}


def score(m: dict, loop: bool) -> float:
    """Higher is better: loud enough to be clean, not clipped, and steady (a loop) or clear of its noise."""
    s = -800 * m["clipped"] + min(0.0, (m["loud_db"] + 42)) * 0.6
    if loop:
        return s - 1.6 * m["steady_db"] + min(8.0, m["seconds"]) * 0.7
    return s + min(45.0, m["over_noise_db"]) * 0.25 - (4 if m["seconds"] > 12 else 0)


def trimmed(x: np.ndarray, longest: float) -> np.ndarray:
    """From the first sound to where the last has died away, at most ``longest`` seconds."""
    env = frames(x, 5)
    step = int(RATE * 0.005)
    gate = max(np.max(env) * 0.035, 1.6 * np.percentile(env, 5))
    on = np.flatnonzero(env > gate)
    if not len(on):
        return x[: int(longest * RATE)]
    start = max(0, on[0] - 2)
    last = on[-1]
    # (One event: it ends where it has been quiet for 0.45 s.)
    gaps = np.flatnonzero(np.diff(on) > 90)
    if len(gaps) and (on[gaps[0]] - start) * 0.005 > 0.12:
        last = on[gaps[0]]
    y = x[start * step : (last + 14) * step][: int(longest * RATE)].copy()
    a, b = int(RATE * 0.003), min(len(y) // 3, int(RATE * 0.06))
    y[:a] *= np.linspace(0, 1, a)
    if b:
        y[-b:] *= np.linspace(1, 0, b)
    return y


def steps(x: np.ndarray, longest: float) -> list[np.ndarray]:
    """A walk cut into its single steps: each from just before its heel to where the next would begin."""
    env = frames(x, 5)
    floor = np.percentile(env, 30)
    peaks: list[int] = []
    for i in np.argsort(-env):
        if env[i] < max(3.0 * floor, 0.18 * env.max()):
            break
        if all(abs(i - j) > 62 for j in peaks):
            peaks.append(int(i))
    out = []
    n = int(RATE * 0.005)
    for i in sorted(peaks):
        a = i
        while a > 0 and i - a < 10 and env[a] > 0.25 * env[i]:
            a -= 1
        y = x[a * n : a * n + int(longest * RATE)].copy()
        if len(y) < int(0.2 * RATE):
            continue
        f, g = int(RATE * 0.003), int(len(y) * 0.45)
        y[:f] *= np.linspace(0, 1, f)
        y[-g:] *= np.linspace(1, 0, g) ** 2
        out.append(y)
    return out


def looped(x: np.ndarray, longest: float) -> np.ndarray:
    """The steadiest stretch, its end laid over its beginning so it goes round without a join."""
    want = min(len(x), int((longest + 1) * RATE))
    env = frames(x, 100)
    k = max(1, want // int(RATE * 0.1))
    best = min(range(0, max(1, len(env) - k + 1)), key=lambda i: np.std(20 * np.log10(env[i : i + k] + 1e-6)))
    y = x[best * int(RATE * 0.1) :][:want].copy()
    f = min(int(RATE * 0.9), len(y) // 4)
    t = np.linspace(0, np.pi / 2, f)
    y[:f] = y[:f] * np.sin(t) + y[-f:] * np.cos(t)
    return y[:-f]


def levelled(x: np.ndarray, target: float) -> np.ndarray:
    loud = db(float(np.percentile(frames(by_ear(x)), 90)))
    y = x * 10 ** ((target - loud) / 20)
    peak = np.max(np.abs(y))
    return y * (0.89 / peak) if peak > 0.89 else y


def save(x: np.ndarray, master: Path, small: Path, loop: bool) -> None:
    with wave.open(str(master), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(master), "-map_metadata", "-1", "-c:a", "libopus", "-b:a", "48k" if loop else "56k", str(small)], check=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True, type=Path)
    ap.add_argument("--only", default=None, help="names, comma separated")
    a = ap.parse_args()
    known = {int(r["id"]): r for r in json.loads((a.work / "meta/cc0.json").read_text())}
    clips, masters = a.work / "clips", a.work / "masters"
    for d in (clips, masters, OUT):
        d.mkdir(parents=True, exist_ok=True)
    want = {k: v for k, v in PICKS.items() if not a.only or k in a.only.split(",")}
    ids = sorted({i for v in want.values() for i in v[4]})
    owed = [i for i in ids if i not in known]
    if owed:
        sys.exit(f"not in the public-domain list: {owed}")
    failed = {}
    with cf.ThreadPoolExecutor(6) as pool:
        for i, f in {i: pool.submit(fetch, i, known[i]["part"], clips) for i in ids}.items():
            try:
                f.result()
            except Exception as error:  # noqa: BLE001
                failed[i] = str(error)
    jobs = cf.ThreadPoolExecutor(4)
    waiting = []
    table = json.loads(LIST.read_text())["sounds"] if LIST.exists() and a.only else {}
    for name, (loop, keep, longest, target, options) in want.items():
        measured = []
        for i in options:
            if i in failed:
                continue
            x = read(clips / f"{i}.wav")
            if len(x) < RATE * (2.0 if loop is True else 0.03):
                continue
            if loop == "steps":
                measured += [(score(measure(y), False) - 0.01 * k, i, y) for k, y in enumerate(steps(x, longest))]
                continue
            measured.append((score(measure(x), loop), i, x))
        measured.sort(key=lambda t: -t[0])
        if loop == "steps" and measured:  # (one walker's shoes: the walk with the most clean steps)
            best = max({i for _, i, _ in measured}, key=lambda w: sum(sorted((v for v, i, _ in measured if i == w), reverse=True)[:keep]) - 30 * max(0, keep - sum(i == w for _, i, _ in measured)))
            measured = [t for t in measured if t[1] == best]
        rows = []
        for old in OUT.glob(f"{name}-*.ogg"):
            old.unlink()
        for n, (value, i, x) in enumerate(measured[:keep], 1):
            y = levelled(x if loop == "steps" else looped(x, longest) if loop else trimmed(x, longest), target)
            file = f"{name}-{n}"
            waiting.append(jobs.submit(save, y, masters / f"{file}.wav", OUT / f"{file}.ogg", loop is True))
            rows.append({"file": f"{file}.ogg", "seconds": round(len(y) / RATE, 2), "from": i})
            m = measure(y)
            print(f"{file:22s} {known[i]['title'][:40]:40s} {len(y) / RATE:5.1f}s peak {m['peak']:.2f} steady {m['steady_db']:.1f} score {value:.1f}")
        if not rows:
            print(f"{name}: NOTHING")
        table[name] = {"loop": loop is True, "clips": rows}
    for job in waiting:
        job.result()
    LIST.write_text(json.dumps({"basis": "FSD50K clips marked CC0 (tools/sounds/build_sounds.py, docs/164-sound.md)", "sounds": dict(sorted(table.items()))}, indent=1) + "\n")
    used = sorted({c["from"] for v in table.values() for c in v["clips"]})
    lines = ["# Sound credits", "", "Every recording is in the public domain (CC0), from FSD50K (Fonseca, Favory, Pons, Font and Serra, 2020),",
             "a dataset of Freesound clips. Trimmed, looped and levelled. Nothing is owed; thank you to:", ""]
    lines += [f"- {known[i]['by']}: {known[i]['title'].strip()} (freesound.org/s/{i})" for i in used]
    (OUT / "CREDITS.md").write_text("\n".join(lines) + "\n")
    size = sum(p.stat().st_size for p in OUT.glob("*.ogg"))
    print(f"{len(table)} sounds, {sum(len(v['clips']) for v in table.values())} recordings, {size / 1e6:.1f} MB; failed {failed}")


if __name__ == "__main__":
    main()
