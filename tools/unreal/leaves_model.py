"""Fallen leaves for Unreal: small drifts of real scanned leaves, cut from ambientCG's pictures (docs/222).

    python tools/unreal/leaves_model.py <folder with LeafSet008, 011, 013, 021 unpacked> [unreal/assets/leaves]

Each leaf is the scan's own, on a card of eight faces bent along its middle as a dry leaf is. A drift is two or three
dozen of them lying as they fell: round ones for under a tree and a long one for the gutter, a kind for each of:

  oval    brown, long, toothed (LeafSet011): plum, cherry, magnolia, fig, bay and most evergreens' old leaves
  gold    yellow to rust (LeafSet008): elm, pear, ginkgo, hackberry
  narrow  olive, spotted (LeafSet013): eucalyptus, bottlebrush, mayten, olive, acacia, Brisbane box
  lobed   yellow-brown, five points (LeafSet021): London plane, sweetgum, maple

Writes leaves.glb (SM_Leaves_<kind>_<a|b|gutter>), leaves_color.png (alpha is the leaf) and leaves_normal.png.
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

#: kind: (scan, its corner in the picture, a leaf's length in m from .. to)
KINDS = {"oval": ("LeafSet011", (0, 0), (0.07, 0.11)), "gold": ("LeafSet008", (1024, 0), (0.05, 0.085)),
         "narrow": ("LeafSet013", (0, 1024), (0.08, 0.14)), "lobed": ("LeafSet021", (0, 1536), (0.10, 0.17))}
SIDE = 2048
#: shape: (leaves, half its length, half its width in m, how many lie on one another at most)
DRIFTS = {"a": (26, 0.62, 0.62, 2), "b": (15, 0.66, 0.55, 1), "gutter": (40, 0.8, 0.13, 4)}
#: The least a leaf lies over the ground, and a layer over the next (m).
OVER_M, LAYER_M = 0.004, 0.007


def leaves_in(alpha: np.ndarray, least: int = 5000) -> list[dict]:
    """Each leaf of a scan: the corners of the narrowest box round it, longest side first, in the scan's pixels."""
    import cv2
    _, label, stats, _ = cv2.connectedComponentsWithStats((alpha > 100).astype(np.uint8))
    out = []
    for k in range(1, len(stats)):
        if stats[k, cv2.CC_STAT_AREA] < least:
            continue
        z, x = np.nonzero(label == k)
        box = cv2.boxPoints(cv2.minAreaRect(np.column_stack([x, z]).astype(np.float32)))
        if np.linalg.norm(box[1] - box[0]) < np.linalg.norm(box[2] - box[1]):
            box = np.roll(box, -1, axis=0)
        a, b = np.linalg.norm(box[1] - box[0]), np.linalg.norm(box[2] - box[1])
        out.append({"box": box, "long": float(a), "wide": float(b), "area": int(stats[k, cv2.CC_STAT_AREA])})
    return out


def leaf(shape: dict, corner: tuple[int, int], length: float, rng) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """One leaf on its card: places (x, up, z), uv, triangles. Its edges curl up a little, or its tips."""
    box = (shape["box"] + np.array(corner)) / SIDE
    wide = length * shape["wide"] / shape["long"]
    curl, arch = rng.uniform(0.05, 0.3) * wide, rng.uniform(-0.1, 0.12) * length
    at, uv = [], []
    for i in range(3):
        for j in range(3):
            u, v = i / 2, j / 2
            at.append(((u - 0.5) * length, curl * (2 * v - 1) ** 2 + arch * (2 * u - 1) ** 2, (v - 0.5) * wide))
            uv.append((1 - v) * ((1 - u) * box[0] + u * box[1]) + v * ((1 - u) * box[3] + u * box[2]))
    at = np.array(at)
    at[:, 1] -= at[:, 1].min()
    tris = [t for i in range(2) for j in range(2) for a in [i * 3 + j] for t in ((a, a + 1, a + 3), (a + 1, a + 4, a + 3))]
    return at, np.array(uv), np.array(tris)


def drift(kind: str, shape: str, scan: list[dict], rng) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    count, half_x, half_z, deep = DRIFTS[shape]
    _, corner, (least, most) = KINDS[kind]
    at, uv, tris, n = [], [], [], 0
    for k in range(count):
        p, t, f = leaf(scan[int(rng.integers(len(scan)))], corner, rng.uniform(least, most), rng)
        turn, lean = rng.uniform(0, 2 * math.pi), rng.uniform(-0.12, 0.12)
        p[:, 1] += p[:, 2] * lean
        c, s = math.cos(turn), math.sin(turn)
        p = np.column_stack([p[:, 0] * c - p[:, 2] * s, p[:, 1], p[:, 0] * s + p[:, 2] * c])
        r = np.clip(rng.normal(0, 0.45, 2), -1, 1)                       # (thick in the middle, thin at the rim)
        p[:, 0] += r[0] * half_x
        p[:, 2] += r[1] * half_z
        p[:, 1] += OVER_M - min(0.0, p[:, 1].min()) + LAYER_M * (k % deep) * (1 - math.hypot(*r) / 1.5)
        at.append(p)
        uv.append(t)
        tris.append(f + n)
        n += len(p)
    return np.concatenate(at), np.concatenate(uv), np.concatenate(tris)


