"""Which business stands in which building: a place's own address has to agree with the house it was put in.

A place is a point on a map, and points are wrong: "Firenze By Night" of 1429 STOCKTON Street stood in the
three-family house at 1429 FRANCISCO Street, five businesses of Japantown's 1581 Webster in two-family houses at
3633-3653 Webster. The point alone put a restaurant's sign, room and jobs into somebody's home (the owner, 31
December 2026). So, for every place that falls in a building:

1. Its own address, street and number, is asked first. The house's numbers: it is right. A number another house
   carries, or a spot on the street too far off: the wrong house.
2. Zoning decides only where the address leaves a doubt: nothing agrees and the house is in a homes-only zone.
3. What no street shows is no shopfront: mailbox addresses, parcel points, a house's own name, closed businesses,
   and, in a homes zone, services run from a flat.

What was looked at one by one is in tools/city/tenants-reviewed.json and comes before the rule. Names are kept there
as digests: some are private persons'.
"""

from __future__ import annotations

import difflib
import hashlib
import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping
from typing import Any, NamedTuple

SHORT = {
    "street": "st", "avenue": "ave", "boulevard": "blvd", "place": "pl", "court": "ct", "drive": "dr", "lane": "ln",
    "terrace": "ter", "road": "rd", "plaza": "plz", "square": "sq", "alley": "aly", "highway": "hwy", "n": "north",
    "s": "south", "e": "east", "w": "west",
}
ENDS = {"st", "ave", "blvd", "pl", "ct", "dr", "ln", "ter", "rd", "way", "plz", "sq", "aly", "hwy"}
UNIT = re.compile(r"\s*(?:#|\b(?:apt|apartment|ste|suite|unit|fl|floor|rm|room|ph|bldg|building|pmb|entrance)\b)\s*(.*)$", re.I)
#: How far (m) from the house a place's own address may lie on its street before it is another house. A block front is
#: about 100 m: nearer than that, a lot's other number or a corner's other street is as likely as a wrong house.
FAR_M = 110.0
#: A spot worked out between two known numbers that lie further apart than this says little by itself...
GAP = 150
#: ...unless it is so far away that no gap explains it.
VERY_FAR_M = 400.0
#: The house beside: near enough to be a mapping slip of one house.
BESIDE_M = 30.0
NUMBERS_NEAR = 2

#: Services with no street front where the house is homes (a category's words).
FROM_A_FLAT = (
    "marketing", "advertising", "business_consulting", "web_designer", "graphic_designer", "interior_design", "architect",
    "software_development", "e_commerce_service", "home_service", "home_energy_auditor", "pet_sitting", "dog_walker",
    "tour_operator", "travel_service", "travel_agent", "event_photography_service", "wedding_planning", "writing_service",
    "translating_and_interpreting_service", "electrician", "tiling", "building_supply_store", "kitchen_and_bath_store",
    "movie_television_studio", "financial_service", "psychotherapy", "psychology", "psychiatrist",
    "marriage_or_relationship_counseling", "ayurveda", "fitness_trainer", "personal_or_beauty_service",
    "real_estate_service", "rental_service", "property_management", "real_estate_investment",
)
#: The building's own name or its keepers, anywhere.
NOT_A_BUSINESS = (
    "condominium", "courier_and_delivery_service", "hiking_trail", "beach", "shopping_mall",
)
POINTS = re.compile(r"\b(access point|locker|apartments|residence hall)\b", re.I)


class Address(NamedTuple):
    numbers: tuple[int, ...]
    street: str
    unit: str


class Verdict(NamedTuple):
    keep: bool
    why: str
    #: Kept, but nothing says it is right.
    doubt: bool = False


def street_key(name: str) -> str:
    """'North Point Street', 'N Point St' -> 'north point'."""
    words = [SHORT.get(w, w) for w in re.sub("[.'\u2019]", "", name.lower()).split()]
    while len(words) > 1 and words[-1] in ENDS:
        words.pop()
    return " ".join(words)


def parse_address(text: str | None) -> Address | None:
    """'1581 Webster St  Ste 216' -> ((1581,), 'webster', 'Ste 216'); None without a house number."""
    found = re.match(r"^\s*((?:\d+[A-Za-z]?\s*(?:[;,&-]\s*)?)+)\s+(.+)$", str(text or ""))
    if not found:
        return None
    rest = found[2]
    unit = UNIT.search(rest)
    tail = rest[unit.start():].strip() if unit else ""
    street = street_key((rest[:unit.start()] if unit else rest).split(",")[0])
    return Address(tuple(int(n) for n in re.findall(r"\d+", found[1])), street, tail) if street else None


