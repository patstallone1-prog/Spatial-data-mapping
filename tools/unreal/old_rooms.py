"""The rooms homes had before, taken out of the finished map where a home has new ones (docs/230-homes.md).

The old rooms are joined into models that hold several homes, and shops: no model can go as it is. So the triangles that lie whole within
the outline of a home with new rooms are taken out of them (KerbsideHomeCuts.cpp); every file is copied first. The walls one sees from the
street are models of their own without the word "rooms", and are never opened. What is left of a model is compared with what it was, and
each house that keeps its rooms (shops, homes without a plan) must have exactly the triangles it had.

Outside Unreal first:

    python3 old_rooms.py outlines <inputs.json> <squares: "-6:-2;-5:-2"|all> <out.json> [--homes id,id] [--others <shops.json: {id: [[x, z]]}>]
    python3 old_rooms.py stands <project>/Content City_r1223d <outlines.json> <stands.json>

then in the editor, a square at a time:

    KERBSIDE_OUTLINES=... KERBSIDE_STANDS=... KERBSIDE_KEEP=<folder> KERBSIDE_TOLD=<report.json> [KERBSIDE_COUNT_ONLY=1] <editor> -run=pythonscript -script=.../old_rooms.py

A model with nothing left keeps one speck, and its actor is named in the report ("empty"): taking up actors is the map's business, done last.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import sys
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)
import cut_openings as cut

try:
    import unreal
except ImportError:          # (the choosing is tested outside)
    unreal = None

TILE_M = 250.0
#: What hung in the windows was painted into the facades (docs/house-detail.mjs as it was): these colors, this rough, no picture. The homes' own
#: curtains hang there now (KerbsideHomeCurtains.cpp), blinds nowhere.
HUNG = (0xF1EDE4, 0xE4DCCB, 0xC7A77F, 0xD9D7D0, 0xE8E0D0, 0xCFC4B0, 0x8A3B3B, 0x3D4F6B, 0x6B7A5A, 0xD8CFC2, 0x5A4A6B, 0xB8A27A)
HUNG_ROUGH, HUNG_OVER_CM = 0.92, 8.0
OVER_CM = 1.0                # how far outside an outline a corner may lie
UNDER_M, ABOVE_M = 0.7, 1.5  # from a home's floor down, from its walls' top up


def outline(home: dict, at: tuple[float, float]) -> dict:
    """A home's outline in the page's metres (x east, z south) and its heights."""
    e = home["envelope"]
    ring = [(round(at[0] + x, 4), round(at[1] - y, 4)) for x, y, *_ in e["footprint"]["coordinates"][0]]
    return {"id": home["id"], "ring": ring[:-1] if ring[0] == ring[-1] else ring, "low": round(e["floor_y_m"] - UNDER_M, 3), "high": round(e["shell_top_y_m"] + ABOVE_M, 3)}


def squares_of(ring: list) -> set[str]:
    """The squares an outline reaches into."""
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    return {f"{i}:{j}" for i in range(math.floor(min(xs) / TILE_M), math.floor(max(xs) / TILE_M) + 1) for j in range(math.floor(min(zs) / TILE_M), math.floor(max(zs) / TILE_M) + 1)}


def by_square(homes: dict, at: dict, squares: set[str] | None, only: set[str] | None = None, others: dict | None = None) -> dict[str, dict]:
    """{square: {"new": outlines whose old rooms go, "kept": outlines of houses that keep theirs}}."""
    out: dict[str, dict] = {}
    for i, home in homes.items():
        new = bool(home.get("envelope")) and (only is None or i in only)
        if home.get("envelope"):
            told = outline(home, at[i])
        elif home.get("footprint") and i in at:
            f = home["footprint"]
            ring = f["coordinates"][0] if isinstance(f, dict) else f
            told = {"id": home["id"], "ring": [(at[i][0] + p[0], at[i][1] - p[1]) for p in ring], "low": -1000.0, "high": 1000.0}
        else:
            continue
        for s in squares_of(told["ring"]):
            if squares is None or s in squares:
                out.setdefault(s, {"new": [], "kept": []})["new" if new else "kept"].append(told)
    for i, ring in (others or {}).items():
        for s in squares_of(ring) & set(out):
            out[s]["kept"].append({"id": i, "ring": ring[:-1] if ring[0] == ring[-1] else ring, "low": -1000.0, "high": 1000.0})
    return {s: v for s, v in out.items() if v["new"]}


def ask_of(outlines: list[dict]) -> tuple[list, list, list, list]:
    """As TakeRooms wants them, in the models' own frame: page (x, y up, z) lies there as (x, z, y), cm."""
    return ([(x * 100, z * 100) for o in outlines for x, z in o["ring"]], [len(o["ring"]) for o in outlines], [o["low"] * 100 for o in outlines], [o["high"] * 100 for o in outlines])


