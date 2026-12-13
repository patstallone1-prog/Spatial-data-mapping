#!/usr/bin/env python3
"""Opening hours from Google Places for City-mode tenants that the open sources leave without any.

OpenStreetMap's tags and All the Places (scripts/build_opening_hours.py) are read first. They left
Cow Hollow's Union Street at 6% of shops with real hours, against the Marina's 26% (docs/124).
This asks Google Places (New) Text Search once per tenant still without hours, in the
neighbourhoods given. A place counts only when:

* its name agrees with the tenant's within 60 m of the building, or shares most of the tenant's
  own words within 30 m (``choose``);
* it is the nearest such place, and it is not closed for good.

Every place an answer named is kept (its name, distance, status and hours), so the rule can be
changed without asking again.

Each answer is kept in ``data/opening-hours/city-google.json``, misses included, so no tenant is
asked twice. build_opening_hours.py reads that file after the open sources.

The tenants are asked for with a paid request (Text Search with ``regularOpeningHours``, Google's
Enterprise SKU). The owner approved it on 2026-12-13. Requests stop at ``--max-requests``. The
key is the main checkout's ``GOOGLE_MAPS_API_KEY`` and is never logged.

    python3 scripts/fetch_google_hours.py --max-requests 1000                # the three new
    python3 scripts/fetch_google_hours.py --neighbourhood Marina --max-requests 300
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import UTC, datetime
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "tools"))
from build_city_neighbourhoods import name_at  # noqa: E402
from ingest_restaurant_prices import name_key  # noqa: E402

OUT = ROOT / "data" / "opening-hours" / "city-google.json"
NEW = ("Cow Hollow", "Pacific Heights", "Russian Hill")
FIELDS = ("id", "displayName", "location", "regularOpeningHours", "businessStatus")
DAYS = ("Su", "Mo", "Tu", "We", "Th", "Fr", "Sa")  # Google's day 0 is Sunday


def _hm(point: dict) -> str:
    return f"{point.get('hour', 0):02d}:{point.get('minute', 0):02d}"


def osm_hours(regular: dict | None) -> str | None:
    """Google's ``regularOpeningHours.periods`` as an OSM ``opening_hours`` string, or None.

    The days with the same spells are written together ("Mo-Fr 09:00-18:00; Sa 10:00-17:00").
    A spell past midnight ends before it starts ("18:00-02:00"), as OSM writes it. A day with no
    spell is closed, which OSM leaves unsaid. One period that opens and never closes is 24/7.
    """
    periods = (regular or {}).get("periods") or []
    if not periods:
        return None
    if len(periods) == 1 and "close" not in periods[0] and _hm(periods[0].get("open", {})) == "00:00":
        return "24/7"
    week: list[list[str]] = [[] for _ in range(7)]
    for p in periods:
        o, c = p.get("open"), p.get("close")
        if not o or not c or "day" not in o:
            return None
        end = _hm(c)
        if end == "00:00" and c.get("day") != o["day"]:
            end = "24:00"
        week[o["day"]].append(f"{_hm(o)}-{end}")
    order = [1, 2, 3, 4, 5, 6, 0]  # written Monday first, as OSM does
    rules, i = [], 0
    while i < 7:
        spells = sorted(week[order[i]])
        j = i
        while j + 1 < 7 and sorted(week[order[j + 1]]) == spells:
            j += 1
        if spells:
            days = DAYS[order[i]] if i == j else f"{DAYS[order[i]]}-{DAYS[order[j]]}"
            rules.append(f"{days} {','.join(spells)}")
        i = j + 1
    return "; ".join(rules) or None


def tenants(ways, hours_places, names):
    """(building id, tenant name, kind, lon, lat) for named tenants with no hours, in ``names``."""
    nb = json.loads((ROOT / "docs" / "city-neighbourhoods.json").read_text())
    for w in ways:
        if w.get("kind") != "building" or not w.get("centroid") or not w.get("shops"):
            continue
        lon, lat = w["centroid"][:2]
        if name_at(nb, lon, lat) not in names:
            continue
        have = {x["n"] for x in hours_places.get(str(w["osm_id"]), [])}
        for shop in w["shops"]:
            name = (shop.get("n") or "").strip()
            if name and name not in have:
                yield str(w["osm_id"]), name, shop.get("t"), lon, lat


def fetch(name, lon, lat, key):
    body = json.dumps({
        "textQuery": f"{name}, San Francisco",
        "languageCode": "en",
        "regionCode": "US",
        "maxResultCount": 5,
        "locationBias": {"circle": {"center": {"latitude": lat, "longitude": lon}, "radius": 100.0}},
    }).encode()
    req = urllib.request.Request(
        "https://places.googleapis.com/v1/places:searchText", data=body, method="POST",
        headers={"Content-Type": "application/json", "X-Goog-Api-Key": key,
                 "X-Goog-FieldMask": ",".join("places." + f for f in FIELDS)})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r).get("places", [])


def _metres(place, lon, lat):
    loc = place.get("location") or {}
    return math.hypot((loc.get("longitude", lon) - lon) * 111320 * math.cos(math.radians(lat)), (loc.get("latitude", lat) - lat) * 111320)


def candidate(place, lon, lat):
    """What one returned place is: kept for every answer, so the match is decided afterwards."""
    status = place.get("businessStatus")
    return {
        "id": place.get("id"),
        "name": (place.get("displayName") or {}).get("text"),
        "m": round(_metres(place, lon, lat)),
        "status": status,
        "oh": osm_hours(place.get("regularOpeningHours")),
    }


#: Words that say what a place is, not which: two places sharing only these are not the same.
GENERIC = {"the", "and", "of", "by", "at", "on", "in", "for", "san", "francisco", "sf", "dds", "dr", "md", "inc",
           "llc", "co", "company", "corporate", "office", "group", "services", "service", "center", "centre",
           "care", "health", "shop", "store", "studio", "restaurant", "cafe", "bar", "salon", "spa", "street",
           "wyndham", "marina", "union", "chestnut", "fillmore", "lombard", "polk", "hyde", "pacific", "heights"}


def _words(text):
    flat = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return [w for w in re.split(r"[^a-z0-9]+", flat) if len(w) >= 3 and w not in GENERIC]


def _same_word(a, b):
    return a == b or (min(len(a), len(b)) >= 4 and SequenceMatcher(None, a, b).ratio() >= 0.85)


def choose(name, candidates):
    """The candidate that is this tenant, or None.

    * A name that agrees (``ingest_restaurant_prices.name_key``: the same, one inside the other,
      or 0.88 alike) counts within 60 m.
    * A name sharing most of the tenant's own words ("Chelsea Motor Inn" and "Chelsea Inn",
      "Linda Kuo, Dds" and "Dr. Linda Kuo") counts within 30 m.

    Words that only say what a place is ("care", "center", "dds") do not count. The nearest
    that counts wins.
    """
    key, mine = name_key(name), _words(name)
    best = None
    for c in candidates:
        theirs, other = name_key(c.get("name") or ""), _words(c.get("name") or "")
        agree = bool(key and theirs) and (key == theirs or (min(len(key), len(theirs)) >= 5 and (key in theirs or theirs in key))
                                          or SequenceMatcher(None, key, theirs).ratio() >= 0.88)
        shared = sum(any(_same_word(w, o) for o in other) for w in mine)
        words = bool(mine) and shared >= max(1, math.ceil(0.6 * min(len(mine), len(other) or 99)))
        if (agree and c["m"] <= 60) or (words and c["m"] <= 30):
            if best is None or c["m"] < best["m"]:
                best = c
    return best


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--neighbourhood", action="append", help="default: the three beyond the Marina")
    ap.add_argument("--max-requests", type=int, default=0, help="paid requests this run (0: report only)")
    a = ap.parse_args()
    names = tuple(a.neighbourhood or NEW)
    cache = json.loads(OUT.read_text()) if OUT.exists() else {"schema": "kerbside.google_hours/1", "tenants": {}}
    seen = cache["tenants"]
    ways = json.loads((ROOT / "docs" / "sf-corridor-3d.json").read_text())["ways"]
    hours = json.loads((ROOT / "docs" / "city" / "opening-hours.json").read_text())["places"]
    todo = [t for t in tenants(ways, hours, names) if f"{t[0]}|{t[1]}" not in seen]
    print(f"{len(todo)} tenants without hours in {', '.join(names)} not yet asked")
    if not a.max_requests:
        return
    sys.path.insert(0, str(ROOT / "src"))
    from smc.config import load_env_file
    load_env_file(Path(os.environ.get("KERBSIDE_ENV", ROOT / ".env.local")))
    key = os.environ.get("GOOGLE_MAPS_API_KEY")
    if not key:
        raise SystemExit("GOOGLE_MAPS_API_KEY missing (KERBSIDE_ENV names the .env.local to read)")
    asked = found = 0
    try:
        for bid, name, kind, lon, lat in todo[: a.max_requests]:
            now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
            places = None
            for wait in (0, 65, 130, 300, 600):
                time.sleep(wait)
                try:
                    places = fetch(name, lon, lat, key)
                    break
                except urllib.error.HTTPError as exc:
                    # Too many a minute (429): wait and ask again; anything else stops the run.
                    if exc.code != 429:
                        print(f"stopped: Google Places request failed (HTTP {exc.code})")
                        break
                    print(f"HTTP 429 after {asked} asked; waiting before asking again", flush=True)
                except (OSError, ValueError) as exc:
                    # The key and the response body are never printed.
                    print(f"stopped: Google Places request failed ({type(exc).__name__})")
                    break
            if places is None:
                break
            asked += 1
            row = {"building": bid, "n": name, "t": kind, "asked_at": now,
                   "candidates": sorted((candidate(p, lon, lat) for p in places), key=lambda c: c["m"])}
            pick = choose(name, row["candidates"])
            found += bool(pick and pick["oh"] and pick["status"] != "CLOSED_PERMANENTLY")
            seen[f"{bid}|{name}"] = row
            if asked % 50 == 0:
                print(f"{asked} asked, {found} with hours", flush=True)
                OUT.write_text(json.dumps(cache, indent=1, ensure_ascii=False) + "\n")
            time.sleep(1.0)
    finally:
        cache["updated_at"] = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        OUT.write_text(json.dumps(cache, indent=1, ensure_ascii=False) + "\n")
    print(f"{asked} asked, {found} with hours -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
