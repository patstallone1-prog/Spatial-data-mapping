"""Openings cut into the walls of single houses that stand in a finished map, in the models as they are (play test, 31 December 2026).

A model is no house: outdoors it holds everything of one colour within 125 m, indoors, once joined, several homes. So nothing is
exchanged. The triangles an opening goes through are taken out of whichever models hold them; what is left of them round the opening,
the frame, the glass and the lining come in afterwards as models of their own (an import that only adds).

    openings.json: {"ix:iz": [{"house": "263276308", "layers": [
        {"surface": "house_shell", "rooms": false, "count": 14, "boxes": [{"middle": [x, y, z], "along": [dx, dz], "half": [along, up, across]}]}]}]}

Metres in the page's frame (x east, y up, z south). A box takes the triangles that lie WHOLE in it; ``count`` says how many that must be.
A house whose layers do not all count right is left as it is, all of it, and named. Outside Unreal first, from the map's own files, which
models stand in those squares (what a patch replaced lies on the disk still):

    python3 cut_openings.py --stands <project>/Content --level City_r1223d --openings openings.json --out stands.json
    KERBSIDE_OPENINGS=... KERBSIDE_STANDS=stands.json KERBSIDE_KEEP=<folder for the files as they were> [KERBSIDE_COUNT_ONLY=1] <editor> -run=pythonscript -script=.../cut_openings.py
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import sys
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)

try:
    import unreal
except ImportError:          # (the choosing and the comparing are tested outside)
    unreal = None

WIDE = re.compile("Kerbside ".encode("utf-16-le") + rb"(?:[ -~]\0|\x14\x20){6,160}")
THIN = re.compile(rb"Kerbside (?:rooms )?-?\d+,-?\d+ [ -~]{2,160}")
MODEL = re.compile(rb"/Game/KerbsideRuntime/Tiles/[A-Za-z0-9_\-]+/[A-Za-z0-9_\-/]+/StaticMeshes/")
LABEL = re.compile(r"^Kerbside (rooms )?(-?\d+),(-?\d+) — (.+)$")
JOINED = re.compile(r"^joined (-?\d+),(-?\d+) (\d+)$")


def kind(name: str) -> str:
    """A model's surface as Unreal writes it: without its square, its number and the importer's hash."""
    return re.sub(r"(_[0-9a-f]{32}|_?-?\d+)+$", "", name)


def model_of(raw: bytes) -> dict | None:
    """What an actor's own file says of it: {square, rooms, name, path of its model}; None for what is no piece of a square."""
    found = WIDE.search(raw)
    label = found[0].decode("utf-16-le") if found else (THIN.search(raw) or [b""])[0].decode()
    at, folder = LABEL.match(label), MODEL.search(raw)
    if not at or not folder or b"/Doors" in folder[0]:        # (a square's doors are one actor with many leaves)
        return None
    name = at[4]
    if j := JOINED.match(name):          # (join_rooms.py: the label is not the model's name)
        name = f"rooms_{at[2]}_{at[3]}_at_{j[1]}_{j[2]}_{j[3]}".replace("-", "m")
    return {"square": f"{at[2]}:{at[3]}", "rooms": bool(at[1]), "name": name, "joined": bool(j), "path": folder[0].decode() + name}


def stands(content: Path, level: str, squares: set[str]) -> dict[str, list[dict]]:
    """The models that stand in those squares, each once. A model without a file is a mistake in here, and stops it."""
    out: dict[str, dict[str, dict]] = {s: {} for s in squares}
    for file in (content / f"__ExternalActors__/KerbsideRuntime/Maps/{level}").rglob("*.uasset"):
        got = model_of(file.read_bytes())
        if got and got["square"] in out:
            out[got["square"]][got["path"]] = got
    missing = [p for models in out.values() for p in models if not (content / f"{p.removeprefix('/Game/')}.uasset").exists()]
    if missing:
        raise RuntimeError(f"{len(missing)} models have no file by that name: {missing[:3]}")
    return {s: sorted(models.values(), key=lambda m: m["path"]) for s, models in out.items()}


def may_hold(model: dict, layer: dict) -> bool:
    """Whether a layer's triangles can be in this model: its own surface, or any joined room."""
    if bool(layer.get("rooms")) != model["rooms"]:
        return False
    return model["joined"] or kind(model["name"]) == re.sub(r"[^A-Za-z0-9_\-]", "_", layer["surface"].split("|")[0])


def box_cm(box: dict) -> tuple[tuple, tuple, float]:
    """(middle, half, turn in degrees) in the models' own frame: page (x, y up, z) lies there as (x, z, y), in cm."""
    (x, y, z), (dx, dz), (along, up, across) = box["middle"], box["along"], box["half"]
    if min(along, up, across) <= 0 or math.hypot(dx, dz) < 1e-6:
        raise ValueError(f"no box: {box}")
    return (x * 100, z * 100, y * 100), (along * 100, across * 100, up * 100), math.degrees(math.atan2(dz, dx))


