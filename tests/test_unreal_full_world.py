"""The whole world in Unreal: imported in parts, with the page's pictures, played with the app's keys."""
from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UNREAL = ROOT / "tools/unreal"
sys.path.insert(0, str(UNREAL))


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, UNREAL / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


import_world = load("import_world")


def tiles(n: int) -> list[dict]:
    return [{"ix": i % 7 - 9, "iz": i // 7 - 4} for i in range(n)]


def test_a_city_is_imported_start_batches_finish():
    steps = import_world.plan({"tiles": tiles(35)}, "r1222a", 6)
    assert [s["phase"] for s in steps] == ["start"] + ["tiles"] * 6 + ["finish"]
    batched = [k for s in steps for k in s["tiles"]]
    assert len(batched) == 35 == len(set(batched))
    assert max(len(s["tiles"]) for s in steps) == 6


def test_a_resume_skips_what_was_saved():
    manifest = {"tiles": tiles(13)}
    first = import_world.batches(manifest["tiles"], 6)[0]
    steps = import_world.plan(manifest, "r1", 6, {"start", import_world.part_name(first)})
    assert [s["phase"] for s in steps] == ["tiles", "tiles", "finish"]
    assert first not in [s["tiles"] for s in steps]


@pytest.mark.parametrize("bad", ["", "r 1", "r-1", "x" * 41])
def test_a_revision_is_a_safe_map_name(bad):
    with pytest.raises(ValueError):
        import_world.plan({"tiles": tiles(2)}, bad, 6)


def test_a_part_that_logged_a_python_error_failed():
    assert import_world.failed_in("LogPython: Error: Traceback ...\nPython script executed successfully")
    assert import_world.failed_in("nothing said")
    assert not import_world.failed_in("LogPythonScriptCommandlet: Display: Python script executed successfully")


def test_setup_world_phases_and_parts():
    source = (UNREAL / "setup_world.py").read_text()
    # The phases, the map opened to add to, and no tile imported twice.
    for text in ('PHASES = ("all", "start", "tiles", "finish")', "levels.load_level(LEVEL)",
                 "imported twice", "ground_setup.Ground(manifest, actors, archetype, blocks, place=not opening)",
                 'raise RuntimeError(f"{len(collision_audit)} of {len(manifest[\'tiles\'])} tiles imported; finish refused")'):
        assert text in source
    # Only finish (or a whole import) makes the map the default.
    assert source.index('if phase in ("start", "tiles"):') < source.index("GameDefaultMap=")


def test_setup_world_merges_its_parts():
    pytest.importorskip("math")
    spec = importlib.util.spec_from_file_location("setup_world_plain", UNREAL / "setup_world.py")
    text = (UNREAL / "setup_world.py").read_text()
    assert spec and "def merge_parts(parts: list[dict]) -> dict:" in text
    # The merge as setup_world writes it, run on its own (setup_world imports unreal).
    namespace: dict = {}
    start = text.index("#: The numbers a batch adds up")
    end = text.index("def parts_dir()")
    exec("import math\n" + text[start:end], namespace)
    merge = namespace["merge_parts"]
    a = {"meshes": 3, "static_colliders": 2, "collision_triangle_audit": [{"tile": "a"}], "lo": [0, 0, 0], "hi": [1, 1, 1],
         "spawn_gltf_m": None}
    b = {"meshes": 4, "static_colliders": 1, "collision_triangle_audit": [{"tile": "b"}], "lo": [-1, 0, 0], "hi": [2, 1, 1],
         "spawn_gltf_m": [1, 2, 3]}
    out = merge([a, b])
    assert out["meshes"] == 7 and out["static_colliders"] == 3
    assert out["lo"] == [-1, 0, 0] and out["hi"] == [2, 1, 1] and out["spawn_gltf_m"] == [1, 2, 3]
    with pytest.raises(ValueError):
        merge([a, a])


def test_phase_tiles_picks_the_batch():
    text = (UNREAL / "setup_world.py").read_text()
    namespace: dict = {}
    start = text.index("PHASES = (")
    end = text.index("#: The numbers a batch adds up")
    exec("import os\n" + text[start:end], namespace)
    pick = namespace["phase_tiles"]
    manifest = {"tiles": tiles(5)}
    assert pick(manifest, "all", None) == manifest["tiles"]
    assert pick(manifest, "start", "x") == [] and pick(manifest, "finish", None) == []
    assert [f"{t['ix']}:{t['iz']}" for t in pick(manifest, "tiles", "-9:-4;-7:-4")] == ["-9:-4", "-7:-4"]
    with pytest.raises(ValueError):
        pick(manifest, "tiles", "99:99")
    with pytest.raises(ValueError):
        pick(manifest, "tiles", None)


def test_pictures_are_shared_and_ground_wears_them():
    setup = (UNREAL / "setup_world.py").read_text()
    assert 'PICTURES = "/Game/KerbsideRuntime/Pictures"' in setup and "consolidate_assets" in setup
    assert setup.count("share_pictures(folder)") == 2   # a tile's pictures, and its rooms'
    ground = (UNREAL / "ground_setup.py").read_text()
    assert 'GROUND_MASTER = "M_KerbsideGround7"' in ground and 'PICTURE_PARAMETER = "Picture"' in ground
    assert "MaterialExpressionTextureSampleParameter2D" in ground
    assert "self.pictured_material(master, picture_of(component.get_material(i)), kind, scored == \"walk\", scored in POURED, scored == COARSE)" in ground


def test_base_colour_parameter_is_found_by_name():
    ground = (UNREAL / "ground_setup.py").read_text()
    namespace: dict = {}
    start = ground.index("def base_colour_parameter")
    end = ground.index("def picture_of")
    exec('BASE_COLOUR_NAMES = ("basecolortexture", "basecolor", "diffuse", "albedo")\n' + ground[start:end], namespace)
    pick = namespace["base_colour_parameter"]
    assert pick(["NormalTexture", "BaseColorTexture"]) == "BaseColorTexture"
    assert pick(["Base Color"]) == "Base Color"
    assert pick(["NormalTexture"]) is None


def test_the_exporter_draws_and_keeps_the_pages_pictures():
    source = (UNREAL / "export_tiles.mjs").read_text()
    assert 'from "@napi-rs/canvas"' in source
    assert 'createElement: (tag) => (tag === "canvas" ? pictureCanvas()' in source
    # A material's picture: its own bucket, its transform in the uvs, a name by its pixels.
    for text in ("let map = pictureOf(material);", "bakePictureUv(g, map);", "t.name = `kx_${pictureHash(map.image)}`;",
                 "maxTextureSize: DRAWN_MAX_PX", "alphaTest: bucket.material?.alphaTest || (!glass && bucket.map && cutsPicture(bucket.material, bucket.map) ? 0.5 : 0)",
                 "await Promise.all(pictureLoads)"):
        assert text in source
    assert "parser.loadTexture = () => Promise.resolve(blankPicture())" not in source
    package = (UNREAL / "package.json").read_text()
    assert '"@napi-rs/canvas"' in package


def test_unreal_plays_with_the_apps_keys():
    cpp = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    header = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideWorldActors.h").read_text()
    for key, action in (("F", "ToggleView"), ("Enter", "UseVehicle"), ("SpaceBar", "JumpUp"), ("LeftShift", "SprintOn"),
                        ("Slash", "ToggleControls")):
        assert f"BindKey(EKeys::{key}, IE_Pressed, this, &AKerbsideWalker::{action})" in cpp
    # The app's keys only: weather, wind and characters are not keys (developer commands).
    for gone in ("EKeys::K,", "EKeys::J,", "EKeys::V,", "EKeys::C,", "EKeys::E,"):
        assert gone not in cpp
    # Behind the walker from the start, the arrows steering it as the app's do.
    assert "ShoulderCamera->SetAutoActivate(true);" in cpp and "Camera->SetAutoActivate(false);" in cpp
    assert "bUseControllerRotationYaw = false;" in cpp and "AKerbsideWalker::WalkTurn" in cpp
    # Escape and the left button are the screen's own (KerbsidePhone.cpp): Escape frees the pointer and
    # takes it back, a click on a button presses it, and one on nothing goes back to looking about.
    screen = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsidePhone.cpp").read_text()
    assert "WasInputKeyJustPressed(EKeys::Escape)" in screen and "WasInputKeyJustPressed(EKeys::LeftMouseButton)" in screen
    assert "SetShowMouseCursor(true)" in screen and "FInputModeGameAndUI" in screen and "FInputModeGameOnly" in screen
    assert "HUDClass = AKerbsideHUD::StaticClass();" in cpp and "class KERBSIDEWORLD_API AKerbsideHUD" in header
    traffic = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideTraffic.cpp").read_text()
    assert "WasInputKeyJustPressed(EKeys::Enter)" in traffic and "EKeys::E)" not in traffic


def test_walk_turn_matches_the_page():
    """AKerbsideWalker::WalkTurn is module 26's walkTurn: the same numbers."""
    page = (ROOT / "src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js").read_text()
    for text in ("const WALK_TURN_RADIUS_S = 0.3;", "const WALK_TURN_RADIUS_MIN_M = 0.4;", "const WALK_TURN_RADIUS_MAX_M = 2.0;",
                 "const WALK_TURN_RATE_MAX = 3.3;", "const WALK_STEP_TURN_RATE = 4.7;", "const WALK_BACK_TURN_RATE_SLOW = 7.8;"):
        assert text in page
    cpp = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    assert "FMath::Clamp(.3f * V, .4f, 2.f)" in cpp and "Rate > 3.3f" in cpp and "FMath::RadiansToDegrees(4.7f)" in cpp


# --- surfaces_setup: the city's colours (vertex colour x picture x tint) -------------------------

def _surfaces():
    import importlib.util
    spec = importlib.util.spec_from_file_location("surfaces_setup", ROOT / "tools/unreal/surfaces_setup.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_surfaces_change_only_a_tiles_own_materials():
    s = _surfaces()
    assert s.own_tile_material("/Game/KerbsideRuntime/Tiles/City_r1/tile_0_0/tile_0_0/Materials/house_shell.house_shell")
    assert not s.own_tile_material("/Game/KerbsideRuntime/Ground/M_KerbsideGround2.M_KerbsideGround2")
    assert not s.own_tile_material("/Game/KerbsideRuntime/Interiors/M_KerbsideGlass.M_KerbsideGlass")
    for kept in ("foliage:model_round", "tree:trunk_x", "tree:model:round|2", "water", "grass"):
        assert s.kept(kept)
    # ("street", "tree_grate" and "waterworks" have those words in them and are not them: every
    # lamp post, tree grate and drain cover stood there white.)
    for dressed in ("house_shell", "building", "fence:board", "furniture:sign_plate", "door:wood", "furniture:street_light",
                    "furniture:tree_grate", "tree_pit_soil", "waterworks:gutter", "plain_room_floor", "inside:bedroom"):
        assert not s.kept(dressed), dressed


def test_surface_looks_are_shared_and_read_interchange_names():
    s = _surfaces()
    assert s.pick(["Base Color Factor", "Emissive"], s.TINT_NAMES) == "Base Color Factor"
    assert s.pick(["RoughnessFactor", "MetallicFactor"], s.ROUGH_NAMES) == "RoughnessFactor"
    # A texture's own settings are not a colour: (1, 1, 0), its tiling, made every white sign yellow.
    assert s.pick(["BaseColorTexture_TilingMethod", "SheenColorFactor"], s.TINT_NAMES) is None
    assert s.pick(["MetallicRoughnessTexture_TexCoord"], s.ROUGH_NAMES) is None
    a = s.look_key("M_KerbsideSurface", "/Game/P/kx_1", (0.5, 0.5, 0.5), 0.8, 0.0)
    assert a == s.look_key("M_KerbsideSurface", "/Game/P/kx_1", (0.5004, 0.5, 0.5), 0.8, 0.0)
    assert a != s.look_key("M_KerbsideSurface", "/Game/P/kx_1", (0.6, 0.5, 0.5), 0.8, 0.0)
    assert a.startswith("MI_KerbsideSurface_")


def test_setup_world_dresses_surfaces_and_places_the_live_city():
    text = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert "dresser = surfaces_setup.Surfaces(manifest)" in text and '"surfaces": dresser.report()' in text
    assert "dresser.dress(component, surfaces, [str(s.material_slot_name) for s in slots])" in text
    assert "live_city_setup.place_live_city(world_now, import_yaw=yaw, signals=" in text


def test_models_are_unpacked_for_unreal():
    text = (ROOT / "tools/unreal/unpack_models.mjs").read_text()
    for ext in ("EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp"):
        assert ext in text
    assert "unpacked(Path(entry[\"source\"]))" in (ROOT / "tools/unreal/live_city_setup.py").read_text()
    assert "unpack_live_models()" in (ROOT / "tools/unreal/import_world.py").read_text()


def test_sidewalk_squares_match_the_exporter():
    ground = (ROOT / "tools/unreal/ground_setup.py").read_text()
    exporter = (ROOT / "tools/unreal/export_tiles.mjs").read_text()
    assert "SQUARES_BLOCK = 32\n" in ground and "SQUARES_BLOCK = 32, SQUARES_WRAP = 1024;" in exporter
    # (An export made before the two sets of uvs still has its flag read.)
    assert "UV.x - 2048.0" in ground and "0.9144" in ground
    assert '(spec.get("near") or {}).get("scored")' in ground and 'scored == "walk", scored in POURED' in ground


def test_a_long_export_can_resume():
    text = (ROOT / "tools/unreal/export_tiles.mjs").read_text()
    assert 'process.argv.includes("--resume")' in text
    assert "writeFileSync(partial, JSON.stringify({ ...manifest, skins }))" in text
    assert "/^--[a-z-]+=/.test(a)" in text   # --only=x:z is --only x:z, never the whole city
    assert "before.surfaces" in text
    assert "roomPlan?.byTile?.delete(key)" in text and "pictureLoads.length = 0" in text


# --- polish 12-21: camera, trees, people, crossings, grain, signs ---------------------------------

def _plain(name):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, ROOT / f"tools/unreal/{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_the_view_turns_gently():
    body = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    head = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideWorldActors.h").read_text()
    assert "Boom->bEnableCameraRotationLag = true;" in body and "AddControllerYawInput(Value * LookSensitivity);" in body
    assert "float LookSensitivity = .45f;" in head and 'TEXT("KerbsideLook=")' in body


def test_the_pages_trees_stay_and_wear_their_own_leaves(monkeypatch):
    monkeypatch.delenv("KERBSIDE_ENGINE_TREES", raising=False)
    assert _plain("vegetation_setup").engine_sample_paths("model:round") == []
    text = (ROOT / "tools/unreal/foliage_setup.py").read_text()
    assert "own_instance(kind, instances[kind], component.get_material(i))" in text


def test_people_wear_the_apps_crowd():
    people = _plain("people_setup")
    assert people.clip_of("Walk") == "Walk" and people.clip_of("male_01_Anim_Run") == "Run" and people.clip_of("Mesh") is None
    live = _plain("live_city_setup")
    block = live.config_block([], {}, people=["/Game/KerbsideRuntime/People/male_01/male_01.male_01"])
    assert '+PeopleMeshes="/Game/KerbsideRuntime/People/male_01/male_01.male_01"' in block
    cpp = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLiveCity.cpp").read_text()
    # Their own idle, walk and run, blended by the pace they go at (KerbsideGaitAnim).
    assert "Body->SetAnimInstanceClass(UKerbsideGaitAnim::StaticClass());" in cpp and "Gait->Speed = SpeedCm;" in cpp
    assert (ROOT / "tools/unreal/build_crowd_outfits.mjs").exists()


def test_ground_takes_the_pages_photographs_and_cuts_alpha_as_it_does():
    text = (ROOT / "tools/unreal/ground_setup.py").read_text()
    for piece in ("float3 D = lerp(C, C * (C2 / M), 0.35) / M;", "clamp(D, 0.0, 2.5), Detail)", "saturate((PA - 0.4) * 5.0)",
                  'GROUND_MASTER = "M_KerbsideGround7"', 'PAINT_MASTER = "M_KerbsidePaint7"'):
        assert piece in text, piece
    namespace = {}
    start = text.index("NEAR_OF = (")
    exec(text[text.index("NEAR_KINDS = {"):text.index("#: The page's blend")], namespace)
    near = namespace["near_kind"]
    assert near("road") == "asphalt" and near("crossing:geometry") == "road-paint" and near("walk_fill_underlay") == "concrete"
    # Every paint on a road is worn; the small ones less, so that they are still read.
    assert {near(s) for s in ("crossing", "marking", "bike", "busway", "bus_zone:fill", "tunnel_marking")} == {"road-paint"}
    assert {near(s) for s in ("parking_bays", "furniture:road_legend", "furniture:bus_zone", "bus_zone:border")} == {"road-paint-fine"}
    assert near("parking_lot") == "asphalt" and near("park") == "lawn" and near("bus_zone:pad") == "concrete"
    assert "(Finish > 1.1 ? 0.45 : 1.0)" in text and 1.1 < namespace["FINISH"]["road-paint-fine"] < 1.5
    assert near("tree_pit_soil") == "soil" and near("house_shell") is None and start > 0
    for kind, (photo, *_rest) in namespace["NEAR_KINDS"].items():
        assert (ROOT / f"docs/textures/near/{photo}-color.jpg").exists(), kind


def test_signs_are_cut_out_and_one_sided():
    s = _surfaces()
    assert s.is_sign("furniture:sign_plate") and s.is_sign("storefront_sign") and not s.is_sign("fence:board")
    text = (ROOT / "tools/unreal/surfaces_setup.py").read_text()
    assert "_master(SIGN, True, two_sided=False, flat=flat, weather=weather, white=SIGN_WHITE" in text and "material.get_blend_mode()" in text


def test_an_awnings_cloth_is_seen_whichever_way_its_front_runs():
    # (Awning cloth, canopies and a sign's box go by the same name as its words; one-sided, all those on a front whose
    # outline runs the other way were missing, and white letters hung on a cream wall.)
    s = _surfaces()
    assert s.sign_master("storefront_sign", cut=False, pictured=False) == s.SOLID       # cloth of one colour
    assert s.sign_master("storefront_sign", cut=False, pictured=True) == s.BOARD        # stripes; a painted board
    assert s.sign_master("storefront_sign", cut=True, pictured=True) == s.SIGN          # letters: never read mirrored
    assert s.sign_master("furniture:sign_plate", cut=False, pictured=False) == s.SIGN
    assert s.sign_master("furniture:billboard", cut=False, pictured=True, lit=0.45) == s.SIGN
    assert s.sign_master("furniture:billboard", cut=False, pictured=False, lit=0.0) is None
    assert s.sign_master("fence:board", cut=True, pictured=True) is None


def test_chain_link_has_its_wires_worked_out_and_its_posts_do_not():
    import surfaces_setup as s
    for wire in ("fence:chainlink", "fence:chainlink|property", "fence:court", "fence_court", "fence_chainlink1", "fence_chainlink_property"):
        assert s.WIRE_SURFACE.match(wire), wire
    for other in ("fence:chainlink_post|property", "fence_chainlink_rail_property", "fence:board", "court", "court_line"):
        assert not s.WIRE_SURFACE.match(other), other
    # The export's picture, the page's shader and Unreal's: one spacing of wires, one thickness.
    export, page = (ROOT / "tools/unreal/export_tiles.mjs").read_text(), next((ROOT / "src/smc/renderer/page/module").glob("17-*.js")).read_text()
    assert f"WIRE_REPEAT = {s.WIRE_REPEAT}, WIRE_TILE_M = WIRE_REPEAT / 14.142" in export
    assert f"kbCW = {s.WIRE_HALF};" in page and abs(s.WIRE_SPACING_CM - 5.0) < 1e-6
    # As much of the sheet is wire however far off it is and wherever the pixel falls: the share the shader works out, averaged.
    from math import floor
    half = s.WIRE_HALF
    upto = lambda x: floor(x) * 2 * half + min(max(x - floor(x) - (0.5 - half), 0), 2 * half)  # noqa: E731
    for wide in (0.05, 0.3, 0.9, 1.7, 6.0):
        shares = [(upto(q / 97 + wide / 2) - upto(q / 97 - wide / 2)) / wide for q in range(97)]
        assert abs(sum(shares) / 97 - 2 * half) < 0.01 and min(shares) >= 0 and max(shares) <= 1.0001, wide
    # Nothing in it changes from one frame to the next, and it is never cut out: that was the frosted glass.
    assert "StateFrame" not in s.WIRE_HLSL and "SvPosition" not in s.WIRE_HLSL and "< " not in s.WIRE_HLSL
    source = (ROOT / "tools/unreal/surfaces_setup.py").read_text()
    made = source[source.index("def wire_master"):source.index("def _values(")]
    assert "BLEND_TRANSLUCENT" in made and '("output_translucent_velocity", True)' in made and "BLEND_MASKED" not in made
    import ground_setup
    assert ground_setup.nanite_policy("fence:chainlink|property", None, True, "") is False and ground_setup.nanite_policy("fence:chainlink_post", None, True, "") is True
    text = (ROOT / "tools/unreal/surfaces_setup.py").read_text()
    assert "self.board = _master(BOARD, False, flat=flat, weather=weather, white=SIGN_WHITE" in text


def test_people_stand_on_the_ground_not_roofs():
    cpp = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLiveCity.cpp").read_text()
    # Only what was imported to be walked on counts; a roof, an awning or a parked car over them is looked through.
    assert 'kerbside.traversal:walk_on' in cpp and "FindGround" in cpp and "AddIgnoredActor" in cpp


def test_the_import_fetches_the_apps_crowd_from_the_store():
    text = (ROOT / "tools/unreal/import_world.py").read_text()
    assert '"build_crowd_outfits.mjs"), "--store"' in text
    builder = (ROOT / "tools/unreal/build_crowd_outfits.mjs").read_text()
    assert "crowd/current.json" in builder and 'file.includes("..")' in builder


def test_scene_pieces_are_catalogued_for_the_import():
    import json

    def find(node):
        if isinstance(node, dict):
            if isinstance(node.get("prefix"), dict):
                return node["prefix"]
            for value in node.values():
                hit = find(value)
                if hit is not None:
                    return hit
        return None

    prefixes = find(json.loads((ROOT / "docs/object-catalogue.json").read_text()))
    assert prefixes is not None and prefixes.get("scene:") == "building.facade_detail"


def test_the_bay_has_its_waves_and_a_seawall_at_its_edge():
    water = (ROOT / "tools/unreal/water_setup.py").read_text()
    assert "lib.set_chop(actor," in water and "self.build_shore(actors)" in water
    assert "shore.add_wall(points, bottom, 70.0)" in water and 'SEAWALL = "M_KerbsideSeawall"' in water
    plugin = ROOT / "unreal/Plugins/KerbsideWorld"
    waves = (plugin / "Source/KerbsideWorld/Private/KerbsideWaterWaves.cpp").read_text()
    assert "Waves->RecomputeWaves(" in waves and "Body->SetWaterWaves(Waves);" in waves
    shore = (plugin / "Source/KerbsideWorld/Private/KerbsideShore.cpp").read_text()
    assert "const FVector2D Land(Along.Y, -Along.X);" in shore
    assert '"Water"' in (plugin / "Source/KerbsideWorld/KerbsideWorld.Build.cs").read_text()
    export = (ROOT / "tools/unreal/export_tiles.mjs").read_text()
    assert "shoreRuns({ isSea: sample.isSea" in export
    assert 'if (surface === "water") return;' in export and '"water" || surface === "beach"' not in export
    page = (ROOT / "src/smc/renderer/page/module/02-reconstructed-world-objects.js").read_text()
    assert "groundY: (x, z) => terrainHeightAt(x, z)," in page and "sandAt: (x, z) => nearBeach(x, z)" in page


def test_a_person_is_one_mesh_and_the_people_can_be_refreshed_alone():
    builder = (ROOT / "tools/unreal/build_crowd_outfits.mjs").read_text()
    assert "into.addPrimitive(prim)" in builder and "merged: true" in builder
    refresh = _plain("refresh_people_water")
    text = "[/Script/KerbsideWorld.KerbsideLiveCity]\nA=1\n!PeopleMeshes=ClearArray\n+PeopleMeshes=\"/Game/old.old\"\nB=2\n"
    out = refresh.people_block(text, ["/Game/P/a.a", "/Game/P/b.b"])
    assert out == '[/Script/KerbsideWorld.KerbsideLiveCity]\nA=1\n!PeopleMeshes=ClearArray\n+PeopleMeshes="/Game/P/a.a"\n+PeopleMeshes="/Game/P/b.b"\nB=2\n'
    with pytest.raises(ValueError):
        refresh.people_block("[x]\nA=1\n", ["/Game/P/a.a"])
    cpp = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideGaitAnim.cpp").read_text()
    # (Six folders up: an outfit lies two deeper than the person it is on; tested in Unreal, FKerbsideActs.)
    assert "for (int32 Up = 0; Up < 6" in cpp and "Sequence->GetSkeleton() == Mesh->GetSkeleton()" in cpp


def test_people_are_imported_whole_and_again_when_their_outfit_changes():
    build = (ROOT / "tools/unreal/build_crowd_outfits.mjs").read_text()
    # A shape that moves nothing is a list with no data, and Unreal drops the part it is on.
    assert "prim.removeTarget(target)" in build and "cutCovered(prim, mask)" in build
    people = (ROOT / "tools/unreal/people_setup.py").read_text()
    assert "get_num_sections(mesh, 0)" in people and "SOURCE_TAG) == made_from" in people
    source = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    assert "SoleCm(Body)" in source


def test_skin_under_clothes_is_cut_and_what_is_beside_it_drawn_in(tmp_path):
    node = shutil.which("node")
    if node is None or not any((ROOT / at / "node_modules/@gltf-transform/core").exists() for at in (".", "tools/unreal")):
        pytest.skip("node and gltf-transform are needed")
    # (The function alone: the script it is in builds everyone when run.)
    text = (ROOT / "tools/unreal/build_crowd_outfits.mjs").read_text()
    body = text[text.index("const TUCK_M"):text.index("const io = new NodeIO()")].replace("export function", "function")
    script = ROOT / "tools/unreal" / f".cut-{tmp_path.name}.mjs"
    script.write_text('import { Document } from "@gltf-transform/core";\n' + body + """
const doc = new Document(), buffer = doc.createBuffer();
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const prim = doc.createPrimitive()
  .setAttribute("POSITION", acc("VEC3", new Float32Array([0,0,0, 1,0,0, 0,0,1, 1,0,1])))
  .setAttribute("NORMAL", acc("VEC3", new Float32Array([0,1,0, 0,1,0, 0,1,0, 0,1,0])))
  .setAttribute("_COVER0", acc("SCALAR", new Float32Array([4, 4, 4, 0])))
  .setAttribute("_COVER1", acc("SCALAR", new Float32Array([0, 0, 0, 0])))
  .setIndices(acc("SCALAR", new Uint16Array([0,1,2, 1,3,2])));
const other = cutCovered(prim, [2, 0]), cut = cutCovered(prim, [4, 0]);
console.log(JSON.stringify({ other, cut, left: [...prim.getIndices().getArray()], y: [0,1,2,3].map((i) => +prim.getAttribute("POSITION").getElement(i, [])[1].toFixed(3)) }));
""")
    try:
        out = json.loads(subprocess.run([node, str(script)], capture_output=True, text=True, check=True).stdout)
    finally:
        script.unlink()
    assert out == {"other": 0, "cut": 1, "left": [1, 3, 2], "y": [0, -0.012, -0.012, 0]}


def test_no_unreal_script_uses_a_name_it_does_not_have():
    # They run only inside Unreal, minutes into an import: a name lost in an edit is found here.
    import builtins
    import dis
    import types

    def codes(code):
        yield code
        for const in code.co_consts:
            if isinstance(const, types.CodeType):
                yield from codes(const)
    lost = []
    for path in sorted((ROOT / "tools/unreal").glob("*.py")):
        top = compile(path.read_text(), str(path), "exec")
        every = [(code, i) for code in codes(top) for i in dis.get_instructions(code)]
        have = {i.argval for code, i in every if i.opname == "STORE_GLOBAL" or (code is top and i.opname == "STORE_NAME")}
        have |= set(dir(builtins)) | {"__file__", "__annotations__", "__conditional_annotations__"}
        lost += [f"{path.name}: {i.argval}" for _, i in every if i.opname in ("LOAD_GLOBAL", "LOAD_NAME") and i.argval not in have]
    assert not lost, lost


def test_a_cut_out_is_told_from_glass_by_the_export_not_by_unreal(tmp_path):
    # With Substrate on, Interchange brings both in as translucent: every sign was kept as glass.
    import struct
    import types
    s = _surfaces()
    text = json.dumps({"materials": [{"name": "furniture:sign_plate|a1", "alphaMode": "MASK"}, {"name": "window", "alphaMode": "BLEND"}, {"name": "walk"}, {"name": "fence:chainlink|property", "alphaMode": "MASK"}]}).encode()
    text += b" " * (-len(text) % 4)
    glb = tmp_path / "tile.glb"
    glb.write_bytes(struct.pack("<4sII", b"glTF", 2, 20 + len(text)) + struct.pack("<I4s", len(text), b"JSON") + text)
    assert s.cut_out_names(glb) == {"furniture:sign_plate", "fence:chainlink"}
    s.unreal = types.SimpleNamespace(BlendMode=types.SimpleNamespace(BLEND_OPAQUE=0, BLEND_MASKED=1))
    glass = types.SimpleNamespace(get_blend_mode=lambda: 7)
    s.learn(glb)
    assert not s.see_through(glass, "furniture:sign_plate") and s.see_through(glass, "window")
    assert not s.see_through(glass, "fence:chainlink|property") and s.WIRE_SURFACE.match("fence:chainlink|property")     # (a property's net: docs/202)
    setup = (ROOT / "tools/unreal/setup_world.py").read_text()
    assert setup.count("surfaces_setup.learn(source)") == 2      # the tiles and the rooms
