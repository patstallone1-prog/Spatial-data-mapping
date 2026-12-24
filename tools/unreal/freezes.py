"""What the Unreal city was doing in each frame that stopped (docs/157-even-frames.md).

    python3 tools/unreal/freezes.py walk --out <dir>            # a walk with a trace, then the report
    python3 tools/unreal/freezes.py read <trace.utrace> [--out <dir>]   # the report of a trace

``walk`` runs the city with nobody at it (-game, off screen) through a tour (a stop a line, as
-KerbsideTour= reads it) with an Unreal Insights trace on. ``read`` has Insights itself read the
trace, with no window, twice: once for how long every frame took, then for everything that ran
inside the frames that stopped. For each of those it says how long it was, which thread held it up
and the functions that thread spent it in (their own time, without what they called), and at the
end the functions that cost the most over all the stops, and what an ordinary frame is made of
(thirty in a row of the usual length). The same is written to freezes.json.

Only one Unreal at a time on a 16 GB Mac: run it through tools/dev/heavy_lock.mjs.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

FRAME = "FEngineLoop::Tick"
#: The threads that can hold a frame up, and what each does.
THREADS = {"GameThread": "the game", "RenderThread": "setting up the picture", "RHIThread": "the graphics' own calls",
           "RHISubmissionThread": "the graphics' own calls", "GPU": "drawing"}
#: Time in these is time spent waiting for something else, not work.
WAITING = re.compile(r"wait|sleep|idle|stall|FEvent|Semaphore|Sync|Present|GameThreadWaitForTask", re.I)


def frames_that_stopped(rows, stop_ms: float) -> list[dict]:
    """The frames longer than ``stop_ms`` from the game thread's frame events, in order."""
    found = []
    for row in rows:
        if FRAME not in row["TimerName"]:
            continue
        start, end = float(row["StartTime"]), float(row["EndTime"])
        if (end - start) * 1000 > stop_ms:
            found.append({"start": start, "end": end, "ms": (end - start) * 1000})
    return sorted(found, key=lambda f: f["start"])


def own_time(events: list[tuple[float, float, int, str]], start: float, end: float) -> dict[str, float]:
    """Each function's own time (ms) on one thread between ``start`` and ``end``: what it took
    less what the functions it called took. ``events``: (start, end, depth, name)."""
    own: dict[str, float] = defaultdict(float)
    stack: list[tuple[int, str]] = []
    for s, e, depth, name in sorted(events, key=lambda v: (v[0], v[2])):
        s, e = max(s, start), min(e, end)
        if e <= s:
            continue
        while stack and stack[-1][0] >= depth:
            stack.pop()
        took = (e - s) * 1000
        own[name] += took
        if stack:
            own[stack[-1][1]] -= took
        stack.append((depth, name))
    return {k: v for k, v in own.items() if v > 0.05}


def explain(frame: dict, rows, most: int = 8) -> dict:
    """One stopped frame: how busy each thread was in it, which one held it, and with what."""
    by_thread: dict[str, list] = defaultdict(list)
    for row in rows:
        s, e = float(row["StartTime"]), float(row["EndTime"])
        if s < frame["end"] and e > frame["start"]:
            by_thread[row["ThreadName"]].append((s, e, int(row["Depth"]), row["TimerName"]))
    threads = {}
    for name, events in by_thread.items():
        own = own_time(events, frame["start"], frame["end"])
        busy = {k: v for k, v in own.items() if not WAITING.search(k)}
        threads[name] = {"busy_ms": round(sum(busy.values()), 1),
                         "waiting_ms": round(sum(own.values()) - sum(busy.values()), 1),
                         "functions": [[k, round(v, 1)] for k, v in sorted(busy.items(), key=lambda kv: -kv[1])[:most]]}
    held = max(threads, key=lambda t: threads[t]["busy_ms"], default=None)
    # Nobody busy for most of it: the machine itself (the disk, memory being swapped, another program).
    if held and threads[held]["busy_ms"] < frame["ms"] * 0.4:
        held = None
    return {"at_s": round(frame["start"], 2), "ms": round(frame["ms"], 1), "held_by": held,
            "doing": THREADS.get(re.sub(r"\s*\d+$", "", held or ""), "other work") if held else "waiting on the machine", "threads": threads}


