"""The finished map's tree openings, poles and fallen leaves put right, in one start of the editor (docs/226).

    KERBSIDE_LEVEL=/Game/KerbsideRuntime/Maps/City_r1223d KERBSIDE_MENDS=<street-mends.json.gz> KERBSIDE_LEAVES=<leaves.json.gz> \
    KERBSIDE_BACKUP=<folder> UnrealEditor-Cmd <project> -run=pythonscript -script=<here>/mend_streets.py

KERBSIDE_STREETS, any of, all by default and in this order:
    look     every planned corner is looked for in the map's own models; nothing is changed. What is not found is named.
    move     openings and poles: the models' corners moved (street_mends.py), each model copied to KERBSIDE_BACKUP first;
             the signals' lenses go along with their poles
    leaves   the drifts, their pictures and material (unreal/assets/leaves), and an AKerbsideLeaves a 125 m block
    pads     the corners' bumpy pads in their own, deeper yellow (ground_setup.PAD_GAIN): looks only

KERBSIDE_TILES ("-6:-2;-6:-3") keeps it to some squares. Run again, it changes nothing twice: a mended model
carries a tag (DONE), and a block's leaves are taken up before they are laid.

What changes in the map: models named tree_pit*, pebbles*, furniture_tree_grate* and furniture_* in the squares' own folders (the
files only, no actor); the looks of the bumpy pads; the living city's actor (its lenses); new actors "Kerbside leaves x,z". No far copy (HLOD) needs building.
"""
from __future__ import annotations

import array
import base64
import gzip
import json
import os
import re
import shutil
import sys
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)

try:
    import unreal
except ImportError:          # (the choosing is tested outside)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Vegetation/Leaves"
LEAVES = re.compile(r"^Kerbside leaves (-?\d+),(-?\d+)$")
PIECE = re.compile(r"^Kerbside (-?\d+),(-?\d+) — (.+)$")
WHAT = {"openings": re.compile(r"^(tree_pit|pebbles|furniture[_:]tree_grate)"), "poles": re.compile(r"^furniture[_:](?!tree_grate)")}
#: A drift is a few centimetres of leaf: past this nobody makes one out.
SEEN_CM = 5500
LEAF_CUT = 0.42
NEAR_CM = 0.15
#: The sidewalk itself, not what is laid under it; and an opening's sheet, not its earth.
SIDEWALK, PIT = re.compile(r"^walk(?!\w*(underlay|fill))"), re.compile(r"^tree_pit(?!_soil)")
#: The tag of a sidewalk that is cut out under its openings.
CUT = "KerbsideStreetsCut0102"
#: The tag a mended model carries, so that no run raises it twice.
DONE = "KerbsideStreets0102"
#: A lens or a lamp's light this near one of the boxes that move hangs there (cm).
HANGS_CM = 35


def points(text: str) -> list[tuple[float, float, float]]:
    flat = array.array("f", base64.b64decode(text))
    return list(zip(flat[0::3], flat[1::3], flat[2::3], strict=True))


def wanted(label: str, tiles: dict) -> tuple[str, str] | None:
    """(square, kind of mend) of an actor by its label, None where nothing is planned for it."""
    m = PIECE.match(label)
    if not m or (key := f"{m[1]}_{m[2]}") not in tiles:
        return None
    return next(((key, kind) for kind, rx in WHAT.items() if rx.match(m[3]) and kind in tiles[key]), None)


def moved_with(at: tuple[float, float, float], poles: list[dict]) -> tuple[float, float, float] | None:
    """How a lens or a light at (x, y, z) cm moves with the pole it hangs on (cm, Unreal's axes)."""
    best, near = None, HANGS_CM
    p = (at[0], at[2], at[1])                                        # (the boxes are the page's: x, height, z, in m)
    for q in poles:
        for box in q["hangs"]:
            far = sum(max(100 * box[k] - p[k], 0, p[k] - 100 * box[k + 3]) ** 2 for k in range(3)) ** 0.5
            if far <= near:
                best, near = q, far
    return best and (best["by"][0] * 100, best["by"][2] * 100, best["by"][1] * 100)


def short(planned: dict[str, int], found: dict[str, int]) -> dict[str, list[int]]:
    """Where fewer corners are in the map than planned: {square and kind: [found, planned]}. (A corner may be there twice, for two faces.)"""
    return {k: [found.get(k, 0), n] for k, n in planned.items() if found.get(k, 0) < n}


