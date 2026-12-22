"""The web city's living city in Unreal: its people, traffic and economy (AKerbsideLiveCity).

Nothing is simulated here or in the plugin. The page's own city -- docs/city fleet.mjs (residents,
visitors, commuters, their days, the drivers' rules), transit.mjs (Muni on its timetable) and the
city server's economy -- runs headless in the sidecar (``node server/live/serve.mjs``, port 8791;
docs/146-unreal-live-city.md). AKerbsideLiveCity polls it ten times a second and draws what it
says: each vehicle as the page's own model of it, each person as one of the player characters'
roster (characters_setup.py) walking with the walker's animation.

This script, run in the editor:

* imports the page's vehicle models (``live_models.json``, written by server/live/models.mjs from
  docs/city/vehicles.mjs) into ``/Game/KerbsideRuntime/Live/<model>/`` -- each model's parts as
  separate static meshes, its vertex colours read by ``M_KerbsideLiveVertex`` and its paint by
  ``M_KerbsideLivePaint`` (the car's colour as custom primitive data 0-2);
* writes ``[/Script/KerbsideWorld.KerbsideLiveCity]`` into the project's DefaultGame.ini (its own
  managed block: the runtime's and the characters' blocks are left as they are);
* ``place_live_city(world)`` puts one AKerbsideLiveCity in the open level (setup_world.py calls it
  after the traffic).

Run:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script="live_city_setup.py"
"""

from __future__ import annotations

import json
import os
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning runs (and is tested) outside the editor
    unreal = None

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MANIFEST = HERE / "live_models.json"
FOLDER = "/Game/KerbsideRuntime/Live"
MATERIALS = f"{FOLDER}/Materials"
VERTEX_MATERIAL = "M_KerbsideLiveVertex"
PAINT_MATERIAL = "M_KerbsideLivePaint"
SECTION = "[/Script/KerbsideWorld.KerbsideLiveCity]"
BEGIN = "; BEGIN KERBSIDE LIVE CITY"
END = "; END KERBSIDE LIVE CITY"
DEFAULT_URL = "http://127.0.0.1:8791"
SIDECAR = "server/live/serve.mjs"
FOLDER_LABEL = "Kerbside/Live city"
#: Materials left as imported on a vertex-coloured model (see-through; the page's own glass).
KEEP_IMPORTED = ("glass",)


def load_manifest(path: Path = MANIFEST) -> dict:
    manifest = json.loads(Path(path).read_text())
    if manifest.get("schema") != "kerbside.live_models/1":
        raise ValueError(f"{path} is not a live models manifest: run node server/live/models.mjs")
    return manifest


def import_plan(manifest: dict, root: Path = ROOT) -> list[dict]:
    """Each model to import: its file, the folder its parts go in, its kinds, and how it is turned
    and painted. In the manifest's order of names (stable from run to run)."""
    offset = float(manifest["frame"]["ue_yaw_offset_deg"])
    folder = manifest.get("import_folder", FOLDER)
    plan = []
    for name in sorted(manifest["models"]):
        model = manifest["models"][name]
        source = (Path(root) / model["file"]).resolve()
        plan.append({"model": name, "source": source, "folder": f"{folder}/{name}", "kinds": sorted(model["kinds"]),
                     "yaw_offset": offset, "paint_slot": model.get("paint_slot") or "",
                     "vertex_colour": bool(model.get("vertex_colour")), "dims": model["dims"]})
    return plan


def missing_sources(plan: list[dict]) -> list[str]:
    return [str(p["source"]) for p in plan if not Path(p["source"]).exists()]


def kind_models(manifest: dict) -> dict[str, str]:
    """Every vehicle kind's model when a snapshot's own is not imported (the manifest's fallbacks)."""
    return {kind: spec["fallback_model"] for kind, spec in sorted(manifest["kinds"].items()) if spec["fallback_model"] in manifest["models"]}


def _quote(text: str) -> str:
    return '"' + str(text).replace("\\", "\\\\").replace('"', '\\"') + '"'


def config_block(models: list[dict], kinds: dict[str, str], *, url: str = DEFAULT_URL, repo: str | None = None,
                 import_yaw: float = 0.0, people: list[str] | None = None) -> str:
    """The plugin's settings: each model's meshes (asset paths), kinds, turn and paint slot."""
    # (Quoted: Unreal's config reader ends an unquoted value at "//", which left "http:".)
    lines = [SECTION, f'SidecarUrl="{url}"', f"ImportYaw={float(import_yaw):.6f}"]
    if repo:
        lines.append(f"RepoPath={repo}")
    lines.append("!Models=ClearArray")
    for m in models:
        meshes = ",".join(_quote(p) for p in m["meshes"])
        names = ",".join(_quote(k) for k in m["kinds"])
        lines.append(f"+Models=(Model={_quote(m['model'])},Meshes=({meshes}),Kinds=({names}),"
                     f"YawOffset={float(m['yaw_offset']):.6f},PaintSlot={_quote(m['paint_slot'] or 'None')})")
    # The people's bodies: the app's own crowd (people_setup.py), where imported; else the roster.
    lines.append("!PeopleMeshes=ClearArray")
    for mesh in people or []:
        lines.append(f"+PeopleMeshes={_quote(mesh)}")
    lines.append("!KindModels=ClearArray")
    for kind, model in kinds.items():
        lines.append(f"+KindModels=(Kind={_quote(kind)},Model={_quote(model)})")
    return "\n".join(lines) + "\n"


