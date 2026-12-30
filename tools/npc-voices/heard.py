"""Whether the right words were heard (docs/185): by how they sound, not by how the recogniser spells them.

It writes "15" for fifteen, "damn it" for dammit and Carl for Karl. Pure, so that it is tested without a model."""
import difflib
import re

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "- - twenty thirty forty fifty sixty seventy eighty ninety".split()
SWAPS = (("\u2019", "'"), ("%", " percent"), ("'ve", " have"), ("god damn", "goddamn"), ("damn it", "dammit"), ("all right", "alright"), ("okay", "ok"), ("gonna", "going to"),
         ("wanna", "want to"), ("gotta", "got to"), ("'em", "them"), ("mister", "mr"), ("'til", "till"), ("you have been", "you been"), ("getcha", "get you"), ("whatcha", "what you"), ("dunno", "do not know"), ("don't know", "do not know"), ("shoulda", "should have"), ("coulda", "could have"),
         ("woulda", "would have"), ("outta", "out of"), ("geez", "jeez"))
SOUNDS = ((r"\bwho", "hu"), (r"\bkn", "n"), (r"\bwr", "r"), (r"tch|ch|sh", "x"), (r"wh", "w"), (r"ph", "f"), (r"gh", ""), (r"ck", "k"), (r"c(?=[eiy])", "s"), (r"[cq]", "k"), (r"z", "s"), (r"d", "t"))


def number(n, way=0):
    """As it is said: 250 "two hundred fifty"; (1) "two hundred and fifty"; (2) 1250 "twelve fifty", 4500 "forty five hundred"."""
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (f" {ONES[n % 10]}" if n % 10 else "")
    if way == 2 and 1000 < n < 10000 and n // 100 % 10:
        return f"{number(n // 100)} {number(n % 100) if n % 100 else 'hundred'}"
    link = " and " if way == 1 else " "
    if n < 1000:
        return f"{ONES[n // 100]} hundred" + (link + number(n % 100) if n % 100 else "")
    return f"{number(n // 1000, way)} thousand" + ((link if n % 1000 < 100 else " ") + number(n % 1000, way) if n % 1000 else "") if n < 10 ** 6 else str(n)


def norm(s, way=0):
    s = re.sub(r"(?<=\d),(?=\d)", "", s.lower())
    s = re.sub(r"\$(\d+)", r"\1 dollars", s)
    for a, b in SWAPS:
        s = s.replace(a, b)
    return re.sub(r"\d+", lambda m: f" {number(int(m[0]), way)} ", re.sub(r"[^a-z0-9 ]", " ", s.replace("'", ""))).split()


def sound(words):
    """The consonants of it, those alike as one: what is left of a word however it is spelt."""
    s = " ".join(words)
    for a, b in SOUNDS:
        s = re.sub(a, b, s)
    first, s = s[:1], re.sub(r"[aeiouyhw ]", "", s)
    return (first if first in "aeiouyhw" and len(s) < 2 else "") + re.sub(r"(.)\1+", r"\1", s)


#: Cries: the recogniser writes "Oh" for "Ow!" and "Ah" for "Aah!". In a line of one or two words that is no fault.
CRIES = {"oh", "ohh", "ooh", "ow", "ouch", "ah", "aah", "agh", "argh", "ugh", "uh", "oof", "off", "huh", "hah", "ha"}


def like(x, y):
    return difflib.SequenceMatcher(None, x, y).ratio()


def alike(x, y):
    return x == y or x in CRIES and y in CRIES or like(x, y) >= .8 or sound([x]) == sound([y]) and like(x, y) > .55


def wrong(want, heard):
    """Share of the words that did not come through; a word joined, split or spelt otherwise is not wrong."""
    return min(_wrong(norm(want), norm(heard, way)) for way in ((0, 1, 2) if re.search(r"\d", heard) else (0,)))


def _wrong(a, b):
    if "".join(a) == "".join(b) or b and len(a) != len(b) and sound(a) == sound(b) and like("".join(a), "".join(b)) >= .8:
        return 0.0
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (not alike(x, y)))
    return round(d[-1] / max(1, len(a)), 3)


def allowed(n):
    """How much of a line of ``n`` words may be heard otherwise."""
    return .13 if n > 4 else .0 if n < 3 else .26
