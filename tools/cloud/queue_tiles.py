"""Keeps Kaggle's five free CPU sessions full: starts the next set of tiles as one ends, tries a failed one once more.

    python tools/cloud/queue_tiles.py <folder>        folder/queue.json: {"name", "sha", "sets": [...]}
"""

import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import kaggle_tiles as k

where = Path(sys.argv[1])


def word(ref: str) -> str:
    m = re.search(r"KernelWorkerStatus\.(\w+)", k.cli("kernels", "status", ref, timeout=120))
    return m.group(1) if m else "?"


while True:
    q = json.loads((where / "queue.json").read_text())
    book = where / "jobs.json"
    jobs = json.loads(book.read_text()) if book.exists() else {}
    states = {key: j.get("ended") or word(j["ref"]) for key, j in jobs.items()}
    for key, s in states.items():
        if s in ("COMPLETE", "ERROR", "CANCEL_ACKNOWLEDGED") and not jobs[key].get("ended"):
            jobs[key]["ended"] = s
            print(time.strftime("%H:%M"), key, jobs[key]["tiles"], s, flush=True)
    book.write_text(json.dumps(jobs, indent=1))
    going = sum(s not in ("COMPLETE", "ERROR", "CANCEL_ACKNOWLEDGED") for s in states.values())
    todo = []
    for i, tiles in enumerate(q["sets"], 1):
        runs = [j for key, j in jobs.items() if j["set"] == i]
        if not runs or (len(runs) == 1 and runs[0].get("ended") not in (None, "COMPLETE")):
            todo.append((i, tiles, len(runs) + 1))
    if not todo and not going:
        print(time.strftime("%H:%M"), "all sets ended", flush=True)
        break
    for i, tiles, n in todo[:max(0, 5 - going)]:
        key = f"{q['name']}-{i}-{n}"
        k.start(where, key, q["sha"], [tiles])
        jobs = json.loads(book.read_text())
        made = jobs.pop(f"{key}-1")
        if "successfully pushed" in made["said"]:
            jobs[f"{key}-1"] = {**made, "set": i}
        book.write_text(json.dumps(jobs, indent=1))
        if "successfully pushed" not in made["said"]:
            break
    time.sleep(60)
