"""A room lived in: the pieces a household adds after the essentials, and the small things on them.

The furnisher (furnish.py) puts in what a room must have -- a bed, a sofa, a cooker -- with door
setbacks, walking room and support. This dresses it (docs/89 1.4):

* **a household** per house, seeded by its id: two traits from ``TRAITS`` (a reader, a cook, a
  family with children, a musician, a plant keeper, someone who works from home, a collector, a
  pet owner, a minimalist, a hoarder) that change which optional pieces a room gets and what lies
  on its surfaces, so two houses of one size are not dressed alike;
* **optional pieces** per room kind (a television and its stand, a rug, a floor lamp, a wardrobe,
  a side table, plants, a laundry basket ...), each placed only where it fits and leaves the room
  walkable, never required (a room that cannot take one simply goes without);
* **things on the walls**: pictures, a mirror over the basin, a clock, a towel by the shower --
  never across a window or a door, nor behind a tall piece;
* **small things on surfaces**, drawn from ProcTHOR's receptacle table (data/procthor_receptacles.
  json, Apache-2.0: what was found on each kind of surface in 10,000 annotated rooms) and weighted
  by the household: books and a lamp on a nightstand, a kettle and a chopping board on a counter,
  a bowl and candles on a dining table; each sized from the asset the library gives it, laid on
  its surface without overlapping;
* a light on each ceiling.

Everything added is ``required: False`` and none of it is solid to the walking check except floor
pieces, which go through the furnisher's own ``fits`` (doors, windows, reach).
"""

from __future__ import annotations

import itertools
import json
import math
from functools import lru_cache
from pathlib import Path

from shapely.geometry import Point

from smc.interiors.inference.model import seed_for

DATA = Path(__file__).parent / "data"

#: A household's traits: weights on the small things (role -> factor) and the optional pieces they
#: always want. ``clutter`` scales how many small things a surface holds.
TRAITS: dict[str, dict] = {
    "reader": {"weights": {"book": 3.0, "table_lamp": 1.5}, "wants": {"bookshelf", "floor_lamp"}},
    "cook": {"weights": {"pan": 3.0, "kettle": 2.0, "coffee_maker": 2.0, "cutting_board": 2.5, "knife_block": 2.0, "bowl": 1.5}, "wants": set()},
    "family": {"weights": {"teddy_bear": 4.0, "box": 1.5, "basket": 1.5}, "wants": {"toy_box", "laundry_basket"}},
    "musician": {"weights": {"headphones": 2.0, "radio": 2.0}, "wants": {"piano", "guitar"}},
    "plants": {"weights": {"plant_small": 4.0, "vase": 1.5}, "wants": {"plant"}},
    "remote_worker": {"weights": {"laptop": 3.0, "computer_monitor": 2.0, "headphones": 1.5, "mug": 1.5}, "wants": {"desk_in_bedroom", "filing_cabinet"}},
    "collector": {"weights": {"vase": 2.5, "candle": 2.0, "table_clock": 1.5, "globe": 2.0}, "wants": {"sideboard", "wall_art_extra"}},
    "pet_owner": {"weights": {"basket": 1.5}, "wants": {"pet_bed"}},
    "minimalist": {"weights": {}, "wants": set(), "clutter": 0.55},
    "hoarder": {"weights": {"box": 2.5, "book": 1.5, "basket": 1.5}, "wants": {"wall_art_extra"}, "clutter": 1.5},
}

