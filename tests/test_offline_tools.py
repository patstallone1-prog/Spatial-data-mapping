"""The tools run by hand (exports on Kaggle, shop pieces, roofs, garments): each is run where it can be, and what it wrote is checked."""

import ast
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "tools/cloud")]


def node(*args: str) -> str:
    done = subprocess.run(["node", *args], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr[-1500:]
    return done.stdout


@pytest.mark.parametrize("path", ["tools/spawn-kit/trades.mjs", "tools/dev/build_store_pieces.mjs", "tools/dev/draw_store.mjs", "tools/dev/store_goods.mjs"])
def test_a_tool_that_needs_what_is_not_in_the_repository_can_at_least_be_read(path):
    node("--check", path)


def test_an_officer_on_the_beat_sees_loses_and_arrests():
    said = node("scripts/officer_senses.mjs", "--quiet")
    assert "suspicious" in said and "arrested" in said


@pytest.mark.skipif(not (ROOT / "server/live/cache/district.json").exists(), reason="no district made yet (server/live/cache)")
def test_every_shop_of_the_marina_is_laid_out():
    said = node("tools/dev/store_audit.mjs", "marina")
    assert int(re.search(r"(\d+) buildings that sell", said).group(1)) > 200


def test_a_tenants_kind_is_read_off_the_whole_of_its_category(tmp_path):
    ways = json.loads((ROOT / "docs/city/area-ways.json").read_text())["ways"]
    shop = next(s for w in ways for s in w.get("shops") or [] if s.get("n"))
    places = tmp_path / "places.json"
    places.write_text(json.dumps({"places": [{"name": shop["n"], "category": "barber", "basic_category": "barber"}]}))
    before = (ROOT / "docs/city/rules.json").read_bytes()
    node("tools/city/name_kinds.mjs", str(places))
    assert (ROOT / "docs/city/rules.json").read_bytes() == before, "nothing is written unasked"


def test_the_trade_pieces_that_are_picked_are_the_ones_there_are():
    picks = json.loads(node("--input-type=module", "-e", 'import {PICKS} from "./tools/spawn-kit/trade_picks.mjs"; console.log(JSON.stringify(Object.keys(PICKS)))'))
    made = json.loads(node("--input-type=module", "-e", 'import {TRADE_SIZES} from "./docs/city/trade-pieces.mjs"; console.log(JSON.stringify(TRADE_SIZES))'))
    assert sorted(picks) == sorted(made)
    for name, size in made.items():
        assert (ROOT / f"docs/interior-assets/spawn/trades/{name}.glb").stat().st_size > 500
        assert size[1] <= 3.13, f"{name} is {size[1]} m high under a ceiling at 3.2"


def test_the_shops_built_pieces_are_all_there():
    pieces = json.loads((ROOT / "docs/city/models/store/pieces.json").read_text())
    assert {"fitting", "folded", "carton"} <= set(pieces["models"])
    for name in ("fitting", "folded", "carton"):
        assert (ROOT / f"docs/city/models/store/{name}.glb").exists()


def test_a_roofs_faces_are_put_together_by_their_slope():
    import build_measured_roofs as roofs

    square = [[0, 0], [10, 0], [10, 10], [0, 10]]
    assert np.allclose(roofs.middle(square), [5, 5])
    assert roofs.within(square, np.array([[5.0, 5.0], [11.0, 5.0]])).tolist() == [True, False]
    left, right = np.array([0.5, 0.0]), np.array([-0.5, 0.0])
    faces = [{"g": left, "h": 6.0, "at": np.array([2.0, 5.0]), "a": 30.0}, {"g": left, "h": 7.0, "at": np.array([4.0, 5.0]), "a": 10.0},
             {"g": right, "h": 6.0, "at": np.array([8.0, 5.0]), "a": 40.0}]
    planes = roofs.planes_of(faces)
    assert len(planes) == 2, "the two halves of one slope are one plane"
    assert np.allclose(roofs.lowest(planes, np.array([[5.0, 5.0], [0.0, 5.0]])), [7.5, 5.0])


def test_a_kaggle_session_is_given_a_whole_commit_and_runs_python(tmp_path):
    import kaggle_tiles

    ast.parse(kaggle_tiles.KERNEL.replace("@@", repr(("a" * 40, kaggle_tiles.REPO, "0:0", "", 60)), 1))
    with pytest.raises(SystemExit):
        kaggle_tiles.start(tmp_path, "t", "main", ["0:0"])
    assert not (tmp_path / "jobs.json").exists()


def test_the_queue_ends_when_every_set_has(tmp_path):
    (tmp_path / "queue.json").write_text(json.dumps({"name": "t", "sha": "a" * 40, "sets": ["0:0", "1:0"]}))
    (tmp_path / "jobs.json").write_text(json.dumps({f"t-{i}-1-1": {"ref": "x/y", "tiles": t, "set": i, "ended": "COMPLETE"} for i, t in ((1, "0:0"), (2, "1:0"))}))
    done = subprocess.run([sys.executable, str(ROOT / "tools/cloud/queue_tiles.py"), str(tmp_path)], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0 and "all sets ended" in done.stdout


def test_what_blender_runs_reads_as_python_and_has_its_garments():
    for name in ("bag_model.py", "garment_bake.py"):
        ast.parse((ROOT / "tools/people" / name).read_text())
    pieces = json.loads((ROOT / "tools/people/garments.json").read_text())["pieces"]
    assert pieces and all(p["place"] and p["triangles"] > 0 for p in pieces.values())
