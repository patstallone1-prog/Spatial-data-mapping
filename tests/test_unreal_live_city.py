"""The web city's living city in Unreal (docs/146-unreal-live-city.md): the page's vehicle models
imported, the plugin's settings written in a block of their own, one AKerbsideLiveCity placed, and
the plugin's C++ talking to the sidecar (server/live) in the frame and on the port it serves."""

from __future__ import annotations

import importlib.util
import json
import os
import re
import subprocess
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"
HEADER = (PLUGIN / "Public/KerbsideLiveCity.h").read_text()
SOURCE = (PLUGIN / "Private/KerbsideLiveCity.cpp").read_text()


def load(monkeypatch, unreal=None):
    if unreal is None:
        monkeypatch.delitem(sys.modules, "unreal", raising=False)
        monkeypatch.setattr("builtins.__import__", _no_unreal(__import__))
    else:
        monkeypatch.setitem(sys.modules, "unreal", unreal)
    spec = importlib.util.spec_from_file_location("live_city_setup", ROOT / "tools/unreal/live_city_setup.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _no_unreal(real):
    def guarded(name, *args, **kwargs):
        if name == "unreal":
            raise ImportError("not in the editor")
        return real(name, *args, **kwargs)
    return guarded


def test_the_plan_imports_every_model_of_the_manifest_from_this_checkout(monkeypatch):
    setup = load(monkeypatch)
    assert setup.unreal is None, "the planning runs outside the editor"
    manifest = setup.load_manifest()
    plan = setup.import_plan(manifest)
    assert [p["model"] for p in plan] == sorted(manifest["models"])
    assert setup.missing_sources(plan) == []
    assert len({p["folder"] for p in plan}) == len(plan)
    assert all(p["folder"].startswith("/Game/KerbsideRuntime/Live/") for p in plan)
    assert all(p["yaw_offset"] == 90 for p in plan), "the page's models face -z"
    by = {p["model"]: p for p in plan}
    assert by["civic"]["vertex_colour"] and by["civic"]["paint_slot"] == "body"
    assert not by["bus"]["vertex_colour"] and by["bus"]["paint_slot"] == "paint-atlas"
    assert {"sedan", "economy"} <= set(by["civic"]["kinds"]) and "taxi" in by["sonata"]["kinds"]
    kinds = setup.kind_models(manifest)
    for kind in ("sedan", "suv", "taxi", "bus", "delivery_van", "pickup", "sports", "economy", "compact_ev"):
        assert kinds[kind] in manifest["models"], kind
    with pytest.raises(ValueError):
        setup.load_manifest(ROOT / "docs/city/rules.json")


def test_the_settings_block_is_its_own_and_names_the_plugins_properties(monkeypatch):
    setup = load(monkeypatch)
    models = [{"model": "civic", "meshes": ["/Game/KerbsideRuntime/Live/civic/body.body", "/Game/KerbsideRuntime/Live/civic/glass.glass"],
               "kinds": ["economy", "sedan"], "yaw_offset": 90.0, "paint_slot": "body"},
              {"model": "bus", "meshes": ["/Game/KerbsideRuntime/Live/bus/atlas.atlas"], "kinds": ["bus"], "yaw_offset": 90.0, "paint_slot": ""}]
    block = setup.config_block(models, {"sedan": "civic", "bus": "bus"}, url="http://127.0.0.1:8791", repo="/r e/po", import_yaw=0.0)
    assert block.startswith("[/Script/KerbsideWorld.KerbsideLiveCity]\n")
    assert 'SidecarUrl="http://127.0.0.1:8791"' in block and "RepoPath=/r e/po" in block and "ImportYaw=0.000000" in block
    assert '+Models=(Model="civic",Meshes=("/Game/KerbsideRuntime/Live/civic/body.body","/Game/KerbsideRuntime/Live/civic/glass.glass"),Kinds=("economy","sedan"),YawOffset=90.000000,PaintSlot="body")' in block
    assert 'PaintSlot="None"' in block
    assert block.count("ClearArray") == 4 and "!PeopleLooks=ClearArray" in block and "!PeopleMeshes=ClearArray" in block and '+KindModels=(Kind="sedan",Model="civic")' in block
    # Every key written is a property of AKerbsideLiveCity or of its structs.
    for key in ("SidecarUrl", "RepoPath", "ImportYaw", "Models", "KindModels"):
        assert re.search(rf"\b{key}\b", HEADER), key
    for field in ("Model", "Meshes", "Kinds", "YawOffset", "PaintSlot", "Kind"):
        assert re.search(rf"UPROPERTY\([^)]*\) [^;]*\b{field}\b", HEADER), field
    assert "UCLASS(Config=Game" in HEADER and "UPROPERTY(Config" in HEADER
    # Written beside the runtime's and the characters' blocks, never over them; again in place.
    other = "; BEGIN KERBSIDE MANAGED RUNTIME\n[/Script/KerbsideWorld.KerbsideWalker]\n+Roster=/Game/A.A\n; END KERBSIDE MANAGED RUNTIME\n"
    once = setup.managed("[/Script/EngineSettings.GeneralProjectSettings]\nProjectID=1\n\n" + other, block)
    twice = setup.managed(once, block.replace("8791", "8792"))
    assert other.strip() in twice and "ProjectID=1" in twice
    assert twice.count(setup.BEGIN) == 1 and "8792" in twice and "8791" not in twice
    with pytest.raises(ValueError):
        setup.managed(f"{setup.BEGIN}\nhalf a block", block)


def test_the_repository_is_written_only_when_the_plugin_cannot_find_it(monkeypatch, tmp_path):
    setup = load(monkeypatch)
    repo = tmp_path / "repo"
    (repo / "server/live").mkdir(parents=True)
    (repo / "server/live/serve.mjs").write_text("// sidecar")
    (repo / "unreal/Kerbside").mkdir(parents=True)
    assert setup.repo_for(repo / "unreal/Kerbside", root=repo) is None, "the plugin looks two folders up"
    (tmp_path / "elsewhere/Kerbside").mkdir(parents=True)
    assert setup.repo_for(tmp_path / "elsewhere/Kerbside", root=repo) == str(repo.resolve())
    # (And so does the C++.)
    assert 'TEXT("../..")' in SOURCE and "KERBSIDE_REPO" in SOURCE
    saved = tmp_path / "Saved"
    assert setup.import_yaw_from_report(saved) == 0.0
    (saved / "KerbsideValidation").mkdir(parents=True)
    (saved / "KerbsideValidation/import.json").write_text(json.dumps({"import_yaw": -90.0}))
    assert setup.import_yaw_from_report(saved) == -90.0


def test_one_live_city_is_placed_with_its_settings(monkeypatch):
    spawned, destroyed = [], []

    class Actor:
        def __init__(self, cls):
            self.cls, self.props, self.label, self.folder = cls, {}, None, None

        def set_actor_label(self, label): self.label = label
        def set_folder_path(self, folder): self.folder = folder
        def set_editor_property(self, key, value): self.props[key] = value
        def get_name(self): return "KerbsideLiveCity_0"

    class KerbsideLiveCity:
        pass

    old = Actor(KerbsideLiveCity)
    old.__class__ = type("Old", (Actor, KerbsideLiveCity), {})

    class Actors:
        def get_all_level_actors(self): return [old, object()]
        def destroy_actor(self, actor): destroyed.append(actor)

        def spawn_actor_from_class(self, cls, at):
            actor = Actor(cls)
            spawned.append(actor)
            return actor

    fake = types.SimpleNamespace(KerbsideLiveCity=KerbsideLiveCity, EditorActorSubsystem=object, Vector=lambda *a: a,
                                 get_editor_subsystem=lambda cls: Actors())
    setup = load(monkeypatch, fake)
    monkeypatch.setenv("KERBSIDE_LIVE_PEOPLE", "120")
    monkeypatch.setitem(sys.modules, "play_setup", types.SimpleNamespace(ensure_box=lambda: "box"))
    report = setup.place_live_city(types.SimpleNamespace(get_name=lambda: "City_r1"), import_yaw=0.0)
    assert report["enabled"] and report["world"] == "City_r1"
    assert destroyed == [old] and len(spawned) == 1
    props = spawned[0].props
    assert props.pop("play_material") == "box"
    assert props == {"sidecar_url": "http://127.0.0.1:8791", "launch_sidecar": True, "max_people": 120, "max_vehicles": 200,
                     "visible_radius_cm": 40000.0, "import_yaw": 0.0}
    # Each is one of the actor's UPROPERTYs (Python's names: bLaunchSidecar is launch_sidecar).
    for name in ("SidecarUrl", "bLaunchSidecar", "MaxPeople", "MaxVehicles", "VisibleRadiusCm", "ImportYaw"):
        assert re.search(rf"UPROPERTY\([^)]*\) [^;]*\b{name}\b", HEADER), name
    no_plugin = load(monkeypatch, types.SimpleNamespace())
    assert no_plugin.place_live_city(None)["enabled"] is False


def test_each_part_of_a_vehicle_wears_what_it_is_made_of(monkeypatch, tmp_path):
    imported, nanite = {}, {}

    class Slot:
        def __init__(self, name):
            self.material_slot_name = name
            self.material_interface = types.SimpleNamespace(get_blend_mode=lambda: "translucent" if name == "glass" else "opaque")

    class StaticMesh:
        def __init__(self, path, slots):
            self.path, self.slots, self.set = path, [Slot(s) for s in slots], {}

        def get_editor_property(self, key): return self.slots
        def set_material(self, i, material): self.set[i] = material
        def get_path_name(self): return self.path

    meshes = {"/Game/KerbsideRuntime/Live/civic/body": StaticMesh("/Game/KerbsideRuntime/Live/civic/body.body", ["body"]),
              "/Game/KerbsideRuntime/Live/civic/glass": StaticMesh("/Game/KerbsideRuntime/Live/civic/glass.glass", ["glass"]),
              "/Game/KerbsideRuntime/Live/civic/trim": StaticMesh("/Game/KerbsideRuntime/Live/civic/trim.trim", ["trim|1"]),
              "/Game/KerbsideRuntime/Live/civic/M_body": object()}

    class Task:
        pass

    tools = types.SimpleNamespace(import_asset_tasks=lambda tasks: imported.setdefault("tasks", tasks))
    library = types.SimpleNamespace(list_assets=lambda folder, recursive=True: list(meshes), load_asset=lambda p: meshes[p],
                                    save_loaded_asset=lambda a, only_if_is_dirty=True: not only_if_is_dirty)
    fake = types.SimpleNamespace(AssetImportTask=Task, AssetToolsHelpers=types.SimpleNamespace(get_asset_tools=lambda: tools),
                                 EditorAssetLibrary=library, StaticMesh=StaticMesh,
                                 BlendMode=types.SimpleNamespace(BLEND_OPAQUE="opaque", BLEND_MASKED="masked"),
                                 KerbsideWorldLibrary=types.SimpleNamespace(
                                     configure_surface_nanite=lambda mesh, on, precision, area, full: nanite.__setitem__(mesh.path, (on, full)) or True))
    setup = load(monkeypatch, fake)
    monkeypatch.setattr(setup, "UNPACKED", ROOT / "no-copies-here")   # (this checkout's own may be of an earlier making)
    entry = next(p for p in setup.import_plan(setup.load_manifest()) if p["model"] == "civic")
    got = setup.import_model(entry, {k: k.upper() for k in setup.PARTS}, "PAINT")
    task = imported["tasks"][0]
    assert task.filename.endswith("docs/city/models/cars/civic-full.glb") and task.destination_path == "/Game/KerbsideRuntime/Live/Full/civic"
    assert task.automated and task.replace_existing
    assert got == sorted(m.path for m in meshes.values() if isinstance(m, StaticMesh))
    assert meshes["/Game/KerbsideRuntime/Live/civic/body"].set == {0: "PAINT"}
    assert meshes["/Game/KerbsideRuntime/Live/civic/trim"].set == {0: "TRIM"}
    assert meshes["/Game/KerbsideRuntime/Live/civic/glass"].set == {0: "GLASS"}
    # Drawn whole, near and in every shadow and reflection: Unreal's own fallback cut a wheel to a dozen sides.
    assert set(nanite.values()) == {(True, True)} and len(nanite) == 3
    assert [setup.part_kind(s) for s in ("Metal|2", "tyre", "seat")] == ["metal", "tyre", "trim"]


def test_the_plugin_polls_the_sidecar_in_unreals_frame_and_tells_it_where_the_player_is():
    serve = (ROOT / "server/live/serve.mjs").read_text()
    port = re.search(r"DEFAULT_PORT = (\d+)", serve).group(1)
    assert f'TEXT("http://127.0.0.1:{port}")' in HEADER
    assert port == "8791"
    assert 'TEXT("/live?frame=ue")' in SOURCE and 'url.searchParams.get("frame") === "ue"' in serve
    assert 'TEXT("/command")' in SOURCE and '\\"op\\":\\"player\\",\\"ue\\"' in SOURCE and "body?.ue" in serve
    assert "FHttpModule::Get().CreateRequest()" in SOURCE and "FJsonSerializer::Deserialize" in SOURCE
    # Build: the HTTP and Json modules; nothing of the editor's.
    build = (PLUGIN / "KerbsideWorld.Build.cs").read_text()
    assert 'PublicDependencyModuleNames.Add("HTTP")' in build and 'PrivateDependencyModuleNames.Add("Json")' in build
    for text in (HEADER, SOURCE):
        assert "WITH_EDITOR" not in text and "UnrealEd" not in text and "Editor.h" not in text
    includes = re.findall(r'#include "([^"]+)"', SOURCE + HEADER)
    assert "HttpModule.h" in includes and "Interfaces/IHttpRequest.h" in includes and "KerbsideLiveCity.generated.h" in includes
    # Pools capped; people wear the roster with the walker's animation, driven by their speed.
    assert "MaxPeople = 140" in HEADER and "MaxVehicles = 140" in HEADER and "PeopleRadiusCm = 15000.f" in HEADER
    assert "KerbsideWalker" in SOURCE and "SetAnimInstanceClass" in SOURCE and "SetSkeletalMeshAsset" in SOURCE
    assert "Acceleration = " in SOURCE and "Velocity = NewVelocity" in SOURCE
    # Paint and lights as custom primitive data; the material that reads the paint is the setup's.
    assert "SetCustomPrimitiveDataVector3(PaintData" in SOURCE
    setup = (ROOT / "tools/unreal/live_city_setup.py").read_text()
    assert '"use_custom_primitive_data", True' in setup and '"primitive_data_index", 0' in setup
    # The sidecar it starts is stopped with play; it is started with the heap the sidecar is measured at.
    assert "TerminateProc(Sidecar" in SOURCE and "--max-old-space-size=1024" in SOURCE
    # The HUD's: wallet, clock, shops.
    for name in ("WalletCents", "OwedCents", "ClockLabel", "GameHour", "bNight", "NearbyShops"):
        assert re.search(rf"UPROPERTY\(BlueprintReadOnly[^)]*\) [^;]*\b{name}\b", HEADER), name
    # The HUD shows them, and the player starts outside their home as the sidecar says it.
    actors = (PLUGIN / "Private/KerbsideWorldActors.cpp").read_text()
    assert "It->ClockLabel" in actors and "bHasHome" in actors


def test_the_frames_agree_page_metres_to_unreal_centimetres():
    """The sidecar's ?frame=ue is the page's (x, z, y) * 100, as setup_world.py places the player and
    apply_world_changes.py to_ue maps a change."""
    sys.path.insert(0, str(ROOT / "tools/unreal"))
    try:
        import apply_world_changes
    finally:
        sys.path.pop(0)
    assert apply_world_changes.to_ue(1.5, 2.0, -2.25) == (150.0, -225.0, 200.0)
    serve = (ROOT / "server/live/serve.mjs").read_text()
    assert "x: r1(q.x * 100), y: r1(q.z * 100), z: q.y === null" in serve


def test_black_rubber_in_a_cars_metal_part_is_not_drawn_as_metal(monkeypatch, tmp_path):
    """The pickup's tyres came in the same part as its rims: polished metal, they were white."""
    if not (ROOT / "tools/unreal/node_modules/@gltf-transform").exists():
        pytest.skip("needs tools/unreal's node packages")
    files = [ROOT / f"docs/city/models/cars/{name}-full.glb" for name in ("frontier", "civic")]
    subprocess.run(["node", str(ROOT / "tools/unreal/unpack_models.mjs"), str(tmp_path), *map(str, files)], check=True, capture_output=True, env={**os.environ, "KERBSIDE_UNCUT": "1"})

    def parts(path):
        data = path.read_bytes()
        gltf = json.loads(data[20:20 + int.from_bytes(data[12:16], "little")])
        found = {}
        for mesh in gltf["meshes"]:
            for part in mesh["primitives"]:
                name = gltf["materials"][part["material"]]["name"]
                found[name] = found.get(name, 0) + gltf["accessors"][part["indices"]]["count"] // 3
        return found

    before, after = parts(files[0]), parts(tmp_path / files[0].name)
    # (None is lost; a sheet seen from both sides has a second one since 2 January 2027: tools/unreal/car_sides.mjs.)
    assert after["tyre-black"] > 4000 and before["metal"] <= after["metal"] + after["tyre-black"] < before["metal"] * 1.05
    # (A car with tyres of its own keeps them: what is black in its metal is trim.)
    civic = parts(tmp_path / files[1].name)
    assert "tyre-black" not in civic and civic["trim-black"] > 0 and 1 <= civic["tyre"] / parts(files[1])["tyre"] < 1.25
    # A model in one part says which corners are painted; the rest is not to take the paint.
    truck = ROOT / "docs/city/models/fleet/truck-full.glb"
    subprocess.run(["node", str(ROOT / "tools/unreal/unpack_models.mjs"), str(tmp_path), str(truck)], check=True, capture_output=True, env={**os.environ, "KERBSIDE_UNCUT": "1"})
    box = parts(tmp_path / truck.name)
    assert box["tyre-black"] > 1000 and box["trim"] > 1000 and box["body"] > 1000
    assert 1 <= (box["body"] + box["tyre-black"] + box["trim"]) / parts(truck)["body"] < 1.05
    setup = load(monkeypatch, types.SimpleNamespace())
    assert setup.part_kind("tyre-black") == "tyre" and setup.part_kind("trim-black") == "trim"


def test_a_cars_wheels_and_plates_are_in_its_settings(monkeypatch, tmp_path):
    setup = load(monkeypatch)
    monkeypatch.setattr(setup, "UNPACKED", tmp_path)
    (tmp_path / "civic-full.json").write_text(json.dumps(
        {"plates": [[0, 0.4, -2.2, 1]], "wheels": {"wheel_front_left": [-0.8, 0.35, -1.35, 0.35], "wheel_rear": [0, 0.35, 1.3, 0.35]}}))
    text = setup.extras_text(setup.extras_of(Path("docs/civic-full.glb")))
    # (The page's right, up, back in metres: the imported model's X, Z, Y in centimetres.)
    assert '(Part="wheel_front_left",Hub=(X=-80.00,Y=-135.00,Z=35.00),Radius=35.00,bFront=True)' in text
    assert '(Part="wheel_rear",Hub=(X=0.00,Y=130.00,Z=35.00),Radius=35.00,bFront=False)' in text
    assert text.endswith("Plates=((X=0.00,Y=-220.00,Z=40.00))")
    assert setup.extras_text(setup.extras_of(Path("docs/none.glb"))) == ""


def test_a_cars_body_is_not_a_hole_from_behind(monkeypatch):
    # Under a wheel arch one sees the inside of the far wing: dark metal, where it was the road through it.
    setup = load(monkeypatch)
    assert "Side > 0 ? 1.0 : 0.04" in setup.INSIDE_HLSL
    told = (ROOT / "tools/unreal/live_city_setup.py").read_text()
    paint = told[told.index("def ensure_material"):told.index("def _to_the_eye")]
    assert 'set_editor_property("two_sided", True)' in paint and "MADE_TAG" in paint


def test_a_car_unpacked_before_its_tools_changed_is_refused(tmp_path, monkeypatch):
    """The cars were imported again without the headlamps they had been given since."""
    import os

    tools, copies = tmp_path / "tools/unreal", tmp_path / "copies"
    tools.mkdir(parents=True)
    copies.mkdir()
    source, copy, maker = tmp_path / "car.glb", copies / "car.glb", tools / "car_lenses.mjs"
    for f, at in ((source, 100), (copy, 300), (maker, 200)):
        f.write_text("x")
        os.utime(f, (at, at))
    setup = load(monkeypatch, types.SimpleNamespace())
    monkeypatch.setattr(setup, "ROOT", tmp_path)
    monkeypatch.setattr(setup, "UNPACKED", copies)
    assert setup.unpacked(source) == copy
    os.utime(maker, (400, 400))
    with pytest.raises(RuntimeError, match="older than"):
        setup.unpacked(source)
    assert setup.unpacked(tmp_path / "other.glb") == tmp_path / "other.glb"


def test_a_patrol_car_wears_the_pages_black_and_white():
    """The police's paint in Unreal is the page's (vehicles.mjs PATROL_LIVERY), number for number,
    and only a patrol car asks for it."""
    root = Path(__file__).resolve().parents[1]
    page = (root / "docs/city/vehicles.mjs").read_text().split("export const PATROL_LIVERY", 1)[1].split("};", 1)[0]
    ours = (root / "tools/unreal/live_city_setup.py").read_text().split('LIVERY_HLSL = """', 1)[1].split('"""', 1)[0]
    drawn = (root / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLiveCity.cpp").read_text()
    for numbers in ("1.12", "0.12", "0.3", "0.98", "1.2", "0.16", "0.62", "0.66", "0.018, 0.019, 0.022", "0.86, 0.87, 0.88", "0.62, 0.46, 0.12"):
        assert numbers in page and numbers in ours, numbers
    assert 'SetCustomPrimitiveDataFloat(LiveryData, A->Kind == FName(TEXT("patrol")) ? 1.f : 0.f)' in drawn


def test_a_body_left_from_an_earlier_import_is_not_drawn_with_todays(monkeypatch, tmp_path):
    """The Jeep was drawn twice in one place, white through red: the file's own name let in the old one."""
    setup = load(monkeypatch)

    def glb(name: str, meshes: list[str]) -> Path:
        head = json.dumps({"meshes": [{"name": m} for m in meshes], "nodes": [{"name": m} for m in meshes]}).encode()
        path = tmp_path / name
        path.write_bytes(b"glTF" + (2).to_bytes(4, "little") + (20 + len(head)).to_bytes(4, "little") + len(head).to_bytes(4, "little") + b"JSON" + head)
        return path

    assert "jeep_full" not in setup.parts_named(glb("jeep-full.glb", ["paint-atlas", "wheel_rear"]))
    # A file's only mesh is called by the file's name.
    assert {"cone", "only"} <= setup.parts_named(glb("cone.glb", ["only"]))


def test_a_bicycles_front_wheel_rolls_but_does_not_steer(monkeypatch):
    setup = load(monkeypatch)
    text = setup.extras_text({"wheels": {"wheel_front": [0, .347, -.595, .347], "wheel_rear": [0, .347, .595, .347]}})
    assert text.count("bFront=False") == 2
    assert "bFront=True" in setup.extras_text({"wheels": {"wheel_front_left": [-.8, .3, -1.4, .3]}})
