"""A menu for every kind of food shop, and how each thing is served: written into docs/city/rules.json.

    python3 tools/build_menus.py && python3 tools/build_kitchen_rules.py

What it writes (line by line, the rest of the file left as it is):

- ``stores.kinds[<kind>].items`` for each food kind (MENUS below): a café sells coffee, tea,
  pastries and sandwiches; a Greek or Middle Eastern place gyros, kebabs and a Greek salad; a
  seafood house cioppino and crab; and so on for every cuisine the Marina's real venues are told
  apart by (rules.json ``stores.tenants``). The generic "restaurant" kind is a Californian
  bistro's menu, and it is only a place's menu where no other food kind is (core.mjs storesAt:
  ``fallback``): a taqueria is not also a bistro.
- the dishes that are new (NEW below) as items, each with its price, weight, what it does to the
  bars, and its recipe in tools/build_kitchen_rules.py (so the kitchen can cook it and the dish
  models can draw it: tests/city_menus.test.mjs);
- on every food or drink item, ``serve`` and ``vessel`` (the contract in the overhaul's BRIEF):
  ``serve`` "table" (a meal set on its vessel at the nearest table), "hand" (handed over to hold:
  a coffee, a cone, a wrap) or "pack" (sealed or portable: to the bag), and ``vessel`` "plate",
  "bowl", "cup" or null (a basket, a board, a steamer, a wrap or a bag). Soups and salads come in
  the bowl.

Prices are San Francisco's (Marina and Cow Hollow menus, 2025-26, approx.): a counter's dishes
$5-17, a casual room's $14-28, a dining room's $28-48, so restaurant-room.mjs ``restaurantService``
puts each kind in its tier from its own menu.
"""

from __future__ import annotations

import json
from pathlib import Path

RULES = Path(__file__).resolve().parents[1] / "docs" / "city" / "rules.json"

MENUS = {
    "cafe": ["coffee", "cappuccino", "latte", "tea", "juice", "smoothie", "pastry", "bagel", "avocado_toast", "sandwich", "water"],
    "bakery": ["bread", "pastry", "donut", "bagel", "cake", "coffee", "cappuccino", "sandwich"],
    "restaurant": ["grilled_salmon", "roast_chicken", "steak_frites", "burger_fries", "pasta_dish", "meal", "salad", "soup", "dessert", "glass_of_wine", "beer", "soda", "water"],
    "american": ["burger_fries", "wings", "fries", "roast_chicken", "steak_frites", "cobb_salad", "milkshake", "soda", "beer"],
    "diner": ["breakfast_plate", "pancakes", "omelette", "burger_fries", "sandwich", "soup", "coffee", "milkshake", "juice"],
    "mexican": ["burrito", "tacos", "quesadilla", "pozole", "soda", "beer", "water"],
    "japanese": ["ramen", "sushi_set", "teriyaki", "miso_soup", "tea", "beer"],
    "chinese": ["dumplings", "fried_rice", "chow_mein", "kung_pao", "hot_sour_soup", "tea"],
    "thai": ["pad_thai", "green_curry", "tom_yum", "fried_rice", "iced_tea", "beer"],
    "vietnamese": ["pho", "banh_mi", "chicken_salad_vn", "fried_rice", "coffee", "iced_tea"],
    "indian": ["tikka_masala", "lamb_curry", "naan", "lassi", "beer", "water"],
    "korean": ["bibimbap", "korean_bbq", "kimchi_stew", "dumplings", "beer"],
    "italian": ["pasta_dish", "risotto", "pizza", "minestrone", "caprese", "salad", "dessert", "glass_of_wine"],
    "mediterranean": ["gyro", "shawarma", "falafel", "kebab_plate", "greek_salad", "soda", "water"],
    "seafood": ["oysters", "cioppino", "clam_chowder", "fish_and_chips", "crab", "glass_of_wine", "beer"],
    "pizza": ["pizza_slice", "pizza", "salad", "wings", "soda", "beer"],
    "ice_cream": ["ice_cream", "milkshake", "dessert", "water"],
    "deli": ["sandwich", "turkey_club", "soup", "salad", "chips", "deli_coffee", "soda", "water"],
    "bar": ["beer", "cocktail", "glass_of_wine", "bar_snacks", "fries", "soda", "water"],
}