def near(box: list[float], outlines: list[dict]) -> list[dict]:
    """Those whose box meets a model's (x0, y0, z0, x1, y1, z1 in cm)."""
    def meets(o):
        xs, zs = [p[0] * 100 for p in o["ring"]], [p[1] * 100 for p in o["ring"]]
        return min(xs) <= box[3] and max(xs) >= box[0] and min(zs) <= box[4] and max(zs) >= box[1]
    return [o for o in outlines if meets(o)]


def hung(tint: tuple[float, float, float], rough: float) -> bool:
    """Whether a facade's slot is a blind or a curtain as it was, by its color (linear) and how rough it is."""
    def linear(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return abs(rough - HUNG_ROUGH) < 0.015 and any(all(abs(linear(h >> s & 255) - t) < 0.0035 for s, t in zip((16, 8, 0), tint, strict=True)) for h in HUNG)


def facades_only(models: list[dict]) -> list[dict]:
    """The models that hold the houses' walls towards the street."""
    return [m for m in models if not m["rooms"] and cut.kind(m["name"]).startswith("house_shell")]


def rooms_only(models: list[dict]) -> list[dict]:
    """The models that may be opened at all: rooms. A wall of a house never is."""
    return [m for m in models if m["rooms"] and not cut.kind(m["name"]).startswith("house_shell")]


def main() -> dict:
    lib, cuts, join = unreal.EditorAssetLibrary, unreal.KerbsideHomeCuts, unreal.KerbsideJoinLibrary
    data, there = json.loads(Path(os.environ["KERBSIDE_OUTLINES"]).read_text()), json.loads(Path(os.environ["KERBSIDE_STANDS"]).read_text())
    keep, only = Path(os.environ["KERBSIDE_KEEP"]), os.environ.get("KERBSIDE_COUNT_ONLY") == "1"
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))

    def worn(mesh):
        piece = unreal.StaticMeshComponent()
        piece.set_static_mesh(mesh)
        return piece

    def hangings(mesh):
        from surfaces_setup import _values

        out = []
        for i, slot in enumerate(mesh.get_editor_property("static_materials")):
            own = slot.material_interface
            tint, rough = _values(own, "vector_parameter_values").get("Tint") if own else None, _values(own, "scalar_parameter_values").get("Roughness") if own else None
            if tint is not None and rough is not None and hung((tint.r, tint.g, tint.b), float(rough)):
                out.append(i)
        return out

    def put(outlines):
        corners, *rest = ask_of(outlines)
        return [unreal.Vector2D(*c) for c in corners], *rest

    told: dict = {}
    for square, houses in data.items():
        got = told[square] = {"homes": len(houses["new"]), "kept_houses": len(houses["kept"]), "models": 0, "opened": 0, "triangles": 0, "taken": 0, "across": 0,
                              "hung": 0, "kept_before": 0, "kept_after": 0, "empty": [], "cut": {}, "only_counted": only}
        work = [(m, False) for m in rooms_only(there[square])] + [(m, True) for m in facades_only(there[square])]
        for i, (model, facade) in enumerate(work):
            if (mesh := lib.load_asset(model["path"])) is None:
                raise RuntimeError(f"{model['path']} did not open")
            slots = hangings(mesh) if facade else []
            if facade and not slots:
                continue
            take = (lambda m, o, c, s=slots: cuts.take_slots(m, s, *put(o), HUNG_OVER_CM, c)) if facade else (lambda m, o, c: cuts.take_rooms(m, *put(o), OVER_CM, c))
            was = json.loads(join.describe([worn(mesh)]))
            all_ = sum(n for n, _ in was["materials"].values())
            got["models"] += 1
            got["triangles"] += all_
            new, kept = near(was["box"], houses["new"]), near(was["box"], houses["kept"])
            stays = take(mesh, kept, True) if kept else 0
            got["kept_before"] += stays
            n = take(mesh, new, True) if new else 0
            got["hung"] += n if facade else 0
            got["across"] += cuts.across(mesh, *put(new), OVER_CM) if new and not facade else 0
            if n and only:
                got["taken"] += n
                got["cut"][model["path"]] = [all_, n]
                got["empty"] += [model["path"]] if n == all_ else []
            elif n:
                file = content / f"{model['path'].removeprefix('/Game/')}.uasset"
                to = keep / file.relative_to(content)
                to.parent.mkdir(parents=True, exist_ok=True)
                if not to.exists():                                  # (one kept before is the older)
                    shutil.copy2(file, to)
                if to.stat().st_size == 0:
                    raise RuntimeError(f"{model['path']} was not copied")
                body = mesh.get_editor_property("body_setup")
                solid = bool(body) and body.get_editor_property("collision_trace_flag") == unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE
                taken = take(mesh, new, False)
                if solid and not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, True):
                    raise RuntimeError(f"{model['path']}: what one meets was not made anew")
                wrong = cut.lost(was, json.loads(join.describe([worn(mesh)])), taken)
                if taken != n or wrong:
                    raise RuntimeError(f"{model['path']} is not as it should be ({taken} of {n}): {wrong[:3]}")
                if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
                    raise RuntimeError(f"{model['path']} was not saved")
                got["taken"] += taken
                got["cut"][model["path"]] = [all_, taken]
                got["empty"] += [model["path"]] if taken == all_ else []
            after = take(mesh, kept, True) if kept else 0
            got["kept_after"] += after
            if after != stays:
                raise RuntimeError(f"{model['path']}: a house that keeps its rooms had {stays} triangles here, and has {after}")
            got["opened"] += bool(n)
            if i % 200 == 199:
                unreal.SystemLibrary.collect_garbage()
        unreal.SystemLibrary.collect_garbage()
    return told