def summary(stops: list[dict], most: int = 15) -> dict:
    """Over every stop: how many each thread held, and the functions that cost the most."""
    by, functions = defaultdict(lambda: [0, 0.0]), defaultdict(lambda: [0, 0.0])
    for stop in stops:
        by[stop["doing"]][0] += 1
        by[stop["doing"]][1] += stop["ms"]
        if stop["held_by"]:
            for name, ms in stop["threads"][stop["held_by"]]["functions"]:
                functions[name][0] += 1
                functions[name][1] += ms

    def order(d):
        return [{"what": k, "stops": n, "ms": round(ms, 1)} for k, (n, ms) in sorted(d.items(), key=lambda kv: -kv[1][1])]
    return {"stops": len(stops), "ms": round(sum(s["ms"] for s in stops), 1),
            "worst_ms": max((s["ms"] for s in stops), default=0), "by_thread": order(by), "functions": order(functions)[:most]}


def ordinary(rows, stop_ms: float, run: int = 30) -> dict | None:
    """The steadiest ``run`` frames in a row after the city has been read in: what the usual rate
    is made of. Half of them nearest the middle length, none of them a stop."""
    frames = sorted(((float(r["StartTime"]), float(r["EndTime"])) for r in rows if FRAME in r["TimerName"]))
    lengths = [(e - s) * 1000 for s, e in frames]
    if len(frames) < 2 * run:
        return None
    middle = sorted(lengths[len(lengths) // 2:])[len(lengths) // 4]
    best = min((i for i in range(len(frames) // 2, len(frames) - run + 1) if max(lengths[i:i + run]) < stop_ms),
               key=lambda i: abs(sum(lengths[i:i + run]) / run - middle), default=None)
    if best is None:
        return None
    return {"start": frames[best][0], "end": frames[best + run - 1][1], "frames": run,
            "ms": (frames[best + run - 1][1] - frames[best][0]) * 1000}


def rows_of(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as source:
        return list(csv.DictReader(source))


def insights(engine: Path, trace: Path, commands: list[str], log: Path) -> None:
    """Insights reads ``trace`` with no window and runs ``commands`` (its export commands)."""
    script = log.with_suffix(".rsp")
    script.write_text("\n".join(commands) + "\n")
    binary = engine / "Engine/Binaries/Mac/UnrealInsights.app/Contents/MacOS/UnrealInsights"
    subprocess.run([str(binary), f"-OpenTraceFile={trace}", "-NoUI", "-AutoQuit", f"-ABSLOG={log}",
                    f"-ExecOnAnalysisCompleteCmd=@={script}"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def read(engine: Path, trace: Path, out: Path, stop_ms: float, most: int) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    columns = "ThreadName,TimerName,StartTime,EndTime,Depth"
    frames_csv = out / "frames.csv"
    insights(engine, trace, [f'TimingInsights.ExportTimingEvents "{frames_csv}" -columns="{columns}" -threads="GameThread" -timers="*{FRAME}*"'], out / "frames.log")
    frames = rows_of(frames_csv)
    stops = frames_that_stopped(frames, stop_ms)
    # The first stops are the city being read in, before anyone plays; the worst are looked into.
    worst = sorted(sorted(stops, key=lambda f: -f["ms"])[:most], key=lambda f: f["start"])
    files = [out / f"stop-{i}.csv" for i in range(len(worst))]
    usual, usual_csv = ordinary(frames, stop_ms), out / "ordinary.csv"
    jobs = [*zip(files, worst, strict=True), *([(usual_csv, usual)] if usual else [])]
    if jobs:
        insights(engine, trace, [f'TimingInsights.ExportTimingEvents "{f}" -columns="{columns}" -threads="GameThread,RenderThread*,RHI*,GPU*" '
                                 f'-startTime={w["start"]:.6f} -endTime={w["end"]:.6f}' for f, w in jobs], out / "stops.log")
    explained = [explain(w, rows_of(f)) for f, w in zip(files, worst, strict=True) if f.is_file()]
    each = None
    if usual and usual_csv.is_file():
        told = explain(usual, rows_of(usual_csv), 30)
        each = {"frames": usual["frames"], "ms": round(usual["ms"] / usual["frames"], 1),
                "threads": {name: {"busy_ms": round(t["busy_ms"] / usual["frames"], 2),
                                   "functions": [[k, round(v / usual["frames"], 2)] for k, v in t["functions"]]}
                            for name, t in told["threads"].items()}}
    seconds = [float(r["EndTime"]) - float(r["StartTime"]) for r in frames]
    report = {"trace": str(trace), "frames": len(seconds), "stop_ms": stop_ms, "stopped": len(stops),
              "mean_ms": round(1000 * sum(seconds) / max(1, len(seconds)), 1), "ordinary": each, "summary": summary(explained), "stops": explained}
    (out / "freezes.json").write_text(json.dumps(report, indent=1) + "\n")
    return report


def tell(report: dict) -> str:
    s = report["summary"]
    lines = [f"{report['frames']} frames, {report['mean_ms']} ms each on average; {report['stopped']} longer than {report['stop_ms']:.0f} ms, the worst {s['worst_ms']:.0f} ms."]
    lines += [f"  {b['what']}: {b['stops']} stops, {b['ms']:.0f} ms" for b in s["by_thread"]]
    lines += ["In those stops, the functions that took the most:"] + [f"  {f['ms']:7.1f} ms in {f['stops']} stops  {f['what']}" for f in s["functions"]]
    if report.get("ordinary"):
        each = report["ordinary"]
        lines.append(f"An ordinary frame ({each['ms']} ms, over {each['frames']} in a row):")
        for name, t in sorted(each["threads"].items(), key=lambda kv: -kv[1]["busy_ms"])[:4]:
            lines.append(f"  {name}: {t['busy_ms']} ms busy")
            lines += [f"    {ms:6.2f} ms  {what}" for what, ms in t["functions"][:14]]
    return "\n".join(lines)


def walk(project: Path, engine: Path, out: Path, tour: Path, level: str | None, extra: list[str], xcode: Path | None = None, cache: Path | None = None) -> Path:
    from launch_macos import cache_arguments, launch_command, stop_spent_reporters
    trace = out / "walk.utrace"
    out.mkdir(parents=True, exist_ok=True)
    command = launch_command(project, engine, out / "walk.log", [
        "-RenderOffscreen", "-ResX=1600", "-ResY=900", f"-KerbsideTour={tour}", f"-KerbsideShots={out}", "-KerbsideShotsQuit",
        "-trace=cpu,gpu,frame,bookmark,loadtime,log", "-statnamedevents", f"-tracefile={trace}", *extra])
    if level:
        command.insert(2, level)
    if cache:
        command += cache_arguments(cache)
    # (Unattended: with no Xcode found it put up a box on a screen nobody was at, and waited on it.)
    command.append("-unattended")
    env = dict(os.environ)
    if xcode:
        env["DEVELOPER_DIR"] = str(xcode / "Contents/Developer")
    stop_spent_reporters()
    subprocess.run(command, check=False, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not trace.is_file():
        raise SystemExit(f"No trace was written; see {out / 'walk.log'}")
    return trace


def main() -> int:
    from engine_paths import DEFAULT_PROJECT, engines, find_xcode
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["walk", "read"])
    parser.add_argument("trace", type=Path, nargs="?")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--tour", type=Path, default=Path(__file__).with_name("freeze_walk.txt"))
    parser.add_argument("--level", default=None, help="the map (its own when left out)")
    parser.add_argument("--stop-ms", type=float, default=80)
    parser.add_argument("--most", type=int, default=24, help="how many of the worst stops to look into")
    parser.add_argument("--project", type=Path, default=DEFAULT_PROJECT)
    parser.add_argument("--engine", type=Path, default=None)
    parser.add_argument("--xcode", type=Path, default=None, help="found by engine_paths.py when left out")
    parser.add_argument("--cache", type=Path, default=None, help="where Unreal keeps what it has worked out")
    parser.add_argument("extra", nargs="*", help="after --, more for Unreal")
    args = parser.parse_args()
    engine = args.engine or engines()[0][1]
    out = args.out.resolve()
    trace = walk(args.project, engine, out, args.tour.resolve(), args.level, args.extra, args.xcode or find_xcode(), args.cache) if args.what == "walk" else args.trace.resolve()
    print(tell(read(engine, trace, out, args.stop_ms, args.most)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
