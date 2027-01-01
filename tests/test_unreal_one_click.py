"""The Unreal world installed from one place: batches merged, published with every file's hash,
downloaded and checked, the plugin self-contained, water and swimming wired in."""
from __future__ import annotations

import hashlib
import http.server
import importlib.util
import json
import re
import sys
import threading
from functools import partial
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UNREAL = ROOT / "tools/unreal"
sys.path.insert(0, str(UNREAL))

import fetch_world  # noqa: E402
import merge_exports  # noqa: E402
import upload_world  # noqa: E402


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _batch(root: Path, name: str, tiles: list[tuple[int, int]], area: float = 10.0) -> Path:
    d = root / name
    for sub in ("tiles", "rooms", "extras", "grass"):
        (d / sub).mkdir(parents=True, exist_ok=True)
    entries = []
    for ix, iz in tiles:
        glb = f"{name}-{ix}-{iz}".encode() * 50
        (d / f"tiles/tile_{ix}_{iz}.glb").write_bytes(glb)
        (d / f"rooms/tile_{ix}_{iz}.glb").write_bytes(glb[::-1])
        (d / f"extras/tile_{ix}_{iz}.json").write_text("{}")
        entries.append({"file": f"tiles/tile_{ix}_{iz}.glb", "ix": ix, "iz": iz, "bytes": len(glb), "sha256": _sha(glb),
                        "rooms": {"file": f"rooms/tile_{ix}_{iz}.glb", "bytes": len(glb), "sha256": _sha(glb[::-1])},
                        "extras": {"file": f"extras/tile_{ix}_{iz}.json", "sha256": _sha(b"{}")}})
    (d / "lanes.json").write_text('{"lanes": []}')
    (d / "water.json").write_text('{"bodies": []}')
    manifest = {"schema_version": 2, "region": "sf-corridor", "tile_m": 250, "frame": {"mid_lon": -122.4},
                "renderer_sha256": "r1", "degenerate_dropped": 2, "duplicate_faces_dropped": 1,
                "rooms": {"rooms": 3, "room_triangles": 12000}, "surfaces": {"road": 5, "inside:bedroom": 2},
                "lanes": {"file": "lanes.json"}, "water": {"file": "water.json"}, "tiles": entries,
                "ground_layers": {"contract": "c", "catalogue_version": 1, "up": "y", "stack_m": 0.01, "height_m": [0, 5],
                                  "stacked_ground_triangles": 1, "paint_rvt_triangles": 2, "paint_geometry_triangles": 3,
                                  "surfaces": {"road": {"layer": "ground", "archetype": "ground.road", "terrain": True, "offset": [0, 0],
                                                        "render_order": 0, "area_m2": area, "up_fraction": 1.0, "height_m": [0, 5]}}}}
    (d / "manifest.json").write_text(json.dumps(manifest))
    return d


def test_batches_merge_into_one_export_each_tile_once_counts_summed(tmp_path):
    a = _batch(tmp_path, "b1", [(-1, -1), (0, -1)], area=10)
    b = _batch(tmp_path, "b2", [(0, -1), (1, -1)], area=30)  # (0,-1) twice: the first batch's is kept
    merged = merge_exports.merge([a, b], tmp_path / "out")
    assert [t["ix"] for t in merged["tiles"]] == [-1, 0, 1]
    assert merged["surfaces"] == {"inside:bedroom": 4, "road": 10}
    assert merged["rooms"] == {"rooms": 6, "room_triangles": 12000}  # the budget is a limit, not summed
    assert merged["ground_layers"]["surfaces"]["road"]["area_m2"] == 40
    assert merged["degenerate_dropped"] == 4 and merged["merged_from"] == 2
    for t in merged["tiles"]:
        assert (tmp_path / "out" / t["file"]).exists() and (tmp_path / "out" / t["rooms"]["file"]).exists()


def test_batches_from_different_pages_or_layering_refuse_to_merge(tmp_path):
    a = _batch(tmp_path, "b1", [(0, 0)])
    b = _batch(tmp_path, "b2", [(1, 0)])
    m = json.loads((b / "manifest.json").read_text())
    m["renderer_sha256"] = "other"
    (b / "manifest.json").write_text(json.dumps(m))
    with pytest.raises(ValueError, match="different pages"):
        merge_exports.merge([a, b], tmp_path / "out")
    m["renderer_sha256"] = "r1"
    m["ground_layers"]["surfaces"]["road"]["layer"] = "paint"
    (b / "manifest.json").write_text(json.dumps(m))
    with pytest.raises(ValueError, match="layer 'road' differently"):
        merge_exports.merge([a, b], tmp_path / "out2")


