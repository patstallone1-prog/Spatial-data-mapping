"""Where the player starts in Unreal, and the end of the map.

* The start is right outside their own front door, facing the street, as on the page (docs/151): the
  sidecar's books say which home (``node server/live/serve.mjs --home``), and the ground's height
  there is read from the exported tile itself. Where the home is off the map, or nothing answers,
  the export's own road-grounded spot is kept.
* The end of the map is a wall nobody sees round the tiles that were built (AKerbsideWorldEdge).
"""

from __future__ import annotations

import json
import math
import os
import shutil
import struct
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIDECAR = ROOT / "server/live/serve.mjs"
NODES = ("/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node")
_COMPONENT = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
_WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def home(area: str = "marina", seconds: float = 120.0) -> dict | None:
    """{x, z, yaw, address} (page metres; yaw as the page has it) outside the player's front door."""
    node = next((n for n in (shutil.which("node"), *NODES) if n and Path(n).exists()), None)
    if not node or not SIDECAR.exists():
        return None
    try:
        # (Unreal's Python hands its own settings on to what it starts.)
        env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "UE_", "DYLD_"))}
        told = subprocess.run([node, str(SIDECAR), "--home", "--area", area], capture_output=True, text=True, timeout=seconds, env=env)
        at = json.loads(told.stdout.strip().splitlines()[-1])
        return at if at and all(math.isfinite(at[k]) for k in ("x", "z", "yaw")) else None
    except (OSError, ValueError, KeyError, IndexError, TypeError, subprocess.SubprocessError):
        return None


def tile_at(manifest: dict, x: float, z: float) -> dict | None:
    return next((t for t in manifest["tiles"] if t["x0"] <= x < t["x1"] and t["z0"] <= z < t["z1"]), None)


def _read(doc: dict, blob: bytes, index: int) -> list[tuple]:
    a = doc["accessors"][index]
    view = doc["bufferViews"][a["bufferView"]]
    kind, size = _COMPONENT[a["componentType"]]
    n = _WIDTH[a["type"]]
    start, step = view.get("byteOffset", 0) + a.get("byteOffset", 0), view.get("byteStride") or size * n
    return list(struct.iter_unpack("<" + kind * n, blob[start:start + step * a["count"]])) if step == size * n else [
        struct.unpack_from("<" + kind * n, blob, start + i * step) for i in range(a["count"])]


def ground_height(glb: Path, x: float, z: float, is_ground, below: float = math.inf) -> float | None:
    """The top of the ground at (x, z) in a tile's glb (metres), of the surfaces ``is_ground`` says
    are walked on: the highest under ``below``; None where there is none."""
    raw = Path(glb).read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc, blob = json.loads(raw[20:20 + size]), raw[28 + size:]
    best = None
    for node in doc["nodes"]:
        if "mesh" not in node or any(k in node for k in ("matrix", "rotation", "scale")):
            continue
        tx, ty, tz = node.get("translation", (0.0, 0.0, 0.0))
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            name = doc["materials"][prim["material"]].get("name", "") if "material" in prim else node.get("name", "")
            at = doc["accessors"][prim["attributes"]["POSITION"]]
            if at["componentType"] != 5126 or not (at["min"][0] + tx <= x <= at["max"][0] + tx and at["min"][2] + tz <= z <= at["max"][2] + tz) or not is_ground(name):
                continue
            points = _read(doc, blob, prim["attributes"]["POSITION"])
            order = [i[0] for i in _read(doc, blob, prim["indices"])] if "indices" in prim else list(range(len(points)))
            for i in range(0, len(order) - 2, 3):
                (ax, ay, az), (bx, by, bz), (cx, cy, cz) = points[order[i]], points[order[i + 1]], points[order[i + 2]]
                px, pz = x - tx, z - tz
                area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
                if abs(area) < 1e-9:
                    continue
                u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / area
                v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / area
                if u < -1e-6 or v < -1e-6 or u + v > 1 + 1e-6:
                    continue
                y = u * ay + v * by + (1 - u - v) * cy + ty
                if y < below and (best is None or y > best):
                    best = y
    return best


def start(manifest: dict, export_dir: Path, spawn, is_ground, at: dict | None) -> dict:
    """The player's start: {"xyz" (glTF metres), "yaw" (Unreal degrees), "where"}."""
    tile = tile_at(manifest, at["x"], at["z"]) if at else None
    y = ground_height(Path(export_dir) / tile["file"], at["x"], at["z"], is_ground, below=spawn[1] + 60) if tile else None
    if y is None:
        return {"xyz": [float(v) for v in spawn], "yaw": 0.0, "where": "the export's road-grounded spot"}
    # (The page's yaw faces (-sin, -cos) in x east, z south; Unreal's is clockwise from +x.)
    return {"xyz": [at["x"], y, at["z"]], "yaw": round(math.degrees(math.atan2(-math.cos(at["yaw"]), -math.sin(at["yaw"]))), 2),
            "where": f"outside home, {at.get('address') or at.get('building')}"}


def edge_tiles(manifest: dict) -> list[tuple[int, int]]:
    return sorted({(int(t["ix"]), int(t["iz"])) for t in manifest["tiles"]})
