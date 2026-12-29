"""Basketball's way into Unreal (tools/unreal/hoops_setup.py, docs/181-unreal-basketball.md): its plain parts."""

from __future__ import annotations

import json
import re
import wave
from pathlib import Path

import hoops_setup
import material_flags
import people_setup
import play_setup
import pytest

ROOT = Path(__file__).resolve().parents[1]
BOOK = json.loads((ROOT / "tools/people/hoops.json").read_text())
PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"


def shoes() -> dict:
    pytest.importorskip("scipy")
    import sys
    sys.path.insert(0, str(ROOT / "tools/people"))
    import hoops_shoes
    return hoops_shoes.WAYS


def test_everybody_dressed_to_play_has_shoes_of_a_design_there_is() -> None:
    designs = shoes()
    assert len(designs) == 8 and all(len(w) >= 4 and all(len(c) == 4 for c in w) for w in designs.values())
    worn = [o["shoes"][0] for o in BOOK["outfits"] if o.get("shoes")]
    assert len(worn) == 14 and set(worn) == set(designs), "every design is on somebody"


def test_the_players_are_written_once_and_all_else_kept() -> None:
    names = {o["name"] for o in BOOK["outfits"]}
    players = hoops_setup.players_of(BOOK, shoes(), names)
    assert len(players) == 14 and sum(p["new"] for p in players) == 6
    # (Mostly young men, as the courts are: hoops/crowd.mjs.)
    assert sum(p["female"] for p in players) == 4 and next(p for p in players if p["name"] == "hoops_06_hoops")["female"]
    block = hoops_setup.config_block(players, {p["name"]: f"/Game/X/{p['name']}.{p['name']}" for p in players[:3]})
    text = hoops_setup.managed("[A]\nB=1\n", block)
    assert hoops_setup.managed(text, block) == text and text.startswith("[A]\nB=1\n") and text.count("+Players=(") == 3
    assert "First=(R=" in text and text.count("(") == text.count(")")


def test_the_materials_are_marked_for_what_they_are_drawn_on() -> None:
    at = lambda name: material_flags.usages_for(f"{hoops_setup.FOLDER}/{name}")  # noqa: E731
    assert at("M_HoopsShoe") == ("skeletal_mesh",) and at("M_HoopsCord") == at("M_HoopsAim") == ("instanced_static_meshes",)
    assert at("M_HoopsRing") == () and "nanite" in at("M_HoopsCourt")
    assert hoops_setup.FOLDER in play_setup.COOK


def test_what_the_game_asks_for_by_name_is_what_is_made() -> None:
    code = (PLUGIN / "Private/KerbsideHoops.cpp").read_text()
    made = (ROOT / "tools/unreal/hoops_setup.py").read_text()
    for name in set(re.findall(r'TEXT\("((?:M|SM)_\w+)"\)', code)):
        assert f'"{name}"' in made, name
    # The shoes' colours are where the shader reads them, after the clothes', the hair's and the skin's.
    assert "Set(20, S.First); Set(24, S.Second); Set(28, S.Third); Set(32, S.Sole)" in code
    assert hoops_setup.DYE_SHOE == (20, 24, 28, 32) and people_setup.DYE_SKIN + 4 == 20
    kinds = re.search(r"const KINDS = (\[.*?\]);", (ROOT / "server/live/hoops-host.mjs").read_text())[1]
    told = re.findall(r'TEXT\("(\w+)"\)', code.split("Kinds[] = {")[1].split("}")[0])
    assert json.loads(kinds)[: len(told)] == told


def test_a_courts_sounds_are_made_quiet_at_both_ends(tmp_path: Path) -> None:
    pytest.importorskip("numpy")
    import hoops_sounds
    import numpy as np
    hoops_sounds.main(tmp_path)
    files = sorted(tmp_path.glob("*.wav"))
    assert {p.stem for p in files} == {f"hoops_{k}_{n}" for k in [*hoops_sounds.KINDS, *hoops_sounds.CLIPS] for n in (1, 2, 3)}
    for path in files:
        with wave.open(str(path)) as f:
            x = np.frombuffer(f.readframes(f.getnframes()), "<i2") / 32768
        assert abs(x[0]) < 0.01 and abs(x[-1]) < 0.01 and 0.05 < np.abs(x).max() <= 1.0, path.name


def test_an_old_basket_is_cleared_and_the_court_under_it_left() -> None:
    import hoops_old_baskets as old
    (left, right) = old.baskets([{"x": 1000.0, "y": 500.0, "yaw": 30.0, "l": 2400.0, "ends": [-1, 1]}])
    import math
    along = (math.cos(math.radians(30)), math.sin(math.radians(30)))
    assert math.isclose(right["post"][0], 1000 + along[0] * 1245) and math.isclose(left["board"][1], 500 - along[1] * 1080)

    def holds(box, p):
        (m, h, turn) = box
        c, s, dx, dy = math.cos(math.radians(-turn)), math.sin(math.radians(-turn)), p[0] - m[0], p[1] - m[1]
        return abs(c * dx - s * dy) <= h[0] and abs(s * dx + c * dy) <= h[1] and abs(p[2] - m[2]) <= h[2]
    # Its post known among a tile's cylinders, whatever else is there.
    ring = lambda x, y: [(x + 8 * math.cos(a), y + 8 * math.sin(a), z) for a in range(6) for z in (20.0, 370.0)]  # noqa: E731
    solids = [ring(1000, 500), ring(right["post"][0] + 3, right["post"][1] - 2), ring(4000, 0)]
    assert old.posts([p for r in solids for p in r], [len(r) for r in solids], [left, right]) == [(right, 20.0)]
    assert all(n.startswith(old.NAMES) for n in ("ground_cylinder_ab", "ground_torus", "ground_box", "detail_-17_-6"))
    found = old.boxes(right, 20.0)
    at = lambda d, side, z: (1000 + along[0] * d - along[1] * side, 500 + along[1] * d + along[0] * side, 20 + z)  # noqa: E731
    for p in (at(1245, 0, 0), at(1245, 8, 350), at(1083, 90, 387), at(1083, -90, 282), at(1040 - 24, 0, 305), at(1245, 5, 340)):
        assert any(holds(b, p) for b in found), p
    # Its lines, the ground a step from the post, and a fence 60 cm behind it.
    for p in (at(1200, 0, 1), at(1220, 0, 0), at(1310, 0, 300)):
        assert not any(holds(b, p) for b in found), p
