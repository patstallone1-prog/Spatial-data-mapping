"""A finished city's walls, roofs and grass brought up to docs/183 where they stand, with no new export.

A wall in Unreal wears an instance of the one skin master (surfaces_setup.py), and the instance says
which pattern it is laid in; how the pattern takes light, dirt and lost paint is in the master and a
few numbers. So the instances are given the new master and the new numbers, board patterns that have
gone become the planks that replaced them, and a pitched roof, known by the page's own painted
picture, gets its relief over that picture's mean. The grass fields keep their squares
(rekind_sods.py) and get the tufts.

In the editor, headless, with KERBSIDE_REFRESH one of:
    looks   the instances named in KERBSIDE_LOOKS (a JSON list), else every one of the old masters'
    flags   the masters marked for instanced meshes (a refresh made before this was in surfaces_setup.py)
    wire    the chain link's looks given its own material (surfaces_setup.py WIRE), known by the pictures its tiles' materials hold
    overhead  the wires over the street off Nanite and never thinner than a pixel, with the check (overhead_wire.py, docs/209); KERBSIDE_KEEP: where each file goes as it was
    wirelook  only that material, made again where its shader has changed (WIRE_HLSL), and the fences that wear it off Nanite
    boards  the looks that hold a floor's wood (surfaces_setup.py WOODS) given the boards' master: no piece of the map changes
    lifts   the ground of KERBSIDE_LEVEL at the heights ground_setup.py LIFTS_CM has now (what lies under the walks down again)
    sward   the grass's look (docs/grass-strands.mjs GRASS_LOOK, through grass_shape.json) in the material already made,
            the flat lawns (ground_setup.py LAWN_GAIN) and the parks of the city beyond the edge
    lawns   the flat lawns alone (lawn_gain): a few numbers, no shader made again
    grass   the fields of KERBSIDE_LEVEL, from KERBSIDE_SODS (rekind_sods.py's folder), and its plain walls (``plain``)
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import skins  # noqa: E402

try:
    import unreal
except ImportError:          # (what each look becomes is worked out, and tested, outside)
    unreal = None

OLD = {"M_KerbsideSkin2": "solid", "M_KerbsideSkinCut2": "cut"}
#: Surfaces that can be a plain painted wall, and the actors that hold them (setup_world.py's labels).
PLAIN = {"building", "inferred_storefront"}
PLAIN_LABEL = re.compile(r"^Kerbside -?\d+,-?\d+ — .*(building|inferred_storefront)")
LOOK = re.compile(r"^MI_KerbsideSkin(Cut)?2_[0-9a-f]{12}$")


def table() -> dict:
    return json.loads((HERE / "skin_table.json").read_text())


def becomes(name: str, relief: str | None, picture: str | None, shade: float, made: dict) -> dict | None:
    """What an old look is made of now: {spec, mean (a roof's), same: the pattern it had, so how strongly it is
    laid on (a landmark's own) is kept}; None where it stays as it was.
    ``relief``: its relief picture's name (T_..._nh); ``picture``: its own; ``shade``: SkinS's first number."""
    roof = made["roofs"].get(picture or "")
    if roof and not relief:
        return {"spec": made["specs"][roof["spec"]], "mean": roof["mean"], "same": False}
    pattern = next((p for p in made["of"] if relief == skins.asset_name(f"{p}-nh.png")), None)
    label = made["of"].get(pattern)
    if relief == "T_brick_running_nh" or (label == "brick" and shade < 0.6):
        pattern, label = pattern or "brick-running", "painted_brick"
    if not label:
        return None
    mine = {k: s for k, s in made["specs"].items() if k.startswith(f"{label}/")}
    spec = next((s for s in mine.values() if s["pattern"] == pattern), None)
    if spec is None:         # (a pattern that has gone: one of its class's, always the same one for the same look)
        spec = mine[f"{label}/{int(hashlib.sha1(name.encode()).hexdigest(), 16) % len(mine)}"]
    return {"spec": spec, "mean": None, "same": spec["pattern"] == pattern}


# ---- in the editor ------------------------------------------------------------------------


def looks() -> dict:
    import surfaces_setup as surfaces
    mel, lib, made = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary, table()
    named = os.environ.get("KERBSIDE_LOOKS")
    folder = f"{surfaces.FOLDER}/Looks"
    names = json.loads(Path(named).read_text()) if named else [p.rsplit("/", 1)[1].split(".")[0] for p in lib.list_assets(folder, recursive=False)]
    names = [n for n in names if LOOK.match(n)]
    s = surfaces.Surfaces({"skins": {k: {"relief": spec} for k, spec in made["specs"].items()}})
    masters = {"M_KerbsideSkin2": s.solid, "M_KerbsideSkinCut2": s.cut}
    white = mel.get_material_default_texture_parameter_value(s.solid, "Picture")
    counts = {"looks": len(names), "given": 0, "skinned": 0, "roofs": 0, "kept": 0, "missing": 0}
    for n, name in enumerate(names):
        mi = lib.load_asset(f"{folder}/{name}")
        parent = mi.get_editor_property("parent") if mi else None
        if not mi or not parent:
            counts["missing"] += 1
            continue
        master = masters.get(parent.get_name())
        if master is None:   # (done by an earlier run)
            counts["kept"] += 1
            continue
        textures, vectors = surfaces._values(mi, "texture_parameter_values"), surfaces._values(mi, "vector_parameter_values")
        name_of = lambda key: textures[key].get_name() if textures.get(key) else None  # noqa: E731
        shade = vectors["SkinS"].r if "SkinS" in vectors else 1.0
        new = becomes(name, name_of("SkinRelief"), name_of("Picture"), shade, made)
        mel.set_material_instance_parent(mi, master)
        counts["given"] += 1
        numbers = skins.parameters({"relief": new["spec"]}) if new else None
        if numbers and numbers["colour"] in s.photos and numbers["relief"] in s.reliefs:
            mel.set_material_instance_texture_parameter_value(mi, "SkinPhoto", s.photos[numbers["colour"]])
            mel.set_material_instance_texture_parameter_value(mi, "SkinRelief", s.reliefs[numbers["relief"]])
            for key in ("K", "Mean", "Fin", "Bare") if new["same"] else ("K", "Mean", "S", "Fin", "Bare"):
                mel.set_material_instance_vector_parameter_value(mi, f"Skin{key}", unreal.LinearColor(*numbers[key]))
            counts["skinned"] += 1
            if new["mean"]:
                tint = vectors.get("Tint") or unreal.LinearColor(1, 1, 1, 1)
                mel.set_material_instance_texture_parameter_value(mi, "Picture", white)
                mel.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(tint.r * new["mean"][0], tint.g * new["mean"][1], tint.b * new["mean"][2], 1.0))
                counts["roofs"] += 1
        lib.save_loaded_asset(mi, only_if_is_dirty=False)
        if n % 500 == 499:
            unreal.log_warning(f"KERBSIDE LOOKS {n + 1} of {len(names)}")
            unreal.SystemLibrary.collect_garbage()
    return counts


def wire() -> dict:
    """Every look holding the chain link's picture moved onto the wire's own master: the fences wear them already."""
    import surfaces_setup as surfaces
    from ground_setup import picture_of
    mel, lib = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary
    known = unreal.AssetRegistryHelpers.get_asset_registry()
    tiles = [a for a in known.get_assets_by_path("/Game/KerbsideRuntime/Tiles", recursive=True)
             if "/Materials/" in str(a.package_name) and surfaces.WIRE_SURFACE.match(str(a.asset_name))]
    pictures = {p.get_path_name() for a in tiles if (p := picture_of(a.get_asset()))}
    master, moved, folder = surfaces.wire_master(), [], f"{surfaces.FOLDER}/Looks"
    if not pictures:
        raise RuntimeError("no chain link's picture was found")
    for path in lib.list_assets(folder, recursive=False):
        name = path.rsplit("/", 1)[1].split(".")[0]
        if not name.startswith("MI_KerbsideSkinCut"):
            continue
        mi = lib.load_asset(path)
        picture = surfaces._values(mi, "texture_parameter_values").get("Picture")
        if picture is None or picture.get_path_name() not in pictures:
            continue
        mel.set_material_instance_parent(mi, master)
        lib.save_loaded_asset(mi, only_if_is_dirty=False)
        moved.append(name)
    # A fence that went in before the looks were shared wears its own import's material: 131 of the city's 145 were posts
    # and a rail with nothing between (2026-12-29). They take the look the courts' wire has.
    looks = [p for p in lib.list_assets(folder, recursive=False) if own_wire(p.rsplit("/", 1)[1].split(".")[0])]
    if not looks:
        raise RuntimeError(f"no look of {surfaces.WIRE} to give the fences")
    look, given = lib.load_asset(looks[0]), 0
    for a in known.get_assets_by_path("/Game/KerbsideRuntime/Tiles", recursive=True):
        if "/StaticMeshes/" not in str(a.package_name) or not surfaces.WIRE_SURFACE.match(str(a.asset_name)):
            continue
        mesh, new = a.get_asset(), False
        for i, slot in enumerate(mesh.static_materials):
            worn = slot.material_interface
            if worn is None or (surfaces.WIRE_SURFACE.match(worn.get_name()) and worn.get_base_material().get_name() != surfaces.WIRE):
                mesh.set_material(i, look)
                new = True
        if new:
            if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
                raise RuntimeError(f"{a.package_name} was not saved")
            given += 1
    return {"wire_materials": len(tiles), "pictures": sorted(pictures), "moved": moved, "look": looks[0], "fences_given_it": given}


def wirelook() -> dict:
    """The wire's own material as WIRE_HLSL now has it, and how many of the fences' looks stand on it."""
    import surfaces_setup as surfaces
    lib = unreal.EditorAssetLibrary
    path = f"{surfaces.FOLDER}/{surfaces.WIRE}"
    if not lib.does_asset_exist(path):
        raise RuntimeError(f"no {surfaces.WIRE} to make again")
    was = lib.get_metadata_tag(lib.load_asset(path), surfaces.WIRE_TAG)
    master = surfaces.wire_master()
    looks = [p for p in lib.list_assets(f"{surfaces.FOLDER}/Looks", recursive=False) if own_wire(p.rsplit("/", 1)[1].split(".")[0])]
    # (The fences that wear it off Nanite, which draws nothing see-through: docs/202.)
    plain, known = 0, unreal.AssetRegistryHelpers.get_asset_registry()
    for a in known.get_assets_by_path("/Game/KerbsideRuntime/Tiles", recursive=True):
        if "/StaticMeshes/" not in str(a.package_name):
            continue
        name = str(a.asset_name)
        if not surfaces.WIRE_SURFACE.match(name):
            continue
        mesh = a.get_asset()
        worn = [s.material_interface.get_base_material().get_name() for s in mesh.static_materials if s.material_interface]
        if surfaces.WIRE not in worn or not mesh.get_editor_property("nanite_settings").get_editor_property("enabled"):
            continue
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, False, 0, False, False) or not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"{a.package_name} was not taken off Nanite")
        plain += 1
    return {"was": was, "now": lib.get_metadata_tag(master, surfaces.WIRE_TAG), "looks": len(looks), "taken_off_nanite": plain}


def boards() -> dict:
    """Every look holding one of the floors' woods moved onto the boards' master; the floors wear them already."""
    import surfaces_setup as surfaces
    mel, lib, folder = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary, f"{surfaces.FOLDER}/Looks"
    solid = lib.load_asset(f"{surfaces.FOLDER}/{surfaces.SOLID}")
    kept = {key: mel.get_material_default_texture_parameter_value(solid, f"Skin{key}") for key in ("Relief", "Weather")}
    master = surfaces._master(surfaces.BOARDS, False, flat=kept["Relief"], weather=kept["Weather"], boards=True)
    named = json.loads(Path(os.environ["KERBSIDE_LOOKS"]).read_text())
    moved, left = {}, []
    for name in named:
        mi = lib.load_asset(f"{folder}/{name}")
        picture = surfaces._values(mi, "texture_parameter_values").get("Picture") if mi else None
        row = surfaces.WOODS.get(picture.get_name()) if picture else None
        if row is None:
            left.append(name)
            continue
        mel.set_material_instance_parent(mi, master)
        mel.set_material_instance_vector_parameter_value(mi, "Board", unreal.LinearColor(*row))
        now = surfaces._values(mi, "texture_parameter_values").get("Picture")
        if now != picture or not lib.save_loaded_asset(mi, only_if_is_dirty=False):
            raise RuntimeError(f"{name} did not keep its picture or was not saved")
        moved[picture.get_name()] = moved.get(picture.get_name(), 0) + 1
    return {"moved": moved, "left": left}


def overhead() -> dict:
    """The wires over the street off Nanite, in their own material, and the check of all of them (overhead_wire.py, docs/209)."""
    import overhead_wire
    return overhead_wire.refresh()


def lifts() -> dict:
    """Every piece of the ground of KERBSIDE_LEVEL as high as LIFTS_CM says, where it stands at another of its heights."""
    import ground_setup
    level = os.environ["KERBSIDE_LEVEL"]
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    ground = re.compile(r"^(walk|walk_underlay|walk_fill_underlay|tactile_warning|tree_pit|tree_pit_soil|parking_lot|parking_bays|parking_wheel_stop)$")
    mine = [d for d in (known[1] if isinstance(known, tuple) else known)
            if ground.match(re.sub(r"[_:]geometry$", "", ground_setup.surface_of_label(str(d.get_editor_property("label"))).split("|")[0]))]
    lib.load_actors([d.get_editor_property("guid") for d in mine])
    moved, seen = {}, 0
    for actor in actors.get_all_level_actors():
        surface = ground_setup.surface_of_label(str(actor.get_actor_label()))
        if not ground.match(re.sub(r"[_:]geometry$", "", surface.split("|")[0])):
            continue
        seen += 1
        at, up = actor.get_actor_location(), ground_setup.lift_of(surface)
        if abs(at.z - up) < 0.01:
            continue
        if not 0 <= at.z <= 3:
            raise RuntimeError(f"{actor.get_actor_label()} stands at {at.z}: not a height of this list's")
        actor.modify()
        actor.set_actor_location(unreal.Vector(at.x, at.y, up), False, False)
        moved[surface] = moved.get(surface, 0) + 1
    if seen < len(mine):
        raise RuntimeError(f"{seen} of {len(mine)} pieces of the ground were loaded")
    if moved and not unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True):
        raise RuntimeError("the map was not saved")
    return {"ground": seen, "moved": moved}


def own_wire(name: str) -> bool:
    """A shared look made straight from the wire's master."""
    return name.startswith("MI_KerbsideWire_")


def flags() -> dict:
    """The new masters marked for every kind of mesh they are drawn on (a game draws an unmarked one grey)."""
    import material_flags
    import surfaces_setup as surfaces
    paths = [f"{surfaces.FOLDER}/{name}" for name in (surfaces.SOLID, surfaces.CUT)]
    # (And the grass's colour as grass_setup.py has it now, in the material already made.)
    import grass_setup
    grass_ = unreal.EditorAssetLibrary.load_asset(f"{grass_setup.FOLDER}/{grass_setup.MATERIAL}")
    node = unreal.MaterialEditingLibrary.get_material_property_input_node(grass_, unreal.MaterialProperty.MP_BASE_COLOR)
    if not isinstance(node, unreal.MaterialExpressionCustom):
        raise RuntimeError("the grass's colour is not where it was put")
    if str(node.get_editor_property("code")) != grass_setup.GRASS_COLOUR:
        node.set_editor_property("code", grass_setup.GRASS_COLOUR)
        unreal.MaterialEditingLibrary.recompile_material(grass_)
        unreal.EditorAssetLibrary.save_loaded_asset(grass_, only_if_is_dirty=False)
    grass_setup.kept_whole(unreal.EditorAssetLibrary.load_asset(f"{grass_setup.FOLDER}/{grass_setup.PICTURE}"))
    return {p.rsplit("/", 1)[1]: material_flags.mark(unreal.EditorAssetLibrary.load_asset(p), material_flags.usages_for(p)) for p in paths}


def lawns() -> int:
    """The flat lawns, under and beyond the strands, given the strands' own green (ground_setup.py lawn_gain)."""
    import ground_setup
    mel, lib, n = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary, 0
    for path in lib.list_assets(f"{ground_setup.FOLDER}/Pictured", recursive=False):
        name = path.rsplit("/", 1)[1].split(".")[0]
        if not name.endswith("_lawn") or "kx_" not in name:
            continue
        mi = lib.load_asset(path)
        mel.set_material_instance_vector_parameter_value(mi, "Gain", unreal.LinearColor(*ground_setup.lawn_gain(name), 1))
        mel.update_material_instance(mi)
        lib.save_loaded_asset(mi, only_if_is_dirty=False)
        n += 1
    return n


def sward() -> dict:
    import grass_setup
    mel, lib, done = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary, {"nodes": 0, "lawns": 0}
    mat = lib.load_asset(f"{grass_setup.FOLDER}/{grass_setup.MATERIAL}")
    colour = mel.get_material_property_input_node(mat, unreal.MaterialProperty.MP_BASE_COLOR)
    blade = mel.get_material_property_input_node(mat, unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
    for node, code in ((colour, grass_setup.GRASS_COLOUR), (blade, grass_setup.GRASS_WPO)):
        if not isinstance(node, unreal.MaterialExpressionCustom):
            raise RuntimeError("the grass's shader is not where it was put")
        if str(node.get_editor_property("code")) != code:
            node.set_editor_property("code", code)
            done["nodes"] += 1
    if done["nodes"]:
        mel.recompile_material(mat)
        lib.save_loaded_asset(mat, only_if_is_dirty=False)
    done["lawns"] = lawns()
    import far_city_setup
    far_city_setup.ensure_material("far_plain", None)
    return done


def plain(actors) -> dict:
    """Walls with nothing on them (a roof's parapet, a plain shopfront: the page's module 12 and storefront-renderer.mjs)
    given smooth render: their old look tells them from nothing else, their slot's name does. Loaded a few hundred at a time."""
    import surfaces_setup as surfaces
    mel, lib, made = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary, table()
    spec = made["specs"]["stucco_render/4"]
    s = surfaces.Surfaces({"skins": {"plain": {"relief": spec}}})
    numbers, given, looks_made = s.skins["plain"], 0, {}
    world = unreal.WorldPartitionBlueprintLibrary
    known = world.get_actor_descs()
    mine = [d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
            if PLAIN_LABEL.match(str(d.get_editor_property("label")))]
    for at in range(0, len(mine), 200):
        world.load_actors(mine[at:at + 200])
        for actor in actors.get_all_level_actors():
            component = actor.get_component_by_class(unreal.StaticMeshComponent) if PLAIN_LABEL.match(str(actor.get_actor_label())) else None
            mesh = component.get_editor_property("static_mesh") if component else None
            for i, slot in enumerate(mesh.get_editor_property("static_materials") if mesh else []):
                surface, skin = skins.split(str(slot.material_slot_name).split("|")[0])
                look = component.get_material(i)
                if surface not in PLAIN or skin or not look or not LOOK.match(look.get_name()):
                    continue
                textures = surfaces._values(look, "texture_parameter_values")
                if textures.get("SkinRelief") or textures.get("Picture"):
                    continue
                name = f"{look.get_name()}_render"
                if name not in looks_made:
                    path = f"{surfaces.FOLDER}/Looks/{name}"
                    mi = lib.load_asset(path) if lib.does_asset_exist(path) else lib.duplicate_asset(look.get_path_name().split(".")[0], path)
                    mel.set_material_instance_texture_parameter_value(mi, "SkinPhoto", s.photos[numbers["colour"]])
                    mel.set_material_instance_texture_parameter_value(mi, "SkinRelief", s.reliefs[numbers["relief"]])
                    for key in ("K", "Mean", "S", "Fin", "Bare"):
                        mel.set_material_instance_vector_parameter_value(mi, f"Skin{key}", unreal.LinearColor(*numbers[key]))
                    lib.save_loaded_asset(mi, only_if_is_dirty=False)
                    looks_made[name] = mi
                actor.modify()
                component.set_material(i, looks_made[name])
                given += 1
    return {"plain_actors": len(mine), "plain_walls": given, "plain_looks": len(looks_made)}


def grass() -> dict:
    import foliage_setup
    import grass_setup
    level, sods = os.environ["KERBSIDE_LEVEL"], json.loads((Path(os.environ["KERBSIDE_SODS"]) / "fields.json").read_text())
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    mine = [d for d in (known[1] if isinstance(known, tuple) else known) if str(d.get_editor_property("label")).startswith("Kerbside grass ")]
    lib.load_actors([d.get_editor_property("guid") for d in mine])
    work = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir())) / "KerbsideGrass"
    work.mkdir(parents=True, exist_ok=True)
    meshes, material = grass_setup.ensure_grass(work, foliage_setup.ensure_collection())
    reach = [level_["to"] * 100.0 for level_ in grass_setup.SHAPE["levels"]]
    done = {"fields": len(mine), "planted": 0, "sods": 0}
    for actor in actors.get_all_level_actors():
        if not isinstance(actor, unreal.KerbsideGrassField):
            continue
        entry = sods.get(actor.get_package().get_name().rsplit("/", 1)[1])
        if not entry or entry["count"] != actor.held():
            raise RuntimeError(f"{actor.get_actor_label()} holds {actor.held()} squares, not {entry and entry['count']}")
        actor.modify()
        if actor.plant_sods(meshes, reach, material, entry["file"]) != entry["count"]:
            raise RuntimeError(f"{actor.get_actor_label()} did not take its squares")
        done["planted"] += 1
        done["sods"] += entry["count"]
    if done["planted"] != len(mine) or done["planted"] != len(sods):
        raise RuntimeError(f"{done} of {len(sods)} fields")
    done.update(plain(actors))
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    return done


if __name__ == "__main__" and unreal is not None:
    what = os.environ["KERBSIDE_REFRESH"]
    unreal.log_warning(f"KERBSIDE REFRESHED {what} {json.dumps({'looks': looks, 'grass': grass, 'flags': flags, 'sward': sward, 'lawns': lawns, 'wire': wire, 'wirelook': wirelook, 'lifts': lifts, 'overhead': overhead, 'boards': boards}[what]())}")
