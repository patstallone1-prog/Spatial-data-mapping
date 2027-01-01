"""Bodies for a tour or a test, and the nine looks a player had until 1.2.0. Run inside UE.

A player is a person of their own since (player_setup.py, docs/219-player.md) and is given none of these. Nobody from
MetaHuman is among them where the app's own people are: Ada, the tenth, moved with none of the captured moves.

Prebuilt, not made here, in order:

* **The app's own crowd** (people_setup.py): dressed people, each with an idle, a walk and a run
  of their own, so whoever the player is given looks like the people about them and moves as
  they do. All ten places, where they are imported.
* **MetaHumans** -- the presets that ship with the MetaHumanCharacter plugin (Bo, Celeste,
  ...), rigged and textured by Epic's cloud service and assembled in the editor (the
  metahuman_presets.py; that step needs the editor with a GPU, not a commandlet). Each built
  one is a Blueprint whose body, face and clothes follow the walker's animated mesh.
* **Epic's mannequins** -- Manny and Quinn from the third-person template, the same skeleton and
  animation, in different colours, filling whatever places are left.

Customisation is left out on purpose: Epic's character customiser (Mutable) is beta in 5.8 and
ships no MetaHuman setup to plug in; building one is from-scratch work.

Writes ``[/Script/KerbsideWorld.KerbsideWalker]`` in the project's DefaultGame.ini (Roster,
RosterNames, Animation), which AKerbsideWalker reads. ``-KerbsideCharacter=<name>`` picks one.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import unreal

#: The presets wanted first, chosen to be varied in age, build and appearance.
METAHUMANS = ("Bo", "Celeste", "Isaiah", "Jorge", "Lani", "Omari", "Sunita", "Trey", "Vivian")
BUILT = "/Game/Characters/MetaHumans/Built"
UNPACKED = "/Game/Characters/MetaHumans/Unpacked"
MANNEQUINS = "/Game/Characters/Mannequins"
VARIANTS = "/Game/Characters/Roster"
ANIMATION = "/Game/Characters/Mannequins/Anims/Unarmed/ABP_Unarmed.ABP_Unarmed_C"
#: (name, base mesh, base material instance, colour): clothing-like tints, not skin tones.
MANNEQUIN_VARIANTS = (
    ("Manny Slate", "SKM_Manny_Simple", "Manny/MI_Manny_01_New", (0.20, 0.24, 0.30)),
    ("Quinn Coral", "SKM_Quinn_Simple", "Quinn/MI_Quinn_01", (0.80, 0.33, 0.27)),
    ("Manny Olive", "SKM_Manny_Simple", "Manny/MI_Manny_01_New", (0.35, 0.40, 0.20)),
    ("Quinn Teal", "SKM_Quinn_Simple", "Quinn/MI_Quinn_01", (0.12, 0.45, 0.48)),
    ("Manny Rust", "SKM_Manny_Simple", "Manny/MI_Manny_01_New", (0.55, 0.28, 0.14)),
    ("Quinn Plum", "SKM_Quinn_Simple", "Quinn/MI_Quinn_01", (0.42, 0.20, 0.40)),
    ("Manny Sand", "SKM_Manny_Simple", "Manny/MI_Manny_01_New", (0.72, 0.62, 0.45)),
    ("Quinn Navy", "SKM_Quinn_Simple", "Quinn/MI_Quinn_01", (0.10, 0.14, 0.32)),
    ("Manny Moss", "SKM_Manny_Simple", "Manny/MI_Manny_01_New", (0.22, 0.34, 0.24)),
    ("Quinn Ochre", "SKM_Quinn_Simple", "Quinn/MI_Quinn_01", (0.78, 0.58, 0.18)),
)
ROSTER_SIZE = 10
#: Where people_setup.py puts the app's crowd: <name>/<name>/SkeletalMeshes/<name>, its clips in <name>.
PEOPLE = "/Game/KerbsideRuntime/People"


def _exists(path: str) -> bool:
    return unreal.EditorAssetLibrary.does_asset_exist(path)


def built_metahumans() -> list[tuple[str, str]]:
    """(name, class path) for each preset whose assembled Blueprint is in the project."""
    found = []
    for name in METAHUMANS:
        for candidate in (f"{BUILT}/{name}/BP_{name}", f"{UNPACKED}/{name}/BP_{name}",
                          f"{BUILT}/BP_{name}"):
            if _exists(candidate) and unreal.EditorAssetLibrary.load_blueprint_class(candidate):
                found.append((name, f"{candidate}.BP_{name}_C"))
                break
    return found


def mannequin_variant(name: str, mesh: str, material: str, colour: tuple) -> str | None:
    """A copy of Manny or Quinn wearing its own tint of the mannequin material; its asset path."""
    slug = name.replace(" ", "")
    target = f"{VARIANTS}/SKM_{slug}"
    if _exists(target):
        return f"{target}.SKM_{slug}"
    source_mesh, source_mi = f"{MANNEQUINS}/Meshes/{mesh}", f"{MANNEQUINS}/Materials/{material}"
    if not (_exists(source_mesh) and _exists(source_mi)):
        return None
    tools = unreal.AssetToolsHelpers.get_asset_tools()
    mi = tools.create_asset(f"MI_{slug}", VARIANTS, unreal.MaterialInstanceConstant,
                            unreal.MaterialInstanceConstantFactoryNew())
    parent = unreal.EditorAssetLibrary.load_asset(source_mi)
    unreal.MaterialEditingLibrary.set_material_instance_parent(mi, parent.get_editor_property("parent") or parent)
    unreal.MaterialEditingLibrary.set_material_instance_vector_parameter_value(mi, "Base Color", unreal.LinearColor(*colour, 1))
    unreal.EditorAssetLibrary.save_loaded_asset(mi, only_if_is_dirty=False)
    copy = unreal.EditorAssetLibrary.duplicate_asset(source_mesh, target)
    materials = copy.get_editor_property("materials")
    for slot in materials:
        slot.set_editor_property("material_interface", mi)
    copy.set_editor_property("materials", materials)
    unreal.EditorAssetLibrary.save_loaded_asset(copy, only_if_is_dirty=False)
    return f"{target}.SKM_{slug}"


def crowd_people() -> list[tuple[str, str]]:
    """The app's people in the project, women and men in turn, each with the clip it walks by."""
    found = []
    for n in range(1, 25):
        for who in ("female", "male"):
            name = f"{who}_{n:02d}"
            body = f"{PEOPLE}/{name}/{name}/SkeletalMeshes/{name}"
            if _exists(body) and all(_exists(f"{PEOPLE}/{name}/{clip}") for clip in ("Idle", "Walk", "Run")):
                found.append((f"Neighbour {len(found) + 1}", f"{body}.{name}"))
    return found


