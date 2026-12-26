#!/usr/bin/env python3
"""The second reading (docs/179, section 6.4): a guessing test. Each line that passed the sieve is shown alone, with six moments: the
one it was written for, three near it and two far. It stays if the reader puts it in its own moment, or in a few with its own among them.
A telephone call is shown whole: what is the caller doing, and what is it about, and with whom?

    guess.py ask <sieved.jsonl> [only]               -> <sieved>.ask.jsonl, requests for write_kaggle.py
    guess.py take <sieved.jsonl> <answers.jsonl>...  -> <sieved>.kept.jsonl, with ``mark`` (0-9) and ``first`` (its own moment came first)
"""
import collections
import json
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import calls_plain as C
import places as P  # noqa: E402

READER = """A line was overheard on a street in San Francisco. Six moments are listed. Say which moment it was said in.
Answer with the letter of the moment. If it could just as well have been said in others, add their letters, best first, three at most.
Then a mark from 0 to 9 for how much it sounds like something a real person said out loud without thinking: 9 is exactly how people talk, 5 is flat or a bit off, 0 is written, clever, or nonsense.
Answer like this and nothing else: BD 7"""
CALLS = """Half of a telephone call was overheard in the street. Answer three things.
1: what the caller is doing meanwhile (a letter from the first list).
2: what the call is about, and with whom (a letter from the second list).
3: a mark from 0 to 9 for how much it sounds like a real person on a real telephone: 9 is exactly how people talk, 5 is flat, 0 is written or nonsense.
Answer like this and nothing else: C F 7"""
PAIRS = """Two people were overheard in the street. Answer two things.
1: what they are on about (a letter from the list).
2: a mark from 0 to 9 for how much it sounds like two real people who know each other: 9 is exactly how people talk, 5 is flat, 0 is written or nonsense.
Answer like this and nothing else: C 7"""
#: Moments alike enough to be mixed up: a line for one is hard to tell from the others.
NEAR = [
    "bump bump_again shove too_close block doorway run_past", "stare follow too_close film window eavesdrop", "honk honk_long near_miss light block_car", "splash wet near_miss car_block bad_park", "cut_in queue block doorway light",
    "crash fight near_miss police_about chase", "dog litter yard carry jump bike_walk", "eavesdrop interrupt_call walk_off stare", "jump fall carry run_past", "gun_out weapon_out fist police_about", "shot after_shot sidewalk_car chase ran_over", "fist punched shove", "down down_you fall ran_over blood",
    "arrest police_about chase", "known_friend known_cool known_sore known_scared known_owes walk_off", "litter yard bad_park car_block bike_walk",
]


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


def short(section, k=0):
    """A moment in a few words, for the list."""
    text = situation(section).strip()
    bits = re.split(r"(?<=[.!?])\s+", text)
    out = ""
    for b in bits:
        if out and len((out + " " + b).split()) > 26:
            break
        out = (out + " " + b).strip()
    return out


def choices(section, sections, r):
    """Its own moment, three near it and two far, shuffled."""
    part, *rest = section.split(".")
    if part == "react":
        near = {f"react.{k}" for g in NEAR if rest[0] in g.split() for k in g.split()}
    elif part == "clerk":
        near = {f"clerk.{rest[0]}.{m}" for m in P.COUNTER}
    elif part == "talk":
        near = {s for s in sections if s.startswith(f"talk.{rest[0]}.") and s.endswith(".o") == section.endswith(".o")}
        if section.endswith(".o"):
            near = {s for s in sections if s.startswith("talk.") and s.endswith(".o")}
    else:
        near = {s for s in sections if s.startswith(f"serv.{rest[0]}.")}
    near = sorted(near & set(sections) - {section})
    far = sorted(set(sections) - set(near) - {section})
    if part == "talk" and not section.endswith(".o"):
        far = [s for s in far if s.startswith("talk.") and not s.endswith(".o")]
    three = r.sample(near, min(3, len(near)))
    got = [section, *three, *r.sample(far, 5 - len(three))]
    r.shuffle(got)
    return got


def six(right, others, r):
    got = [right, *r.sample([o for o in others if o != right], 5)]
    r.shuffle(got)
    return got


