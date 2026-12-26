#!/usr/bin/env python3
"""The lines that go in the game, chosen from the ones that were guessed right and written out as tools/npc-voices/src/*.txt.

    compose.py <work folder> <guess.py's .kept.jsonl>...

In the work folder: ``mine*.txt`` (lines of ours: "@react.bump hothead" or "@serv.police.stop", then a line each), which
go first; ``out.txt`` (lines read and thrown out); ``edits.txt`` ("old => new", a line put right);
``calls-*.txt``, ``over-*.txt`` (calls and talks of ours: "doing shape", its lines, ``stare:``, ``close:``). A section's lines are
the best marked that keep it varied: no first word twice while there is another, a rough word in about three of ten.
"""
import collections
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import places as P
import texts_plain as T  # noqa: E402
from cards import TEMPERS, cards  # noqa: E402
from sieve import ROUGH, Seen, fault, grams, old_lines, words  # noqa: E402

SRC = Path(__file__).resolve().parent / "src"
HOW_MANY = {"danger": 40, "known": 40, "react": 50, "rob": 38, "police": 34, "clerk": 8, "official": 22, "face": 8, "talk.o": 11, "talk": 9}
#: Sections where a word of the line is the moment something is done (docs/176).
BEAT = {("till", m): r"^(open|there|take)" for m in ("comply", "freeze", "flee", "empty")} | {("robbed", m): r"^(here|there|take)" for m in ("comply", "freeze")} | {(f, "pay"): r"^(here|there|take)" for f in P.FACES}
CLEAN = {"judge", "bailiff", "doctor", "banker", "reception", "clerk", "fiona"}      # (who seldom or never swear)
ROUGH_AIM = 0.28
TYPE_OF = {c["id"]: c["type"] for c in cards()}


def read_hand(folder):
    mine, out, edits, at = collections.defaultdict(list), set(), {}, None        # (mine: [(line, how it is marked)])
    for f in [*sorted(folder.glob("mine*.txt")), *sorted(folder.glob("examples*.txt")), folder / "out.txt", folder / "edits.txt"]:
        name = "mine.txt" if f.name.startswith(("mine", "examples")) else f.name
        if not f.exists():
            continue
        for row in f.read_text(encoding="utf-8").splitlines():
            row = row.strip()
            if not row or row.startswith("#"):
                continue
            if name == "mine.txt":
                if row.startswith("@"):
                    section, *tag = row[1:].split()
                    at = (section, tag[0] if tag else "")
                else:
                    # (The first, wrier ones: no better placed than the model's.)
                    mine[at].append((row, (6.5, 0) if (f.name == "mine-rest.txt" and at[0] != "react.kid") or (at[0].startswith(("clerk.", "talk.")) and f.name not in ("mine-clerks3.txt", "mine-clerks4.txt", "mine-openers.txt")) else (9, 6)))
            elif name == "out.txt":
                out.add(row)
            else:
                a, _, b = row.partition(" => ")
                edits[a] = b
    return mine, out, edits


def hand_calls(path):
    out = []
    for row in path.read_text(encoding="utf-8").splitlines() if path.exists() else []:
        head = row.split()
        if len(head) == 2 and head[0] in P.DOING:
            out.append([head[0], head[1], []])
        elif row:
            out[-1][2].append(row)
    return out


def beat(section, t):
    want = BEAT.get(tuple(section.split(".")[1:3]))
    if not want:
        return t
    bits = t.split(" ")
    i = next((i for i, w in enumerate(bits) if re.match(want, w.lower().strip("'\""))), None)
    if i is None:
        return None
    bits[i] = "*" + bits[i]
    return " ".join(bits)


def choose(lines, n, seen, aim, first=None, where=""):
    """The best ``n`` of ``lines`` ({t, mark}), kept varied. ``first``: how often each first word has been used."""
    first = collections.Counter() if first is None else first
    took, rough, pool = [], 0, list(lines)
    while pool and len(took) < n:
        def worth(q):
            r = bool(ROUGH.search(q["t"]))
            short = (rough + 1) / (len(took) + 1)
            lean = 1.0 - 0.6 * bool(re.search(r"(?i)goddamn|god damn|damn thing|fucking", q["t"])) if r and rough / max(1, len(took)) < aim else -3.0 if r and short > aim + 0.08 else 0
            long = max(0, len(words(q["t"])) - 9) * 0.22
            return (q.get("mark") if q.get("mark") is not None else 4) + q.get("bonus", 0) + 1.2 * bool(q.get("first")) + lean - long - 1.6 * first[words(q["t"])[0]]
        best = max(pool, key=worth)
        pool.remove(best)
        if seen.copy(best["t"], where):
            continue
        seen.add(best["t"], where)
        first[words(best["t"])[0]] += 1
        rough += bool(ROUGH.search(best["t"]))
        took.append(best)
    return took


