"""The floors kept for exports that build no rooms (tools/unreal/house_floors.py)."""
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("house_floors", ROOT / "tools/unreal/house_floors.py")
house_floors = importlib.util.module_from_spec(spec)
spec.loader.exec_module(house_floors)


def export(folder, rooms):
    (folder / "doors").mkdir(parents=True)
    (folder / "doors/tile_0_0.json").write_text(json.dumps({"rooms": {k: {"floor": v, "lights": []} for k, v in rooms.items()}}))
    return folder


def test_later_exports_win_and_a_folder_without_doors_is_an_error(tmp_path):
    a, b = export(tmp_path / "a", {"1": 2.0, "2": 3.1234}), export(tmp_path / "b", {"1": 2.5})
    assert house_floors.floors([a, b]) == {"1": 2.5, "2": 3.123}
    with pytest.raises(SystemExit):
        house_floors.floors([tmp_path])


def test_the_kept_floors_are_read_by_ground_exports():
    kept = json.loads((ROOT / "tools/unreal/house-floors.json").read_text())["floors"]
    assert len(kept) > 2000 and all(-20 < v < 200 for v in kept.values())
    assert "house-floors.json" in (ROOT / "tools/unreal/export_tiles.mjs").read_text()
