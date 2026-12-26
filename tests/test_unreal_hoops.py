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
    assert len(files) == 3 * len(hoops_sounds.KINDS)
    for path in files:
        with wave.open(str(path)) as f:
            x = np.frombuffer(f.readframes(f.getnframes()), "<i2") / 32768
        assert abs(x[0]) < 0.01 and abs(x[-1]) < 0.01 and 0.05 < np.abs(x).max() <= 1.0, path.name