def through(layer: dict, far: float = 40.0) -> list[tuple[tuple, tuple]]:
    """Ways straight through a layer's largest box (from, to: cm), one each side of its middle and one at it, at a third of its width."""
    middle, half, turn = max((box_cm(b) for b in layer["boxes"]), key=lambda b: b[1][0] * b[1][2])
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    return [tuple((middle[0] + c * a - s * q, middle[1] + s * a + c * q, middle[2] + half[2] * 0.13) for q in (-far, far)) for a in (-half[0] * 0.35, 0.0, half[0] * 0.35)]


def holds(box: tuple, point: tuple) -> bool:
    """KerbsideMeshCuts.cpp Holds, for the tests: whether a point (cm) is in such a box."""
    middle, half, turn = box
    x, y, z = (p - m for p, m in zip(point, middle, strict=True))
    c, s = math.cos(math.radians(-turn)), math.sin(math.radians(-turn))
    return abs(x * c - y * s) <= half[0] and abs(x * s + y * c) <= half[1] and abs(z) <= half[2]


def decide(houses: list[dict], counted: dict[tuple[int, int], dict[str, int]]) -> tuple[list[int], dict[str, str]]:
    """Which houses may be cut (their places in the list), and why each other one is left. ``counted``: {(house, layer): {model: triangles}}."""
    good, left = [], {}
    for h, house in enumerate(houses):
        off = [f"{layer['surface']}{' (rooms)' if layer.get('rooms') else ''} {sum(counted[h, n].values())} of {layer['count']}"
               for n, layer in enumerate(house["layers"]) if sum(counted[h, n].values()) != layer["count"]]
        if off or not house["layers"]:
            left[house["house"]] = "; ".join(off) or "no layers"
        else:
            good.append(h)
    return good, left


def lost(before: dict, after: dict, taken: int) -> list[str]:
    """What is wrong with a model after the cut, by KerbsideJoin Describe: only the triangles taken out may be missing.

    Where all of it was to go (a model of nothing but two balls, 1 January), TakeOut leaves one triangle of .2 mm: no model may be empty."""
    wrong, gone = [], 0
    speck = taken > 0 and taken == sum(n for n, _ in before["materials"].values())
    if new := set(after["materials"]) - set(before["materials"]):
        wrong.append(f"new materials {sorted(new)}")
    for name, (n, area) in before["materials"].items():
        m, now = after["materials"].get(name, (0, 0.0))
        gone += n - m
        if m > n or now > area + max(1.0, area * 1e-5) or (m == n and not (speck and n == 1) and abs(now - area) > max(1.0, area * 1e-5)):
            wrong.append(f"{name}: {n} triangles, {area:.0f} cm2 -> {m}, {now:.0f}")
    if speck and (gone != taken - 1 or sum(area for _, area in after["materials"].values()) > 0.01):
        wrong.append(f"all {taken} were taken, and more than a speck is left")
    elif not speck and gone != taken:
        wrong.append(f"{gone} triangles fewer, {taken} were taken")
    far = 0.03 if speck else 0.01
    if any(b < a - far for a, b in zip(before["box"][:3], after["box"][:3], strict=True)) or any(b > a + far for a, b in zip(before["box"][3:], after["box"][3:], strict=True)):
        wrong.append("it reaches further than before")
    return wrong


# ---- in the editor ------------------------------------------------------------------------