#: ProcTHOR's object types as the library's roles (types with no plain household role are left out).
THOR_ROLE = {
    "Book": "book", "Newspaper": "book", "Bowl": "bowl", "Mug": "mug", "Cup": "mug", "Plate": "plate",
    "Bottle": "bottle", "WineBottle": "bottle", "SoapBottle": "bottle", "SprayBottle": "bottle",
    "Candle": "candle", "AlarmClock": "table_clock", "Vase": "vase", "Statue": "vase", "TableTopDecor": "vase",
    "RoomDecor": "vase", "HousePlant": "plant_small", "Laptop": "laptop", "DeskLamp": "table_lamp", "Box": "box",
    "Pan": "pan", "Pot": "pan", "Kettle": "kettle", "Toaster": "toaster", "CoffeeMachine": "coffee_maker",
    "Microwave": "microwave", "RemoteControl": "remote", "Pillow": "cushion", "Towel": "towel", "HandTowel": "towel",
    "Cloth": "towel", "TeddyBear": "teddy_bear", "Watch": None, "CellPhone": None, "KeyChain": None,
}
#: The furnisher's surfaces as ProcTHOR's receptacles, and how many things each holds (at most,
#: for a household of ordinary clutter, before the surface's own room runs out).
RECEPTACLE = {
    "counter": ("CounterTop", 4), "sink_counter": ("CounterTop", 2), "dining_table": ("DiningTable", 4),
    "coffee_table": ("CoffeeTable", 3), "nightstand": ("SideTable", 2), "side_table": ("SideTable", 2),
    "dresser": ("Dresser", 3), "desk": ("Desk", 4), "tv_stand": ("TVStand", 2), "sideboard": ("TVStand", 3),
    "bath_sink": ("Sink", 2), "toilet": ("Toilet", 1), "bookshelf": ("ShelvingUnit", 2),
}
#: Appliances that belong on a kitchen counter whatever the table says, and their weights.
KITCHEN_EXTRA = {"microwave": 1.2, "kettle": 1.0, "toaster": 0.8, "coffee_maker": 0.8, "cutting_board": 0.9, "knife_block": 0.6}
#: A small thing's size (w, d, h, m) where the library has no asset for it.
SMALL_SIZE = {
    "book": (0.16, 0.24, 0.04), "bowl": (0.24, 0.24, 0.09), "mug": (0.09, 0.09, 0.1), "plate": (0.26, 0.26, 0.025),
    "bottle": (0.08, 0.08, 0.28), "candle": (0.08, 0.08, 0.2), "table_clock": (0.14, 0.08, 0.14), "vase": (0.16, 0.16, 0.3),
    "plant_small": (0.18, 0.18, 0.28), "laptop": (0.34, 0.24, 0.02), "table_lamp": (0.28, 0.28, 0.45), "box": (0.32, 0.24, 0.18),
    "pan": (0.42, 0.26, 0.08), "kettle": (0.22, 0.17, 0.24), "toaster": (0.28, 0.18, 0.2), "coffee_maker": (0.22, 0.3, 0.34),
    "microwave": (0.48, 0.36, 0.28), "remote": (0.05, 0.18, 0.02), "cushion": (0.45, 0.15, 0.42), "towel": (0.3, 0.2, 0.08),
    "teddy_bear": (0.25, 0.2, 0.32), "cutting_board": (0.4, 0.28, 0.02), "knife_block": (0.12, 0.18, 0.25),
    "computer_monitor": (0.55, 0.18, 0.42), "headphones": (0.18, 0.1, 0.2), "radio": (0.3, 0.12, 0.18), "globe": (0.3, 0.3, 0.42),
    "television": (1.1, 0.2, 0.68), "basket": (0.34, 0.26, 0.22),
}


@lru_cache(maxsize=1)
def receptacles() -> dict:
    return json.loads((DATA / "procthor_receptacles.json").read_text())["receptacles"]