def test_tiles_of_a_later_page_are_added_to_a_city_when_asked_for_by_name(tmp_path):
    a = _batch(tmp_path, "b1", [(0, 0)])
    b = _batch(tmp_path, "b2", [(1, 0), (5, 5)])
    m = json.loads((b / "manifest.json").read_text())
    m["renderer_sha256"] = "later"
    (b / "manifest.json").write_text(json.dumps(m))
    (b / "water.json").write_text('{"bodies": ["both"]}')
    out = tmp_path / "out"
    merged = merge_exports.add_tiles(a, b, {"1:0"}, out)
    assert [(t["ix"], t["iz"]) for t in merged["tiles"]] == [(0, 0), (1, 0)]
    assert merged["renderer_sha256"] == "r1" and merged["pages"] == ["r1", "later"]
    assert json.loads((out / "water.json").read_text()) == {"bodies": ["both"]}
    with pytest.raises(ValueError, match="not in"):
        merge_exports.add_tiles(a, b, {"9:9"}, tmp_path / "out2")


def _publish(tmp_path: Path) -> tuple[Path, str, Path]:
    """An export published as upload_world --unreal lays it out, under a served folder."""
    export = tmp_path / "export"
    merged = merge_exports.merge([_batch(tmp_path, "b1", [(0, 0), (1, 0)])], export)
    assert "water" not in merged  # a batch's water is not the district's: traced after the merge
    (export / "water.json").write_text('{"bodies": []}')
    merged["water"] = {"file": "water.json"}
    (export / "manifest.json").write_text(json.dumps(merged))
    version, files, listing, pointer = upload_world.plan_unreal(export, "marina-unreal")
    served = tmp_path / "served"
    for key, path, _ctype, _cache in files:
        (served / key).parent.mkdir(parents=True, exist_ok=True)
        (served / key).write_bytes(path.read_bytes())
    (served / f"world/marina-unreal/{version}").mkdir(parents=True, exist_ok=True)
    (served / f"world/marina-unreal/{version}/files.json").write_bytes(listing)
    (served / "world/marina-unreal/latest.json").write_text(json.dumps(pointer))
    return served, version, export


def test_unreal_publish_lists_every_file_with_its_hash(tmp_path):
    _served, version, export = _publish(tmp_path)
    _v, files, listing, pointer = upload_world.plan_unreal(export, "marina-unreal")
    index = json.loads(listing)["files"]
    assert {key for key, *_ in files} == {f"world/marina-unreal/blobs/{f['sha256']}" for f in index}
    assert {f["path"] for f in index} >= {"manifest.json", "lanes.json", "water.json", "tiles/tile_0_0.glb", "rooms/tile_1_0.glb", "extras/tile_0_0.json"}
    assert pointer["files_sha256"] == _sha(listing) and pointer["version"] == version
    assert all(f["sha256"] == _sha((export / f["path"]).read_bytes()) for f in index)


@pytest.fixture
def store(tmp_path):
    served, version, export = _publish(tmp_path)
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(served))
    handler.log_message = lambda *a, **k: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}", version, export, served
    server.shutdown()


def test_the_world_downloads_checked_resumed_and_old_versions_go(store, tmp_path):
    base, version, export, _served = store
    out = tmp_path / "cache"
    (out / "oldversion").mkdir(parents=True)
    seen = []
    manifest = fetch_world.fetch("marina", out, store=base, progress=lambda d, t, f: seen.append((d, t)))
    assert manifest == out / version / "manifest.json"
    assert seen[-1][0] == seen[-1][1] > 0
    assert not (out / "oldversion").exists()
    # An update downloads only what changed: the version it replaces is read first.
    newer = out / "newer"
    (newer / "tiles").mkdir(parents=True)
    import shutil as _sh
    _sh.copy2(out / version / "tiles/tile_0_0.glb", newer / "tiles/tile_0_0.glb")
    _sh.rmtree(out / version)
    fetched = []
    fetch_world.fetch("marina", out, store=base, keep_old=True, progress=lambda d, t, f: fetched.append(f))
    assert (out / version / "tiles/tile_0_0.glb").read_bytes() == (export / "tiles/tile_0_0.glb").read_bytes()
    for f in json.loads((out / version / "manifest.json").read_text())["tiles"]:
        assert (out / version / f["file"]).read_bytes() == (export / f["file"]).read_bytes()
    # A half-written file is finished (this server ignores Range, so it starts again) and a bad one fetched again.
    tile = out / version / "tiles/tile_0_0.glb"
    good = tile.read_bytes()
    tile.unlink()
    tile.with_name(tile.name + ".part").write_bytes(good[:10])
    (out / version / "tiles/tile_1_0.glb").write_bytes(b"corrupt")
    fetch_world.fetch("marina", out, store=base)
    assert tile.read_bytes() == good and not tile.with_name(tile.name + ".part").exists()
    assert (out / version / "tiles/tile_1_0.glb").read_bytes() == (export / "tiles/tile_1_0.glb").read_bytes()