def less_okay(t):
    """The model says "okay" on the telephone as a tick. It goes where nothing is lost by it."""
    t = re.sub(r"\bOkay[.,] okay\b[.,]?(?: okay[.,]?)?", "All right.", re.sub(r"\bOkay\. Okay\b", "All right", t))
    t = re.sub(r"(^|[.?!] )Okay, (so |well, |but )?(\w)", lambda m: m.group(1) + (m.group(2) or "").capitalize() + (m.group(3) if m.group(2) else m.group(3).upper()), t)
    return re.sub(r"(?<=[.?!] )Okay\. (?=\w)", "", re.sub(r"\bI'm okay\b", "I'm all right", t))


def main(folder, files):
    folder = Path(folder)
    mine, out, edits = read_hand(folder)
    by, whole, seen, short = collections.defaultdict(list), collections.defaultdict(list), Seen(), []
    for t in old_lines(folder.parent / "raw" / "old-script.json"):
        for g in grams(t):
            seen.grams[g] = True
    # (KERBSIDE_READ=1: nothing of the model's but what has been read and let stand, read.txt.)
    only_read = bool(os.environ.get("KERBSIDE_READ"))
    read = set((folder / "read.txt").read_text(encoding="utf-8").splitlines()) if (folder / "read.txt").exists() else set()
    typed = collections.defaultdict(list)
    for f in files:
        for line in open(f, encoding="utf-8"):
            q = json.loads(line)
            if q["section"].startswith("text."):      # (Texts are not guessed at: each was read.)
                if q["t"] in read and q["t"] not in out:
                    typed[q["section"][5:]].append(edits.get(q["t"], q["t"]))
                continue
            if "t" in q:
                if q["t"] in out:
                    continue
                q["t"] = edits.get(q["t"], q["t"])
                if only_read and q["t"] not in read:
                    continue
                if q["t"] and q.get("first") and (q.get("mark") or 0) >= 8:      # (Better a line short than a poor one.)
                    by[(q["section"], q.get("tag", ""))].append(q)
            else:
                whole[q["section"]].append(q)
    # (clerk-out.txt: "clerk.kind.moment: line" or "talk.topic.o: line", what is a good line at another moment and wrong at this one.)
    wrong = set((folder / "clerk-out.txt").read_text(encoding="utf-8").splitlines()) if (folder / "clerk-out.txt").exists() else set()
    said_in = collections.defaultdict(set)      # (Thursday's truck, and "been out since": three shops each, no more.)
    for name, mark in (("calls-plain.txt", 7.6), ("calls-plain2.txt", 7.4), ("calls-wry.txt", 6.5)):
        for doing, shape, rows in hand_calls(folder / name):
            q = {"id": f"mine.{doing}.{shape}.{mark}", "form": "call", "shape": shape, "card": shape, "mark": mark, "lines": []}
            for row in rows:
                if row.startswith(("stare: ", "close: ")):
                    q[row[:5]] = row[7:]
                else:
                    q["lines"].append(row)
            whole[f"call.{doing}"].append(q)
    plain_talks = [[tuple(r.split(": ", 1)) for r in b.splitlines()] for b in (folder / "over-plain.txt").read_text(encoding="utf-8").split("\n\n") if b.strip()] if (folder / "over-plain.txt").exists() else []
    # (over-gaps.txt: ours where the model's were no good; over-picked.txt: the ids of the model's read and taken.)
    for name, mark in (("over-gaps.txt", 9.5), ("over-wry.txt", 6.5)):
        key = None
        for row in (folder / name).read_text(encoding="utf-8").splitlines() if (folder / name).exists() else []:
            if ": " in row:
                whole[f"over.{key}"][-1]["turns"].append(tuple(row.split(": ", 1)))
            elif row.strip():
                key = row.strip().rstrip("|")
                whole[f"over.{key}"].append({"id": f"mine.{key}.{mark}", "form": "over", "mark": mark, "turns": []})
    taken = {f"{k}": set((folder / f"{k}-picked.txt").read_text(encoding="utf-8").split()) for k in ("over", "calls") if (folder / f"{k}-picked.txt").exists()}
    for s, rows in whole.items():
        want = taken.get("over" if s.startswith("over.") else "calls")
        for q in rows:
            if want is not None and not q["id"].startswith("mine."):
                q["mark"] = 9.8 if q["id"] in want else 0
        rows[:] = [q for q in rows if q.get("mark")]
    picked = []
    made, whose = collections.Counter(), collections.Counter()
    asides, lent = collections.defaultdict(list), collections.Counter()
    for row in (folder / "calls-asides.txt").read_text(encoding="utf-8").splitlines() if (folder / "calls-asides.txt").exists() else []:
        k, _, t = row.partition(": ")
        asides[k].append(t)

    def fresh(rows):
        """No line of it said elsewhere, or in the old script: then it is taken, and its lines are."""
        if any(g in seen.grams for t in rows if t for g in grams(t)):
            return False
        for t in rows:
            if t:
                seen.add(t, "whole")
        return True

    def section(name, kind, tag="", n=None, aim=ROUGH_AIM, first=None):
        if {"clerk": "clerk", "official": "office", "face": "faces"}.get(kind, kind.split(".")[0]) in keep:
            return []
        n = n or HOW_MANY[kind]
        ours = [{"t": t, "mark": m, "bonus": b, "ours": True} for t, (m, b) in mine.get((name, tag), []) + (mine.get((name, ""), []) if not tag else [])]
        ours = [q for q in ours if beat(name, q["t"]) and fault(q["t"], 24) != "never" and not re.search(r"(?i)\b(buddy|pal)\b|do i look like|piece of work|swear to god|^look, i|i understand|i appreciate|of course!|okay, okay", q["t"])]
        pool = by[(name, tag)] if tag else [q for (s, _), rows in by.items() if s == name for q in rows]
        # (The player may be anybody: nothing that says which.)
        if name == "react.weapon_out":      # (It may be any of them.)
            pool = [q for q in pool if not re.search(r"(?i)\b(brick|bat|knife)\b", q["t"])]
        pool = [q for q in pool if beat(name, q["t"]) and not (name.startswith(("react.", "clerk.", "talk.")) and re.search(r"(?i)\b(lady|ma'am|miss|girl|son(?! of)|kid|sis|bro|boy)\b", q["t"]))]
        ours, pool = ([q for q in qs if f"{name}: {q['t']}" not in wrong] for qs in (ours, pool))
        if name.startswith("clerk."):
            ours, pool = ([q for q in qs if f"{name}: {q['t']}" not in wrong and all(len(said_in[k] | {name}) <= 3 for k in ("thursday", "since", "truck") if (k in q["t"].lower() if k != "since" else re.search(r"(?i)\b(been|out|not)\b.*\bsince\b", q["t"])))] for qs in (ours, pool))
        got = choose(ours + pool, n, seen, aim, first, name)
        for q in got if name.startswith("clerk.") else ():
            for k in ("thursday", "since", "truck"):
                if k in q["t"].lower():
                    said_in[k].add(name)
        made[kind] += len(got)
        for q in got:
            whose["ours" if q.get("ours") else "the model's"] += 1
            picked.append({"section": name, "tag": tag, "t": q["t"], "ours": bool(q.get("ours"))})
        if len(got) < n:
            short.append(f"{name} {tag}: {len(got)} of {n}")
        return got

    def lines(name, kind, tempers=False, **k):
        if not tempers:
            return [f"l: {beat(name, q['t'])}" for q in section(name, kind, **k)]
        rows, first = [], collections.Counter()
        for t in TEMPERS:
            rows += [f"l: [{t}] {q['t']}" for q in section(name, kind, tag=t, n=HOW_MANY[kind] // 5, first=first)]
        return rows

    # (KERBSIDE_KEEP=react,rob,police: parts that have passed. Their files stay as they are, and nothing else may repeat them.)
    keep = [k for k in os.environ.get("KERBSIDE_KEEP", "").split(",") if k]
    for k in keep:
        for row in (SRC / f"{k}.txt").read_text(encoding="utf-8").splitlines():
            if row[:3] in ("l: ", "o: ", "r: ", "a: ", "b: ", "m: "):
                seen.add(re.sub(r"^\w: (\[\w+\] )?", "", row).replace("*", ""), "kept")
    if "react" in keep:
        by.update({k: [] for k in list(by) if k[0].startswith("react.")})
        for k in [k for k in mine if k[0].startswith("react.")]:
            mine.pop(k)
    for k in [k for k in [*by, *mine] if (k[0].startswith("serv.police") and "police" in keep) or (k[0].startswith(("serv.robbed", "serv.till", "serv.witness")) and "rob" in keep)]:
        by.pop(k, None), mine.pop(k, None)

    def write(name, about, blocks):
        if name.split(".")[0] in keep:
            return
        blocks = [b for b in blocks if len(b) > 1]
        if blocks:
            (SRC / name).write_text(f"# {about} (made by compose.py: put lines right in its edits, or here for good)\n" + "\n".join("\n".join(b) for b in blocks) + "\n", encoding="utf-8")

    have = {s for s, _ in by} | {s for s, _ in mine}
    write("react.txt", "What people say to what you do to them, by temper", [[f"@react {k}", *lines(f"react.{k}", kind, True)] for kind, table in (("react", P.REACT), ("danger", P.DANGER), ("known", P.KNOWN)) for k in table if f"react.{k}" in have]
          + [["@react kid", *lines("react.kid", "react", n=30, aim=0)]] * ("react.kid" in have))
    write("rob.txt", "A robbery's words", [[f"@serv {r} {m}", *lines(f"serv.{r}.{m}", "rob")] for r, m in P.ROB if f"serv.{r}.{m}" in have])
    write("police.txt", "The police", [[f"@serv police {m}", *lines(f"serv.police.{m}", "police")] for m in P.POLICE if f"serv.police.{m}" in have])
    write("clerk.txt", "Behind a counter: every kind of shop, every moment, in its own words", [[f"@clerk {k} {m}", *lines(f"clerk.{k}.{m}", "clerk", aim=0.16)] for k in P.SHOPS for m in P.COUNTER if f"clerk.{k}.{m}" in have and (m != "id" or k in P.ASK_ID)])
    write("office.txt", "Hospital, court, bank, boss, landlord, cab", [[f"@serv {r} {m}", *lines(f"serv.{r}.{m}", "official", aim=0 if r in CLEAN else 0.3)] for r, m in P.OFFICIALS if f"serv.{r}.{m}" in have])
    write("faces.txt", "The four known faces", [b for f in P.FACES if f"serv.{f}.greet" in have for b in [[f"@face {f}", ""], *[[f"@serv {f} {m}", *lines(f"serv.{f}.{m}", "face", aim=0 if f in CLEAN else 0.25)] for m in P.FACE_MOMENTS]]])

    # (Texts: eight ways to say each, the first with what you can answer. text-gaps.txt: ours, "place: text", where the model's were too few.)
    whose_text = collections.Counter({"texts: the model's": sum(map(len, typed.values()))})
    for row in (folder / "text-gaps.txt").read_text(encoding="utf-8").splitlines() if (folder / "text-gaps.txt").exists() else []:
        place, _, t = row.partition(": ")
        if t:
            typed[place].append(t)
            whose_text["texts: ours"] += 1
    if typed:
        blocks = []
        for place in T.WHAT:
            for i, t in enumerate(typed[place][:8]):
                blocks.append([f"@text {place.replace('.', ' ', 1)}", f"m: {t}"])
                for back, (you, *_) in T.BACK.items() if not i else ():
                    if back.split(">")[0] == place:
                        blocks[-1] += [f"> {back.split('>')[1]}", f"y: {you}", *[f"r: {r}" for r in typed[back][:5]]]
                        if len(typed[back]) < 3:
                            short.append(f"text.{back}: {len(typed[back])} of 5")
            if len(typed[place]) < 8:
                short.append(f"text.{place}: {len(typed[place])} of 8")
        write("text.txt", "What is typed to you. A second block of the same kind and event is another way of saying it; the hints and answers of the first go with all of them", blocks)

    asked = {}
    for f in folder.parent.glob("raw/*.requests.jsonl"):
        for row in f.read_text(encoding="utf-8").splitlines():
            q = json.loads(row)
            if q["section"].startswith("talk.") and not q["section"].endswith(".o"):
                asked[q["id"]] = re.findall(r': "([^"]*)"', q["user"])[-1]
    talks = []
    for t in P.TOPICS:
        if f"talk.{t['id']}.o" not in have:
            continue
        kid = t["id"] == "kid"
        aim = 0 if kid else ROUGH_AIM
        rows = [" ".join(["@talk", t["id"], *t["flags"], *([f"{'hour' if t['when'] == 'night' else 'weather'}={t['when']}"] if t["when"] else [])])]
        rows += [f"o: {q['t']}" for q in section(f"talk.{t['id']}.o", "talk.o", aim=aim)]
        for path, word, said in t["hints"]:
            name, two = f"talk.{t['id']}.{path}", f"{t['id']}.{path}" not in P.SAME
            got = section(name, "talk", aim=aim, n=14 if two else None)
            # ("[1]": an answer to the first of the two things you can say there, and not to the other.)
            to = {q["t"]: said.index(asked[q["id"].split("#")[0]]) + 1 for q in got if two and asked.get(str(q.get("id")).split("#")[0]) in said}
            rows += [f"{'>>' if '.' in path else '>'} {word}", *[f"y: {s}" for s in said], *[f"r: {'[%d] ' % to[q['t']] if q['t'] in to else ''}{q['t']}" for q in got]]
        talks.append(rows)
    write("talk.txt", "Conversations in the street", talks)

    phone = []
    for doing in P.DOING:
        rows, shapes, who = sorted(whole.get(f"call.{doing}", []), key=lambda q: -(q.get("mark") or 0)), set(), set()
        rows = [q for q in rows if q["id"] not in out]
        for loose in (False, True, None):       # (None: "shaken", three calls for each thing that can have happened.)
            for q in rows:
                if loose is None and doing == "shaken" and not q.get("used") and len(shapes) < 15 and sum(x.startswith(q["shape"]) for x in shapes) < 3:
                    q["event"], q["shape"] = q["shape"], f"{q['shape']}.{len(shapes)}"
                elif loose is None or doing == "shaken":
                    continue
                if (len(shapes) >= P.CALLS_EACH and doing != "shaken") or q.get("used") or (not loose and (q["shape"] in shapes or q["card"] in who)) or q["shape"] in shapes:
                    continue
                q["used"] = True
                put = lambda t: less_okay(edits.get(t, t)) if t else t
                if not fresh([put(t) for t in q["lines"]]):
                    continue
                # (What they say to you, looking on or standing by, is ours for every call: the model's were seldom to anybody.
                #  A short one may serve three calls. And a call of the model's gets its goodbye.)
                if not q["id"].startswith("mine."):
                    for k in ("stare", "close", "end"):
                        left = asides[f"{k}.shaken"] if doing == "shaken" and f"{k}.shaken" in asides else asides[k]
                        t = left.pop(0) if left else None
                        n = lent[t] = lent[t] + 1
                        if t and n < (5 if k == "end" else 4) and len(words(t)) < 5:
                            left.append(t)
                        if k != "end":
                            q[k] = t
                        elif t and len(q["lines"]) < 9 and not re.search(r"(?i)\b(bye|call you|hang(ing)? up|gotta go|got to go|later)\b", q["lines"][-1]):
                            q["lines"] = [*q["lines"], t]
                if not (q["stare"] and q["close"]):
                    continue
                whose["calls: ours" if q["id"].startswith("mine.") else "calls: the model's"] += 1
                shapes.add(q["shape"])
                who.add(q["card"])
                made["call"] += 1
                types = f" types={','.join(P.DOING_TYPES[doing])}" if doing in ("cab", "delivering", "building_site", "guard") else ""
                phone.append([f"@phone {doing}{types}{' event=' + q['event'] if q.get('event') else ''}", *[f"m: {put(t)}" for t in q["lines"][:9] if put(t)], f"stare: {put(q['stare'])}", f"close: {put(q['close'])}"])
                made["call lines"] += len(q["lines"]) + 2
        if rows and len(shapes) < P.CALLS_EACH:
            short.append(f"call.{doing}: {len(shapes)} of {P.CALLS_EACH}")
    write("phone.txt", "On the telephone, by what they are doing", phone)
    if "overheard" in keep:
        plain_talks, whole = [], {}
    over = [[f"@over said_{n}", *[f"{a}: {t}" for a, t in turns]] for n, turns in enumerate(plain_talks, 1)]
    for key, types, *_ in P.PAIRS:
        rows = [q for q in whole.get(f"over.{key}", []) if q["id"] not in out]
        rows = [q for q in sorted(rows, key=lambda q: -(q.get("mark") or 0) - 0.5 * (len(q["turns"]) <= 9)) if fresh([edits.get(t, t) for _, t in q["turns"]])][:1]
        if not rows:
            if whole:
                short.append(f"over.{key}: none")
            continue
        q = rows[0]
        whose["talks: ours" if q["id"].startswith("mine.") else "talks: the model's"] += 1
        over.append([f"@over {key}{f' types={types}' if types else ''}", *[f"{a}: {edits.get(t, t)}" for a, t in q["turns"]]])
        made["over"] += 1
    write("overheard.txt", "Two people talking near you", over)
    (folder.parent / "raw" / "picked.jsonl").write_text("".join(json.dumps(q, ensure_ascii=False) + "\n" for q in picked), encoding="utf-8")
    print(dict(made))
    print("single lines:", dict(whose + whose_text))
    print(len(short), "short:", "; ".join(short[:60]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