def main() -> dict:
    lib, cuts, join = unreal.EditorAssetLibrary, unreal.KerbsideMeshCuts, unreal.KerbsideJoinLibrary
    data, there = json.loads(Path(os.environ["KERBSIDE_OPENINGS"]).read_text()), json.loads(Path(os.environ["KERBSIDE_STANDS"]).read_text())
    keep, only = Path(os.environ["KERBSIDE_KEEP"]), os.environ.get("KERBSIDE_COUNT_ONLY") == "1"
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    done: dict = {"houses": [], "left": {}, "models": {}, "triangles": 0, "only_counted": only}

    def worn(mesh):
        piece = unreal.StaticMeshComponent()
        piece.set_static_mesh(mesh)
        return piece

    def made(mesh) -> tuple[str, str]:
        """How it is set up, in words: its slots in their order with their materials, and how it is built, drawn and met."""
        said = str(join.settings(worn(mesh)))
        # (An empty line is a model one sees through: its Nanite and its body are said here then.)
        body = mesh.get_editor_property("body_setup")
        return str(cuts.made_of(mesh)), f"{said}|{mesh.get_editor_property('nanite_settings').export_text()}|{body and body.get_editor_property('collision_trace_flag')}"

    actors, eyes = unreal.get_editor_subsystem(unreal.EditorActorSubsystem), unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)

    def met(meshes: list, ways: list) -> list[bool]:
        """Whether one runs into these models going each way (from, to: cm), stood for a moment in the empty world, never saved."""
        stood = []
        for mesh in meshes:
            actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
            actor.static_mesh_component.set_static_mesh(mesh)
            actor.static_mesh_component.set_collision_profile_name("BlockAll")
            stood.append(actor)
        said = [unreal.SystemLibrary.line_trace_single(eyes.get_editor_world(), unreal.Vector(*a), unreal.Vector(*b), unreal.TraceTypeQuery.TRACE_TYPE_QUERY1, True, [], unreal.DrawDebugTrace.NONE, False) is not None
                for a, b in ways]
        for actor in stood:
            actors.destroy_actor(actor)
        return said

    for square, houses in data.items():
        models = there[square]
        ask = [[([unreal.Vector(*b[0]) for b in boxes], [unreal.Vector(*b[1]) for b in boxes], [b[2] for b in boxes])
                for boxes in ([box_cm(b) for b in layer["boxes"]] for layer in house["layers"])] for house in houses]
        counted: dict = {(h, n): {} for h, house in enumerate(houses) for n in range(len(house["layers"]))}
        for i, model in enumerate(models):
            wanted = [(h, n) for h, n in counted if may_hold(model, houses[h]["layers"][n])]
            if not wanted:
                continue
            if (mesh := lib.load_asset(model["path"])) is None:
                raise RuntimeError(f"{model['path']} did not open")
            for h, n in wanted:
                if got := cuts.take_out(mesh, *ask[h][n], True):
                    counted[h, n][model["path"]] = got
            if i % 200 == 199:
                unreal.SystemLibrary.collect_garbage()
        good, left = decide(houses, counted)
        done["left"].update(left)
        done.setdefault("counted", {}).update({houses[h]["house"]: {} for h in range(len(houses))})
        for (h, n), got in counted.items():
            done["counted"][houses[h]["house"]][houses[h]["layers"][n]["surface"]] = {"triangles": sum(got.values()), "models": len(got)}
        work: dict = {}
        for h, n in counted:
            if h in good:
                for path, got in counted[h, n].items():
                    boxes, had = work.setdefault(path, (([], [], []), []))
                    for all_, some in zip(boxes, ask[h][n], strict=True):
                        all_.extend(some)
                    had.append(got)
        for path, (boxes, had) in work.items():
            mesh = lib.load_asset(path)
            if (n := cuts.take_out(mesh, *boxes, True)) != sum(had):
                raise RuntimeError(f"{path}: two openings want the same triangles ({n} of {sum(had)}); nothing of this square was cut")
        ways = [w for h in good for layer in houses[h]["layers"] for w in through(layer)]
        solid_before = met([lib.load_asset(p) for p in work], ways) if work else []
        for path, (boxes, had) in ({} if only else work).items():
            mesh, file = lib.load_asset(path), content / f"{path.removeprefix('/Game/')}.uasset"
            before, was = json.loads(join.describe([worn(mesh)])), made(mesh)
            to = keep / file.relative_to(content)
            to.parent.mkdir(parents=True, exist_ok=True)
            if not to.exists():                                     # (one kept before is the older)
                shutil.copy2(file, to)
            if to.stat().st_size == 0:
                raise RuntimeError(f"{path} was not copied")
            taken = cuts.take_out(mesh, *boxes, False)
            body = mesh.get_editor_property("body_setup")
            solid = bool(body) and body.get_editor_property("collision_trace_flag") == unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE
            # (As the import does it: what one meets is made anew of what is left, or one walks into a wall one sees through.)
            if solid and not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, True):
                raise RuntimeError(f"{path}: what one meets was not made anew")
            wrong = lost(before, json.loads(join.describe([worn(mesh)])), taken)
            if (now := made(mesh)) != was:
                wrong.append(f"set up otherwise: {was} -> {now}")
            if taken != sum(had) or wrong:
                raise RuntimeError(f"{path} is not as it should be ({taken} of {sum(had)}): {wrong[:3]}")
            if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
                raise RuntimeError(f"{path} was not saved")
            done["models"][path] = taken
        # (Each way was barred before: only then does an open one say anything.)
        done.setdefault("barred", []).append([sum(solid_before), sum(met([lib.load_asset(p) for p in work], ways)) if work and not only else None, len(ways)])
        done["triangles"] += sum(sum(had) for _, had in work.values())
        done["houses"] += [houses[h]["house"] for h in good]
        unreal.SystemLibrary.collect_garbage()                      # (a square at a time in memory, not all of them)
    return done


if __name__ == "__main__":
    if unreal is not None:
        unreal.log_warning("KERBSIDE CUT " + json.dumps(main()))
    else:
        p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
        p.add_argument("--stands", type=Path, required=True)
        p.add_argument("--level", required=True)
        p.add_argument("--openings", type=Path, required=True)
        p.add_argument("--out", type=Path, required=True)
        a = p.parse_args()
        got = stands(a.stands, a.level, set(json.loads(a.openings.read_text())))
        a.out.write_text(json.dumps(got))
        print({s: {"models": len(m), "joined": sum(x["joined"] for x in m)} for s, m in got.items()})
