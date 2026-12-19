"""The city's kept changes, replayed on the Unreal map (docs/89 P-5).

The browser decides what a meeting does (docs/city/bodies.mjs; Rapier carries it out near the
player, docs/city/physics-ring.mjs) and the city keeps the outcome (docs/city/world-changes.mjs:
the ``damage`` list of the world's saved books). Unreal does not run the meeting again: it puts the
same outcome on its own copy of the street -- a post leaning or laid down, a piece of furniture
where it was pushed, a run of fence holed, a wall cracked or broken through -- so the two agree.

``plan_changes`` turns the records into actions in Unreal's frame (cm; x east, y south, z up: the
page's (x, z, y) * 100, as setup_world.py places the player) and runs anywhere (it is tested);
``apply_actions`` carries them out in the editor:

* ``lay``: the nearest actor or instanced-mesh instance tagged with the archetype within
  ``FIND_CM`` of the spot, turned about a level axis through its foot, square to the blow, by the
  recorded tilt (and, down, moved aside of the car's way);
* ``place``: a fitted interior's piece (tagged ``furn:<house>:<object>``) set to the kept pose in
  its room's frame;
* ``hole``: the merged fence's instances within the recorded half width hidden;
* ``decal``: a crack or hole decal on the wall's face.

Run:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script="apply_world_changes.py <books.json>"
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning runs (and is tested) outside the editor
    unreal = None

#: How far from the recorded spot (cm) an actor or instance is taken to be the one changed.
FIND_CM = 90.0
#: The decals' sizes (cm) where the record gives none: a crack, a hole.
CRACK_CM, HOLE_CM = 70.0, 150.0
DECALS = {"cracked": "/Game/KerbsideRuntime/Damage/M_WallCrack", "breached": "/Game/KerbsideRuntime/Damage/M_WallHole"}


def to_ue(x: float, y: float, z: float) -> tuple[float, float, float]:
    """The page's (x east, y up, z south) metres as Unreal's (x, y, z) cm."""
    return (x * 100.0, z * 100.0, y * 100.0)


def quat_to_ue(qx: float, qy: float, qz: float, qw: float) -> tuple[float, float, float, float]:
    """A turn in the page's frame (y up) as one in Unreal's (z up, y and z swapped: a mirror, so
    the turn's sense flips)."""
    return (-qx, -qz, -qy, qw)


def plan_changes(records: list[dict]) -> list[dict]:
    """The actions that put each kept change on the map, worst state per key, in a fixed order."""
    out = []
    for d in sorted((r for r in records if r.get("change")), key=lambda r: r.get("key", "")):
        kind, state, pose = d.get("kind"), d.get("state"), d.get("pose") or {}
        x, z = float(d.get("x", 0)), float(d.get("z", 0))
        y = float(d.get("y", 0) or 0)
        if kind in ("instance", "whole") and pose.get("fate"):
            fx, fz = float(pose.get("fx", 0)), float(pose.get("fz", 1))
            along = 1.2 if pose["fate"] == "down" else float(pose.get("along", 0)) if pose["fate"] == "moved" else 0.0
            side = 1.0 if float(pose.get("bias", 0)) >= 0 else -1.0
            across = side * max(0.0, float(pose.get("w", 1.8)) / 2 + 0.7 - abs(float(pose.get("bias", 0))) * float(pose.get("w", 1.8)) / 2) if pose["fate"] == "down" else 0.0
            # The axis level and square to the blow, in the page's frame (fz, 0, -fx), then Unreal's.
            ax, ay, az = fz, -fx, 0.0
            out.append({"op": "lay", "key": d["key"], "archetype": d.get("archetype"), "at": to_ue(x, y, z),
                        "axis": (ax, ay, az), "tilt_deg": float(pose.get("tilt_deg", 0)),
                        "to": to_ue(x + fx * along - fz * across, y, z + fz * along + fx * across)})
        elif kind == "whole":
            out.append({"op": "lay", "key": d["key"], "archetype": d.get("archetype"), "at": to_ue(x, y, z), "axis": (0.0, 0.0, 1.0), "tilt_deg": 0.0,
                        "to": to_ue(x + float(pose.get("dx", 0)), float(pose.get("y", y)), z + float(pose.get("dz", 0))),
                        "quat": quat_to_ue(pose.get("qx", 0), pose.get("qy", 0), pose.get("qz", 0), pose.get("qw", 1)) if "qw" in pose else None})
        elif kind == "furniture" and {"x", "y", "z"} <= pose.keys():
            out.append({"op": "place", "key": d["key"], "tag": f"furn:{d.get('place')}:{d.get('object')}",
                        "local": to_ue(pose["x"], pose["y"], pose["z"]), "quat": quat_to_ue(pose.get("qx", 0), pose.get("qy", 0), pose.get("qz", 0), pose.get("qw", 1)),
                        "tipped": state == "tipped"})
        elif kind == "merged":
            out.append({"op": "hole", "key": d["key"], "archetype": d.get("archetype"), "at": to_ue(x, y, z), "half_cm": float(pose.get("w", 1.3)) * 100.0})
        elif kind == "wall" and d.get("face"):
            f = d["face"]
            size = max(HOLE_CM, math.sqrt(float(f.get("size") or 2)) * 125.0) if state == "breached" else CRACK_CM
            out.append({"op": "decal", "key": d["key"], "state": state, "material": DECALS.get(state, DECALS["cracked"]),
                        "at": to_ue(float(f["px"]) + float(f["nx"]) * 0.03, float(f.get("y", 0.55)), float(f["pz"]) + float(f["nz"]) * 0.03),
                        "normal": (float(f["nx"]), float(f["nz"]), 0.0), "size_cm": size})
    return out


def apply_actions(actions: list[dict]) -> dict:  # pragma: no cover - runs in the editor
    """Carry the planned actions out on the open map. Returns counts by op (and misses)."""
    if unreal is None:
        raise RuntimeError("apply_actions runs inside the Unreal editor")
    subsystem = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import streaming_setup  # noqa: PLC0415 -- a World Partition map loads no cell by itself
    streaming_setup.load_everything()
    actors = subsystem.get_all_level_actors()
    counts: dict[str, int] = {}

    def near(tag, at):
        best, bd = None, FIND_CM
        for a in actors:
            if tag and not a.actor_has_tag(tag):
                continue
            p = a.get_actor_location()
            d = math.dist((p.x, p.y, p.z), at)
            if d < bd:
                best, bd = a, d
        return best

    for act in actions:
        op = act["op"]
        if op == "lay":
            a = near(act.get("archetype"), act["at"])
            if a is None:
                counts["miss"] = counts.get("miss", 0) + 1
                continue
            if act.get("quat"):
                q = act["quat"]
                a.set_actor_rotation(unreal.Quat(q[0], q[1], q[2], q[3]).rotator(), False)
            else:
                axis = unreal.Vector(*act["axis"])
                turn = unreal.Quat(axis, math.radians(act["tilt_deg"]))
                a.set_actor_rotation((turn * a.get_actor_quat()).rotator(), False)
            a.set_actor_location(unreal.Vector(*act["to"]), False, False)
        elif op == "place":
            a = next((x for x in actors if x.actor_has_tag(act["tag"])), None)
            if a is None:
                counts["miss"] = counts.get("miss", 0) + 1
                continue
            q = act["quat"]
            a.set_actor_relative_transform(unreal.Transform(unreal.Vector(*act["local"]), unreal.Quat(q[0], q[1], q[2], q[3]).rotator(), unreal.Vector(1, 1, 1)), False, False)
        elif op == "hole":
            for a in actors:
                if act.get("archetype") and not a.actor_has_tag(act["archetype"]):
                    continue
                for comp in a.get_components_by_class(unreal.InstancedStaticMeshComponent):
                    for i in range(comp.get_instance_count()):
                        t = comp.get_instance_transform(i, True)
                        if math.dist((t.translation.x, t.translation.y), act["at"][:2]) < act["half_cm"]:
                            t.scale3d = unreal.Vector(0.0001, 0.0001, 0.0001)
                            comp.update_instance_transform(i, t, True, True)
        elif op == "decal":
            decal = subsystem.spawn_actor_from_class(unreal.DecalActor, unreal.Vector(*act["at"]))
            decal.set_decal_material(unreal.load_asset(act["material"]))
            n = act["normal"]
            decal.set_actor_rotation(unreal.MathLibrary.make_rot_from_x(unreal.Vector(-n[0], -n[1], 0)), False)
            decal.get_decal().decal_size = unreal.Vector(20, act["size_cm"] / 2, act["size_cm"] / 2)
            decal.tags = [act["key"]]
        counts[op] = counts.get(op, 0) + 1
    return counts


def main(argv: list[str]) -> int:  # pragma: no cover - runs in the editor
    books = json.loads(Path(argv[0]).read_text())
    actions = plan_changes(books.get("damage", []))
    counts = apply_actions(actions)
    unreal.log(f"world changes applied: {counts}")
    return 0


if __name__ == "__main__" and unreal is not None:  # pragma: no cover
    sys.exit(main(sys.argv[1:]))
