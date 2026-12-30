"""What of a finished map stands over the bay's water, and the bay's material settings. Reads only.

    KERBSIDE_MAP=/Game/.../City_r1223d KERBSIDE_OUT=<file.json> UnrealEditor-Cmd ... -script=tools/unreal/over_water.py

"Over water" is the page's own land and water grid (docs/app-sf-corridor-landwater.bin, two metres a cell).
Only what lies along the shore is loaded.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
#: The shore, in the page's metres (x0, z0, x1, z1).
SHORE = (-2600.0, -1430.0, 300.0, -780.0)
WATER = 1


class Grid:
    """The page's land (0), water (1) and dry structures (2) by place."""

    def __init__(self, root: Path = ROOT):
        self.f = json.loads((root / "docs/app-sf-corridor-landwater.json").read_text())["frame"]
        self.cells = (root / "docs/app-sf-corridor-landwater.bin").read_bytes()

    def at(self, x: float, z: float) -> int | None:
        f = self.f
        c, r = int((x - f["x0"]) // f["step_m"]), int((-z - f["y0"]) // f["step_m"])
        return self.cells[r * f["cols"] + c] if 0 <= c < f["cols"] and 0 <= r < f["rows"] else None

    def wet(self, x0: float, z0: float, x1: float, z1: float, n: int = 5) -> float:
        """The part of a box that lies on water."""
        got = [self.at(x0 + (x1 - x0) * (i + 0.5) / n, z0 + (z1 - z0) * (j + 0.5) / n) for i in range(n) for j in range(n)]
        return sum(v == WATER for v in got) / len(got)


def main() -> None:
    import unreal
    grid, out = Grid(), {"over": [], "material": {}, "loaded": 0}
    level = os.environ["KERBSIDE_MAP"]
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib, known = unreal.WorldPartitionBlueprintLibrary, None
    known = lib.get_actor_descs()
    wanted = []
    for d in known[1] if isinstance(known, tuple) else known:
        box = d.get_editor_property("bounds")
        if box.max.x / 100 > SHORE[0] and box.min.x / 100 < SHORE[2] and box.max.y / 100 > SHORE[1] and box.min.y / 100 < SHORE[3]:
            wanted.append(d.get_editor_property("guid"))
    lib.load_actors(wanted)
    out["loaded"] = len(wanted)
    for actor in actors.get_all_level_actors():
        label = str(actor.get_actor_label())
        for part in actor.get_components_by_class(unreal.StaticMeshComponent):
            mesh = part.get_editor_property("static_mesh")
            if not mesh:
                continue
            name, box = mesh.get_name(), mesh.get_bounding_box()
            many = part.get_instance_count() if isinstance(part, unreal.InstancedStaticMeshComponent) else 0
            places = [part.get_instance_transform(i, True) for i in range(many)] if many else [part.get_world_transform()]
            for t in places:
                a = [t.transform_location(unreal.Vector(x, y, z)) for x in (box.min.x, box.max.x) for y in (box.min.y, box.max.y) for z in (box.min.z, box.max.z)]
                x0, x1, z0, z1 = min(p.x for p in a) / 100, max(p.x for p in a) / 100, min(p.y for p in a) / 100, max(p.y for p in a) / 100
                if x1 < SHORE[0] or x0 > SHORE[2] or z1 < SHORE[1] or z0 > SHORE[3]:
                    continue
                at = t.translation if max(x1 - x0, z1 - z0) < 25 else None      # (a tree, a post: by its foot; else by its box)
                wet = float(grid.at(at.x / 100, at.y / 100) == WATER) if at and many else grid.wet(x0, z0, x1, z1)
                if wet > 0.3:
                    out["over"].append({"label": label, "mesh": name, "path": mesh.get_path_name(), "wet": round(wet, 2), "instances": many,
                                        "x": round((x0 + x1) / 2, 1), "z": round((z0 + z1) / 2, 1), "wide": round(x1 - x0, 1), "deep": round(z1 - z0, 1),
                                        "low": round(min(p.z for p in a) / 100, 2), "high": round(max(p.z for p in a) / 100, 2)})
        if isinstance(actor, unreal.WaterBody):
            body = actor.get_water_body_component()
            mat = body.get_editor_property("water_material")
            edit = unreal.MaterialEditingLibrary
            says = {str(n): edit.get_material_instance_scalar_parameter_value(mat, n) if isinstance(mat, unreal.MaterialInstanceConstant) else edit.get_material_default_scalar_parameter_value(mat, n)
                    for n in edit.get_scalar_parameter_names(mat)} if mat else {}
            out["material"][label] = {"material": mat.get_path_name() if mat else None, "class": mat.get_class().get_name() if mat else None, "scalars": says}
    Path(os.environ["KERBSIDE_OUT"]).write_text(json.dumps(out, indent=1))
    unreal.log_warning(f"KERBSIDE OVER WATER {len(out['over'])} things, {out['loaded']} actors loaded")


if __name__ == "__main__":
    main()
