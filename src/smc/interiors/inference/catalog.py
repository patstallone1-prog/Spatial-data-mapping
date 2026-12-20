"""Reuse Kerbside's downloadable textured assets with role/style/scale matching."""

from __future__ import annotations

import json
from pathlib import Path

from smc.interiors.inference.model import seed_for

ROOT = Path(__file__).resolve().parents[4]
DEFAULT_MANIFEST = ROOT / "docs/interior-assets/manifest.json"
#: The shared library (tools/interiors/objaverse_library.py: Holodeck's annotated Objaverse objects,
#: CC-BY and CC0 only, and Kiln's programs), served from the public store (``store: true``).
DEFAULT_LIBRARY = ROOT / "docs/interior-assets/library.json"
#: How many of the best-fitting assets a house draws among (seeded by the house), and how far behind
#: the best one may score: the variety between houses of one size without a poor fit.
SPREAD = 6
SPREAD_SCORE = 0.9

# Prices are reproducible selection allowances, never represented as real product prices.
ROLE_COST = {
    "bed": 1100,
    "sofa": 1400,
    "dining_table": 650,
    "dining_chair": 120,
    "coffee_table": 260,
    "nightstand": 170,
    "dresser": 450,
    "desk": 450,
    "armchair": 450,
    "bookshelf": 320,
    "counter_item": 24,
    "table_item": 30,
    "ceiling_lamp": 150,
    "plant": 75,
    "picture": 90,
}


#: Roles a house mixes within itself (each picture, plant and small thing its own), where the
#: furniture roles keep one design through the house.
DECOR = {"wall_art", "plant", "plant_small", "vase", "book", "candle", "bowl", "mug", "bottle", "box", "basket",
         "cushion", "table_lamp", "pan", "plate", "towel", "rug", "table_clock", "toy", "teddy_bear"}


def asset_style(asset_id: str) -> str:
    return (
        "traditional"
        if asset_id.lower()
        in {
            "sofa_01",
            "sofa_02",
            "sofa_03",
            "painted_wooden_sofa",
            "khronos_sheenwoodleathersofa",
            "armchair_01",
            "coffeetable_01",
            "gallinera_table",
            "rockingchair_01",
        }
        or any(
            w in asset_id.lower()
            for w in ("gothic", "classic", "vintage", "chinese", "worn", "old_")
        )
        else "contemporary"
    )


#: Words in an annotation that mark a dear piece or a cheap one (the library has no prices).
PREMIUM_WORDS = {"elegant", "luxury", "luxurious", "leather", "velvet", "ornate", "designer", "antique",
                 "marble", "chesterfield", "tufted", "mahogany", "upholstered", "carved", "brass", "gold"}
ECONOMY_WORDS = {"simple", "plain", "basic", "plastic", "folding", "cheap", "metal", "wire", "small", "stool"}


def library_tiers(rows: list[dict]) -> None:
    """A price tier for each library asset of one role without one: its annotation's words first,
    else how much model it is (the top quarter by bytes premium, the bottom quarter economy)."""
    lib = sorted((a for a in rows if "tier" not in a and a.get("store")), key=lambda a: (a.get("bytes", 0), a["id"]))
    for i, a in enumerate(lib):
        words = set(str(a.get("description", "")).lower().replace(",", " ").replace(".", " ").split())
        if words & PREMIUM_WORDS:
            a["tier"] = "premium"
        elif words & ECONOMY_WORDS:
            a["tier"] = "economy"
        else:
            a["tier"] = "economy" if i < len(lib) / 4 else "premium" if i >= len(lib) * 3 / 4 else "standard"


