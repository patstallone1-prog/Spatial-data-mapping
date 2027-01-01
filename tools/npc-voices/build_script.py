#!/usr/bin/env python3
"""Build docs/city/npc-script.json from tools/npc-voices/src/*.txt (docs/163).

Format, one item a line:
  @talk name [adult] [only] [weather=fog] [hour=night]    a street topic
  @call kind                                              a phone call to the player
  o: opener    > 2 Ask price   y: player says    r: reply ("r: [2] ..." to the second y alone)    >> Word (a second step, under the last >)
               A choice is its tone (1 kind, 2 friendly or plain, 3 cool or pushy, 4 hostile words, 5 violent), then what you DO in one or
               two words; "!deed" after it: what is really done (offered only where it can be), "?when": only then. No tone: refused.
  @leave       w: hint word    y: / r: lines
  @say who                                                what you can do in any talk with them (choices.txt): > choices as above; o: what they say first, if anything of their own
  @over name [types=a,b]     a: / b: turns
  @phone doing [types=a,b] [event=x]   m: one half of a call by someone doing that; stare: close: said if you listen in
  @react kind                l: lines
  @short kind [mood]         l: 12 [tags] what is said in passing, four words at most; the digits: how bad it was, 0 to 3 (short.txt)
  @clerk kind moment         l: lines
  @serv role moment          l: lines   (role "you": the player's own; a face's id: only in its voice)
  @face id                   one of the known faces (rules.json contacts.people, whose voice it is)
  @text kind event           m: messages   > Word   y: what it sends   r: reply
A line may start with [tags]: a temper (hothead joker nervous cold chatty), a tone (reserved warm direct
expressive), a character type, m or f, mood:x, standing:x. "shown || spoken" gives the voice different words from the screen.
A * before a word: what the speaker does is done as that word is said (``beat``, which word it is).
The sums the faces pay (rules.json contacts.sums) are lines too: ``amounts``, made here.
Ids are a hash of the section and the words, so a changed line is recorded again and no other is.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "docs" / "city" / "npc-script.json"
RULES = OUT.with_name("rules.json")
TONES = {"reserved", "warm", "direct", "expressive"}
TEMPERS = {"hothead", "joker", "nervous", "cold", "chatty"}
TYPES = {
    "local": [], "nurse": ["nurse", "pharmacy_tech"], "contractor": ["construction", "mechanic", "warehouse_worker"],
    "retiree": ["retiree"], "teen": [], "student": ["student"], "tech": ["software_engineer", "remote_worker", "office_worker"],
    "dogwalker": [], "tourist": [], "cook": ["cook", "baker"], "busdriver": ["bus_driver", "taxi_driver"],
    "courier": ["delivery_driver", "mail_carrier"], "parent": [], "oldtimer": [],
    "security": ["security_guard", "night_auditor"], "barista": ["barista", "server", "bartender"], "jogger": [],
}
PREFIX = {"talk": "t", "call": "p", "over": "o", "phone": "m", "react": "r", "clerk": "c", "serv": "s", "text": "x", "leave": "l", "say": "y"}
used = {}
#: What a choice may really do (docs/city/talk-run.mjs, view.mjs and server/live/play.mjs do them) and when it is there.
MOST_SHORT = 4
DEEDS = {"chat", "go", "help", "insult", "threaten", "attack", "rob", "checkout", "menu", "browse", "how", "counter_chat", "complain", "giveup", "give_11", "give_20"}
WHEN = {"wronged", "heat"}


def choice(raw, where):
    """"2 Ask price !deed ?when" -> {word, tone, does, if}."""
    hit = re.fullmatch(r"([1-5]) ([A-Z][a-z]+(?: [a-z]+)?)((?: [!?]\w+)*)", raw)
    if not hit:
        sys.exit(f"{where}: a choice is a tone (1 to 5) and one or two plain words, not: {raw}")
    out = {"word": hit[2], "tone": int(hit[1])}
    for bit in hit[3].split():
        key, known = ("does", DEEDS) if bit[0] == "!" else ("if", WHEN)
        if bit[1:] not in known:
            sys.exit(f"{where}: nobody knows how to {bit}")
        out[key] = bit[1:]
    return out


def unlike(hints, where):
    """No two choices alike in one list."""
    words = [h["word"].lower() for h in hints]
    if len(set(words)) < len(words):
        sys.exit(f"{where}: two choices alike: {', '.join(words)}")
    for h in hints:
        unlike(h.get("then", []), f"{where} > {h['word']}")




def line(kind, key, raw, you=None):
    who = {"you": you} if you else {}
    while (hit := re.match(r"\[([^\]]+)\]\s*", raw)):
        for tag in hit.group(1).split(","):
            tag = tag.strip()
            if tag in TONES:
                who.setdefault("tone", []).append(tag)
            elif tag in TEMPERS:
                who.setdefault("temper", []).append(tag)
            elif tag in TYPES:
                who.setdefault("types", []).append(tag)
            elif tag in ("m", "f"):
                who["sex"] = tag
            elif tag.split(":")[0] in ("mood", "standing"):
                name, value = tag.split(":")
                who.setdefault(name, []).append(value)
            else:
                sys.exit(f"unknown tag [{tag}] in {kind} {key}")
        raw = raw[hit.end():]
    shown, _, spoken = raw.partition(" || ")
    beat = next((i for i, w in enumerate(shown.split()) if w.startswith("*")), None)
    shown = shown.replace("*", "")
    ident = PREFIX[kind] + hashlib.sha1(f"{kind}|{key}|{who}|{shown}".encode()).hexdigest()[:7]
    if ident in used:
        sys.exit(f"the same line twice in {kind} {key}: {shown}")
    used[ident] = True
    out = {"id": ident, "t": shown}
    if spoken:
        out["say"] = spoken
    if beat is not None:
        out["beat"] = beat
    if who:
        out["who"] = who
    if "{" in shown:
        out["text_only"] = True
    return out


#: Where "he" in a line is the player: those lines are made twice, for a man and for a woman (``who.you``).
YOU_ARE_THEM = {f"react.{k}" for k in ("bump bump_again shove block stare follow too_close run_past honk honk_long near_miss splash block_car car_block bad_park doorway film cut_in eavesdrop interrupt_call jump fall wet bike_walk walk_off "
                                       "litter carry yard gun_out weapon_out shot after_shot fist punched sidewalk_car blood known_friend known_cool known_sore known_scared known_owes").split()}
HERS = [(r"\b(some|this|that|a|the|one|same) guy\b", r"\1 woman"), (r"\b(some|this|that|a|the|one|same) (man|dude)\b(?!')", r"\1 woman"), (r"\bhe\b", "she"), (r"\bhim\b", "her"), (r"\bhis\b", "her"), (r"\bhimself\b", "herself"), (r"\bsir\b", "ma'am")]


def for_both(section, raw):
    """``raw``, and as it is said of a woman when it says "he" of the player: [(line, who the player is)]."""
    if section not in YOU_ARE_THEM and section.split(".")[1:2] not in (["robbed"], ["witness"], ["till"], ["police"]):
        return [(raw, None)]
    if re.search(r"\b(ma'am|lady|she|her)\b", raw, re.I):
        return [(raw, None)]
    hers = raw
    for a, b in HERS:
        hers = re.sub(a, lambda m, b=b: (lambda w: w[0].upper() + w[1:] if m.group(0)[0].isupper() else w)(m.expand(b)), hers, flags=re.I)
    return [(raw, None)] if hers == raw else [(raw, "m"), (hers, "f")]


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split()


def number(n):
    """A sum as it is said: 45, 1,250 ("twelve fifty"), 18,000."""
    if n >= 1000 and n % 1000:
        return f"{number(n // 100)} hundred" if n % 100 == 0 else f"{number(n // 100)} {number(n % 100)}"
    if n >= 1000:
        return f"{number(n // 1000)} thousand"
    if n >= 100:
        return f"{number(n // 100)} hundred" + (f" and {number(n % 100)}" if n % 100 else "")
    if n < 20:
        return ONES[n]
    return TENS[n // 10] + (f"-{ONES[n % 10]}" if n % 10 else "")


def spoken_words(t):
    """How many words it is: what has a letter or a figure in it."""
    return len([w for w in t.split() if re.search(r"[A-Za-z0-9]", w)])


def plain(t):
    """The same words, however loud: a question is not a statement."""
    return re.sub(r"[^a-z0-9' ]", "", t.lower().replace("-", " ")).strip() + ("?" if t.rstrip().endswith("?") else "")


def passing(key, mood, body, where):
    """"12 [hothead] Idiot." -> {id, t, g: [1, 2], m: mood, who}. The same words in one mood are one line, whatever they are said of."""
    hit = re.fullmatch(r"([0-3]+) ((?:\[[^\]]+\] )?)(.+)", body)
    if not hit or not 1 <= spoken_words(hit[3]) <= MOST_SHORT:
        sys.exit(f"{where}: how bad it was (0 to 3), then one to four words, not: {body}")
    tags = [t.strip() for t in hit[2].strip("[] ").split(",") if t.strip()]
    if set(tags) - TEMPERS:
        sys.exit(f"{where}: a phrase in passing goes by temper alone: {body}")
    return {"id": "q" + hashlib.sha1(f"{mood}|{hit[3]}".encode()).hexdigest()[:7], "t": hit[3], "g": [int(d) for d in hit[1]], "m": mood, **({"who": {"temper": tags}} if tags else {})}


def recorded_elsewhere(doc):
    """Where the same words stand in the script already: ``also`` (cried out, or said in a robbery), ``mild`` (said in a talk: not
    for anything bad). Somebody who has recorded them there is heard from there."""
    strong, mild = {}, {}

    def walk(v, to):
        if isinstance(v, list):
            return [walk(x, to) for x in v]
        if isinstance(v, dict):
            if isinstance(v.get("t"), str):
                if not v.get("text_only") and "you" not in v.get("who", {}):
                    to.setdefault(plain(v["t"]), []).append(v["id"])
                return None
            for k, x in v.items():
                if k != "you":
                    walk(x, to)
        return None
    walk(doc["react"], strong)
    walk([doc["service"].get(r, {}) for r in ("robbed", "witness", "till")], strong)
    walk([doc["talk"], doc["overheard"], doc["monologues"], doc["clerk"], doc["choices"], doc["leave"]], mild)
    for lines in doc["short"].values():
        for q in lines:
            for name, of in (("also", strong), ("mild", mild)):
                if plain(q["t"]) in of:
                    q[name] = of[plain(q["t"])]


def amounts():
    """Each sum a face can offer, said by whoever buys that kind of thing."""
    faces = json.loads(RULES.read_text(encoding="utf-8"))["contacts"]
    out = {}
    for kind, sums in faces["sums"].items():
        out[kind] = {}
        for n in sums:
            words = number(n) + ", cash."   # (no unit: the city's money has a name of its own)
            out[kind][str(n)] = {"id": "n" + hashlib.sha1(f"{kind}|{n}".encode()).hexdigest()[:7], "say": words[0].upper() + words[1:]}
    return out


def build():
    doc = {"version": 1, "types": TYPES, "leave": {"words": [], "you": [], "replies": [], "done": []}, "talk": [], "overheard": [],
           "monologues": [], "react": {}, "short": {}, "clerk": {}, "text": {}, "calls": [], "service": {}, "choices": {}, "first": {}, "faces": [], "amounts": amounts()}
    calls = {}
    for src in sorted((HERE / "src").glob("*.txt")):
        kind = key = node = hint = sub = turns = None
        for number, raw in enumerate(src.read_text(encoding="utf-8").splitlines(), 1):
            raw = raw.strip()
            if not raw or raw.startswith("#"):
                continue
            if raw.startswith("@"):
                bits = raw[1:].split()
                kind, rest = bits[0], bits[1:]
                flags = [b for b in rest[1:] if "=" not in b]
                opts = dict(b.split("=") for b in rest if "=" in b)
                hint = sub = None
                if kind == "leave":
                    key = "leave"
                elif kind in ("talk", "call"):
                    key = rest[0]
                    node = {"id": key, "open": [], "hints": []}
                    if "adult" in flags:
                        node["adult"] = True
                    if "only" in flags:
                        node["only"] = True
                    if opts:
                        node["when"] = {k: v.split(",") for k, v in opts.items()}
                    doc["talk" if kind == "talk" else "calls"].append(node)
                elif kind == "say":
                    key = rest[0]
                    node = {"hints": doc["choices"].setdefault(key, []), "open": doc["first"].setdefault(key, [])}
                elif kind == "over":
                    key, turns = rest[0], []
                    node = {"id": key, "turns": turns}
                    if "types" in opts:
                        node["types"] = opts["types"].split(",")
                    doc["overheard"].append(node)
                elif kind == "phone":
                    n = calls[rest[0]] = calls.get(rest[0], 0) + 1
                    key, turns = f"{rest[0]}.{n}", []
                    node = {"id": key, "doing": rest[0], "lines": turns}
                    if "event" in opts:
                        node["event"] = opts["event"]
                    if "types" in opts:
                        node["types"] = opts["types"].split(",")
                    doc["monologues"].append(node)
                elif kind == "face":
                    doc["faces"].append(rest[0])
                elif kind == "react":
                    key = rest[0]
                    turns = doc["react"].setdefault(key, [])
                elif kind == "short":
                    key, mood = rest[0], rest[1] if len(rest) > 1 else "annoyed"
                    turns = doc["short"].setdefault(key, [])
                elif kind in ("clerk", "serv"):
                    key = f"{rest[0]}.{rest[1]}"
                    turns = doc["clerk" if kind == "clerk" else "service"].setdefault(rest[0], {}).setdefault(rest[1], [])
                elif kind == "text":
                    key = f"{rest[0]}.{rest[1]}"
                    group = doc["text"].setdefault(rest[0], [])
                    node = {"id": key, "event": rest[1], "msgs": [], "hints": []}
                    group.append(node)
                else:
                    sys.exit(f"{src.name}:{number}: unknown section {raw}")
                continue
            if raw.startswith(">"):
                deep = raw.startswith(">>")
                made = choice(raw.lstrip(">").strip(), f"{src.name}:{number}")
                made = {"id": f"{key}.{made['word'].lower().replace(' ', '_')}", **made, "you": [], "replies": []}
                if deep:
                    sub = made
                    hint.setdefault("then", []).append(made)
                else:
                    hint, sub = made, None
                    node["hints"].append(made)
                continue
            tag, _, body = raw.partition(": ")
            at = sub or hint
            if kind == "leave":
                if tag == "w":
                    doc["leave"]["words"].append(body)
                else:
                    doc["leave"][{"y": "you", "d": "done"}.get(tag, "replies")].append(line("leave", tag, body))   # (d: all that could be said has been)
            elif tag == "o":
                node["open"].append(line(kind, key, body))
            elif tag == "y":
                at["you"].append(line(kind, f"{at['id']}.y", body))
            elif tag == "r":
                to = re.match(r"\[([12])\] ", body)      # (an answer to the first, or the second, of what you can say there)
                at["replies"].append(line(kind, at["id"], body[to.end():] if to else body) | ({"to": int(to.group(1))} if to else {}))
            elif tag in ("a", "b"):
                turns.append({"s": tag, **line(kind, f"{key}.{len(turns)}", body)})
            elif tag in ("stare", "close"):
                node[tag] = line(kind, f"{key}.{tag}", body)
            elif tag == "m" and kind == "text":
                node["msgs"].append(line(kind, key, body))
            elif kind == "short":
                turns.append(passing(key, mood, body, f"{src.name}:{number}"))
            elif tag in ("m", "l"):
                section = f"{'react' if kind == 'react' else 'serv'}.{key}"
                turns += [line(kind, key, t, you) for t, you in (for_both(section, body) if kind in ("react", "serv") else [(body, None)])]
            else:
                sys.exit(f"{src.name}:{number}: {raw}")
    for talk in doc["talk"] + doc["calls"] + [t for all_ in doc["text"].values() for t in all_]:
        unlike(talk["hints"], talk["id"])
    doc["first"] = {k: v for k, v in doc["first"].items() if v}
    for who, hints in doc["choices"].items():
        unlike(hints, who)
    recorded_elsewhere(doc)
    return doc


def dump(value, depth=0):
    """JSON with one script line to a row, so a change reads as one."""
    flat = json.dumps(value, ensure_ascii=False, separators=(", ", ": "))
    if not isinstance(value, (dict, list)) or (isinstance(value, dict) and "t" in value) or len(flat) < 90:
        return flat
    pad, end = " " * (depth + 1), " " * depth
    if isinstance(value, list):
        return "[\n" + ",\n".join(pad + dump(v, depth + 1) for v in value) + f"\n{end}]"
    return "{\n" + ",\n".join(f"{pad}{json.dumps(k)}: {dump(v, depth + 1)}" for k, v in value.items()) + f"\n{end}}}"


if __name__ == "__main__":
    document = build()
    OUT.write_text(dump(document) + "\n", encoding="utf-8")
    print(len(used), "lines,", OUT.stat().st_size, "bytes")
