#!/usr/bin/env python3
"""The roof job, unattended: measure every building, then (only when allowed) have a model name what is left open.

    python tools/vision/roofs/driver.py run    --root .../roofs          one worker; safe to kill at any moment
    python tools/vision/roofs/driver.py watch  --root .../roofs          starts the worker again when it dies or stalls
    python tools/vision/roofs/driver.py status --root .../roofs

What is done is what is on disk: a result written whole under this revision is never made again. ``status.json`` is
rewritten at least every minute. Files looked for in the root's parent: ``kaggle.paused`` (no Kaggle work), and in the
root: ``stop`` (finish the building at hand and leave), ``read.ok`` (the director's yes to reading; without it the
driver measures and then waits, using next to no processor or memory).
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import reader  # noqa: E402

BEAT_S = 20
STALL_S = 600
IDLE_S = 60
WAITS = (15, 60, 180, 600, 1800)


def save(path: Path, text: str) -> None:
    new = path.with_name(path.name + ".new")
    new.write_text(text)
    os.replace(new, path)


def now() -> str:
    return datetime.datetime.now(datetime.UTC).strftime("%FT%TZ")


class Status:
    """status.json, kept fresh by its own thread. ``moved`` is the last real progress: the watchdog looks at it."""

    def __init__(self, path: Path, beat: float = BEAT_S):
        self.path, self.lock = path, threading.Lock()
        self.facts = {"state": "starting", "done": 0, "total": 0, "failed": 0, "rate_per_hour": None, "eta": None,
                      "last_ok": None, "pid": os.getpid(), "moved": time.time()}
        self.recent: deque = deque(maxlen=400)
        self.stopped = threading.Event()
        self.write()
        threading.Thread(target=self._beat, args=(beat,), daemon=True).start()

    def _beat(self, beat: float) -> None:
        while not self.stopped.wait(beat):
            self.write()

    def tell(self, state: str, done: int, total: int, failed: int = 0, **more) -> None:
        with self.lock:
            if state != self.facts["state"]:
                self.recent.clear()
            if done != self.facts["done"] or state != self.facts["state"]:
                self.facts["moved"] = time.time()
                self.facts["last_ok"] = now()
                self.recent.append((time.time(), done))
            rate = eta = None
            if len(self.recent) > 1 and self.recent[-1][0] > self.recent[0][0]:
                rate = (self.recent[-1][1] - self.recent[0][1]) / (self.recent[-1][0] - self.recent[0][0]) * 3600
                if rate > 0 and total > done:
                    eta = (datetime.datetime.now(datetime.UTC) + datetime.timedelta(hours=(total - done) / rate)).strftime("%FT%TZ")
            self.facts |= {"state": state, "done": done, "total": total, "failed": failed, "rate_per_hour": round(rate) if rate else None, "eta": eta} | more

    def alive(self) -> None:
        """Waiting on purpose is not a stall."""
        with self.lock:
            self.facts["moved"] = time.time()

    def write(self) -> None:
        with self.lock:
            text = json.dumps(self.facts | {"written": now()}, indent=1)
        save(self.path, text)

    def close(self) -> None:
        self.stopped.set()
        self.write()


class Breaker:
    """Each failure in a row waits longer; from the fifth on nothing is asked for half an hour at a time."""

    def __init__(self, waits=WAITS):
        self.waits, self.bad = waits, 0

    def ok(self) -> None:
        self.bad = 0

    def failed(self, asked_wait: float | None = None) -> float:
        """How long to wait now: never less than the far side asked for."""
        self.bad += 1
        return max(self.waits[min(self.bad, len(self.waits)) - 1], asked_wait or 0)


def read_all(todo: list[str], ask_one, out: Path, status: Status, stop, breaker: Breaker, sleep=time.sleep) -> dict:
    """Put each building to the model once. ``ask_one(id)`` gives the finished record; an item that cannot be
    read three times is set aside and named."""
    out.mkdir(parents=True, exist_ok=True)
    failed_path = out / "failed.json"
    failed = json.loads(failed_path.read_text()) if failed_path.exists() else {}
    left = [i for i in todo if not (out / f"{i}.json").exists() and failed.get(i, {}).get("times", 0) < 3]
    done = len(todo) - len(left)
    queue = deque(left)
    while queue and not stop():
        i = queue.popleft()
        try:
            record = ask_one(i)
        except reader.Refused as exc:
            save(failed_path, json.dumps(failed, indent=1))
            return {"done": done, "refused": str(exc)}
        except reader.Wait as exc:   # the far side's trouble, not this roof's
            queue.appendleft(i)
            wait = breaker.failed(exc.seconds)
            status.tell("waiting", done, len(todo), len(failed), why=str(exc), wait_s=round(wait))
            end = time.monotonic() + wait
            while time.monotonic() < end and not stop():
                status.alive()
                sleep(min(5, max(0.0, end - time.monotonic())))
            continue
        except Exception as exc:
            old = failed.get(i, {}).get("times", 0)
            failed[i] = {"times": old + 1, "why": f"{type(exc).__name__}: {exc}"[:200]}
            save(failed_path, json.dumps(failed, indent=1))
            if old + 1 < 3:
                queue.append(i)
            continue
        breaker.ok()
        failed.pop(i, None)
        save(out / f"{i}.json", json.dumps(record, separators=(",", ":")))
        done += 1
        status.tell("reading", done, len(todo), len(failed), why=None, wait_s=None)
    save(failed_path, json.dumps(failed, indent=1))
    return {"done": done, "failed": len(failed)}


def measured(root: Path) -> list[str]:
    return sorted(p.stem for p in (root / "roofs").glob("*.json"))


def reading(root: Path, status: Status, stop, model) -> dict:
    """Join the model's choices to the measured layouts. They go to their own folder; the measurement is not touched."""
    import ask
    import fit
    from measure import frame_for
    from windows import Store

    store, vocabulary = Store(root / "work"), fit.load()
    everyone = {b["id"]: b for b in json.loads((root / "work" / "buildings.json").read_text())["buildings"]}

    def one(i: str) -> dict:
        result = json.loads((root / "roofs" / f"{i}.json").read_text())
        if result["state"] != "measured":
            return {"building_id": i, "state": result["state"]}
        text, asked = ask.question(vocabulary, result)
        got = model.ask(ask.pictures(store, everyone[i], frame_for(everyone[i]), result), text, i)
        return {"building_id": i, "state": "read", "revision": result["revision"], "model": got["model"], "how": "read",
                "seconds": got["seconds"], **ask.read_back(got["text"], asked)}

    return read_all(measured(root), one, root / "read", status, stop, Breaker())


