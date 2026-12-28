"""The invented people themselves (docs/185), on Kaggle's two cards: run by qwen_kaggle.py, in this order.

    CARD=0 refs.py <folder> anchors     every voice of need.json made up several times over, saying something calm
    refs.py <folder> choose             one of them each: pitched as somebody of that sex and age, and unlike all the others
    CARD=0 refs.py <folder> moods       that person in each mood they are needed in, several times over; the best kept
    refs.py <folder> join               refs/refs.json
    refs.py <folder> stronger           "robbed" and "clipped" from the clips of the people before the remake (old/): more acted, less steady
    refs.py <folder> settle             after a remake (redo.json) said both ways: from the mood's clip, or from the calm one told how
"""
import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sliders as S  # noqa: E402

AT = Path(sys.argv[1])
TRIES, SAID, MADE, AGAIN = 12, 8, 3, 16          # (anchors; a mood said from the anchor; made up again from the description; a remade mood)
WRONG, NEAREST, FLOOR = 2.0, .035, .45          # (a semitone from where the mood should be costs this much likeness)
#: The pitch of people's ordinary talk (Hz), by sex and age.
RANGE = {("m", "young"): (95, 155), ("m", "adult"): (85, 150), ("m", "old"): (85, 155), ("f", "young"): (175, 255), ("f", "adult"): (165, 240), ("f", "old"): (165, 240), ("f", "child"): (230, 340), ("m", "child"): (220, 330)}
ENOUGH, ROUNDS = 4, 4          # (tries in range to choose among; how often it is asked again for them)
card, cards = int(os.environ.get("CARD", "0")), int(os.environ.get("CARDS", "2"))


def needed():
    """{voice: [moods with a reference of their own]}"""
    table, need = S.table(), {}
    for voice, moment in json.loads((AT / "need.json").read_text()):
        m = table["moments"][moment].get("ref", moment)
        need.setdefault(voice, set())
        if m != "calm":
            need[voice].add(m)
    return table, {v: sorted(q) for v, q in need.items()}


def hearing(ears, Q):
    def heard(clips, texts):
        low = Q.Ears.low(clips)
        said, got = ears.text(low, texts), []
        for a, l, h, x in zip(clips, low, said, texts):
            b, words, _ = Q.tidy(a, ears.words(l, x))
            got.append((b, Q.wrong(x, h) + (.5 if Q.fault(x, b, words, h) else 0), Q.pitch(b)))
        return got, np.array(ears.who(Q.Ears.low([b for b, _, _ in got])))
    return heard


def anchors():
    import torch
    import qwen_voice as Q
    table, need = needed()
    torch.manual_seed(1226 + card)
    t0, heard, d, out = time.time(), hearing(Q.Ears(), Q), Q.Maker("VoiceDesign"), AT / "tries"
    out.mkdir(exist_ok=True)
    for voice in sorted(need)[card::cards]:
        lo, hi = RANGE[table["voices"][voice]["sex"], table["voices"][voice]["age"]]
        got, e, more = [], [], ""
        for _ in range(ROUNDS):
            g, x = heard(d.design([Q.ANCHOR] * TRIES, [S.told(table, voice, "calm") + more] * TRIES), [Q.ANCHOR] * TRIES)
            got, e = got + g, [*e, *x]
            if sum(lo <= h <= hi and w <= .1 for _, w, h in got) >= min(ENOUGH, TRIES):
                break
            more = " The voice is low and relaxed." if np.median([h for _, _, h in got]) > hi else " The voice is light."
        np.savez(out / f"{voice}.npz", e=np.array(e), wrong=[w for _, w, _ in got], hz=[h for _, _, h in got], n=[len(a) for a, _, _ in got], sound=np.concatenate([a for a, _, _ in got]))
        print(f"[{time.time() - t0:.0f}s {card}] {voice}: {[round(h) for _, _, h in got]} Hz, {sum(w > .1 for _, w, _ in got)} wrong, {np.median([len(a) for a, _, _ in got]) / Q.RATE:.1f} s", flush=True)