if __name__ == "__main__":
    if unreal is not None:
        said = main()
        Path(os.environ["KERBSIDE_TOLD"]).write_text(json.dumps(said))
        unreal.log_warning("KERBSIDE OLD ROOMS " + json.dumps({s: {k: len(v) if isinstance(v, (list, dict)) else v for k, v in t.items()} for s, t in said.items()}))
    elif sys.argv[1] == "outlines":
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "interiors"))
        from home_inputs import places

        homes_ = json.loads(Path(sys.argv[2]).read_text())
        some = set(sys.argv[sys.argv.index("--homes") + 1].split(",")) if "--homes" in sys.argv else None
        rest = json.loads(Path(sys.argv[sys.argv.index("--others") + 1]).read_text()) if "--others" in sys.argv else None
        made = by_square(homes_, places(homes_), None if sys.argv[3] == "all" else set(sys.argv[3].split(";")), some, rest)
        Path(sys.argv[4]).write_text(json.dumps(made))
        print({s: (len(v["new"]), len(v["kept"])) for s, v in sorted(made.items())})
    else:
        content_, level, ask, into = sys.argv[2:6]
        stood = cut.stands(Path(content_), level, set(json.loads(Path(ask).read_text())))
        Path(into).write_text(json.dumps(stood))
        print({s: {"models": len(m), "rooms": len(rooms_only(m))} for s, m in stood.items()})