class Catalog:
    def __init__(self, path: Path = DEFAULT_MANIFEST, library: Path | None = DEFAULT_LIBRARY):
        self.path = path
        self.assets = json.loads(path.read_text())["assets"] if path.exists() else []
        self.assets = [
            a
            for a in self.assets
            # ("project": the pieces made in the owner's own Spawn world, docs/interior-assets/spawn.)
            if (path.parent / a["model"]).is_file() and a.get("license") in {"CC0-1.0", "CC-BY-4.0", "project"}
        ]
        if library is not None and library.exists():
            self.assets += [
                a
                for a in json.loads(library.read_text())["assets"]
                if a.get("store") and a.get("license") in {"CC0-1.0", "CC-BY-4.0", "project"}
            ]
        self.by_role: dict[str, list[dict]] = {}
        for a in self.assets:
            self.by_role.setdefault(a.get("role", a.get("kind")), []).append(a)
        for rows in self.by_role.values():
            library_tiers(rows)

    def choose(self, role: str, style: dict, size: tuple[float, float, float], key: str, prefer: str | None = None) -> dict:
        restaurant_seat = style.get("usage") == "restaurant" and role in {
            "dining_chair",
            "dining_table",
            "booth",
            "bar_stool",
        }
        if restaurant_seat:
            key = str(style["seed"]) + ":" + role
        source_role = "dining_chair" if role == "office_chair" else role
        rows = list(self.by_role.get(source_role, ()))
        if style.get("usage") == "restaurant":
            if style["tier"] == "economy" and role in {"dining_chair", "dining_table"}:
                rows = [r for r in rows if "metal" in r["id"].lower()]
            elif role in {"dining_chair", "dining_table"}:
                rows = [r for r in rows if r.get("style", asset_style(r["id"])) == style["style"]]
        if restaurant_seat and role == "dining_table":
            rows = [
                r
                for r in rows
                if "round" not in r["id"].lower()
                and min(r.get("dimensions_m", [1, 1, 1])[::2]) > 0.5
            ]
        if role == "booth" and style.get("booth_design") in {"banquette", "laminate"}:
            # No source model is a fine-dining banquette or a fast-food laminate booth: the
            # parametric one is drawn in that form, the same piece along every wall.
            rows = []
        if role in {"sofa", "bed"}:
            # Do not force an ornate source model into a contemporary palette simply
            # because that role exists. A matching parametric piece is a valid fallback.
            rows = [r for r in rows if r.get("style", asset_style(r["id"])) == style["style"]]
        if not rows:
            return {
                "id": f"procedural:{role}"
                + (":" + style["booth_design"] if role == "booth" and restaurant_seat else ""),
                "design_id": style.get("booth_design") if role == "booth" else None,
                "role": role,
                "procedural": True,
                "license": "project",
                "source": "Kerbside parametric fixture",
                "estimated_cost_usd": round(
                    ROLE_COST.get(role, 300)
                    * {"economy": 0.65, "standard": 1, "premium": 1.9}[style["tier"]]
                ),
            }
        scored = []
        for row in rows:
            bounds = row.get("dimensions_m")
            distortion = 0.0
            if bounds and min(bounds) > 0:
                ratios = [a / b for a, b in zip(size, bounds, strict=True)]
                distortion = max(ratios) / min(ratios) - 1
            match = 0 if row.get("style", asset_style(row["id"])) == style["style"] else 2
            tier = row.get("tier", "standard")
            price = (
                ROLE_COST.get(role, 100) * {"economy": 0.65, "standard": 1, "premium": 1.9}[tier]
            )
            allowance = (
                ROLE_COST.get(role, 100)
                * {"economy": 0.8, "standard": 1.2, "premium": 2}[style["tier"]]
            )
            score = match + min(2, distortion) + max(0, price / allowance - 1)
            score += (seed_for(key + row["id"]) % 1000) / 5000
            if prefer:
                # The hero pass's description against the asset's own (Holodeck's annotation): the
                # more of its words it shares, the nearer (up to a whole point).
                want = {w for w in prefer.lower().replace(",", " ").split() if len(w) > 2}
                have = set(f"{row.get('description', '')} {row.get('category', '')} {row['id']}".lower().replace(",", " ").split())
                score -= min(1.0, len(want & have) / max(1, len(want)) * 1.5)
            scored.append((score, row, price))
        ranked = sorted(scored, key=lambda x: x[0])
        if restaurant_seat:
            plausible = [r for r in ranked if r[0] <= ranked[0][0] + 0.6][:4]
        elif prefer:
            plausible = ranked[:1]
        else:
            # A house draws among the few that fit about as well (seeded by the house and the role,
            # so its chairs match each other and the house next door's need not).
            plausible = [r for r in ranked if r[0] <= ranked[0][0] + SPREAD_SCORE][:SPREAD]
            key = str(style.get("seed", "")) + ":" + role + ":" + key.rsplit(":", 1)[-1] * (role in DECOR)
        _, row, price = plausible[seed_for(key) % len(plausible)]
        return {
            k: row[k]
            for k in (
                "id",
                "model",
                "license",
                "source",
                "attribution",
                "dimensions_m",
                "style",
                "tier",
            )
            if k in row
        } | {"role": role, "estimated_cost_usd": round(price), "procedural": False}
