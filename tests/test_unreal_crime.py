"""Crime's models and holes in Unreal (tools/unreal/crime_setup.py), the parts that need no editor."""

import json

import crime_setup


def test_every_model_is_there_with_its_licence():
    files = crime_setup.model_files()
    names = [n for f in files for n in crime_setup.pieces_in(f)]
    assert len(names) == len(set(names))
    assert {"plank_0", "plank_3", "pistol", "brick", "crowbar", "glass_home_00", "glass_shop_00", "glass_dice_00"} <= set(names)
    licences = json.loads((crime_setup.MODELS / "LICENCES.json").read_text())["files"]
    assert {f.relative_to(crime_setup.MODELS).as_posix() for f in files} | {"moves/pistol.glb"} == set(licences)


def test_a_piece_is_known_by_its_own_name():
    known = {"plank_1", "plank_10", "brick"}
    assert crime_setup.piece_name("Plank_10", known) == "plank_10"
    assert crime_setup.piece_name("SM_plank_1", known) == "plank_1"
    assert crime_setup.piece_name("brickwork", known) is None


def test_the_glass_reads_every_hole():
    code = crime_setup.hole_hlsl()
    assert all(f"H{i}A" in code and f"H{i}B" in code for i in range(crime_setup.HOLE_COUNT))
    header = (crime_setup.ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideGlass.h").read_text()
    assert f"HolesMost = {crime_setup.HOLE_COUNT};" in header
