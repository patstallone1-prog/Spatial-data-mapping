"""Write the City's turn law: what each approach to each junction may and may not do (docs/128).

    .venv/bin/python tools/build_turn_rules.py            # from the saved rows
    .venv/bin/python tools/build_turn_rules.py --fetch    # fetch the rows again first

Sources, for City mode's box (docs/124: the Marina, Cow Hollow, Pacific Heights, Russian Hill):

- OpenStreetMap (ODbL), through Overpass: the drivable streets (their nodes, one-way tags and
  ``turn:lanes``), turn restriction relations (``no_left_turn``, ``only_straight_on``, ...,
  ``restriction:conditional`` with hours, ``except``), ``highway=traffic_signals`` nodes and any
  ``red_turn:*`` tags. Saved as data/turn_rules/osm.json.
- SFMTA's street sign inventory (DataSF m48z-6ji4, public domain): every sign in service that
  bans a turn (NO LEFT TURN, NO RIGHT TURN, NO U TURN, NO TURNS, with their hours), bans a turn
  on red (NO TURN ON RED, NO RIGHT TURN ON RED, NO LEFT TURN ON RED) or tells a lane to turn
  (RIGHT LANE MUST TURN RIGHT, LEFT LANE MUST TURN LEFT, RIGHT TURN ONLY). Each sign says which
  traffic it faces ("SOUTH EAST CORNER, NORTHBOUND TRAFFIC"). Saved as data/turn_rules/signs.json.
- SFMTA's traffic signals (DataSF ybh5-27n2, public domain). Saved as data/turn_rules/signals.json.

Where no sign or mapped rule says otherwise the California Vehicle Code holds (``law`` in the
file): right on red after a stop (21453(b)); left on red only from a one-way street onto a
one-way street (21453(c)); U-turns (22100.5, 22102, 22103, 22104); turns from the lane nearest
the kerb or the centre unless lanes are marked (22100). Each approach's rule says where it came
from (``source``) and how sure it is (``grade``: "surveyed" -- the city's own sign inventory;
"mapped" -- OpenStreetMap; "law" -- the Vehicle Code's default).

The junctions are OpenStreetMap's: nodes two or more drivable streets share, those within
JOIN_M of each other one junction (a divided street's two carriageways). An approach is a street
coming into one, in a direction it may be driven, with the heading it comes in on.

Deterministic: the same rows make the same file.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data/turn_rules"
OUT = ROOT / "docs/city/turn-rules.json"
# City mode's box (docs/124, module 00 KB_CITY_AREA_BBOX): south, west, north, east.
BOX = (37.7869, -122.4475, 37.8095, -122.4104)
PAD = 0.0015
USER_AGENT = "open-data-client/1.0"
OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter")
SIGNS = "https://data.sf.gov/resource/m48z-6ji4.json"  # (DataSF moved from data.sfgov.org)
SIGNALS = "https://data.sf.gov/resource/ybh5-27n2.json"
DRIVABLE = re.compile(r"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$")
JOIN_M = 14.0          # junction nodes closer than this are one junction
SIGN_REACH_M = 45.0    # a sign belongs to the junction it stands within this of
SIGNAL_REACH_M = 30.0
HEADING_TOL = 50.0     # a sign facing "northbound traffic" is for an approach heading within this of north

LAW = {
    "right_on_red": {"rule": "A right turn on a steady red is allowed after a full stop, yielding to pedestrians and to traffic, unless a sign prohibits it.", "code": "CVC 21453(b)"},
    "left_on_red": {"rule": "A left turn on a steady red is allowed only from a one-way street onto a one-way street, after a full stop, unless a sign prohibits it.", "code": "CVC 21453(c)"},
    "red_arrow": {"rule": "No turn against a red arrow until it changes.", "code": "CVC 21453(d)"},
    "turn_lanes": {"rule": "A right turn is made from as close as practicable to the right-hand kerb; a left turn from the lane nearest the centre (or, on a one-way street, the left kerb), into the lane nearest it, unless lanes are marked for other turns.", "code": "CVC 22100"},
    "u_turn_business": {"rule": "In a business district a U-turn only at an intersection (or an opening in a divided road), never where a sign prohibits it.", "code": "CVC 22102"},
    "u_turn_residential": {"rule": "In a residence district no U-turn when a vehicle is approaching within 200 feet, except at an intersection controlled by signals or signs.", "code": "CVC 22103"},
    "u_turn_signal": {"rule": "A U-turn at a signal-controlled intersection only on a green, from the far-left lane, unless prohibited.", "code": "CVC 22100.5"},
    "u_turn_divided": {"rule": "No turn across a dividing section or double lines except at an opening.", "code": "CVC 21651, 21460"},
}


# ---- fetching -------------------------------------------------------------------------------------
def _box(pad: float = PAD) -> tuple[float, float, float, float]:
    s, w, n, e = BOX
    return s - pad, w - pad, n + pad, e + pad


def fetch_osm() -> dict:
    s, w, n, e = _box()
    area = f"{s},{w},{n},{e}"
    query = (f"[out:json][timeout:180];"
             f"way[highway~\"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$\"]({area})->.w;"
             f".w out body geom;"
             f"relation[type~\"^restriction\"]({area});out body;"
             f"node[highway=traffic_signals]({area});out body;"
             f"node[~\"red_turn\"~\".\"]({area});out body;"
             f"way[~\"red_turn\"~\".\"]({area});out tags;")
    wait = 20
    for attempt in range(6):
        for mirror in OVERPASS:
            try:
                request = urllib.request.Request(mirror, data=urllib.parse.urlencode({"data": query}).encode(),
                                                 headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(request, timeout=240) as response:
                    return json.loads(response.read())
            except Exception as exc:  # the next mirror, then again after a wait
                print(f"{mirror}: {exc}", file=sys.stderr)
        time.sleep(wait)
        wait *= 2
    raise SystemExit("no Overpass mirror answered")


def fetch_socrata(url: str, where: str, select: str | None = None) -> list[dict]:
    rows: list[dict] = []
    while True:
        params = {"$where": where, "$limit": 20000, "$offset": len(rows), "$order": ":id"}
        if select:
            params["$select"] = select
        request = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=180) as response:
            page = json.loads(response.read())
        rows += page
        if len(page) < 20000:
            return rows


def fetch_all(missing_only: bool = False) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    s, w, n, e = _box()
    inside = f"within_box(shape,{n},{w},{s},{e})"
    if missing_only and all((RAW / f).exists() for f in ("osm.json", "signs.json", "signals.json")):
        return
    if not (missing_only and (RAW / "osm.json").exists()):
        (RAW / "osm.json").write_text(json.dumps(fetch_osm(), separators=(",", ":")) + "\n")
    turnish = (" AND (sign_category in ('NO LEFT TURN','NO RIGHT TURN') OR upper(legend) like '%TURN%'"
               " OR upper(legend) like '%ON RED%')")
    signs = fetch_socrata(SIGNS, inside + turnish)
    (RAW / "signs.json").write_text(json.dumps(signs, separators=(",", ":")) + "\n")
    signals = fetch_socrata(SIGNALS, inside)
    (RAW / "signals.json").write_text(json.dumps(signals, separators=(",", ":")) + "\n")


# ---- geometry -------------------------------------------------------------------------------------
MID_LAT = (BOX[0] + BOX[2]) / 2
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(MID_LAT))


def xy(lon: float, lat: float) -> tuple[float, float]:
    return ((lon - BOX[1]) * M_LON, (lat - BOX[0]) * M_LAT)


def heading(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Compass heading (degrees from north, clockwise) from a to b in metres."""
    return (math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) + 360.0) % 360.0


