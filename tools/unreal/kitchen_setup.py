"""The kitchen the restaurant game is played in, brought into Unreal (docs/212-kitchen-in-unreal.md).

Each model named below, as one static mesh in ``/Game/KerbsideRuntime/Kitchen``: KayKit's Restaurant Bits by Kay Lousberg (CC0 1.0,
docs/interior-assets/CREDITS.md), which the city's interiors use already (docs/interior-assets/business-lowpoly). What stands where is the
helper's (server/live/kitchen-stage.mjs); the plates and the rest of the food are the shops' (goods_setup.py).

One already in is kept; ``KERBSIDE_KITCHEN_AGAIN=1`` makes all anew. The files are read where they are checked out, else out of git.
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
FOLDER, FROM = "/Game/KerbsideRuntime/Kitchen", "docs/interior-assets/business-lowpoly"
MODELS = (
    "kay_cuttingboard", "kay_dishrack", "kay_food_ingredient_bun", "kay_food_ingredient_bun_bottom", "kay_food_ingredient_bun_top", "kay_food_ingredient_burger_cooked", "kay_food_ingredient_burger_trash",
    "kay_food_ingredient_burger_uncooked", "kay_food_ingredient_carrot", "kay_food_ingredient_carrot_pieces", "kay_food_ingredient_cheese",
    "kay_food_ingredient_cheese_chopped", "kay_food_ingredient_cheese_slice", "kay_food_ingredient_ham", "kay_food_ingredient_ham_cooked",
    "kay_food_ingredient_ham_trash", "kay_food_ingredient_lettuce", "kay_food_ingredient_lettuce_chopped", "kay_food_ingredient_lettuce_slice",
    "kay_food_ingredient_onion", "kay_food_ingredient_onion_rings", "kay_food_ingredient_potato", "kay_food_ingredient_potato_chopped",
    "kay_food_ingredient_potato_mashed", "kay_food_ingredient_steak", "kay_food_ingredient_steak_pieces", "kay_food_ingredient_tomato",
    "kay_food_ingredient_tomato_slices", "kay_fridge_a", "kay_jar_a_small", "kay_jar_b_small", "kay_jar_c_small", "kay_jar_d_small", "kay_ketchup",
    "kay_kitchencabinet", "kay_kitchencounter_sink", "kay_kitchencounter_sink_backsplash", "kay_kitchencounter_straight_a",
    "kay_kitchencounter_straight_a_backsplash", "kay_kitchencounter_straight_b", "kay_knife", "kay_mustard",
    "kay_oven", "kay_pan_a", "kay_pan_b", "kay_pot_a", "kay_pot_b", "kay_stove_multi", "kay_stove_single", "kay_stove_single_countertop",
)
#: The plain panel the walls, the floor and the ceiling are of (docs/178: the shops' own stone floor), made a plain glb by tools/unreal/kitchen_panel.mjs.
PANEL = ("kay_wall", "unreal/assets/kitchen/wall.glb")


def one_mesh(data: bytes) -> bytes:
    """A glb whose parts are meshes of their own (an oven and its door, a fridge and its two) as one mesh in one piece, each part where
    its nodes put it. The importer makes an asset of every mesh, and one that came in as two was no model at all. All of KayKit's have one
    material and one picture; anything else is left as it is."""
    size = struct.unpack("<I", data[12:16])[0]
    doc, blob = json.loads(data[20:20 + size]), data[28 + size:]
    if len(doc.get("meshes", [])) < 2 or len(doc.get("materials", [])) > 1:
        return data

    def read(index: int) -> list[tuple]:
        a = doc["accessors"][index]
        v, n = doc["bufferViews"][a["bufferView"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
        kind, wide = {5121: ("B", 1), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}[a["componentType"]]
        step, at = v.get("byteStride") or n * wide, v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return [struct.unpack_from(f"<{n}{kind}", blob, at + i * step) for i in range(a["count"])]

    place, face, near, order = [], [], [], []

    def walk(index: int, move: tuple, scale: tuple) -> None:
        node = doc["nodes"][index]
        if node.get("rotation", [0, 0, 0, 1]) != [0, 0, 0, 1] or "matrix" in node:
            raise ValueError("a turned part")   # (none of KayKit's is)
        t, s = node.get("translation", [0, 0, 0]), node.get("scale", [1, 1, 1])
        move, scale = tuple(move[k] + scale[k] * t[k] for k in range(3)), tuple(scale[k] * s[k] for k in range(3))
        for part in doc["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
            first = len(place)
            place.extend(tuple(move[k] + scale[k] * p[k] for k in range(3)) for p in read(part["attributes"]["POSITION"]))
            face.extend(read(part["attributes"]["NORMAL"]))
            near.extend(read(part["attributes"]["TEXCOORD_0"]))
            order.extend(first + i[0] for i in read(part["indices"]))
        for child in node.get("children", []):
            walk(child, move, scale)

    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        walk(root, (0, 0, 0), (1, 1, 1))
    pictures = []
    for image in doc.get("images", []):
        v = doc["bufferViews"][image["bufferView"]]
        pictures.append(blob[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
    out, views = bytearray(), []

    def put(raw: bytes) -> int:
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": len(raw)})
        out.extend(raw + b"\0" * (-len(raw) % 4))
        return len(views) - 1

    flat = lambda rows: struct.pack(f"<{len(rows) * len(rows[0])}f", *(v for row in rows for v in row))  # noqa: E731
    ends = {"min": [min(p[k] for p in place) for k in range(3)], "max": [max(p[k] for p in place) for k in range(3)]}
    whole = {k: doc[k] for k in ("asset", "materials", "textures", "samplers") if k in doc} | {
        "accessors": [{"bufferView": put(flat(place)), "componentType": 5126, "count": len(place), "type": "VEC3", **ends},
                      {"bufferView": put(flat(face)), "componentType": 5126, "count": len(face), "type": "VEC3"},
                      {"bufferView": put(flat(near)), "componentType": 5126, "count": len(near), "type": "VEC2"},
                      {"bufferView": put(struct.pack(f"<{len(order)}I", *order)), "componentType": 5125, "count": len(order), "type": "SCALAR"}],
        "images": [{**image, "bufferView": put(raw)} for image, raw in zip(doc.get("images", []), pictures)],
        "meshes": [{"name": "whole", "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
        "nodes": [{"name": "whole", "mesh": 0}], "scenes": [{"nodes": [0]}], "scene": 0, "bufferViews": views, "buffers": [{"byteLength": len(out)}]}
    head = json.dumps(whole, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    return struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(out)) + struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(out), b"BIN\0") + bytes(out)


def model_file(name: str, into: Path) -> Path:
    """Where the model is on disk, in one piece: in the tree, or written to ``into`` out of git (a sparse checkout has not got it)."""
    if name == PANEL[0]:
        return ROOT / PANEL[1]
    path = f"{FROM}/{name.replace('_', '-', 1)}.glb"
    had = (ROOT / path).read_bytes() if (ROOT / path).exists() else subprocess.run(["git", "show", f"HEAD:{path}"], cwd=ROOT, check=True, capture_output=True).stdout
    whole = one_mesh(had)
    if whole is had and (ROOT / path).exists():
        return ROOT / path
    out = into / Path(path).name
    out.write_bytes(whole)
    return out


def install() -> dict:
    from goods_setup import bring_in, write_cook_list
    from play_setup import _exists
    again, done = os.environ.get("KERBSIDE_KITCHEN_AGAIN") == "1", {"made": 0, "kept": 0, "failed": []}
    with tempfile.TemporaryDirectory() as into:
        for name in (*MODELS, PANEL[0]):
            try:
                if not _exists(f"{FOLDER}/{name}"):
                    # (What an import that failed had left of it: the next one counted its meshes too.)
                    unreal.EditorAssetLibrary.delete_directory(f"{FOLDER}/Parts/{name}")
                done["made" if bring_in({"file": model_file(name, Path(into)), "name": name, "folder": FOLDER}, again) else "kept"] += 1
            except Exception as error:   # (one bad model does not cost the rest)
                done["failed"].append(f"{name}: {error}")
    write_cook_list()
    unreal.log_warning(f"Kerbside kitchen: {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
