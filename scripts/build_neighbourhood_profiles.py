"""Who lives where in the City's district: one profile per census tract.

From the American Community Survey 5-year estimates (public domain; fetched through Census
Reporter's API, kept in data/neighbourhoods/city-acs.json) and the 2020 tract outlines
(TIGERweb, with DataSF's analysis neighbourhood for each, data/neighbourhoods/city-tracts.geojson),
each tract's households by size and kind, how many homes are lived in, owned, have a car or two,
how its workers get to work, its ages, its heritage and how many are out of work -- and the
city's as a whole, for reference. docs/city/neighbourhoods.mjs reads the result
(docs/city/neighbourhoods.json) and households.mjs and fleet.mjs build each home's people from
their own tract's profile instead of the city's.

    python3 scripts/build_neighbourhood_profiles.py [--fetch]
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "neighbourhoods"
OUT = ROOT / "docs" / "city" / "neighbourhoods.json"
TABLES = "B11016,B08201,B25003,B25002,B08301,B03002,B23025,B19013,B01001,B02015"
#: Tracts with fewer people than this keep the city's profile (the Presidio's barracks, the water).
MIN_PEOPLE = 400
#: How San Francisco's Asian residents divide (wardrobe.mjs SF_HERITAGE): a tract's Asian share is
#: split the same way.
ASIAN_SPLIT = {"east_asian": 0.27, "southeast_asian": 0.07, "south_asian": 0.025}


def fetch() -> None:
    tracts = json.loads((DATA / "city-tracts.geojson").read_text())
    geo = ",".join("14000US" + f["properties"]["GEOID"] for f in tracts["features"])

    def get(ids: str) -> dict:
        url = f"https://api.censusreporter.org/1.0/data/show/latest?table_ids={TABLES}&geo_ids={ids}"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "kerbside-city-build/1.0"}), timeout=120) as r:
            d = json.load(r)
        return {"release": d["release"], "data": {g: {t: v["estimate"] for t, v in tabs.items()} for g, tabs in d["data"].items()}}

    out = {"source": "U.S. Census Bureau, American Community Survey 5-year estimates (public domain), via Census Reporter (api.censusreporter.org)",
           "tracts": get(geo), "city": get("05000US06075")}
    (DATA / "city-acs.json").write_text(json.dumps(out, indent=0))


def fetch_asian() -> None:
    """Only the Asian groups (B02015) added to what was fetched, for the same release: the tract's
    own East, Southeast and South Asian shares, without dealing everyone else again."""
    path = DATA / "city-acs.json"
    out = json.loads(path.read_text())

    def get(ids: str) -> dict:
        url = f"https://api.censusreporter.org/1.0/data/show/latest?table_ids=B02015&geo_ids={ids}"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "kerbside-city-build/1.0"}), timeout=120) as r:
            d = json.load(r)
        return d["release"], {g: tabs["B02015"]["estimate"] for g, tabs in d["data"].items()}

    for key, ids in (("tracts", ",".join(out["tracts"]["data"])), ("city", "05000US06075")):
        release, rows = get(ids)
        if release["id"] != out[key]["release"]["id"]:
            # (The city's own figures are a 1-year release; its Asian split stays ASIAN_SPLIT.)
            if key == "city":
                continue
            raise SystemExit(f"{key}: B02015 is {release['id']}, the rest {out[key]['release']['id']}: fetch everything (--fetch)")
        for g, row in rows.items():
            out[key]["data"].setdefault(g, {})["B02015"] = row
    path.write_text(json.dumps(out, indent=0))


#: B02015's groups: East Asian 2-9, Southeast Asian 10-20, South Asian 21-28 (ACS 2024 numbering).
ASIAN_GROUPS = {"east_asian": range(2, 10), "southeast_asian": range(10, 21), "south_asian": range(21, 29)}


def share(parts: dict) -> dict:
    total = sum(parts.values())
    return {k: round(v / total, 4) for k, v in parts.items()} if total > 0 else {}


def profile(t: dict) -> dict:
    """One geography's numbers as the shares the city's people are drawn by."""
    e = lambda table, n: float(t[table].get(f"{table}{n:03d}") or 0)  # noqa: E731
    hh = e("B11016", 1)
    fam = {s: e("B11016", 1 + s) for s in range(2, 8)}            # family households of 2..7+
    non = {s: e("B11016", 9 + s) for s in range(1, 8)}            # nonfamily households of 1..7+
    sizes = {str(s): fam.get(s, 0) + non.get(s, 0) for s in range(1, 8)}
    flat = lambda lo, hi: round(sum(non.get(s, 0) for s in range(lo, hi + 1)) / max(1, sum(fam.get(s, 0) + non.get(s, 0) for s in range(lo, hi + 1))), 4)  # noqa: E731
    veh = [e("B08201", n) for n in range(1, 7)]                    # total, none, 1, 2, 3, 4+
    work = e("B08301", 1)
    commute = share({"drive": e("B08301", 2), "transit": e("B08301", 10), "bike": e("B08301", 18), "walk": e("B08301", 19), "home": e("B08301", 21),
                     "other": max(0.0, work - e("B08301", 2) - e("B08301", 10) - e("B08301", 18) - e("B08301", 19) - e("B08301", 21))})
    asian = e("B03002", 6)
    # The tract's own Asian groups where B02015 was fetched and counts any; else the city's split.
    split = ASIAN_SPLIT
    if "B02015" in t:
        groups = {k: sum(e("B02015", n) for n in ns) for k, ns in ASIAN_GROUPS.items()}
        if sum(groups.values()) >= 20:
            split = groups
    s = sum(split.values())
    heritage = share({"white": e("B03002", 3), "black": e("B03002", 4), "hispanic": e("B03002", 12), "mixed": e("B03002", 9) + e("B03002", 5) + e("B03002", 7) + e("B03002", 8),
                      **{k: asian * v / s for k, v in split.items()}})
    # Ages: B01001 men 3-25, women 27-49, in the same bands.
    bands = {"0-4": (3,), "5-17": (4, 5, 6), "18-34": (7, 8, 9, 10, 11, 12), "35-64": (13, 14, 15, 16, 17, 18, 19), "65+": (20, 21, 22, 23, 24, 25)}
    ages = share({k: sum(e("B01001", n) + e("B01001", n + 24) for n in ns) for k, ns in bands.items()})
    labour = e("B23025", 4) + e("B23025", 5)
    return {
        "people": int(e("B01001", 1)), "households": int(hh), "units": int(e("B25002", 1)),
        "size_share": share(sizes),
        "flatmates_share": {"2": flat(2, 2), "3": flat(3, 3), "big": flat(4, 7)},
        "occupancy": round(e("B25002", 2) / max(1, e("B25002", 1)), 4),
        "own_share": round(e("B25003", 2) / max(1, e("B25003", 1)), 4),
        "car_share": round(1 - veh[1] / max(1, veh[0]), 4),
        "second_car_share": round(sum(veh[3:]) / max(1, sum(veh[2:])), 4),
        "commute": commute,
        "heritage": heritage,
        "ages": ages,
        "unemployment": round(e("B23025", 5) / max(1, labour), 4),
        "employed_share": round(e("B23025", 4) / max(1, e("B23025", 1)), 4),
        "median_income": int(e("B19013", 1)) or None,
    }


#: How many households' worth of the district's average each tract's shares are blended with.
SHRINK_HOUSEHOLDS = 800


def blend(profiles: list[dict], weights: list[float]) -> dict:
    """The weighted mean of profiles, share by share (nested tables alike)."""
    total = sum(weights)

    def mean(values: list):
        if isinstance(values[0], dict):
            return {k: mean([v.get(k, 0) for v in values]) for k in values[0]}
        return round(sum(v * w for v, w in zip(values, weights, strict=True)) / total, 4) if all(isinstance(v, (int, float)) for v in values) else values[0]

    return mean(profiles)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--fetch", action="store_true", help="fetch the ACS tables again from Census Reporter")
    ap.add_argument("--fetch-asian", action="store_true", help="add only the Asian groups (B02015) for the release already fetched")
    args = ap.parse_args()
    if args.fetch:
        fetch()
    if args.fetch_asian:
        fetch_asian()
    acs = json.loads((DATA / "city-acs.json").read_text())
    tracts = json.loads((DATA / "city-tracts.geojson").read_text())
    city = profile(next(iter(acs["city"]["data"].values())))
    out = []
    for f in tracts["features"]:
        p = f["properties"]
        t = acs["tracts"]["data"].get("14000US" + p["GEOID"])
        if not t:
            continue
        prof = profile(t)
        g = f["geometry"]
        rings = [g["coordinates"][0]] if g["type"] == "Polygon" else [poly[0] for poly in g["coordinates"]]
        out.append({"id": p["GEOID"], "tract": p["BASENAME"], "neighbourhood": p.get("neighbourhood"), "rings": rings,
                    "profile": prof if prof["people"] >= MIN_PEOPLE else None})
    # A tract's survey is a sample (a margin of error of a fifth and more on its smaller counts: one
    # tract "has" no cyclists, the next 15%): each share is drawn toward the district's, by
    # SHRINK_HOUSEHOLDS against the tract's own households.
    profiled = [t for t in out if t["profile"]]
    area = blend([t["profile"] for t in profiled], [t["profile"]["households"] for t in profiled])
    for t in profiled:
        n = t["profile"]["households"]
        t["profile"] = {**blend([t["profile"], area], [n, SHRINK_HOUSEHOLDS]), "people": t["profile"]["people"], "households": n,
                        "units": t["profile"]["units"], "median_income": t["profile"]["median_income"]}
    doc = {
        "schema": "kerbside.neighbourhoods/1",
        "basis": "Each census tract's people as the American Community Survey counts them (households by size and kind, homes lived in "
                 "and owned, cars, how workers get to work, ages, heritage, the out of work), for the homes inside it; the city's as a "
                 f"whole for reference and for a tract of under {MIN_PEOPLE} people. Sources: data/neighbourhoods (U.S. Census Bureau, "
                 "public domain; DataSF analysis neighbourhoods).",
        "release": {"tracts": acs["tracts"]["release"], "city": acs["city"]["release"]},
        "city": city,
        "tracts": out,
    }
    OUT.write_text(json.dumps(doc, indent=1) + "\n")
    print(f"{sum(1 for t in out if t['profile'])} tract profiles ({len(out)} tracts) -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