def turn_of(h_in: float, h_out: float) -> str:
    d = (h_out - h_in + 540.0) % 360.0 - 180.0
    if abs(d) <= 30:
        return "through"
    if abs(d) >= 150:
        return "u"
    return "right" if d > 0 else "left"


def in_box(lon: float, lat: float) -> bool:
    return BOX[0] <= lat <= BOX[2] and BOX[1] <= lon <= BOX[3]


# ---- hours ----------------------------------------------------------------------------------------
DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
SF_DAYS = {"MON": 0, "TUE": 1, "WED": 2, "THU": 3, "FRI": 4, "SAT": 5, "SUN": 6}


def _hm(text: str) -> str:
    h, _, m = text.partition(":")
    return f"{int(h):02d}:{int(m or 0):02d}"


def osm_hours(cond: str) -> list[dict] | None:
    """``Mo-Fr 07:00-10:00,15:00-19:00`` / ``Sa 5:00-23:59;Su 12:00-21:00`` -> [{days, from, to}]."""
    out: list[dict] = []
    for part in cond.split(";"):
        part = part.strip()
        if not part or part.upper() in {"SH OFF", "PH OFF"}:
            continue
        m = re.match(r"^((?:[A-Z][a-z](?:-[A-Z][a-z])?,?)+)?\s*(.*)$", part)
        if not m:
            return None
        days = list(range(7))
        if m.group(1):
            days = []
            for rng in m.group(1).split(","):
                if not rng:
                    continue
                a, _, b = rng.partition("-")
                ia, ib = DAYS.index(a), DAYS.index(b or a)
                days += list(range(ia, ib + 1)) if ia <= ib else list(range(ia, 7)) + list(range(0, ib + 1))
        for span in re.findall(r"(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})", m.group(2)):
            out.append({"days": sorted(set(days)), "from": _hm(span[0]), "to": _hm(span[1])})
    return out or None


