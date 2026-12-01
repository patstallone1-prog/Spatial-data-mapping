"""Hero interiors (docs/89 I-1, I-3): a semantic furnishing pass for the buildings people go into.

Holodeck (allenai/Holodeck, Apache-2.0) furnishes a room in stages: an LLM selects the floor, wall
and small objects a room of that kind and purpose would hold (its ``object_selection`` prompt),
then states where each goes (its ``constraints`` prompt: against a wall or in the middle, near or
facing another), then a solver places them and its library supplies the models. Here the same two
stages are one call per room, fed OUR room -- its kind, size, doors and windows, the business or
household it is for, and the furnishing roles our library holds -- and answered as JSON. Our own
furnisher (furnish.py, dressing.py) places what it chose, with our clearances, and the library's
asset nearest its description is drawn.

The essentials stay the procedural engine's (a bed, a cooker, a restaurant's seating and kitchen):
the hero pass chooses what makes the room this one -- a sushi bar's, a bookseller's, a family's.

Model: DeepSeek V4.1 Flash through OpenRouter's OpenAI-compatible endpoint (Qwen 3.8 Flash if it
fails). Every answer is kept (``CACHE``) by a hash of what was asked, so a rerun is free and the same
building is furnished the same way; every call's tokens and dollars go to ``LEDGER``.
"""

from __future__ import annotations

import contextvars
import hashlib
import json
import os
import re
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CACHE = ROOT / "build/interior-heroes/cache"
LEDGER = ROOT / "build/interior-heroes/ledger.jsonl"
ENDPOINT = os.environ.get("HERO_LLM_BASE_URL", "https://openrouter.ai/api/v1") + "/chat/completions"
MODELS = [os.environ.get("HERO_LLM_MODEL", "deepseek/deepseek-v4.1-flash"), "qwen/qwen3.8-flash"]
#: Dollars per million tokens (in, out), OpenRouter, 2026-12-01.
PRICE = {"deepseek/deepseek-v4.1-flash": (0.051, 0.567), "qwen/qwen3.8-flash": (0.15, 0.47)}

#: The buildings given the hero pass this run: their ids, comma separated, or ``*`` for every one a
#: run furnishes (KERBSIDE_HERO_IDS, so a run's worker processes see it too).
HEROES: set[str] = {x.strip() for x in os.environ.get("KERBSIDE_HERO_IDS", "").split(",") if x.strip()}


#: The hero pass runs on the layout an engine keeps, never on the candidates it tries on the way
#: (each would be asked again, room by room): set while that layout is built again (``as_hero``).
_FINAL = contextvars.ContextVar("hero_final", default=False)


def wanted(building: str) -> bool:
    return "*" in HEROES or building in HEROES or building.split("-")[-1] in HEROES


def is_hero(room_id: str) -> bool:
    return _FINAL.get() and wanted(room_id.split(":")[0])


def as_hero(building: str, build, validate):
    """The kept layout built again with the hero pass (``build()``), if this building is a hero and
    the result still passes ``validate`` (a result -> bool); else None, and the procedural one stands."""
    if not wanted(building):
        return None
    token = _FINAL.set(True)
    try:
        result = build()
        if validate(result):
            return result
        _ledger({"building": building, "hero_rejected": "; ".join((result.get("validation") or {}).get("errors", [])[:4])[:300]})
        return None
    except Exception as error:
        _ledger({"building": building, "hero_rejected": str(error)[:200]})
        return None
    finally:
        _FINAL.reset(token)

SYSTEM = (
    "You are an experienced interior designer furnishing one room of a real building in San Francisco's "
    "Marina district. Choose what this room holds beyond its essentials, as its owner would have it, and "
    "say where each thing goes. Answer only with JSON."
)

PROMPT = """Room: {kind} in a {building}.
Size: {w:.1f} m x {d:.1f} m ({area:.0f} m2), ceiling {ceiling:.1f} m. Doors: {doors}. Windows: {windows}.
Already in it (do not repeat): {present}.
{purpose}
Choose from these roles only (the library holds models of each):
{roles}

Return JSON: {{"objects": [{{"role": <one of the roles>, "description": <a few words of style, material
and colour, e.g. "mid-century walnut", "white enamel">, "quantity": <1-6>, "location": "floor" | "wall",
"placement": "edge" | "middle" | "corner", "near": <a role already in the room or chosen, or null>,
"on_top": [{{"role": <small role>, "quantity": <1-4>, "description": <words>}}]}}]}}
Choose {low}-{high} objects in all, counting small things on top. Keep floor space to walk through."""

