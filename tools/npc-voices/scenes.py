#!/usr/bin/env python3
"""Every place the game asks for words, written out as scenes for one person's head (docs/179, section 6.1).

    python3 tools/npc-voices/scenes.py count                 what there is, a section at a time
    python3 tools/npc-voices/scenes.py write <part> <out>    the requests of a part, one JSON a line

A request: {id, section, tag (who may say it), system, user, form, n}. ``form``: "list" (a line each),
"call" (one side of a telephone call), "over" (two people, A: and B:), "text" (typed). Same seed, same scenes.
"""
import json
import os
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import calls_plain as C
import places as P
import texts_plain as T  # noqa: E402  (the situations, by section)
from cards import MANNER, RULES, SWEARS, TEMPER_SAYS, TEMPERS, cards  # noqa: E402

CARDS = cards()


def rng(*key):
    return random.Random("|".join(map(str, key)))


HAND = Path(os.environ.get("KERBSIDE_HAND", "/nowhere"))


def ours():
    """Lines of ours by section ("react.bump"), to show what is meant: [text]."""
    out, at, plain = {}, None, set()
    for f, row in ((f, r) for f in [*sorted(HAND.glob("mine*.txt")), *HAND.glob("examples*.txt")] for r in f.read_text(encoding="utf-8").splitlines()):
        if row.startswith("@"):
            head = row[1:].split()
            plain.update({" ".join(head[:2])} if f.name.startswith("examples") else ())
            at = [] if f.name == "mine-rest.txt" and head[0] != "react.kid" and head[0].split(".")[1] not in P.FACES else out.setdefault(" ".join(head[:2]), [])
        elif row.strip():
            at.append(row.strip())
    return out, plain


OURS, PLAIN = ours()


def head(key, extra=""):
    """What is the same for many requests, first: the rules (and, where a moment has none of its own, lines that show the manner)."""
    return RULES + extra


def shown(section, key, tag=""):
    """The lines of ours that a request is shown: its own moment's, or the manner's."""
    r, bits = rng("shown", key), section.split(".")
    if bits[0] == "talk":
        own = OURS.get(section, []) + r.sample(OURS.get("talk.x.reply", []), 4) if bits[-1] != "o" else OURS.get(section, []) if section in PLAIN else [t for k in sorted(PLAIN) if k.startswith("talk.") and k.endswith(".o") and k != "talk.kid.o" for t in OURS[k]]
    elif bits[0] == "clerk":
        own = OURS.get(section, []) + r.sample(OURS.get(f"clerk.any.{bits[2]}", []), 5)
    else:
        own = list(OURS.get(f"{section} {tag}" if tag else section, []))
    if tag:          # (Their own temper's first, then a few of the others', never a joker's.)
        rest = [t for k, rows in OURS.items() if k.startswith(section + " ") and k != f"{section} {tag}" and not k.endswith("joker") for t in rows]
        own += r.sample(rest, min(max(3, 9 - len(own)), len(rest)))
    own = own or MANNER
    return r.sample(own, min(10, len(own)))


def body(card, more=""):
    sex = {"m": "a man", "f": "a woman"}[card["sex"]]
    return f"\n\nYou are {sex}, {card['age']}. {card['who']} {TEMPER_SAYS[card['temper']]} {SWEARS[card['swears']]}{more}"


def asked(section, key, n, words, note="", tag=""):
    rows = "\n".join(f"- {t}" for t in shown(section, key, tag))
    label = "How people sound out here, about other things (take the way of it, not the words):" if section.startswith("talk.") and section not in PLAIN else "What other people have said in that same moment:"
    return (f"{label}\n{rows}\n\n"
            f"Those are taken. Now you. {n} separate tries, numbered, one a line, in that same plain way: each is all you say, as if the others were never said. "
            f"{words} No two start with the same word.{note}")


SHORT = "Half of them one to five words. The rest up to ten; one may run to fourteen."


def listing(section, situation, card, key, *, n=10, words=SHORT, note="", tag="", extra="", moves=None, more=""):
    return {"id": key, "section": section, "tag": tag, "form": "list", "n": n, "card": card["id"], "system": head(key, extra) + body(card, more),
            "user": f"{situation}\n\n{asked(section, key, n, words, note, tag)}"}


def pick_cards(key, n, want=lambda c: True):
    pool = [c for c in CARDS if want(c)]
    rng("cards", key).shuffle(pool)
    return [pool[i % len(pool)] for i in range(n)]


