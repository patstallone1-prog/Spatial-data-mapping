"""The work button's things for Unreal (tools/unreal/work_setup.py, bvh.py, work_moves.py), the parts that need no editor."""

import json
import re

import bvh
import numpy as np
import play_setup
import work_setup


def test_every_model_and_the_moves_have_their_licence():
    import crime_setup

    files = {p.relative_to(work_setup.MODELS).as_posix() for p in work_setup.MODELS.rglob("*.glb")}
    assert files == set(json.loads((work_setup.MODELS / "LICENCES.json").read_text())["files"])
    assert {n for p in work_setup.MODELS.glob("*.glb") for n in crime_setup.pieces_in(p)} == {"watering_can", "hose_coil", "fishing_rod", "litter_can", "litter_bottle", "litter_pack", "push_broom"}


def test_the_moves_are_the_ones_made_for_the_people():
    text = (work_setup.ROOT / "tools/unreal/crime_models.mjs").read_text()
    page = re.findall(r"(\w+): \"", re.search(r"WORK_PAGE = \{(.*?)\}", text).group(1))
    cmu = re.findall(r"\"(\w+)\"", re.search(r"WORK_CMU = .*?\[(.*?)\]", text).group(1))
    assert set(page) | set(cmu) == set(work_setup.MOVES)
    raw = (work_setup.MODELS / "moves/work.glb").read_bytes()
    clips = json.loads(raw[20:20 + int.from_bytes(raw[12:16], "little")])["animations"]
    assert {c["name"] for c in clips} == set(cmu)


def test_a_packaged_game_is_given_them():
    assert any(work_setup.FOLDER.startswith(f) for f in play_setup.COOK)


def test_a_bvh_is_read_as_it_was_captured(tmp_path):
    (tmp_path / "a.bvh").write_text(
        "HIERARCHY\nROOT Hips\n{\n OFFSET 0 0 0\n CHANNELS 6 Xposition Yposition Zposition Zrotation Yrotation Xrotation\n JOINT Arm\n {\n  OFFSET 0 2 0\n  CHANNELS 3 Zrotation Yrotation Xrotation\n"
        "  End Site\n  {\n   OFFSET 0 1 0\n  }\n }\n}\nMOTION\nFrames: 2\nFrame Time: 0.008333\n0 0 0 0 0 0 0 0 0\n1 0 0 90 0 0 0 0 0\n")
    take = bvh.read(tmp_path / "a.bvh")
    assert take["names"][:2] == ["Hips", "Arm"]
    assert np.allclose(take["at"][0, 1], [0, 2, 0])
    assert np.allclose(take["at"][1, 1], [-1, 0, 0], atol=1e-6)


def test_the_work_folder_is_what_comes_in(monkeypatch):
    """crime_setup's importer, given the work's folder, reads that folder (it once brought in the break-in's glass)."""
    import crime_setup
    import work_setup

    monkeypatch.setattr(crime_setup, "MODELS", work_setup.MODELS)
    names = {p.stem for p in crime_setup.model_files()}
    assert {"push_broom", "litter_can", "litter_bottle", "litter_pack"} <= names
    assert not any(n.startswith("glass_") for n in names)


def test_unreal_can_read_every_model():
    """The editor's importer knows no packed pictures or meshes: a broom with one WebP picture in it never came in."""
    for path in sorted(work_setup.MODELS.glob("*.glb")):
        raw = path.read_bytes()
        doc = json.loads(raw[20:20 + int.from_bytes(raw[12:16], "little")])
        assert not doc.get("extensionsRequired"), f"{path.name}: {doc['extensionsRequired']}"
        assert {i["mimeType"] for i in doc.get("images", [])} <= {"image/jpeg", "image/png"}, path.name


def test_every_model_the_acts_ask_for_is_brought_in():
    """What the sidecar names (play-work.mjs) is a thing the shops sell, a Work model, or one of the city's own goods."""
    text = (work_setup.ROOT / "server/live/play-work.mjs").read_text()
    ours = {p.stem for p in work_setup.MODELS.glob("*.glb")}
    named = set(re.findall(r'"((?:litter|imp|k_food|ph|push)_\w+)"', text))
    assert "push_broom" in named and "push_broom" in ours
    objects = json.loads((work_setup.ROOT / "docs/city/objects.json").read_text())
    goods = {a.replace("-", "_") for a in objects["assets"]}
    assert not {n for n in named if n not in ours and n not in goods}


def test_nothing_else_is_offered_while_an_act_is_under_way():
    """"Space: climb through" was drawn over the bar of the boarding up: whatever writes a prompt by you asks first."""
    source = work_setup.ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private"
    for name, words in (("KerbsideGlass", 'TEXT("Space: climb through")'), ("KerbsideArms", 'TEXT("R: %s")'), ("KerbsideShopFloor", "Hud->DrawText(P.Name")):
        text = (source / f"{name}.cpp").read_text()
        drawn = text[text.index("::DrawOn("):]
        assert "UKerbsideWork::UnderWay(GetWorld())" in drawn[:drawn.index(words)], name
    assert "if (UKerbsideWork::UnderWay(GetWorld())) Said.Reset();" in (source / "KerbsideDoors.cpp").read_text()
