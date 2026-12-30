"""A square's rooms made fewer: every block's one-material models joined into one with many materials (docs/194).

The exporter cuts rooms into blocks of 62.5 m and makes one model there for each material: 29,077 in the city, each a model file and
an actor file to open, and each set up by the drawing thread by itself. Joined, they are the same triangles in the same place in the
same materials. Only pieces that stand, are drawn and are met in the same way go together (KerbsideJoin.cpp Settings), at most 60
materials to a model; what one sees through stays as it is, and so does a piece too large for its block.

One piece's actor is kept and given the joined model; the others are taken up. Before anything is saved, each joined model is
compared with the pieces it was made of, material by material: triangles, surface, the box they fill, what one meets.

In the editor, headless, inside the heavy lock, with the map, its actors and the square's rooms copied first (join.sh):

    KERBSIDE_LEVEL=/Game/KerbsideRuntime/Maps/City_r1223d KERBSIDE_TILES="-6:-2" KERBSIDE_JOINED=<report.json>
    KERBSIDE_LOOK_ONLY=1       says what would be joined, and changes nothing
    KERBSIDE_TURN=<word>       when a tile is joined again: a folder of its own for its models

The old models' files are left where they are, and named in the report ("spare"): nothing refers to them any more.
"""

from __future__ import annotations

import json
import math
import os
import sys
from collections import defaultdict
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)
import patch_tiles
import settle_looks
import streaming_setup as streaming

try:
    import unreal
except ImportError:          # (the choosing is tested outside)
    unreal = None

CELL = streaming.ROOMS_CELL_CM
MOST_MATERIALS = 60


def cell_of(low, high, cell: int = CELL) -> tuple[int, int]:
    """The block a box belongs to: the one its middle is in, as Unreal's own ring has it."""
    return (math.floor((low[0] + high[0]) / 2 / cell), math.floor((low[1] + high[1]) / 2 / cell))


def level_of(low, high, cell: int = CELL) -> int:
    """How large a square of the ring Unreal puts a box in: 0 its smallest (RuntimePartitionLHGrid.cpp GetLevelForBox)."""
    longest = max(b - a for a, b in zip(low, high, strict=True))
    level = math.ceil(max(math.log2(longest / cell), 0)) if longest > 0 else 0
    if level:
        side = cell * 2 ** (level - 1)
        at = [math.floor((a + b) / 2 / side) * side for a, b in zip(low, high, strict=True)]
        out = max(max(c - a, b - (c + side), 0) for c, a, b in zip(at, low, high, strict=True))
        if out < cell / 4:
            return level - 1
    return level


def around(boxes) -> tuple[list, list]:
    boxes = list(boxes)
    return [min(b[0][i] for b in boxes) for i in range(3)], [max(b[1][i] for b in boxes) for i in range(3)]


def groups(pieces: list[dict], most: int = MOST_MATERIALS) -> tuple[list[list[dict]], list[dict]]:
    """What is joined with what, and what stays. A piece: name, key (its settings, "" if it must stay), low, high, materials."""
    by, alone = defaultdict(list), []
    for p in pieces:
        if p["key"] and level_of(p["low"], p["high"]) == 0:
            by[(cell_of(p["low"], p["high"]), p["key"])].append(p)
        else:
            alone.append(p)
    out = []
    for _, of in sorted(by.items(), key=lambda kv: (kv[0][0], kv[0][1])):
        of.sort(key=lambda p: (sorted(p["materials"]), p["name"]))      # (the same material side by side: in one model, one part)
        now: list[dict] = []
        worn: set[str] = set()
        for p in of:
            wider = worn | set(p["materials"])
            if now and (len(wider) > most or level_of(*around([(q["low"], q["high"]) for q in [*now, p]])) > 0):
                out.append(now)
                now, wider = [], set(p["materials"])
            now.append(p)
            worn = wider
        out.append(now)
    alone += [g[0] for g in out if len(g) == 1]
    return [g for g in out if len(g) > 1], alone


def is_piece(label: str) -> bool:
    """A model of the rooms. Not a tile's solids (docs/193): those have the rooms' name, but are boxes nobody sees."""
    return settle_looks.is_room(label) and not label.endswith(" — solids")


