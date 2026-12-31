import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
from one_tile import one  # noqa: E402


def test_a_square_alone_has_its_own_line_and_edges_and_the_patch_stays_whole(tmp_path):
    p = tmp_path / "in-x"
    for f in ("tiles/tile_-5_-3.glb", "tiles/tile_-5_-2.glb", "edges/tile_-5_-3.glb", "edges/tile_-5_-2.glb", "doors/leaf.glb"):
        (p / f).parent.mkdir(parents=True, exist_ok=True)
        (p / f).write_text(f)
    tiles = [{"ix": -5, "iz": z, "patch": "x"} for z in (-3, -2)]
    (p / "manifest.json").write_text(json.dumps({"renderer_sha256": "a", "tiles": tiles}))
    for _ in range(2):              # (made again over itself)
        one(p, "-5:-2", tmp_path / "one")
    m = json.loads((tmp_path / "one/manifest.json").read_text())
    assert m == {"renderer_sha256": "a", "tiles": [tiles[1]]}
    assert [f.name for f in (tmp_path / "one/edges").iterdir()] == ["tile_-5_-2.glb"]
    assert (tmp_path / "one/doors/leaf.glb").read_text() == "doors/leaf.glb"
    assert len(list(p.rglob("*.glb"))) == 5 and len(json.loads((p / "manifest.json").read_text())["tiles"]) == 2
    root = (tmp_path / "one").resolve()
    assert all(root in f.resolve().parents for f in root.rglob("*.glb"))       # (setup_world.validate_manifest)
    with pytest.raises(ValueError):
        one(p, "0:0", tmp_path / "two")
