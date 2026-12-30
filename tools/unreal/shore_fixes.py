"""What over_water.py found standing wrong in the bay of a finished map, put right: decks of piers and quays that dip
under the sea are brought up over it, and a tree in the water goes to the nearest bank.

    KERBSIDE_MAP=/Game/.../City_r1223d KERBSIDE_OVER=<over.json> KERBSIDE_BACKUP=<folder> UnrealEditor-Cmd ... -script=tools/unreal/shore_fixes.py
"""
from __future__ import annotations

import array
import json
import os
import re
import shutil
from pathlib import Path

from over_water import Grid

#: How far over the still water a deck lies at least (cm), each layer a little under the one it carries.
DECKS = ((r"walk_fill_underlay", 38.0), (r"walk_underlay", 34.0), (r"walk", 50.0), (r"plaza", 46.0), (r"pier", 42.0))
#: A tree stands this far from the water (m).
BANK_M = 3.0


def deck(name: str) -> float | None:
    """The least height of a mesh that is a deck, by its name; None for what is none."""
    for start, least in DECKS:
        if re.fullmatch(start + r"(_-?\d+_-?\d+)?", name):
            return least
    return None


def dips(row: dict) -> bool:
    return deck(row["mesh"]) is not None and not row["instances"] and row["low"] < 0.05 and row["wet"] > 0.3


class Bank(Grid):
    """The grid with its ground's heights, in the page's metres."""

    def __init__(self, *root):
        super().__init__(*root)
        from over_water import ROOT
        self.high = array.array("h", ((root[0] if root else ROOT) / "docs/sf-corridor-terrain.bin").read_bytes())
        wet = sorted(self.high[i] for i in range(0, len(self.cells), 7) if self.cells[i] == 1 and self.high[i] != self.f["nodata"])
        self.sea = wet[len(wet) // 2]

    def height(self, x: float, z: float) -> float:
        f = self.f
        i = int((-z - f["y0"]) // f["step_m"]) * f["cols"] + int((x - f["x0"]) // f["step_m"])
        return (self.high[i] - self.sea) / 100 - 0.142

    def near(self, x: float, z: float, reach: float = 40.0) -> tuple[float, float] | None:
        """The nearest open ground (no building, no road) with BANK_M of dry land round it."""
        step, best = self.f["step_m"], None
        n = int(reach / step)
        for a in range(-n, n + 1):
            for b in range(-n, n + 1):
                p, q = x + a * step, z + b * step
                if self.at(p, q) != 0 or self.height(p, q) < 0.4:
                    continue
                if any(self.at(p + i * step, q + j * step) in (1, None) for i in range(-2, 3) for j in range(-2, 3) if (i * i + j * j) * step * step <= BANK_M ** 2 + 1e-6):
                    continue
                d = a * a + b * b
                if best is None or d < best[0]:
                    best = (d, p, q)
        return best and (best[1], best[2])


def main() -> None:
    import unreal
    level, rows, keep = os.environ["KERBSIDE_MAP"], json.loads(Path(os.environ["KERBSIDE_OVER"]).read_text())["over"], Path(os.environ["KERBSIDE_BACKUP"])
    levels, actors, lib = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem), unreal.EditorAssetLibrary
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    content, lifted = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())), {}
    for row in (r for r in rows if dips(r)):
        package = row["path"].split(".")[0]
        file = content / (package.removeprefix("/Game/") + ".uasset")
        copy = keep / package.removeprefix("/Game/")
        if not copy.with_suffix(".uasset").exists():
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, copy.with_suffix(".uasset"))
        count = unreal.KerbsideWaterWaves.lift_deck(lib.load_asset(row["path"]), deck(row["mesh"]))
        if count < 0 or (count and not lib.save_asset(package, only_if_is_dirty=False)):
            raise RuntimeError(f"Kerbside shore: {package} was not changed")
        lifted[package.rsplit("/", 1)[1]] = count
    bank, trees, moved = Bank(), [r for r in rows if r["instances"] and r["mesh"].startswith("SM_Tree")], []
    world, wanted = unreal.WorldPartitionBlueprintLibrary, {r["label"] for r in trees}
    known = world.get_actor_descs()
    world.load_actors([d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known) if str(d.get_editor_property("label")) in wanted])
    for actor in actors.get_all_level_actors():
        if str(actor.get_actor_label()) not in wanted:
            continue
        for part in actor.get_components_by_class(unreal.InstancedStaticMeshComponent):
            for i in range(part.get_instance_count()):
                t = part.get_instance_transform(i, True)
                x, z = t.translation.x / 100, t.translation.y / 100
                if bank.at(x, z) != 1:
                    continue
                to = bank.near(x, z)
                if to is None:
                    raise RuntimeError(f"Kerbside shore: no bank near the tree at {x:.0f}, {z:.0f}")
                t.translation = unreal.Vector(to[0] * 100, to[1] * 100, bank.height(*to) * 100 - 5)
                actor.modify()
                if not part.update_instance_transform(i, t, True, True, True):
                    raise RuntimeError("Kerbside shore: a tree did not move")
                moved.append([round(x), round(z), round(to[0]), round(to[1])])
    if len(moved) != len(trees):
        raise RuntimeError(f"Kerbside shore: {len(moved)} trees moved, {len(trees)} stood in the water")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    unreal.log_warning(f"KERBSIDE SHORE decks {lifted}; trees moved {moved}")


if __name__ == "__main__":
    main()