def _ampm(text: str) -> str:
    m = re.match(r"(\d{1,2})(?::(\d{2}))?\s*([AP])M?", text)
    if not m:
        raise ValueError(text)
    h = int(m.group(1)) % 12 + (12 if m.group(3) == "P" else 0)
    return f"{h:02d}:{int(m.group(2) or 0):02d}"


def sign_hours(legend: str) -> list[dict] | None:
    """``7AM-9AM/4PM-6PM EXC SUN``, ``4PM-6PM EXC SAT & SUN``, ``7AM-10AM/3PM-7PM MON-FRI``,
    ``7:30AM-8:30AM/1:30PM-2:30PM SCHOOL DAYS`` -> [{days, from, to}]; None: at all times."""
    text = legend.upper()
    spans = re.findall(r"(\d{1,2}(?::\d{2})?\s*[AP]M?)\s*-\s*(\d{1,2}(?::\d{2})?\s*[AP]M?)", text)
    if not spans:
        return None
    days = set(range(7))
    m = re.search(r"\b(MON|TUE|WED|THU|FRI|SAT|SUN)\s*-\s*(MON|TUE|WED|THU|FRI|SAT|SUN)\b", text)
    if m:
        a, b = SF_DAYS[m.group(1)], SF_DAYS[m.group(2)]
        days = set(range(a, b + 1)) if a <= b else set(range(a, 7)) | set(range(0, b + 1))
    if "SCHOOL" in text:
        days = set(range(5))
    m = re.search(r"\bEXC(?:EPT)?\.?\s+((?:(?:MON|TUE|WED|THU|FRI|SAT|SUN)\s*(?:&|,|AND)?\s*)+)", text)
    if m:
        for d in re.findall(r"MON|TUE|WED|THU|FRI|SAT|SUN", m.group(1)):
            days.discard(SF_DAYS[d])
    try:
        return [{"days": sorted(days), "from": _ampm(a.replace(" ", "")), "to": _ampm(b.replace(" ", ""))} for a, b in spans]
    except ValueError:
        return None


# ---- the streets and their junctions ---------------------------------------------------------------
def oneway_of(tags: dict) -> int:
    v = tags.get("oneway", "")
    if v in {"yes", "true", "1"}:
        return 1
    if v == "-1":
        return -1
    if tags.get("junction") == "roundabout" or tags.get("highway", "").startswith("motorway"):
        return 1
    return 0


