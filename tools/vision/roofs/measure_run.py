#!/usr/bin/env python3
"""Measure roofs: a queue on disk, one light process, safe to kill at any moment.

    python tools/vision/roofs/measure_run.py --work work/ --out roofs/ [--ids a,b] [--once]

Three steps for the ground that is ready: every building looks for itself on both photographs
(``looks.jsonl``), the neighbours agree, and each building is measured and written as
``<id>.json`` and ``<id>.svg`` (atomically; a finished one is never done over unless the code's
``REVISION`` changes). A building that fails is noted and tried again at the next pass, at most three times.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import signal
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fit  # noqa: E402
import greycard  # noqa: E402
import layout  # noqa: E402
import measure  # noqa: E402
import numpy as np  # noqa: E402
from windows import Store  # noqa: E402

LIMIT_S = 60


def revision() -> str:
    here = Path(__file__).parent
    names = ("windows.py", "surface.py", "colour.py", "place.py", "greycard.py", "fit.py", "measure.py", "layout.py", "vocabulary.json")
    return hashlib.sha256(b"".join((here / n).read_bytes() for n in names)).hexdigest()[:12]


def save(path: Path, text: str) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text)
    os.replace(tmp, path)


def plain(value):
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    return value.item() if isinstance(value, np.generic) else value


class TooLong(Exception):
    pass


def _alarm(*_):
    raise TooLong(f"over {LIMIT_S} s")


def read_lines(path: Path) -> list[dict]:
    """Every whole line; a line cut short by a kill is dropped."""
    out = []
    if path.exists():
        for line in path.read_text().splitlines():
            try:
                out.append(json.loads(line))
            except ValueError:
                continue
    return out


def run(work: Path, out: Path, ids: set[str] | None = None, status=None, stop=lambda: False) -> dict:
    """One pass over the ground that is ready. ``status(state, done, total, failed)`` is told of progress."""
    out.mkdir(parents=True, exist_ok=True)
    listing = json.loads((work / "buildings.json").read_text())
    store = Store(work)
    ready = [b for b in listing["buildings"] if store.ready(b)]
    signal.signal(signal.SIGALRM, _alarm)
    looks_path = work / "looks.jsonl"
    looks = {r["id"]: r for r in read_lines(looks_path)}
    rev = revision()
    todo = [b for b in ready if b["id"] not in looks]
    with looks_path.open("a") as log:
        for n, b in enumerate(todo):
            if stop():
                return {"stopped": True}
            signal.alarm(LIMIT_S)
            try:
                row = measure.look(store, b)
                row = plain(row) if row else {"id": b["id"], "none": True}
            except Exception as exc:  # noted; the measuring step then says so for this building
                row = {"id": b["id"], "none": True, "error": f"{type(exc).__name__}: {exc}"[:200]}
            finally:
                signal.alarm(0)
            looks[b["id"]] = row
            log.write(json.dumps(row) + "\n")
            log.flush()
            if status and n % 20 == 0:
                status("looking", len(ready) - len(todo) + n, len(ready), 0)
    rows = [r for r in looks.values() if "at" in r]
    gains_path = work / "greycard.json"
    gains = json.loads(gains_path.read_text()) if gains_path.exists() else {}
    if len(gains) < 2 or any(g["blocks"] < 25 for g in gains.values()):
        gains = greycard.balance(store, listing["streets"]) or gains
        save(gains_path, json.dumps(gains, indent=1))
    power = {k: v["power"] for k, v in gains.items()}
    vocabulary = fit.load()
    failed_path = work / "failed.json"
    failures = json.loads(failed_path.read_text()) if failed_path.exists() else {}
    todo = []
    wanted = [b for b in ready if ids is None or b["id"] in ids]
    for b in ready:
        if ids is not None and b["id"] not in ids:
            continue
        path = out / f"{b['id']}.json"
        if path.exists() and json.loads(path.read_text()).get("revision") == rev:
            continue
        if failures.get(b["id"], {}).get("rev") == rev and failures[b["id"]]["times"] >= 3:
            continue
        todo.append(b)
    done = 0
    for b in todo:
        if stop():
            break
        signal.alarm(LIMIT_S)
        try:
            me = looks[b["id"]]
            if "at" not in me:
                raise ValueError(me.get("error", "no surface here"))
            result = plain(measure.measure(store, b, rows, me, vocabulary, power)) | {"revision": rev}
            save(out / f"{b['id']}.svg", layout.draw(result))
            save(out / f"{b['id']}.json", json.dumps(result, separators=(",", ":")))
            failures.pop(b["id"], None)
            done += 1
        except Exception as exc:  # one building must not stop the rest
            old = failures.get(b["id"], {})
            failures[b["id"]] = {"rev": rev, "times": old.get("times", 0) + 1 if old.get("rev") == rev else 1,
                                 "why": f"{type(exc).__name__}: {exc}"[:300]}
            save(failed_path, json.dumps(failures, indent=1))
        finally:
            signal.alarm(0)
        if status and done % 5 == 0:
            status("measuring", len(wanted) - len(todo) + done, len(wanted), len(failures))
    save(failed_path, json.dumps(failures, indent=1))
    return {"ready": len(ready), "measured": done, "failed": len(failures), "revision": rev}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--ids", help="only these buildings, comma separated")
    args = parser.parse_args()
    started = time.time()
    got = run(args.work, args.out, set(args.ids.split(",")) if args.ids else None)
    print(got, f"{time.time() - started:.0f} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
