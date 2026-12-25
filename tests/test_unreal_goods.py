"""What a shop sells and what is worn, brought into Unreal (tools/unreal/goods_setup.py): the plain parts."""
import json

import goods_setup
import play_setup


def test_every_model_goes_where_the_plugin_looks(tmp_path):
    for name in ("goods/k-milk.glb", "bags/leather.glb", "garments/hung/sweater.glb"):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_bytes(b"")
    made = {f"{e['folder']}/{e['name']}": e["physics"] for e in goods_setup.plan(tmp_path)}
    assert made == {"/Game/KerbsideRuntime/Goods/k_milk": False, "/Game/KerbsideRuntime/Bags/leather": True, "/Game/KerbsideRuntime/Garments/Hung/sweater": False}


def test_a_packaged_game_is_given_the_shops():
    assert set(goods_setup.COOK) <= set(play_setup.COOK)


def test_the_garments_have_what_covers_a_bare_half():
    pieces = json.loads((goods_setup.ROOT / "tools/people/garments.json").read_text())["pieces"]
    assert {"plain_shirt", "plain_shorts"} <= set(pieces) == goods_setup.SHARED
    assert {p["place"] for p in pieces.values()} == {"top", "bottom", "dress", "shoes"}
