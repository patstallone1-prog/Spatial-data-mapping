#!/usr/bin/env python3
"""Record the people's script with Kokoro-82M and pack it for the game (docs/163).

    voice.py synth [--pass N] [--limit N] [--only group]   one wav a (voice, line), skipped if there
    voice.py pack                                          packs, their timing json and their index
    voice.py check                                         durations, peaks, loudness, silence

Big files live under $KERBSIDE_VOICES (never in the repository): wav/<voice>/<line>.wav is the
master (mono 24 kHz), with <line>.json (jaw and word times) beside it; packs/ is what is published.
Run one synth at a time, niced; it waits while the system disk is nearly full. On a machine with a graphics
card (voice_kaggle.py) several share the work: KERBSIDE_PART "1/4" takes every fourth clip, KERBSIDE_UNTIL stops it.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

REPO = Path(__file__).resolve().parents[2]
BIG = Path(os.environ.get("KERBSIDE_VOICES", REPO.parent.parent / "voices-1223"))
SCRIPT = REPO / "docs" / "city" / "npc-script.json"
INDEX = REPO / "docs" / "city" / "npc-voices.json"
RULES = REPO / "docs" / "city" / "rules.json"
RATE, JAW_FPS, LUFS, PEAK = 24000, 25, -20.0, 10 ** (-1.5 / 20)
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
PACK_S = 110.0          # about 340 KB at 24 kbit/s

# key: (Kokoro voice, sex, age, pitch ratio, speed, part played)
VOICES = {
    "f_bella": ("af_bella", "f", "young", 1.0, 1.02, "core"),
    "f_heart": ("af_heart", "f", "adult", 1.0, 1.0, "core"),
    "f_sarah": ("af_sarah", "f", "adult", 0.97, 1.04, "core"),
    "f_emma": ("bf_emma", "f", "old", 0.92, 0.9, "core"),
    "m_puck": ("am_puck", "m", "young", 1.03, 1.04, "core"),
    "m_fenrir": ("am_fenrir", "m", "adult", 0.97, 1.0, "core"),
    "m_fable": ("bm_fable", "m", "adult", 1.0, 1.02, "core"),
    "m_george": ("bm_george", "m", "old", 0.93, 0.9, "core"),
    "f_aoede": ("af_aoede", "f", "young", 1.04, 1.06, "extra"),
    "f_kore": ("af_kore", "f", "adult", 1.0, 0.98, "extra"),
    "f_isabella": ("bf_isabella", "f", "old", 0.94, 0.92, "extra"),
    "m_liam": ("am_liam", "m", "young", 1.02, 1.05, "extra"),
    "m_onyx": ("am_onyx", "m", "old", 0.95, 0.93, "extra"),
    "player_f": ("af_nova", "f", "adult", 1.0, 1.03, "player"),
    "player_m": ("am_michael", "m", "adult", 1.0, 1.02, "player"),
}
# How each sort of person talks: which ages sound right, and how fast.
TYPE_VOICE = {
    "local": (("young", "adult", "old"), 1.0), "nurse": (("adult",), 0.95), "contractor": (("adult",), 1.06),
    "retiree": (("old",), 0.96), "teen": (("young",), 1.08), "student": (("young",), 1.04),
    "tech": (("young", "adult"), 1.1), "dogwalker": (("young", "adult"), 1.0), "tourist": (("adult", "old"), 1.0),
    "cook": (("adult",), 1.08), "busdriver": (("adult",), 0.95), "courier": (("young", "adult"), 1.08),
    "parent": (("adult",), 1.05), "oldtimer": (("old",), 0.92), "security": (("adult",), 0.92),
    "barista": (("young", "adult"), 1.04), "jogger": (("young", "adult"), 1.05),
}


# What nothing in either game asks for yet (docs/179, "Who can say what"): in the script, not recorded.
UNASKED = {"clerk": {"closing", "notmine"}, "react": {"film", "known_owes", "honk_long"}, "call": {"parked_car", "on_bus", "pushing_child"},
           "police": {"clean", "warning"}, "ambulance": {"ride"}, "doctor": {"exam"}, **{r: None for r in ("reception", "judge", "bailiff", "clerk_window", "banker", "lawyer", "boss", "landlord")}}


def asked(doc):
    """The script without them."""
    doc["clerk"] = {k: {m: v for m, v in moments.items() if m not in UNASKED["clerk"]} for k, moments in doc["clerk"].items()}
    doc["react"] = {k: v for k, v in doc["react"].items() if k not in UNASKED["react"]}
    doc["monologues"] = [m for m in doc["monologues"] if m["doing"] not in UNASKED["call"]]
    doc["service"] = {r: {m: v for m, v in moments.items() if m not in (UNASKED.get(r) or ())} for r, moments in doc["service"].items()
                      if UNASKED.get("clerk_window" if r == "clerk" else r, ()) is not None}
    return doc


def jobs_for_script():
    """Every clip wanted: (pass, priority, group, voice, line). Pass 1 gives each line two voices;
    passes 2 and 3 give the street talk and the reactions the rest of the people's own voices.
    Within a pass: reactions, robbing, police, counters and the known faces, street talk, overheard, calls, officials."""
    doc = asked(json.loads(SCRIPT.read_text(encoding="utf-8")))
    said, mine, theirs = [], [], []          # (priority, group, line, casting)

    def add(rank, group, lines, casting="two"):
        for line in lines:
            if not line.get("text_only") and re.search(r"[A-Za-z]", line["t"]):
                said.append((rank, group, line, casting))

    def tree(rank, group, node, casting):
        add(rank, group, node.get("open", []), casting)
        for hint in node["hints"]:
            mine.extend((group, line) for line in hint["you"] if not line.get("text_only"))
            add(rank, group, hint["replies"], casting)
            tree(rank, group, {"hints": hint.get("then", [])}, casting)

    for kind, moments in doc["clerk"].items():
        for lines in moments.values():
            add(3, f"clerk.{kind}", lines)
    for kind, lines in doc["react"].items():
        add(0, f"react.{kind}", lines, "core")
    for topic in doc["talk"]:
        tree(4, f"talk.{topic['id']}", topic, "core")
    add(4, "leave", doc["leave"]["replies"] + doc["leave"]["done"], "core")
    mine.extend(("leave", line) for line in doc["leave"]["you"])
    # The player's own at a crime or a sale; a face's lines and the sums they pay, in their voice alone.
    faces = json.loads(RULES.read_text(encoding="utf-8"))["contacts"]["people"]
    for lines in doc["service"].pop("you").values():
        mine.extend(("you", line) for line in lines)
    for face in doc["faces"]:
        who = faces[face]
        for line in [l for lines in doc["service"].pop(face).values() for l in lines] + list(doc["amounts"][who["buys"]].values()):
            theirs.append((f"face.{face}", who["voice"], line))
    # What you can do with each kind of person (choices.txt): a face answers in their own voice alone.
    for kind, hints in doc.get("choices", {}).items():
        group = f"choice.{kind}"
        for hint in hints:
            mine.extend((group, line) for line in hint["you"] if not line.get("text_only"))
            if kind == "face":
                theirs.extend((f"face.{face}", faces[face]["voice"], line) for face in doc["faces"] for line in hint["replies"])
            else:
                add(2 if kind in ("stopped", "chased", "arrested", "officer") else 3 if kind == "counter" else 4, group, hint["replies"], "core" if kind in ("street", "friend", "hurt") else "two")
    for kind, lines in doc.get("first", {}).items():
        add(4, f"choice.{kind}", lines)
    for role in ("robbed", "witness", "till"):
        for moment, lines in doc["service"].pop(role).items():
            add(1, f"serv.{role}.{moment}", lines, "core")
    for role in ("police", "ambulance"):
        for moment, lines in doc["service"][role].items():
            add(2, f"serv.{role}.{moment}", lines)
    for role, moments in doc["service"].items():
        if role not in ("police", "ambulance"):
            for lines in moments.values():
                add(7, f"serv.{role}", lines)
    for call in doc["calls"]:
        tree(6, f"call.{call['id']}", call, "two")
    for talk in doc["overheard"]:
        add(5, "overheard." + str(int(hashlib.sha1(talk["id"].encode()).hexdigest(), 16) % 6), talk["turns"], "any")
    for mono in doc["monologues"]:
        whole = [*mono["lines"], mono["stare"], mono["close"]]
        for line in whole:
            line.setdefault("who", {}).setdefault("types", mono.get("types", ["local"]))
        add(6, f"phone.{mono['doing']}", whole, "any")

    jobs = [(1, 3, group, voice, line) for group, voice, line in theirs]
    for rank, group, line, casting in said:
        who = line.get("who", {})
        ages = {a for t in who.get("types", ["local"]) for a in TYPE_VOICE[t][0]}
        fit = [k for k, v in VOICES.items() if v[5] != "player" and v[2] in ages and who.get("sex", v[1]) == v[1]]
        core = [k for k in fit if VOICES[k][5] == "core"]
        pool = core if casting != "any" else fit
        order = lambda k: hashlib.sha1(f"{group}|{k}".encode()).hexdigest()
        # (One of each sex first, so the same few voices carry a whole topic and a pack is used whole.)
        by_sex = [sorted((k for k in pool if VOICES[k][1] == s), key=order) for s in "fm"]
        ranked = [k for pair in zip(*by_sex) for k in pair]
        ranked += sorted((k for k in pool if k not in ranked), key=order)
        for i, voice in enumerate(ranked):
            number = 1 if i < 2 else 2 if i < 4 else 3
            if number == 1 or casting == "core":
                jobs.append((number, rank, group, voice, line))
    for group, line in mine:
        for voice in ("player_f", "player_m"):
            jobs.append((1, 4, group, voice, line))
    jobs.sort(key=lambda j: (j[0], j[1], j[3], j[2], j[4]["id"]))
    return jobs


def spoken(line):
    """The words as given to the voice: no shouting letters or quote marks, a breath at a dash."""
    text = line.get("say") or line["t"]
    text = re.sub(r"\b[A-Z]{2,}\b", lambda m: m.group(0) if m.group(0) in ("ID", "OK", "TV", "AC") else m.group(0).lower(), text)
    text = re.sub(r"\s*—$", ",", text).replace("—", ", ")          # (cut off: the voice stays up)
    text = text.replace('"', "").replace(" -- ", ", ").replace("[[", "").replace("]]", "")
    text = re.sub(r"^K\b", "Kay", text)
    return text if text[-1] in ".?!," else text + "."


def pitched(audio, ratio):
    if abs(ratio - 1) < 0.005:
        return audio
    out = subprocess.run([FFMPEG, "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                          "-af", f"asetrate={round(RATE * ratio)},aresample={RATE}", "-f", "f32le", "-"],
                         input=audio.astype("<f4").tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype="<f4").copy()


SHOUT = float(os.environ.get("KERBSIDE_SHOUT", "1"))          # how far a shout is raised: 0 leaves it as the voice says it


def shouted(line):
    """How much of a line is shouted, 0 to 1: the voice reads "Run!" as evenly as "Run." (measured, docs/163)."""
    ends = re.findall(r"[.?!]+", line.get("t") or line["say"])
    return sum("!" in e for e in ends) / len(ends) if ends else 0.0


def raised(audio, up=1.18, formant=1.04, bright=7.0, press=2.0):
    """A line said as a shout: higher, with the mouth's own shape kept (else it is a chipmunk), brighter, pressed. Its length stays."""
    n, hop = 1024, 256
    win = np.hanning(n + 1)[:-1]
    x = np.concatenate([np.zeros(n), audio.astype(np.float64), np.zeros(n)])
    at = np.arange(0, len(x) - 1, up)                                       # (faster: higher and shorter)
    y = np.interp(at, np.arange(len(x)), x)
    # Back to its length: overlapping pieces, each laid where it fits the one before best.
    out, weight, size = np.zeros(len(x) + n), np.zeros(len(x) + n), len(x)
    tail = None
    for o in range(0, size - n, hop):
        p, seek = int(o / up), 160
        if tail is not None:
            lo = max(0, p - seek); part = y[lo:p + seek + n - hop]
            if len(part) >= len(tail) + 8:
                score = np.correlate(part, tail, "valid"); e = np.sqrt(np.convolve(part * part, np.ones(len(tail)), "valid") + 1e-9)
                p = lo + int(np.argmax(score / e))
        piece = y[p:p + n]
        if len(piece) < n: piece = np.pad(piece, (0, n - len(piece)))
        out[o:o + n] += piece * win; weight[o:o + n] += win
        tail = y[p + hop:p + n]
        if len(tail) < n - hop: tail = np.pad(tail, (0, n - hop - len(tail)))
    y = out[:size] / np.maximum(weight[:size], 0.3)
    # The spectrum's outline put back to where it was (nearly: a shout opens the mouth), and tilted up.
    f = np.fft.rfftfreq(n, 1 / RATE); tilt = np.interp(f, [0, 300, 900, 2500, 5000, 9000, 12000], [-4, -2, 0, bright, bright * 0.8, 1, 0])
    out, weight = np.zeros(size + n), np.zeros(size + n); lift = int(RATE * 0.0016)
    for o in range(0, size - n, hop):
        S = np.fft.rfft(y[o:o + n] * win); logm = np.log(np.abs(S) + 1e-7)
        c = np.fft.irfft(logm); c[lift:-lift] = 0; env = np.fft.rfft(c).real
        want = np.interp(f * up / formant, f, env)                            # (the outline moved down again)
        g = np.clip(want - env, -2.5, 2.5) + tilt * np.log(10) / 20
        out[o:o + n] += np.fft.irfft(S * np.exp(g)) * win; weight[o:o + n] += win * win
    z = out[:size] / np.maximum(weight[:size], 0.1); z = z[n:-n]
    z = z / (np.abs(z).max() + 1e-9); return (np.tanh(z * press) / np.tanh(press)).astype(np.float32)


