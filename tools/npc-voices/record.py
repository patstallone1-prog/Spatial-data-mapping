"""One card's share of the recording, on Kaggle (docs/185): run by qwen_kaggle.py, never on this Mac.

    CARD=0 record.py <folder> first     a few lines of every voice in every mood, and the sample to be listened to
    record.py <folder> steady           how steady the voices are by those, and sample.mp3; ends with 1 where they are not
    CARD=0 record.py <folder> rest      jobs.json from the top; raw/<voice>/<id>.flac, done/<voice>/<id>.{flac,json}, log-0.jsonl
    CARD=0 record.py <folder> better    lines that came out as somebody else, each said ``tries`` times; the try most surely theirs, where it is better than before
    record.py <folder> pack             the packs (``.webm`` with its ``.json``) and their index, of what is done

Every clip is saved as it is made; it stops by itself at KERBSIDE_UNTIL, and what is not made is made by the next run.
"""
import concurrent.futures as futures
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sliders as S  # noqa: E402
import voice as VO  # noqa: E402

AT = Path(sys.argv[1])
WINDOW = 480
#: Less like the person's own clip than this, and it is somebody else (in their ordinary voice; in a mood).
KIN, KIN_MOOD = .42, .3
FULL = int(os.environ.get("KERBSIDE_BATCH", "40"))
#: The sample: six voices, one line for each of four moments.
SAMPLE = {"calm": "You want the 22. It stops right there on the corner.", "annoyed": "I was in line. You see me standing here? I was in line.",
          "robbed": "My wallet's in the bag. Take the bag. Just go. Please.", "clipped": "Are you blind? That was a red light! You almost took my legs off!"}
HEARD = ("m_walt", "f_wren", "m_ray", "f_maya", "m_sam", "f_rosa")
#: Steady enough to go on by itself: their own person named among all of them, and faults.
NAMED, FAULTS = .8, .12


def finished(raw, words, table, job):
    """What is kept of a clip: the sliders laid on it, one loudness, the jaw off the sound and the words' times."""
    speed = 1 + (S.settings(table, job["voice"], job["moment"])["speed"] - 1) * table["after"]["speed"]
    audio, meta = VO.finish(S.shaped(raw, table, job["voice"], job["moment"]), [[w, p / speed] for w, p, _ in words], table["after"]["lufs"])
    out, keep = AT / ("sample" if job["id"].startswith("sample") else "done") / job["voice"], AT / "raw" / job["voice"]
    out.mkdir(parents=True, exist_ok=True)
    keep.mkdir(parents=True, exist_ok=True)
    sf.write(out / f"{job['id']}.flac", audio, VO.RATE, subtype="PCM_16")
    sf.write(keep / f"{job['id']}.flac", np.clip(raw, -1, 1), VO.RATE, subtype="PCM_16")
    meta["m"], meta["g"] = job["moment"], job["pack"]
    (out / f"{job['id']}.json").write_text(json.dumps(meta, separators=(",", ":")))
    return len(audio) / VO.RATE


def first(jobs):
    """The lines sent (three or more of some length for every voice in a mood), and the sample."""
    if os.environ.get("KERBSIDE_WAY"):
        return jobs
    return [{"voice": v, "id": f"sample.{m}", "text": x, "moment": m, "pack": "sample"} for v in HEARD for m, x in SAMPLE.items()] + jobs