def kept(content: Path, keep: Path, package: str) -> Path:
    """A package's file copied to ``keep`` as it is before the first change, and never over that copy again."""
    copy = keep / f"{package}.uasset"
    if not copy.exists():
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(content / f"{package}.uasset", copy)
    return copy


# ---- in the editor ------------------------------------------------------------------------


def _load_squares(tiles: dict):
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    lib.load_actors([d.get_editor_property("guid") for d in descs if wanted(str(d.get_editor_property("label")), tiles)])
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    found: dict[str, tuple] = {}
    for actor in actors.get_all_level_actors():
        if not (what := wanted(str(actor.get_actor_label()), tiles)):
            continue
        for part in actor.get_components_by_class(unreal.StaticMeshComponent):
            if mesh := part.get_editor_property("static_mesh"):
                found[mesh.get_path_name()] = (mesh, *what)
    return found


def mend(doc: dict, tiles: dict, change: bool) -> dict:
    lib, content = unreal.EditorAssetLibrary, Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    keep = Path(os.environ["KERBSIDE_BACKUP"]) if change else None
    def row(text):                                                  # (made once: a square has twenty models and thirty thousand corners)
        out = unreal.Array(unreal.Vector)
        out.extend([unreal.Vector(*p) for p in points(text)])
        return out

    def boxes(rows):
        at, up = unreal.Array(unreal.Vector4), unreal.Array(float)
        at.extend([unreal.Vector4(*r[:4]) for r in rows])
        up.extend([r[4] for r in rows])
        return at, up

    places = {(k, kind): boxes(m["boxes"]) if kind == "openings" else (row(m["at"]), row(m["by"])) for k, v in tiles.items() for kind, m in v.items()}
    change_by = lambda mesh, kind, at, by, look: (unreal.KerbsideMends.raise_within(mesh, at, by, look) if kind == "openings"  # noqa: E731
                                                  else unreal.KerbsideMends.move_corners(mesh, at, by, NEAR_CM, look))
    planned = {f"{k} {kind}": v[kind]["n"] for k, v in tiles.items() for kind in v}
    found: dict[str, int] = {}
    models = _load_squares(tiles)
    saved = before = 0
    for path, (mesh, key, kind) in sorted(models.items()):
        at, by = places[(key, kind)]
        if str(lib.get_metadata_tag(mesh, DONE)):                    # (mended by an earlier run)
            before += 1
            continue
        n = change_by(mesh, kind, at, by, True)
        if n < 0:
            raise RuntimeError(f"{path} has no shape to change")
        if kind == "poles" or re.match(r"tree_pit(?!_soil)", mesh.get_name()):      # (an opening is its sheet; the earth and the grate lie in it)
            found[f"{key} {kind}"] = found.get(f"{key} {kind}", 0) + n
        if not n or not change:
            continue
        kept(content, keep, path.split(".")[0].removeprefix("/Game/"))
        done = change_by(mesh, kind, at, by, False)
        lib.set_metadata_tag(mesh, DONE, "1")
        if done != n or not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"{path} was not changed")
        saved += 1
    return {"models": len(models), "found": sum(found.values()), "saved": saved, "mended_before": before, "short": short(planned, found)}


def cut(doc: dict, only: set | None) -> dict:
    """The sidewalk taken away under the trees' openings, so that nothing of it can show in them, near or far."""
    lib, content = unreal.EditorAssetLibrary, Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    keep, cuts = Path(os.environ["KERBSIDE_BACKUP"]), {k: v for k, v in doc["cuts"].items() if only is None or k in only}
    known = unreal.WorldPartitionBlueprintLibrary.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    def piece(label):
        m = PIECE.match(label)
        return m and f"{m[1]}_{m[2]}" in cuts and (SIDEWALK.match(m[3]) or PIT.match(m[3]))
    unreal.WorldPartitionBlueprintLibrary.load_actors([d.get_editor_property("guid") for d in descs if piece(str(d.get_editor_property("label")))])
    models, soft = {}, []
    for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        label = str(actor.get_actor_label())
        if not piece(label):
            continue
        m = PIECE.match(label)
        for part in actor.get_components_by_class(unreal.StaticMeshComponent):
            if PIT.match(m[3]):
                if part.get_collision_enabled() == unreal.CollisionEnabled.NO_COLLISION:
                    soft.append(label)
            elif mesh := part.static_mesh:
                models[mesh.get_path_name()] = (mesh, f"{m[1]}_{m[2]}")
    if soft:                                                         # (one would fall through where the sidewalk is gone)
        raise RuntimeError(f"{len(soft)} openings nobody can stand on: {soft[:3]}")
    shapes = {}
    for key, rows in cuts.items():
        corners, counts, heights = unreal.Array(unreal.Vector2D), unreal.Array(int), unreal.Array(unreal.Vector2D)
        for low, high, *round_ in rows:
            corners.extend([unreal.Vector2D(x, y) for x, y in zip(round_[::2], round_[1::2], strict=True)])
            counts.append(len(round_) // 2)
            heights.append(unreal.Vector2D(low, high))
        shapes[key] = (corners, counts, heights)
    met = saved = before = 0
    for path, (mesh, key) in sorted(models.items()):
        if str(lib.get_metadata_tag(mesh, CUT)):
            before += 1
            continue
        n = unreal.KerbsideMends.cut_within(mesh, *shapes[key], True)
        if n < 0:
            raise RuntimeError(f"{path} has no shape to change")
        if not n:
            continue
        kept(content, keep, path.split(".")[0].removeprefix("/Game/"))
        done = unreal.KerbsideMends.cut_within(mesh, *shapes[key], False)
        lib.set_metadata_tag(mesh, CUT, "1")
        if done != n or not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"{path} was not cut")
        met, saved = met + n, saved + 1
    return {"models": len(models), "cut": saved, "places": met, "planned": sum(map(len, cuts.values())), "cut_before": before}


