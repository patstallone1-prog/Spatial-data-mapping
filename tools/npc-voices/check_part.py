"""What came back of a recording, looked at on this machine (docs/185): python check_part.py <folder> <name> [every]

Every clip is looked at: silence inside, cut off, clipping, its jaw and words, as long as the index says; the loudness of
every n-th. What will not do goes in again.json, and a later part says it again. Who it is and whether the words are right was judged where it was made (made.jsonl)."""
import collections
import json
import subprocess
import sys
import types
from pathlib import Path

import numpy as np

try:
    import soundfile  # noqa: F401
except ImportError:
    sys.modules["soundfile"] = types.ModuleType("soundfile")          # (nothing here reads with it)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice as VO  # noqa: E402

at, every = Path(sys.argv[1]) / sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 8
packs = json.loads((at / "packs" / "packs.json").read_text())
given = set(json.loads((at / "given.json").read_text())) if (at / "given.json").exists() else set()
have = {f"{p['voice']}|{i}" for p in packs for i in p["ids"]}
last, seen, out = {}, collections.defaultdict(list), collections.Counter()
for q in map(json.loads, open(at / "made.jsonl")):
    k = f"{q['v']}|{q['id']}"
    seen[k].append(q)
    if q.get("use"):
        last[k] = q
judged = [q for k, q in last.items() if k in have and "as" in q]
print(f"{len(have)} clips of {len(given)} given; {len(given - set(seen))} not come to, {len(set(seen) - have)} left out")
print(f"right person {sum(q['as'] == q['v'] for q in judged) / max(1, len(judged)):.3f} of {len(judged)} long enough to tell; like themselves {np.mean([q['like'] for q in judged]):.2f}")
by = collections.defaultdict(list)
for q in judged:
    by[q["v"]].append(q["as"] == q["v"])
print("  lowest:", ", ".join(f"{v} {np.mean(l):.2f} of {len(l)}" for v, l in sorted(by.items(), key=lambda q: np.mean(q[1]))[:6]))
print("  left out for:", dict(collections.Counter(seen[k][-1]["why"] for k in set(seen) - have)))
n, levels, bad, again, seconds = 0, [], [], [], 0.0
for p in packs:
    web, meta = at / "packs" / f"{p['name']}.webm", json.loads((at / "packs" / f"{p['name']}.json").read_text())
    seconds += sum(p["at"][1::2])
    mine = range(len(p["ids"]))
    n += len(p["ids"])
    for i in p["ids"]:
        if not meta.get(i, {}).get("jaw") or not meta[i].get("words"):
            bad.append((p["name"], i, "no jaw or words"))
    if not mine:
        continue
    a = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(web), "-ac", "1", "-ar", str(VO.RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout, "<f4")
    if len(a) / VO.RATE < p["at"][-2] + p["at"][-1] - .05:
        bad.append((p["name"], "", "pack shorter than its index"))
    for i in mine:
        x = a[int(p["at"][2 * i] * VO.RATE):int((p["at"][2 * i] + p["at"][2 * i + 1]) * VO.RATE)]
        level = VO.loudness(x) if (n + i) % every == 0 else -16
        if (n + i) % every == 0:
            levels.append(level)
        r = np.array([np.sqrt(np.mean(x[k:k + 240] ** 2)) for k in range(0, len(x) - 240, 240)])
        quiet, run, most = r < r.max() * .03, 0, 0
        for q in quiet:
            run = run + 1 if q else 0
            most = max(most, run)
        why = [w for w, yes in (("loudness", abs(level + 16) > 1.5 and len(x) > .6 * VO.RATE), ("silence", most > 120), ("cut off", r[-3:].min() > r.max() * .2), ("clipping", (np.abs(x) > 1).sum() > 24)) if yes]
        if why:
            if set(why) & {"cut off", "silence", "clipping"}:
                again.append(f"{p['voice']}|{p['ids'][i]}")
            bad.append((p["name"], p["ids"][i], f"{', '.join(why)} ({level:.1f} LUFS, {most / 100:.1f} s still)"))
(at / "again.json").write_text(json.dumps(again))          # (not counted as done: said again by a later part)
size = sum(f.stat().st_size for f in (at / "packs").iterdir())
print(f"{len(packs)} packs, {seconds / 3600:.2f} h, {size / 1e6:.0f} MB; {len(levels)} clips measured: {np.median(levels):.1f} LUFS (from {np.quantile(levels, .02):.1f} to {np.quantile(levels, .98):.1f}); {len(bad)} to look at, {len(again)} to be said again")
for b in bad[:12]:
    print("  ", *b)