def managed(text: str, block: str) -> str:
    """``text`` (an ini) with the live city's block in place of the last one, all else kept."""
    if BEGIN in text:
        start = text.index(BEGIN)
        if END not in text[start:]:
            raise ValueError("Malformed live city block in the config; refusing to overwrite")
        stop = text.index(END, start) + len(END)
        text = text[:start].rstrip() + text[stop:]
    return text.rstrip() + "\n\n" + BEGIN + "\n" + block.rstrip() + "\n" + END + "\n"


def repo_for(project_dir: Path, root: Path = ROOT) -> str | None:
    """The repository the sidecar is launched from, when the plugin cannot find it by itself (it
    looks two folders above the project): None when it can."""
    parents = Path(project_dir).resolve().parents
    if len(parents) > 1 and (parents[1] / SIDECAR).exists():
        return None
    return str(Path(root).resolve()) if (Path(root) / SIDECAR).exists() else None


def import_yaw_from_report(saved_dir: Path) -> float:
    """The import's own turn, as setup_world.py measured it (Saved/KerbsideValidation/import.json)."""
    report = Path(saved_dir) / "KerbsideValidation/import.json"
    try:
        return float(json.loads(report.read_text()).get("import_yaw") or 0.0)
    except (OSError, ValueError, TypeError):
        return 0.0


def actor_settings(*, url: str = DEFAULT_URL, launch: bool = True, people: int = 300, vehicles: int = 150,
                   radius_m: float = 400.0, import_yaw: float = 0.0) -> dict:
    """The placed actor's properties (Python names of AKerbsideLiveCity's UPROPERTYs)."""
    return {"sidecar_url": url, "launch_sidecar": bool(launch), "max_people": int(people), "max_vehicles": int(vehicles),
            "visible_radius_cm": float(radius_m) * 100.0, "import_yaw": float(import_yaw)}


# ---- in the editor ------------------------------------------------------------------------


def available() -> bool:
    return unreal is not None and hasattr(unreal, "KerbsideLiveCity")


def _tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def _exists(path: str) -> bool:
    return unreal.EditorAssetLibrary.does_asset_exist(path)


