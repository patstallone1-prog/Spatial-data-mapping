"""Models of a city that stand there with no material (drawn white), given the look their export names.

31 December 2026: 415 pieces of the three squares round Moscone, walls and shop signs. Every look that import should have
made new was missing, on the disk and on the models; the looks that were there already were worn as they should. Two tries
before it had been put back by files. Nothing is imported again here: a model is known by its name and its box in the
export, its own tile's material by its number there (the importer writes it into the file), and the look is made by the
import's own code (surfaces_setup.look).

Before anything is written, the same way is gone for every piece that DOES wear a look: the answer has to be what it wears.

In the editor, headless. The map is not opened, and no actor changes:
    KERBSIDE_BARE=<json: {folder under Tiles/City_...: [model, ...]}>   KERBSIDE_TILE_MANIFEST=<the export's manifest.json>
    KERBSIDE_TILES_AT=/Game/KerbsideRuntime/Tiles/City_r1223d   KERBSIDE_KEEP=<folder for the files as they were>
"""

from __future__ import annotations

import array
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
    """Each piece of an export: its model's name, the box of its faces in metres, their number and its material's number.
    (The file's own note of a box is that of all its points, and some are no face's: 70 pieces of 1,672 were up to 230 m too large.)"""
    data = glb.read_bytes()
    size = struct.unpack("<I", data[12:16])[0]
    j, start, out = json.loads(data[20:20 + size]), 28 + size, []

    def numbers(at: int, kind: str, wide: int, what: str) -> array.array:
        a = j["accessors"][at]
        view = j["bufferViews"][a["bufferView"]]
        if a["componentType"] != {"f": 5126, "I": 5125, "H": 5123}[kind] or view.get("byteStride", wide) != wide:
            raise RuntimeError(f"{glb.name}: {what} kept in another way than was read here")
        begin = start + view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return array.array(kind, data[begin:begin + a["count"] * wide])

    for node in j["nodes"]:
        for q in j["meshes"][node["mesh"]]["primitives"] if "mesh" in node else ():
            at = numbers(q["attributes"]["POSITION"], "f", 12, "points")
            short = j["accessors"][q["indices"]]["componentType"] == 5123
            faces = numbers(q["indices"], "H" if short else "I", 2 if short else 4, "faces")
            used = set(faces)
            axes = [[at[3 * i + k] for i in used] for k in range(3)]
            out.append({"name": re.sub(r"[^A-Za-z0-9_\-]", "_", node.get("name", "")), "box": ([min(a) for a in axes], [max(a) for a in axes]),
                        "material": q["material"], "faces": len(faces) // 3})
    return out


def numbered(folder: Path) -> dict[int, str]:
    """The tile's own materials by their number in the export, which the importer notes in each file."""
    out: dict[int, str] = {}
    for file in sorted(folder.glob("*.uasset")):
        found = {int(n) for n in re.findall(rb"_material_(\d+)", file.read_bytes())}
        if len(found) != 1 or (n := found.pop()) in out:
            raise RuntimeError(f"{file.name} does not say which material of the export it is")
        out[n] = file.stem
    return out


def laid(box, way) -> tuple:
    a, b = way(*box[0]), way(*box[1])
    return tuple(100 * min(p, q) for p, q in zip(a, b, strict=True)) + tuple(100 * max(p, q) for p, q in zip(a, b, strict=True))


def piece_of(name: str, box: tuple, faces: int, all_: list[dict], way) -> dict | None:
    """The one piece with that name and that box (centimetres), of twins the one with as many faces; None where that is nobody, or two of different materials."""
    found = [p for p in all_ if p["name"] == base(name) and max(abs(u - v) for u, v in zip(laid(p["box"], way), box, strict=True)) < NEAR_CM]
    if len({p["material"] for p in found}) > 1:
        found = [p for p in found if abs(p["faces"] - faces) <= 0.02 * faces]
    return found[0] if len({p["material"] for p in found}) == 1 else None


# ---- in the editor ------------------------------------------------------------------------


def main() -> dict:
    import settle_looks
    import setup_world
    import skins
    import surfaces_setup as surfaces
    lib = unreal.EditorAssetLibrary
    bare, manifest_at = json.loads(Path(os.environ["KERBSIDE_BARE"]).read_text()), Path(os.environ["KERBSIDE_TILE_MANIFEST"])
    manifest, root, keep = json.loads(manifest_at.read_text()), os.environ["KERBSIDE_TILES_AT"], Path(os.environ["KERBSIDE_KEEP"])
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    dresser, inside = surfaces.Surfaces(manifest), {n[len("inside:"):]: v for n, v in manifest.get("surfaces", {}).items() if n.startswith("inside:")}

    def look(slot: str, material, available: dict, rooms: bool):
        """What the import would have put over its own tile's material."""
        surface = setup_world.canonical_surface(slot.split("|")[0], available)
        if surfaces.kept(surface) or surfaces.see_through(material, surface):
            return None
        return dresser.look(material, surface, skin=skins.split(slot)[1], indoors=rooms, lit=surfaces.lit_face(surface))[0]

    work, told = [], {"bare": 0, "right": 0, "wrong": [], "unsaid": 0, "unknown": []}
    for folder, names in bare.items():
        tile, rooms = FOLDER.match(folder).groups()
        source = manifest_at.parent / ("rooms" if rooms else "tiles") / f"tile_{tile}.glb"
        all_ = pieces(source)
        surfaces.learn(source)   # (which surfaces are cut out by their pictures: else they pass for glass, which keeps its own)
        available = inside if rooms else next(t for t in manifest["tiles"] if f"{t['ix']}_{t['iz']}" == tile)["surfaces"]
        assets = [lib.load_asset(p) for p in lib.list_assets(f"{root}/{folder}", recursive=True)]
        models = [a for a in assets if isinstance(a, unreal.StaticMesh)]
        own = {str(a.get_path_name()).rsplit("/", 1)[1].split(".")[0]: a for a in assets if isinstance(a, unreal.MaterialInterface)}
        file_of = settle_looks.file_of(str(next(iter(own.values())).get_package().get_name()), content)
        own = {n: own[name] for n, name in numbered(file_of.parent).items()}
        box_of = {}
        for m in models:
            b = m.get_bounding_box()
            box_of[m.get_name()] = (b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z)
        way = max(WAYS, key=lambda w: sum(piece_of(m.get_name(), box_of[m.get_name()], m.get_num_triangles(0), all_, WAYS[w]) is not None for m in models[:80]))

        for m in models:
            name, slots = m.get_name(), list(m.get_editor_property("static_materials"))
            worn = slots[0].get_editor_property("material_interface") if len(slots) == 1 else None
            piece = piece_of(name, box_of[name], m.get_num_triangles(0), all_, WAYS[way]) if len(slots) == 1 else None
            if name in names:
                told["bare"] += 1
                new = look(str(slots[0].material_slot_name), own[piece["material"]], available, bool(rooms)) if piece and worn is None else None
                work.append((m, new, bool(rooms))) if new else told["unknown"].append(f"{folder}/{name}: " + ("wears one" if worn else "stays its own" if piece else f"no piece ({len(slots)} slots, {m.get_num_triangles(0)} faces)"))
            elif piece and worn and worn.get_name().startswith("MI_KerbsideSkin"):
                got = look(str(slots[0].material_slot_name), own[piece["material"]], available, bool(rooms))
                if got == worn:
                    told["right"] += 1
                elif got is None:    # (nothing is put on a piece this way says nothing of)
                    told["unsaid"] += 1
                else:
                    told["wrong"].append(f"{folder}/{name}: {got.get_name()} for {worn.get_name()}")
        unreal.log_warning(f"KERBSIDE BARE {folder}: way {way}, {len(models)} models")
    unreal.log_warning("KERBSIDE BARE " + json.dumps({**told, "wrong": [len(told["wrong"]), told["wrong"][:30]], "unknown": [len(told["unknown"]), told["unknown"][:30]]}))
    if len(told["wrong"]) > told["right"] // 100:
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
