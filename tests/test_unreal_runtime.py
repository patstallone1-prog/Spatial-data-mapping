"""Host installation is reversible, repeatable, and refuses to clobber user source."""
import importlib.util
import json
import shutil
import struct
import subprocess
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("install_runtime", ROOT / "tools/unreal/install_runtime.py")
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


def project_at(tmp_path):
    project = tmp_path / "Kerbside.uproject"
    project.write_text(json.dumps({"FileVersion": 3, "EngineAssociation": "5.8", "Plugins": []}))
    config = tmp_path / "Config"
    config.mkdir()
    (config / "DefaultEngine.ini").write_text("; user setting\n[Custom]\nKeep=True\n")
    return project


def test_install_preserves_config_and_is_idempotent(tmp_path):
    project = project_at(tmp_path)
    first = installer.install(project)
    text = (tmp_path / "Config/DefaultEngine.ini").read_text()
    second = installer.install(project)
    assert first == second
    assert text == (tmp_path / "Config/DefaultEngine.ini").read_text()
    assert "Keep=True" in text and text.count(installer.BEGIN) == 1
    assert "DefaultGravityZ=-980.0" in text
    assert "r.Lumen.HardwareRayTracing=False" in text
    assert (tmp_path / "Saved/KerbsideInstall/original/Kerbside.uproject").exists()
    assert json.loads(project.read_text())["EngineAssociation"] == "5.8"
    assert all(".env" not in p and "secret" not in p for p in first["files"])


def test_install_rejects_user_edit_without_partial_writes(tmp_path):
    project = project_at(tmp_path)
    installer.install(project)
    header = tmp_path / "Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideWorldActors.h"
    header.write_text("// my change\n")
    original = project.read_bytes()
    with pytest.raises(ValueError, match="refusing overwrite"):
        installer.install(project)
    assert header.read_text() == "// my change\n" and project.read_bytes() == original


def test_icloud_copies_of_the_sources_leave_the_build(tmp_path):
    project = project_at(tmp_path)
    first = installer.install(project)
    cpp = next(tmp_path / rel for rel in first["files"] if rel.endswith("KerbsideWater.cpp"))
    before = cpp.stat().st_mtime_ns
    same, other = cpp.with_name("KerbsideWater 2.cpp"), cpp.with_name("KerbsideWater 3.cpp")
    same.write_bytes(cpp.read_bytes())
    other.write_text("// someone's edit")
    mine = cpp.with_name("My notes 2.cpp")
    mine.write_text("// not a copy of anything installed")
    found = installer.install(project)["synced_copies"]
    assert found["removed"] == 1 and len(found["kept"]) == 1
    assert not same.exists() and not other.exists() and mine.exists()
    assert (tmp_path / found["kept"][0]).read_text() == "// someone's edit"   # kept, never lost
    assert not found["kept"][0].endswith(".cpp")
    assert cpp.stat().st_mtime_ns == before   # one already right is not rewritten


def test_plugin_update_cannot_regress_imported_default_city(tmp_path):
    project = project_at(tmp_path)
    installer.install(project)
    config = tmp_path / "Config/DefaultEngine.ini"
    maps = ("\n[/Script/EngineSettings.GameMapsSettings]\n"
            "GameDefaultMap=/Game/KerbsideRuntime/Maps/City.City\n"
            "EditorStartupMap=/Game/KerbsideRuntime/Maps/City.City\n")
    config.write_text(installer.managed_config(config.read_text(), installer.ENGINE_CONFIG + maps))
    before = config.read_text()
    installer.install(project)
    assert config.read_text() == before


def test_install_rejects_unmanaged_plugin(tmp_path):
    project = project_at(tmp_path)
    path = tmp_path / "Plugins/KerbsideWorld/KerbsideWorld.uplugin"
    path.parent.mkdir(parents=True)
    path.write_text("user version")
    with pytest.raises(ValueError, match="unmanaged"):
        installer.install(project)
    assert path.read_text() == "user version"


def test_a_source_put_there_by_hand_is_taken_over_only_when_it_is_the_same(tmp_path):
    project = project_at(tmp_path)
    ours = ROOT / "unreal/Plugins/KerbsideWorld/KerbsideWorld.uplugin"
    path = tmp_path / "Plugins/KerbsideWorld/KerbsideWorld.uplugin"
    path.parent.mkdir(parents=True)
    path.write_bytes(ours.read_bytes())
    assert "Plugins/KerbsideWorld/KerbsideWorld.uplugin" in installer.install(project)["files"]
    path.write_bytes(ours.read_bytes() + b" ")
    with pytest.raises(ValueError, match="refusing overwrite"):
        installer.install(project)


