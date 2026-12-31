"""The plain parts of tools/unreal/play_setup.py and of the people's clips (docs/167-unreal-systems.md)."""

from __future__ import annotations

import json
import re
from pathlib import Path

import crime_setup
import people_setup
import play_setup
import surfaces_setup

ROOT = Path(__file__).resolve().parents[1]


def test_a_sound_is_imported_under_the_name_the_game_asks_for(tmp_path: Path) -> None:
    for name in ("bag-1", "birds-2"):
        (tmp_path / f"{name}.wav").write_bytes(b"")
    plan = play_setup.sound_plan(json.loads((ROOT / "docs/city/sounds.json").read_text()), tmp_path)
    assert [(p["name"], p["loop"]) for p in plan] == [("bag_1", False), ("birds_2", True)]


def test_the_cook_list_is_written_once_and_all_else_kept() -> None:
    first = play_setup.managed("[A]\nB=1\n", play_setup.cook_block())
    assert play_setup.managed(first, play_setup.cook_block()) == first
    assert first.startswith("[A]\nB=1\n") and first.count("DirectoriesToAlwaysCook") == len(play_setup.COOK)


def test_every_act_the_city_names_is_a_clip_the_people_are_given() -> None:
    built = (ROOT / "tools/unreal/build_crowd_outfits.mjs").read_text()
    acts = set(re.findall(r"(\w+): \"\w+~\d\"", built.split("export const ACTS = {")[1].split("};")[0]))
    assert acts == set(people_setup.ACTS)
    play = (ROOT / "server/live/play.mjs").read_text()
    named = set(re.findall(r': "([A-Z]\w+)"', play.split("const GESTURE = {")[1].split("export function actOf")[0]))
    # (Crime's own captured moves are brought in beside them: crime_setup.py.)
    acts |= set(crime_setup.MOVES) | set(crime_setup.LOOKS)
    assert named and named <= acts, named - acts


def test_a_clip_is_known_by_its_whole_name() -> None:
    assert people_setup.clip_of("male_police_01_CuffedWalk") == "CuffedWalk"
    assert people_setup.clip_of("Walk") == "Walk" and people_setup.clip_of("male_01_Sit") == "Sit"
    assert people_setup.clip_of("Swim") is None


def test_a_poster_is_lit_after_dark_and_a_lamp_post_is_not() -> None:
    assert surfaces_setup.lit_face("furniture:shelter_ad|x") == surfaces_setup.lit_face("furniture_shelter_ad") == 0.6
    assert surfaces_setup.lit_face("furniture:billboard") == 0.45
    assert surfaces_setup.lit_face("furniture:shelter") == surfaces_setup.lit_face("furniture:post") == 0.0


def test_a_mended_courthouse_is_taken_in_again():
    # (A part that was there was never looked at again: the courthouse in the game was the first one ever made.)
    told = {"parts": [{"name": "court_00", "sha": "aa", "lit": False}, {"name": "court_01", "sha": "bb", "lit": True, "lamp": True}], "swing": [{"name": "court_gate", "sha": "cc"}]}
    plan = play_setup.court_plan(told)
    assert [p["asset"] for p in plan] == ["SM_Hall_00", "SM_Hall_01", "SM_Hall_gate"]
    assert [p["file"] for p in plan] == ["court_00.glb", "court_01.glb", "court_gate.glb"]
    told["parts"][0]["sha"] = "ab"
    again = play_setup.court_plan(told)
    assert again[0]["tag"] != plan[0]["tag"] and again[1:] == plan[1:]
