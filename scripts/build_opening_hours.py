"""The Marina's real opening hours, matched to the businesses the city draws.

Two open sources, each kept as an extract in data/opening-hours/:

* OpenStreetMap's ``opening_hours`` tags (ODbL): every named node or area in the box that has one
  (``--pbf <norcal-latest.osm.pbf>`` reads them again; needs ``osmium``).
* All the Places (CC0): the chains' own store finders -- Starbucks, Safeway, the banks, FedEx --
  as scraped in its weekly run (``--atp <run id>`` fetches them again).

Each named tenant of a Marina building (docs/sf-corridor-3d.json ``shops``, the buildings the
server's canon holds) is matched to an entry of the same name within ``MATCH_M`` of the building;
the nearest wins. What is not matched keeps its kind's typical week (docs/city/opening-hours.mjs).
Writes docs/city/opening-hours.json: the canonical hours, which nothing in the game edits (a
player who buys a business changes their own copy).

    python3 scripts/build_opening_hours.py [--pbf PBF] [--atp RUN]
"""

from __future__ import annotations

import argparse
import json
import math
import re
import unicodedata
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "opening-hours"
OUT = ROOT / "docs" / "city" / "opening-hours.json"
#: The box the extracts cover (a little more than the City's Marina).
BOX = (37.7960, -122.4500, 37.8100, -122.4290)
#: The farthest a source's point may be from the building it is matched to (m): a mapped point is
#: at the door or the middle of the shop, and a big building's middle can be 60 m from either.
MATCH_M = 120
ATP_SPIDERS = ["walgreens", "chase_us", "safeway", "ihop", "bank_of_america", "citi", "wells_fargo_us", "starbucks_us", "peets_coffee_us", "sweetgreen_us", "noahs_bagels_us", "round_table_pizza", "gnc", "gap_ca_pr_us", "tmobile_us", "verizon_us", "fedex", "ups_store", "usps", "apple", "crunch_fitness", "barrys", "fleet_feet_us", "paper_source_us", "brandy_melville", "g_star_raw", "state_farm_us", "phillips_66_conoco_76", "the_bar_method_ca_us", "lululemon_ca_us", "equinox", "orangetheory_fitness"]


def norm(name: str) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = s.replace("&", " and ").replace("'", "")
    s = re.sub(r"\b(the|san francisco|sf|inc|llc|co)\b", " ", s)
    return re.sub(r"[^a-z0-9]", "", s)


def metres(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    k = math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lat2 - lat1) * 111_320, (lon2 - lon1) * 111_320 * k)


def same(tenant: str, source: dict) -> bool:
    """The tenant's name is the source's; or, for a chain, begins with its brand ("Starbucks
    Coffee" for Starbucks). A branch's own name ("Marina") is never enough: it began "Marina
    Theatre", and a venue's ("Fort Mason Center") began every gallery in it."""
    if not tenant:
        return False
    if tenant in source["names"]:
        return True
    brand = source.get("brand")
    return bool(brand) and len(brand) >= 3 and tenant.startswith(brand)


POST_OFFICE = {"uspostoffice", "postoffice", "unitedstatespostoffice", "unitedstatespostalservice"}
#: What a usable ``opening_hours`` has: a time, or round the clock ("Tu" alone is not one).
USABLE = re.compile(r"\d{1,2}:\d{2}|24/7")


def read_pbf(pbf: str) -> list[dict]:
    import osmium  # (only for a rebuild)

    s, w, n, e = BOX
    out: list[dict] = []

    def keep(kind: str, oid: int, tags, lat: float, lon: float) -> None:
        if s <= lat <= n and w <= lon <= e:
            out.append({"osm": f"{kind}{oid}", "name": tags["name"], "oh": tags["opening_hours"], "lat": lat, "lon": lon,
                        "kind": tags.get("amenity") or tags.get("shop") or tags.get("leisure") or tags.get("office") or tags.get("tourism")})

    class Handler(osmium.SimpleHandler):
        def node(self, x):
            if "opening_hours" in x.tags and "name" in x.tags and x.location.valid():
                keep("n", x.id, x.tags, x.location.lat, x.location.lon)

        def area(self, x):
            if "opening_hours" in x.tags and "name" in x.tags:
                ring = [p for p in next(iter(x.outer_rings()), []) if p.location.valid()]
                if ring:
                    keep("a", x.id, x.tags, sum(p.lat for p in ring) / len(ring), sum(p.lon for p in ring) / len(ring))

    Handler().apply_file(pbf, locations=True, idx="flex_mem")
    return out


