"""Models of a city that stand there with no material (drawn white), given the look their export names.

31 December 2026: 415 pieces of the three squares round Moscone, walls and shop signs. Every look that import should have
made new was missing, on the disk and on the models; the looks that were there already were worn as they should. Two tries
before it had been put back by files. Nothing is imported again here: a model is known by its name and its box in the
export, its own tile's material by its numbers, and the look is made by the import's own code (surfaces_setup.look).

Before anything is written, the same way is gone for every piece that DOES wear a look: the answer has to be what it wears.

In the editor, headless. The map is not opened, and no actor changes:
    KERBSIDE_BARE=<json: {folder under Tiles/City_...: [model, ...]}>   KERBSIDE_TILE_MANIFEST=<the export's manifest.json>
    KERBSIDE_TILES_AT=/Game/KerbsideRuntime/Tiles/City_r1223d   KERBSIDE_KEEP=<folder for the files as they were>
"""

from __future__ import annotations

import json
import os
import re
import struct
import sys
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)

try:
    import unreal
except ImportError:          # (the matching is tested outside)
    unreal = None

FOLDER = re.compile(r"^tile_(-?\d+_-?\d+)(_rooms)?_[A-Za-z0-9]+$")
#: How a glTF point (metres, y up) may lie in a model: the engine's version decides, so it is found out from the pieces.
WAYS = {"x z y": lambda x, y, z: (x, z, y), "z x y": lambda x, y, z: (z, x, y), "-z x y": lambda x, y, z: (-z, x, y), "x -z y": lambda x, y, z: (x, -z, y),
        "z -x y": lambda x, y, z: (z, -x, y), "-x z y": lambda x, y, z: (-x, z, y), "-x -z y": lambda x, y, z: (-x, -z, y), "-z -x y": lambda x, y, z: (-z, -x, y)}
NEAR_CM = 1.5


def base(name: str) -> str:
    """A model's name without the number the importer gives to tell namesakes apart."""
    return re.sub(r"_[0-9a-f]{32}$", "", name)


def pieces(glb: Path) -> list[dict]:
    """Each piece of an export: its model's name, its box in metres, and its material's name and numbers."""
    data = glb.read_bytes()
    j = json.loads(data[20:20 + struct.unpack("<I", data[12:16])[0]])
    out = []
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        for q in j["meshes"][node["mesh"]]["primitives"]:
            at, m = j["accessors"][q["attributes"]["POSITION"]], j["materials"][q["material"]]
            pbr = m.get("pbrMetallicRoughness", {})
            picture = j["images"][j["textures"][pbr["baseColorTexture"]["index"]]["source"]]["name"] if "baseColorTexture" in pbr else None
            out.append({"name": re.sub(r"[^A-Za-z0-9_\-]", "_", node.get("name", "")), "box": (at["min"], at["max"]), "material": m["name"],
                        "tint": tuple(pbr.get("baseColorFactor", [1, 1, 1, 1])[:3]), "rough": pbr.get("roughnessFactor", 1.0), "metal": pbr.get("metallicFactor", 1.0),
                        "picture": picture})
    return out


def laid(box, way) -> tuple:
    a, b = way(*box[0]), way(*box[1])
    return tuple(100 * min(p, q) for p, q in zip(a, b, strict=True)) + tuple(100 * max(p, q) for p, q in zip(a, b, strict=True))


def piece_of(name: str, box: tuple, all_: list[dict], way) -> dict | None:
    """The one piece with that name and that box (centimetres); None where there is none, or two that look different."""
    found = [p for p in all_ if p["name"] == base(name) and max(abs(u - v) for u, v in zip(laid(p["box"], way), box, strict=True)) < NEAR_CM]
    return found[0] if found and len({(p["material"], p["tint"], p["rough"], p["metal"], p["picture"]) for p in found}) == 1 else None


# ---- in the editor ------------------------------------------------------------------------