def folder_of(tile: tuple[int, int], turn: str) -> str:
    """Where a tile's joined models lie, under the project's Content."""
    return f"KerbsideRuntime/Tiles/City_r1223d/tile_{tile[0]}_{tile[1]}_rooms_joined{'_' + turn if turn else ''}"


def same(before: dict, after: dict) -> list[str]:
    """What a joined model has lost or gained against its pieces; nothing, or it is not kept."""
    wrong = []
    if set(before["materials"]) != set(after["materials"]):
        wrong.append(f"materials {sorted(set(before['materials']) ^ set(after['materials']))}")
    for name in set(before["materials"]) & set(after["materials"]):
        (n, area), (m, now) = before["materials"][name], after["materials"][name]
        if n != m or abs(area - now) > max(1.0, area * 1e-5):
            wrong.append(f"{name}: {n} triangles, {area:.0f} cm2 -> {m}, {now:.0f}")
    if any(abs(a - b) > 0.01 for a, b in zip(before["box"], after["box"], strict=True)):
        wrong.append(f"box {before['box']} -> {after['box']}")
    # (Unreal's build drops a sliver now and then, and may drop one more or less of the same corners: 1 in 2000, as the importer allows.)
    for what in ("met", "drawn"):
        if abs(before[what] - after[what]) > max(8, before[what] // 2000):
            wrong.append(f"{what} {before[what]} -> {after[what]}")
    return wrong


def drawn_to(was: float, middles: list, middle) -> float:
    """Nothing goes sooner than it did: as far as before, and the way from the joined middle to the furthest piece's."""
    return 0.0 if was <= 0 else was + max(math.dist(m, middle) for m in middles)


# ---- in the editor ------------------------------------------------------------------------


def box_of(actor) -> tuple[list, list]:
    o, e = actor.get_actor_bounds(False)
    return [o.x - e.x, o.y - e.y, o.z - e.z], [o.x + e.x, o.y + e.y, o.z + e.z]


def main() -> dict:
    tiles, report = settle_looks.tiles_asked(os.environ["KERBSIDE_TILES"]), Path(os.environ["KERBSIDE_JOINED"])
    look_only = os.environ.get("KERBSIDE_LOOK_ONLY") == "1"
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    join = unreal.KerbsideJoinLibrary
    if not levels.load_level(os.environ["KERBSIDE_LEVEL"]):
        raise RuntimeError("the map did not open")
    world = unreal.WorldPartitionBlueprintLibrary
    known = world.get_actor_descs()
    mine = [d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
            if (label := str(d.get_editor_property("label"))) and is_piece(label) and settle_looks.square_of(label) in tiles]
    for at in range(0, len(mine), settle_looks.A_TIME):
        world.load_actors(mine[at:at + settle_looks.A_TIME])
    pieces = []
    for actor in actors.get_all_level_actors():
        label = str(actor.get_actor_label())
        if not is_piece(label) or settle_looks.square_of(label) not in tiles:
            continue
        component = actor.get_component_by_class(unreal.StaticMeshComponent)
        mesh = component.get_editor_property("static_mesh")
        low, high = box_of(actor)
        tile, stands = settle_looks.square_of(label), str(join.settings(component))
        pieces.append({"name": label, "actor": actor, "component": component, "mesh": mesh, "tile": tile, "low": low, "high": high,
                       "key": f"{tile}|{actor.get_editor_property('runtime_grid')}|{stands}" if stands else "",
                       "materials": [settle_looks.path_of(component.get_material(i)) for i in range(component.get_num_materials())]})
    if len(pieces) != len(mine):
        raise RuntimeError(f"{len(pieces)} of {len(mine)} rooms could be opened")
    joins, alone = groups(pieces)
    done = {"pieces": len(pieces), "joined": len(joins), "alone": len(alone), "alone_see_through": sum(1 for p in alone if not p["key"]),
            "after": len(joins) + len(alone), "largest": max((len(g) for g in joins), default=0),
            "materials": sorted((len({m for p in g for m in p["materials"]}) for g in joins), reverse=True),
            "tags": sorted({str(t) for p in pieces for t in p["actor"].get_editor_property("tags")}),
            "settings": sorted({p["key"].split("|", 1)[1] for p in pieces if p["key"]}), "models": [], "spare": []}

    def tell() -> dict:
        part = report.with_suffix(".part")
        part.write_text(json.dumps(done, indent=1))
        part.rename(report)
        return done

    if look_only:
        return tell()
    # A folder of its own each time: a copy of the map from before still finds the models it names.
    turn = os.environ.get("KERBSIDE_TURN", "")
    if there := [f for g in joins if (content / (f := folder_of(g[0]["tile"], turn))).exists()]:
        raise RuntimeError(f"{sorted(set(there))} are there from an earlier time: give KERBSIDE_TURN a new name")
    # Everything is made and compared first. Only then is anything saved or taken up.
    made = []
    for n, group in enumerate(joins):
        parts = [p["component"] for p in group]
        before = json.loads(join.describe(parts))
        ix, iz = group[0]["tile"]
        cx, cy = cell_of(*around([(p["low"], p["high"]) for p in group]))
        name = f"rooms_{ix}_{iz}_at_{cx}_{cy}_{n}".replace("-", "m")
        mesh = join.join(parts, f"/Game/{folder_of((ix, iz), turn)}/StaticMeshes/{name}")
        if mesh is None:
            raise RuntimeError(f"{name} was not joined ({len(group)} pieces)")
        solid = group[0]["component"].get_collision_enabled() != unreal.CollisionEnabled.NO_COLLISION
        if not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, solid):
            raise RuntimeError(f"{name} was not set up")
        made.append((group, mesh, before, f"Kerbside rooms {ix},{iz} — joined {cx},{cy} {n}"))
    gone, kept = [], []
    for group, mesh, before, label in made:
        first = group[0]
        middles = [[(a + b) / 2 for a, b in zip(p["low"], p["high"], strict=True)] for p in group]
        was = max(p["component"].get_editor_property("ld_max_draw_distance") for p in group)
        actor, component = first["actor"], first["component"]
        actor.modify()
        component.modify()
        component.set_editor_property("override_materials", [])
        if not component.set_static_mesh(mesh):
            raise RuntimeError(f"{label} did not take its model")
        after = json.loads(join.describe([component]))
        if wrong := same(before, after):
            raise RuntimeError(f"{label} is not what its pieces were: {wrong[:4]}")
        low, high = box_of(actor)
        if level_of(low, high) or not settle_looks.path_of(component.get_material(0)):
            raise RuntimeError(f"{label} does not fit its block")
        component.set_cull_distance(drawn_to(was, middles, [(a + b) / 2 for a, b in zip(low, high, strict=True)]))
        actor.set_editor_property("tags", sorted({str(t) for p in group for t in p["actor"].get_editor_property("tags")}))
        actor.set_actor_label(label)
        kept.append(actor.get_package())
        done["models"].append({"name": mesh.get_name(), "pieces": len(group), "triangles": sum(v[0] for v in after["materials"].values()),
                               "materials": len(after["materials"]), "drawn_to": round(component.get_editor_property("ld_max_draw_distance"))})
        done["spare"] += [p["mesh"].get_package().get_name() for p in group]
        for p in group[1:]:
            gone.append(p["actor"].get_package().get_name())
            if not actors.destroy_actor(p["actor"]):
                raise RuntimeError(f"{p['name']} could not be taken up")
    for _, mesh, _, _ in made:
        if not unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"{mesh.get_name()} was not saved")
    if not unreal.EditorLoadingAndSavingUtils.save_packages(kept, False) or not levels.save_current_level():
        raise RuntimeError("the map was not saved")
    # Saving the map deletes the files of what was taken up; any it left are deleted here. What counts is that none is left.
    done["taken_up"], done["left_by_the_save"] = len(gone), patch_tiles.forget(gone, content)
    if left := [n for n in gone if patch_tiles.file_of(n, content).exists()]:
        raise RuntimeError(f"{len(left)} of {len(gone)} old places are still there")
    return tell()


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning(f"KERBSIDE JOINED {json.dumps({k: v for k, v in main().items() if k not in ('models', 'spare', 'settings')})}")