FLOOR_ROLES = ["sofa", "armchair", "coffee_table", "side_table", "bookshelf", "tv_stand", "sideboard", "desk",
               "office_chair", "dining_table", "dining_chair", "bar_stool", "wardrobe", "dresser", "floor_lamp",
               "plant", "ottoman", "piano", "toy_box", "pet_bed", "filing_cabinet", "coat_rack", "shoe_rack",
               "laundry_basket", "trash_can", "bench", "crate", "barrel", "clothes_rack", "mannequin", "globe",
               "umbrella_stand", "fire_extinguisher", "guitar"]
WALL_ROLES = ["wall_art", "mirror", "wall_clock", "towel"]
SMALL_ROLES = ["book", "vase", "bowl", "mug", "plate", "bottle", "candle", "table_clock", "plant_small", "laptop",
               "table_lamp", "box", "basket", "pan", "kettle", "toaster", "coffee_maker", "microwave", "cutting_board",
               "knife_block", "remote", "cushion", "television", "computer_monitor", "headphones", "radio",
               "teddy_bear", "cash_register"]
#: A floor role's sizes to try (w, d, h), largest first, where the library's asset gives none.
FLOOR_SIZES = {
    "sofa": [(2.0, 0.85, 0.85), (1.6, 0.8, 0.8)], "armchair": [(0.8, 0.8, 0.9)], "coffee_table": [(1.0, 0.55, 0.42)],
    "side_table": [(0.5, 0.45, 0.55)], "bookshelf": [(0.9, 0.32, 1.8), (0.7, 0.3, 1.2)], "tv_stand": [(1.4, 0.42, 0.55)],
    "sideboard": [(1.4, 0.45, 0.85), (1.0, 0.42, 0.85)], "desk": [(1.2, 0.6, 0.75)], "office_chair": [(0.55, 0.55, 0.95)],
    "dining_table": [(1.2, 0.8, 0.75)], "dining_chair": [(0.45, 0.45, 0.85)], "bar_stool": [(0.42, 0.42, 0.75)],
    "wardrobe": [(1.0, 0.6, 2.0)], "dresser": [(0.9, 0.45, 0.85)], "floor_lamp": [(0.4, 0.4, 1.6)], "plant": [(0.5, 0.5, 1.2)],
    "ottoman": [(0.6, 0.45, 0.42)], "piano": [(1.5, 0.6, 1.25)], "toy_box": [(0.8, 0.45, 0.5)], "pet_bed": [(0.75, 0.6, 0.2)],
    "filing_cabinet": [(0.45, 0.6, 0.75)], "coat_rack": [(0.5, 0.5, 1.8)], "shoe_rack": [(0.8, 0.3, 0.5)],
    "laundry_basket": [(0.45, 0.35, 0.55)], "trash_can": [(0.35, 0.35, 0.65)], "bench": [(1.2, 0.4, 0.45)],
    "crate": [(0.6, 0.4, 0.4)], "barrel": [(0.55, 0.55, 0.9)], "clothes_rack": [(1.4, 0.55, 1.65)], "mannequin": [(0.5, 0.45, 1.8)],
    "globe": [(0.4, 0.4, 0.9)], "umbrella_stand": [(0.25, 0.25, 0.6)], "fire_extinguisher": [(0.2, 0.2, 0.55)], "guitar": [(0.4, 0.3, 1.05)],
}
WALL_SIZES = {"wall_art": (0.9, 0.65, 1.3), "mirror": (0.6, 1.0, 1.0), "wall_clock": (0.35, 0.35, 1.85), "towel": (0.55, 0.65, 0.95)}


