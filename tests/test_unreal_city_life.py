"""Night lamps, the globe, trees by species, NPC lanes and spots, rooms behind windows (Unreal)."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UNREAL = ROOT / "tools/unreal"
NODE = shutil.which("node")
PLUGIN = ROOT / "unreal/Plugins"


def module(name: str, monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", types.ModuleType("unreal"))
    spec = importlib.util.spec_from_file_location(name, UNREAL / f"{name}.py")
    found = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(found)
    return found


def node(script: str) -> dict:
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=UNREAL, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout.strip().splitlines()[-1])


# ---- night lighting ------------------------------------------------------------------------

def test_lamps_light_from_dusk_to_dawn_and_the_cpp_uses_the_same_curve(monkeypatch):
    light = module("lighting_setup", monkeypatch)
    assert light.night_for(30) == 0 and light.night_for(-10) == 1
    assert 0 < light.night_for(-1) < 1
    assert light.night_for(-1) == pytest.approx(0.5)              # half way between +2 and -4
    source = (PLUGIN / "KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    body = source.split("float AKerbsideStreetLights::NightFor")[1].split("\n}\n")[0]
    assert "(OffAbove - SunElevationDegrees) / (OffAbove - FullBelow)" in body and "T * T * (3.f - 2.f * T)" in body
    assert "r.MegaLights.EnableForProject" in source and "SetCastShadows(bShadows)" in source
    assert "IsUsedAsAtmosphereSunLight()" in source
    # (Off: it traces in hardware only, which is off here, so it lit nothing and said so in red.)
    assert "r.MegaLights.EnableForProject=False" in (UNREAL / "install_runtime.py").read_text()
    assert light.lamp_colour(0xffd9a0) == pytest.approx((1.0, 0xd9 / 255, 0xa0 / 255))
    assert light.to_world_cm(1, 2, 3) == (100, 300, 200)


def test_tile_extras_are_checked_against_the_manifest(tmp_path, monkeypatch):
    light = module("lighting_setup", monkeypatch)
    (tmp_path / "x.json").write_text(json.dumps({"lamps": [[0, 5, 0, 1, 8000]], "trees": [], "spots": []}))
    import hashlib
    good = {"extras": {"file": "x.json", "sha256": hashlib.sha256((tmp_path / "x.json").read_bytes()).hexdigest()}}
    assert light.tile_extras(good, tmp_path)["lamps"][0][1] == 5
    assert light.tile_extras({}, tmp_path) == {"lamps": [], "trees": [], "spots": []}
    with pytest.raises(ValueError, match="Stale"):
        light.tile_extras({"extras": {"file": "x.json", "sha256": "0"}}, tmp_path)


# ---- Cesium ----------------------------------------------------------------------------------

def test_the_corridor_cut_is_the_outline_of_the_tiles_union(monkeypatch):
    cesium = module("cesium_setup", monkeypatch)
    square = lambda ix, iz: {"x0": ix * 250, "x1": ix * 250 + 250, "z0": iz * 250, "z1": iz * 250 + 250}  # noqa: E731
    l_shape = [square(0, 0), square(1, 0), square(0, 1)]
    rings = cesium.outline_rings(l_shape)
    assert len(rings) == 1 and len(rings[0]) == 6                 # an L has six corners
    ring = [square(x, z) for x in range(3) for z in range(3) if (x, z) != (1, 1)]
    assert sorted(len(r) for r in cesium.outline_rings(ring)) == [4, 4]   # outer square and the hole
    assert cesium.origin({"frame": {"mid_lon": -122.42, "mid_lat": 37.8}}) == {
        "longitude": -122.42, "latitude": 37.8, "height_m": cesium.GEOID_M}
    frame = {"mid_lon": -122.42, "mid_lat": 37.8, "metres_per_lon": 88000, "metres_per_lat": 111320}
    (lon, lat), = cesium.ring_lonlat([(88000, 111320)], frame)
    assert lon == pytest.approx(-121.42) and lat == pytest.approx(36.8)   # z is south


# ---- vegetation ------------------------------------------------------------------------------

def test_a_grown_species_stands_as_tall_as_the_measured_tree(monkeypatch):
    veg = module("vegetation_setup", monkeypatch)
    at, yaw, scale = veg.tree_transform([10, 2.5, -4, 30, 12.0, 3.0, "london_plane"], 600.0)
    assert at == (1000, -400, 250) and yaw == -30 and scale == pytest.approx(2.0)
    assert veg.asset_name("monterey cypress/old") == "SM_Tree_monterey_cypress_old"
    assert veg.surfaces_of_kind("palm") == {"tree:palm", "foliage:palm"}
    ground = module("ground_setup", monkeypatch)
    assert ground.nanite_policy("foliage:broadleaf", None, False, "vegetation.foliage") is True
    assert ground.preserve_area(["vegetation.foliage"]) and not ground.preserve_area(["vegetation.tree"])
    source = (PLUGIN / "KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    assert "Settings.ShapePreservation = bPreserveArea ? ENaniteShapePreservation::PreserveArea" in source


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_world_points_from_the_page():
    out = node("""
