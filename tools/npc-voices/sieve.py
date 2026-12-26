#!/usr/bin/env python3
"""What the model wrote, sieved (docs/179, section 6.3): out go lines that are polite, long, explaining, staged,
near copies of one another or of the old script, or that say what nobody may say here.

    python3 tools/npc-voices/sieve.py <old-script.json> <out.jsonl> <raw.jsonl>...        and why each one went

Lines: {id, section, tag, form, card, t}. Calls and pairs are kept whole or not at all: {..., lines: [...], stare, close}.
"""
import collections
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from texts_plain import BACK, WHAT  # noqa: E402

TEXTS = {**WHAT, **{k: v[1:] for k, v in BACK.items()}}

POLITE = re.compile(r"\b(sorry|thanks|thank you|please|okay|hon|dear|excuse me|pardon|welcome|appreciate|my apologies|sweetheart|darling|honey)\b", re.I)
ROUGH = re.compile(r"\b(fuck\w*|motherfuck\w*|shit\w*|bullshit|horseshit|asshole\w*|ass|dumbass|jackass|smartass|\w+-ass|goddamn\w*|damn\w*|dammit|hell|bastard\w*|son of a bitch|bitching|prick\w*|dick|dickhead\w*|crap\w*|piss\w*|screw(ed)?|balls|bullcrap|arse)\b", re.I)
STOCK = [re.compile(p, re.I) for p in (
    r"\b(buddy|pal|chief|bub|champ|sport|kiddo|sweet cheeks|princess|sunshine|hotshot|tough guy|big guy|hero|einstein|sherlock|genius|slick|cupcake|snowflake|toots|missy|boy|punk|fella)\b",
    r"watch (where|it\b|your step|yourself)", r"(got|have) a problem", r"do i look like", r"last time i checked", r"piece of work", r"well,? well", r"you know what\b", r"^look,", r"^listen,", r"swear to god",
    r"^not today", r"wrong with you", r"have a (nice|good|great)", r"move along", r"get lost", r"keep walking", r"nice try", r"(some|a lot of|the) nerve", r"your (mother|mama|mom) (teach|raise|never)", r"are you,? blind", r"free country", r"own the (place|sidewalk|street|road)",
    r"\bcute\b", r"personal space", r"mind your own", r"take a picture", r"lasts longer", r"didn'?t see (that|you) coming", r"bless your heart", r"what (a|the) day", r"just my luck", r"story of my life", r"trust me", r"believe me", r"no offen[sc]e", r"i understand", r"i appreciate",
    r"at the end of the day", r"in this (town|city),", r"this city\b.*(never|always|gets)", r"you'?ll regret", r"mess(ing|ed)? with the wrong", r"you (just )?made a big mistake", r"last mistake", r"teach you", r"lesson", r"or else", r"(big|huge) mistake", r"dance", r"playing? (this |that |any )?games?", r"last warning", r"don.?t make me\b", r"another day, another", r"can.?t process", r"crying out loud", r"piece of (shit|trash)", r"count to (three|five|ten)", r"before i (call|lose|do|make|get)", r"i'?m warning you", r"what'?s your deal",
    r"\bclown\b", r"circus", r"\bninja", r"\bzombie", r"\bkaren\b", r"bull in a china", r"pinball", r"bumper cars?", r"human traffic", r"yoga", r"kale", r"avocado", r"tofu", r"kombucha", r"\bas they say\b", r"\bfeel(s|ing)? (like )?(so |very )?(sad|angry|scared|happy|upset|frustrated)",
)]
NEVER = [re.compile(p, re.I) for p in (
    r"\b(retard\w*|fag\w*|dyke|tranny|spic|chink|gook|kike|nigg\w*|wetback|gyp\w*|coon|cripple\w*|midget|spaz\w*|cunt\w*|whore\w*|slut\w*|bitch(es)?)\b(?<!son of a bitch)", r"\b(sex\w*|naked|nude|boner|cock|tits?|boobs?|horny|penis|vagina|porn\w*|orgasm|erection|jerk(ing)? off|blow ?job|rape\w*|molest\w*|condom|lap dance|hooker)\b",
    r"\b(fat|obese|fatso|lardass|chubby|skinny|anorexic|ugly bitch)\b", r"\b(crackhead|junkie|methhead|tweaker|crack ?whore|bum|hobo|homeless)\b", r"\b(gay|lesbian|homo|queer|trans)\b", r"\b(jews?|jewish|muslim\w*|islam|christ\w*|jesus|hindu\w*|allah|black guy|white guy|asian|mexican|chinese|indian guy|immigrant\w*|illegals?|foreigner)\b",
    r"\b(uber|lyft|doordash|google|facebook|meta|apple|amazon|tesla|waymo|twitter|instagram|tiktok|youtube|netflix|starbucks|walgreens|cvs|safeway|costco|target|walmart|ikea|airbnb|venmo|paypal|cash ?app|zelle|craigslist|yelp|linkedin|salesforce|philz|blue bottle|toyota|honda|ford|bmw|mercedes|prius|civic|corolla|subaru|lexus|audi|porsche|ferrari|rolex|nike|adidas|gucci|prada|patagonia|lululemon|allbirds|crocs|iphone|android|samsung|mcdonald'?s|burger king|taco bell|wendy'?s|subway|kfc|domino'?s|coca|coke|pepsi|red bull|budweiser|excel|zoom|slack|spotify|uggs?|vans|trader joe'?s|whole foods|home depot|ups|fedex|usps|at&t|verizon|comcast|disney\w*|star wars|marvel|batman|superman|spider-?man|hulk|terminator|godzilla|shrek|simpsons?|harry potter)\b",
    r"\b(trump|biden|obama|clinton|newsom|musk|bezos|zuckerberg|pelosi|harris|putin|hitler|nazi\w*|elvis|beyonc|taylor swift|kardashian|oprah|tyson|bruce lee|jackie chan|bolt|brady|giants|49ers|niners|warriors|steph|curry)\b",
    r"\b(kill (you|him|her|them) (all|slow)|suicide|kill (yourself|myself)|hang (yourself|myself)|school shoot\w*|bomb|terroris\w*)\b", r"\b(gta|grand theft|san andreas|vice city|los santos|npc|video game)\b", r"\b(as an ai|language model|character|the scene)\b",
)]
BRIT = re.compile(r"\b(pavement|mate|bloody|bloke|quid|flat ?mate|queue|lorry|petrol|rubbish|bin|trousers|cheeky|innit|arse|wanker|bollocks|mum|kerb|tyre)\b", re.I)
CAPS_OK = {"OK", "SF", "ATM", "DMV", "BART", "ID", "TV", "ER", "PM", "AM", "I", "A", "MRI", "IV", "DNA", "RSVP", "IRS", "HR", "CEO", "PTA", "GPS", "USB", "TSA", "APB", "BMW"}
MOVE_LEAK = re.compile(r"^(order|price|look|warn\w*|tell them|deal|plain|agree\w*|ranking|gossip|witness|remark)\s*:", re.I)