# The new dishes: name, price, kg, bars (stamina, health), material, hold, length (m).
def dish(name, price, kg, stamina, health, material, hold, length):
    use = {"stamina": stamina, **({"health": health} if health else {})}
    return {"name": name, "price": price, "kg": kg, "kind": "prepared_food", "use": use, "material_of": material, "hold": hold, "length_m": length}

NEW = {
    "cappuccino": dish("Cappuccino", 5.5, 0.25, 8, 0, "liquid", "hand", 0.1),
    "avocado_toast": dish("Avocado toast", 15, 0.3, 18, 2, "food", "hand", 0.2),
    "grilled_salmon": dish("Grilled salmon", 36, 0.6, 38, 3, "food", "two_hands", 0.3),
    "cobb_salad": dish("Cobb salad", 21, 0.55, 28, 2, "food", "hand", 0.16),
    "omelette": dish("Omelette and toast", 17, 0.45, 30, 0, "food", "two_hands", 0.3),
    "pozole": dish("Pozole", 16, 0.7, 26, 1, "liquid", "two_hands", 0.16),
    "miso_soup": dish("Miso soup", 6, 0.3, 6, 1, "liquid", "hand", 0.16),
    "hot_sour_soup": dish("Hot and sour soup", 10, 0.5, 14, 0, "liquid", "hand", 0.16),
    "tom_yum": dish("Tom yum soup", 18, 0.6, 16, 1, "liquid", "two_hands", 0.16),
    "chicken_salad_vn": dish("Vietnamese chicken salad", 16, 0.45, 22, 2, "food", "hand", 0.16),
    "lamb_curry": dish("Lamb curry and rice", 24, 0.65, 36, 0, "food", "two_hands", 0.25),
    "lassi": dish("Sweet lassi", 6, 0.35, 8, 0, "liquid", "hand", 0.19),
    "kimchi_stew": dish("Kimchi stew", 19, 0.7, 30, 1, "liquid", "two_hands", 0.16),
    "minestrone": dish("Minestrone", 13, 0.55, 18, 2, "liquid", "hand", 0.16),
    "caprese": dish("Caprese salad", 16, 0.35, 14, 1, "food", "hand", 0.27),
    "gyro": dish("Lamb gyro", 17, 0.45, 30, 0, "food", "hand", 0.25),
    "kebab_plate": dish("Lamb kebab plate", 22, 0.6, 36, 0, "food", "two_hands", 0.3),
    "greek_salad": dish("Greek salad", 15, 0.4, 16, 2, "food", "hand", 0.16),
    "cioppino": dish("Cioppino", 42, 0.9, 40, 2, "liquid", "two_hands", 0.25),
    "turkey_club": dish("Turkey club", 16, 0.4, 28, 0, "food", "hand", 0.2),
}

# How each dish or drink on a menu is served: (serve, vessel). Drawn as dish-models.mjs dishForm
# draws it (tests/city_menus.test.mjs holds the two together).
T, H, P = "table", "hand", "pack"
SERVED = {
    # drinks made to order: handed over in their cup or glass
    **{k: (H, "cup") for k in ["coffee", "cappuccino", "latte", "tea", "juice", "smoothie", "milkshake", "beer", "glass_of_wine", "cocktail", "lassi", "deli_coffee"]},
    # sold sealed: a can, a bottle
    **{k: (P, None) for k in ["soda", "water", "iced_tea", "chips", "bread", "cake"]},
    # held to eat
    **{k: (H, None) for k in ["burrito", "shawarma", "falafel", "gyro", "donut"]},
    **{k: (H, "plate") for k in ["pizza_slice", "pastry", "bagel", "banh_mi"]},
    "ice_cream": (H, "bowl"),
    # meals at a table, on a plate
    **{k: (T, "plate") for k in ["burger_fries", "roast_chicken", "steak_frites", "pasta_dish", "meal", "breakfast_plate", "pancakes", "omelette", "sandwich", "turkey_club",
                                 "avocado_toast", "grilled_salmon", "tacos", "quesadilla", "teriyaki", "fried_rice", "chow_mein", "kung_pao", "pad_thai", "korean_bbq",
                                 "kebab_plate", "caprese", "oysters", "crab", "bar_snacks"]},
    # soups, salads, curries and rice bowls: in the bowl
    **{k: (T, "bowl") for k in ["salad", "soup", "cobb_salad", "greek_salad", "chicken_salad_vn", "pozole", "miso_soup", "hot_sour_soup", "tom_yum", "kimchi_stew",
                                "minestrone", "cioppino", "clam_chowder", "ramen", "pho", "green_curry", "tikka_masala", "lamb_curry", "bibimbap", "risotto", "dessert"]},
    # at the table in what it comes in: a basket, a board, a steamer
    **{k: (T, None) for k in ["fries", "wings", "fish_and_chips", "sushi_set", "dumplings", "pizza", "naan"]},
}


