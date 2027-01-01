"""What the kitchen's import brings in (tools/unreal/kitchen_setup.py)."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
import kitchen_setup  # noqa: E402
import play_setup  # noqa: E402


def test_every_model_is_there_and_is_cooked(tmp_path):
    assert len(set(kitchen_setup.MODELS)) == len(kitchen_setup.MODELS) > 30
    for name in kitchen_setup.MODELS:
        assert kitchen_setup.model_file(name, tmp_path).read_bytes()[:4] == b"glTF", name
    assert kitchen_setup.FOLDER in play_setup.COOK