def test_camera_axes_cannot_translate_player_and_world_not_simulated():
    source = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    for function, call in (("LookYaw", "AddControllerYawInput"), ("LookPitch", "AddControllerPitchInput")):
        body = source.split(f"void AKerbsideWalker::{function}(float Value)")[1].split("}")[0]
        assert call in body and "AddMovementInput" not in body and "SetActorLocation" not in body
    assert "CTF_UseComplexAsSimple" in source
    assert "MaxStepHeight = 20.f" in source
    assert "SetCastShadows(true)" in source and "bAtmosphereSunLight = true" in source
    assert "SetRealTimeCaptureEnabled(true)" in source


def test_complex_collision_cannot_use_reduced_nanite_fallback():
    source = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    for setting in ("GenerateFallback = ENaniteGenerateFallback::Enabled",
                    "FallbackTarget = ENaniteFallbackTarget::PercentTriangles",
                    "FallbackPercentTriangles = 1.f", "FallbackRelativeError = 0.f",
                    "KeepPercentTriangles = 1.f", "TrimRelativeError = 0.f"):
        assert setting in source
    assert source.index("NotifyNaniteSettingsChanged()") < source.index("Body->CreatePhysicsMeshes()")
    assert source.index("FinishCompilation(PendingMeshes)") < source.index("Body->CreatePhysicsMeshes()")
    audit = (ROOT / "tools/unreal/validate_world.py").read_text()
    assert "Collider has reduced/automatic Nanite fallback" in audit
    importer = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert "lost = expected_triangles - fallback_triangles" in importer and "lost > max(8, expected_triangles // 2000)" in importer


def test_export_uses_current_app_and_viewer_frame_and_hashes():
    source = (ROOT / "tools/unreal/export_tiles.mjs").read_text()
    assert "docs/app-regions/${REGION}" in source
    assert "const bounds = k.DATA.bbox" in source
    assert "sha256:" in source and "schema_version: 2" in source
    assert "if (!o.isMesh || !o.geometry) return" in source  # Runtime culling cannot erase curbs.


def load_editor_helpers(monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", types.ModuleType("unreal"))
    spec = importlib.util.spec_from_file_location("setup_world", ROOT / "tools/unreal/setup_world.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_import_axis_probe_matches_known_glTF_conversion_and_rejects_bad_scale(monkeypatch):
    module = load_editor_helpers(monkeypatch)
    basis, yaw = module.conversion_from_probe((-3000, 1000, 2000), (150, 50, 100))
    assert yaw == -90 and basis == ((0, 1, 0), (0, 0, 1), (-1, 0, 0))
    _, yaw = module.conversion_from_probe((1000, 3000, 2000), (50, 150, 100))
    assert yaw == 0
    with pytest.raises(ValueError, match="unexpected units"):
        module.conversion_from_probe((-30, 10, 20), (1.5, .5, 1))
    with pytest.raises(ValueError, match="recentred"):
        module.conversion_from_probe((0, 0, 0), (150, 50, 100))


def test_collision_semantics_include_ramps_fences_not_paint_or_borrowed_scans(monkeypatch):
    module = load_editor_helpers(monkeypatch)
    for name in ("curb_ramp", "front_walk", "fence:chainlink", "median", "tunnel_walk", "building", "terrain",
                 "tree:street", "nature_tree", "furniture:street_light", "pier", "court"):
        assert module.blocks(name), name
    for name in ("tactile_warning", "marking", "crossing", "detail", "foliage:street", "scanned_interior",
                 "house_window", "awning:band", "furniture:overhead_wire"):
        assert not module.blocks(name), name
    with pytest.raises(ValueError, match=r"not in docs/object-catalogue\.json"):
        module.blocks("no_such_surface")
    available = {"road": 10, "building": 20, "curb_ramp": 4}
    assert module.canonical_surface("building_2", available) == "building"
    assert module.canonical_surface("curb_ramp", available) == "curb_ramp"
    assert module.canonical_surface("building2", available) == "building"
    assert module.canonical_surface("awning_band", {"awning:band": 4}) == "awning:band"
    assert module.canonical_surface("furniture_post2", {"furniture:post": 4}) == "furniture:post"
    with pytest.raises(ValueError, match="Unmapped"):
        module.canonical_surface("a_b", {"a:b": 1, "a/b": 2})
    with pytest.raises(ValueError, match="Unmapped"):
        module.canonical_surface("Material", available)


def test_axis_fixture_is_valid_glb(tmp_path):
    spec = importlib.util.spec_from_file_location("axis_probe", ROOT / "tools/unreal/axis_probe.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    path = tmp_path / "probe.glb"
    module.write_probe(path)
    data = path.read_bytes()
    magic, version, size = struct.unpack_from("<III", data)
    assert (magic, version, size) == (0x46546C67, 2, len(data))
    length, tag = struct.unpack_from("<II", data, 12)
    assert tag == 0x4E4F534A
    metadata = json.loads(data[20:20 + length])
    assert metadata["accessors"][0]["min"] == [9.5, 19, 28.5]
    assert metadata["accessors"][1]["count"] == 36


def test_import_rejects_changed_or_escaping_assets(tmp_path, monkeypatch):
    import hashlib
    module = load_editor_helpers(monkeypatch)
    asset = tmp_path / "tile.glb"
    asset.write_bytes(b"fixture")
    tile = {"file": "tile.glb", "bytes": 7, "sha256": hashlib.sha256(b"fixture").hexdigest()}
    data = {"schema_version": 2, "geometry_contract": "active-nondegenerate-v1", "degenerate_dropped": 0, "renderer_sha256": "a" * 64, "tiles": [tile]}
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(data))
    assert module.validate_manifest(path) == data
    data.pop("degenerate_dropped")
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="legacy buffer"):
        module.validate_manifest(path)
    data["degenerate_dropped"] = 0
    path.write_text(json.dumps(data))
    asset.write_bytes(b"changed")
    with pytest.raises(ValueError, match="Stale/corrupt"):
        module.validate_manifest(path)
    tile["file"] = "../outside.glb"
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="escapes"):
        module.validate_manifest(path)


