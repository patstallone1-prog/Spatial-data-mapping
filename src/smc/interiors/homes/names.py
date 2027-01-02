"""What each room is for, once all of a home is cut and its ways are known (docs/230-homes.md).

The cut names rooms one storey at a time, so a large home came out with a dozen offices, one behind the other, and two bedrooms. Here the
whole home is looked at: enough bedrooms for its size, each off a hall; one of every other room before a second of any; what one walks
through to get on is a room for everybody; what lies behind a bedroom belongs to it.
"""

from __future__ import annotations

from . import finish as F
from . import plan as P

#: What may be renamed. The rest (kitchen, baths, halls, the parents' room) was cut for what it is.
FREE = {"office", "library", "media", "games", "family", "music", "studio", "dressing", "bedroom"}
BEDS = {"primary_bedroom", "bedroom"}
#: Rooms for everybody: (least, most m2, wants a window).
SHARED = {"family": (15, 34, True), "library": (9, 28, True), "office": (6, 18, True), "studio": (9, 20, True), "music": (10, 26, True), "media": (12, 28, False), "games": (14, 28, False)}
WALKED = {"family", "library", "games", "music"}  # one may pass through these to another room


def reach(s, start, without=None):
    """The rooms one gets to from ``start`` by the storey's ways, as if ``without`` were shut."""
    got, todo = {id(start)}, [start]
    while todo:
        r = todo.pop()
        for o in s["openings"]:
            a, b = o["rooms"]
            q = b if a is r else a if b is r else None
            if q is not None and q is not without and id(q) not in got:
                got.add(id(q))
                todo.append(q)
    return got


def place(s, r, start):
    """How one comes to a room: the kinds one comes from, and the rooms behind it."""
    if r is start:
        return {"outside"}, [q for q in s["rooms"] if q is not r and q["cls"] == "room"]
    got = reach(s, start, r)
    near = [b if a is r else a for a, b in (o["rooms"] for o in s["openings"]) if a is r or b is r]
    return {q["kind"] for q in near if id(q) in got}, [q for q in s["rooms"] if q is not r and id(q) not in got and q["cls"] != "closed"]


def beds_for(area):
    """Bedrooms a home of this many m2 has."""
    return max(1, min(7, round(area / 52)))


def named(storeys, plan, seed):
    """Gives the free rooms of every home in the building their names."""
    units: dict = {}
    for s in storeys:
        halls = [r for r in s["rooms"] if r["cls"] == "hall"]
        for r in s["rooms"]:
            if r["cls"] == "closed" or (r.get("unit") is None and s["name"] == "flats"):
                continue
            mine = [h for h in halls if h.get("unit") == r.get("unit")]
            start = mine[0] if mine else max((q for q in s["rooms"] if q.get("unit") == r.get("unit")), key=lambda q: q["poly"].area)
            units.setdefault(r.get("unit"), []).append((s, r, start))
    for rooms in units.values():
        home(rooms, seed)


def home(rooms, seed):
    used: dict = {}
    todo = []
    for s, r, start in rooms:
        from_, behind = place(s, r, start)
        behind_bed = bool(from_) and from_ <= BEDS
        if r["kind"] not in FREE or (r["kind"] == "dressing" and behind_bed and r["poly"].area < 9.5) or r.get("studio"):
            used[r["kind"]] = used.get(r["kind"], 0) + 1
            continue
        lit = F.light({"poly": r["poly"]}, P.within(s["windows"], r["poly"])) > 0.5
        todo.append({"s": s, "r": r, "from": from_, "behind": behind, "own": behind_bed, "lit": lit, "area": r["poly"].area, "wide": F.narrowest(r["poly"])})
    area = sum(r["poly"].area for _, r, _ in rooms)
    want, have = beds_for(area), sum(used.get(k, 0) for k in BEDS)

    def bed(t):
        through = any(q["cls"] == "room" for q in t["behind"])
        return t["lit"] and not through and not t["own"] and 8.5 <= t["area"] <= 21 and t["wide"] >= 2.5 and t["from"] & {"hallway", "family", "living"}

    def bath(t):
        return any(q["kind"] in ("full_bathroom", "dressing", "closet") for q in t["behind"])

    def give(t, kind, use=None):
        t["r"]["kind"], t["r"]["use"] = kind, use
        used[kind] = used.get(kind, 0) + 1
        todo.remove(t)

    sleeping = sorted((t for t in todo if bed(t)), key=lambda t: (not bath(t), t["r"]["kind"] != "bedroom", t["s"]["level"] == 0, abs(t["area"] - 14)))
    for k, t in enumerate(sleeping[: max(0, want - have)]):
        give(t, "bedroom", ("child", "guest", "child", "guest")[(k + seed) % 4])
    if area > 25 and not sum(used.get(k, 0) for k in BEDS) and not any("bed" in (r.get("also") or ()) for _, r, _ in rooms):
        # nowhere with a window to sleep: the quietest room there is, all the same
        quiet = sorted((t for t in todo if t["area"] >= 8.5 and t["wide"] >= 2.5), key=lambda t: (any(q["cls"] == "room" for q in t["behind"]), not t["lit"], -t["s"]["level"], abs(t["area"] - 14)))
        if quiet:
            give(quiet[0], "bedroom", "guest")
    for t in [t for t in todo if t["own"]]:  # a bedroom's own: its clothes, a desk, or chairs and books
        give(t, "dressing" if t["area"] < 9 else "office" if t["area"] <= 15 else "library")
    for t in sorted(todo, key=lambda t: -t["area"]):
        through = [q for q in t["behind"] if q["cls"] == "room"]
        near = {q["kind"] for o in t["s"]["openings"] if any(x is t["r"] for x in o["rooms"]) for q in o["rooms"] if q is not t["r"]}

        def cost(kind, t=t, through=through, near=near):
            least, most, window = SHARED[kind]
            c = 3.0 * used.get(kind, 0) + 0.5 * max(0.0, least - t["area"], t["area"] - most) + 4.0 * (kind in near)
            c += 1.0 * (window and not t["lit"]) + 1.5 * (not window and t["lit"])
            c += 12.0 * bool(through and kind not in WALKED) + 6.0 * (kind in ("family", "music") and t["wide"] < 2.8)
            return c + 0.4 * ((seed + sorted(SHARED).index(kind)) % 5) / 5

        kind = min(SHARED, key=cost)
        if cost(kind) > 2.9 and bed(t) and used.get("bedroom", 0) < want + 2:  # better one more guest room than a second study
            give(t, "bedroom", "guest")
        elif t["area"] < 5.5 and not through:
            give(t, "closet" if used.get("utility") or t["area"] < 3.2 else "utility")
        else:
            give(t, kind)


def chained(storeys):
    """Rooms one reaches only through a room that is somebody's own (for the tests): [(room, through)]."""
    out = []
    for s in storeys:
        for r in s["rooms"]:
            if r["cls"] != "room":
                continue
            kinds = [q["kind"] for o in s["openings"] if any(x is r for x in o["rooms"]) for q in o["rooms"] if q is not r]
            if kinds and all(k in ("office", "studio", "full_bathroom", "toilet", "utility") for k in kinds):
                out.append((r["id"], kinds[0]))
    return out


__all__ = ["beds_for", "chained", "named"]