def choose():
    table, _ = needed()
    all_ = {p.stem: np.load(p) for p in sorted((AT / "tries").glob("*.npz"))}
    names, cost = list(all_), {}
    for v, q in all_.items():
        lo, hi = RANGE[table["voices"][v]["sex"], table["voices"][v]["age"]]
        off = [max(0, np.log2(lo / max(40, h)), np.log2(max(40, h) / hi)) * 12 for h in q["hz"]]
        cost[v] = WRONG * q["wrong"] + .08 * np.array(off) + .5 * (np.array(off) > 0)
    pick = {v: int(np.argmin(cost[v])) for v in names}
    for _ in range(12):
        for v in names:
            others = np.array([all_[u]["e"][pick[u]] for u in names if u != v])
            near = all_[v]["e"] @ others.T
            pick[v] = int(np.argmin(cost[v] + near.max(1) + .3 * near.mean(1)))
    out, refs = AT / "refs", {}
    out.mkdir(exist_ok=True)
    e = np.array([all_[v]["e"][pick[v]] for v in names])
    near = e @ e.T - 9 * np.eye(len(e))
    for i, v in enumerate(names):
        q, k = all_[v], pick[v]
        end = np.cumsum(q["n"])
        sf.write(out / f"{v}.flac", q["sound"][end[k] - q["n"][k]:end[k]], S.RATE)
        refs[v] = {"e": [round(float(x), 5) for x in e[i]], "hz": round(float(q["hz"][k])), "wrong": round(float(q["wrong"][k]), 2)}
        lo, hi = RANGE[table["voices"][v]["sex"], table["voices"][v]["age"]]
        refs[v]["fits"] = bool(lo <= q["hz"][k] <= hi)
        print("ok " if refs[v]["fits"] else "OUT", v, refs[v]["hz"], f"Hz (meant {lo} to {hi}), wrong", refs[v]["wrong"], "nearest to", names[int(near[i].argmax())], round(float(near[i].max()), 2))
    (out / "refs.json").write_text(json.dumps({"anchors": refs, "moments": {}}))
    print(f"pitch: {sum(q['fits'] for q in refs.values())} of {len(refs)} voices where they are meant to be")


