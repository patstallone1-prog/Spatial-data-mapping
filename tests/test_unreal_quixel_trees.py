"""The Quixel street trees stood in Unreal (tools/unreal/quixel_trees.py, docs/189-megascans-trees.md)."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools/unreal"
SOURCE = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"


def _module(name: str):
    sys.path.insert(0, str(TOOLS))
    spec = importlib.util.spec_from_file_location(name, TOOLS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_only_the_baked_trees_are_taken_up():
    trees = _module("quixel_trees")
    for label in ("Kerbside -7,-3 — foliage_model_round_-13_-5", "Kerbside -7,-3 — tree_model_gnarled_-13_-5", "Kerbside -6,-2 — tree_palm",
                  "Kerbside 0,-2 — foliage_conifer_0_-3"):
        assert trees.OLD.match(label), label
    for label in ("Kerbside -7,-3 — tree_pit_soil_-13_-5", "Kerbside -7,-3 — tree_pit_hard_ground", "Kerbside -7,-3 — furniture_tree_grate_-13_-5",
                  "Kerbside trees -7,-3 at -13,-5"):
        assert not trees.OLD.match(label), label
    assert trees.NEW.match("Kerbside trees -7,-3 at -13,-5").groups() == ("-7", "-3", "-13", "-5")
    streaming = _module("streaming_setup")
    assert streaming.streamed("Kerbside trees -7,-3 at -13,-5"), "a grove comes in with its square"


def test_a_tile_without_its_plan_or_with_untold_trees_stops_the_planting(tmp_path):
    trees = _module("quixel_trees")
    (tmp_path / "trees").mkdir()
    (tmp_path / "trees/tile_-7_-3.json").write_text(json.dumps({"cells": {}, "left": 0}))
    (tmp_path / "trees/tile_-7_-2.json").write_text(json.dumps({"cells": {}, "left": 2}))
    assert list(trees.read_groves([tmp_path], trees.tiles_of("-7:-3"))) == [(-7, -3)]
    for asked in ("-7:-3;-9:-9", "-7:-2"):
        with pytest.raises(ValueError):
            trees.read_groves([tmp_path], trees.tiles_of(asked))


def test_a_tree_stands_where_the_page_has_it():
    trees = _module("quixel_trees")
    assert trees.transform_of([-10.0, 4.0, -20.0, 30.0, 0.8, 1, 1, 1, "a", "b", 1]) == ((-1000.0, -2000.0, 400.0), -30.0, 0.8)


def test_the_grove_and_the_trunk_are_in_the_plugin():
    header, body = (SOURCE / "Public/KerbsideGrove.h").read_text(), (SOURCE / "Private/KerbsideGrove.cpp").read_text()
    assert "NumCustomDataFloats = 3" in body and "WorldPositionOffsetDisableDistance" in body and "AddInstanceComponent(Trees)" in body
    assert "FKerbsideTreeName" in header and "Quixel" in header
    actors = (SOURCE / "Private/KerbsideWorldActors.cpp").read_text()
    trunk = actors[actors.index("UKerbsideWorldLibrary::TrunkCollision"):][:1200]
    assert "SphylElems.Add(Trunk)" in trunk and "CTF_UseSimpleAsComplex" in trunk


def test_the_shapes_never_go_into_the_repository():
    for f in ROOT.glob("tools/unreal/**/*"):
        assert not re.search(r"forms\.(glb|json)$", f.name), f


def test_a_whole_import_plants_the_same_way():
    text = (TOOLS / "setup_world.py").read_text()
    assert "quixel_trees.stand(actors, streaming, tile, path.parent, tile_actors)" in text


def test_the_gutter_strip_is_the_pour_coarser_and_darker():
    ground = _module("ground_setup")
    page = (ROOT / "src/smc/renderer/page/module/21-the-electrical-network-poles-towers.js").read_text()
    # What an export carries is the page's tint made lighter by its daylight (module 02 drawnAlbedo), one share for all three.
    tint = re.search(r"GUTTER_TINT = 0x([0-9a-f]{6});", page)[1]
    lifted = [(c / int(tint[i * 2:i * 2 + 2], 16)) ** 2.2 for i, c in enumerate(ground.COARSE_TINT)]
    assert min(lifted) > 3 and max(lifted) / min(lifted) < 1.02
    canvas = [(c / 255) ** 2.2 for c in (100, 103, 96)]
    pour = [g * c for g, c in zip(ground.POUR_GAIN, canvas, strict=True)]
    strip = [g * (t / 255) ** 2.2 * c for g, t, c in zip(ground.COARSE_GAIN, ground.COARSE_TINT, canvas, strict=True)]
    for a, b in zip(strip, pour, strict=True):
        assert 0.27 < a / b < 0.4
    assert "Finish > 2.5" in ground.GRAIN_HLSL and ground.COARSE_FINISH > 2.5
    source = (TOOLS / "ground_setup.py").read_text()
    assert "scored == COARSE" in source and "return renewed(found, {GRAIN_NOTE: GRAIN_HLSL, PAINT_NOTE: PAINT_HLSL, SQUARES_NOTE: SQUARES_HLSL, GROUND_NOTE: GROUND_HLSL})" in source
