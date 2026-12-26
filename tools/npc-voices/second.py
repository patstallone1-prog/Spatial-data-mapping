#!/usr/bin/env python3
"""The second reading (docs/179, section 6.4): the survivors read cold, ten at a time, and marked.

    second.py ask <sieved.jsonl> <requests.jsonl>       requests for write_kaggle.py
    second.py take <sieved.jsonl> <marks.jsonl>... <out.jsonl>     the same lines with ``mark`` (0-10)
"""
import json
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import places as P  # noqa: E402

READER = """You listen to people in the street for a living, and you throw most written lines out because nobody talks like that. You are handed lines somebody is meant to have said out loud, with no time to think, and you mark each from 0 to 9.
9: you would swear you heard this. It's broken or blunt or ordinary in just the way people are, and it fits what's happening.
6: a person might say it.
3: written. A comeback, a comparison, a clever set-up, a movie line, a stock insult or threat.
0: makes no sense for what's happening, explains itself, or isn't something anyone would say out loud.
Use the whole range. Answer with one line for each, 'number: mark', and nothing else."""


def situation(section):
    part, *rest = section.split(".")
    if part == "react":
        k = rest[0]
        return (P.REACT.get(k) or P.DANGER.get(k) or P.KNOWN.get(k) or [""])[0]
    if part == "serv":
        role, moment = rest
        if role == "police":
            return P.POLICE[moment][0][0]
        if (role, moment) in P.ROB:
            return P.ROB[(role, moment)][0][0]
        if (role, moment) in P.OFFICIALS:
            who, what, _ = P.OFFICIALS[(role, moment)]
            return f"{who} {what}"
        if role in P.FACES:
            return f"{P.FACES[role]['who']} {P.FACE_MOMENTS[moment][0]}"
    if part == "clerk":
        return f"{P.SHOPS[rest[0]]} {P.COUNTER_AT.get(tuple(rest), P.COUNTER[rest[1]][0])}"
    if part == "talk":
        t = next(t for t in P.TOPICS if t["id"] == rest[0])
        at = ".".join(rest[1:])
        if at == "o":
            return f"{t['about']} They open with this, to a stranger who has stopped beside them."
        said = next(s for p, _, s in t["hints"] if p == at)
        return f"{t['about']} The stranger says: \"{said[0]}\" They answer:"
    return ""


def ask(sieved, out):
    rows = [json.loads(line) for line in open(sieved, encoding="utf-8")]
    by = {}
    for q in rows:
        if "t" in q:
            by.setdefault(q["section"], []).append(q)
    n = 0
    with open(out, "w", encoding="utf-8") as f:
        for section, lines in by.items():
            random.Random(section).shuffle(lines)
            for i in range(0, len(lines), 10):
                some = lines[i:i + 10]
                f.write(json.dumps({"id": f"mark.{section}.{i}", "section": section, "form": "marks", "max": 90, "ids": [q["id"] for q in some], "system": READER,
                                    "user": f"What's happening, told to the one who speaks: {situation(section)}\n\n" + "\n".join(f"{k}: {q['t']}" for k, q in enumerate(some, 1))}, ensure_ascii=False) + "\n")
                n += 1
        for q in rows:
            if "t" in q:
                continue
            whole = "\n".join(q["lines"]) if q["form"] == "call" else "\n".join(f"{a.upper()}: {t}" for a, t in q["turns"])
            what = "one half of a telephone call, overheard in the street" if q["form"] == "call" else "two people overheard in the street"
            f.write(json.dumps({"id": f"mark.{q['id']}", "section": q["section"], "form": "marks", "max": 12, "ids": [q["id"]], "system": READER,
                                "user": f"This is {what}. Mark it as a whole: is it going somewhere, is it these people and no others, does it make you want to hear the rest?\n\n{whole}\n\nAnswer '1: mark'."}, ensure_ascii=False) + "\n")
            n += 1
    print(n, "readings")


def take(sieved, *files):
    *marked, out = files
    asked = {}
    for m in marked:
        for line in open(m, encoding="utf-8"):
            q = json.loads(line)
            asked[q["id"]] = {int(a): int(b) for a, b in re.findall(r"(\d+)\s*[:.)]\s*(\d+)", q["text"])}
    ids = {}
    for line in open(str(sieved).replace(".jsonl", ".ask.jsonl"), encoding="utf-8"):
        q = json.loads(line)
        for k, i in enumerate(q["ids"], 1):
            if k in asked.get(q["id"], {}):
                ids[i] = asked[q["id"]][k]
    n = 0
    with open(out, "w", encoding="utf-8") as f:
        for line in open(sieved, encoding="utf-8"):
            q = json.loads(line)
            q["mark"] = ids.get(q["id"])
            n += q["mark"] is not None
            f.write(json.dumps(q, ensure_ascii=False) + "\n")
    print(n, "marked")


if __name__ == "__main__":
    {"ask": ask, "take": take}[sys.argv[1]](*sys.argv[2:])
