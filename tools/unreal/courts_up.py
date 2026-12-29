"""An export's courts set clear of what they lie on, for Unreal: its depth is not offset as the page's is.

A court is a slab, the painted play on it and the lines on that, a few millimetres apart, each cut into its own
triangles over uneven ground: the paving came up through the slab and the slab through the play, in patches with
straight edges. The slab goes up ``SLAB_M``, the play ``PLAY_M`` more, the lines ``LINE_M`` more. Once a tile
(``court_up_m`` in the manifest). A court whose slab and play lie far apart, on a hillside, is not mended by this.

    python tools/unreal/courts_up.py <export> [ix:iz ...]
"""

from __future__ import annotations

import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import pavement_holes as holes  # noqa: E402

SLAB_M, PLAY_M, LINE_M = 0.025, 0.02, 0.024
COMPONENT = {5121: "u1", 5123: "<u2", 5125: "<u4"}


def _area(tri: np.ndarray) -> np.ndarray:
    return np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2


def play_of(slabs: list[np.ndarray]) -> list[bool]:
    """Which of the court pieces (triangles, n x 3 x 3) are play painted on another: most of it over a bigger one."""
    areas, rng, out = [float(_area(t).sum()) for t in slabs], np.random.default_rng(2), []
    for i, tri in enumerate(slabs):
        a, on = _area(tri), False
        if areas[i] > 0:
            pick = rng.choice(len(tri), 400, p=a / a.sum())
            at = np.einsum("sk,skd->sd", rng.dirichlet((1, 1, 1), 400), tri[pick])[:, [0, 2]]
            on = any(areas[j] > areas[i] and np.isfinite(holes.heights(other, at)).mean() > 0.6 for j, other in enumerate(slabs) if j != i)
        out.append(on)
    return out


def raise_tile(raw: bytearray, slab_m: float = SLAB_M) -> tuple[bytearray, dict]:
    """The tile's GLB with its courts up, and how many meshes of each kind were moved."""
    size = struct.unpack("<I", raw[12:16])[0]
    doc, start = json.loads(raw[20:20 + size]), 28 + size
    found: dict[int, dict] = {}
    for node in doc["nodes"]:
        surface = str((node.get("extras") or {}).get("surface", "")).split("|")[0].replace(":geometry", "")
        if "mesh" not in node or surface not in ("court", "court_line"):
            continue
        for part in doc["meshes"][node["mesh"]]["primitives"]:
            index = part["attributes"]["POSITION"]
            if index in found:
                continue
            accessor = doc["accessors"][index]
            view = doc["bufferViews"][accessor["bufferView"]]
            if view.get("byteStride", 12) != 12:
                raise ValueError("interleaved positions: not foreseen")
            at = np.frombuffer(raw, "<f4", accessor["count"] * 3, start + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)).reshape(-1, 3)
            order = np.arange(len(at))
            if "indices" in part:
                ia = doc["accessors"][part["indices"]]
                iv = doc["bufferViews"][ia["bufferView"]]
                order = np.frombuffer(raw, COMPONENT[ia["componentType"]], ia["count"], start + iv.get("byteOffset", 0) + ia.get("byteOffset", 0))
            found[index] = {"surface": surface, "at": at, "accessor": accessor, "tri": at[order].reshape(-1, 3, 3).astype(float)}
    courts = [f for f in found.values() if f["surface"] == "court"]
    for f, play in zip(courts, play_of([f["tri"] for f in courts]), strict=True):
        f["play"] = play
    moved = {"slab": 0, "play": 0, "line": 0}
    for f in found.values():
        kind = "line" if f["surface"] == "court_line" else "play" if f["play"] else "slab"
        f["at"][:, 1] += slab_m + {"slab": 0.0, "play": PLAY_M, "line": LINE_M}[kind]
        f["accessor"]["min"], f["accessor"]["max"] = [float(c) for c in f["at"].min(0)], [float(c) for c in f["at"].max(0)]
        moved[kind] += 1
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    out = raw[:12] + struct.pack("<II", len(text), 0x4E4F534A) + text + raw[20 + size:]
    out[8:12] = struct.pack("<I", len(out))
    return out, moved


def main(folder: Path, only: set[str]) -> None:
    path = folder / "manifest.json"
    manifest = json.loads(path.read_text())
    for tile in manifest["tiles"]:
        key, up = f"{tile['ix']}:{tile['iz']}", tile.get("court_up_m")
        if (only and key not in only) or "court" not in tile["surfaces"] or tile.get("court_play_m"):
            continue
        # (A tile whose slab went up before the play was thought of: only the rest.)
        out, moved = raise_tile(bytearray((folder / tile["file"]).read_bytes()), 0.0 if up else SLAB_M)
        (folder / tile["file"]).write_bytes(out)
        tile.update(court_up_m=SLAB_M, court_play_m=PLAY_M, sha256=hashlib.sha256(bytes(out)).hexdigest(), bytes=len(out))
        path.write_text(json.dumps(manifest, indent=1))
        print(folder.name, key, moved)


if __name__ == "__main__":
    main(Path(sys.argv[1]), set(sys.argv[2:]))