import { readFileSync } from "node:fs";
import * as W from "./world_points.mjs";
const catalogue = JSON.parse(readFileSync("../../docs/object-catalogue.json", "utf8"));
const turn = (deg, s) => { const r = deg * Math.PI / 180; return [Math.cos(r) * s, 0, -Math.sin(r) * s, 0, 0, s, 0, 0, Math.sin(r) * s, 0, Math.cos(r) * s, 0, 5, 1, 7, 1]; };
const frame = { mid_lon: -122.42, mid_lat: 37.8, metres_per_lon: 88000, metres_per_lat: 111320 };
console.log(JSON.stringify({
  bench: W.spotFor("bench", catalogue), shelter: W.spotFor("furniture:bus_shelter", catalogue), road: W.spotFor("road", catalogue), sign: W.spotFor("furniture:sign_plate", catalogue),
  yaw: W.yawScale(turn(30, 2)), tree: W.treeRecord(turn(0, 1), { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 9, z: 1 } }, "palm"),
  lanes: W.lanesFromWays([{ kind: "street", road_m: 14, points: [[-122.42, 37.8], [-122.419, 37.8]] },
    { kind: "sidewalk", walk_m: 2.4, points: [[-122.42, 37.8], [-122.42, 37.801]] }, { kind: "building", points: [] }], frame),
}));""")
    assert out["bench"]["uses"] == ["sit"] and out["road"] is None
    assert out["sign"] is None                                      # "read" alone is no place to go
    assert out["yaw"]["yaw"] == pytest.approx(30) and out["yaw"]["sx"] == pytest.approx(2)
    assert out["tree"][4] == 9 and out["tree"][6] == "palm"
    street, walk = out["lanes"]
    assert street["use"] == "vehicle" and street["lanes"] == 4 and street["points"][1][0] == pytest.approx(88)
    assert walk["use"] == "pedestrian" and walk["points"][1][1] == pytest.approx(-111.32)   # north is -z


# ---- NPC lanes and spots ---------------------------------------------------------------------

def test_lanes_and_profiles_agree_with_the_crowd_plugin(monkeypatch):
    crowd = module("crowd_setup", monkeypatch)
    tiles = [{"x0": 0, "x1": 250, "z0": 0, "z1": 250}]
    lanes = [{"use": "vehicle", "lanes": 2, "points": [[-10, 5], [10, 5]]}, {"use": "pedestrian", "lanes": 1, "points": [[900, 900], [901, 900]]}]
    assert crowd.lanes_in(lanes, tiles) == lanes[:1]
    assert crowd.profile_name({"use": "vehicle", "lanes": 2}) == "KerbsideVehicle2"
    assert crowd.profile_name({"use": "vehicle", "lanes": 1, "oneway": True}) == "KerbsideOneWay1"
    assert crowd.profile_name({"use": "cycle", "lanes": 1}) == "KerbsideCycle"
    source = (PLUGIN / "KerbsideCrowd/Source/KerbsideCrowd/Private/KerbsideCrowdActors.cpp").read_text()
    assert 'TEXT("Kerbside%s%d"), Lane.bOneWay ? TEXT("OneWay") : TEXT("Vehicle")' in source
    assert 'FName("KerbsideCycle") : FName("KerbsidePedestrian")' in source
    assert crowd.spot_groups([[0, 0, 0, 0, "furniture.bench", "sit"], [0, 0, 0, 0, "furniture.shelter", "shelter+sit"]]).keys() == {"sit", "shelter"}
    plugin = json.loads((PLUGIN / "KerbsideCrowd/KerbsideCrowd.uplugin").read_text())
    assert {"ZoneGraph", "SmartObjects", "StateTree", "MassCrowd"} <= {p["Name"] for p in plugin["Plugins"]}


def test_optional_plugins_are_opt_in(monkeypatch):
    install = module("install_runtime", monkeypatch)
    assert install.optional_plugins({}) == ([], [])
    assert install.optional_plugins({"KERBSIDE_CROWD": "1"}) == (["KerbsideCrowd"], ["KerbsideCrowd"])
    assert install.optional_plugins({"KERBSIDE_CESIUM_PLUGIN": "1"}) == ([], ["CesiumForUnreal"])


# ---- rooms behind windows --------------------------------------------------------------------

def test_a_view_through_a_window_meets_the_room_behind_it(monkeypatch):
    rooms = module("interiors_setup", monkeypatch)
    wall = (0.0, -1.0, 0.0)                       # the wall faces -Y (north); the room lies at +Y
    face, depth = rooms.window_room_face((100.0, 0.0, 150.0), (0.0, -1.0, 0.0), wall)   # looking straight in
    assert face == "back" and depth == pytest.approx(1.0)
    face, _ = rooms.window_room_face((100.0, 0.0, 150.0), (0.0, -0.3, 0.95), wall)       # from above, looking down
    assert face == "floor"
    face, _ = rooms.window_room_face((100.0, 0.0, 150.0), (0.0, -0.3, -0.95), wall)      # from below
    assert face == "ceiling"
    for value in rooms.ROOM_CM:
        assert str(value) in rooms.WINDOW_HLSL


def test_every_window_gets_clear_glass_and_only_office_glass_a_painted_room(monkeypatch):
    rooms = module("interiors_setup", monkeypatch)
    for surface in ("window", "house_window", "glass:window", "canonical_window", "storefront", "window|7"):
        assert rooms.glass_for(surface) == "glass", surface
    assert rooms.glass_for("curtain_wall") == "room"
    assert rooms.glass_for("building") is None and rooms.glass_for("window_frame") is None
    source = (UNREAL / "interiors_setup.py").read_text()
    assert "def furnish" not in source and "model_for" not in source      # the rooms come in the tiles


def test_exporter_builds_the_pages_own_shells_and_rooms():
    source = (UNREAL / "export_tiles.mjs").read_text()
    main = source.split("async function main()")[1]
    # Shells before anything is cut (they hide the blocks they replace); rooms tile by tile after.
    assert main.index("await settleFurniture(k);") < main.index("await buildShells(") < main.index("const roots = GROUPS")
    assert main.index("cutRoot(root);") < main.index("await roomsByTile(")
    shells = source.split("async function buildShells")[1].split("\n}\n")[0]
    assert "R.buildHomeShell(e)" in shells and "R.buildInterior" not in shells
    rooms = source.split("async function roomsByTile")[1].split("\n}\n")[0]
    for call in ("R.buildInterior(e)", "e.generatedInteriorPending", "R.syncPlainRooms(e)", 'cut(e.homeShell.group, "shell", tile)',
                 'cut(e.interior.group, "room", tile)', "R.removeInterior(e)", "await written(tile)", "plain.userData.exportSkip"):
        assert call in rooms, call
    assert "if (!roomGroups.includes(root)) { cutRoot(root);" in main and "root !== doorRoot) letGo(root)" in main and "rooms: roomStats" in main
    # Each building's rooms within a triangle budget, the smallest pieces out first; the models'
    # pictures never read (Node draws none, and they held gigabytes).
    assert "roomBudget(THREE_REAL, e.interior.group" in rooms and "everything: shop" in rooms  # (room_budget.mjs)
    # Pictures are kept now (each named by its pixels, kx_<hash>), not dropped.
    assert "function exportedPicture(" in source and "kx_" in source
    # A shop's stand-in backdrop out where its real room is laid out (the page hides it there),
    # back in where it is not; a shop's glass exported see-through.
    assert "back.userData.exportSkip = true" in shells and "cut(e.exportBackdrop, null, tile)" in rooms
    assert '/storefront|glass/.test(bucket.surface)' in source
    assert "shopBackdrop: (e) =>" in (ROOT / "src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js").read_text()
    # Packed models' normalised attributes as plain floats; an instance's colour in its vertices.
    assert "a.normalized || !(a.array instanceof Float32Array)" in source and "o.getColorAt(i, tint)" in source and "tinted(copy, tint, material_of(o))" in source
    # The store's dressed interiors are read through, as the site reads them at /store/.
    assert 'name.startsWith("store/")' in source and "build/store-cache" in source
    page = (ROOT / "src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js").read_text()
    assert "window.kerbsideRoomBuild = {" in page and "homeShellGroup, interiorGroup" in page and "removeInterior," in page


def test_importer_wires_the_city_life_modules():
    source = (UNREAL / "setup_world.py").read_text()
    for call in ("lighting.place(actors, tile, extras)", "vegetation.plant(actors, tile, extras, tile_actors)",
                 "interiors.dress_windows(component, surfaces, tile)", "crowd_setup.place(actors, world_now",
                 "cesium_setup.place(actors, manifest)"):
        assert call in source, call
    # (The crowd is placed in the import's finish, before that part's own save.)
    assert source.index("crowd_setup.place(") < source.rindex("levels.save_current_level()")
    streaming = (UNREAL / "streaming_setup.py").read_text()
    assert "lamps |trees |rooms |spots" in streaming


def test_hard_ground_tree_pits_are_lifted_once():
    """A tree pit cut in hard paving is laid at its small offset; the ground pass lifts it onto the
    hill. Lifted at build time too, the Marina's pits hung at twice the ground's height."""
    src = (ROOT / "src/smc/renderer/page/module/18-inside-the-parks-playgrounds-dog.js").read_text()
    assert "hardPits.positions.push(x, TREE_HARD_OPENING_Y, z)" in src
    assert "groundLiftAt(x, z) + TREE_HARD_OPENING_Y" not in src


def test_the_freeze_walk_walks():
    """The keys say 0 every frame, after the tour has said to walk: the walk stood still."""
    from pathlib import Path
    cpp = (Path(__file__).parents[1] / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    # (The tour's own walk comes before whatever else the keys are doing, a pop-up's arrows or walking; only a key that the
    # tour itself presses, Kerbside.Press W, is heard.)
    assert "MoveForward(float Value) { ForwardHeld = Tour.Num() && FMath::Abs(Value) < .1f ? TourWalk : " in cpp
    assert "TourWalk = bHeldUp ? 0.f : Stop.Walk;" in cpp


def test_a_busways_red_lanes_are_paint_like_a_bike_lane():
    """Van Ness's rapid-transit lanes (module 14) are a surface of the export: one the importer did not know stopped a whole area."""
    from smc.world import catalogue

    found = catalogue.load(ROOT / "docs/object-catalogue.json")
    assert catalogue.archetype("busway", found) == catalogue.archetype("bike", found) is not None
