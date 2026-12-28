"""The street trees as Quixel's own in Unreal (docs/189-megascans-trees.md, "In Unreal").

The city's trees were the page's older drawings, baked tree by tree into each square's models. Here
they are 84 shapes (quixel_forms.mjs: fifteen Quixel trees, saplings to grown, natural and slim)
placed many times: one AKerbsideGrove a 125 m square, a component a shape, an instance a tree, each
standing as tall as the city measured it, its leaves tinted by its species, its real species and the
Quixel tree it is drawn as kept with it. Nanite draws them near and far, and the far copies of the
squares (HL_KerbsideTrees, instancing) point at the same 84.

In the editor, headless, with KERBSIDE_TREES one of:
    shapes  the models, pictures and materials, from KERBSIDE_FORMS (quixel_forms.mjs's folder)
    plant   KERBSIDE_LEVEL's trees taken up and these planted, for KERBSIDE_TILES ("-6:-2;-6:-3"), from
            KERBSIDE_GROVES, the export folders ("a;b") quixel_plan.mjs has been over

setup_world.py plants the same way when a tile's export has its trees/ file and the shapes are there.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

try:
    import unreal
except ImportError:          # (the plans are read, and tested, outside)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Vegetation/Quixel"
LEAF, BARK = f"{FOLDER}/M_KerbsideTreeLeaf", f"{FOLDER}/M_KerbsideTreeBark"
#: Past this a tree's leaves stand still: their shadows are then kept from one frame to the next.
SWAY_WITHIN_CM = 9000
#: The part of a leaf's picture that is leaf, by its alpha (the page's alphaTest).
LEAF_CUT = 0.42
#: The old trees' actors, by label: "Kerbside -7,-3 — foliage_model_round_-13_-5", "... — tree_palm".
OLD = re.compile(r"^Kerbside (-?\d+),(-?\d+) — (tree|foliage)_(model|palm|conifer|broad|street|columnar|deciduous)")
NEW = re.compile(r"^Kerbside trees (-?\d+),(-?\d+) at (-?\d+),(-?\d+)$")

#: A leaf: the scan's own colour, shaded as its card is in the crown (the corners' colour) and tinted by its species
#: (the instance's three numbers); some of the sun comes through it, warmer. It is lit as part of a round crown: its
#: corners' normals point out of the crown whichever side of the card is seen, so no crown is half black.
LEAF_HLSL = r"""
float3 C = Base * Shade.rgb * (dot(Tint, 1.0) > 0.01 ? Tint : float3(1, 1, 1)) * 1.15;
float g = dot(C, float3(0.2126, 0.7152, 0.0722));
Through = lerp(float3(g, g, g), C, 1.25) * float3(1.05, 1.0, 0.45) * 0.75;
Through = max(Through, 0.0);
float3 b = Bump; b.xy *= 0.8;
float3 n = normalize(N), t = normalize(T - n * dot(T, n));
NormalOut = normalize(t * b.x + cross(n, t) * b.y + n * max(b.z, 0.2));
return C;
"""
BARK_HLSL = r"""
float3 b = Bump; b.xy *= 1.1;
float3 n = normalize(N) * Side, t = normalize(T - n * dot(T, n));
NormalOut = normalize(t * b.x + cross(n, t) * b.y + n * max(b.z, 0.2));
return Base * Shade.rgb * 1.15;
"""
#: Its sway, in cm: foliage_setup.py's, from Sway = (how far up the tree, the shape's height in m); each tree at its own time.
WPO_HLSL = r"""
float t = saturate(Sway.x), hm = max(Sway.y, 0.5), ph = Own * 6.2832, v = Wind.z;
float gust = 0.62 + 0.38 * sin(Time * 0.31 + ph * 0.21) * sin(Time * 0.13 + ph * 0.7);
float swing = sin(Time * 6.2832 / sqrt(max(1.0, hm)) + ph), amp = hm * 100.0 * 0.0022 * v * gust;
float3 off = float3(Wind.xy * amp * t * t * (0.7 + 0.45 * swing), 0.0);
float flutter = sin(Time * (6.5 + v * 0.45) + dot(WorldPos, float3(0.131, 0.077, 0.113)));
return off + float3(-Wind.y * 0.6, Wind.x * 0.6, 0.5) * flutter * 0.6 * v * t * Leaf;
"""


def tiles_of(text: str) -> list[tuple[int, int]]:
    return [tuple(int(v) for v in t.split(":")) for t in text.split(";") if t]


def read_groves(folders: list[Path], tiles: list[tuple[int, int]]) -> dict[tuple[int, int], dict]:
    """{tile: its plan} from the export folders; every tile asked for must be in one."""
    out = {}
    for ix, iz in tiles:
        file = next((f for d in folders if (f := d / "trees" / f"tile_{ix}_{iz}.json").is_file()), None)
        if file is None:
            raise ValueError(f"no trees are planned for {ix}:{iz} in {[str(d) for d in folders]}")
        out[(ix, iz)] = json.loads(file.read_text())
        if out[(ix, iz)].get("left"):
            raise ValueError(f"{ix}:{iz}: {out[(ix, iz)]['left']} trees went out without their survey; export it again")
    return out


def transform_of(tree: list) -> tuple[tuple, float, float]:
    """((x, y, z) world cm, yaw, scale) of a planned tree. (three's yaw turns x toward -z, Unreal's X toward south.)"""
    x, y, z, yaw, scale = tree[:5]
    return (x * 100.0, z * 100.0, y * 100.0), -yaw, scale


# ---- in the editor ------------------------------------------------------------------------


def _lib():
    return unreal.EditorAssetLibrary


def _load(path: str):
    return _lib().load_asset(path) if _lib().does_asset_exist(path) else None


def _picture(file: Path, name: str, colour: bool, leaf: bool):
    path = f"{FOLDER}/Pictures/{name}"
    texture = _load(path)
    if texture:
        return texture
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(file)), ("destination_path", f"{FOLDER}/Pictures"), ("destination_name", name),
                       ("automated", True), ("replace_existing", True), ("save", True)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    texture = _load(path)
    if not texture:
        raise RuntimeError(f"{file} did not import")
    texture.set_editor_property("srgb", colour)
    if not colour:
        texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
        texture.set_editor_property("flip_green_channel", True)      # (the scans' relief is OpenGL's, up is green)
    if leaf and colour:
        # (Its smaller copies keep as much leaf as the picture has: without it a crown thins with distance.)
        texture.set_editor_property("do_scale_mips_for_alpha_coverage", True)
        texture.set_editor_property("alpha_coverage_thresholds", unreal.Vector4(0, 0, 0, LEAF_CUT))
    _lib().save_loaded_asset(texture, only_if_is_dirty=False)
    return texture


def _master(path: str, leaf: bool, pictures: dict):
    made = _load(path)
    if made:
        return made
    import foliage_setup
    import skins
    mel = unreal.MaterialEditingLibrary
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(path.rsplit("/", 1)[1], FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for key, value in (("used_with_instanced_static_meshes", True), ("used_with_nanite", True), ("tangent_space_normal", False), ("two_sided", leaf)):
        mat.set_editor_property(key, value)
    if leaf:
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
        mat.set_editor_property("opacity_mask_clip_value", LEAF_CUT)
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    X = lambda cls, y, x=-900: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    base, bump = X(unreal.MaterialExpressionTextureSampleParameter2D, -300), X(unreal.MaterialExpressionTextureSampleParameter2D, 0)
    for node, name, picture, kind in ((base, "Picture", pictures["colour"], "COLOR"), (bump, "Relief", pictures["relief"], "NORMAL")):
        node.set_editor_property("parameter_name", name)
        node.set_editor_property("texture", picture)
        node.set_editor_property("sampler_type", getattr(unreal.MaterialSamplerType, f"SAMPLERTYPE_{kind}"))
    ports = {"Base": (base, "RGB"), "Bump": (bump, "RGB"), "Shade": (X(unreal.MaterialExpressionVertexColor, 220), ""),
             "N": (X(unreal.MaterialExpressionVertexNormalWS, 320), ""), "T": (X(unreal.MaterialExpressionVertexTangentWS, 400), "")}
    outputs = {"NormalOut": "3"}
    if leaf:
        tint = X(unreal.MaterialExpressionPerInstanceCustomData3Vector, 480)
        tint.set_editor_property("data_index", 0)
        tint.set_editor_property("const_default_value", unreal.LinearColor(1, 1, 1, 1))
        ports["Tint"] = (tint, "")
        outputs["Through"] = "3"
    else:
        ports["Side"] = (X(unreal.MaterialExpressionTwoSidedSign, 480), "")
    look = skins.custom(mat, LEAF_HLSL if leaf else BARK_HLSL, list(ports), returns="3", outputs=outputs, at=(-300, 0), description="Kerbside tree " + ("leaf" if leaf else "bark"))
    collection = foliage_setup.ensure_collection()
    sway = X(unreal.MaterialExpressionTextureCoordinate, 700)
    sway.set_editor_property("coordinate_index", 1)
    wind = X(unreal.MaterialExpressionCollectionParameter, 780)
    wind.set_editor_property("collection", collection)
    wind.set_editor_property("parameter_name", "Wind")
    flutters = X(unreal.MaterialExpressionConstant, 860)
    flutters.set_editor_property("r", 1.0 if leaf else 0.0)
    moves = {"Sway": (sway, ""), "Wind": (wind, ""), "Leaf": (flutters, ""), "Own": (X(unreal.MaterialExpressionPerInstanceRandom, 940), ""),
             "Time": (X(unreal.MaterialExpressionTime, 1020), ""), "WorldPos": (X(unreal.MaterialExpressionWorldPosition, 1100), "")}
    offset = skins.custom(mat, WPO_HLSL, list(moves), returns="3", at=(-300, 800), description="Kerbside tree sway")
    for node, wires in ((look, ports), (offset, moves)):
        for name, (source, pin) in wires.items():
            if not mel.connect_material_expressions(source, pin, node, name):
                raise RuntimeError(f"{path}: {name} did not connect")
    rough, shine = X(unreal.MaterialExpressionConstant, 560, -300), X(unreal.MaterialExpressionConstant, 640, -300)
    rough.set_editor_property("r", 0.62 if leaf else 0.92)
    shine.set_editor_property("r", 0.2)
    P = unreal.MaterialProperty
    for node, pin, to in ((look, "", P.MP_BASE_COLOR), (look, "NormalOut", P.MP_NORMAL), (rough, "", P.MP_ROUGHNESS), (shine, "", P.MP_SPECULAR), (offset, "", P.MP_WORLD_POSITION_OFFSET),
                          *(((look, "Through", P.MP_SUBSURFACE_COLOR), (base, "A", P.MP_OPACITY_MASK)) if leaf else ())):
        if not mel.connect_material_property(node, pin, to):
            raise RuntimeError(f"{path}: {to} did not connect")
    mel.recompile_material(mat)
    _lib().save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def _look(name: str, master, colour, relief):
    path = f"{FOLDER}/{name}"
    mi = _load(path)
    if not mi:
        mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, FOLDER, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        unreal.MaterialEditingLibrary.set_material_instance_parent(mi, master)
    for key, picture in (("Picture", colour), ("Relief", relief)):
        unreal.MaterialEditingLibrary.set_material_instance_texture_parameter_value(mi, key, picture)
    _lib().save_loaded_asset(mi, only_if_is_dirty=False)
    return mi


def shapes(folder: Path) -> dict:
    """The 84 models with their materials and a trunk to walk into, made once; a form made before is left."""
    spec = json.loads((folder / "forms.json").read_text())
    pictures = Path(spec["pictures"])
    looks = {}
    for kit, K in spec["kits"].items():
        file = K["pictures"]
        got = {key: _picture(pictures / file[key], f"T_{kit}_{key}", colour, key.startswith("leaf"))
               for key, colour in (("leaf", True), ("leafNormal", False), ("bark", True), ("barkNormal", False))}
        leaf = _master(LEAF, True, {"colour": got["leaf"], "relief": got["leafNormal"]})
        bark = _master(BARK, False, {"colour": got["bark"], "relief": got["barkNormal"]})
        looks[kit] = {"leaves": _look(f"MI_{kit}_leaf", leaf, got["leaf"], got["leafNormal"]), "bark": _look(f"MI_{kit}_bark", bark, got["bark"], got["barkNormal"])}
    wanted = {F["asset"]: F for F in spec["forms"].values()}
    missing = [name for name in wanted if not _lib().does_asset_exist(f"{FOLDER}/{name}")]
    if missing:
        inbox = f"{FOLDER}/In"
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(folder / "forms.glb")), ("destination_path", inbox), ("automated", True), ("replace_existing", True), ("save", False)):
            task.set_editor_property(key, value)
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        for path in _lib().list_assets(inbox, recursive=True):
            mesh = _lib().load_asset(path)
            if isinstance(mesh, unreal.StaticMesh) and (name := mesh.get_name()) in missing:
                if not _lib().rename_loaded_asset(mesh, f"{FOLDER}/{name}"):
                    raise RuntimeError(f"{name} could not be put in its place")
                missing.remove(name)
        if missing:
            raise RuntimeError(f"{len(missing)} forms did not come in: {missing[:5]}")
        _lib().delete_directory(inbox)
    made = 0
    for name, F in wanted.items():
        mesh = _load(f"{FOLDER}/{name}")
        slots = [str(s.get_editor_property("material_slot_name")) for s in mesh.get_editor_property("static_materials")]
        if sorted(slots) != ["bark", "leaves"]:
            raise RuntimeError(f"{name} has the slots {slots}")
        for i, slot in enumerate(slots):
            mesh.set_material(i, looks[F["kit"]][slot])
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, True, 2, True, False):
            raise RuntimeError(f"{name}: Nanite was not set")
        _trunk(mesh, F["trunk"])
        mesh.set_editor_property("asset_import_data", None)
        _lib().save_loaded_asset(mesh, only_if_is_dirty=False)
        height = mesh.get_bounds().box_extent.z * 2
        if abs(height - F["height_m"] * 100) > 0.08 * F["height_m"] * 100:
            raise RuntimeError(f"{name} came in {height:.0f} cm tall, not {F['height_m'] * 100:.0f}")
        made += 1
    return {"shapes": made, "materials": len(looks) * 2}


def _trunk(mesh, trunk: dict) -> None:
    """One upright capsule where the trunk is; the crown stops nobody."""
    if not unreal.KerbsideWorldLibrary.trunk_collision(mesh, unreal.Vector(trunk["x"] * 100, trunk["z"] * 100, 0), trunk["r"] * 100, trunk["top"] * 100):
        raise RuntimeError(f"{mesh.get_name()}: its trunk was not set")


_PHYSICS: dict = {}


def ready() -> bool:
    """Whether the shapes are in this project (they are Quixel's, and in no repository)."""
    return _lib().does_directory_exist(FOLDER) and _lib().does_asset_exist(LEAF)


def stand(actors, streaming, tile: dict, export: Path, tile_actors: list) -> int | None:
    """For setup_world.py: a tile just laid has its baked trees taken out again and these planted; None where its export
    has no plan (quixel_plan.mjs) or the project no shapes."""
    if not (export / "trees" / f"tile_{tile['ix']}_{tile['iz']}.json").is_file() or not ready():
        return None
    key = (tile["ix"], tile["iz"])
    plan = read_groves([export], [key])[key]
    for actor, surfaces in tile_actors:
        if all(s.startswith(("tree:", "foliage:")) for s in surfaces):
            actors.destroy_actor(actor)
    return plant(actors, streaming, key, plan)


def plant(actors, streaming, tile: tuple[int, int], plan: dict) -> int:
    """A tile's groves stood in the open map; how many trees."""
    import setup_world
    stood, what = 0, setup_world.archetype("tree:quixel")
    solid = setup_world.physical_material(what["material"], _PHYSICS)
    for cell, kinds in sorted(plan["cells"].items()):
        cx, cz = (int(v) for v in cell.split(":"))
        size = plan["cell_m"] * 100.0
        ground = min(t[1] for trees in kinds.values() for t in trees) * 100.0
        grove = actors.spawn_actor_from_class(unreal.KerbsideGrove, unreal.Vector((cx + 0.5) * size, (cz + 0.5) * size, ground))
        grove.set_actor_label(f"Kerbside trees {tile[0]},{tile[1]} at {cx},{cz}")
        grove.set_folder_path("Kerbside/Trees")
        grove.set_editor_property("tags", [unreal.Name(f"kerbside.{field}:{what[key]}") for field, key in (("archetype", "id"), ("material", "material"), ("traversal", "traversal"))])
        for kind, trees in sorted(kinds.items()):
            mesh = _load(f"{FOLDER}/SM_Tree_" + re.sub(r"[^A-Za-z0-9]+", "_", kind))
            if mesh is None:
                raise RuntimeError(f"{kind} has no shape; run KERBSIDE_TREES=shapes first")
            at, tints, names = [], [], []
            for tree in trees:
                place, yaw, scale = transform_of(tree)
                at.append(unreal.Transform(location=unreal.Vector(*place), rotation=unreal.Rotator(roll=0, pitch=0, yaw=yaw), scale=unreal.Vector(scale, scale, scale)))
                tints.append(unreal.LinearColor(*tree[5:8], 1))
                name = unreal.KerbsideTreeName()
                name.set_editor_property("species", tree[8])
                name.set_editor_property("quixel", tree[9])
                names.append(name)
            if grove.plant(mesh, at, tints, names, SWAY_WITHIN_CM) != len(trees):
                raise RuntimeError(f"{grove.get_actor_label()}: not every {kind} was planted")
            stood += len(trees)
        for component in grove.get_components_by_class(unreal.InstancedStaticMeshComponent):
            component.set_phys_material_override(solid)
        streaming.assign(grove, [what["id"]], None)
    return stood


def replant() -> dict:
    """The old trees of KERBSIDE_TILES taken up, wherever their label says they are, and the new ones planted."""
    import patch_tiles
    import streaming_setup
    level, tiles = os.environ["KERBSIDE_LEVEL"], tiles_of(os.environ["KERBSIDE_TILES"])
    groves = read_groves([Path(d) for d in os.environ["KERBSIDE_GROVES"].split(";") if d], tiles)
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    mine = lambda label: bool((m := OLD.match(label) or NEW.match(label)) and (int(m[1]), int(m[2])) in groves)  # noqa: E731
    old = [d for d in (known[1] if isinstance(known, tuple) else known) if mine(str(d.get_editor_property("label")))]
    lib.load_actors([d.get_editor_property("guid") for d in old])
    gone = sum(int(actors.destroy_actor(a)) for a in list(actors.get_all_level_actors()) if mine(str(a.get_actor_label())))
    if gone != len(old):
        raise RuntimeError(f"{gone} of {len(old)} old tree actors could be taken up")
    streaming = streaming_setup.Streaming()
    done = {"tiles": len(tiles), "old_actors": gone, "trees": sum(plant(actors, streaming, tile, plan) for tile, plan in groves.items()),
            "groves": sum(len(p["cells"]) for p in groves.values())}
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    patch_tiles.forget([str(d.get_editor_property("actor_package")) for d in old], Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())))
    return done


if __name__ == "__main__" and unreal is not None:
    what = os.environ["KERBSIDE_TREES"]
    unreal.log_warning(f"KERBSIDE TREES {what} {json.dumps(shapes(Path(os.environ['KERBSIDE_FORMS'])) if what == 'shapes' else replant())}")