def test_export_excludes_inactive_and_degenerate_buffers_without_losing_small_curbs():
    node = shutil.which("node")
    if not node:
        pytest.skip("Node required")
    code = """
import {triangleRange, usableTriangle, exactIndex, deduplicateFaces, alignAttributes} from './tools/unreal/geometry.mjs';
import assert from 'node:assert/strict';
assert.deepEqual(triangleRange({drawRange:{start:3,count:6}},12),[3,9]);
assert.deepEqual(triangleRange({drawRange:{start:0,count:Infinity}},12),[0,12]);
const position = p => ({getX:i=>p[i][0],getY:i=>p[i][1],getZ:i=>p[i][2]});
assert.equal(usableTriangle(position([[0,0,0],[0,0,0],[0,0,0]]),0),false);
assert.equal(usableTriangle(position([[0,0,0],[.01,0,0],[0,.01,0]]),0),true);
assert.throws(()=>usableTriangle(position([[NaN,0,0],[1,0,0],[0,1,0]]),0));
assert.throws(()=>triangleRange({drawRange:{start:1,count:3}},6));
class Attribute {
  constructor(array,itemSize,normalized=false){this.array=array;this.itemSize=itemSize;this.normalized=normalized;this.count=array.length/itemSize;}
}
class Geometry {
  constructor(){this.attributes={};}
  getAttribute(name){return this.attributes[name];}
  setAttribute(name,attribute){this.attributes[name]=attribute;return this;}
  setIndex(index){this.index=index;return this;}
}
const g = new Geometry().setAttribute('position',new Attribute(new Float32Array([0,0,0,.0001,0,0,0,.0001,0,0,0,0]),3));
const indexed = exactIndex(g);
assert.deepEqual(indexed.index,[0,1,2,0]);
assert.deepEqual(Array.from(indexed.getAttribute('position').array),Array.from(g.getAttribute('position').array.slice(0,9)));
indexed.setIndex([0,1,2,1,2,0,0,2,1]);
assert.equal(deduplicateFaces(indexed),1);
assert.deepEqual(indexed.index,[0,1,2,0,2,1]);
// A part without vertex colour merges white beside a coloured one, not dropping the bucket.
const plain = new Geometry().setAttribute('position',new Attribute(new Float32Array(9),3));
const tinted = new Geometry().setAttribute('position',new Attribute(new Float32Array(9),3))
  .setAttribute('color',new Attribute(new Float32Array(9).fill(.5),3)).setAttribute('uv1',new Attribute(new Float32Array(6).fill(2),2));
alignAttributes([plain,tinted]);
assert.deepEqual(Array.from(plain.getAttribute('color').array),Array(9).fill(1));
assert.deepEqual(Array.from(plain.getAttribute('uv1').array),Array(6).fill(0));
assert.deepEqual(Array.from(tinted.getAttribute('color').array),Array(9).fill(.5));
"""
    result = subprocess.run([node, "--input-type=module", "-e", code], cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_native_acceptance_checks_report_not_engine_exit_code(tmp_path):
    spec = importlib.util.spec_from_file_location("check_automation", ROOT / "tools/unreal/check_automation.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    path = tmp_path / "index.json"
    report = {"failed": 0, "notRun": 0, "inProcess": 0, "tests": [
        {"fullTestPath": name, "state": "Success", "errors": 0} for name in module.REQUIRED]}
    path.write_text(json.dumps(report), encoding="utf-8-sig")
    assert module.validate_report(path) == report
    report["tests"][0]["state"] = "Fail"
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="Native acceptance"):
        module.validate_report(path)
    report["tests"] = []
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="Native acceptance"):
        module.validate_report(path)