def ensure_material(name: str, paint: bool):
    """A material that shows a mesh's vertex colours (glTF COLOR_0), and with ``paint`` multiplies
    them by the car's paint, read from the component's custom primitive data 0-2."""
    path = f"{MATERIALS}/{name}"
    if _exists(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    lib = unreal.MaterialEditingLibrary
    material = _tools().create_asset(name, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
    colour = lib.create_material_expression(material, unreal.MaterialExpressionVertexColor, -700, 0)
    base = colour
    if paint:
        tint = lib.create_material_expression(material, unreal.MaterialExpressionVectorParameter, -700, 220)
        tint.set_editor_property("parameter_name", "Paint")
        tint.set_editor_property("default_value", unreal.LinearColor(1.0, 1.0, 1.0, 1.0))
        tint.set_editor_property("use_custom_primitive_data", True)
        tint.set_editor_property("primitive_data_index", 0)
        base = lib.create_material_expression(material, unreal.MaterialExpressionMultiply, -400, 100)
        lib.connect_material_expressions(colour, "", base, "A")
        lib.connect_material_expressions(tint, "", base, "B")
    lib.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    rough = lib.create_material_expression(material, unreal.MaterialExpressionConstant, -400, 300)
    rough.set_editor_property("r", 0.35 if paint else 0.6)
    lib.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    if paint:
        metal = lib.create_material_expression(material, unreal.MaterialExpressionConstant, -400, 400)
        metal.set_editor_property("r", 0.25)
        lib.connect_material_property(metal, "", unreal.MaterialProperty.MP_METALLIC)
    import material_flags
    material_flags.mark(material, ("nanite",))
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.save_loaded_asset(material)
    return material


#: The page's models unpacked for Unreal (tools/unreal/unpack_models.mjs, run by import_world.py):
#: Unreal's glTF importer reads no meshopt, quantized or WebP model.
UNPACKED = ROOT / "build/unreal-models"


def unpacked(source: Path) -> Path:
    """The unpacked copy of a model where there is one, else the model itself."""
    copy = UNPACKED / source.name
    return copy if copy.exists() else source


def import_model(entry: dict, vertex, paint) -> list[str]:
    """One model's parts as static meshes (replacing an earlier import), their materials set:
    the asset paths of its meshes."""
    task = unreal.AssetImportTask()
    task.filename = str(unpacked(Path(entry["source"])))
    task.destination_path = entry["folder"]
    task.automated = True
    task.replace_existing = True
    task.save = True
    _tools().import_asset_tasks([task])
    meshes = []
    for path in sorted(unreal.EditorAssetLibrary.list_assets(entry["folder"], recursive=True)):
        asset = unreal.EditorAssetLibrary.load_asset(path)
        if not isinstance(asset, unreal.StaticMesh):
            continue
        if entry["vertex_colour"]:
            slots = asset.get_editor_property("static_materials")
            for i, slot in enumerate(slots):
                name = str(slot.material_slot_name).split("|")[0].lower()
                if any(name.startswith(k) for k in KEEP_IMPORTED):
                    continue
                asset.set_material(i, paint if entry["paint_slot"] and name.startswith(entry["paint_slot"].lower()) else vertex)
            unreal.EditorAssetLibrary.save_loaded_asset(asset)
        # (Nanite draws nothing see-through: a car's glass on it was the grey default material.)
        glass = [s.material_interface for s in asset.get_editor_property("static_materials") if s.material_interface]
        if any(m.get_blend_mode() not in (unreal.BlendMode.BLEND_OPAQUE, unreal.BlendMode.BLEND_MASKED) for m in glass):
            unreal.KerbsideWorldLibrary.configure_surface_nanite(asset, False, 5, False, False)
            unreal.EditorAssetLibrary.save_loaded_asset(asset)
        meshes.append(f"{asset.get_path_name()}")
    if not meshes:
        raise RuntimeError(f"Interchange imported no meshes for {entry['source']}")
    return meshes


def import_models(manifest: dict | None = None) -> dict:
    manifest = manifest or load_manifest()
    plan = import_plan(manifest)
    missing = missing_sources(plan)
    if missing:
        raise FileNotFoundError(f"live models not in this checkout: {missing}")
    vertex, paint = ensure_material(VERTEX_MATERIAL, False), ensure_material(PAINT_MATERIAL, True)
    models = []
    for entry in plan:
        models.append({**entry, "meshes": import_model(entry, vertex, paint)})
        unreal.log(f"Kerbside live city: {entry['model']} ({len(models[-1]['meshes'])} parts)")
    return {"models": models, "kinds": kind_models(manifest)}


def write_config(models: list[dict], kinds: dict[str, str], import_yaw: float = 0.0) -> Path:
    project = Path(unreal.Paths.project_dir())
    config = project / "Config/DefaultGame.ini"
    original = config.read_text() if config.exists() else ""
    url = os.environ.get("KERBSIDE_LIVE_URL", DEFAULT_URL)
    import people_setup
    people = people_setup.people_meshes(Path(unreal.Paths.project_saved_dir()))
    config.write_text(managed(original, config_block(models, kinds, url=url, repo=repo_for(project), import_yaw=import_yaw,
                                                     people=people)))
    return config


def place_live_city(world_or_level=None, import_yaw: float | None = None) -> dict:
    """One AKerbsideLiveCity in the open level (``world_or_level``: the editor world setup_world.py
    builds; the actor goes in whatever level is current). setup_world.py should call this after
    ``cars_setup.place``: ``live_city_setup.place_live_city(world_now, import_yaw=yaw)``."""
    if not available():
        return {"enabled": False, "reason": "KerbsideWorld built without AKerbsideLiveCity (rebuild the plugin)"}
    if import_yaw is None:
        import_yaw = import_yaw_from_report(Path(unreal.Paths.project_saved_dir()))
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for old in actors.get_all_level_actors():
        if isinstance(old, unreal.KerbsideLiveCity):
            actors.destroy_actor(old)
    city = actors.spawn_actor_from_class(unreal.KerbsideLiveCity, unreal.Vector(0, 0, 0))
    city.set_actor_label("Kerbside — live city (people, traffic, economy)")
    city.set_folder_path(FOLDER_LABEL)
    settings = actor_settings(url=os.environ.get("KERBSIDE_LIVE_URL", DEFAULT_URL), launch=os.environ.get("KERBSIDE_LIVE_LAUNCH", "1") != "0",
                              people=int(os.environ.get("KERBSIDE_LIVE_PEOPLE", "300")), vehicles=int(os.environ.get("KERBSIDE_LIVE_VEHICLES", "150")),
                              import_yaw=import_yaw)
    for key, value in settings.items():
        city.set_editor_property(key, value)
    world = getattr(world_or_level, "get_name", lambda: "the open level")()
    return {"enabled": True, "actor": city.get_name(), "world": world, **settings}


def main() -> None:
    import people_setup
    people_setup.import_people()
    done = import_models()
    yaw = import_yaw_from_report(Path(unreal.Paths.project_saved_dir()))
    config = write_config(done["models"], done["kinds"], yaw)
    report = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/live_city.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"config": str(config), "import_yaw": yaw, "kinds": done["kinds"],
                                  "models": [{"model": m["model"], "meshes": m["meshes"], "kinds": m["kinds"]} for m in done["models"]]}, indent=1))
    unreal.log(f"Kerbside live city: {len(done['models'])} models imported, settings in {config}")


if __name__ == "__main__" and unreal is not None:
    main()
