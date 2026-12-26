"""How each invented voice talks, and what a moment does to it (docs/182): docs/city/voice-sliders.json.

The same sums as docs/city/voice-sliders.mjs, for the recorder: a voice's own settings plus the moment's, held within
limits; told to the model in words, so that it is acted, and the rest laid on the recording as plain sound settings.
"""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np

TABLE = Path(__file__).resolve().parents[2] / "docs" / "city" / "voice-sliders.json"
KEYS = ("speed", "clarity", "pitch", "energy", "rough", "breath")
RATE = 24000
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"


def table():
    return json.loads(TABLE.read_text(encoding="utf-8"))


def settings(t, voice, moment="calm"):
    """The voice's own plus the moment's, clamped: the same for the same two, always."""
    own, more = t["voices"][voice], t["moments"][moment]
    return {k: round(min(t["limits"][k][1], max(t["limits"][k][0], own[k] + more.get(k, 0))), 3) for k in KEYS}


#: (slider, at least, at most, words)
WORDS = (("speed", 1.15, 9, "talks very fast"), ("speed", 1.06, 1.15, "talks quickly"), ("speed", .9, .97, "unhurried"), ("speed", 0, .9, "talks slowly"),
         ("clarity", .76, 2, "crisp, every word clear"), ("clarity", 0, .46, "mumbles, words run together"),
         ("pitch", 1.2, 9, "voice pitched high"), ("pitch", -9, -1.2, "voice pitched low"),
         ("energy", .85, 2, "very loud and forceful"), ("energy", .66, .85, "loud and lively"), ("energy", 0, .36, "quiet, with little strength"),
         ("rough", .5, 2, "hoarse and gravelly"), ("breath", .38, 2, "breathy"))


def told(t, voice, moment=None):
    """What the model is told: who it is, how they talk, and how this is said."""
    s = settings(t, voice, moment or "calm")
    how = ", ".join(w for k, lo, hi, w in WORDS if lo <= s[k] < hi)
    say = t["voices"][voice]["say"] + (f" {how[0].upper()}{how[1:]}." if how else "")
    return say + (f" {t['moments'][moment]['say']}" if moment else "") + " An ordinary person on a San Francisco street, natural and unpolished, never an announcer or an actor."


def shaped(audio, t, voice, moment):
    """The part of the settings the recording itself is given: tempo with the pitch kept, a small pitch shift, presence, pressing, grit."""
    s, a = settings(t, voice, moment), t["after"]
    speed, ratio = 1 + (s["speed"] - 1) * a["speed"], 2 ** (s["pitch"] * a["pitch"] / 12)
    presence, press = (s["clarity"] - .5) * a["presence_db"], 1.5 + 2.5 * s["energy"]
    chain = ["highpass=f=70", f"asetrate={round(RATE * ratio)}", f"aresample={RATE}", f"atempo={speed / ratio:.4f}",
             f"equalizer=f=3200:t=q:w=0.9:g={presence:.2f}", f"acompressor=threshold=-24dB:ratio={press:.2f}:attack=6:release=120:makeup=1.5"]
    out = subprocess.run([FFMPEG, "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-af", ",".join(chain), "-f", "f32le", "-"],
                         input=np.asarray(audio, "<f4").tobytes(), capture_output=True, check=True).stdout
    y = np.frombuffer(out, dtype="<f4").copy()
    if s["rough"] > .3:
        drive, top = 1 + 1.6 * (s["rough"] - .3), np.abs(y).max() + 1e-9
        y = np.tanh(y / top * drive) / np.tanh(drive) * top
    return y.astype(np.float32)