def crowns(doc: dict) -> dict:
    """The trees that grew into a house, turned, smaller, moved a little or of the slim form (crowns_in_walls.py), and their far copies the same."""
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = {str(d.get_editor_property("label")): d for d in (known[1] if isinstance(known, tuple) else known)}
    near, far = ({n: d for n, d in descs.items() if n.startswith(start)} for start in ("Kerbside trees ", "HL_KerbsideTrees/"))
    by: dict[str, list] = {}
    for t in doc["trees"]:
        by.setdefault(t["grove"], []).append(t)
    if absent := sorted(set(by) - set(near)):
        raise RuntimeError(f"no such groves in this map: {absent[:5]}")
    lib.load_actors([d.get_editor_property("guid") for d in [*(near[n] for n in by), *far.values()]])
    stands = {str(a.get_actor_label()): a for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()}
    shape = lambda name: unreal.EditorAssetLibrary.load_asset(f"/Game/KerbsideRuntime/Vegetation/Quixel/{name}")  # noqa: E731
    def asked(rows):
        out = [unreal.Array(t) for t in (unreal.Vector, unreal.StaticMesh, unreal.Transform, unreal.StaticMesh, str)]
        for t in rows:
            to, kind = t["to"], t["to"]["kind"]
            out[0].append(unreal.Vector(t["x"] * 100, t["z"] * 100, 0))
            out[1].append(shape(t["kind"]))
            out[2].append(unreal.Transform(location=unreal.Vector((t["x"] + to["by"][0]) * 100, (t["z"] + to["by"][1]) * 100, 0),
                                           rotation=unreal.Rotator(roll=0, pitch=0, yaw=to["yaw"]), scale=unreal.Vector(*[to["size"]] * 3)))
            out[3].append(shape(kind))
            out[4].append("" if kind == t["kind"] else form_of(kind))
        return out
    jobs = [(n, stands.get(n), asked(rows), len(rows)) for n, rows in sorted(by.items())]
    everyone = asked(doc["trees"])
    there = [(n, stands.get(n), everyone) for n in sorted(far)]
    look = [unreal.KerbsideMends.restand_trees(a, *rows, True) if a else -1 for _, a, rows, _ in jobs]
    afar = [unreal.KerbsideMends.restand_trees(a, *rows, True) if a else -1 for _, a, rows in there]
    if look != [n for *_, n in jobs] or (far and (min(afar) < 0 or sum(afar) != len(doc["trees"]))):
        raise RuntimeError(f"not in this map as planned: near {sum(look)}, far {sum(afar)} of {len(doc['trees'])} trees, {len(far)} far copies")
    done = sum(unreal.KerbsideMends.restand_trees(a, *rows, False) for _, a, rows, _ in jobs)
    also = sum(unreal.KerbsideMends.restand_trees(a, *rows, False) for (_, a, rows), n in zip(there, afar, strict=True) if n)
    return {"trees": done, "far": also, "groves": len(jobs)}


def form_of(kind: str) -> str:
    """How a shape's form is called: "a2-slim" of "SM_Tree_quixel_willow_a2_slim"."""
    return kind.removeprefix("SM_Tree_").split("_", 2)[2].replace("_", "-")