def _metres(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111320.0 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111320.0)


def _off(point, building: Mapping[str, Any]) -> float:
    """Metres from ``point`` to the building's outline (0 inside it), or to its middle without one."""
    ring = building.get("points") or []
    if len(ring) < 3:
        return _metres(point, building["centroid"])
    kx, ky = 111320.0 * math.cos(math.radians(point[1])), 111320.0
    best, inside = math.inf, False
    for a, b in zip(ring, [*ring[1:], ring[0]], strict=True):
        ax, ay, bx, by = (a[0] - point[0]) * kx, (a[1] - point[1]) * ky, (b[0] - point[0]) * kx, (b[1] - point[1]) * ky
        d = (bx - ax) ** 2 + (by - ay) ** 2
        t = 0.0 if d == 0 else max(0.0, min(1.0, -(ax * (bx - ax) + ay * (by - ay)) / d))
        best = min(best, math.hypot(ax + t * (bx - ax), ay + t * (by - ay)))
        if (ay > 0) != (by > 0) and (bx - ax) * -ay / (by - ay) + ax > 0:
            inside = not inside
    return 0.0 if inside else best


def address_text(building: Mapping[str, Any]) -> str | None:
    return (building.get("address") or {}).get("formatted")


class AddressBook:
    """Where the numbers of every street are, from the city's own addresses on the buildings."""

    def __init__(self, buildings: Iterable[Mapping[str, Any]]):
        self.streets: dict[str, list[tuple[int, Mapping[str, Any]]]] = defaultdict(list)
        posts: Counter[str] = Counter()
        for b in buildings:
            address = parse_address(address_text(b))
            posts.update(re.findall(r",\s*(?:CA,?\s*)?(\d{3})\d{2}\b", address_text(b) or ""))
            for n in address.numbers if address and b.get("centroid") else ():
                self.streets[address.street].append((n, b))
        for rows in self.streets.values():
            rows.sort(key=lambda r: r[0])
        #: The first three figures of the postcodes on the buildings (San Francisco: 941), a slip of the pen left out.
        self.posts = {k for k, n in posts.items() if n * 50 >= posts.total()}

    def street(self, key: str) -> str | None:
        """The street as the book spells it ('chesnut' is Chestnut), or None if there is none like it."""
        if key in self.streets:
            return key
        return next(iter(difflib.get_close_matches(key, self.streets, 1, 0.88)), None)

    def carriers(self, address: Address) -> list[Mapping[str, Any]]:
        return [b for n, b in self.streets.get(address.street, ()) if n == address.numbers[0]]

    def spot(self, address: Address) -> tuple[tuple[float, float], int] | None:
        """Where the number would be between its neighbours on its own side, and how far apart those are in numbers."""
        n, rows = address.numbers[0], self.streets.get(address.street) or []
        rows = [r for r in rows if (r[0] - n) % 2 == 0] or rows
        if not rows:
            return None
        low, high = [r for r in rows if r[0] <= n], [r for r in rows if r[0] >= n]
        if low and high:
            (a, p), (b, q) = low[-1], high[0]
            t = 0.0 if a == b else (n - a) / (b - a)
            return tuple(p["centroid"][k] + t * (q["centroid"][k] - p["centroid"][k]) for k in (0, 1)), b - a
        m, only = (low or high)[-1 if low else 0]
        return tuple(only["centroid"]), 2 * abs(m - n)


def homes_only(building: Mapping[str, Any]) -> bool:
    """A zone of homes alone: San Francisco's RH, RM and RTO, or a land use that says so."""
    code = str((building.get("zoning") or {}).get("code") or "")
    use = str(building.get("land_use") or (building.get("zoning") or {}).get("district") or "").upper()
    return code.startswith(("RH", "RM", "RTO")) or (not code and use.startswith("RESIDENTIAL") and "COMMERCIAL" not in use)


def _says(category: str, words: Iterable[str]) -> bool:
    return str(category or "").lower() in set(words)