def roster() -> list[tuple[str, str]]:
    people = crowd_people()
    if people and os.environ.get("KERBSIDE_REQUIRE_METAHUMANS") != "1":
        return people[:ROSTER_SIZE]
    chosen = built_metahumans()[:ROSTER_SIZE]
    if os.environ.get("KERBSIDE_REQUIRE_METAHUMANS") == "1":
        if len(chosen) != ROSTER_SIZE:
            missing = sorted(set(METAHUMANS) - {name for name, _ in chosen})
            raise RuntimeError(f"MetaHuman roster incomplete: {missing}")
        return chosen
    for name, mesh, material, colour in MANNEQUIN_VARIANTS:
        if len(chosen) >= ROSTER_SIZE:
            break
        path = mannequin_variant(name, mesh, material, colour)
        if path:
            chosen.append((name, path))
    return chosen


def config_block(entries: list[tuple[str, str]]) -> str:
    lines = ["[/Script/KerbsideWorld.KerbsideWalker]", "!Roster=ClearArray", "!RosterNames=ClearArray"]
    lines += [f"+Roster={path}" for _, path in entries]
    lines += [f"+RosterNames={name}" for name, _ in entries]
    lines.append(f"Animation={ANIMATION}")
    return "\n".join(lines) + "\n"


def install() -> list[tuple[str, str]]:
    """Write the roster into the project's DefaultGame.ini; returns it ([] where there is nobody)."""
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from install_runtime import managed_config

    entries = roster()
    if not entries:
        return entries
    config = Path(unreal.Paths.project_dir()) / "Config/DefaultGame.ini"
    original = config.read_text() if config.exists() else ""
    config.write_text(managed_config(original, config_block(entries)))
    report = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/characters.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"roster": [{"name": n, "asset": p} for n, p in entries],
                                  "metahumans": sum(1 for _, p in entries if "/MetaHumans/" in p)}, indent=1))
    unreal.log(f"Kerbside roster: {', '.join(n for n, _ in entries)}")
    return entries


def main() -> None:
    if not install():
        raise RuntimeError("no person, MetaHuman or mannequin in the project; nothing to give players")


if __name__ == "__main__":
    main()