def lenses(doc: dict) -> int:
    moved = 0
    for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        if not isinstance(actor, unreal.KerbsideLiveCity):
            continue
        rows = list(actor.get_editor_property("signal_lenses"))
        here = 0
        for lens in rows:
            at = lens.get_editor_property("at")
            if by := moved_with((at.x, at.y, at.z), doc["poles"]):
                lens.set_editor_property("at", unreal.Vector(at.x + by[0], at.y + by[1], at.z + by[2]))
                here += 1
        if here:
            actor.modify()
            actor.set_editor_property("signal_lenses", rows)
        moved += here
    return moved


def lamps(doc: dict) -> int:
    """The lights under the heads of moved street lamps, along with them."""
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    names = {str(d.get_editor_property("label")): d for d in descs if re.match(r"^Kerbside lamps ", str(d.get_editor_property("label")))}
    lib.load_actors([d.get_editor_property("guid") for d in names.values()])
    moved = 0
    for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        if not isinstance(actor, unreal.KerbsideStreetLights):
            continue
        for light in actor.get_editor_property("lamps"):
            at = light.get_world_location()
            if by := moved_with((at.x, at.y, at.z), doc["poles"]):
                actor.modify()
                light.modify()
                light.set_world_location(unreal.Vector(at.x + by[0], at.y + by[1], at.z + by[2]), False, False)
                moved += 1
    return moved


def pads() -> dict:
    """The looks every bumpy pad wears, given the pads' gain."""
    import ground_setup
    content, keep = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())), Path(os.environ["KERBSIDE_BACKUP"])
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    mine = lambda label: bool((m := PIECE.match(label)) and m[3].startswith("tactile"))  # noqa: E731
    lib.load_actors([d.get_editor_property("guid") for d in descs if mine(str(d.get_editor_property("label")))])
    mel, looks, actors = unreal.MaterialEditingLibrary, {}, 0
    for actor in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        if mine(str(actor.get_actor_label())):
            actors += 1
            for part in actor.get_components_by_class(unreal.StaticMeshComponent):
                looks.update({m.get_path_name(): m for m in part.get_materials() if isinstance(m, unreal.MaterialInstanceConstant)})
    done, plain = 0, []
    for look in looks.values():
        if "Gain" not in {str(n) for n in mel.get_vector_parameter_names(look)}:
            # (The pads that are models of their own wear the same picture in another look, which has a tint and no gain: 2 January 2027.)
            if "Tint" not in {str(n) for n in mel.get_vector_parameter_names(look)}:
                plain.append(look.get_name())
            elif not str(unreal.EditorAssetLibrary.get_metadata_tag(look, DONE)):
                kept(content, keep, look.get_path_name().split(".")[0].removeprefix("/Game/"))
                had = mel.get_material_instance_vector_parameter_value(look, "Tint")
                mel.set_material_instance_vector_parameter_value(look, "Tint", unreal.LinearColor(*(a * b for a, b in zip((had.r, had.g, had.b), ground_setup.PAD_GAIN, strict=True)), had.a))
                mel.update_material_instance(look)
                unreal.EditorAssetLibrary.set_metadata_tag(look, DONE, "1")
                unreal.EditorAssetLibrary.save_loaded_asset(look, only_if_is_dirty=False)
                done += 1
            continue
        kept(content, keep, look.get_path_name().split(".")[0].removeprefix("/Game/"))
        mel.set_material_instance_vector_parameter_value(look, "Gain", unreal.LinearColor(*ground_setup.PAD_GAIN, 1))
        mel.update_material_instance(look)
        unreal.EditorAssetLibrary.save_loaded_asset(look, only_if_is_dirty=False)
        done += 1
    if actors and not done:
        raise RuntimeError(f"{actors} pads and none of their {len(looks)} looks can be tinted")
    return {"pads": actors, "looks": done, "of": len(looks), "no_gain": plain}