def place_address_agrees(place: Mapping[str, Any], building: Mapping[str, Any], book: AddressBook) -> tuple[bool | None, str]:
    """(True: the house's own number; False: another house; None: nothing says either), and why."""
    own, house = parse_address(place.get("address")), parse_address(address_text(building))
    if own is None:
        return None, "no address of its own"
    street = book.street(own.street)
    if street is None:
        zipcode = str(place.get("postcode") or "")
        return (False, "its street is in another town") if zipcode and book.posts and zipcode[:3] not in book.posts else (None, "its street is not known here")
    own = own._replace(street=street)
    if house and house.street == street:
        n = own.numbers[0]
        if min(house.numbers) <= n <= max(house.numbers) or min(abs(n - m) for m in house.numbers) <= NUMBERS_NEAR:
            return True, "its own number"
    carried = sorted(((_off(b["centroid"], building), i, b) for i, b in enumerate(book.carriers(own))), key=lambda r: r[:2])
    if carried:
        off = carried[0][0]
        return (False, f"another house carries its number, {off:.0f} m off") if off > FAR_M else (None, "the number of a house near by")
    spot = book.spot(own)
    if spot:
        off = _off(spot[0], building)
        if off > VERY_FAR_M or (off > FAR_M and spot[1] <= GAP):
            return False, f"its address is {off:.0f} m off"
    return None, "near its address"


def _named_at(name: str, building: Mapping[str, Any]) -> bool:
    rows = [*(building.get("shops") or []), *(building.get("overture_places") or [])]
    return digest(name) in {digest(r.get("n") or r.get("name")) for r in rows}


def judge(place: Mapping[str, Any], building: Mapping[str, Any], book: AddressBook, beside: Iterable[Mapping[str, Any]] = ()) -> Verdict:
    """Whether ``place`` ({name, category, address, postcode, operating_status}) is shown at ``building``.
    ``beside``: the other places that fell in the same building."""
    name, category = str(place.get("name") or "").strip(), str(place.get("category") or "")
    own = parse_address(place.get("address"))
    if str(place.get("operating_status") or "") == "permanently_closed":
        return Verdict(False, "closed for good")
    agrees, why = place_address_agrees(place, building, book)
    if agrees is False:
        return Verdict(False, f"wrong house: {why}")
    if agrees is None and own and any(_named_at(name, b) for b in book.carriers(own) if b is not building):
        return Verdict(False, "wrong house: the house that carries its number has it already")
    if re.search(r"\bpmb\b", str(place.get("address") or ""), re.I):
        return Verdict(False, "a mailbox, not a shop")
    named = parse_address(name)
    if POINTS.search(name) or _says(category, NOT_A_BUSINESS) or (named and own and named[:2] == own[:2]):
        return Verdict(False, "a point, or the house's own name")
    homes = homes_only(building)
    if homes and own is None and agrees is None:
        # (Nothing of its own to go by, and the others put at this very spot belong elsewhere: it came with them.)
        others = [place_address_agrees(p, building, book)[0] for p in beside if p is not place]
        if others and all(o is False for o in others):
            return Verdict(False, "wrong house: it came with places of another address")
    if homes and (_says(category, FROM_A_FLAT) or re.search(r"\b(apt|ph)\b", own.unit if own else "", re.I)):
        return Verdict(False, "run from a flat")
    return Verdict(True, why, doubt=agrees is None)


# ---- what was looked at one by one ----------------------------------------------------------------

def digest(name: str) -> str:
    return hashlib.sha256(re.sub(r"\s+", " ", str(name or "").strip().casefold()).encode()).hexdigest()[:12]


def apply_review(way: dict[str, Any], reviewed: Mapping[str, Any], *, names_only: bool = False) -> bool:
    """Put a building's businesses right by the reviewed list, in place; the same again changes nothing.

    ``out``: digests of the names that go. ``kind``: digest -> what it really is (a clinic filed as a pharmacy).
    ``archetype``/``name``: what the building is once they are gone (a school, a home), and what it is called; left alone with ``names_only``."""
    row = (reviewed.get("houses") or {}).get(str(way.get("osm_id")))
    if not row:
        return False
    before = (way.get("shops"), way.get("archetype"), way.get("name"))
    out, kinds = row.get("out") or {}, row.get("kind") or {}
    shops = [{**s, "t": kinds.get(digest(s.get("n")), s.get("t"))} for s in way.get("shops") or [] if digest(s.get("n")) not in out]
    if shops:
        way["shops"] = shops
    else:
        way.pop("shops", None)
    if row.get("archetype") and not names_only:
        way["archetype"] = row["archetype"]
    if row.get("name") and not way.get("name") and not names_only:
        way["name"] = row["name"]
    return before != (way.get("shops"), way.get("archetype"), way.get("name"))
