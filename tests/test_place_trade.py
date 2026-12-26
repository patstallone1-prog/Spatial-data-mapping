"""A place's trade comes from whole words of its category (docs/175-store-check.md)."""

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_sf_corridor_3d_trades", ROOT / "scripts" / "build_sf_corridor_3d.py")
corridor = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = corridor
spec.loader.exec_module(corridor)


@pytest.mark.parametrize(("category", "trade"), [
    ("barber", "salon"), ("barre_class", "shop"), ("salad_bar", "restaurant"), ("wine_bar", "bar"), ("bar", "bar"),
    ("steakhouse", "restaurant"), ("bagel_shop", "bakery"), ("furniture_store", "home"), ("electronics_store", "electronics"),
    ("shipping_center", "print_ship"), ("coworking_space", "shop"), ("marketing_agency", None), ("fire_station", None),
    ("campus_building", None), ("performing_arts_venue", None), ("veterinarian", "pharmacy"), ("dry_cleaning", "laundry"),
    ("delicatessen", "grocery"), ("pizza_restaurant", "pizza"), ("coffee_shop", "cafe"), ("hardware_store", "hardware"),
])
def test_whole_words_decide(category: str, trade: str | None) -> None:
    assert corridor.place_trade(category) == trade
