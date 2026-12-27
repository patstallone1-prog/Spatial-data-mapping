"""One card's share of the recording, on Kaggle (docs/182): run by qwen_kaggle.py, never on this Mac.

    CARD=0 record.py <folder>      reads refs/, jobs.json; writes raw/<voice>/<id>.flac, done/<voice>/<id>.{flac,json}, log-0.jsonl
    record.py <folder> pack        the packs (``.webm`` with its ``.json``) and their index, of what is done

Every clip is saved as it is made; it stops by itself at KERBSIDE_UNTIL, and what is not made is made by the next run.
"""
import concurrent.futures as futures
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sliders as S  # noqa: E402
import voice as VO  # noqa: E402

AT = Path(sys.argv[1])
WINDOW, KIN = 480, .22          # (KIN: less like the person than this, and it is somebody else)
FULL = int(os.environ.get("KERBSIDE_BATCH", "48"))
#: How a voice is kept and a moment acted: "mood", said from the moment's own clip; "told", from the anchor, with the moment in words.
WAY = os.environ.get("KERBSIDE_WAY", "mood")


def finished(raw, words, table, job):
    """What is kept of a clip: the sliders laid on it, one loudness, the jaw off the sound and the words' times."""
    speed = 1 + (S.settings(table, job["voice"], job["moment"])["speed"] - 1) * table["after"]["speed"]
    audio, meta = VO.finish(S.shaped(raw, table, job["voice"], job["moment"]), [[w, p / speed] for w, p, _ in words])
    out = AT / "done" / job["voice"]
    out.mkdir(parents=True, exist_ok=True)
    sf.write(out / f"{job['id']}.flac", audio, VO.RATE, subtype="PCM_16")
    keep = AT / "raw" / job["voice"]
    keep.mkdir(parents=True, exist_ok=True)
    sf.write(keep / f"{job['id']}.flac", np.clip(raw, -1, 1), VO.RATE, subtype="PCM_16")
    meta["m"], meta["g"] = job["moment"], job["pack"]
    (out / f"{job['id']}.json").write_text(json.dumps(meta, separators=(",", ":")))
    return len(audio) / VO.RATE


def main():
    import torch
    import qwen_voice as Q
    card, cards, until, t0 = int(os.environ["CARD"]), int(os.environ.get("CARDS", "2")), float(os.environ["KERBSIDE_UNTIL"]), time.time()
    table, jobs = S.table(), json.loads((AT / "jobs.json").read_text())
    refs = json.loads((AT / "refs" / "refs.json").read_text())
    torch.manual_seed(int(time.time()))
    ears, maker, prompts, kin = Q.Ears(), Q.Maker("Base"), {}, {k: np.array(v["e"]) for k, v in refs["anchors"].items()}
    log = open(AT / f"log-{card}.jsonl", "a")

    def prompt(voice, moment):
        if voice not in prompts:
            prompts[voice] = maker.prompt(sf.read(AT / "refs" / f"{voice}.flac", dtype="float32")[0], Q.ANCHOR)
        key = f"{voice}.{moment}"
        if WAY == "told":
            return prompts[voice]
        if key not in prompts:
            prompts[key] = maker.prompt(sf.read(AT / "refs" / f"{key}.flac", dtype="float32")[0], refs["moments"][key]["text"])
        return prompts[key]

    made = bad = again = 0
    speech = heard_s = 0.0
    pool, waits = futures.ThreadPoolExecutor(3), []

    def go(part, last):
        """A batch said and heard; what will not do is returned."""
        nonlocal made, bad, speech, heard_s
        text = [VO.spoken({"t": j["text"]}) for j in part]
        w = maker.say(text, [prompt(j["voice"], j["moment"]) for j in part], [S.told(table, j["voice"], j["moment"]) for j in part] if WAY == "told" else None, 2.5 + max(len(t.split()) for t in text) * .62)
        t = time.time()
        low = Q.Ears.low(w)
        said = ears.text(low)
        left = []
        for j, x, a, l, h in zip(part, text, w, low, said):
            raw, words, cut = Q.tidy(a, ears.words(l, x))
            why = Q.fault(x, raw, words, h)
            like = None
            if not why and len(raw) > 1.3 * VO.RATE:
                like = float(ears.who(Q.Ears.low([raw]))[0] @ kin[j["voice"]])
                why = "another voice" if like < KIN else None
            log.write(json.dumps({"v": j["voice"], "id": j["id"], "m": j["moment"], "why": why, "last": last, "s": round(len(raw) / VO.RATE, 2), "cut": cut, **({"like": round(like, 3)} if like is not None else {}), **({"heard": h, "text": x} if why else {})}) + "\n")
            if why and not last:
                left.append(j)
            elif why:
                bad += 1
            else:
                made += 1
                speech += len(raw) / VO.RATE
                waits.append(pool.submit(finished, raw, words, table, j))
        log.flush()
        heard_s += time.time() - t
        return left

    def batches(list_):
        """Lines of about one length together: a batch lasts as long as its longest."""
        list_ = sorted(list_, key=lambda j: len(j["text"]))
        return [list_[i:i + FULL] for i in range(0, len(list_), FULL)]

    windows = [jobs[i:i + WINDOW] for i in range(0, len(jobs), WINDOW)][card::cards]
    for n, window in enumerate(windows):
        if time.time() > until:
            break
        left = []
        for part in batches(window):
            if time.time() > until:
                break
            try:
                left += go(part, False)
            except torch.cuda.OutOfMemoryError:
                torch.cuda.empty_cache()
                for half in (part[::2], part[1::2]):
                    left += go(half, False)
        again += len(left)
        for part in batches(left):
            if time.time() < until + 60:
                go(part, True)
        for f in waits:
            f.result()
        waits.clear()
        spent = time.time() - t0
        print(f"[{spent:.0f}s {card}] window {n + 1}/{len(windows)}: {made} kept, {again} said again, {bad} left out, {speech / 60:.0f} min of speech; {spent / max(1, made):.2f} s a clip (making {maker.spent / max(1, made):.2f}, hearing {heard_s / max(1, made):.2f})", flush=True)