def read_atp(run: str) -> list[dict]:
    s, w, n, e = BOX
    out: list[dict] = []
    for spider in ATP_SPIDERS:
        url = f"https://alltheplaces-data.openaddresses.io/runs/{run}/output/{spider}.geojson"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "kerbside-city-build/1.0"}), timeout=120) as r:
                data = json.load(r)
        except (OSError, ValueError):
            continue
        for f in data.get("features", []):
            g, p = f.get("geometry") or {}, f.get("properties") or {}
            if g.get("type") != "Point":
                continue
            lon, lat = g["coordinates"][:2]
            if s <= lat <= n and w <= lon <= e:
                out.append({"spider": spider, "name": p.get("name") or p.get("brand"), "brand": p.get("brand"), "oh": p.get("opening_hours"),
                            "lat": lat, "lon": lon, "addr": p.get("addr:street_address") or p.get("addr:full"), "ref": p.get("ref")})
    return out


def build(osm: list[dict], atp: list[dict], ways: list[dict], canon_ids: set[str]) -> dict:
    sources = [{"src": x["osm"], "names": {norm(x["name"])}, "oh": x["oh"], "lat": x["lat"], "lon": x["lon"]}
               for x in osm if USABLE.search(x.get("oh") or "")]
    # (A chain's store finder is fresher than a tag someone added years ago: preferred where both
    # are near enough. The post office's finder names none of its offices.)
    sources += [{"src": f"atp:{x['spider']}:{x.get('ref') or ''}", "atp": True, "brand": norm(x.get("brand") or ""),
                 "names": ({norm(x.get("name") or ""), norm(x.get("brand") or "")} | (POST_OFFICE if x["spider"] == "usps" else set())) - {""},
                 "oh": x["oh"], "lat": x["lat"], "lon": x["lon"]} for x in atp if USABLE.search(x.get("oh") or "")]
    places: dict[str, list] = {}
    tenants = matched = 0
    for w in ways:
        if w.get("kind") != "building" or str(w.get("osm_id")) not in canon_ids or not w.get("centroid"):
            continue
        lon, lat = w["centroid"][:2]
        for shop in w.get("shops") or []:
            name = (shop.get("n") or "").strip()
            if not name:
                continue
            tenants += 1
            key = norm(name)
            best = None
            for s in sources:
                if not same(key, s):
                    continue
                d = metres(lat, lon, s["lat"], s["lon"])
                if d > MATCH_M:
                    continue
                # The name itself before a brand's prefix, a store finder before a tag, then the nearest.
                rank = (key not in s["names"], not s.get("atp"), d)
                if best is None or rank < best[1]:
                    best = (d, rank, s)
            if best:
                matched += 1
                places.setdefault(str(w["osm_id"]), []).append({"n": name, "t": shop.get("t"), "oh": best[2]["oh"], "src": best[2]["src"], "m": round(best[0])})
    return {
        "schema": "kerbside.opening_hours/1",
        "basis": "Real opening hours for the Marina's businesses: OpenStreetMap opening_hours tags (ODbL, (c) OpenStreetMap contributors) "
                 "and All the Places (CC0, the chains' own store finders), each matched by name to a tenant of a building within "
                 f"{MATCH_M} m. Canonical: the game never edits these. A business with none keeps its kind's typical week.",
        "built": date.today().isoformat(),
        "counts": {"tenants": tenants, "matched": matched, "sources": len(sources)},
        "places": dict(sorted(places.items())),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--pbf", help="re-read OpenStreetMap from this extract (needs osmium)")
    ap.add_argument("--atp", help="re-fetch All the Places from this run id (e.g. 2026-11-21-13-32-33)")
    a = ap.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    if a.pbf:
        (DATA / "marina-osm.json").write_text(json.dumps(read_pbf(a.pbf), indent=0))
    if a.atp:
        (DATA / "marina-alltheplaces.json").write_text(json.dumps(read_atp(a.atp), indent=0))
    osm = json.loads((DATA / "marina-osm.json").read_text())
    atp = json.loads((DATA / "marina-alltheplaces.json").read_text())
    ways = json.loads((ROOT / "docs" / "sf-corridor-3d.json").read_text())["ways"]
    canon_ids = {str(p["id"]) for p in json.loads((ROOT / "server" / "city" / "canon" / "marina.json").read_text())["places"]}
    out = build(osm, atp, ways, canon_ids)
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    c = out["counts"]
    print(f"{c['matched']} of {c['tenants']} tenants matched to real hours ({c['sources']} sources) -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