def main(what):
    import torch
    import qwen_voice as Q
    card, cards, until, t0 = int(os.environ["CARD"]), int(os.environ.get("CARDS", "2")), float(os.environ["KERBSIDE_UNTIL"]), time.time()
    table, jobs, refs = S.table(), json.loads((AT / os.environ.get("KERBSIDE_JOBS", "jobs.json")).read_text()), json.loads((AT / "refs" / "refs.json").read_text())
    jobs = first(jobs) if what == "first" else [{**j, "told": j.get("told") or k % 2 == 0} for j in jobs[card::cards] for k in range(j["tries"])] if what == "better" else [j for j in jobs if not (AT / "done" / j["voice"] / f"{j['id']}.json").exists()]
    torch.manual_seed(int(time.time()) + card)
    ears, maker, prompts, kin = Q.Ears(), Q.Maker("Base"), {}, {k: np.array(v["e"]) for k, v in refs["anchors"].items()}
    names, everybody = list(kin), np.array(list(kin.values()))
    log, lock, prints = open(AT / f"log-{card}.jsonl", "a"), threading.Lock(), {}

    def prompt(voice, moment, told=False):
        """What it is said from, and what is said of it in words (only where the mood has no clip of its own)."""
        m = table["moments"][moment].get("ref", moment)
        key = voice if m == "calm" or told or os.environ.get("KERBSIDE_WAY") == "told" or refs["moments"].get(f"{voice}.{m}", {"how": "told"})["how"] == "told" else f"{voice}.{m}"
        if key not in prompts:
            prompts[key] = maker.prompt(sf.read(AT / "refs" / f"{key}.flac", dtype="float32")[0], Q.ANCHOR if key == voice else refs["moments"][key]["text"])
        return prompts[key], S.told(table, voice, moment) if key == voice and m != "calm" else None

    best = {}          # (better: the best try so far of each line)
    n = {"made": 0, "bad": 0, "again": 0, "speech": 0.0, "heard": 0.0, "size": FULL}
    ear, pool, waits, kept = futures.ThreadPoolExecutor(1), futures.ThreadPoolExecutor(2), [], set()

    def hear(part, text, w, last):
        """Heard while the next batch is being said; what will not do is returned."""
        t, low, left = time.time(), Q.Ears.low(w), []
        said = ears.text(low, text)
        laid = [Q.tidy(a, ears.words(l, x)) for a, l, x in zip(w, low, text)]
        long = [i for i, (a, _, _) in enumerate(laid) if len(a) > 1.3 * VO.RATE]
        who = dict(zip(long, ears.who(Q.Ears.low([laid[i][0] for i in long]))))
        for i, (j, x, h, (raw, words, cut)) in enumerate(zip(part, text, said, laid)):
            why, like = Q.fault(x, raw, words, h), float(who[i] @ kin[j["voice"]]) if i in who else None
            if not why and like is not None and like < (KIN if table["moments"][j["moment"]].get("ref", j["moment"]) == "calm" else KIN_MOOD):
                why = "another voice"
            nearest = names[int((everybody @ who[i]).argmax())] if i in who else None
            if what == "better":
                log.write(json.dumps({"v": j["voice"], "id": j["id"], "m": j["moment"], "why": why, "try": True, "told": j["told"], "s": round(len(raw) / VO.RATE, 2), **({"like": round(like, 3), "as": nearest} if like is not None else {})}) + "\n")
                to = everybody @ who[i] if i in who else None
                sure = 0.0 if to is None else float(like - np.delete(to, names.index(j["voice"])).max())
                if not why and (nearest in (None, j["voice"]) or like > j.get("like", 0) + .05) and sure > best.get((j["voice"], j["id"]), (-9,))[0]:
                    best[j["voice"], j["id"]] = (sure, raw, words, cut, j, like, nearest)
                continue
            # (Good, but nearer to somebody else: said once more, and the first is kept unless the second is better.)
            key, other = (j["voice"], j["id"]), what == "rest" and not why and nearest not in (None, j["voice"])
            use = not why and not (key in kept and other)
            log.write(json.dumps({"v": j["voice"], "id": j["id"], "m": j["moment"], "why": why, "last": last, "use": use, **({"way": os.environ["KERBSIDE_WAY"]} if os.environ.get("KERBSIDE_WAY") else {}), "s": round(len(raw) / VO.RATE, 2), "cut": cut, "words": len(x.split()), **({"like": round(like, 3), "as": nearest} if like is not None else {}), **({"heard": h, "text": x} if why else {})}) + "\n")
            if what == "first" and i in who:
                prints[f"{j['voice']}|{j['moment']}|{j['id']}"] = np.append(who[i], Q.pitch(raw))
            if key in kept:
                if use:
                    waits.append(pool.submit(finished, raw, words, table, j))
            elif why and not last:
                left.append(j)
            elif why:
                n["bad"] += 1
                if j["id"].startswith("sample") and why == "another voice":          # (heard in the sample all the same, and marked there)
                    waits.append(pool.submit(finished, raw, words, table, j))
            else:
                n["made"] += 1
                n["speech"] += len(raw) / VO.RATE
                waits.append(pool.submit(finished, raw, words, table, j))
                if other and not last:
                    kept.add(key)
                    left.append(j)
        log.flush()
        n["heard"] += time.time() - t
        return left

    def go(list_, last):
        """Lines of about one length together (a batch lasts as long as its longest): said, and heard behind it."""
        list_, i, ears_on, left = sorted(list_, key=lambda j: len(j["text"])), 0, [], []
        while i < len(list_) and time.time() < until + (90 if last else 0):
            part = list_[i:i + n["size"]]
            i += len(part)
            text = [VO.spoken({"t": j["text"]}) for j in part]
            ps, full = [prompt(j["voice"], j["moment"], j.get("told", False)) for j in part], maker.full
            w = maker.say(text, [p for p, _ in ps], [q for _, q in ps] if any(q for _, q in ps) else None, 2.5 + max(len(t.split()) for t in text) * .62)
            if maker.full > full and n["size"] > 8:
                n["size"] = n["size"] * 3 // 4
            ears_on.append(ear.submit(hear, part, text, w, last))
            if len(ears_on) > 2:
                left += ears_on.pop(0).result()
        for f in ears_on:
            left += f.result()
        return left

    windows = [jobs[i:i + WINDOW] for i in range(0, len(jobs), WINDOW)][card::cards] if what == "rest" else [jobs] if what == "better" else [jobs[card::cards]]          # (better: all tries of a line on one card, which keeps the best)
    for k, window in enumerate(windows):
        if time.time() > until:
            break
        left = go(window, False)
        n["again"] += len(left)
        go(left, True)
        for _, raw, words, cut, j, like, nearest in best.values():
            n["made"] += 1
            n["speech"] += len(raw) / VO.RATE
            log.write(json.dumps({"v": j["voice"], "id": j["id"], "m": j["moment"], "why": None, "last": True, "use": True, "told": j["told"], "s": round(len(raw) / VO.RATE, 2), "cut": cut, "words": len(j["text"].split()), **({"like": round(like, 3), "as": nearest} if like is not None else {})}) + "\n")
            waits.append(pool.submit(finished, raw, words, table, j))
        log.flush()
        for f in waits:
            f.result()
        waits.clear()
        spent, made = time.time() - t0, max(1, n["made"])
        with lock:
            print(f"[{spent:.0f}s {card}] {what} {k + 1}/{len(windows)}: {n['made']} kept, {n['again']} said again, {n['bad']} left out, {n['speech'] / 60:.0f} min of speech; {spent / made:.2f} s a clip (saying {maker.spent / made:.2f}, hearing {n['heard'] / made:.2f}), {n['size']} at once", flush=True)
    if what == "first":
        way = os.environ.get("KERBSIDE_WAY")
        np.savez(AT / (f"prints-{way}-{card}.npz" if way else f"prints-{card}.npz"), **prints)