def test_a_file_that_does_not_match_its_published_hash_is_never_kept(store, tmp_path):
    base, version, export, served = store
    (served / f"world/marina-unreal/blobs/{_sha((export / 'tiles/tile_0_0.glb').read_bytes())}").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="published hash"):
        fetch_world.fetch("marina", tmp_path / "cache", store=base)
    assert not (tmp_path / "cache" / version / "tiles/tile_0_0.glb").exists()


def test_a_file_list_that_does_not_match_the_pointer_is_refused(store, tmp_path):
    base, version, _export, served = store
    listing = served / f"world/marina-unreal/{version}/files.json"
    listing.write_text(listing.read_text().replace('"files"', '"files" ', 1))
    with pytest.raises(ValueError, match="file list"):
        fetch_world.fetch("marina", tmp_path / "cache", store=base)


def test_unsafe_paths_in_a_file_list_are_refused():
    for bad in ("../x", "/etc/passwd", ""):
        with pytest.raises(ValueError):
            fetch_world._safe(bad)


def test_the_downloader_needs_only_the_standard_library():
    """It runs in Unreal's own Python, which has no third-party packages (certifi only if present)."""
    source = (UNREAL / "fetch_world.py").read_text()
    imports = set(re.findall(r"^\s*(?:import|from) (\w+)", source, re.M))
    assert imports <= {"__future__", "argparse", "gzip", "hashlib", "json", "os", "shutil", "ssl", "urllib", "pathlib", "typing", "certifi"}
    assert "import certifi" in source and "except ImportError" in source


def test_the_importer_fetches_when_given_no_export_and_imports_rooms():
    source = (UNREAL / "setup_world.py").read_text()
    assert "from smc" not in source, "Unreal's Python has no numpy: the catalogue is loaded by itself"
    assert "fetch_world.fetch(name, out, progress=progress, cancelled=task.should_cancel)" in source
    assert 'if not fetched and manifest["renderer_sha256"] not in (known, hashlib.sha256(page.read_bytes()).hexdigest())' in source
    assert "room_meshes += import_rooms(" in source and 'streaming.assign(actor, [k["id"] for k in kinds], None, near_only=True, ring=streaming_setup.ROOMS_RING)' in source
    assert "water_setup.Water(manifest, path.parent)" in source and '"water": water.report()' in source


def test_room_and_mesh_paint_surfaces_resolve_in_the_catalogue():
    spec = importlib.util.spec_from_file_location("kerbside_catalogue", ROOT / "src/smc/world/catalogue.py")
    cat = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cat)
    data = cat.load(ROOT / "docs/object-catalogue.json")
    for surface in ("inside:bedroom", "inside:professional_kitchen", "inside:furnishing:sofa", "crossing:geometry", "sales_floor"):
        assert cat.resolve(surface, data), surface
    assert cat.resolve("inside:bedroom", data) == "interior.floor"


def test_the_plugin_is_self_contained_in_fabs_layout(tmp_path):
    import package_plugin
    folder = package_plugin.package(tmp_path / "Kerbside", "Kerbside", "5.8")
    for part in ("Kerbside.uplugin", "Config/FilterPlugin.ini", "Content/Python/init_unreal.py", "Resources/Icon128.png",
                 "Source/KerbsideWorld/KerbsideWorld.Build.cs", "README.md", "CREDITS.md"):
        assert (folder / part).exists(), part
    d = json.loads((folder / "Kerbside.uplugin").read_text())
    assert d["CanContainContent"] and d["Modules"][0]["Name"] == "KerbsideWorld"
    assert {"PythonScriptPlugin", "Water", "CelestialVault", "Interchange"} <= {p["Name"] for p in d["Plugins"]}
    for src in (folder / "Source").rglob("*"):
        if src.is_file():
            assert src.read_text().startswith("// Copyright 2026 Kerbside. All Rights Reserved."), src
    assert all(folder / "Content/Python" in p.parents for p in folder.rglob("*.py"))
    # Every module the importer imports is bundled beside it.
    python = folder / "Content/Python"
    local = {p.stem for p in python.glob("*.py")}
    for script in python.glob("*.py"):
        for name in re.findall(r"^\s*import (\w+)$", script.read_text(), re.M):
            if (UNREAL / f"{name}.py").exists():
                assert name in local, f"{script.name} imports {name}, not bundled"
    assert "OpenStreetMap" in (folder / "CREDITS.md").read_text() and "CC0" in (folder / "CREDITS.md").read_text()