def test_walker_uses_the_object_catalogues_radius_step_and_shadows():
    """The native walker's step and its Nearby radius are the catalogue's; the sun keeps its shadows."""
    from smc.world import catalogue

    player = catalogue.load()["player"]
    actors = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    header = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideWorldActors.h").read_text()
    assert f"MaxStepHeight = {player['step_height_m'] * 100:g}.f" in actors
    assert f"float RadiusCm = {player['interaction_radius_m'] * 100:g}.f;" in header
    assert "CreateDefaultSubobject<UKerbsideNearbyComponent>" in actors
    sky = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideCelestialSky.cpp").read_text()
    assert "Light->SetCastShadows(true);" in sky
    importer = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert 'component.set_cast_shadow(any(k["shadow"]["casts"] for k in kinds))' in importer
    assert "set_phys_material_override" in importer


def test_rain_wets_the_street_not_the_rooms_and_wet_friction_is_the_catalogues(monkeypatch):
    """Weather reacts through the catalogue: what may get wet, and how slippery it gets."""
    module = load_editor_helpers(monkeypatch)
    spec = importlib.util.spec_from_file_location("weather_setup", ROOT / "tools/unreal/weather_setup.py")
    weather = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(weather)
    for surface in ("road", "curb_ramp", "building", "tree:street", "furniture:street_light", "marking"):
        assert weather.receives_wet(module.archetype(surface)), surface
    for surface in ("scanned_interior", "house_window"):
        assert not weather.receives_wet(module.archetype(surface)), surface
    importer = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert 'set_editor_property("wet_friction", values["wet_friction"])' in importer
    assert "unreal.KerbsidePhysicalMaterial" in importer and "place_decals" in importer
    source = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
    sky = (source / "Private/KerbsideCelestialSky.cpp").read_text()
    assert "UKerbsidePhysicalMaterial::WetAll(Wetness)" in sky and 'TEXT("Layout_CloudType")' in sky
    assert '"/Game/KerbsideRuntime/Weather/MPC_KerbsideWeather.MPC_KerbsideWeather"' in sky
    assert weather.MPC == "/Game/KerbsideRuntime/Weather/MPC_KerbsideWeather"


def test_the_walker_wears_a_default_character_and_grips_by_the_ground():
    source = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
    header = (source / "Public/KerbsideWorldActors.h").read_text()
    actors = (source / "Private/KerbsideWorldActors.cpp").read_text()
    assert "UCLASS(Blueprintable, Config=Game)" in header and "UPROPERTY(Config" in header
    assert "PickCharacter(RosterNames, Roster.Num(), Asked, FMath::Rand())" in actors
    assert "Part->SetLeaderPoseComponent(Own, true);" in actors, "a MetaHuman follows the walker's animation"
    # It follows a mesh that has a pose: with no body on the walker, a MetaHuman slid along stiff.
    assert "if (!Base || !Anim)" in actors and "Own->SetSkeletalMesh(Base);" in actors
    assert "Move->GroundFriction = BaseGroundFriction * Grip" in actors


def test_model_detail_welded_by_unreal_is_reported_not_fatal() -> None:
    importer = (Path(__file__).resolve().parents[1] / "tools/unreal/setup_world.py").read_text()
    assert "MODEL_SURFACE = re.compile(" in importer
    assert '"model_faces_welded": model_welds' in importer