def moods():
    import torch
    import qwen_voice as Q
    table, need = needed()
    known = json.loads((AT / "refs" / "refs.json").read_text())
    refs, redo = known["anchors"], AT / "redo.json"
    torch.manual_seed(2612 + card + 100 * redo.exists())
    names = list(refs)
    M = np.array([refs[v]["e"] for v in names])
    t0, heard, out, tries, share = time.time(), hearing(Q.Ears(), Q), AT / "refs", {}, {}
    todo = [(v, m) for v in sorted(need)[card::cards] for m in need[v]]
    if redo.exists():          # (more tries of those that were taken for somebody else)
        todo = [tuple(q) for q in json.loads(redo.read_text())][card::cards]
    run = lambda m: table["moments"][m]["run"]          # noqa: E731

    def score(v, m, e, w, h):
        """Like themselves and like nobody else, said right, and moved in pitch as the mood should be."""
        up, to = np.log2(max(60, h) / max(60, refs[v]["hz"])) * 12, M @ e
        i = names.index(v)
        return float(to[i] - .5 * max(0, np.delete(to, i).max() - to[i] + .1) - WRONG * w - NEAREST * min(6, abs(up - table["moments"][m].get("lift", 0)))), float(to[i]), up

    def add(how, list_, make):
        for i in range(0, len(list_), 24):
            part = list_[i:i + 24]
            got, e = heard(make(part), [run(m) for _, m in part])
            for (v, m), (a, w, h), x in zip(part, got, e):
                s, like, up = score(v, m, x, w, h)
                tries.setdefault((v, m), []).append((s, like, up, w, how, a))

    if redo.exists():
        old = [q for q in todo if (out / f"{q[0]}.{q[1]}.flac").exists()]
        add("before", old, lambda part: [sf.read(out / f"{v}.{m}.flac", dtype="float32")[0] for v, m in part])
    else:
        d = Q.Maker("VoiceDesign")
        add("made", [q for q in todo for _ in range(MADE)], lambda part: d.design([run(m) for _, m in part], [S.told(table, v, m) for v, m in part]))
        del d
        torch.cuda.empty_cache()
    b = Q.Maker("Base")
    p = {v: b.prompt(sf.read(out / f"{v}.flac", dtype="float32")[0], Q.ANCHOR) for v in {v for v, _ in todo}}
    for heat in (.9, 1.1):
        add("said", [q for q in todo for _ in range((AGAIN if redo.exists() else SAID) // 2)], lambda part: b.say([run(m) for _, m in part], [p[v] for v, _ in part], [S.told(table, v, m) for v, m in part], 13, heat))
    for (v, m), all_ in tries.items():
        _, like, up, w, how, a = max(all_, key=lambda q: q[0] - (1 if q[1] < FLOOR else 0))
        ok = like >= FLOOR and w < .3
        if ok:          # (else the mood is told in words from the anchor)
            sf.write(out / f"{v}.{m}.flac", a, S.RATE)
        share[f"{v}.{m}"] = {"text": run(m), "like": round(like, 3), "up": round(float(up), 1), "how": how if ok else "told", "of": {k: round(float(np.mean([q[1] for q in all_ if q[4] == k])), 2) for k in {q[4] for q in all_}}}
    (out / f"share-{card}.json").write_text(json.dumps(share))
    print(f"[{time.time() - t0:.0f}s {card}] {len(todo)} moods; {b.spent:.0f} s for {b.made:.0f} s of sound; too big {b.full} times", flush=True)


def join():
    out = AT / "refs"
    refs = json.loads((out / "refs.json").read_text())
    for path in sorted(out.glob("share-*.json")):
        refs["moments"].update(json.loads(path.read_text()))
        path.unlink()
    (out / "refs.json").write_text(json.dumps(refs))
    by = {}
    for k, q in refs["moments"].items():
        by.setdefault(k.split(".")[1], []).append(q)
    for m, l in by.items():
        print(f"{m:9s} like {np.mean([q['like'] for q in l]):.2f} (lowest {min(q['like'] for q in l):.2f}), up {np.mean([q['up'] for q in l]):+.1f} semitones, " + ", ".join(f"{h} {sum(q['how'] == h for q in l)}" for h in ("said", "made", "before", "told")), "| all tries:", {h: round(float(np.mean([q["of"][h] for q in l if h in q["of"]])), 2) for h in ("made", "before", "said") if any(h in q["of"] for q in l)})


def settle():
    """Each remade mood in the way its test lines were more surely that person's; the mood's own clip where they are as good."""
    out = AT / "refs"
    refs = json.loads((out / "refs.json").read_text())
    names, table = list(refs["anchors"]), S.table()
    M, seen = np.array([refs["anchors"][v]["e"] for v in names]), {}
    for path in sorted(AT.glob("prints-*.npz")):
        way = path.stem.split("-")[1]
        for k, q in np.load(path).items():
            v, m, _ = k.split("|")
            to, i = M @ q[:-1], names.index(v)
            up = 12 * np.log2(max(60, q[-1]) / max(60, refs["anchors"][v]["hz"]))
            seen.setdefault((v, table["moments"][m].get("ref", m)), {}).setdefault(way, []).append((to[i], to[i] - np.delete(to, i).max(), up))
    total = {}
    for (v, m), ways in sorted(seen.items()):
        value = {w: np.mean([q[1] for q in l]) - .02 * abs(np.mean([q[2] for q in l]) - table["moments"][m].get("lift", 0)) for w, l in ways.items()}
        best = "told" if value.get("told", -9) > value.get("mood", -9) + .03 else "mood"
        if best == "told" and f"{v}.{m}" in refs["moments"]:
            refs["moments"][f"{v}.{m}"]["how"] = "told"
        for w, l in [*ways.items(), ("best", ways.get(best, []))]:
            total.setdefault((m, w), []).extend(l)
    (out / "refs.json").write_text(json.dumps(refs))
    for (m, w), l in sorted(total.items()):
        print(f"{m:9s} {w:5s} {len(l):4d} clips, like their own clip {np.mean([q[0] for q in l]):.2f}, named right {np.mean([q[1] > 0 for q in l]):.2f}, up {np.mean([q[2] for q in l]):+.1f} semitones")
    whole = [q for (_, w), l in total.items() if w == "best" for q in l]
    print(f"remade: named right {np.mean([q[1] > 0 for q in whole]):.2f} of {len(whole)}; told how in", sum(q["how"] == "told" for q in refs["moments"].values()), "of", len(refs["moments"]))


STRONGER = ("robbed", "clipped")


def stronger():
    """The other choice: these moods from their first clips."""
    refs, old, n = json.loads((AT / "refs" / "refs.json").read_text()), json.loads((AT / "old" / "refs" / "refs.json").read_text())["moments"], 0
    for key, q in old.items():
        voice, m = key.split(".")
        clip = AT / "old" / "refs" / f"{key}.flac"
        if m in STRONGER and voice in S.table()["voices"] and q["how"] != "told" and clip.exists():
            (AT / "refs" / clip.name).write_bytes(clip.read_bytes())
            refs["moments"][key] = q
            n += 1
    (AT / "refs" / "refs.json").write_text(json.dumps(refs))
    print(f"stronger: {n} clips of {', '.join(STRONGER)} from before the remake")


if __name__ == "__main__":
    {"anchors": anchors, "choose": choose, "moods": moods, "join": join, "settle": settle, "stronger": stronger}[sys.argv[2]]()