def test_the_install_asks_first_and_never_runs_in_a_commandlet():
    source = (ROOT / "unreal/Fab/Kerbside/Content/Python/kerbside_install.py").read_text()
    assert '"-run="' in source and "_interactive()" in source
    assert "unreal.AppMsgType.YES_NO" in source and "_save_state(declined=True)" in source
    assert 'os.environ["KERBSIDE_WORLD_REVISION"] = revision' in source and "importlib.reload(setup_world)" in source
    assert "if unreal.EditorAssetLibrary.does_asset_exist(level)" in source  # an installed map is opened, never rebuilt over
    compile(source, "kerbside_install.py", "exec")


def test_the_engine_is_found_on_a_mac_with_it_installed(tmp_path):
    import engine_paths
    for name, minor in (("UE_5.6", 6), ("UE_5.8", 8)):
        build = tmp_path / name / "Engine/Build"
        build.mkdir(parents=True)
        (build / "Build.version").write_text(json.dumps({"MajorVersion": 5, "MinorVersion": minor, "PatchVersion": 1}))
    (tmp_path / "UE_notes").mkdir()
    assert engine_paths.find_engine({}, homes=(tmp_path,)) == tmp_path / "UE_5.8"
    assert engine_paths.find_engine({"KERBSIDE_ENGINE": str(tmp_path / "UE_5.6")}, homes=(tmp_path,)) == tmp_path / "UE_5.6"
    for script in ("build_macos.py", "launch_macos.py"):
        text = (UNREAL / script).read_text()
        assert 'parser.add_argument("--engine", type=Path, default=None' in text and "engine_paths.find_engine()" in text


def test_the_walker_swims_in_kerbside_water():
    public = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public"
    private = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private"
    header, body = (public / "KerbsideWater.h").read_text(), (private / "KerbsideWater.cpp").read_text()
    actors = (private / "KerbsideWorldActors.cpp").read_text()
    assert "class KERBSIDEWORLD_API UKerbsideMovement : public UCharacterMovementComponent" in header
    assert "virtual float ImmersionDepth() const override;" in header
    assert "WaterVolume->bWaterVolume = true;" in body and "UpdatedComponent->SetPhysicsVolume(WaterVolume, true);" in body
    assert "NavAgentProps.bCanSwim = true;" in body and "Buoyancy = 1.1f;" in body
    assert "SetDefaultSubobjectClass<UKerbsideMovement>(ACharacter::CharacterMovementComponentName)" in actors
    # Swimming, the walker goes where the view looks (Steer): down dives, up surfaces; out of breath (Able.bSink) only up.
    assert "Move->IsSwimming() ? FRotator::NormalizeAxis(Controller->GetControlRotation().Pitch) : 0.f" in actors
    assert "Pitch = Able.bSink ? Look : FMath::Max(0.f, Look);" in actors


def test_water_setup_makes_the_bay_an_ocean_with_waves_and_ponds_lakes():
    source = (UNREAL / "water_setup.py").read_text()
    assert "unreal.WaterBodyOcean" in source and "unreal.WaterBodyLake" in source and "unreal.WaterZone" in source
    assert "actor.set_water_waves(candidate)" in source and "unreal.GerstnerWaterWaveGeneratorSimple" in source
    assert "levels.add_body(outline" in source  # swimming works without the plugin
    sys.modules.setdefault("unreal", type(sys)("unreal"))
    import water_setup
    assert water_setup.ue_xy(1.5, -2.0) == (150.0, -200.0)
    assert 0 < water_setup.CHOP["max_amplitude"] <= 60 and water_setup.CHOP["min_wavelength"] >= 100
    assert '"Water",' in (UNREAL / "install_runtime.py").read_text()


def test_the_page_hands_its_water_to_the_export():
    page = (ROOT / "src/smc/renderer/page/module/02-reconstructed-world-objects.js").read_text()
    assert "isLow: (x, z) => inlandWaterAt(x, z) !== 1 && terrainHeightAt(x, z) <= SEA_Y + 0.25" in page
    assert "globalThis.kerbsideWaterSample = {" in page and "isSea: (x, z) => overWaterAt(x, z) && inlandWaterAt(x, z) !== 1" in page
    exporter = (UNREAL / "export_tiles.mjs").read_text()
    assert 'flag("--water-only", null)' in exporter and "writeWater(OUT, manifest.tiles, manifest);" in exporter