def main() -> dict:
    import settle_looks
    import setup_world
    import skins
    import surfaces_setup as surfaces
    from ground_setup import picture_of
    lib = unreal.EditorAssetLibrary
    bare, manifest_at = json.loads(Path(os.environ["KERBSIDE_BARE"]).read_text()), Path(os.environ["KERBSIDE_TILE_MANIFEST"])
    manifest, root, keep = json.loads(manifest_at.read_text()), os.environ["KERBSIDE_TILES_AT"], Path(os.environ["KERBSIDE_KEEP"])
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    dresser, inside = surfaces.Surfaces(manifest), {n[len("inside:"):]: v for n, v in manifest.get("surfaces", {}).items() if n.startswith("inside:")}

    def look(slot: str, piece: dict, own: dict, available: dict, rooms: bool):
        """What the import would have put on it, from its own tile's material with the piece's numbers and picture."""
        surface, named = setup_world.canonical_surface(slot.split("|")[0], available), piece["material"]
        for m in own.get(re.sub(r"[^A-Za-z0-9_\-]", "_", named), []) + (own.get(re.sub(r"[^A-Za-z0-9_\-]", "", named), []) if ":" in named else []):
            vectors, scalars, picture = surfaces._values(m, "vector_parameter_values"), surfaces._values(m, "scalar_parameter_values"), picture_of(m)
            t = vectors.get(surfaces.pick(list(vectors), surfaces.TINT_NAMES)) if vectors else None
            rk, mk = surfaces.pick(list(scalars), surfaces.ROUGH_NAMES), surfaces.pick(list(scalars), surfaces.METAL_NAMES)
            if (picture.get_name() if picture else None) != piece["picture"] or any(k and abs(float(scalars[k]) - v) > 0.004 for k, v in ((rk, piece["rough"]), (mk, piece["metal"]))) \
                    or max(abs(u - v) for u, v in zip((t.r, t.g, t.b) if t is not None else (1, 1, 1), piece["tint"], strict=True)) > 0.0006:
                continue
            if surfaces.kept(surface) or surfaces.see_through(m, surface):
                return None
            return dresser.look(m, surface, skin=skins.split(slot)[1], indoors=rooms, lit=surfaces.lit_face(surface))[0]
        return None

    work, told = [], {"bare": 0, "right": 0, "wrong": [], "unknown": []}
    for folder, names in bare.items():
        tile, rooms = FOLDER.match(folder).groups()
        all_ = pieces(manifest_at.parent / ("rooms" if rooms else "tiles") / f"tile_{tile}.glb")
        available = inside if rooms else next(t for t in manifest["tiles"] if f"{t['ix']}_{t['iz']}" == tile)["surfaces"]
        assets = [lib.load_asset(p) for p in lib.list_assets(f"{root}/{folder}", recursive=True)]
        models = [a for a in assets if isinstance(a, unreal.StaticMesh)]
        own: dict[str, list] = {}
        for m in assets:
            if isinstance(m, unreal.MaterialInterface):
                own.setdefault(re.sub(r"\d+$", "", m.get_name()) if "__kb" not in m.get_name() else re.sub(r"(x)\d+$", r"\1", m.get_name()), []).append(m)
        box_of = {}
        for m in models:
            b = m.get_bounding_box()
            box_of[m.get_name()] = (b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z)
        way = max(WAYS, key=lambda w: sum(piece_of(m.get_name(), box_of[m.get_name()], all_, WAYS[w]) is not None for m in models[:80]))

        for m in models:
            name, slots = m.get_name(), list(m.get_editor_property("static_materials"))
            worn = slots[0].get_editor_property("material_interface") if len(slots) == 1 else None
            piece = piece_of(name, box_of[name], all_, WAYS[way]) if len(slots) == 1 else None
            if name in names:
                told["bare"] += 1
                new = look(str(slots[0].material_slot_name), piece, own, available, bool(rooms)) if piece and worn is None else None
                work.append((m, new, bool(rooms))) if new else told["unknown"].append(f"{folder}/{name}")
            elif piece and worn and worn.get_name().startswith("MI_KerbsideSkin"):
                got = look(str(slots[0].material_slot_name), piece, own, available, bool(rooms))
                if got == worn:
                    told["right"] += 1
                else:
                    told["wrong"].append(f"{folder}/{name}: {got.get_name() if got else None} for {worn.get_name()}")
        unreal.log_warning(f"KERBSIDE BARE {folder}: way {way}, {len(models)} models")
    unreal.log_warning("KERBSIDE BARE " + json.dumps({**told, "wrong": [len(told["wrong"]), told["wrong"][:12]], "unknown": [len(told["unknown"]), told["unknown"][:12]]}))
    if len(told["wrong"]) > told["right"] // 200:
        raise RuntimeError("the pieces that wear a look do not get the same one this way: nothing written")
    for look_ in {new.get_path_name(): new for _, new, _ in work}.values():
        if not (content / (look_.get_package().get_name()[len("/Game/"):] + ".uasset")).exists() and not lib.save_loaded_asset(look_, only_if_is_dirty=False):
            raise RuntimeError(f"{look_.get_name()} does not come to the disk: nothing written")
    done = 0
    for m, new, room in work:
        settle_looks.keep(settle_looks.file_of(m.get_package().get_name(), content), content, keep)
        settle_looks.settle(m, [new], room=room)
        if not lib.save_loaded_asset(m, only_if_is_dirty=False):
            raise RuntimeError(f"{m.get_name()} was not saved")
        done += 1
    unreal.log_warning(f"KERBSIDE BARE DRESSED {done} of {told['bare']} models, {len({n.get_name() for _, n, _ in work})} looks")
    return told


if __name__ == "__main__" and unreal is not None:
    main()
