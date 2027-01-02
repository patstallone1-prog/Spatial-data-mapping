"""The web city's living city in Unreal: its people, traffic and economy (AKerbsideLiveCity).

Nothing is simulated here or in the plugin. The page's own city -- docs/city fleet.mjs (residents,
visitors, commuters, their days, the drivers' rules), transit.mjs (Muni on its timetable) and the
city server's economy -- runs headless in the sidecar (``node server/live/serve.mjs``, port 8791;
docs/146-unreal-live-city.md). AKerbsideLiveCity polls it ten times a second and draws what it
says: each vehicle as the page's own model of it, each person as one of the player characters'
roster (characters_setup.py) walking with the walker's animation.

This script, run in the editor:

* imports the page's vehicle models (``live_models.json``, written by server/live/models.mjs from
  docs/city/vehicles.mjs) into ``/Game/KerbsideRuntime/Live/Full/<model>/`` -- each model's parts as
  separate static meshes, its vertex colours read by ``M_KerbsideLivePart`` (metal, rubber,
  trim and glass each its own instance) and its paint by ``M_KerbsideLiveCoat`` (the car's colour as custom primitive data 0-2);
* writes ``[/Script/KerbsideWorld.KerbsideLiveCity]`` into the project's DefaultGame.ini (its own
  managed block: the runtime's and the characters' blocks are left as they are);
* ``place_live_city(world)`` puts one AKerbsideLiveCity in the open level (setup_world.py calls it
  after the traffic).

Run:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script="live_city_setup.py"
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning runs (and is tested) outside the editor
    unreal = None

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
# (Run by itself, Unreal's commandlet does not look for modules beside a script.)
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
MANIFEST = HERE / "live_models.json"
FOLDER = "/Game/KerbsideRuntime/Live"
MATERIALS = f"{FOLDER}/Materials"
VERTEX_MATERIAL = "M_KerbsideLivePart"
PAINT_MATERIAL = "M_KerbsideLiveCoat"
#: Told on the material: one made before this is wired anew, in its place (its instances keep to it).
MADE, MADE_TAG = "3", "KerbsideMade"
#: A body is a skin with nothing inside it: from behind, under a wheel arch, it is dark metal and
#: not a hole with the road in it.
INSIDE_HLSL = "return Base * (Side > 0 ? 1.0 : 0.04);"
#: The lamps of a car, lit as it drives (custom primitive data 3, head; 4, brake), and the lit lens
#: of a traffic signal (its colour, custom primitive data 0-2). Both as bright to the eye by day as
#: by night, as the page draws them (not tone-mapped).
LAMP_MATERIAL = "M_KerbsideLiveLamp"
SIGNAL_MATERIAL = "M_KerbsideSignalLamp"
#: The police's black and white, where custom primitive data 5 is 1: the page's own paint (vehicles.mjs
#: PATROL_LIVERY: white doors and roof, a gold star on each front door). ``P``: cm, front -y, up z.
LIVERY_HLSL = """
float3 p = P / 100.0;
float doors = (1.0 - step(1.12, abs(p.y + 0.12))) * step(0.3, p.z) * (1.0 - step(0.98, p.z));
float roof = step(1.2, p.z);
float star = (1.0 - step(0.16, length(float2(p.y + 0.62, p.z - 0.66)))) * doors;
float3 c = lerp(lerp(float3(0.018, 0.019, 0.022), float3(0.86, 0.87, 0.88), max(doors, roof)), float3(0.62, 0.46, 0.12), star);
return Livery > 0.5 ? c * C : Base;
"""
#: A car's lens is red behind, white or amber in front (the page's models face -z: Unreal's local -y).
LAMP_HLSL = """
float Red = saturate((C.r - 3.0 * max(C.g, C.b)) * 8.0);
float Amber = saturate((C.r - C.b) * 3.0) * (1.0 - Red);
float3 Front = lerp(float3(1.0, 0.92, 0.78), float3(1.0, 0.42, 0.04), Amber);
return Red * (Head * 0.7 + Brake * 5.0) * float3(1.0, 0.02, 0.01) + (1.0 - Red) * step(P.y, 0.0) * Head * 5.0 * Front;
"""
#: What each part of a vehicle is made of, by the start of its slot's name: (metallic, roughness,
#: specular, its colour times). The page's cars are lit by its own lamps, one gloss for all: white
#: plastic wheels under a sky. The body is paint under a clear coat (PAINT_MATERIAL). Glass is dark
#: and shines, and is not see-through: nothing is modelled behind most of it, and a see-through part
#: is one Nanite cannot draw.
PARTS = {
    "metal": (0.95, 0.30, 0.5, (0.62, 0.62, 0.63)),
    "tyre": (0.0, 0.93, 0.25, (0.80, 0.80, 0.80)),
    "glass": (0.0, 0.05, 0.75, None),
    "lamp": (0.0, 0.08, 0.6, (1.0, 1.0, 1.0)),
    "interior": (0.0, 0.80, 0.3, (1.0, 1.0, 1.0)),
    "trim": (0.0, 0.48, 0.45, (1.0, 1.0, 1.0)),
}
CAR_GLASS = (0.010, 0.013, 0.015)
SECTION = "[/Script/KerbsideWorld.KerbsideLiveCity]"
BEGIN = "; BEGIN KERBSIDE LIVE CITY"
END = "; END KERBSIDE LIVE CITY"
DEFAULT_URL = "http://127.0.0.1:8791"
SIDECAR = "server/live/serve.mjs"
FOLDER_LABEL = "Kerbside/Live city"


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


def _place(x: float, y: float, z: float) -> str:
    """A place on a car (the page's metres: right, up, back) as the imported model has it (cm)."""
    return f"(X={x * 100:.2f},Y={z * 100:.2f},Z={y * 100:.2f})"


def extras_text(model: dict) -> str:
    """A car's wheels and number plates (car_wheels.mjs) as its settings' last members. A bicycle's
    front wheel (`wheel_front`) does not steer: its fork is one with the frame."""
    out = ""
    if model.get("wheels"):
        out += ",Wheels=(" + ",".join(
            f"(Part={_quote(name)},Hub={_place(x, y, z)},Radius={r * 100:.2f},bFront={'True' if name.startswith('wheel_front_') else 'False'})"
            for name, (x, y, z, r) in sorted(model["wheels"].items())) + ")"
    if model.get("plates"):
        out += ",Plates=(" + ",".join(_place(x, y, z) for x, y, z, _ in model["plates"]) + ")"
    return out


def extras_of(source: Path) -> dict:
    """What unpack_models.mjs noted beside a car: its wheels' hubs and where its plates go."""
    note = UNPACKED / (Path(source).stem + ".json")
    try:
        found = json.loads(note.read_text())
    except (OSError, ValueError):
        return {}
    return {"wheels": found.get("wheels") or {}, "plates": found.get("plates") or []}


def parts_named(glb: Path) -> set[str]:
    """The names of a .glb's meshes and nodes, as an asset may be called (its header alone read)."""
    with Path(glb).open("rb") as f:
        head = f.read(20)
        found = json.loads(f.read(int.from_bytes(head[12:16], "little")))
    names = {_plain(e.get("name", "")) for e in [*found.get("meshes", []), *found.get("nodes", [])]}
    # (The importer calls a file's only mesh by the file's name. A file of several has none so called:
    # the Jeep's whole body of an earlier import, "jeep-full", was drawn with today's in one place, and
    # the two came through each other in red and white.)
    return names | {_plain(Path(glb).stem)} if len(found.get("meshes", [])) == 1 else names


def _plain(name: str) -> str:
    return "".join(c if c.isalnum() else "_" for c in name.lower())


def config_block(models: list[dict], kinds: dict[str, str], *, url: str = DEFAULT_URL, repo: str | None = None,
                 import_yaw: float = 0.0, people: list[str] | None = None, looks: list[dict] | None = None) -> str:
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
                     f"YawOffset={float(m['yaw_offset']):.6f},PaintSlot={_quote(m['paint_slot'] or 'None')}{extras_text(m)})")
    # The people's bodies: the app's own crowd (people_setup.py), where imported; else the roster.
    lines.append("!PeopleMeshes=ClearArray")
    for mesh in people or []:
        lines.append(f"+PeopleMeshes={_quote(mesh)}")
    from people_setup import looks_lines
    lines.extend(looks_lines(looks or []))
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
    looks two folders above the project): None when it can. KERBSIDE_REPO names another than this one:
    a few vehicles are imported from a work tree, and the game goes on running the one it had."""
    root = Path(os.environ.get("KERBSIDE_REPO") or root)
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


def actor_settings(*, url: str = DEFAULT_URL, launch: bool = True, people: int = 300, vehicles: int = 200,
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


def part_kind(slot: str) -> str:
    """What a slot of a vehicle is made of (PARTS); what is not named is trim."""
    low = slot.split("|")[0].lower()
    return next((kind for kind in PARTS if low.startswith(kind)), "trim")


def ensure_material(name: str, paint: bool, hurt: str = ""):
    """A material that shows a mesh's vertex colours (glTF COLOR_0), and with ``paint`` multiplies
    them by the car's paint, read from the component's custom primitive data 0-2, under a coat.
    ``hurt`` (paint, part, inner, glass): its twin with a crash in it (car_damage_setup.py)."""
    if hurt:
        import car_damage_setup as damage
        name = {"glass": "M_KerbsideLivePane", "inner": "M_KerbsideLiveInner"}.get(hurt, name) + damage.SUFFIX
    tag, made = (damage.MADE_TAG, f"{MADE}.{damage.MADE}") if hurt else (MADE_TAG, MADE)
    path = f"{MATERIALS}/{name}"
    found = unreal.EditorAssetLibrary.load_asset(path) if _exists(path) else None
    if found and (not (paint or hurt) or unreal.EditorAssetLibrary.get_metadata_tag(found, tag) == made):
        return found
    lib = unreal.MaterialEditingLibrary
    if found:
        lib.delete_all_material_expressions(found)
    material = found or _tools().create_asset(name, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
    if paint:
        material.set_editor_property("two_sided", True)
        material.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    X = lambda cls, x, y: lib.create_material_expression(material, cls, x, y)  # noqa: E731

    def scalar(key: str, value: float, y: int):
        node = X(unreal.MaterialExpressionScalarParameter, -400, y)
        node.set_editor_property("parameter_name", key)
        node.set_editor_property("default_value", value)
        return node

    colour = X(unreal.MaterialExpressionVertexColor, -900, 0)
    tint = X(unreal.MaterialExpressionVectorParameter, -900, 220)
    tint.set_editor_property("parameter_name", "Paint" if paint else "Tint")
    tint.set_editor_property("default_value", unreal.LinearColor(1.0, 1.0, 1.0, 1.0))
    if paint:
        tint.set_editor_property("use_custom_primitive_data", True)
        tint.set_editor_property("primitive_data_index", 0)
    base = X(unreal.MaterialExpressionMultiply, -600, 100)
    lib.connect_material_expressions(colour, "", base, "A")
    lib.connect_material_expressions(tint, "", base, "B")
    if paint:
        import skins
        livery = X(unreal.MaterialExpressionScalarParameter, -900, 520)
        for key, value in (("parameter_name", "Livery"), ("default_value", 0.0), ("use_custom_primitive_data", True), ("primitive_data_index", 5)):
            livery.set_editor_property(key, value)
        marked = skins.custom(material, LIVERY_HLSL, ["Base", "C", "P", "Livery"], returns="3", at=(-500, 420), description="Kerbside patrol car")
        for source, pin in ((base, "Base"), (colour, "C"), (X(unreal.MaterialExpressionLocalPosition, -900, 640), "P"), (livery, "Livery")):
            if not lib.connect_material_expressions(source, "", marked, pin):
                raise RuntimeError(f"{name}: its livery did not connect")
        base = marked
        inside = skins.custom(material, INSIDE_HLSL, ["Base", "Side"], returns="3", at=(-300, 100), description="Kerbside car's inside")
        if not (lib.connect_material_expressions(base, "", inside, "Base")
                and lib.connect_material_expressions(X(unreal.MaterialExpressionTwoSidedSign, -600, 300), "", inside, "Side")):
            raise RuntimeError(f"{name}: its inside did not connect")
        base = inside
    if not paint:
        # Its own colour in place of the mesh's (glass): Own 1.
        flat = X(unreal.MaterialExpressionVectorParameter, -900, 420)
        flat.set_editor_property("parameter_name", "Flat")
        flat.set_editor_property("default_value", unreal.LinearColor(*CAR_GLASS, 1.0))
        own = scalar("Own", 0.0, 520)
        mixed = X(unreal.MaterialExpressionLinearInterpolate, -200, 100)
        lib.connect_material_expressions(base, "", mixed, "A")
        lib.connect_material_expressions(flat, "", mixed, "B")
        lib.connect_material_expressions(own, "", mixed, "Alpha")
        base = mixed
    # (Through one set of attributes: the coat's two pins are not among those Python can name.)
    out = X(unreal.MaterialExpressionMakeMaterialAttributes, 100, 200)
    material.set_editor_property("use_material_attributes", True)
    pins = [(base, "BaseColor"), (scalar("Roughness", 0.42 if paint else 0.5, 200), "Roughness"), (scalar("Metallic", 0.0, 280), "Metallic"),
            (scalar("Specular", 0.5, 360), "Specular")]
    if paint:
        pins += [(scalar("Coat", 1.0, 440), "ClearCoat"), (scalar("CoatRoughness", 0.06, 600), "ClearCoatRoughness")]
    wired = damage.hurt_pins(material, MATERIALS, hurt, pins) if hurt else [(source, "", pin) for source, pin in pins]
    for source, pin_from, pin in wired:
        if not lib.connect_material_expressions(source, pin_from, out, pin):
            raise RuntimeError(f"{name}: {pin} did not connect")
    if not lib.connect_material_property(out, "", unreal.MaterialProperty.MP_MATERIAL_ATTRIBUTES):
        raise RuntimeError(f"{name}: its attributes did not connect")
    import material_flags
    material_flags.mark(material, ("nanite",))
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.set_metadata_tag(material, tag, made)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def _to_the_eye(material, source, pin: str = ""):
    """``source`` as emissive light, as bright on the screen whatever the camera is exposed for."""
    lib = unreal.MaterialEditingLibrary
    eye = lib.create_material_expression(material, unreal.MaterialExpressionEyeAdaptationInverse, 200, 0)
    if not lib.connect_material_expressions(source, pin, eye, "LightValueInput"):
        raise RuntimeError(f"{material.get_name()}: its light did not connect")
    return eye


def ensure_signal():
    """The lit lens of a traffic signal, in the colour its component says."""
    path = f"{MATERIALS}/{SIGNAL_MATERIAL}"
    if _exists(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    import material_flags
    lib = unreal.MaterialEditingLibrary
    material = _tools().create_asset(SIGNAL_MATERIAL, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
    material.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    colour = lib.create_material_expression(material, unreal.MaterialExpressionVectorParameter, -500, 0)
    for key, value in (("parameter_name", "Colour"), ("default_value", unreal.LinearColor(1, 1, 1, 1)), ("use_custom_primitive_data", True), ("primitive_data_index", 0)):
        colour.set_editor_property(key, value)
    bright = lib.create_material_expression(material, unreal.MaterialExpressionMultiply, -200, 0)
    bright.set_editor_property("const_b", 6.0)
    lib.connect_material_expressions(colour, "", bright, "A")
    lib.connect_material_property(_to_the_eye(material, bright), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    material_flags.mark(material, ("instanced_static_meshes",))
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def ensure_lamp(hurt: bool = False):
    """A car's lenses: their own colour, shining when the driver has them on (LAMP_HLSL). ``hurt``: the twin of a damaged car."""
    name = LAMP_MATERIAL
    if hurt:
        import car_damage_setup as damage
        name += damage.SUFFIX
    path = f"{MATERIALS}/{name}"
    found = unreal.EditorAssetLibrary.load_asset(path) if _exists(path) else None
    if found and (not hurt or unreal.EditorAssetLibrary.get_metadata_tag(found, damage.MADE_TAG) == damage.MADE):
        return found
    import material_flags
    lib = unreal.MaterialEditingLibrary
    if found:
        lib.delete_all_material_expressions(found)
    material = found or _tools().create_asset(name, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
    X = lambda cls, x, y: lib.create_material_expression(material, cls, x, y)  # noqa: E731
    colour, place = X(unreal.MaterialExpressionVertexColor, -900, 0), X(unreal.MaterialExpressionLocalPosition, -900, 200)
    glow = X(unreal.MaterialExpressionCustom, -400, 200)
    glow.set_editor_property("code", LAMP_HLSL)
    glow.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    glow.set_editor_property("description", "Kerbside car lamps")
    ports, sources = [], [("C", colour), ("P", place)]
    for key_of, index in (("Head", 3), ("Brake", 4)):
        node = X(unreal.MaterialExpressionScalarParameter, -900, 100 * index)
        for key, value in (("parameter_name", key_of), ("default_value", 0.0), ("use_custom_primitive_data", True), ("primitive_data_index", index)):
            node.set_editor_property(key, value)
        sources.append((key_of, node))
    for key_of, _ in sources:
        port = unreal.CustomInput()
        port.set_editor_property("input_name", key_of)
        ports.append(port)
    glow.set_editor_property("inputs", ports)
    for key_of, source in sources:
        if not lib.connect_material_expressions(source, "", glow, key_of):
            raise RuntimeError(f"{name}: {key_of} did not connect")
    wired = [(colour, "", unreal.MaterialProperty.MP_BASE_COLOR), (_to_the_eye(material, glow), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)]
    if hurt:
        rough = X(unreal.MaterialExpressionConstant, -1100, 600)
        rough.set_editor_property("r", PARTS["lamp"][1])
        of = damage.Hurt(material, MATERIALS)
        broken = of.node("lamp", {"Base": colour, "R": rough, "Glow": glow})
        wired = [(broken, "", unreal.MaterialProperty.MP_BASE_COLOR), (broken, "Rough", unreal.MaterialProperty.MP_ROUGHNESS), (_to_the_eye(material, broken, "Lit"), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)]
        wired += [(source, pin, {"Normal": unreal.MaterialProperty.MP_NORMAL, "WorldPositionOffset": unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET}[to]) for source, pin, to in of.bent("face")]
    for source, pin, prop in wired:
        if not lib.connect_material_property(source, pin, prop):
            raise RuntimeError(f"{name}: {prop} did not connect")
    for amount, prop, y in ((PARTS["lamp"][1], unreal.MaterialProperty.MP_ROUGHNESS, 500), (PARTS["lamp"][2], unreal.MaterialProperty.MP_SPECULAR, 600)):
        if hurt and prop == unreal.MaterialProperty.MP_ROUGHNESS:
            continue
        constant = X(unreal.MaterialExpressionConstant, -400, y)
        constant.set_editor_property("r", amount)
        lib.connect_material_property(constant, "", prop)
    material_flags.mark(material, ("nanite",))
    lib.recompile_material(material)
    if hurt:
        unreal.EditorAssetLibrary.set_metadata_tag(material, damage.MADE_TAG, damage.MADE)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def signal_lenses(extras_by_tile: dict) -> list[tuple]:
    """Every signal lens of the export: ((x, y, z) world cm, the page's yaw, 0 red / 1 amber / 2 green)."""
    out = []
    for key in sorted(extras_by_tile):
        for x, y, z, yaw, lens in extras_by_tile[key].get("signals", []):
            out.append(((x * 100.0, z * 100.0, y * 100.0), float(yaw), int(lens)))
    return out


def ensure_part(kind: str, master, suffix: str = ""):
    """The instance of ``master`` (VERTEX_MATERIAL) a vehicle's metal, tyres, trim or glass wears."""
    path = f"{MATERIALS}/MI_KerbsideLive_{kind}{suffix}"
    if _exists(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    lib, (metallic, rough, specular, tint) = unreal.MaterialEditingLibrary, PARTS[kind]
    made = _tools().create_asset(f"MI_KerbsideLive_{kind}{suffix}", MATERIALS, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    lib.set_material_instance_parent(made, master)
    for key, value in (("Metallic", metallic), ("Roughness", rough), ("Specular", specular), ("Own", 1.0 if tint is None else 0.0)):
        lib.set_material_instance_scalar_parameter_value(made, key, value)
    if tint:
        lib.set_material_instance_vector_parameter_value(made, "Tint", unreal.LinearColor(*tint, 1.0))
    unreal.EditorAssetLibrary.save_loaded_asset(made, only_if_is_dirty=False)
    return made


#: The page's models unpacked for Unreal (tools/unreal/unpack_models.mjs, run by import_world.py):
#: Unreal's glTF importer reads no meshopt, quantized or WebP model.
UNPACKED = ROOT / "build/unreal-models"


#: What an unpacked copy is made by: one older than any of these is of an earlier making.
UNPACKED_BY = ("unpack_models.mjs", "car_wheels.mjs", "car_lenses.mjs", "car_wells.mjs", "car_lamps.mjs", "car_fine.mjs", "car_sides.mjs", "car_rims.mjs", "car_bits.mjs", "../../docs/city/car-splits.mjs", "bike_parts.mjs", "../../docs/city/vehicles.mjs")


def unpacked(source: Path) -> Path:
    """The unpacked copy of a model where there is one, else the model itself. A copy older than the
    model or than what makes it is refused: the cars were imported anew without the headlamps and
    wheel wells they had been given since, and nothing said so."""
    copy = UNPACKED / source.name
    if not copy.exists():
        return source
    made_by = [source, *(ROOT / "tools/unreal" / name for name in UNPACKED_BY)]
    if copy.stat().st_mtime < max(f.stat().st_mtime for f in made_by if f.exists()):
        raise RuntimeError(f"{copy.name} is older than its model or its tools: node tools/unreal/unpack_models.mjs {UNPACKED} {source}")
    return copy


def import_model(entry: dict, parts: dict, paint) -> list[str]:
    """One model's parts as static meshes (replacing an earlier import), their materials set:
    the asset paths of its meshes."""
    task = unreal.AssetImportTask()
    task.filename = str(unpacked(Path(entry["source"])))
    task.destination_path = entry["folder"]
    task.automated = True
    task.replace_existing = True
    task.save = True
    _tools().import_asset_tasks([task])
    meshes, named = [], parts_named(unpacked(Path(entry["source"])))
    for path in sorted(unreal.EditorAssetLibrary.list_assets(entry["folder"], recursive=True)):
        # (A part an earlier import had and this file has not: a tyre now in the wheels.)
        if _plain(str(path).rsplit("/", 1)[-1].split(".")[0]) not in named:
            continue
        asset = unreal.EditorAssetLibrary.load_asset(path)
        if not isinstance(asset, unreal.StaticMesh):
            continue
        for i, slot in enumerate(asset.get_editor_property("static_materials")):
            name, kind = str(slot.material_slot_name).split("|")[0].lower(), part_kind(str(slot.material_slot_name))
            if entry["vertex_colour"] and entry["paint_slot"] and name.startswith(entry["paint_slot"].lower()):
                asset.set_material(i, paint)
            elif entry["vertex_colour"] or kind in ("glass", "lamp"):   # (a pictured model keeps its pictures)
                asset.set_material(i, parts[kind])
        # (The whole mesh as its fallback too: Unreal's own cut the wheels to a dozen sides, and that
        # is what a machine without Nanite, and every shadow and reflection, is drawn from.)
        unreal.KerbsideWorldLibrary.configure_surface_nanite(asset, True, 5, False, True)
        unreal.EditorAssetLibrary.save_loaded_asset(asset, only_if_is_dirty=False)
        meshes.append(f"{asset.get_path_name()}")
    if not meshes:
        raise RuntimeError(f"Interchange imported no meshes for {entry['source']}")
    return meshes


def meshes_there(entry: dict) -> list[str]:
    """The asset paths of a model imported before, as import_model gives them; none is an error."""
    named = parts_named(unpacked(Path(entry["source"])))
    meshes = [unreal.EditorAssetLibrary.load_asset(p) for p in sorted(unreal.EditorAssetLibrary.list_assets(entry["folder"], recursive=True))
              if _plain(str(p).rsplit("/", 1)[-1].split(".")[0]) in named]
    meshes = [m.get_path_name() for m in meshes if isinstance(m, unreal.StaticMesh)]
    if not meshes:
        raise RuntimeError(f"{entry['model']} was never imported")
    return meshes


def import_models(manifest: dict | None = None, only: set[str] | None = None) -> dict:
    """Every model's parts (with ``only``, those models' alone; the rest as they were imported)."""
    manifest = manifest or load_manifest()
    plan = import_plan(manifest)
    missing = missing_sources(plan)
    if missing:
        raise FileNotFoundError(f"live models not in this checkout: {missing}")
    vertex, paint = ensure_material(VERTEX_MATERIAL, False), ensure_material(PAINT_MATERIAL, True)
    parts = {kind: ensure_lamp() if kind == "lamp" else ensure_part(kind, vertex) for kind in PARTS}
    models = []
    for entry in plan:
        models.append({**entry, **extras_of(entry["source"]), "meshes": import_model(entry, parts, paint) if not only or entry["model"] in only else meshes_there(entry)})
        unreal.log(f"Kerbside live city: {entry['model']} ({len(models[-1]['meshes'])} parts)")
    import car_damage_setup
    worn = car_damage_setup.twins([path for m in models if m["model"] != "bike" for path in m["meshes"]], MATERIALS)
    unreal.log(f"Kerbside live city: {len(worn)} materials have a twin for a damaged car")
    return {"models": models, "kinds": kind_models(manifest)}


def write_config(models: list[dict], kinds: dict[str, str], import_yaw: float = 0.0) -> Path:
    project = Path(unreal.Paths.project_dir())
    config = project / "Config/DefaultGame.ini"
    original = config.read_text() if config.exists() else ""
    url = os.environ.get("KERBSIDE_LIVE_URL", DEFAULT_URL)
    import people_setup
    people = people_setup.people_meshes(Path(unreal.Paths.project_saved_dir()))
    config.write_text(managed(original, config_block(models, kinds, url=url, repo=repo_for(project), import_yaw=import_yaw,
                                                     people=people, looks=people_setup.people_looks(Path(unreal.Paths.project_saved_dir())))))
    return config


def place_live_city(world_or_level=None, import_yaw: float | None = None, signals: list | None = None) -> dict:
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
                              people=int(os.environ.get("KERBSIDE_LIVE_PEOPLE", "300")), vehicles=int(os.environ.get("KERBSIDE_LIVE_VEHICLES", "200")),
                              import_yaw=import_yaw)
    for key, value in settings.items():
        city.set_editor_property(key, value)
    import play_setup
    city.set_editor_property("play_material", play_setup.ensure_box())
    lenses = []
    for at, page_yaw, which in signals or []:
        lens = unreal.KerbsideSignalLens()
        for key, value in (("at", unreal.Vector(*at)), ("page_yaw", page_yaw), ("lens", which)):
            lens.set_editor_property(key, value)
        lenses.append(lens)
    if lenses:
        city.set_editor_property("signal_lenses", lenses)
        city.set_editor_property("signal_material", ensure_signal())
    world = getattr(world_or_level, "get_name", lambda: "the open level")()
    return {"enabled": True, "actor": city.get_name(), "world": world, "signal_lenses": len(lenses), **settings}


def main() -> None:
    import people_setup
    # (KERBSIDE_ONLY_MODELS=jeep,bike: those vehicles alone, the rest and the people as they are.)
    only = {name for name in os.environ.get("KERBSIDE_ONLY_MODELS", "").split(",") if name}
    if not only:
        people_setup.import_people()
    done = import_models(only=only)
    yaw = import_yaw_from_report(Path(unreal.Paths.project_saved_dir()))
    config = write_config(done["models"], done["kinds"], yaw)
    report = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/live_city.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"config": str(config), "import_yaw": yaw, "kinds": done["kinds"],
                                  "models": [{"model": m["model"], "meshes": m["meshes"], "kinds": m["kinds"]} for m in done["models"]]}, indent=1))
    fresh = len([m for m in done["models"] if not only or m["model"] in only])
    unreal.log(f"Kerbside live city: {len(done['models'])} models, {fresh} imported anew, settings in {config}")


if __name__ == "__main__" and unreal is not None:
    main()
