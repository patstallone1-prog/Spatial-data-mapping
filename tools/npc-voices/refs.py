"""One card's share of the invented people themselves (docs/182), on Kaggle: run by qwen_kaggle.py.

    CARD=0 refs.py <folder>     for each voice of jobs.json: its anchor, and a reference for every moment it is needed in
    refs.py <folder> join       refs/refs.json out of the cards' shares, with how alike they are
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
TRIES, MOODS = int(os.environ.get("KERBSIDE_TRIES", "8")), int(os.environ.get("KERBSIDE_MOODS", "6"))
#: What speaks against a candidate, beside being unlike the anchor: wrong words; not said in the mood it is for.
WRONG, HIGHER = 2.0, .25


def main():
    import torch
    import qwen_voice as Q
    card, cards, t0 = int(os.environ["CARD"]), int(os.environ.get("CARDS", "2")), time.time()
    table, need = S.table(), {}
    for voice, moment in json.loads((AT / "need.json").read_text()):
        need.setdefault(voice, []).append(moment)
    out = AT / "refs"
    out.mkdir(exist_ok=True)
    torch.manual_seed(1226 + card)
    ears, d, share = Q.Ears(), Q.Maker("VoiceDesign"), {"anchors": {}, "moments": {}}

    def heard(clips, text):
        low = Q.Ears.low(clips)
        said, got = ears.text(low), []
        for a, l, h in zip(clips, low, said):
            b, words, _ = Q.tidy(a, ears.words(l, text))
            got.append((b, Q.wrong(text, h) + (.5 if Q.fault(text, b, words, h) else 0), Q.pitch(b)))
        return got, np.array(ears.who(Q.Ears.low([b for b, _, _ in got])))

    for voice in sorted(need)[card::cards]:
        got, e = heard(d.design([Q.ANCHOR] * TRIES, [S.told(table, voice)] * TRIES), Q.ANCHOR)
        k = int(np.argmax((e @ e.T).mean(1) - WRONG * np.array([w for _, w, _ in got])))
        sf.write(out / f"{voice}.flac", got[k][0], Q.RATE)
        anchor, hz = e[k], got[k][2]
        share["anchors"][voice] = {"e": [round(float(x), 5) for x in anchor], "hz": round(hz), "wrong": got[k][1], "s": round(len(got[k][0]) / Q.RATE, 1)}
        for i in range(0, len(need[voice]), 8 * 6 // MOODS):
            some = need[voice][i:i + 8 * 6 // MOODS]
            todo = [(m, table["moments"][m]["run"]) for m in some for _ in range(MOODS)]
            clips = d.design([r for _, r in todo], [S.told(table, voice, m) for m, _ in todo])
            for n, m in enumerate(some):
                got, e = heard(clips[n * MOODS:(n + 1) * MOODS], table["moments"][m]["run"])
                # (Pitched the way the moment goes, or near it: a fright said evenly is no fright.)
                lift = table["moments"][m].get("pitch", 0)
                off = [abs(np.log2(max(60, h) / max(60, hz)) * 12 / 6 - np.clip(lift, -1, 1.5)) for _, _, h in got]
                k = int(np.argmax(e @ anchor - WRONG * np.array([w for _, w, _ in got]) - .05 * np.minimum(off, HIGHER * 8)))
                sf.write(out / f"{voice}.{m}.flac", got[k][0], Q.RATE)
                share["moments"][f"{voice}.{m}"] = {"text": table["moments"][m]["run"], "like": round(float(e[k] @ anchor), 3), "hz": round(got[k][2]), "wrong": got[k][1], "s": round(len(got[k][0]) / Q.RATE, 1)}
        (out / f"share-{card}.json").write_text(json.dumps(share))
        mine = [share["moments"][f"{voice}.{m}"] for m in need[voice]]
        print(f"[{time.time() - t0:.0f}s {card}] {voice} {round(hz)} Hz; alike {np.mean([q['like'] for q in mine]):.2f} ({min(q['like'] for q in mine):.2f} at worst), wrong {sum(q['wrong'] > .1 for q in mine)} of {len(mine)}", flush=True)


def join():
    out, all_ = AT / "refs", {"anchored": True, "anchors": {}, "moments": {}}
    for path in sorted(out.glob("share-*.json")):
        for k, v in json.loads(path.read_text()).items():
            all_[k].update(v)
        path.unlink()
    (out / "refs.json").write_text(json.dumps(all_))
    names = list(all_["anchors"])
    e = np.array([all_["anchors"][n]["e"] for n in names])
    near = e @ e.T - 9 * np.eye(len(e))
    for i, n in enumerate(names):
        print(n, all_["anchors"][n]["hz"], "Hz, nearest to", names[int(near[i].argmax())], round(float(near[i].max()), 2))


if __name__ == "__main__":
    join() if sys.argv[2:] == ["join"] else main()