def run(root: Path, stand_in: float | None = None, once: bool = False) -> int:
    status = Status(root / "status.json")
    flag = root / "stop"

    def stop() -> bool:
        return flag.exists()

    try:
        import measure_run
        got = measure_run.run(root / "work", root / "roofs", None, status.tell, stop)
        if stop():
            status.tell("stopped", status.facts["done"], status.facts["total"], status.facts["failed"])
            return 0
        if stand_in is not None:
            print(reading(root, status, stop, reader.StandIn(stand_in)))
        everything = len(measured(root))
        status.tell("measured, waiting for a yes to reading", everything, everything, got.get("failed", 0))
    finally:
        status.close()
    if once or stand_in is not None:
        return 0
    # The wait is done by a fresh small process, so the maps and libraries of the measuring do not stay in memory.
    os.execv(sys.executable, [sys.executable, __file__, "idle", "--root", str(root)])


def idle(root: Path) -> int:
    """Nothing to do until someone says so: under 40 MB and one glance a minute."""
    while not (root / "stop").exists() and not (root / "read.ok").exists():
        path = root / "status.json"
        facts = json.loads(path.read_text())
        facts |= {"pid": os.getpid(), "written": now(), "moved": time.time(), "kaggle_paused": (root.parent / "kaggle.paused").exists(),
                  "nvidia_key": reader.Nvidia.ready(), "state": "measured, waiting for a yes to reading"}
        save(path, json.dumps(facts, indent=1))
        time.sleep(IDLE_S)
    return 0


def watch(root: Path, command: list[str] | None = None, stall: float = STALL_S, look: float = 15, most: int = 50) -> int:
    """Keep one worker going. Every restart is written to watchdog.jsonl with its reason."""
    command = command or [sys.executable, __file__, "run", "--root", str(root)]
    log = root / "watchdog.jsonl"
    starts = 0
    wait = 5.0
    while starts < most and not (root / "stop").exists():
        began = time.time()
        with (root / "worker.log").open("a") as out:
            child = subprocess.Popen(command, stdout=out, stderr=out)
        starts += 1
        why = None
        while why is None:
            time.sleep(look)
            if child.poll() is not None:
                if child.returncode == 0:
                    return 0
                why = f"the worker ended with {child.returncode}"
            else:
                try:
                    moved = json.loads((root / "status.json").read_text()).get("moved", began)
                except (OSError, ValueError):
                    moved = began
                if time.time() - max(moved, began) > stall:
                    why = f"no progress for {stall:.0f} s"
                    child.kill()
                    child.wait()
        wait = 5.0 if time.time() - began > 600 else min(wait * 2, 600)
        with log.open("a") as out:
            out.write(json.dumps({"at": now(), "restart": starts, "why": why, "after_s": round(time.time() - began)}) + "\n")
        time.sleep(min(wait, look * 2) if look < 5 else wait)
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("what", choices=("run", "watch", "status", "idle"))
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--stand-in", type=float, help="read with the stand-in, this many seconds a roof (a test of the machinery)")
    args = parser.parse_args()
    if args.what == "status":
        print((args.root / "status.json").read_text())
        return 0
    if args.what == "idle":
        return idle(args.root)
    return watch(args.root) if args.what == "watch" else run(args.root, args.stand_in)


if __name__ == "__main__":
    raise SystemExit(main())
