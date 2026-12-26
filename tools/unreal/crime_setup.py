"""What crime is shown with in Unreal (docs/174-crime-in-unreal.md): imported models, holes in the glass
and the captured moves the crowd was not given before.

* ``unreal/assets/crime``: panes fractured in Blender, boards, the pistol, and what is held or thrown
  (tools/unreal/fracture_glass.py, crime_models.mjs), each piece a mesh ``SM_<name>`` in
  ``/Game/KerbsideRuntime/Crime`` with a simple hull to fall on;
* ``MPC_KerbsideHoles``: the eight nearest broken panes as boxes in the world, and the city's window glass
  (interiors_setup.py GLASS_MASTER) made to draw nothing inside them: UKerbsideGlass writes them;
* ``KERBSIDE_CRIME_CLIPS``: a GLB a person (crime_models.mjs clips), whose moves go beside the ones they
  have, on the same joints.

    UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/crime_setup.py
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "/Game/KerbsideRuntime/Crime"
MODELS = Path(os.environ.get("KERBSIDE_CRIME_MODELS", ROOT / "unreal/assets/crime"))
CLIPS = Path(os.environ["KERBSIDE_CRIME_CLIPS"]) if os.environ.get("KERBSIDE_CRIME_CLIPS") else None
HOLES = "MPC_KerbsideHoles"
HOLE_COUNT = 8          # (UKerbsideGlass::HolesMost)
SOURCE_TAG, HOLED_TAG = "kerbside.source", "kerbside.holes"
#: The moves, by the name AKerbsideWalker::PlayAct and the sidecar ask for them by.
MOVES = ("Vault", "Throw", "PickUpFloor", "SwingHeld", "Aim", "Shoot", "Reload", "PistolReady", "HandOver", "CrouchDown", "Stumble", "OpenDoor", "HandsUp")

#: The police's looks round (crime_models.mjs looks), in a folder of their own: nobody else has them.
LOOKS = ("LookLeft", "LookRight", "LookAround")
LOOK_CLIPS = Path(os.environ["KERBSIDE_LOOK_CLIPS"]) if os.environ.get("KERBSIDE_LOOK_CLIPS") else None


def hole_hlsl(count: int = HOLE_COUNT) -> str:
    """1 on glass that is there, 0 inside a pane that is broken. A = middle (cm) and half its width;
    B = the way out of it (x, y), half its height, 1 where the box is in use."""
    lines = ["float there = 1.0;"]
    for i in range(count):
        lines.append(f"{{ float3 d = P - H{i}A.xyz; float2 n = H{i}B.xy; "
                     f"if (H{i}B.w > 0.5 && abs(dot(d.xy, n)) < 12.0 && abs(dot(d.xy, float2(-n.y, n.x))) < H{i}A.w && abs(d.z) < H{i}B.z) there = 0.0; }}")
    return "\n".join(lines + ["return there;"])


def model_files(folder: Path | None = None) -> list[Path]:
    # (Read when asked: work_setup.py puts its own folder in MODELS, and a default is fixed as the file is read.)
    folder = folder or MODELS
    return sorted(folder.glob("*.glb")) + sorted((folder / "items").glob("*.glb"))


def piece_name(asset: str, known: set[str]) -> str | None:
    """Which piece an imported mesh is: Interchange names it after the mesh, now and then with more round it."""
    low = asset.lower()
    if low in known:
        return low
    return next((k for k in sorted(known, key=len, reverse=True) if re.search(rf"(^|_){re.escape(k)}(_|$)", low)), None)


def pieces_in(path: Path) -> list[str]:
    """The names of the meshes in a GLB."""
    raw = path.read_bytes()
    size = int.from_bytes(raw[12:16], "little")
    return [m["name"].lower() for m in json.loads(raw[20:20 + size])["meshes"]]


# ---- in the editor --------------------------------------------------------------------------


def _made_from(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def import_models() -> int:
    lib = unreal.EditorAssetLibrary
    count = 0
    for path in model_files():
        names, want = set(pieces_in(path)), _made_from(path)
        first = f"{FOLDER}/SM_{sorted(names)[0]}"
        if lib.does_asset_exist(first) and lib.get_metadata_tag(lib.load_asset(first), SOURCE_TAG) == want:
            count += len(names)
            continue
        parts = f"{FOLDER}/Parts/{path.stem}"
        for old in [f"{FOLDER}/SM_{n}" for n in names]:
            if lib.does_asset_exist(old):
                lib.delete_asset(old)
        if lib.does_directory_exist(parts):
            lib.delete_directory(parts)
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(path)), ("destination_path", parts), ("automated", True), ("replace_existing", True), ("save", True)):
            task.set_editor_property(key, value)
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        found = {}
        for asset_path in lib.list_assets(parts, recursive=True):
            mesh = lib.load_asset(asset_path)
            if isinstance(mesh, unreal.StaticMesh) and (name := piece_name(mesh.get_name(), names)):
                found.setdefault(name, mesh)
        if missing := sorted(names - set(found)):
            raise RuntimeError(f"Kerbside crime: {path.name} came in without {', '.join(missing[:6])}")
        for name, mesh in found.items():
            # (The editor's own mesh service is not there without a window; the plugin's box is, and a shard is flat.)
            if not unreal.KerbsideDoors.box_leaf(mesh):
                raise RuntimeError(f"Kerbside crime: {name} took no box")
            lib.set_metadata_tag(mesh, SOURCE_TAG, want)
            if not lib.rename_asset(mesh.get_path_name().split(".")[0], f"{FOLDER}/SM_{name}"):
                raise RuntimeError(f"Kerbside crime: SM_{name} was not made")
            lib.save_asset(f"{FOLDER}/SM_{name}", only_if_is_dirty=False)
        count += len(found)
    return count


def ensure_holes():
    path, lib = f"{FOLDER}/{HOLES}", unreal.EditorAssetLibrary
    if lib.does_asset_exist(path):
        return lib.load_asset(path)
    made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(HOLES, FOLDER, unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    rows = []
    for i in range(HOLE_COUNT):
        for end, value in (("A", unreal.LinearColor(0, 0, -1e6, 0)), ("B", unreal.LinearColor(1, 0, 0, 0))):
            p = unreal.CollectionVectorParameter()
            p.set_editor_property("parameter_name", f"H{i}{end}")
            p.set_editor_property("default_value", value)
            rows.append(p)
    made.set_editor_property("vector_parameters", rows)
    lib.save_loaded_asset(made, only_if_is_dirty=False)
    return made


def pierce_glass() -> str:
    """The city's window glass draws nothing inside a broken pane's box."""
    import interiors_setup
    import skins

    lib, mel = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    path = f"{interiors_setup.FOLDER}/{interiors_setup.GLASS_MASTER}"
    if not lib.does_asset_exist(path):
        return "no window glass in this project"
    glass, code = lib.load_asset(path), hole_hlsl()
    made = hashlib.sha256(code.encode()).hexdigest()[:16]
    if lib.get_metadata_tag(glass, HOLED_TAG) == made:
        return "kept"
    if lib.get_metadata_tag(glass, HOLED_TAG):
        raise RuntimeError("Kerbside crime: the glass has holes of another kind; delete the material and set the interiors up again")
    was = mel.get_material_property_input_node(glass, unreal.MaterialProperty.MP_OPACITY)
    if was is None:
        raise RuntimeError("Kerbside crime: the window glass has no opacity to cut")
    holes, inputs = ensure_holes(), ["P"] + [f"H{i}{end}" for i in range(HOLE_COUNT) for end in "AB"]
    cut = skins.custom(glass, code, inputs, returns="1", at=(-300, 900), description="Kerbside broken panes")
    where = mel.create_material_expression(glass, unreal.MaterialExpressionWorldPosition, -700, 860)
    mel.connect_material_expressions(where, "", cut, "P")
    for k, name in enumerate(inputs[1:]):
        node = mel.create_material_expression(glass, unreal.MaterialExpressionCollectionParameter, -700, 940 + 70 * k)
        node.set_editor_property("collection", holes)
        node.set_editor_property("parameter_name", name)
        mel.connect_material_expressions(node, "", cut, name)
    both = mel.create_material_expression(glass, unreal.MaterialExpressionMultiply, -80, 160)
    mel.connect_material_expressions(was, "", both, "A")
    mel.connect_material_expressions(cut, "", both, "B")
    mel.connect_material_property(both, "", unreal.MaterialProperty.MP_OPACITY)
    mel.recompile_material(glass)
    lib.set_metadata_tag(glass, HOLED_TAG, made)
    lib.save_loaded_asset(glass, only_if_is_dirty=False)
    return "cut"


def import_clips(clips: Path | None = CLIPS, moves: tuple[str, ...] = MOVES) -> dict:
    """Each person's new moves, on the skeleton they have."""
    import people_setup

    if clips is None or not clips.is_dir():
        return {"enabled": False, "reason": "no folder of clips is named"}
    lib, done, had = unreal.EditorAssetLibrary, 0, 0
    for path in sorted(clips.glob("*.glb")):
        folder = f"{people_setup.FOLDER}/{path.stem}"
        if not lib.does_directory_exist(folder):
            continue
        want = _made_from(path)
        if all(lib.does_asset_exist(f"{folder}/{m}") for m in moves):
            if lib.get_metadata_tag(lib.load_asset(f"{folder}/{moves[-1]}"), SOURCE_TAG) == want:
                had += 1
                continue
            for m in moves:
                lib.delete_asset(f"{folder}/{m}")
        body = next((a for a in (lib.load_asset(p) for p in lib.list_assets(folder, recursive=True) if "/looks/" not in p) if isinstance(a, unreal.SkeletalMesh)), None)
        if body is None:
            continue
        skeleton, temp = body.get_editor_property("skeleton"), f"{FOLDER}/Clips/{path.stem}"
        # (Unreal's own way in for glTF, told whose skeleton it is; put back after, and never saved.)
        assets = people_setup._engine("/Interchange/Pipelines/DefaultGLTFAssetsPipeline")
        common = assets.get_editor_property("common_skeletal_meshes_and_animations_properties")
        common.set_editor_property("skeleton", skeleton)
        options = unreal.InterchangePipelineStackOverride()
        options.add_pipeline(assets)
        options.add_pipeline(people_setup._engine("/Interchange/Pipelines/DefaultGLTFPipeline"))
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(path)), ("destination_path", temp), ("automated", True), ("replace_existing", True), ("save", False), ("options", options)):
            task.set_editor_property(key, value)
        try:
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        finally:
            common.set_editor_property("skeleton", None)
        got = {}
        for asset_path in lib.list_assets(temp, recursive=True):
            clip = lib.load_asset(asset_path)
            if isinstance(clip, unreal.AnimSequence):
                name = next((m for m in sorted(moves, key=len, reverse=True) if clip.get_name().lower().endswith(m.lower())), None)
                if name and clip.get_editor_property("skeleton") == skeleton:
                    got[name] = clip
        if missing := [m for m in moves if m not in got]:
            raise RuntimeError(f"Kerbside crime: {path.stem} has no {', '.join(missing)}")
        for name, clip in got.items():
            if not lib.does_asset_exist(f"{folder}/{name}"):
                lib.rename_asset(clip.get_path_name().split(".")[0], f"{folder}/{name}")
                lib.set_metadata_tag(lib.load_asset(f"{folder}/{name}"), SOURCE_TAG, want)
                lib.save_asset(f"{folder}/{name}", only_if_is_dirty=False)
        lib.delete_directory(temp)
        done += 1
        unreal.SystemLibrary.collect_garbage()
    return {"enabled": True, "people": done, "had": had}


def import_sounds() -> dict:
    """The gunshot, beside the city's other sounds (play_setup.py)."""
    import play_setup

    return play_setup.import_sounds() if play_setup.MASTERS.is_dir() else {"enabled": False}


def install() -> dict:
    import live_city_setup

    live_city_setup.ensure_material(live_city_setup.PAINT_MATERIAL, True)   # (the police's black and white)
    done = {"pieces": import_models(), "glass": pierce_glass(), "clips": import_clips(), "looks": import_clips(LOOK_CLIPS, LOOKS), "sounds": import_sounds()}
    unreal.log_warning(f"KERBSIDE CRIME {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    if os.environ.get("KERBSIDE_LOOKS_ONLY"):
        unreal.log_warning(f"KERBSIDE LOOKS {json.dumps(import_clips(LOOK_CLIPS, LOOKS))}")
    else:
        install()
