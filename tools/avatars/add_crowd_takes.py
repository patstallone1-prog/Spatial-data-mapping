"""Copy named Kimodo takes from a body's full variants file into the crowd's smaller one.

The crowd's file (docs/city/models/moves/variants/crowd-{male,female}.glb) carries only the takes
the crowd bakes (npc-figures.mjs CROWD_VARIANT_MOVES). A move the crowd starts using -- getting out
of a car and into one, docs/119 -- is copied across as it was published in the full file
(build_kimodo_moves.py, thin_moves.py --compact): its keys byte for byte, its channels aimed at the
crowd file's bones of the same names. Nothing is retaken or re-baked.

    python tools/avatars/add_crowd_takes.py CarExit~1 CarEnter~1 CarEnter~2
"""

from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path

from thin_moves import read_glb

VARIANTS = Path(__file__).resolve().parents[2] / "docs/city/models/moves/variants"
SIZE = {5126: 4, 5122: 2, 5123: 2, 5120: 1, 5121: 1}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def write_glb(path: Path, gltf: dict, binary: bytearray) -> None:
    while len(binary) % 4:
        binary.append(0)
    gltf["buffers"][0]["byteLength"] = len(binary)
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    out = struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
    out += struct.pack("<II", len(binary), 0x004E4942) + bytes(binary)
    path.write_bytes(out)


def raw(gltf: dict, binary: bytearray, index: int) -> tuple[dict, bytes]:
    """An accessor's own bytes, packed tight, and the accessor without its place."""
    a = gltf["accessors"][index]
    view = gltf["bufferViews"][a["bufferView"]]
    elem = SIZE[a["componentType"]] * WIDTH[a["type"]]
    stride = view.get("byteStride", elem)
    start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    data = b"".join(bytes(binary[start + i * stride: start + i * stride + elem]) for i in range(a["count"]))
    meta = {k: v for k, v in a.items() if k not in ("bufferView", "byteOffset")}
    return meta, data


def copy_takes(sex: str, names: list[str]) -> list[str]:
    src_g, src_b = read_glb(VARIANTS / f"{sex}.glb")
    dst_path = VARIANTS / f"crowd-{sex}.glb"
    dst_g, dst_b = read_glb(dst_path)
    have = {a["name"] for a in dst_g["animations"]}
    node_of = {n.get("name"): i for i, n in enumerate(dst_g["nodes"])}
    added = []
    for name in names:
        if name in have:
            continue
        anim = next((a for a in src_g["animations"] if a["name"] == name), None)
        if anim is None:
            raise SystemExit(f"{sex}: no take {name} in the full file")
        # One new bufferView for the take's keys, every accessor packed into it in turn.
        while len(dst_b) % 4:
            dst_b.append(0)
        view_start, view_index = len(dst_b), len(dst_g["bufferViews"])
        dst_g["bufferViews"].append({"buffer": 0, "byteOffset": view_start, "byteLength": 0})
        mapped: dict[int, int] = {}

        def put(index: int) -> int:
            if index in mapped:
                return mapped[index]
            meta, data = raw(src_g, src_b, index)
            while (len(dst_b) - view_start) % 4:
                dst_b.append(0)
            meta.update(bufferView=view_index, byteOffset=len(dst_b) - view_start)
            dst_b.extend(data)
            dst_g["accessors"].append(meta)
            mapped[index] = len(dst_g["accessors"]) - 1
            return mapped[index]

        samplers = [{**s, "input": put(s["input"]), "output": put(s["output"])} for s in anim["samplers"]]
        channels = []
        for ch in anim["channels"]:
            bone = src_g["nodes"][ch["target"]["node"]].get("name")
            if bone not in node_of:
                continue
            channels.append({"sampler": ch["sampler"], "target": {**ch["target"], "node": node_of[bone]}})
        dst_g["bufferViews"][view_index]["byteLength"] = len(dst_b) - view_start
        dst_g["animations"].append({**{k: v for k, v in anim.items() if k not in ("samplers", "channels")}, "samplers": samplers, "channels": channels})
        added.append(name)
    if added:
        write_glb(dst_path, dst_g, dst_b)
    return added


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("takes", nargs="+")
    args = p.parse_args()
    for sex in ("male", "female"):
        print(sex, "added", copy_takes(sex, args.takes))


if __name__ == "__main__":
    main()