def _task(file: Path, folder: str, name: str | None = None):
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(file)), ("destination_path", folder), ("automated", True), ("replace_existing", True), ("save", False), *((("destination_name", name),) if name else ())):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def _material(color, relief):
    """A dry leaf: the scan's color in the drift's tint, its relief, cut out; rough, and dull as paper."""
    lib, mel = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    path = f"{FOLDER}/M_KerbsideLeaves"
    if lib.does_asset_exist(path):
        return lib.load_asset(path)
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset("M_KerbsideLeaves", FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for key, value in (("used_with_instanced_static_meshes", True), ("two_sided", True), ("blend_mode", unreal.BlendMode.BLEND_MASKED), ("opacity_mask_clip_value", LEAF_CUT)):
        mat.set_editor_property(key, value)
    X = lambda cls, y, x=-700: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    base, bump = X(unreal.MaterialExpressionTextureSample, -200), X(unreal.MaterialExpressionTextureSample, 200)
    for node, picture, kind in ((base, color, "COLOR"), (bump, relief, "NORMAL")):
        node.set_editor_property("texture", picture)
        node.set_editor_property("sampler_type", getattr(unreal.MaterialSamplerType, f"SAMPLERTYPE_{kind}"))
    tint = X(unreal.MaterialExpressionPerInstanceCustomData3Vector, 0)
    tint.set_editor_property("data_index", 0)
    tint.set_editor_property("const_default_value", unreal.LinearColor(1, 1, 1, 1))
    look = X(unreal.MaterialExpressionMultiply, -100, -300)
    rough, shine = X(unreal.MaterialExpressionConstant, 400, -300), X(unreal.MaterialExpressionConstant, 480, -300)
    rough.set_editor_property("r", 0.8)
    shine.set_editor_property("r", 0.25)
    P = unreal.MaterialProperty
    if not (mel.connect_material_expressions(base, "RGB", look, "A") and mel.connect_material_expressions(tint, "", look, "B")
            and all(mel.connect_material_property(n, pin, to) for n, pin, to in ((look, "", P.MP_BASE_COLOR), (base, "A", P.MP_OPACITY_MASK), (bump, "RGB", P.MP_NORMAL),
                                                                                 (rough, "", P.MP_ROUGHNESS), (shine, "", P.MP_SPECULAR)))):
        raise RuntimeError("the leaves' material was not wired")
    mel.recompile_material(mat)
    lib.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def drifts(source: Path) -> dict:
    """The twelve drifts with their pictures and material, brought in once: {name: model}."""
    lib = unreal.EditorAssetLibrary
    pictures = {}
    for name, file in (("T_Leaves_color", "leaves_color.png"), ("T_Leaves_normal", "leaves_normal.jpg")):
        if not lib.does_asset_exist(f"{FOLDER}/{name}"):
            _task(source / file, FOLDER, name)
            picture = lib.load_asset(f"{FOLDER}/{name}")
            picture.set_editor_property("srgb", name.endswith("color"))
            if name.endswith("color"):
                picture.set_editor_property("do_scale_mips_for_alpha_coverage", True)
                picture.set_editor_property("alpha_coverage_thresholds", unreal.Vector4(0, 0, 0, LEAF_CUT))
            else:
                picture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
                picture.set_editor_property("flip_green_channel", True)          # (the scans' relief is OpenGL's)
            lib.save_loaded_asset(picture, only_if_is_dirty=False)
        pictures[name] = lib.load_asset(f"{FOLDER}/{name}")
    look = _material(pictures["T_Leaves_color"], pictures["T_Leaves_normal"])
    names = [f"SM_Leaves_{kind}_{shape}" for kind in ("oval", "gold", "narrow", "lobed") for shape in ("a", "b", "gutter")]
    if missing := [n for n in names if not lib.does_asset_exist(f"{FOLDER}/{n}")]:
        inbox = f"{FOLDER}/In"
        _task(source / "leaves.glb", inbox)
        for path in lib.list_assets(inbox, recursive=True):
            mesh = lib.load_asset(path)
            if isinstance(mesh, unreal.StaticMesh) and (name := mesh.get_name()) in missing:
                mesh.set_material(0, look)
                mesh.set_editor_property("asset_import_data", None)
                unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, False, 0, False, False)
                if not lib.rename_loaded_asset(mesh, f"{FOLDER}/{name}"):
                    raise RuntimeError(f"{name} could not be put in its place")
                lib.save_loaded_asset(mesh, only_if_is_dirty=False)
                missing.remove(name)
        lib.delete_directory(inbox)
        if missing:
            raise RuntimeError(f"{len(missing)} drifts did not come in: {missing[:3]}")
    return {n.removeprefix("SM_Leaves_"): lib.load_asset(f"{FOLDER}/{n}") for n in names}


