#!/usr/bin/env python3
"""Compare vision models on the roofs labelled by hand. Every answer is kept, so a second run asks nothing twice.

    python tools/vision/roofs/bench.py ask   --work work/ --bench bench/ --sets test2:try2,test3:try3 --model M [--effort E] [--most N]
    python tools/vision/roofs/bench.py pack  ... --out batch.jsonl --model NAME     (questions for a Kaggle batch)
    python tools/vision/roofs/bench.py score --work work/ --bench bench/ --sets test2:try2,test3:try3
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ask  # noqa: E402
import fit  # noqa: E402
import reader  # noqa: E402
import score as marks  # noqa: E402
from measure import frame_for  # noqa: E402
from windows import Store  # noqa: E402


def roofs(work: Path, sets: str):
    """(name, building id, labels, measured result, features judged by eye) for each labelled roof."""
    base = work.resolve().parent
    for pair in sets.split(","):
        test, found = (base / p for p in pair.split(":"))
        judged = json.loads((test / "spots.json").read_text()) if (test / "spots.json").exists() else {}
        for sample in sorted(test.glob("sample_*.json")):
            tag = sample.stem.split("_")[1]
            labels = json.loads((test / f"labels_{tag}.json").read_text())
            for s in json.loads(sample.read_text())["sample"]:
                path = found / f"{s['id']}.json"
                if s["n"] in labels and path.exists():
                    got = json.loads(path.read_text())
                    if got["state"] == "measured":
                        yield f"{test.name}-{s['n']}", s["id"], labels[s["n"]], got, judged.get(s["n"])


def slug(model: str, effort: str | None) -> str:
    return model.replace("/", "_") + (f"@{effort}" if effort else "")


def judge(rows: list, vocabulary: dict, answers: dict, everyone: dict) -> dict:
    """The model's marks beside the measurement's on the very same roofs."""
    c: Counter = Counter()
    seconds, tokens = [], []
    for name, bid, want, got, spots in rows:
        a = answers.get(name)
        if a is None:
            continue
        c["asked"] += 1
        seconds.append(a.get("seconds") or 0)
        tokens.append((a.get("usage") or {}).get("completion_tokens") or 0)
        try:
            _, asked = ask.question(vocabulary, got)
            said = ask.read_back(a.get("text", ""), asked)
        except ValueError:
            c["unreadable"] += 1
            continue
        measured, runner = got["shape"]["id"], got["shape"]["runner_up"]["id"]
        c["shape_n"] += 1
        c["shape_open"] += any(i in want["shape"] for i in asked["shapes"])
        c["shape_measured"] += measured in want["shape"]
        c["shape_model"] += said["shape"] in want["shape"]
        c["shape_measured_or_runner"] += measured in want["shape"] or runner in want["shape"]
        c["shape_agree"] += said["shape"] == measured
        c["shape_agree_right"] += said["shape"] == measured and measured in want["shape"]
        if asked["materials"] and want.get("colour"):
            part = next(p for p in got["parts"] if p["id"] == got["main_part"])
            c["cover_n"] += 1
            c["cover_measured"] += part["material"]["id"] in want["material"]
            c["cover_model"] += said["covering"] in want["material"]
        c["things"] += len(asked["things"])
        c["things_unanswered"] += said["unanswered"]
        by_id = {f["id"]: f for f in got["features"]}
        moved = np.array(got["place"]["outline_moved_m"])
        frame = frame_for(everyone[bid])
        move = np.array([moved @ frame.u, moved @ frame.v])
        if spots:
            for i in asked["things"]:
                at = marks.centre(by_id[i])
                near = [min((float(np.hypot(*(at - q[1:]))) for q in spots[k]), default=9.0) for k in ("true", "false")]
                if min(near) > 1.0 or i not in said["things"]:
                    continue
                real, kept = near[0] <= near[1], said["things"][i] not in ("nothing", "wall_edge")
                c[f"{'real' if real else 'false'}_{'kept' if kept else 'dropped'}"] += 1
        used: set = set()
        for label in want["features"]:
            f, _ = marks.match(label, [by_id[i] for i in asked["things"]], move, used)
            if f is None or f["id"] not in said["things"]:
                continue
            used.add(f["id"])
            if label[0] == "thing":
                continue
            right = marks.NAMED.get(label[0], {label[0]})
            c["kind_n"] += 1
            c["kind_measured"] += f["kind"] in right
            c["kind_model"] += said["things"][f["id"]] in right
            c["labelled_dropped"] += said["things"][f["id"]] in ("nothing", "wall_edge")
    return dict(c) | {"seconds_median": round(float(np.median(seconds)), 1) if seconds else None,
                      "seconds_mean": round(float(np.mean(seconds)), 1) if seconds else None,
                      "tokens_median": int(np.median(tokens)) if tokens else None}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("what", choices=("ask", "pack", "score"))
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--bench", type=Path)
    parser.add_argument("--sets", default="test2:try2,test3:try3")
    parser.add_argument("--model")
    parser.add_argument("--effort")
    parser.add_argument("--most", type=int, default=1000)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--again", action="store_true", help="the pictures are in the batch already, add questions only")
    args = parser.parse_args()
    store, vocabulary = Store(args.work), fit.load()
    everyone = {b["id"]: b for b in json.loads((args.work / "buildings.json").read_text())["buildings"]}
    rows = list(roofs(args.work, args.sets))
    if args.what == "score":
        for path in sorted(args.bench.glob("*.jsonl")):
            if path.name == "calls.jsonl":
                continue
            answers = {a["name"]: a for a in map(json.loads, path.read_text().splitlines()) if "text" in a}
            print(path.stem, json.dumps(judge(rows, vocabulary, answers, everyone)))
        return 0
    if args.what == "pack":
        with args.out.open("a") as out:
            for name, bid, _, got, _ in rows[: args.most]:
                shots = ask.pictures(store, everyone[bid], frame_for(everyone[bid]), got)
                for k, shot in enumerate(shots if not args.again else []):
                    out.write(json.dumps({"image": f"{name}/{k}", "jpeg": base64.b64encode(shot).decode()}) + "\n")
                out.write(json.dumps({"id": f"{name}|{args.effort or 'plain'}", "images": [f"{name}/{k}" for k in range(len(shots))],
                                      "text": ask.question(vocabulary, got)[0], "effort": args.effort}) + "\n")
        return 0
    args.bench.mkdir(parents=True, exist_ok=True)
    path = args.bench / f"{slug(args.model, args.effort)}.jsonl"
    have = {json.loads(line)["name"] for line in path.read_text().splitlines() if "\"text\"" in line} if path.exists() else set()
    model = reader.Nvidia(args.model, reader.Ledger(args.bench / "calls.jsonl"), args.effort)
    asked = bad = 0
    for name, bid, _, got, _ in rows:
        if name in have or asked >= args.most:
            continue
        try:
            answer = model.ask(ask.pictures(store, everyone[bid], frame_for(everyone[bid]), got), ask.question(vocabulary, got)[0], name)
        except reader.Refused as exc:
            print("refused", exc)
            return 2
        except (reader.Wait, ValueError) as exc:
            bad += 1
            print(name, "no answer:", exc, flush=True)
            if bad >= 4:
                return 3
            time.sleep(getattr(exc, "seconds", None) or 20 * bad)
            continue
        bad, asked = 0, asked + 1
        with path.open("a") as out:
            out.write(json.dumps({"name": name, **answer}) + "\n")
    print(args.model, args.effort, "asked", asked)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