def asks(rows, everywhere):
    # (One set of six for some forty lines of a moment, asked together: the reader keeps the long part of the question in mind and reads
    # four times as fast.)
    part = collections.Counter()
    rows = sorted(rows, key=lambda q: q["section"])
    doing = {k: v[0] for k, v in P.DOING.items()}
    shapes = dict([*P.SHAPES, *P.SHAKEN])
    scenes = {k: f"with {them}. {what}" for k, (them, what, *_) in C.SCENES.items()}
    about = {k: f"{a} and {b}: {what}" for k, _, a, b, what in P.PAIRS}
    table = lambda six, say: "\n".join(f"{'ABCDEF'[i]}: {say(s)}" for i, s in enumerate(six))
    for q in rows:
        r = random.Random("guess" + q["id"])
        if q["form"] == "call":
            on = scenes if q["shape"] in scenes else dict(P.SHAKEN) if q["section"] == "call.shaken" else shapes
            d, s = six(q["section"].split(".")[1], doing, r), six(q["shape"], on, r)
            yield {"id": f"guess.{q['id']}", "section": q["section"], "form": "guess", "max": 10, "system": CALLS, "right": ["ABCDEF"[d.index(q["section"].split(".")[1])], "ABCDEF"[s.index(q["shape"])]],
                   "user": "The call:\n" + "\n".join(q["lines"]) + f"\n\nWhat the caller is doing:\n{table(d, doing.get)}\n\nWhat it is about:\n{table(s, on.get)}"}
        elif q["form"] == "over":
            k = six(q["section"].split(".")[1], about, r)
            yield {"id": f"guess.{q['id']}", "section": q["section"], "form": "guess", "max": 8, "system": PAIRS, "right": ["ABCDEF"[k.index(q["section"].split(".")[1])]],
                   "user": "\n".join(f"{a.upper()}: {t}" for a, t in q["turns"]) + f"\n\nWhat they are on about:\n{table(k, about.get)}"}
        else:
            k = choices(q["section"], everywhere, random.Random(f"six{q['section']}{part[q['section']] // 40}"))
            part[q["section"]] += 1
            yield {"id": f"guess.{q['id']}", "section": q["section"], "form": "guess", "max": 8, "system": READER, "right": ["ABCDEF"[k.index(q["section"])]],
                   "user": f"{table(k, short)}\n\nThe line: {q['t']}"}


def ask(sieved):
    rows = [json.loads(line) for line in open(sieved, encoding="utf-8")]
    out = str(sieved).replace(".jsonl", ".ask.jsonl")
    made = list(asks(rows, sorted({q["section"] for q in rows if "t" in q})))
    with open(out, "w", encoding="utf-8") as f:
        for q in made:
            f.write(json.dumps(q, ensure_ascii=False) + "\n")
    print(len(made), "to guess ->", out)


def take(sieved, *files):
    right = {(q := json.loads(line))["id"]: q["right"] for line in open(str(sieved).replace(".jsonl", ".ask.jsonl"), encoding="utf-8")}
    said = {}
    for m in files:
        for line in open(m, encoding="utf-8"):
            q = json.loads(line)
            said[q["id"]] = q["text"]
    n, why = collections.Counter(), collections.defaultdict(collections.Counter)
    with open(str(sieved).replace(".jsonl", ".kept.jsonl"), "w", encoding="utf-8") as f:
        for line in open(sieved, encoding="utf-8"):
            q = json.loads(line)
            text = said.get(f"guess.{q['id']}")
            if text is None:
                n["not read"] += 1
                continue
            own, letters, mark = right[f"guess.{q['id']}"], re.findall(r"\b[A-F]+\b", text.upper()), re.findall(r"\d", text)
            if q["form"] == "call":
                ok = len(letters) >= 2 and letters[0][:1] == own[0] and letters[1][:1] == own[1]
            else:
                ok = bool(letters) and own[0] in "".join(letters)[:3]
            n["kept" if ok else "not its moment"] += 1
            why[q["section"]][ok] += 1
            if ok:
                q["mark"], q["first"] = int(mark[0]) if mark else 4, letters[0][0] == own[0]
                f.write(json.dumps(q, ensure_ascii=False) + "\n")
    print(dict(n))
    print("worst:", ", ".join(f"{s} {c[True]}/{sum(c.values())}" for s, c in sorted(why.items(), key=lambda x: x[1][True] / sum(x[1].values()))[:14]))


if __name__ == "__main__":
    {"ask": ask, "take": take}[sys.argv[1]](*sys.argv[2:])
