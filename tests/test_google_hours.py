"""Google Places hours for City-mode tenants: the conversion to OSM's grammar and the match rule
(scripts/fetch_google_hours.py, docs/124). No network: the answers are written here."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from fetch_google_hours import choose, osm_hours  # noqa: E402


def _p(day, a, b, close_day=None):
    return {"open": {"day": day, "hour": a, "minute": 0}, "close": {"day": day if close_day is None else close_day, "hour": b, "minute": 0}}


def test_periods_become_osm_rules_monday_first():
    week = [_p(d, 9, 18) for d in range(1, 6)] + [_p(6, 10, 17)]
    assert osm_hours({"periods": week}) == "Mo-Fr 09:00-18:00; Sa 10:00-17:00"
    split = [_p(d, 11, 14) for d in range(7)] + [_p(d, 17, 22) for d in range(7)]
    assert osm_hours({"periods": split}) == "Mo-Su 11:00-14:00,17:00-22:00"
    assert osm_hours({"periods": [{"open": {"day": 0, "hour": 0, "minute": 0}}]}) == "24/7"
    # Past midnight ends before it starts; closing at midnight is 24:00.
    assert osm_hours({"periods": [_p(5, 18, 2, 6), _p(6, 18, 0, 0)]}) == "Fr 18:00-02:00; Sa 18:00-24:00"
    assert osm_hours(None) is None and osm_hours({"periods": []}) is None


def test_the_page_reads_every_converted_string():
    texts = ["Mo-Fr 09:00-18:00; Sa 10:00-17:00", "Mo-Su 11:00-14:00,17:00-22:00", "24/7", "Fr 18:00-02:00; Sa 18:00-24:00"]
    code = ("import { parseHours } from './docs/city/opening-hours.mjs';"
            f"console.log(JSON.stringify({json.dumps(texts)}.map((t) => Boolean(parseHours(t)))));")
    out = subprocess.run(["node", "--input-type=module", "-e", code], cwd=ROOT, capture_output=True, text=True, check=True)
    assert json.loads(out.stdout) == [True, True, True, True]


def _c(name, m, oh="Mo-Su 09:00-17:00", status="OPERATIONAL"):
    return {"id": name, "name": name, "m": m, "status": status, "oh": oh}


def test_the_same_place_under_its_own_name():
    # Agreeing names count within 60 m; most of the tenant's words within 30 m.
    assert choose("Blue Mermaid", [_c("Blue Mermaid", 40)])["name"] == "Blue Mermaid"
    assert choose("Chelsea Motor Inn", [_c("Chelsea Inn", 2)])["name"] == "Chelsea Inn"
    assert choose("Linda Kuo, Dds", [_c("Dr. Linda Kuo", 7), _c("Dr. Linda Kuo", 3293)])["m"] == 7
    assert choose("Schaffer Irit Physical Therapist", [_c("Schaeffer Irit", 11)])
    assert choose("Travelodge by Fishermans Wharf", [_c("Travelodge by Wyndham by Fisherman's Wharf", 1)])


def test_another_place_is_not_taken():
    # A different business at the door, a branch across town, or one sharing only what it is.
    assert choose("Annum Hassan", [_c("MARINA GRINS DENTAL", 7)]) is None
    assert choose("Williams-Sonoma", [_c("Williams-Sonoma", 1340)]) is None
    assert choose("Sutter Health Care Center", [_c("Pacific Heights Care Center", 59), _c("Sutter Health Pac", 50)]) is None
    assert choose("Marina", [_c("Marina District", 549)]) is None