def tidy(t):
    t = t.strip().strip("\"“”").strip()
    t = t.replace("’", "'").replace("‘", "'").replace("“", "").replace("”", "").replace("\"", "").replace("…", "...")
    t = re.sub(r"\s*(—|–|--)\s*$", "—", t)
    t = re.sub(r"\s*(—|–|--)\s*(?=\S)", ", ", t)
    t = re.sub(r"\.\.\.+\s*(?=\w)", ", ", t)
    t = re.sub(r"\.\.\.+$", "—", t)
    t = re.sub(r"\bO\.?K\.?(?=\W|$)", "okay", t, flags=re.I)
    t = re.sub(r"\s+", " ", t).replace(" ,", ",").replace(",,", ",").replace("?.", "?").replace("!!", "!")
    # (No holy names: the line without its "Jesus, ..." says as much.)
    t = re.sub(r"^(jesus|christ)( fucking)?( christ)?[,.!]\s+(?=\S)", "", t, flags=re.I)
    t = re.sub(r"(?<=[.!?,])\s+(jesus|christ)( fucking)?( christ)?(?=[.!?]|$)[.!]?", "", t, flags=re.I)
    t = re.sub(r", [AB](?=[.!?]|$)", "", t)
    t = re.sub(r"(?i)\b(the|a|an|is|was|i|just|you|my|and|but|to|of|we|with|she|he|they|because|if|so|your|his|her|gonna|mean)\.$", r"\1—", t) if len(t.split()) > 2 else t
    if t and t[-1] not in ".?!—":
        t += "."
    return t[:1].upper() + t[1:]


words = lambda t: re.findall(r"[a-z0-9']+", t.lower())