def build(osm: dict, signs: list[dict], signals: list[dict]) -> dict:
    elements = osm.get("elements") or []
    ways = {e["id"]: e for e in elements if e["type"] == "way" and DRIVABLE.match(e.get("tags", {}).get("highway", "")) and e.get("nodes")}
    node_at: dict[int, tuple[float, float]] = {}
    for w in ways.values():
        for nid, g in zip(w["nodes"], w.get("geometry") or []):
            node_at[nid] = (g["lon"], g["lat"])
    users: dict[int, set[int]] = defaultdict(set)
    for w in ways.values():
        for nid in w["nodes"]:
            users[nid].add(w["id"])
    # Junction nodes: two or more ways meet (and not only a way's two pieces end to end with one name
    # and nothing else), or a way crosses itself.
    def is_junction(nid: int) -> bool:
        ws = users.get(nid, set())
        if len(ws) < 2:
            return False
        names = {ways[w].get("tags", {}).get("name") for w in ws}
        ends = sum(1 for w in ws if nid in (ways[w]["nodes"][0], ways[w]["nodes"][-1]))
        return not (len(ws) == 2 and len(names) == 1 and ends == 2)
    jnodes = sorted(n for n in users if is_junction(n) and n in node_at)
    # One junction: nodes within JOIN_M (union-find, nearest first).
    parent = {n: n for n in jnodes}

    def find(n: int) -> int:
        while parent[n] != n:
            parent[n] = parent[parent[n]]
            n = parent[n]
        return n
    pos = {n: xy(*node_at[n]) for n in jnodes}
    cell: dict[tuple[int, int], list[int]] = defaultdict(list)
    for n in jnodes:
        cell[(int(pos[n][0] // JOIN_M), int(pos[n][1] // JOIN_M))].append(n)
    pairs = []
    for n in jnodes:
        cx, cy = int(pos[n][0] // JOIN_M), int(pos[n][1] // JOIN_M)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in cell[(cx + dx, cy + dy)]:
                    if m > n:
                        d = math.dist(pos[n], pos[m])
                        if d < JOIN_M:
                            pairs.append((d, n, m))
    for _, n, m in sorted(pairs):
        a, b = find(n), find(m)
        if a != b:
            parent[max(a, b)] = min(a, b)
    groups: dict[int, list[int]] = defaultdict(list)
    for n in jnodes:
        groups[find(n)].append(n)
    member_of = {n: root for root, ms in groups.items() for n in ms}

    # Approaches: each way's piece coming into a junction node from outside it, in a way it may be
    # driven. Its heading is taken over the last 15 m (the street's own line, not a kink at the node).
    def back_from(w: dict, k: int, step: int, reach: float = 15.0) -> tuple[float, float]:
        nodes = w["nodes"]
        here = xy(*node_at[nodes[k]])
        j, far = k, here
        while 0 <= j + step < len(nodes):
            j += step
            far = xy(*node_at[nodes[j]])
            if math.dist(here, far) >= reach:
                break
        return far

    approaches: dict[int, list[dict]] = defaultdict(list)
    exits: dict[int, list[dict]] = defaultdict(list)
    for w in ways.values():
        tags, nodes, ow = w.get("tags", {}), w["nodes"], oneway_of(w.get("tags", {}))
        for k, nid in enumerate(nodes):
            root = member_of.get(nid)
            if root is None:
                continue
            for step, sense in ((-1, 1), (1, -1)):   # coming in along the way (from k-1), against it (from k+1)
                j = k + step
                if not (0 <= j < len(nodes)) or member_of.get(nodes[j]) == root:
                    continue
                far = back_from(w, k, step)
                here = xy(*node_at[nid])
                h_in = heading(far, here)
                lanes_tag = "turn:lanes" if ow else ("turn:lanes:forward" if sense == 1 else "turn:lanes:backward")
                lanes_n = "lanes" if ow else ("lanes:forward" if sense == 1 else "lanes:backward")
                if ow == 0 or ow == sense:     # may be driven in
                    approaches[root].append({"node": nid, "way": w["id"], "street": tags.get("name") or tags.get("ref") or None,
                                             "heading": round(h_in), "oneway": ow != 0, "lanes": tags.get(lanes_n) or (tags.get("lanes") if ow else None),
                                             "turn_lanes": tags.get(lanes_tag) or (tags.get("turn:lanes") if ow else None), "_h": h_in})
                if ow == 0 or ow == -sense:    # may be driven out
                    exits[root].append({"node": nid, "way": w["id"], "street": tags.get("name") or None, "heading": (h_in + 180.0) % 360.0, "oneway": ow != 0})

    # ---- the rules -------------------------------------------------------------------------------
    rules: dict[tuple[int, int, int], dict] = {}   # (junction, way in, node in) -> approach rule

    def approach_key(root: int, a: dict) -> tuple[int, int, int]:
        return (root, a["way"], a["node"])

    def add_ban(root: int, a: dict, move: str, when, source: str, grade: str, extra: dict | None = None) -> None:
        r = rules.setdefault(approach_key(root, a), {"ban": [], "red": {}})
        item = {"move": move, "when": when, "source": source, "grade": grade, **(extra or {})}
        if item not in r["ban"]:
            r["ban"].append(item)

    # OpenStreetMap's restriction relations.
    osm_counts = defaultdict(int)
    for rel in (e for e in elements if e["type"] == "relation"):
        tags = rel.get("tags", {})
        kind, when = tags.get("restriction"), None
        if not kind:
            cond = tags.get("restriction:conditional") or ""
            m = re.match(r"^\s*(\w+)\s*@\s*\((.*)\)\s*$", cond)
            if m:
                kind, when = m.group(1), osm_hours(m.group(2))
                if when is None:
                    osm_counts["conditional_unread"] += 1
                    continue
        if not kind:
            osm_counts["vehicle_class_only"] += 1    # restriction:hgv and the like: not for cars
            continue
        frm = [m["ref"] for m in rel["members"] if m["role"] == "from" and m["type"] == "way"]
        to = [m["ref"] for m in rel["members"] if m["role"] == "to" and m["type"] == "way"]
        via = [m["ref"] for m in rel["members"] if m["role"] == "via"]
        via_nodes = [m["ref"] for m in rel["members"] if m["role"] == "via" and m["type"] == "node"]
        if not frm or not to or not via:
            osm_counts["incomplete"] += 1
            continue
        if not via_nodes:
            # A via way (a short link through a divided junction): the from way's node on it.
            vw = ways.get(via[0])
            if not vw:
                osm_counts["via_way_unknown"] += 1
                continue
            via_nodes = [n for n in vw["nodes"] if n in (ways.get(frm[0], {}).get("nodes") or [])]
        root = next((member_of[n] for n in via_nodes if n in member_of), None)
        if root is None:
            osm_counts["not_a_junction"] += 1
            continue
        lon, lat = node_at[groups[root][0]]
        if not in_box(lon, lat):
            continue
        apps = [a for a in approaches[root] if a["way"] == frm[0]]
        outs = [x for x in exits[root] if x["way"] == to[0]]
        if not apps or not outs:
            osm_counts["unmatched"] += 1
            continue
        a, x = apps[0], outs[0]
        move = turn_of(a["_h"], x["heading"])
        extra = {}
        if tags.get("except") or tags.get("except:conditional"):
            extra["except"] = tags.get("except") or tags.get("except:conditional")
        src = f"osm:relation/{rel['id']}"
        if kind.startswith("no_"):
            want = {"no_left_turn": "left", "no_right_turn": "right", "no_u_turn": "u", "no_straight_on": "through"}.get(kind)
            if not want:
                osm_counts["kind_" + kind] += 1
                continue
            # (The relation's own geometry decides which way out it bans; its name says the move.)
            add_ban(root, a, want, when, src, "mapped", {"to_street": x["street"], **extra})
            osm_counts[kind] += 1
        elif kind.startswith("only_"):
            only = {"only_left_turn": "left", "only_right_turn": "right", "only_straight_on": "through", "only_u_turn": "u"}.get(kind)
            for m in ("left", "right", "through", "u"):
                if m != only:
                    add_ban(root, a, m, when, src, "mapped", extra)
            osm_counts[kind] += 1

    # SFMTA's signs.
    sign_counts = defaultdict(int)
    jpos = {root: (sum(pos[n][0] for n in ms) / len(ms), sum(pos[n][1] for n in ms) / len(ms)) for root, ms in groups.items()}
    jcell: dict[tuple[int, int], list[int]] = defaultdict(list)
    for root, p in jpos.items():
        jcell[(int(p[0] // 50), int(p[1] // 50))].append(root)

    def nearest_junctions(p: tuple[float, float], reach: float) -> list[tuple[float, int]]:
        out = []
        cx, cy = int(p[0] // 50), int(p[1] // 50)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for root in jcell[(cx + dx, cy + dy)]:
                    d = math.dist(p, jpos[root])
                    if d < reach:
                        out.append((d, root))
        return sorted(out)

    FACING = {"NORTHBOUND": 0, "NORTHEASTBOUND": 45, "EASTBOUND": 90, "SOUTHEASTBOUND": 135, "SOUTHBOUND": 180,
              "SOUTHWESTBOUND": 225, "WESTBOUND": 270, "NORTHWESTBOUND": 315}
    lane_signs: dict[tuple[int, int, int], set[str]] = defaultdict(set)

    def norm(name: str | None) -> str:
        n = (name or "").upper()
        n = re.sub(r"\b(STREET|ST|AVENUE|AVE|BOULEVARD|BLVD|ROAD|RD|PLACE|PL|WAY|TERRACE|TER|COURT|CT|LANE|LN|DRIVE|DR)\b\.?", "", n)
        return re.sub(r"[^A-Z0-9]", "", n)

    for row in sorted(signs, key=lambda r: str(r.get("objectid"))):
        if (row.get("status_code") or "IS") != "IS":
            sign_counts["not_in_service"] += 1
            continue
        legend = (row.get("legend") or "").upper()
        shape = row.get("shape") or {}
        coords = shape.get("coordinates") if isinstance(shape, dict) else None
        if not coords:
            sign_counts["no_place"] += 1
            continue
        lon, lat = float(coords[0]), float(coords[1])
        if not in_box(lon, lat):
            continue
        facing = row.get("corner_side_facing") or ""
        m = re.search(r"\b(NORTH|SOUTH|EAST|WEST|NORTHEAST|NORTHWEST|SOUTHEAST|SOUTHWEST)BOUND\b", facing.upper())
        kind = None
        on_red = "ON RED" in legend
        if on_red and "ARROW" in legend:
            kind = "red_arrow"        # the law already bans turning against a red arrow
        elif re.search(r"NO TURN ON RED", legend):
            kind = "no_red_any"
        elif on_red and "RIGHT" in legend:
            kind = "no_red_right"
        elif on_red and "LEFT" in legend:
            kind = "no_red_left"
        elif "MUST TURN RIGHT" in legend or legend.startswith("RIGHT TURN ONLY") or "RIGHT TURNS ONLY" in legend and "LANE" not in legend:
            kind = "lane_right" if "LANE" in legend else "only_right"
        elif "MUST TURN LEFT" in legend:
            kind = "lane_left"
        elif re.search(r"NO LEFT TURN.*NO U TURN", legend):
            kind = "no_left_u"
        elif legend.startswith("NO LEFT TURN") or row.get("sign_category") == "NO LEFT TURN" and "INTO" not in legend:
            kind = "no_left"
        elif legend.startswith("NO RIGHT TURN") or row.get("sign_category") == "NO RIGHT TURN":
            kind = "no_right"
        elif legend.startswith("NO U TURN"):
            kind = "no_u"
        elif legend.startswith("NO TURNS"):
            kind = "no_turns"
        if kind is None or "INTO GARAGE" in legend or "INTO " in legend and "NO LEFT TURN" in legend and kind == "no_left":
            sign_counts["other_legend"] += 1
            continue
        if not m:
            sign_counts["no_facing"] += 1
            continue
        h = FACING[m.group(0)]
        p = xy(lon, lat)
        cands = nearest_junctions(p, SIGN_REACH_M)
        street = norm(row.get("streetname"))
        best = None
        for d, root in cands:
            for a in approaches[root]:
                dh = abs((a["_h"] - h + 540) % 360 - 180)
                if dh > HEADING_TOL:
                    continue
                score = d + dh * 0.3 - (25 if street and norm(a["street"]) == street else 0)
                if best is None or score < best[0]:
                    best = (score, root, a)
        if best is None:
            sign_counts["unmatched"] += 1
            continue
        _, root, a = best
        when = sign_hours(legend)
        src = f"sfmta_sign:{row.get('asset_id') or row.get('objectid')}"
        extra = {"except": "psv"} if "MUNI" in legend or "BUS" in legend and "EXC" in legend else {}
        if "TAXI" in legend and "EXC" in legend:
            extra["except"] = (extra.get("except", "") + ";taxi").strip(";")
        sign_counts[kind] += 1
        key = approach_key(root, a)
        r = rules.setdefault(key, {"ban": [], "red": {}})
        if kind in ("no_left", "no_left_u"):
            add_ban(root, a, "left", when, src, "surveyed", extra)
            if kind == "no_left_u":
                add_ban(root, a, "u", when, src, "surveyed", extra)
        elif kind == "no_right":
            add_ban(root, a, "right", when, src, "surveyed", extra)
        elif kind == "no_u":
            add_ban(root, a, "u", when, src, "surveyed", extra)
        elif kind == "no_turns":
            for mv in ("left", "right", "u"):
                add_ban(root, a, mv, when, src, "surveyed", extra)
        elif kind == "only_right":
            for mv in ("left", "through", "u"):
                add_ban(root, a, mv, when, src, "surveyed", extra)
        elif kind in ("no_red_any", "no_red_right", "no_red_left"):
            for side in (("right", "left") if kind == "no_red_any" else ("right",) if kind == "no_red_right" else ("left",)):
                r["red"][side] = {"allowed": False, "when": when, "source": src, "grade": "surveyed"}
        elif kind in ("lane_right", "lane_left"):
            lane_signs[key].add(kind)
        elif kind == "red_arrow":
            r["red"]["arrow"] = {"source": src, "grade": "surveyed"}

    # Signals: SFMTA's, then OpenStreetMap's nodes.
    signal_at: dict[int, str] = {}
    sig_counts = defaultdict(int)
    for row in sorted(signals, key=lambda r: str(r.get("objectid"))):
        kind = (row.get("type") or "").upper()
        if "FUTURE" in kind or "PENDING" in kind or "BEACON" in kind or "FLASH" in kind:
            sig_counts["not_a_signal:" + kind.lower()] += 1
            continue
        shape = row.get("shape") or {}
        coords = shape.get("coordinates") if isinstance(shape, dict) else None
        if not coords or not in_box(float(coords[0]), float(coords[1])):
            continue
        near = nearest_junctions(xy(float(coords[0]), float(coords[1])), SIGNAL_REACH_M)
        if near:
            signal_at.setdefault(near[0][1], f"sfmta_signal:{row.get('cnn') or row.get('objectid')}")
            sig_counts["sfmta"] += 1
        else:
            sig_counts["sfmta_unmatched"] += 1
    for e in elements:
        if e["type"] == "node" and e.get("tags", {}).get("highway") == "traffic_signals" and e["id"] in member_of:
            root = member_of[e["id"]]
            if root not in signal_at:
                signal_at[root] = f"osm:node/{e['id']}"
                sig_counts["osm_only"] += 1
    red_tags = [e for e in elements if any("red_turn" in k for k in e.get("tags", {}))]

    # ---- the document --------------------------------------------------------------------------
    junctions = []
    counts = defaultdict(int)
    for root in sorted(groups, key=lambda r: (round(jpos[r][1], 1), round(jpos[r][0], 1), r)):
        ms = groups[root]
        lon = sum(node_at[n][0] for n in ms) / len(ms)
        lat = sum(node_at[n][1] for n in ms) / len(ms)
        if not in_box(lon, lat) or not approaches[root]:
            continue
        streets = sorted({a["street"] for a in approaches[root] if a["street"]} | {x["street"] for x in exits[root] if x["street"]})
        if len(streets) < 2 and len(approaches[root]) < 3:
            continue                                   # a bend or a name change, not a junction
        counts["junctions"] += 1
        sig = signal_at.get(root)
        counts["signals"] += bool(sig)
        apps = []
        for a in sorted(approaches[root], key=lambda a: (a["heading"], a["way"], a["node"])):
            counts["approaches"] += 1
            r = rules.get(approach_key(root, a), {"ban": [], "red": {}})
            out_oneway = any(x["oneway"] for x in exits[root] if turn_of(a["_h"], x["heading"]) == "left")
            red = None
            if sig:
                right = r["red"].get("right") or {"allowed": True, "source": "law", "grade": "law", "code": LAW["right_on_red"]["code"]}
                left_law = a["oneway"] and out_oneway
                left = r["red"].get("left") or {"allowed": bool(left_law), "source": "law", "grade": "law", "code": LAW["left_on_red"]["code"]}
                red = {"right": right, "left": left}
                counts["signal_approaches"] += 1
                counts["red_right_" + ("banned_" if not right["allowed"] else "allowed_") + right["grade"]] += 1
                counts["red_left_" + ("allowed_" if left["allowed"] else "banned_") + left["grade"]] += 1
            item = {"street": a["street"], "way": a["way"], "node": a["node"], "heading": a["heading"], "oneway": a["oneway"]}
            if a["lanes"]:
                item["lanes"] = a["lanes"]
            if a["turn_lanes"]:
                item["turn_lanes"] = a["turn_lanes"]
                counts["approaches_with_turn_lanes"] += 1
            ls = sorted(lane_signs.get(approach_key(root, a), []))
            if ls:
                item["lane_signs"] = ls
                counts["approaches_with_lane_signs"] += 1
            if r["ban"]:
                item["ban"] = sorted(r["ban"], key=lambda b: (b["move"], b["source"]))
                counts["approaches_with_bans"] += 1
                counts["bans"] += len(r["ban"])
                counts["bans_timed"] += sum(1 for b in r["ban"] if b["when"])
                for b in r["ban"]:
                    counts[f"bans_{b['grade']}"] += 1
            if red:
                item["red"] = red
            if r["ban"] or (red and (red["right"]["grade"] != "law" or red["left"]["grade"] != "law")):
                counts["approaches_with_real_rule"] += 1
            apps.append(item)
        junctions.append({"at": [round(lon, 6), round(lat, 6)], "nodes": sorted(ms), "streets": streets,
                          "signal": sig, "approaches": apps})
        if any("ban" in a or (a.get("red") and (a["red"]["right"]["grade"] != "law" or a["red"]["left"]["grade"] != "law")) for a in apps):
            counts["junctions_with_real_rule"] += 1
    as_of = max((str(r.get("data_as_of") or "")[:10] for r in signs), default="") or None
    return {
        "schema": "kerbside.turn-rules/1",
        "box": {"south": BOX[0], "west": BOX[1], "north": BOX[2], "east": BOX[3]},
        "sources": {
            "osm": {"what": "OpenStreetMap via Overpass: drivable ways, turn:lanes, type=restriction relations, highway=traffic_signals", "licence": "ODbL", "rows": len(elements)},
            "sfmta_signs": {"what": "SFMTA street sign inventory, DataSF m48z-6ji4: turn bans, turn-on-red bans, lane-use signs (in service)", "licence": "public domain", "rows": len(signs), "as_of": as_of},
            "sfmta_signals": {"what": "SFMTA traffic signals, DataSF ybh5-27n2", "licence": "public domain", "rows": len(signals)},
            "red_turn_tags": len(red_tags),
        },
        "law": LAW,
        "grades": {"surveyed": "the city's own sign inventory", "mapped": "OpenStreetMap", "law": "the California Vehicle Code's default where nothing is posted"},
        "counts": {**dict(sorted(counts.items())), "osm_relations": dict(sorted(osm_counts.items())), "signs": dict(sorted(sign_counts.items())), "signals_matched": dict(sorted(sig_counts.items()))},
        "junctions": junctions,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fetch", action="store_true", help="fetch the rows again")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    fetch_all(missing_only=not args.fetch)
    osm = json.loads((RAW / "osm.json").read_text())
    signs = json.loads((RAW / "signs.json").read_text())
    signals = json.loads((RAW / "signals.json").read_text())
    doc = build(osm, signs, signals)
    args.out.write_text(json.dumps(doc, separators=(",", ":"), sort_keys=False) + "\n")
    c = doc["counts"]
    print(f"{c.get('junctions', 0)} junctions, {c.get('approaches', 0)} approaches; {c.get('junctions_with_real_rule', 0)} junctions "
          f"({c.get('approaches_with_real_rule', 0)} approaches) with a rule from data; {c.get('bans', 0)} bans "
          f"({c.get('bans_surveyed', 0)} surveyed, {c.get('bans_mapped', 0)} mapped, {c.get('bans_timed', 0)} timed); "
          f"{c.get('signals', 0)} signals -> {args.out.relative_to(ROOT) if args.out.is_relative_to(ROOT) else args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