def household(style: dict) -> dict:
    """The house's household: two traits, by its seed. {traits, weights, wants, clutter}."""
    names = sorted(TRAITS)
    seed = int(style.get("seed", "0"))
    a = names[seed % len(names)]
    b = names[(seed // len(names)) % len(names)]
    if b == a or {a, b} == {"minimalist", "hoarder"}:
        b = names[(names.index(a) + 3) % len(names)]
    weights, wants, clutter = {}, set(), 1.0
    for t in (a, b):
        for k, v in TRAITS[t]["weights"].items():
            weights[k] = weights.get(k, 1.0) * v
        wants |= TRAITS[t]["wants"]
        clutter *= TRAITS[t].get("clutter", 1.0)
    return {"traits": [a, b], "weights": weights, "wants": wants, "clutter": clutter}


class Dresser:
    """Dresses one furnished room (``f``: a RoomFurnisher whose essentials are in)."""

    def __init__(self, f):
        self.f = f
        self.room = f.room
        self.home = household(f.style)
        if f.style.get("usage") not in ("restaurant", "retail"):
            f.style.setdefault("household", {"traits": self.home["traits"]})
        self.key = f"{f.style.get('seed', '')}:{self.room['id']}"
        self.n = 0
        self.hung = []

    # ---- a seeded draw, stable per room and per call ------------------------------------------
    def roll(self, what: str) -> float:
        self.n += 1
        return (seed_for(f"{self.key}:{what}:{self.n}") % 10_000) / 10_000

    def chance(self, what: str, p: float) -> bool:
        return self.roll(what) < p

    def wants(self, what: str) -> bool:
        return what in self.home["wants"]

    # ---- pieces -------------------------------------------------------------------------------
    def floor(self, role: str, sizes, *, centre=False):
        try:
            item = self.f.centre(role, sizes) if centre else self.f.wall(role, sizes)
        except ValueError:
            return None
        # (The furnisher's own fit ignores what hangs on the walls: not up into a picture.)
        if item is not None and any(
            it["support"]["kind"] == "wall" and it["position_m"][1] < item["position_m"][1] + item["size_m"][1]
            and _footprint(it).intersects(_footprint(item)) for it in self.f.items if it is not item
        ):
            self.f.items.remove(item)
            return None
        return item

    def overlay(self, role: str, x: float, y: float, w: float, d: float, h: float, angle: float):
        """A flat thing on the floor others stand on (a rug, a bath mat): inside the room, clear of
        the doors' swing, under whatever is there."""
        from smc.interiors.inference.furnish import oriented_box

        for k in (1.0, 0.85, 0.7, 0.55):
            poly = oriented_box(x, y, w * k, d * k, angle)
            if self.f.safe.covers(poly) and not any(poly.intersects(z) for z in self.f.door_zones):
                item = self.f.put(role, x, y, w * k, d * k, h, angle, supported_by={"id": self.room["id"]},
                                  base_y=self.f.floor_y + 0.003, solid=False)
                if item:
                    item["support"]["kind"] = "floor_cover"
                return item
        return None

    def hang(self, role: str, w: float, h: float, base: float, near=None, *, d: float = 0.04):
        """A thing on a wall at ``base`` m above the floor: on the longest clear stretch, or over
        ``near`` (an item) where given."""
        from smc.interiors.inference.furnish import oriented_box

        coords = list(self.f.p.exterior.coords)
        edges = sorted(itertools.pairwise(coords), key=lambda ab: -math.dist(*ab))
        spots = []
        for a, b in edges:
            length = math.dist(a, b)
            if length < w + 0.3:
                continue
            ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
            nx, ny = -uy, ux
            if not self.f.p.covers(Point((a[0] + b[0]) / 2 + nx * 0.15, (a[1] + b[1]) / 2 + ny * 0.15)):
                nx, ny = -nx, -ny
            angle = math.degrees(math.atan2(-nx, ny))
            for t in sorted((w / 2 + 0.15 + (length - w - 0.3) * i / 6 for i in range(7)), key=lambda t: abs(t - length / 2)):
                x, y = a[0] + ux * t + nx * (0.055 + d / 2), a[1] + uy * t + ny * (0.055 + d / 2)
                spots.append((0 if near is None else math.dist((x, y), (near["position_m"][0], near["position_m"][2])), x, y, angle))
        if near is not None:
            spots.sort(key=lambda s: s[0])
        z0, z1 = self.f.floor_y + base, self.f.floor_y + base + h
        inside = self.f.p.buffer(-0.001)
        for _, x, y, angle in spots[:40]:
            poly = oriented_box(x, y, w, d + 0.02, angle)
            if not inside.covers(poly) or any(poly.intersects(z) for z in self.f.door_zones):
                continue
            if any(z0 < top and z1 > bottom and poly.intersects(zone) for bottom, top, zone in self.f.window_zones):
                continue
            if any(poly.buffer(0.18).intersects(q) for q in self.hung):
                continue
            # Not behind a tall piece standing against the same wall, nor across anything already
            # on it at that height (a hood, a shelf, another picture).
            if any(it["support"]["kind"] in ("floor", "wall", "object") and it["position_m"][1] + it["size_m"][1] > z0 - 0.02
                   and it["position_m"][1] < z1 + 0.02 and poly.buffer(0.12).intersects(_footprint(it)) for it in self.f.items):
                continue
            item = self.f.put(role, x, y, w, d, h, angle, supported_by={"id": f"{self.room['id']}:wall"}, base_y=z0, solid=False)
            if item:
                item["support"]["kind"] = "wall"
                self.hung.append(poly)
                return item
        return None

    def lamp(self):
        """A light on the ceiling, over the middle of the room (over the table in a dining room)."""
        table = next((i for i in self.f.items if i["role"] == "dining_table"), None)
        c = Point(table["position_m"][0], table["position_m"][2]) if table else self.f.p.representative_point()
        if table is None and self.f.p.buffer(-0.3).covers(self.f.p.centroid):
            c = self.f.p.centroid
        drop = 0.55 if table else 0.25
        from smc.interiors.inference.furnish import oriented_box

        if self._under_tall(oriented_box(c.x, c.y, 0.4, 0.4, 0), self.f.floor_y + 2.62 - drop):
            return
        if not self.f.p.buffer(-0.001).covers(oriented_box(c.x, c.y, 0.4, 0.4, 0)):
            c = self.f.p.buffer(-0.25).representative_point() if not self.f.p.buffer(-0.25).is_empty else None
            if c is None or not self.f.p.buffer(-0.001).covers(oriented_box(c.x, c.y, 0.4, 0.4, 0)):
                return
        item = self.f.put("ceiling_lamp", c.x, c.y, 0.4, 0.4, drop, 0, supported_by={"id": f"{self.room['id']}:ceiling"},
                          base_y=self.f.floor_y + 2.62 - drop, solid=False)
        if item:
            item["support"]["kind"] = "ceiling"

    # ---- small things -------------------------------------------------------------------------
    def pick(self, weights: dict[str, float]) -> str | None:
        total = sum(weights.values())
        if total <= 0:
            return None
        r = self.roll("pick") * total
        for k, v in weights.items():
            r -= v
            if r <= 0:
                return k
        return next(iter(weights))

    def table_of(self, parent_role: str) -> dict[str, float]:
        thor, _ = RECEPTACLE[parent_role]
        weights: dict[str, float] = {}
        for t, row in receptacles().get(thor, {}).items():
            role = THOR_ROLE.get(t)
            if role:
                weights[role] = weights.get(role, 0) + row["p"]
        if parent_role in ("counter", "sink_counter") and self.room["kind"] in ("kitchen",):
            for k, v in KITCHEN_EXTRA.items():
                weights[k] = weights.get(k, 0) + v * 0.25
        if parent_role in ("nightstand", "side_table"):
            weights["table_lamp"] = weights.get("table_lamp", 0) + 0.5
        if parent_role == "tv_stand":
            weights.pop("television", None)
        for k, v in self.home["weights"].items():
            if k in weights:
                weights[k] *= v
        return weights

    def size_of(self, role: str) -> tuple[float, float, float]:
        asset = self.f.catalog.choose(role, self.f.style, SMALL_SIZE.get(role, (0.2, 0.2, 0.2)), f"{self.key}:{role}:size")
        dims = asset.get("dimensions_m")
        if dims and all(v > 0 for v in dims):
            return (dims[0], dims[2], dims[1])
        return SMALL_SIZE.get(role, (0.2, 0.2, 0.2))

    def scatter(self, parent: dict | None, count: int | None = None, roles: dict[str, float] | None = None):
        """Small things on ``parent``'s top: slots along it (two rows where it is deep), each a
        thing drawn from its receptacle's table, fitted to its slot, none overlapping."""
        from smc.interiors.inference.furnish import oriented_box

        if parent is None or (parent["role"] not in RECEPTACLE and roles is None):
            return 0
        _, most = RECEPTACLE.get(parent["role"], ("", 2))
        count = count if count is not None else max(0, round(most * self.home["clutter"] * (0.5 + self.roll("count"))))
        w, h, d = parent["size_m"]
        rows = 2 if d >= 0.7 else 1
        per = max(1, math.floor(w / 0.3))
        slots = [((i + 0.5) / per - 0.5) * w * 0.9 for i in range(per)]
        cells = [(sx, ((r + 0.5) / rows - 0.5) * d * 0.8) for r in range(rows) for sx in slots]
        cells.sort(key=lambda c: self.roll("slot"))
        weights = roles or self.table_of(parent["role"])
        x0, base, y0 = parent["position_m"]
        a = math.radians(parent["rotation_deg"])
        cw, cd = w * 0.9 / per, d * 0.8 / rows
        put = 0
        for lx, ly in cells[:count]:
            role = self.pick(weights)
            if role is None:
                break
            sw, sd, sh = self.size_of(role)
            k = min(1.0, cw * 0.78 / max(sw, 1e-3), cd * 0.78 / max(sd, 1e-3))
            if k < 0.45:
                continue
            x = x0 + lx * math.cos(a) - ly * math.sin(a)
            y = y0 + lx * math.sin(a) + ly * math.cos(a)
            turn = parent["rotation_deg"] + (self.roll("turn") - 0.5) * 16
            # (Clear of whatever is already on this surface: a television, an earlier thing.)
            here = oriented_box(x, y, sw * k, sd * k, turn).buffer(0.01)
            if any(it["support"].get("id") == parent["id"] and here.intersects(_footprint(it)) for it in self.f.items):
                continue
            if self.f.put(role, x, y, sw * k, sd * k, sh * k, turn, supported_by=parent, base_y=base + h, solid=False):
                put += 1
        return put

    def on_seat(self, parent: dict | None, role: str, count: int, seat_h: float, back: float):
        """Cushions (or a bear) on a sofa or a bed: along it, against its back."""
        if parent is None or count <= 0:
            return
        w, _, d = parent["size_m"]
        x0, base, y0 = parent["position_m"]
        a = math.radians(parent["rotation_deg"])
        sw, sd, sh = self.size_of(role)
        k = min(1.0, (w * 0.75 / count) * 0.85 / max(sw, 1e-3))
        for i in range(count):
            lx = ((i + 0.5) / count - 0.5) * w * 0.75
            ly = -d / 2 + back
            x, y = x0 + lx * math.cos(a) - ly * math.sin(a), y0 + lx * math.sin(a) + ly * math.cos(a)
            from smc.interiors.inference.furnish import oriented_box

            # (Not into what already sits there: a bed's pillows, the cushions laid before.)
            poly = oriented_box(x, y, sw * k, min(sd * k, d * 0.4), parent["rotation_deg"])
            if any(it["support"].get("id") == parent["id"] and it["support"]["kind"] == "seat"
                   and poly.intersects(_footprint(it)) for it in self.f.items):
                continue
            item = self.f.put(role, x, y, sw * k, min(sd * k, d * 0.4), sh * k, parent["rotation_deg"], supported_by=parent, base_y=base + seat_h, solid=False)
            if item:
                item["support"]["kind"] = "seat"

    # ---- rooms --------------------------------------------------------------------------------
    def items_of(self, role: str):
        return [i for i in self.f.items if i["role"] == role]

    def dress(self):
        kind = self.room["kind"]
        area = self.f.p.area
        from smc.interiors.inference import hero

        if hero.is_hero(self.room["id"]) and kind not in ("closet", "stair", "hallway") and hero.dress_hero(self):
            return self.f.items
        if self.f.style.get("usage") in ("restaurant", "retail") or kind in BUSINESS_ROOMS:
            return self.dress_business(kind, area)
        if kind == "living":
            sofa = next(iter(self.items_of("sofa")), None)
            table = next(iter(self.items_of("coffee_table")), None)
            stand = next(iter(self.items_of("tv_stand")), None)
            if stand is None and self.room.get("arrangement") != "conversation":
                stand = self.floor("tv_stand", [(1.6, 0.45, 0.55), (1.2, 0.42, 0.55), (0.9, 0.4, 0.55)])
            if stand:
                tw, td, th = self.size_of("television")
                k = min(1.0, stand["size_m"][0] * 0.9 / max(tw, 1e-3))
                self.f.put("television", stand["position_m"][0], stand["position_m"][2], tw * k, min(td, stand["size_m"][2] * 0.8), th * k,
                           stand["rotation_deg"], supported_by=stand, base_y=stand["position_m"][1] + stand["size_m"][1], solid=False)
            if table:
                self.overlay("rug", table["position_m"][0], table["position_m"][2], 2.3, 1.6, 0.012, table["rotation_deg"])
            if not self.items_of("floor_lamp"):
                self.floor("floor_lamp", [(0.4, 0.4, 1.6)])
            side = next(iter(self.items_of("side_table")), None) or self.floor("side_table", [(0.5, 0.45, 0.55), (0.42, 0.4, 0.55)])
            self.scatter(side)
            if self.wants("bookshelf") or self.chance("bookshelf", 0.45):
                self.floor("bookshelf", [(0.9, 0.32, 1.8), (0.7, 0.3, 1.2)])
            for _ in range(2 if self.wants("plant") else 1):
                self.floor("plant", [(0.45, 0.45, 1.1), (0.35, 0.35, 0.8)])
            if self.chance("ottoman", 0.4):
                self.floor("ottoman", [(0.6, 0.45, 0.42)], centre=True)
            if self.wants("piano") and area > 18:
                self.floor("piano", [(1.5, 0.6, 1.25)])
            if self.wants("guitar"):
                self.floor("guitar", [(0.4, 0.3, 1.05)])
            if self.wants("toy_box"):
                self.floor("toy_box", [(0.8, 0.45, 0.5)])
            if self.wants("pet_bed"):
                self.floor("pet_bed", [(0.75, 0.6, 0.2)])
            self.on_seat(sofa, "cushion", 2 + (self.roll("cushions") > 0.5), 0.42, 0.2)
            self.scatter(table)
            self.scatter(stand)
            for _ in range(2 + self.wants("wall_art_extra")):
                self.hang("wall_art", 0.8 + self.roll("art") * 0.5, 0.6 + self.roll("art") * 0.3, 1.25)
            if self.chance("clock", 0.35):
                self.hang("wall_clock", 0.35, 0.35, 1.8)
        elif "bedroom" in kind:
            bed = next(iter(self.items_of("bed")), None)
            for stand in self.items_of("nightstand"):
                self.scatter(stand)
            if len(self.items_of("nightstand")) < 2 and bed and bed["size_m"][0] > 1.2:
                self.scatter(self.floor("nightstand", [(0.45, 0.4, 0.5)]))
            if area > 10:
                self.floor("wardrobe", [(1.0, 0.6, 2.0), (0.8, 0.55, 1.9)])
            if bed:
                a = math.radians(bed["rotation_deg"])
                fx, fy = -math.sin(a), math.cos(a)
                self.overlay("rug", bed["position_m"][0] + fx * bed["size_m"][2] * 0.25, bed["position_m"][2] + fy * bed["size_m"][2] * 0.25,
                             bed["size_m"][0] + 0.8, bed["size_m"][2] * 0.7, 0.012, bed["rotation_deg"])
                self.on_seat(bed, "cushion", 2 if bed["size_m"][0] > 1.2 else 1, min(0.55, bed["size_m"][1] * 0.62), 0.3)
                if self.wants("toy_box") or (kind == "bedroom" and self.home["traits"][0] == "family"):
                    self.on_seat(bed, "teddy_bear", 1, min(0.55, bed["size_m"][1] * 0.62), 0.6)
            for dresser in self.items_of("dresser"):
                self.scatter(dresser)
            self.floor("laundry_basket", [(0.45, 0.35, 0.55)])
            if self.wants("desk_in_bedroom") and area > 11:
                desk = self.floor("desk", [(1.0, 0.55, 0.75)])
                self.scatter(desk, 2, {"laptop": 2, "table_lamp": 1, "book": 1, "mug": 1})
            if self.wants("plant") or self.chance("plant", 0.35):
                self.floor("plant", [(0.4, 0.4, 0.9)])
            self.hang("wall_art", 0.9, 0.6, 1.35, near=bed)
            if self.chance("mirror", 0.5):
                self.hang("mirror", 0.5, 1.4, 0.45)
        elif kind == "kitchen":
            for c in self.items_of("counter"):
                self.scatter(c)
            for c in self.items_of("sink_counter"):
                self.scatter(c)
            self.floor("trash_can", [(0.35, 0.35, 0.65)])
            if area > 11 and not self.items_of("bar_stool") and self.chance("stools", 0.5):
                for _ in range(2):
                    self.floor("bar_stool", [(0.4, 0.4, 0.75)], centre=True)
            if self.chance("clock", 0.45):
                self.hang("wall_clock", 0.3, 0.3, 1.85)
        elif kind == "dining":
            table = next(iter(self.items_of("dining_table")), None)
            if table:
                self.overlay("rug", table["position_m"][0], table["position_m"][2], table["size_m"][0] + 1.4, table["size_m"][2] + 1.4, 0.012, table["rotation_deg"])
                self.scatter(table)
            board = self.floor("sideboard", [(1.4, 0.45, 0.85), (1.0, 0.42, 0.85)]) if self.wants("sideboard") or self.chance("sideboard", 0.55) else None
            self.scatter(board)
            if self.wants("plant") or self.chance("plant", 0.4):
                self.floor("plant", [(0.45, 0.45, 1.1)])
            self.hang("wall_art", 1.0, 0.7, 1.3)
            if self.wants("wall_art_extra"):
                self.hang("wall_art", 0.6, 0.8, 1.25)
        elif kind in ("full_bathroom", "toilet"):
            sink = next(iter(self.items_of("bath_sink")), None)
            self.scatter(sink)
            self.scatter(next(iter(self.items_of("toilet")), None))
            self.hang("mirror", 0.6, 0.8, 1.15, near=sink)
            self.hang("towel", 0.55, 0.65, 0.95)
            self.floor("trash_can", [(0.25, 0.25, 0.35)])
            if kind == "full_bathroom":
                shower = next(iter(self.items_of("bath_shower") or self.items_of("shower")), None)
                if shower:
                    a = math.radians(shower["rotation_deg"])
                    off = shower["size_m"][2] / 2 + 0.3
                    self.overlay("rug", shower["position_m"][0] - math.sin(a) * off, shower["position_m"][2] + math.cos(a) * off, 0.8, 0.5, 0.01, shower["rotation_deg"])
                self.floor("laundry_basket", [(0.42, 0.34, 0.55)])
            if self.wants("plant") or self.chance("plant", 0.25):
                self.scatter(sink, 1, {"plant_small": 1})
        elif kind == "office":
            desk = next(iter(self.items_of("desk")), None)
            self.scatter(desk, None, {"computer_monitor": 2.0, "laptop": 1.2, "table_lamp": 1.0, "book": 1.0, "mug": 0.8, "headphones": 0.4})
            if self.wants("filing_cabinet") or self.chance("cabinet", 0.5):
                self.floor("filing_cabinet", [(0.45, 0.6, 0.75)])
            self.floor("plant", [(0.4, 0.4, 0.95)])
            if self.chance("rug", 0.5):
                c = self.f.p.representative_point()
                self.overlay("rug", c.x, c.y, 1.8, 1.3, 0.012, 0)
            self.hang("wall_art", 0.8, 0.6, 1.35)
            if self.chance("globe", 0.2):
                self.scatter(next(iter(self.items_of("bookshelf")), None), 1, {"globe": 1})
        elif kind == "closet":
            self.floor("box", [(0.45, 0.35, 0.3)])
            self.floor("laundry_basket", [(0.42, 0.34, 0.5)])
        elif kind == "utility":
            self.floor("laundry_basket", [(0.45, 0.35, 0.55)])
            if self.chance("extinguisher", 0.35):
                self.floor("fire_extinguisher", [(0.18, 0.18, 0.5)])
        if kind not in ("closet", "stair", "hallway"):
            self.lamp()
        return self.f.items


    def dress_business(self, kind: str, area: float):
        """A restaurant's or a shop's room: what the trade puts on its walls, floor and counters,
        scaled by the room's size (a ceiling light for every 12 m², a plant for every 25 m²)."""
        lights = max(1, round(area / 12))
        if kind in ("dining", "bar"):
            for _ in range(max(1, round(area / 25))):
                self.floor("plant", [(0.5, 0.5, 1.4), (0.4, 0.4, 1.0)])
            for _ in range(2 + round(area / 30)):
                self.hang("wall_art", 0.7 + self.roll("art") * 0.6, 0.5 + self.roll("art") * 0.4, 1.4)
            if self.chance("clock", 0.4):
                self.hang("wall_clock", 0.4, 0.4, 2.0)
            self.floor("coat_rack", [(0.5, 0.5, 1.8)])
            self.floor("trash_can", [(0.4, 0.4, 0.7)])
            self.lamps(lights)
        elif kind == "professional_kitchen":
            for _ in range(2):
                self.floor("crate", [(0.6, 0.4, 0.35)])
            self.floor("fire_extinguisher", [(0.2, 0.2, 0.55)])
            self.lamps(max(1, lights // 2))
        elif kind == "sales_floor":
            for _ in range(max(1, round(area / 40))):
                self.floor("plant", [(0.5, 0.5, 1.3)])
            self.floor("fire_extinguisher", [(0.2, 0.2, 0.55)])
            self.floor("trash_can", [(0.4, 0.4, 0.7)])
            if self.f.style.get("trade") in ("clothes", "apparel", "boutique", "shoes", "fashion"):
                for _ in range(max(1, round(area / 20))):
                    self.floor("clothes_rack", [(1.4, 0.55, 1.65)], centre=True)
                for _ in range(2):
                    self.floor("mannequin", [(0.5, 0.45, 1.8)])
            for _ in range(2 + round(area / 60)):
                self.hang("wall_art", 1.2, 0.8, 2.0)
            self.lamps(lights)
        elif kind == "stockroom":
            for _ in range(max(2, round(area / 6))):
                self.floor("crate", [(0.6, 0.4, 0.4), (0.45, 0.35, 0.3)]) or self.floor("box", [(0.45, 0.35, 0.3)])
            self.floor("fire_extinguisher", [(0.2, 0.2, 0.55)])
            self.lamps(1)
        elif kind in ("salon", "barber", "jewelry", "laundry"):
            # A service shop's floor: plants and pictures, a clock, a coat stand by the chairs,
            # small things on its desks and counters.
            for _ in range(max(1, round(area / 20))):
                self.floor("plant", [(0.45, 0.45, 1.2), (0.35, 0.35, 0.9)])
            for _ in range(1 + round(area / 25)):
                self.hang("wall_art", 0.6 + self.roll("art") * 0.4, 0.45 + self.roll("art") * 0.3, 1.5)
            if self.chance("clock", 0.6):
                self.hang("wall_clock", 0.35, 0.35, 2.0)
            if kind in ("salon", "barber"):
                self.floor("coat_rack", [(0.45, 0.45, 1.75)])
            self.floor("trash_can", [(0.35, 0.35, 0.6)])
            for desk in [i for i in self.f.items if i["role"] in ("reception_desk", "counter", "display_case", "nail_table", "styling_station")][:4]:
                self.scatter(desk, 1 + int(self.roll("desk") * 2), {"plant_small": 0.8, "bottle": 1.0, "vase": 0.5, "box": 0.4})
            self.lamps(lights)
        elif kind == "utility":
            for _ in range(max(1, round(area / 5))):
                self.floor("box", [(0.45, 0.35, 0.3)]) or self.floor("crate", [(0.6, 0.4, 0.35)])
            self.floor("fire_extinguisher", [(0.2, 0.2, 0.55)])
            self.lamps(1)
        elif kind in ("toilet", "full_bathroom"):
            sink = next(iter(self.items_of("bath_sink")), None)
            self.scatter(sink, 1, {"bottle": 1.0, "plant_small": 0.5})
            self.hang("mirror", 0.6, 0.8, 1.15, near=sink)
            self.floor("trash_can", [(0.3, 0.3, 0.45)])
            self.lamps(1)
        return self.f.items

    def _under_tall(self, poly, bottom: float) -> bool:
        """Whether a ceiling light there would meet something reaching up to ``bottom`` (a hood, a
        wardrobe, shelving)."""
        return any(it["position_m"][1] + it["size_m"][1] > bottom - 0.02 and poly.intersects(_footprint(it)) for it in self.f.items)

    def lamps(self, n: int):
        """``n`` ceiling lights spread over the room: on a grid of its inside, clear of each other."""
        from smc.interiors.inference.furnish import oriented_box

        if n <= 1:
            return self.lamp()
        x0, y0, x1, y1 = self.f.p.bounds
        cols = max(1, round(math.sqrt(n * (x1 - x0) / max(0.1, y1 - y0))))
        rows = max(1, math.ceil(n / cols))
        inner = self.f.p.buffer(-0.35)
        for i in range(cols):
            for j in range(rows):
                x, y = x0 + (x1 - x0) * (i + 0.5) / cols, y0 + (y1 - y0) * (j + 0.5) / rows
                if inner.is_empty or not inner.covers(oriented_box(x, y, 0.4, 0.4, 0)) or self._under_tall(oriented_box(x, y, 0.4, 0.4, 0), self.f.floor_y + 2.32):
                    continue
                item = self.f.put("ceiling_lamp", x, y, 0.4, 0.4, 0.3, 0, supported_by={"id": f"{self.room['id']}:ceiling"},
                                  base_y=self.f.floor_y + 2.62 - 0.3, solid=False)
                if item:
                    item["support"]["kind"] = "ceiling"


def dress_existing(f, items: list[dict], targets=(), keep_clear=()) -> list[dict]:
    """Dress a room another engine laid out (a restaurant's, a shop's): ``f`` a RoomFurnisher for
    the room (at that engine's walking radius), ``items`` what that engine put in it (kept as they
    are, and in the way of what is added), ``targets`` the points its people must still reach (a
    seat, a till, a station) and ``keep_clear`` the space its seating takes. Its placeholder props
    (``table_item``) become real things where they stand. Returns only the added things."""
    from shapely.geometry import Point, shape

    f.items = list(items)
    f.obstacles = [shape(o["footprint"]) for o in items if o["support"]["kind"] == "floor"] + list(keep_clear)
    f.targets = [t if isinstance(t, Point) else Point(t["point"]) for t in targets]
    d = Dresser(f)
    for o in items:
        if o["role"] in ("table_item", "counter_item"):
            role = d.pick({"candle": 1.0, "vase": 0.9, "bottle": 0.7, "plant_small": 0.6} if o["role"] == "table_item"
                          else {"bottle": 1.0, "bowl": 0.8, "plant_small": 0.5})
            w, dd, h = d.size_of(role)
            k = min(1.0, o["size_m"][0] * 1.4 / max(w, 1e-3), o["size_m"][2] * 1.4 / max(dd, 1e-3))
            o["role"], o["size_m"] = role, [w * k, h * k, dd * k]
            o["asset"] = f.catalog.choose(role, f.style, (w * k, dd * k, h * k), f"{o['id']}")
            from smc.interiors.inference.furnish import oriented_box

            o["footprint"] = _geo(oriented_box(o["position_m"][0], o["position_m"][2], w * k, dd * k, o["rotation_deg"]))
    before = len(f.items)
    from smc.interiors.inference import hero

    if not (hero.is_hero(f.room["id"]) and hero.dress_hero(d)):
        d.dress_business(f.room["kind"], f.p.area)
    added = f.items[before:]
    renamed = {}
    for i, o in enumerate(added):
        renamed[o["id"]] = f"{f.room['id']}:dress:{i}"
        o["id"] = renamed[o["id"]]
    for o in added:
        if o["support"].get("id") in renamed:
            o["support"]["id"] = renamed[o["support"]["id"]]
    return added


#: A business's rooms (restaurants, shops): dressed by their trade, not as a home's.
BUSINESS_ROOMS = {"professional_kitchen", "sales_floor", "stockroom", "bar"}


def _geo(poly):
    from smc.interiors.inference.model import geo

    return geo(poly)


def _footprint(item):
    from shapely.geometry import shape

    return shape(item["footprint"])
