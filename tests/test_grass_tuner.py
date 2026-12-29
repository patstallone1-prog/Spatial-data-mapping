"""The grass editor's sliders are the game's own numbers (docs/grass-strands.mjs GRASS_LOOK), and only looks."""

import importlib.util
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _serve():
    spec = importlib.util.spec_from_file_location("grass_tuner_serve", ROOT / "tools/dev/grass_tuner/serve.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_a_slider_for_every_number_and_the_games_own_setting_inside_its_ends():
    serve = _serve()
    game = serve.game()
    assert set(game) == set(serve.KEYS)
    for key, _group, _label, _low, _high, least, most, _step in serve.SLIDERS:
        assert least < game[key] < most, key


def test_only_sliders_inside_their_ends_are_kept():
    serve = _serve()
    assert serve.cleaned({"bright": 99, "long": 1.5, "where": 3}) == {"bright": 1.8, "long": 1.5}


def test_the_page_takes_the_games_own_grass_and_no_copy_of_it():
    page = (ROOT / "tools/dev/grass_tuner/page.html").read_text()
    assert 'from "/grass-strands.mjs"' in page and "live: uniforms" in page and "fesNoise" not in page


def test_the_look_is_in_the_shader_as_numbers_and_in_the_editor_as_uniforms():
    code = """import { FESCUE, THATCH, STRAND, GRASS_LOOK, lookIn, lookColour, fescueHlsl } from "./docs/grass-strands.mjs";
const all = FESCUE + THATCH + STRAND, baked = lookIn(all, { ...GRASS_LOOK, long: 1.5 }), live = lookIn(all, GRASS_LOOK, true);
const PLAIN = { ...GRASS_LOOK, bright: 1, sat: 1, warm: 0, green: 0 };
console.log(JSON.stringify({ left: /@/.test(baked + live + Object.values(fescueHlsl()).join("")), long: baked.includes("(1.50000)"),
  used: Object.keys(GRASS_LOOK).filter((k) => !live.includes("fesLook_" + k)), same: lookColour([0.07, 0.119, 0.034], PLAIN), dark: lookColour([0.2, 0.2, 0.2], { ...PLAIN, bright: 0.5 }) }));"""
    said = json.loads(subprocess.run(["node", "--input-type=module", "-e", code], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    assert not said["left"] and said["long"] and said["used"] == []
    assert [round(v, 6) for v in said["same"]] == [0.07, 0.119, 0.034] and [round(v, 6) for v in said["dark"]] == [0.1] * 3


def test_flat_lawns_follow_the_strands_and_the_ones_painted_before_are_known():
    """A lawn's own picture is painted with the look (module 16); one an earlier export brought to Unreal is given it there."""
    page = (ROOT / "src/smc/renderer/page/module/16-the-rest-of-the-roadway.js").read_text()
    assert "grassLibrary.lookColour(" in page.split("function grassTexture(")[1].split("\nfunction ")[0]
    share = json.loads((ROOT / "tools/unreal/grass_shape.json").read_text())["lawn_share"]
    ground = (ROOT / "tools/unreal/ground_setup.py").read_text()
    assert len(share) == 3 and all(0 < s < 2 for s in share) and 'LAWN_GAIN[painted_before(picture.get_name())] if kind == "lawn"' in ground
    assert "TILE_LAWN.setRGB(...grassLibrary.lookColour(" in (ROOT / "src/smc/renderer/page/module/04-the-bay-s-bridges-built.js").read_text()
    assert len(re.findall(r'"[0-9a-f]{16}"', ground.split("LAWN_BEFORE = ")[1].split("))")[0])) == 24
