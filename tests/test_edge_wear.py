"""Chipped and cracked corners (docs/169-edge-wear.md): the pictures, and how Unreal is given them."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/edges"), str(ROOT / "tools/unreal")]

import chips  # noqa: E402
import edge_wear_setup  # noqa: E402

CHIPS, SETUP, FINDER = ROOT / "tools/edges/chips.py", ROOT / "tools/unreal/edge_wear_setup.py", ROOT / "tools/unreal/edge_wear.mjs"
PICTURES = ROOT / "docs/textures/edges"


def test_the_pictures_are_free_and_say_where_they_are_from():
    told = json.loads((PICTURES / "sources.json").read_text())
    assert told["license"] == "CC0-1.0" and told["source"] == "Poly Haven" and all(p.startswith("https://polyhaven.com/a/") for p in told["page"])
    assert list(told["strips"]) == list(chips.STRIPS)
    finder = FINDER.read_text()
    assert f"ALONG_M = {told['along_m']}" in finder and f"ACROSS_M = {told['across_m']}" in finder
    assert "[" + ", ".join(f'"{s}"' for s in chips.STRIPS) + "]" in finder, "the rows in one order"


def test_a_kept_corner_has_a_nick_and_a_poor_one_is_ragged():
    gone = np.asarray(Image.open(PICTURES / "edge-nm.png"), np.float32)[..., 2] / 255
    assert gone.shape == (chips.HIGH * len(chips.STRIPS), chips.WIDE)
    for k, name in enumerate(chips.STRIPS):
        row = gone[k * chips.HIGH:(k + 1) * chips.HIGH]
        light, mid, bad = ((row < s).mean() for s in (0.3, 0.6, 0.9))
        assert light < 0.02 and light < mid < bad and 0.03 < bad < 0.2, (name, light, mid, bad)
        # It is the corner that goes: what is gone thins out into the wall, and never reaches the strip's far side.
        near, far = row[: chips.HIGH // 8], row[-chips.HIGH // 8:]
        assert (near < 0.9).mean() > 6 * (far < 0.9).mean() and (row[-3:] < 0.95).mean() < 0.01, name
        # And it repeats along itself without a seam.
        assert np.abs(row[:, 0] - row[:, -1]).mean() < 0.06, name


def test_a_shape_laid_past_the_strips_end_comes_in_at_its_start():
    field, patch = np.full((64, 200), 4.0, np.float32), np.full((40, 40), 5.0, np.float32)
    patch[10:30, 10:30] = -5
    chips.stamp(field, patch, (198.0, 20.0), 0.0, 1.0, 0.3, 10.0)
    assert field[20, 195] < 0.31 and field[20, 3] < 0.31 and field[20, 100] == 4.0


def test_unreal_reads_the_files_the_finder_writes(tmp_path):
    (tmp_path / "edges").mkdir()
    for name in ("tile_-8_-3.glb", "tile_-10_2.glb", "notes.txt"):
        (tmp_path / "edges" / name).write_bytes(b"")
    found = edge_wear_setup.files(tmp_path)
    assert sorted(edge_wear_setup.tile_of(p) for p in found) == [(-10, 2), (-8, -3)]
    assert edge_wear_setup.files(tmp_path / "none") == []
    assert all((edge_wear_setup.pictures_folder() / f).exists() for f in edge_wear_setup.PICTURES.values())
    assert "docs/textures/edges" in (ROOT / "tools/unreal/package_plugin.py").read_text()
    assert SETUP.exists() and CHIPS.exists()


def test_the_strips_load_with_their_place_and_not_with_the_whole_city():
    import streaming_setup
    assert streaming_setup.streamed(f"{edge_wear_setup.LABEL} -8,-3 - edge_wear_12")
    assert not streaming_setup.streamed("Kerbside — the end of the map (a wall nobody sees)")


def test_a_strip_ends_short_of_the_next_kinds_corner():
    # A kind's far side lies against the next kind's corner in the picture, and a pixel is a mix of its
    # neighbours: without the fade the last of a strip shows a dotted line of the next one's breaks.
    gone = np.asarray(Image.open(PICTURES / "edge-nm.png"), np.float32)[..., 2] / 255
    k = np.arange(1, len(chips.STRIPS)) * chips.HIGH
    assert ((gone[k - 1] + gone[k]) / 2 < 0.9).mean(1).min() > 0.05, "the line is really there"
    assert "smoothstep(0.80, 0.94, across)" in edge_wear_setup.MASK_HLSL and "frac(UV.y * 4.0)" in edge_wear_setup.MASK_HLSL
    assert len(chips.STRIPS) == 4


def test_a_strip_is_told_by_the_folder_it_lies_in():
    base = "/Game/KerbsideRuntime/Tiles/City_r1223d"
    assert edge_wear_setup.strips_tile(f"{base}/tile_-6_-2_edges_1226/tile_-6_-2/StaticMeshes/edge_wear_-12_-4.edge_wear_-12_-4") == (-6, -2)
    assert edge_wear_setup.strips_tile(f"{base}/tile_10_3_edges/a.a") == (10, 3)
    for other in ("tile_-6_-2/a.a", "tile_-6_-2_rooms/a.a", "Doors/edges/a.a"):
        assert edge_wear_setup.strips_tile(f"{base}/{other}") is None


def test_a_strip_has_no_light_shape_and_is_only_saved_when_that_is_news(monkeypatch):
    """(Unreal played by a few plain things: what is asked of it, and in what order.)"""
    import types

    class Settings(dict):
        get_editor_property = dict.__getitem__
        set_editor_property = dict.__setitem__

    class Mesh:
        def __init__(self, scale): self.settings = Settings(distance_field_resolution_scale=scale, other=7)

    base, saved = "/Game/T", []
    meshes = {f"{base}/tile_-6_-2_edges_1226/a.a": Mesh(1.0), f"{base}/tile_-6_-2_edges_1226/b.b": Mesh(0.0),
              f"{base}/tile_-7_-3_edges_1226/c.c": Mesh(1.0), f"{base}/tile_-6_-2/wall.wall": Mesh(1.0)}
    editor = types.SimpleNamespace(get_lod_build_settings=lambda m, lod: Settings(m.settings), set_lod_build_settings=lambda m, lod, s: setattr(m, "settings", s))
    lib = types.SimpleNamespace(list_assets=lambda b, recursive: list(meshes), load_asset=meshes.__getitem__, save_loaded_asset=lambda m, only_if_is_dirty: saved.append(m) or True)
    monkeypatch.setattr(edge_wear_setup, "unreal", types.SimpleNamespace(StaticMesh=Mesh, StaticMeshEditorSubsystem="s", EditorAssetLibrary=lib, get_editor_subsystem=lambda which: editor))
    assert edge_wear_setup.without_light_shapes(base, {(-6, -2)}) == {"strips": 2, "changed": 1}
    first, _, third, wall = meshes.values()
    assert saved == [first] and first.settings == {"distance_field_resolution_scale": 0.0, "other": 7}
    assert third.settings["distance_field_resolution_scale"] == wall.settings["distance_field_resolution_scale"] == 1.0
    assert edge_wear_setup.without_light_shapes(base) == {"strips": 3, "changed": 1}