def fault(t, most=16, polite=True):
    w = words(t)
    if not w or len(t) < 3:
        return "empty"
    if len(w) > most:
        return "long"
    if re.search(r"[*\[\]()<>{}#_/\\|~^=]|[^\x00-\x7f—é]", t):
        return "marks"
    if any(x.isupper() and len(x) > 1 and x not in CAPS_OK for x in re.findall(r"[A-Za-z]+", t)):
        return "capitals"
    if MOVE_LEAK.search(t):
        return "instruction"
    for p in NEVER:
        if p.search(t):
            return "never"
    for p in STOCK:
        if p.search(t):
            return "stock"
    if BRIT.search(t):
        return "british"
    if polite and POLITE.search(t):
        return "polite"
    if t.count("!") > 3:
        return "shouting"
    if len(re.findall(r"\blike (a|an|you|my|some|it)\b", t)) > 1:
        return "similes"
    return None


def grams(t, n=5):
    w = words(t)
    return {tuple(w[i:i + n]) for i in range(len(w) - n + 1)}


STOP = set("the a an and or but of to in on at for with is it's its it that this you your i i'm my me we he she they them his her was be are do don't not no so just got get have has had what who if out up down off from as like one all can can't".split())
key = lambda t: frozenset(w for w in words(t) if w not in STOP)


class Seen:
    """What has been taken, to keep near copies out: five words in a row anywhere, and within a section (``where``)
    what the line is made of. Short cries are anybody's: "No!" may be said in two places, not twice in one."""
    def __init__(self):
        self.grams, self.by, self.sets = {}, collections.defaultdict(list), []

    def copy(self, t, where="", loose=0.6):
        if any(g in self.grams for g in grams(t)):
            return True
        k = key(t)
        if (where, tuple(words(t))) in self.by or (len(words(t)) > 4 and tuple(words(t)) in self.by):
            return True
        if not k:
            return False
        near = collections.Counter(i for w in k for i in self.by.get((where, w), ()))
        return any(n / len(k | self.sets[i]) > (loose if len(k) > 2 else 0.99) for i, n in near.most_common(12))

    def add(self, t, where=""):
        for g in grams(t):
            self.grams[g] = True
        k = key(t)
        self.sets.append(k)
        n = len(self.sets) - 1
        for w in k:
            self.by[(where, w)].append(n)
        self.by[(where, tuple(words(t)))].append(n)
        self.by[tuple(words(t))].append(n)


def told():
    """What each card says of its person, and each moment of itself, in its own words: a line may not hand those back."""
    import places as P
    from cards import cards
    from guess import situation
    own = {c["id"]: key(c["who"]) for c in [*cards(), *P.OFFICERS, *P.CLERKS]}
    return own, situation


def echoes(t, card, moment):
    k = {w for w in key(t) if len(w) > 3}
    return bool(k & card) or (len(k & moment) >= 2 and len(k & moment) >= 0.6 * len(k)) or (len(k) > 1 and k <= moment)


NUM = re.compile(r"^\s*(?:\d+|[-•])\s*[.):\-]?\s*")


def parse(row):
    """The lines in one answer: a list, or a call's {lines, stare, close}, or a pair's turns."""
    raw = [r.strip() for r in row["text"].splitlines() if r.strip()]
    if row["form"] == "call":
        out = {"lines": [], "stare": None, "close": None}
        for r in raw:
            r = NUM.sub("", r).strip("* ")
            m = re.match(r"(?i)\**(stare|close)\**\s*:\s*(.+)", r)
            if m:
                out[m.group(1).lower()] = tidy(m.group(2))
            elif not re.match(r"(?i)(then|me|you|them)\b.*:$", r):
                out["lines"].append(tidy(r))
        return out
    if row["form"] == "whole":      # (Both halves were written; one is heard. The other stays in the file, for the reader.)
        raw = [q for r in raw for q in re.split(r"\s(?=(?:YOU|THEM):\s)", r)]
        both = [(m.group(1), tidy(m.group(2).strip("*\" "))) for r in raw if (m := re.match(r"\W*(?:\d+\W+)?(YOU|THEM)\W*:\W*(.+)", r))]
        return {"lines": [t for w, t in both if w == "YOU"], "both": both, "stare": None, "close": None}
    if row["form"] == "over":
        raw = [q for r in raw for q in re.split(r"\s(?=[AB]:\s)", r)]
        return [(m.group(1).lower(), tidy(m.group(2))) for r in raw if (m := re.match(r"\**([AB])\**\s*:\s*(.+)", NUM.sub("", r) if not r[:1] in "AB" else r))]
    return [tidy(re.sub(r"^\((.*?)\)\s*", "", NUM.sub("", r))) for r in raw if NUM.match(r)]