def pictures(scans: Path) -> tuple[np.ndarray, np.ndarray, dict]:
    """The four scans in one picture: color with the leaf in its alpha, relief, and each kind's leaves."""
    import cv2
    color, relief, found = np.zeros((SIDE, SIDE, 4), np.uint8), np.full((SIDE, SIDE, 3), (255, 128, 128), np.uint8), {}
    for kind, (name, (x, z), _) in KINDS.items():
        read = lambda what, how=cv2.IMREAD_COLOR: cv2.imread(str(scans / name / f"{name}_1K-PNG_{what}.png"), how)  # noqa: B023, E731
        rgb, alpha, bump = read("Color"), read("Opacity", cv2.IMREAD_GRAYSCALE), read("NormalGL")
        h, w = alpha.shape
        # The color runs on over the leaf's edge, so that a small copy of the picture has no dark rim.
        solid = (alpha > 200).astype(np.uint8)
        _, near = cv2.distanceTransformWithLabels(1 - solid, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        first = np.zeros(near.max() + 1, np.int64)
        first[near[solid > 0]] = np.flatnonzero(solid)
        color[z : z + h, x : x + w, :3] = rgb.reshape(-1, 3)[first[near]]
        color[z : z + h, x : x + w, 3] = alpha
        relief[z : z + h, x : x + w] = bump
        found[kind] = leaves_in(alpha)
    return color, relief, found


def glb(meshes: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]) -> bytes:
    data, views, accessors = b"", [], []
    doc = {"asset": {"version": "2.0", "generator": "kerbside leaves", "copyright": "Leaves: ambientCG, CC0 1.0"}, "scene": 0, "nodes": [], "meshes": [],
           "materials": [{"name": "M_Leaves", "alphaMode": "MASK", "doubleSided": True}]}

    def put(a: np.ndarray, kind: str, part: int, **more) -> int:
        nonlocal data
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": a.nbytes, "target": part})
        data += a.tobytes() + b"\0" * (-a.nbytes % 4)
        accessors.append({"bufferView": len(views) - 1, "componentType": {"f": 5126, "u": 5123}[a.dtype.kind], "count": len(a), "type": kind, **more})
        return len(accessors) - 1

    for name, (at, uv, tris) in meshes.items():
        normal = np.zeros_like(at)
        for a, b, c in tris:
            normal[[a, b, c]] += np.cross(at[b] - at[a], at[c] - at[a])
        normal[normal[:, 1] < 0] *= -1
        normal /= np.linalg.norm(normal, axis=1, keepdims=True)
        p = at.astype("<f4")
        doc["meshes"].append({"name": name, "primitives": [{"material": 0, "attributes": {
            "POSITION": put(p, "VEC3", 34962, min=p.min(0).tolist(), max=p.max(0).tolist()), "NORMAL": put(normal.astype("<f4"), "VEC3", 34962),
            "TEXCOORD_0": put(uv.astype("<f4"), "VEC2", 34962)}, "indices": put(tris.astype("<u2").reshape(-1), "SCALAR", 34963)}]})
        doc["nodes"].append({"name": name, "mesh": len(doc["nodes"])})
    doc.update(scenes=[{"nodes": list(range(len(doc["nodes"])))}], bufferViews=views, accessors=accessors, buffers=[{"byteLength": len(data)}])
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    return struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data


def main(argv: list[str]) -> None:
    import cv2
    scans, out = Path(argv[0]), Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2] / "unreal/assets/leaves"
    out.mkdir(parents=True, exist_ok=True)
    color, relief, found = pictures(scans)
    rng = np.random.default_rng(20270102)
    meshes = {f"SM_Leaves_{kind}_{shape}": drift(kind, shape, found[kind], rng) for kind in KINDS for shape in DRIFTS}
    (out / "leaves.glb").write_bytes(glb(meshes))
    cv2.imwrite(str(out / "leaves_color.png"), color, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    cv2.imwrite(str(out / "leaves_normal.jpg"), relief, [cv2.IMWRITE_JPEG_QUALITY, 90])
    for kind, leaves in found.items():
        print(kind, len(leaves), "leaves")
    for name, (_, _, tris) in meshes.items():
        print(name, len(tris), "triangles")


if __name__ == "__main__":
    main(sys.argv[1:])
