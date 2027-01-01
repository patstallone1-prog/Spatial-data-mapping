import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("take_out_actors", Path(__file__).resolve().parents[1] / "tools/unreal/take_out_actors.py")
out = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(out)
A, B = "Kerbside rooms -8,-3 — stair_guard_11", "Kerbside rooms -8,-3 — stair_guard_12"


def test_every_name_must_be_one_actor_of_the_map():
    assert out.choose([A, B], [A, B, "Kerbside sky"]) == []
    assert out.choose([], [A]) and out.choose([A, A], [A]) and out.choose([A], [B]) and out.choose([A], [A, A]) and out.choose(["Kerbside sky"], ["Kerbside sky"])


def test_only_models_of_the_patch_go():
    tiles = "/Game/KerbsideRuntime/Tiles/City_r1223d/"
    assert out.of_patch(tiles + "tile_-8_-3_rooms_rails1/StaticMeshes/stair_guard_11.stair_guard_11", "rails1")
    assert out.of_patch(tiles + "tile_-8_-3_rails1/StaticMeshes/stair_guard_11.stair_guard_11", "rails1")
    assert not out.of_patch(tiles + "tile_-8_-3_rooms_wallc/StaticMeshes/room_structure.room_structure", "rails1")
    assert not out.of_patch(tiles + "tile_-8_-3_rails1/StaticMeshes/stair_guard_11", "") and not out.of_patch(tiles + "tile_-8_-3_rails12/StaticMeshes/a", "rails1")
