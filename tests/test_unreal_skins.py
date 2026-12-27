"""The page's materials in Unreal: photographs and relief by surface (tools/unreal/skins.py), street
lines as splines (street_lines_setup.py), and what each master is drawn on (material_flags.py)."""

import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UNREAL = ROOT / "tools/unreal"


def load(name):
    sys.path.insert(0, str(UNREAL))
    try:
        spec = importlib.util.spec_from_file_location(name, UNREAL / f"{name}.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(str(UNREAL))


def test_a_slot_name_gives_its_surface_and_its_look():
    skins = load("skins")
    assert skins.split("building__kb1a2b3c4dx") == ("building", "1a2b3c4d")
    assert skins.split("building__kb1a2b3c4dx_12") == ("building", "1a2b3c4d")    # Interchange numbers its copies
    assert skins.split("road") == ("road", None)


def test_every_look_has_its_pictures_in_the_repository():
    skins = load("skins")
    folders = skins.folders()
    patterns = skins.patterns()
    assert patterns
    for pattern in patterns:
        look = skins.parameters({"near": None, "relief": {"pattern": pattern, "shade": 1, "normal": 1, "ao": 0.5, "breakup": 0.5}})
        for where in ("colour", "relief"):
            folder, file = look[where]
            assert (Path(folders[folder]) / file).is_file(), (pattern, file)
        assert all(k > 0 for k in look["K"][:2]) and all(0 < m <= 1 for m in look["Mean"])


def test_a_wall_takes_its_finish_and_an_old_export_none():
    """docs/183: gloss, weather and what is under the paint, as the page's own numbers."""
    skins = load("skins")
    finish = {"rough": 0.46, "vary": 0.2, "wear": 0.026, "grime": 0.1, "bare": [0.23, 0.165, 0.11], "field": 0, "bump": 0.5}
    base = {"pattern": "plank-bevel", "shade": 0.6, "normal": 1, "ao": 0.6, "breakup": 1}
    look = skins.parameters({"near": None, "relief": {**base, "finish": finish}})
    assert look["Fin"] == (0.46, 0.2, 0.026, 0.1) and look["Bare"] == (0.23, 0.165, 0.11, 0.45)
    shake = skins.parameters({"near": None, "relief": {**base, "pattern": "shake", "up": 1, "roof": 1, "finish": {**finish, "field": 1}}})
    assert shake["Bare"][3] == 7.45
    # Exported before there were finishes: Fin.x 0, at which the shader lays no weather.
    assert skins.parameters({"near": None, "relief": base})["Fin"] == (0, 0, 0, 0) and "if (Fin.x < 0.01) return C;" in skins.SKIN_HLSL
    folder, file = skins.WEATHER
    assert (skins.folders()[folder] / file).is_file()
    assert "docs/textures/walls" in (UNREAL / "package_plugin.py").read_text()
    surfaces = (UNREAL / "surfaces_setup.py").read_text()
    assert '("K", "Mean", "S", "Fin", "Bare")' in surfaces and '"Weather"' in surfaces


def test_the_shaders_are_shaders():
    """Compiled by the engine's own compiler, where the engine is (never the editor)."""
    check = load("check_shaders")
    root = check.engine()
    if not root:
        pytest.skip("no Unreal engine on this machine")
    good, said = check.check(root)
    assert good, said


def test_near_photographs_have_relief_to_match():
    ground = load("ground_setup")
    for kind, (photo, *_rest) in ground.NEAR_KINDS.items():
        for suffix in ("color", "normal"):
            assert (ROOT / f"docs/textures/near/{photo}-{suffix}.jpg").is_file(), (kind, suffix)


def test_glass_is_never_nanites():
    ground = load("ground_setup")
    for name in ("window", "house_window", "window|2", "glass:shop"):
        assert ground.nanite_policy(name, None, True, "building.window") is False, name
    assert ground.nanite_policy("window_frame", None, True, "building.exterior") is True


def test_street_lines_are_read_in_unreals_frame_and_checked(tmp_path):
    lines = load("street_lines_setup")
    doc = {"schema": lines.SCHEMA, "lines": [{"points": [[1, 2, 3], [4, 2, 3]], "gaps": [], "width": 0.102, "colour": [0.7, 0.4, 0.1]}]}
    raw = json.dumps(doc).encode()
    (tmp_path / "a.json").write_bytes(raw)
    entry = {"file": "a.json", "sha256": hashlib.sha256(raw).hexdigest()}
    [line] = lines.read_lines({"lines": entry}, tmp_path)
    assert line["points"] == [(100, 300, 200), (400, 300, 200)] and round(line["width_cm"], 3) == 10.2
    assert lines.read_lines({"lines": None}, tmp_path) == [] and lines.read_lines({}, tmp_path) == []
    with pytest.raises(ValueError, match="manifest"):
        lines.read_lines({"lines": {**entry, "sha256": "0"}}, tmp_path)


def test_the_lines_leave_the_tile_they_are_laid_over():
    exporter = (UNREAL / "export_tiles.mjs").read_text()
    # After the ground layers are settled, so a line under or over another street stays a mesh.
    assert exporter.index("layerTile(buckets, roles, groundLayers);") < exporter.index("const lines = takeLines(buckets);")
    for script in ("merge_exports.py", "upload_world.py"):
        assert '"grass", "lines", "doors")' in (UNREAL / script).read_text()
    assert "KERBSIDE_STREET_SPLINES=0" in (UNREAL / "pack_world.mjs").read_text()


def test_a_material_a_game_draws_on_people_is_marked_for_it():
    flags = load("material_flags")
    assert "instanced_static_meshes" in flags.usages_for("/Game/KerbsideRuntime/Tiles/City/Doors_fronts/front_1/leaf/Materials/inferred_storefront1")
    people = flags.usages_for("/Game/KerbsideRuntime/People/Looks/M_KerbsidePerson_cloth")
    assert "skeletal_mesh" in people and "morph_targets" in people
    assert flags.usages_for("/Game/KerbsideRuntime/Live/M_KerbsideLiveCoat") == ("nanite",)
    assert flags.usages_for("/Game/KerbsideRuntime/Interiors/M_KerbsideGlass3") == ()
    assert "instanced_static_meshes" in flags.usages_for("/Game/KerbsideRuntime/Water/M_KerbsideSeawall")
    assert "material_flags.mark_all()" in (UNREAL / "setup_world.py").read_text()


def test_the_plugin_carries_what_the_import_reads():
    package = (UNREAL / "package_plugin.py").read_text()
    for name in ("skins.py", "material_flags.py", "street_lines_setup.py", "characters_setup.py", "surfaces_setup.py"):
        assert f'"{name}"' in package, name