def is_food(it: dict) -> bool:
    """Food or drink: what a shop sells to eat or drink, cooked or not."""
    if not isinstance(it, dict) or it.get("service"):
        return False
    return it.get("kind") in ("prepared_food", "groceries") or it.get("material_of") in ("food", "liquid") or (it.get("use") or {}).get("stamina", 0) > 0


def main() -> None:
    lines = RULES.read_text().split("\n")
    R = json.loads("\n".join(lines))
    items, kinds = R["items"], R["stores"]["kinds"]
    # The items block: one item per line, from '  "items": {' to its closing '  },'.
    start = next(i for i, x in enumerate(lines) if x.startswith('  "items": {'))
    end = next(i for i in range(start + 1, len(lines)) if lines[i].startswith("  }"))
    # New dishes, after the last item.
    missing = [k for k in NEW if k not in items]
    if missing:
        last = end - 1
        if not lines[last].rstrip().endswith(","):
            lines[last] = lines[last].rstrip() + ","
        add = [f"    {json.dumps(k)}: {json.dumps(NEW[k], ensure_ascii=False)}," for k in missing]
        add[-1] = add[-1].rstrip(",")
        lines[last + 1:last + 1] = add
        end += len(add)
        for k in missing:
            items[k] = NEW[k]
    # serve and vessel on every food or drink item.
    for i in range(start + 1, end):
        line = lines[i]
        if not line.startswith('    "'):
            continue
        # (Keys are padded to line the values up: the padding is kept.)
        dec = json.JSONDecoder()
        k, at = dec.raw_decode(line, 4)
        at = line.index(":", at) + 1
        at += len(line[at:]) - len(line[at:].lstrip())
        key = line[4:at].rstrip()[:-1]
        pad = line[4 + len(key):at]
        it, after = dec.raw_decode(line, at)
        comma = line[after:].strip() == ","
        if k in NEW:
            it.update(NEW[k])
        if not is_food(it) and k not in SERVED:
            continue
        serve, vessel = SERVED.get(k, (P, None))
        it["serve"], it["vessel"] = serve, vessel
        lines[i] = f"    {key}{pad}{json.dumps(it, ensure_ascii=False)}{',' if comma else ''}"
    # Each food kind's menu; the generic restaurant only where no other food kind is.
    for kind, menu in MENUS.items():
        i = next(j for j, x in enumerate(lines) if x.startswith(f'      "{kind}": {{"name"'))
        body = lines[i].strip()
        comma = body.endswith(",")
        spec = json.loads(body.split(": ", 1)[1].rstrip(","))
        spec["items"] = menu
        if kind == "restaurant":
            spec["fallback"] = True
        lines[i] = f'      "{kind}": {json.dumps(spec, ensure_ascii=False)}{"," if comma else ""}'
    out = "\n".join(lines)
    R = json.loads(out)
    for kind, menu in MENUS.items():
        for d in menu:
            assert d in R["items"], f"{kind}: {d} is not an item"
            assert d in SERVED, f"{kind}: {d} has no serve"
    RULES.write_text(out)
    food = [k for k, v in R["items"].items() if is_food(v)]
    print(f"menus for {len(MENUS)} kinds; {len(missing)} new dishes; serve and vessel on {len(food)} food and drink items")


if __name__ == "__main__":
    main()