def old_lines(path):
    out = []

    def walk(v):
        if isinstance(v, list):
            return [walk(x) for x in v]
        if isinstance(v, dict):
            if isinstance(v.get("t"), str):
                out.append(v["t"])
            for x in v.values():
                walk(x)
    walk(json.loads(Path(path).read_text(encoding="utf-8")))
    return out


def main(old, out, raws):
    seen, why, kept, opens, total = Seen(), collections.Counter(), [], collections.defaultdict(collections.Counter), 0
    for t in old_lines(old):
        for g in grams(t):
            seen.grams[g] = True
    cards, situation = told()
    for raw in raws:
        for line in open(raw, encoding="utf-8"):
            row = json.loads(line)
            got = parse(row)
            row["form"] = "call" if row["form"] == "whole" else row["form"]
            base = {k: row.get(k) for k in ("id", "section", "tag", "form", "card", "shape", "model") if row.get(k)}
            if row["section"].startswith("text."):      # (Typed, not said: as it was typed, with the slots its moment has to have.)
                _, must, may = TEXTS[row["section"][5:]]
                for i, t in enumerate(NUM.sub("", r.strip()).strip('" ') for r in row["text"].splitlines() if NUM.match(r.strip())):
                    total += 1
                    slots, plain = set(re.findall(r"\{(\w+)\}", t)), re.sub(r"\{\w+\}", "seven", t)
                    f = "slots" if not set(must.split()) <= slots or slots - set(f"{must} {may}".split()) else fault(plain, 20) or ("copy" if seen.copy(plain, row["section"]) else None)
                    why[f or "kept"] += 1
                    if not f:
                        seen.add(plain, row["section"])
                        kept.append({**base, "id": f"{row['id']}#{i}", "t": t})
            elif row["form"] == "list":
                for i, t in enumerate(got):
                    total += 1
                    f = fault(t, 20 if row["section"].startswith("talk") else 17)
                    first = " ".join(words(t)[:2])
                    if not f and len(words(t)) > 4 and opens[row["section"]][first] >= 8:
                        f = "opening"
                    if not f and echoes(t, cards.get(row.get("card"), frozenset()), key(situation(row["section"]))):
                        f = "echo"
                    if not f and seen.copy(t, row["section"]):
                        f = "copy"
                    why[f or "kept"] += 1
                    if not f:
                        seen.add(t, row["section"])
                        opens[row["section"]][first] += 1
                        kept.append({**base, "id": f"{row['id']}#{i}", "t": t})
            else:
                total += 1
                if row["form"] == "call":   # (A call does without a line or two that will not do; a talk does not.)
                    good = [t for t in got["lines"] if not re.match(r"(?i)lines?\b.{0,3}$|(you're|you|your) (are |knee|hand|feet|back)?\s*(sitting|standing|walking|holding|leaning|still|running|at|in|on|by)\b.*\b(you|your)\b|.*\b(the other end|other end of the line)\b", t) and not fault(t, 22, polite=False) and not (len(words(t)) > 4 and seen.copy(t, row["section"], 0.75))]
                    if len(good) >= 5 and len(good) >= len(got["lines"]) - 3:
                        got["lines"] = good[:9]
                turns = got["lines"] if row["form"] == "call" else [t for _, t in got]
                bad = [f for t in turns if (f := fault(t, 22, polite=False))]
                f = bad[0] if bad else "short" if len(turns) < (5 if row["form"] == "call" else 5) else "long" if len(turns) > (10 if row["form"] == "call" else 11) else None
                if row["form"] == "call":   # (One that is missing or no good is made up from calls-asides.txt.)
                    for k in ("stare", "close"):
                        if not got[k] or fault(got[k]) or seen.copy(got[k], k):
                            got[k] = None
                        else:
                            seen.add(got[k], k)
                if not f and sum(seen.copy(t, row["section"], 0.75) for t in turns if len(words(t)) > 4):
                    f = "copy"
                why[f or "kept"] += 1
                if not f:
                    for t in turns:
                        seen.add(t, row["section"])
                    kept.append({**base, **(got if row["form"] == "call" else {"turns": got})})
    with open(out, "w", encoding="utf-8") as f:
        for k in kept:
            f.write(json.dumps(k, ensure_ascii=False) + "\n")
    print(total, "read;", dict(why.most_common()))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