def pack():
    """Packs by occasion and voice, of at most 100 s."""
    groups, out = {}, AT / "packs"
    out.mkdir(exist_ok=True)
    for path in sorted((AT / "done").glob("*/*.json")):
        meta = json.loads(path.read_text())
        groups.setdefault((meta.pop("g"), path.parent.name), []).append((path.stem, path.with_suffix(".flac"), meta))
    gap, tag = np.zeros(int(.15 * VO.RATE), np.float32), os.environ.get("KERBSIDE_TAG", "a")

    def one(item):
        (group, voice), clips = item
        parts, size, made = [[]], 0.0, []
        for clip in clips:
            length = sf.info(clip[1]).duration
            if parts[-1] and size + length > 100:
                parts.append([])
                size = 0.0
            parts[-1].append(clip)
            size += length
        for n, part in enumerate(parts):
            name, at, sound, now = f"{group}.{voice}.{tag}{n}", [], [], 0
            for _, path, _ in part:
                a = sf.read(path, dtype="float32")[0]
                at += [round(now / VO.RATE, 3), round(len(a) / VO.RATE, 3)]
                sound += [a, gap]
                now += len(a) + len(gap)
            subprocess.run([S.FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", str(VO.RATE), "-ac", "1", "-i", "-", "-c:a", "libopus", "-b:a", "28k", "-application", "voip", str(out / f"{name}.webm")],
                           input=np.concatenate(sound).astype("<f4").tobytes(), check=True)
            (out / f"{name}.json").write_text(json.dumps({i: {k: m[k] for k in ("jaw", "words")} for i, _, m in part}, separators=(",", ":")))
            moments = [m["m"] for _, _, m in part]
            made.append({"name": name, "voice": voice, "ids": [i for i, _, _ in part], "at": at, "moments": moments[0] if len(set(moments)) == 1 else moments})
        return made

    with futures.ThreadPoolExecutor(4) as pool:
        packs = [p for made in pool.map(one, sorted(groups.items())) for p in made]
    (out / "packs.json").write_text(json.dumps(packs, separators=(",", ":")))
    print(f"{sum(len(p['ids']) for p in packs)} clips in {len(packs)} packs, {sum(sum(p['at'][1::2]) for p in packs) / 3600:.2f} h, {sum(p.stat().st_size for p in out.iterdir()) / 1e6:.0f} MB", flush=True)


if __name__ == "__main__":
    pack() if sys.argv[2:] == ["pack"] else main()