def steady():
    refs = json.loads((AT / "refs" / "refs.json").read_text())["anchors"]
    names = list(refs)
    M = np.array([refs[v]["e"] for v in names])
    rows = [(*k.split("|"), q[:-1], q[-1]) for p in sorted(AT.glob("prints-[0-9]*.npz")) for z in [np.load(p)] for k, q in z.items()]
    log = [q for p in AT.glob("log-*.jsonl") for q in map(json.loads, open(p)) if not q.get("way")]
    E = np.array([e for *_, e, _ in rows])
    who, mood = np.array([r[0] for r in rows]), np.array([r[1] for r in rows])
    G, low = E @ E.T, np.tril(np.ones((len(E), len(E)), bool), -1)
    same, other = G[(who[:, None] == who) & low], G[(who[:, None] != who) & low]
    to = E @ M.T
    own = to[np.arange(len(E)), [names.index(v) for v in who]]
    named = np.array(names)[to.argmax(1)] == who
    cut = min(np.linspace(0, .9, 181), key=lambda c: abs((same < c).mean() - (other >= c).mean()))
    print(f"{len(E)} clips of {len(names)} voices: the same person {same.mean():.3f} (lowest tenth {np.quantile(same, .1):.2f}), two people {other.mean():.3f} (highest tenth {np.quantile(other, .9):.2f}); taken for one another {((same < cut).mean() + (other >= cut).mean()) / 2:.3f}; like their own clip {own.mean():.3f}; named right among all {named.mean():.2f}")
    hz = np.array([r[4] for r in rows])
    for m in sorted(set(mood)):
        k = mood == m
        up = [12 * np.log2(h / b) for h, v in zip(hz[k], who[k]) for b in [np.median(hz[(who == v) & (mood == "calm") & (hz > 0)]) if ((who == v) & (mood == "calm") & (hz > 0)).any() else refs[v]["hz"]] if h > 0 and b > 0]
        done = [q for q in log if q["m"] == m]
        print(f"  {m:9s} {k.sum():4d} clips, like their own clip {own[k].mean():.2f}, named right {named[k].mean():.2f}, up {np.mean(up):+.1f} semitones, {np.mean([q['words'] / q['s'] for q in done if q['s'] > 0]):.2f} words a second, first tries that would not do {np.mean([bool(q['why']) for q in done if not q['last']]):.2f}")
    print("  worst voices:", ", ".join(f"{v} {own[who == v].mean():.2f}/{named[who == v].mean():.2f}" for v in sorted(set(who), key=lambda v: named[who == v].mean())[:12]))
    faults = np.mean([bool(q["why"]) for q in log if q["last"]] or [0]) * np.mean([bool(q["why"]) for q in log if not q["last"]])
    gap, sound, at, told = np.zeros(int(.55 * VO.RATE), np.float32), [], 0.0, []
    table = S.table()
    for v in HEARD:
        for m, x in SAMPLE.items():
            p = AT / "sample" / v / f"sample.{m}.flac"
            if p.exists():
                a = sf.read(p, dtype="float32")[0]
                off = any(q["v"] == v and q["id"] == f"sample.{m}" and q["last"] and q["why"] for q in log)
                told.append(f"{int(at // 60)}:{int(at % 60):02d}  {v}, {m}: {x}" + ("   (by the check too unlike this person: would be left out)" if off else ""))
                sound += [a, gap]
                at += (len(a) + len(gap)) / VO.RATE
    subprocess.run([S.FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", str(VO.RATE), "-ac", "1", "-i", "-", "-b:a", "128k", str(AT / "sample.mp3")], input=np.clip(np.concatenate(sound), -.98, .98).astype("<f4").tobytes(), check=True)
    (AT / "sample.txt").write_text("\n".join(told) + "\n")
    print(f"sample.mp3: {at:.0f} s, {len(told)} lines; left out in the end {faults:.3f}", flush=True)
    sys.exit(0 if named.mean() >= NAMED and faults <= FAULTS else 1)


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
        for i, part in enumerate(parts):
            name, at, sound, now = f"{group}.{voice}.{tag}{i}", [], [], 0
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
    {"pack": pack, "steady": steady}.get(sys.argv[2], lambda: main(sys.argv[2]))()