def hand_calls(name="calls-plain.txt"):
    """Calls of ours: [(doing, shape, text)]."""
    out = []
    for row in (HAND / name).read_text(encoding="utf-8").splitlines() if (HAND / name).exists() else []:
        head = row.split()
        if len(head) == 2 and head[0] in P.DOING:
            out.append([head[0], head[1], []])
        elif row:
            out[-1][2].append(row)
    return out


def hand_talks(name="over-plain.txt"):
    f = HAND / name
    return [b.strip() for b in f.read_text(encoding="utf-8").split("\n\n") if b.strip()] if f.exists() else []


def even(key, n):
    """``n`` cards, as many of each temper."""
    by = {t: pick_cards(f"{key}.{t}", n, lambda c, t=t: c["temper"] == t) for t in TEMPERS}
    return [by[TEMPERS[i % 5]][i // 5] for i in range(n)]


# ---- the parts ------------------------------------------------------------------------------------------

ANYONE = " Say nothing that only someone in your line of work would say: it must do for anybody."


def reactions():
    for kind, situations in P.REACT.items():
        for temper in TEMPERS:
            for i, c in enumerate(pick_cards(f"react.{kind}.{temper}", 9, lambda c: c["temper"] == temper)):
                yield listing(f"react.{kind}", situations[i % len(situations)], c, f"react.{kind}.{temper}.{i}", tag=temper, note=ANYONE)


def danger():
    for kind, situations in P.DANGER.items():
        for i, c in enumerate(even(f"danger.{kind}", 25)):
            yield listing(f"react.{kind}", situations[i % len(situations)], c, f"danger.{kind}.{i}", tag=c["temper"], note=ANYONE + P.DANGER_NOTE)


def robbing():
    for (role, moment), (situations, note) in P.ROB.items():
        for i, c in enumerate(pick_cards(f"rob.{role}.{moment}", 28)):
            yield listing(f"serv.{role}.{moment}", situations[i % len(situations)], c, f"rob.{role}.{moment}.{i}", note=ANYONE + P.DANGER_NOTE + note)


def known():
    for kind, situations in P.KNOWN.items():
        for i, c in enumerate(even(f"known.{kind}", 25)):
            yield listing(f"react.{kind}", situations[i % len(situations)], c, f"known.{kind}.{i}", tag=c["temper"], note=ANYONE)


def police():
    for moment, (situations, note) in P.POLICE.items():
        for i in range(24):
            c = P.OFFICERS[i % len(P.OFFICERS)]
            yield listing(f"serv.police.{moment}", situations[i % len(situations)], c, f"police.{moment}.{i}", words=P.POLICE_WORDS, note=note, extra=P.POLICE_RULES,
                          moves=P.POLICE_MOVES)


def clerks():
    for kind, shop in P.SHOPS.items():
        for moment, (situation, note) in P.COUNTER.items():
            for i in range(5):
                c = P.CLERKS[(rng("clerk", kind).randrange(99) + i * 5 + len(moment)) % len(P.CLERKS)]
                about = P.COUNTER_AT.get((kind, moment), situation)
                yield listing(f"clerk.{kind}.{moment}", f"{shop} {about}", c, f"clerk.{kind}.{moment}.{i}", n=7, words=P.COUNTER_WORDS, note=note, extra=P.COUNTER_RULES, moves=P.COUNTER_MOVES)


def officials():
    for (role, moment), (who, situation, note) in P.OFFICIALS.items():
        for i in range(9):
            mood = P.OFFICE_MOODS[(i + len(role) + len(moment)) % len(P.OFFICE_MOODS)]
            c = {"id": f"o{i}", "sex": "mf"[i % 2], "age": 31 + (i * 13) % 34, "who": f"{who} {mood}", "temper": TEMPERS[i % 5], "swears": P.OFFICE_SWEARS.get(role, "some")}
            yield listing(f"serv.{role}.{moment}", situation, c, f"official.{role}.{moment}.{i}", words=P.POLICE_WORDS, note=note, moves=P.POLICE_MOVES)


def faces():
    for face, who in P.FACES.items():
        for moment, (situation, note) in P.FACE_MOMENTS.items():
            for i in range(5):
                c = {**who, "id": face}
                yield listing(f"serv.{face}.{moment}", situation.replace("%BUYS%", who["buys"]), c, f"face.{face}.{moment}.{i}", n=7, words=P.FACE_WORDS, note=note, moves=P.FACE_MOVES)


def topics():
    """A street conversation: its openings, then what is said back to each of the player's words."""
    for t in P.TOPICS:
        about = f"{t['about']} A stranger has stopped beside you." if "only" not in t["flags"] else t["about"]
        want = (lambda c, ty=t.get("types"): c["type"] in ty) if t.get("types") else (lambda c: True)
        for i, c in enumerate(pick_cards(f"talk.{t['id']}", 5, want)):
            yield listing(f"talk.{t['id']}.o", f"{about} You speak first: this is what you are stuck in, said to them.", c, f"talk.{t['id']}.o.{i}", words=P.TALK_WORDS, note=ANYONE + P.OPEN_NOTE, tag=t.get("tag", ""))
        for path, word, said in t["hints"]:
            for i, c in enumerate(pick_cards(f"talk.{t['id']}.{path}", 4, want)):
                yield listing(f"talk.{t['id']}.{path}", f"{about} You told them about it. They say: \"{said[i % len(said)]}\"", c, f"talk.{t['id']}.{path}.{i}", words=P.TALK_WORDS, note=ANYONE + P.REPLY_NOTE, tag=t.get("tag", ""))


def calls():
    n, plain = 0, hand_calls()
    for doing, (where, words) in P.DOING.items():
        for i in range(60 if doing == "shaken" else P.CALLS_EACH * 4):
            shape = P.SHAKEN[i % len(P.SHAKEN)] if doing == "shaken" else P.SHAPES[(n * 7 + i * 11) % len(P.SHAPES)]
            types = P.DOING_TYPES.get(doing)
            c = pick_cards(f"call.{doing}", 60 if doing == "shaken" else 40, (lambda c: c["type"] in types) if types else (lambda c: c["age"] >= 18))[i]
            key = f"call.{doing}.{i}"
            some = "\n\n".join("\n".join(rows) for _, _, rows in rng("shown", key).sample([q for q in plain if q[0] != doing], 2))
            yield {"id": key, "section": f"call.{doing}", "tag": "", "form": "call", "n": 8, "card": c["id"], "shape": shape[0], "system": head(key) + body(c),
                   "user": P.CALL_ASK.format(shown=some, where=where, words=words, shape=shape[1], turns=rng(key).choice([6, 7, 7, 8]))}
        n += 1


def calls_whole():
    """Both halves, from a scene that says who is on the line and what each of the two wants (calls_plain.py)."""
    n, plain, keys = 0, hand_calls(), sorted(C.SCENES)
    for doing, (where, words) in P.DOING.items():
        types = P.DOING_TYPES.get(doing)
        if doing == "shaken":
            picks = [(e, (P.SHAKEN_WITH[(i * 3 + j) % len(P.SHAKEN_WITH)], "They ask the wrong things, one after the other. They want you to come home, or to call somebody.", what.replace("You're telling them. ", ""), P.SHAKEN_TURNS[(i + j) % len(P.SHAKEN_TURNS)]))
                     for i, (e, what) in enumerate(P.SHAKEN) for j in range(14)]
        else:
            order = rng("calls", doing).sample(keys, 16)
            picks = [(k, C.SCENES[k]) for k in order]
        cards = pick_cards(f"whole.{doing}", len(picks), (lambda c: c["type"] in types) if types else (lambda c: c["age"] >= 18))
        for i, (shape, (them, they_want, you_want, turn)) in enumerate(picks):
            key = f"call.{doing}.w{i}"
            some = "\n\n".join("\n".join(rows[:-2]) for _, _, rows in rng("shown2", key).sample([q for q in plain if q[0] != doing], 2))
            yield {"id": key, "section": f"call.{doing}", "tag": "", "form": "whole", "n": 9, "max": 560, "card": cards[i]["id"], "shape": shape, "system": head(key) + body(cards[i]),
                   "user": C.ASK.format(where=where, words=words, them=them, they_want=they_want, you_want=you_want, turn=turn, shown=some, turns=rng(key).choice([6, 7, 7, 8]), sweary=rng("sw", key).choice(C.SWEARS))}
        n += 1


def texts():
    for place, (why, must, may) in T.WHAT.items():
        kind = place.split(".")[0]
        have = "\n".join([*(f"Each one has to have {{{k}}} in it, written just like that: it's filled in with {T.MEANS[k]}." for k in must.split()), *(f"It may have {{{k}}}: {T.MEANS[k]}." for k in may.split())])
        for i in range(4):
            r = rng("text", place, i)
            yield {"id": f"text.{place}.{i}", "section": f"text.{place}", "tag": "", "form": "list", "n": 12, "max": 460, "system": "You write down what people really type to each other. Plain, hurried, ordinary. Not allowed: slurs, anything sexual, real people, real companies.",
                   "user": T.ASK.format(who=T.WHO[kind], why=why, slots=have + "\n" if have else "", shown="\n".join(r.sample(T.SHOWN, 6)), n=12)}


def texts_back():
    for place, (you, so, must, may) in T.BACK.items():
        first = place.split(">")[0]
        have = "\n".join([*(f"Each one has to have {{{k}}} in it, written just like that: it's filled in with {T.MEANS[k]}." for k in must.split()), *(f"It may have {{{k}}}: {T.MEANS[k]}." for k in may.split())])
        for i in range(3):
            r = rng("back", place, i)
            yield {"id": f"text.{place}.{i}", "section": f"text.{place}", "tag": "", "form": "list", "n": 12, "max": 380, "system": "You write down what people really type to each other. Plain, hurried, ordinary. Not allowed: slurs, anything sexual, real people, real companies.",
                   "user": T.ASK_BACK.format(who=T.WHO[first.split(".")[0]], why=T.WHAT[first][0], you=you, so=so, slots=have + "\n" if have else "", shown="\n".join(r.sample(T.SHOWN, 5)), n=12)}


def overheard():
    for i, (key, types, a, b, about) in enumerate(P.PAIRS):
        for k in range(5):
            r = rng("over", key, k)
            some = "\n\n".join(r.sample(hand_talks(), 3))
            yield {"id": f"over.{key}.{k}", "section": f"over.{key}", "tag": types, "form": "over", "n": 6, "system": head(f"over{key}{k}"),
                   "user": P.OVER_ASK.format(shown=some.replace("a: ", "A: ").replace("b: ", "B: "), a=a, b=b, about=about, twist=r.choice(P.TWISTS), sweary=r.choice(P.OVER_SWEARS))}


PARTS = {"whole": calls_whole, "text": texts, "back": texts_back, "react": reactions, "danger": danger, "rob": robbing, "known": known, "police": police, "clerk": clerks, "official": officials,
         "face": faces, "talk": topics, "call": calls, "over": overheard}


def bakeoff():
    """Forty scenes from everywhere, for the three models."""
    want = [("react.bump.hothead", 0), ("react.bump.cold", 1), ("react.bump_again.joker", 0), ("react.stare.nervous", 0), ("react.stare.chatty", 1), ("react.follow.cold", 0),
            ("react.honk.hothead", 1), ("react.cut_in.joker", 1), ("react.splash.chatty", 0), ("react.block_car.hothead", 0), ("react.doorway.joker", 2), ("react.film.cold", 1), ("react.film.hothead", 0), ("react.near_miss.nervous", 0),
            ("danger.gun_out", 0), ("danger.gun_out", 1), ("danger.shot", 1), ("danger.blood", 2), ("danger.down", 0),
            ("rob.robbed.comply", 0), ("rob.robbed.comply", 3), ("rob.robbed.fight", 1), ("rob.till.comply", 2), ("rob.witness.call", 0),
            ("police.stop", 0), ("police.stop", 3), ("police.losing", 1), ("police.arrest", 2), ("police.radio_chase", 0),
            ("clerk.cafe.hurry", 0), ("clerk.hardware.chat", 1), ("clerk.pharmacy.id", 0), ("clerk.bar.closing", 2)]
    by = {}
    for part in ("react", "danger", "rob", "police"):
        for q in PARTS[part]():
            by[q["id"]] = q
    for part in ("clerk", "talk", "call", "over"):
        for q in PARTS[part]():
            by[q["id"]] = q
    out = [by[f"{k}.{i}"] for k, i in want]
    out += [by["call.late_work.0"], by["call.lost_car.1"], by["call.smoke.2"], by["call.cab.0"]]
    out += [q for q in by.values() if q["form"] == "over"][:60:20]
    return out[:40]


if __name__ == "__main__":
    if sys.argv[1] == "count":
        for part, make in PARTS.items():
            rows = list(make())
            sections = {q["section"] for q in rows}
            print(f"{part:9} {len(sections):4} places  {len(rows):5} requests  about {sum(q['n'] for q in rows):6} lines asked for")
    else:
        rows = bakeoff() if sys.argv[2] == "bakeoff" else [q for part in sys.argv[2].split(",") for q in PARTS[part]()]
        with open(sys.argv[3], "w", encoding="utf-8") as f:
            for q in rows:
                f.write(json.dumps(q, ensure_ascii=False) + "\n")
        print(len(rows), "requests")