def _key() -> str | None:
    key = os.environ.get("OPENROUTER_API_KEY") or os.environ.get("HERO_LLM_API_KEY")
    if key:
        return key
    env = ROOT.parent / "spatial-mapping-crowdsource/.claude/worktrees/storefronts-lab/storefronts-lab/.env.local"
    if env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("OPENROUTER_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"')
    return None


def ask(prompt: str, *, building: str, room: str) -> dict | None:
    """One room's choice: from the cache, or asked (and kept). None if no model could answer."""
    digest = hashlib.sha256((SYSTEM + prompt).encode()).hexdigest()[:24]
    cached = CACHE / f"{digest}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    key = _key()
    if not key:
        return None
    for model in MODELS:
        # (Its reasoning tokens count against max_tokens: kept low, with room left for the answer.)
        body = json.dumps({"model": model, "temperature": 0.4, "max_tokens": 6000, "response_format": {"type": "json_object"},
                           "reasoning": {"enabled": False},
                           "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]}).encode()
        req = urllib.request.Request(ENDPOINT, data=body, headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                                                                   "X-Title": "Kerbside interiors"})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                out = json.loads(r.read())
            text = out["choices"][0]["message"].get("content") or ""
            plan = json.loads(re.sub(r"^```(json)?|```$", "", text.strip()).strip())
        except Exception as error:
            _ledger({"building": building, "room": room, "model": model, "error": str(error)[:200]})
            continue
        use = out.get("usage", {})
        pin, pout = PRICE.get(model, (0.3, 1.2))
        cost = (use.get("prompt_tokens", 0) * pin + use.get("completion_tokens", 0) * pout) / 1e6
        _ledger({"building": building, "room": room, "model": model, "in": use.get("prompt_tokens"), "out": use.get("completion_tokens"),
                 "usd": round(cost, 6), "s": round(time.time() - t0, 1)})
        CACHE.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(plan))
        return plan
    return None


def _ledger(row: dict) -> None:
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    with LEDGER.open("a") as f:
        f.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S"), **row}) + "\n")


def building_of(style: dict, kind: str) -> tuple[str, str]:
    """What the building is, and what the room is for, in a sentence each."""
    usage = style.get("usage")
    if usage == "restaurant":
        what = f"{style.get('cuisine') or 'neighbourhood'} restaurant ({style.get('service_tier', 'casual')} service)"
        if style.get("name"):
            what = f"restaurant called {style['name']}, {what}"
        return what, "It serves its guests: make it feel like this restaurant, not any restaurant."
    if usage == "retail":
        what = f"{style.get('trade') or style.get('chain') or 'independent'} shop"
        if style.get("name"):
            what = f"shop called {style['name']} ({what})"
        return what, "Customers browse it: keep the aisles clear and show the trade."
    traits = style.get("household", {}).get("traits") or []
    return "family house" if "family" in traits else "house", (
        f"The household: {', '.join(traits) or 'ordinary'}. Make the room theirs.")


def plan_room(f, present: list[str]) -> dict | None:
    """Ask for this room's furnishing (``f`` a RoomFurnisher with its essentials in)."""
    room = f.room
    x0, y0, x1, y1 = f.p.bounds
    building, purpose = building_of(f.style, room["kind"])
    area = f.p.area
    prompt = PROMPT.format(kind=room["kind"].replace("_", " "), building=building, w=x1 - x0, d=y1 - y0, area=area,
                           ceiling=room.get("height_m", 2.7), doors=len(f.door_zones), windows=len(f.windows),
                           present=", ".join(sorted(set(present))) or "nothing", purpose=purpose,
                           roles="floor: " + ", ".join(FLOOR_ROLES) + "\nwall: " + ", ".join(WALL_ROLES) + "\nsmall (on top): " + ", ".join(SMALL_ROLES),
                           low=max(4, round(area * 0.4)), high=max(8, round(area * 0.8)))
    return ask(prompt, building=room["id"].split(":")[0], room=room["id"])


def dress_hero(d) -> bool:
    """Furnish ``d``'s room (a dressing.Dresser) by the model's choice. False if there was none
    (the procedural dressing then runs instead)."""
    f = d.f
    plan = plan_room(f, [i["role"] for i in f.items])
    objects = (plan or {}).get("objects")
    if not isinstance(objects, list) or not objects:
        return False
    placed = {}
    for o in objects[:40]:
        if not isinstance(o, dict):
            continue
        role, n = o.get("role"), max(1, min(6, int(o.get("quantity") or 1)))
        desc = str(o.get("description") or "")[:120]
        if role in WALL_ROLES:
            w, h, base = WALL_SIZES[role]
            near = next((i for i in f.items if i["role"] == o.get("near")), None)
            f.prefer[role] = desc
            for _ in range(n):
                d.hang(role, w, h, base, near=near)
            continue
        if role not in FLOOR_ROLES:
            continue
        f.prefer[role] = desc
        for _ in range(n):
            item = d.floor(role, FLOOR_SIZES.get(role, [(0.6, 0.5, 0.8)]), centre=o.get("placement") == "middle")
            if item is None:
                break
            placed.setdefault(role, []).append(item)
            tops = [t for t in (o.get("on_top") or []) if isinstance(t, dict) and t.get("role") in SMALL_ROLES]
            for t in tops[:4]:
                f.prefer[t["role"]] = str(t.get("description") or "")[:120]
                d.scatter(item, max(1, min(4, int(t.get("quantity") or 1))), {t["role"]: 1.0})
    # Small things the model put on the essentials (a counter, a bed): onto those.
    for o in objects:
        if isinstance(o, dict) and o.get("role") not in FLOOR_ROLES + WALL_ROLES:
            for t in o.get("on_top") or []:
                if isinstance(t, dict) and t.get("role") in SMALL_ROLES:
                    for parent in [i for i in f.items if i["role"] == o.get("role")][:2]:
                        f.prefer[t["role"]] = str(t.get("description") or "")[:120]
                        d.scatter(parent, max(1, min(3, int(t.get("quantity") or 1))), {t["role"]: 1.0})
    d.lamp() if not any(i["role"] == "ceiling_lamp" for i in f.items) else None
    f.room["hero"] = {"model": "llm", "objects": len(objects)}
    return True