def lay(doc: dict, tiles: set[str] | None) -> dict:
    import streaming_setup
    actors, maths, size = unreal.get_editor_subsystem(unreal.EditorActorSubsystem), unreal.MathLibrary, doc["block_m"]
    shapes = drifts(Path(__file__).resolve().parents[2] / "unreal/assets/leaves")
    mine = {k: v for k, v in doc["blocks"].items() if tiles is None or "_".join(str(int(c) * size // 250) for c in k.split(":")) in tiles}
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    old = [d for d in (known[1] if isinstance(known, tuple) else known) if (m := LEAVES.match(str(d.get_editor_property("label")))) and f"{m[1]}:{m[2]}" in mine]
    lib.load_actors([d.get_editor_property("guid") for d in old])
    names = {str(d.get_editor_property("label")) for d in old}
    gone = sum(int(actors.destroy_actor(a)) for a in list(actors.get_all_level_actors()) if str(a.get_actor_label()) in names)
    streaming, laid = streaming_setup.Streaming(), 0
    for block, kinds in sorted(mine.items()):
        cx, cz = (int(v) for v in block.split(":"))
        ground = min(r[1] for rows in kinds.values() for r in rows) * 100
        actor = actors.spawn_actor_from_class(unreal.KerbsideLeaves, unreal.Vector((cx + 0.5) * size * 100, (cz + 0.5) * size * 100, ground))
        actor.set_actor_label(f"Kerbside leaves {cx},{cz}")
        actor.set_folder_path("Kerbside/Leaves")
        for kind, rows in sorted(kinds.items()):
            at, tints = [], []
            for x, high, z, turn, east, south, scale, *tint in rows:
                up = unreal.Vector(-east, -south, 1)
                along = maths.rotate_angle_axis(unreal.Vector(1, 0, 0), turn, unreal.Vector(0, 0, 1))
                at.append(unreal.Transform(location=unreal.Vector(x * 100, z * 100, high * 100), rotation=maths.make_rot_from_zx(up, along), scale=unreal.Vector(scale, scale, scale)))
                tints.append(unreal.LinearColor(*tint, 1))
            if actor.lay(shapes[kind], at, tints, SEEN_CM) != len(rows):
                raise RuntimeError(f"{block}: not every {kind} was laid")
            laid += len(rows)
        streaming.assign(actor, [], None, near_only=True)
    return {"blocks": len(mine), "drifts": laid, "taken_up": gone}


def main() -> dict:
    read = lambda name: json.loads(gzip.decompress(Path(os.environ[name]).read_bytes()))  # noqa: E731
    steps = os.environ.get("KERBSIDE_STREETS", "look,move,cut,pads,crowns,leaves").split(",")
    only = {t.replace(":", "_") for t in os.environ.get("KERBSIDE_TILES", "").split(";") if t} or None
    # (All that is needed is read before anything is changed: a file that was not sent left a map half mended, 2 January 2027.)
    import ground_setup
    import streaming_setup
    for name in ("leaves.glb", "leaves_color.png", "leaves_normal.jpg"):
        if "leaves" in steps and not (Path(__file__).resolve().parents[2] / "unreal/assets/leaves" / name).exists():
            raise RuntimeError(f"{name} is not here")
    if "leaves" in steps:
        read("KERBSIDE_LEAVES")
    if "crowns" in steps:
        read("KERBSIDE_CROWNS")
    assert ground_setup.PAD_GAIN and streaming_setup.Streaming
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not levels.load_level(os.environ["KERBSIDE_LEVEL"]):
        raise RuntimeError("the map did not open")
    done = {}
    if "look" in steps or "move" in steps:
        doc = read("KERBSIDE_MENDS")
        tiles = {k: v for k, v in doc["tiles"].items() if only is None or k in only}
        if "look" in steps:
            done["look"] = mend(doc, tiles, False)
            unreal.log_warning("KERBSIDE STREETS look " + json.dumps(done["look"]))
            if "move" in steps and done["look"]["short"]:            # (planned from another map: nothing is changed)
                raise RuntimeError(f"not in this map as planned: {done['look']['short']}")
        if "move" in steps:
            done["move"] = mend(doc, tiles, True)
            if done["move"]["saved"]:                                # (a second run would carry them on once more)
                done["lenses"], done["lamps"] = lenses(doc), lamps(doc)
    if "cut" in steps:
        done["cut"] = cut(read("KERBSIDE_MENDS"), only)
    if "pads" in steps:
        done["pads"] = pads()
    if "crowns" in steps:
        done["crowns"] = crowns(read("KERBSIDE_CROWNS"))
    if "leaves" in steps:
        done["leaves"] = lay(read("KERBSIDE_LEAVES"), only)
    if not levels.save_current_level():
        raise RuntimeError("the map was not saved")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    return done


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning("KERBSIDE STREETS " + json.dumps(main()))
