"""A city's models given what they wear, and the game's own list of files (MEMORY-PLAN.md)."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import install_runtime  # noqa: E402
import launch_macos  # noqa: E402
import settle_looks  # noqa: E402
import streaming_setup  # noqa: E402


@pytest.mark.parametrize(("label", "square"), [
    ("Kerbside -8,-3 — building_12", (-8, -3)), ("Kerbside -8,-3 — doors", (-8, -3)),
    ("Kerbside rooms -7,-2 — rooms_4", (-7, -2)), ("Kerbside edge wear 1,0 - strip", (1, 0)),
    ("Kerbside street lines -8,-3", (-8, -3)),
    ("Kerbside grass -8,-3", None), ("Kerbside trees -8,-3", None), ("Kerbside bay", None), ("Kerbside water zone", None)])
def test_only_a_squares_own_models_are_touched(label, square):
    assert settle_looks.square_of(label) == square


def test_a_square_is_not_taken_for_a_longer_number():
    assert settle_looks.square_of("Kerbside -1,-30 — x") not in settle_looks.tiles_asked("-1:-3;-8:-3")


def test_a_model_is_given_only_what_it_wears_everywhere():
    assert settle_looks.agreed([["a", "b", None]]) == ["a", "b", None]
    assert settle_looks.agreed([["a", "b"], ["a", "c"]]) == ["a", None]
    assert settle_looks.agreed([["a"], ["a", "b"]]) == [] and settle_looks.agreed([]) == []


def test_a_file_is_kept_once_as_it_first_was(tmp_path):
    content, kept = tmp_path / "Content", tmp_path / "kept"
    file = settle_looks.file_of("/Game/KerbsideRuntime/Tiles/a", content)
    file.parent.mkdir(parents=True)
    file.write_bytes(b"first")
    assert settle_looks.keep(file, content, kept) == 5
    file.write_bytes(b"second")
    assert settle_looks.keep(file, content, kept) == 0
    assert (kept / "KerbsideRuntime/Tiles/a.uasset").read_bytes() == b"first"
    with pytest.raises(ValueError):
        settle_looks.file_of("/Engine/x", content)


def test_the_game_alone_reads_no_list_of_every_file(tmp_path):
    project = tmp_path / "Kerbside.uproject"
    assert launch_macos.play_arguments(project) == [], "a project without the settings is started as before"
    for name, block in install_runtime.PLAY_CONFIG.items():
        file = tmp_path / "Config/Custom" / install_runtime.PLAY / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(block)
    assert launch_macos.play_arguments(project) == ["-CustomConfig=KerbsidePlay"]
    assert "EditorGameScansAR=False" in install_runtime.PLAY_CONFIG["DefaultEngine.ini"]
    assert "!PrimaryAssetTypesToScan=ClearArray" in install_runtime.PLAY_CONFIG["DefaultGame.ini"], "or the asset manager reads all of /Game"
    assert "EditorGameScansAR" not in install_runtime.ENGINE_CONFIG, "an editor script finds the tiles by that list"
    for script in (ROOT / "tools/unreal").glob("*.py"):
        assert "CustomConfig=" not in script.read_text() or script.name in {"launch_macos.py", "install_runtime.py"}, script.name


def test_rooms_are_there_before_they_are_drawn():
    drawn = float(next(line.split("=")[1] for line in (ROOT / "tools/unreal/setup_world.py").read_text().splitlines() if line.startswith("ROOMS_DRAWN_CM")))
    assert drawn < streaming_setup.ROOMS_NEAR_CM < streaming_setup.NEAR_CM
    assert streaming_setup.CELL_CM % streaming_setup.ROOMS_CELL_CM == 0