def loudness(audio):
    """ITU-R BS.1770 gated loudness of a mono clip (K-weighting applied in the spectrum)."""
    n = max(len(audio), RATE // 2)
    freq = np.fft.rfftfreq(2 * n, 1 / RATE)
    z = np.exp(-2j * np.pi * freq / 48000)

    def biquad(b, a):
        return (b[0] + b[1] * z + b[2] * z * z) / (1 + a[0] * z + a[1] * z * z)

    weight = (biquad((1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, 0.73248077421585))
              * biquad((1.0, -2.0, 1.0), (-1.99004745483398, 0.99007225036621)))
    heard = np.fft.irfft(np.fft.rfft(audio, 2 * n) * weight)[: len(audio)]
    block, step = int(0.4 * RATE), int(0.1 * RATE)
    power = np.array([np.mean(heard[i:i + block] ** 2) for i in range(0, max(1, len(heard) - block + 1), step)])
    level = -0.691 + 10 * np.log10(power + 1e-12)
    power = power[level > -70]
    if not len(power):
        return -70.0
    level = -0.691 + 10 * np.log10(power)
    power = power[level > -0.691 + 10 * np.log10(power.mean()) - 10]
    return float(-0.691 + 10 * np.log10(power.mean()))


def rings_out(rms, floor, k):
    """Where the last word is over (hundredths of a second), from where it was heard to end: it rings out for up to 0.9 s,
    and a t, k or x at its end is a short silence and then a sound ("asked", "six", "look")."""
    end = k
    while k < len(rms) and k < end + 90:
        if rms[k] <= floor:
            ahead = [i for i in range(k, min(len(rms), k + 14)) if rms[i] > floor * 1.6] if k < end + 35 else []
            if not ahead:
                break
            k = ahead[0]
        k += 1
    return k


def levelled(audio, lufs):
    """At ``lufs``, no peak above the ceiling: turned down for the few thousandths of a second around it, not bent over."""
    from numpy.lib.stride_tricks import sliding_window_view as windows
    n, up, raw = int(.004 * RATE) | 1, 0.0, audio
    for _ in range(6):
        up += lufs - loudness(audio)
        audio = raw * 10 ** (up / 20)
        need = np.minimum(1, PEAK / np.maximum(np.abs(audio), 1e-6))
        low = windows(np.pad(need, n - 1, constant_values=1), n).min(1)          # (the least within reach, then smoothed over the same reach)
        audio = audio * windows(low, n).mean(1)[:len(raw)]
        if abs(loudness(audio) - lufs) < .1:
            break
    return audio


def finish(audio, words, lufs=None):
    """Trim the silence, level it, and read the jaw off what is left."""
    hop = RATE // 100
    rms = np.array([np.sqrt(np.mean(audio[i:i + hop] ** 2)) for i in range(0, len(audio), hop)])
    loud = np.nonzero(rms > max(0.004, rms.max() * 0.02))[0]
    if not len(loud):
        raise ValueError("silent")
    head, tail = max(0, loud[0] * hop - int(0.03 * RATE)), min(len(audio), (loud[-1] + 1) * hop + int(0.08 * RATE))
    audio = audio[head:tail].copy()
    words = [[w, round(max(0.0, t - head / RATE), 2)] for w, t in words]
    if lufs is not None:
        audio = levelled(audio, lufs)
    else:
        audio *= 10 ** ((LUFS - loudness(audio)) / 20)
        # (A peak above the ceiling is bent over, not the whole clip turned down.)
        knee = 0.7
        over = np.abs(audio) > knee
        audio[over] = np.sign(audio[over]) * (knee + (PEAK - knee) * np.tanh((np.abs(audio[over]) - knee) / (PEAK - knee)))
    fade = int(0.008 * RATE)
    audio[:fade] *= np.linspace(0, 1, fade)
    audio[-fade:] *= np.linspace(1, 0, fade)
    step = RATE // JAW_FPS
    energy = np.array([np.sqrt(np.mean(audio[i:i + step] ** 2)) for i in range(0, len(audio), step)])
    top = np.percentile(energy, 95) or 1.0
    jaw = np.clip((energy / top - 0.08) / 0.92, 0, 1) ** 0.7 * 9
    for word, start in words:        # (lips meet for m, b and p)
        frame = int(start * JAW_FPS)
        if word[:1].lower() in "mbp" and frame < len(jaw):
            jaw[frame] = min(jaw[frame], 1)
    jaw[-1] = 0
    return audio, {"jaw": "".join(str(int(round(v))) for v in jaw), "words": words}


def disk_is_low():
    return shutil.disk_usage("/").free < 2.5e9


def wait_for_disk():
    while disk_is_low():
        print("system disk under 2.5 GB free: waiting", flush=True)
        time.sleep(60)


def wav_of(voice, line):
    return BIG / "wav" / voice / f"{line['id']}.wav"


def synth(args):
    jobs = [j for j in jobs_for_script() if j[0] <= args.upto and (not args.only or j[2].startswith(tuple(args.only.split(","))))]
    todo = [j for j in jobs if not wav_of(j[3], j[4]).with_suffix(".json").exists()]
    part, parts = (int(n) for n in os.environ.get("KERBSIDE_PART", "0/1").split("/"))
    todo, until = todo[part::parts], float(os.environ.get("KERBSIDE_UNTIL", "inf"))
    if args.limit:
        todo = todo[:: max(1, len(todo) // args.limit)][: args.limit]
    print(f"{len(jobs)} clips wanted, {len(todo)} to record", flush=True)
    if not todo:
        return
    wait_for_disk()          # (before the model is in memory: it is what swaps)
    import torch
    from kokoro import KModel, KPipeline
    torch.set_num_threads(2)
    model = KModel(repo_id="hexgrad/Kokoro-82M").to("cuda" if torch.cuda.is_available() else "cpu").eval()
    pipes = {c: KPipeline(lang_code=c, repo_id="hexgrad/Kokoro-82M", model=model) for c in "ab"}
    start, seconds = time.time(), 0.0
    for n, (_, _, _, voice, line) in enumerate(todo):
        if time.time() > until:
            print(f"out of time at {n} of {len(todo)}", flush=True)
            break
        if n % 50 == 0:
            # A synth that sat waiting would hold its 1.6 GB in swap: it stops instead, and
            # is run again (status 3) when there is room.
            if disk_is_low():
                sys.exit(3)
            if n:
                print(f"{n}/{len(todo)}  {seconds / 60:.1f} min of audio in {(time.time() - start) / 60:.1f} min", flush=True)
        kokoro, _, _, pitch, speed, _ = VOICES[voice]
        types = line.get("who", {}).get("types")
        speed *= TYPE_VOICE[types[0]][1] if types else 1.0
        chunks, words, at = [], [], 0.0
        for result in pipes[kokoro[0]](spoken(line), voice=kokoro, speed=speed / pitch):
            audio = result.audio.cpu().numpy()
            for token in result.tokens or []:
                if token.start_ts is not None and re.search(r"\w", token.text):
                    words.append([token.text, at + token.start_ts])
            chunks.append(audio)
            at += len(audio) / RATE
        audio = pitched(np.concatenate(chunks).astype(np.float32), pitch)
        much = shouted(line) * SHOUT
        if much:
            audio = raised(audio, 1 + 0.18 * much, 1 + 0.04 * much, 7 * much, 1 + much)
        audio, meta = finish(audio, [[w, t / pitch] for w, t in words])
        path = wav_of(voice, line)
        path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(path, audio, RATE, subtype="PCM_16")
        path.with_suffix(".json").write_text(json.dumps(meta, separators=(",", ":")))
        seconds += len(audio) / RATE
    print(f"done: {len(todo)} clips, {seconds / 60:.1f} min of audio in {(time.time() - start) / 60:.1f} min", flush=True)


def pack(args):
    groups = {}
    for _, _, group, voice, line in jobs_for_script():
        if wav_of(voice, line).with_suffix(".json").exists():
            groups.setdefault((group, voice), {})[line["id"]] = wav_of(voice, line)
    out = BIG / "packs"
    out.mkdir(parents=True, exist_ok=True)
    packs, kept = [], {INDEX.name}
    gap = np.zeros(int(0.15 * RATE), dtype=np.float32)
    for (group, voice), clips in sorted(groups.items()):
        parts, size = [[]], 0.0
        for ident, path in sorted(clips.items()):
            length = sf.info(path).duration
            if parts[-1] and size + length > PACK_S:
                parts.append([])
                size = 0.0
            parts[-1].append((ident, path))
            size += length
        for number, part in enumerate(parts):
            name = f"{group}.{voice}.{number}"
            ids, at, sound, meta, now = [], [], [], {}, 0.0
            for ident, path in part:
                audio = sf.read(path, dtype="float32")[0]
                ids.append(ident)
                at.extend([round(now, 3), round(len(audio) / RATE, 3)])
                meta[ident] = json.loads(path.with_suffix(".json").read_text())
                sound.extend([audio, gap])
                now += (len(audio) + len(gap)) / RATE
            packs.append({"name": name, "voice": voice, "ids": ids, "at": at})
            kept.update({f"{name}.webm", f"{name}.json", f"{name}.ul"})
            stamp = hashlib.sha1("".join(f"{i}{p.stat().st_mtime_ns}" for i, p in part).encode()).hexdigest()
            sidecar, webm = out / f"{name}.json", out / f"{name}.webm"
            if webm.exists() and sidecar.exists() and json.loads(sidecar.read_text()).get("_stamp") == stamp:
                continue
            wait_for_disk()
            subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                            "-c:a", "libopus", "-b:a", "24k", "-application", "voip", str(webm)],
                           input=np.concatenate(sound).astype("<f4").tobytes(), check=True)
            sidecar.write_text(json.dumps({"_stamp": stamp, **meta}, separators=(",", ":")))
    for path in out.iterdir():
        if path.name not in kept:
            path.unlink()
    voices = {k: {"kokoro": v[0], "sex": v[1], "age": v[2], "pitch": v[3], "speed": v[4],
                  **({v[5]: True} if v[5] != "extra" else {})} for k, v in VOICES.items()}
    head = {"version": 1, "jaw_fps": JAW_FPS, "voices": voices}
    body = json.dumps({**head, "packs": packs}, separators=(",", ":"))
    (out / INDEX.name).write_text(body + "\n")  # (the published index is publish.py's to write)
    total = sum(p.stat().st_size for p in out.glob("*.webm"))
    biggest = max((p.stat().st_size for p in out.glob("*.webm")), default=0)
    clips = sum(len(p["ids"]) for p in packs)
    minutes = sum(sum(p["at"][1::2]) for p in packs) / 60
    print(f"{clips} clips, {minutes:.1f} min, {len(packs)} packs, {total / 1e6:.1f} MB (largest {biggest / 1e3:.0f} KB), index {len(body) / 1e3:.0f} KB")


def check(args):
    bad, count, levels = [], 0, []
    lines = {(v, l["id"]): l for _, _, _, v, l in jobs_for_script()}
    for (voice, ident), line in lines.items():
        path = wav_of(voice, line)
        if not path.with_suffix(".json").exists():
            continue
        audio = sf.read(path, dtype="float32")[0]
        count += 1
        length, words = len(audio) / RATE, len(line.get("t", line.get("say")).split())
        level = loudness(audio)
        levels.append(level)
        per = length / words
        why = []
        if np.abs(audio).max() > 0.99:
            why.append("clips")
        if level < -24 or level > -17:
            why.append(f"{level:.1f} LUFS")
        if length < 0.2 or length > 1.2 + words * 0.75 or (words > 6 and per < 0.17):
            why.append(f"{length:.1f}s for {words} words")
        if why:
            bad.append(f"{voice} {ident} {', '.join(why)}: {line['t'][:60]}")
    print(f"{count} clips, median {np.median(levels):.1f} LUFS, {len(bad)} to look at")
    print("\n".join(bad[:30]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("what", choices=["synth", "pack", "check", "count"])
    parser.add_argument("--upto", type=int, default=1)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--only", default="")
    args = parser.parse_args()
    if args.what == "count":
        jobs = jobs_for_script()
        for n in (1, 2, 3):
            part = [j for j in jobs if j[0] == n]
            print(n, len(part), "clips,", sum(len(spoken(j[4]).split()) for j in part), "words")
    else:
        {"synth": synth, "pack": pack, "check": check}[args.what](args)
