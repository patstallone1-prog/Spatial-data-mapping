"""A garment off one person's back put on another's, and the person under it (docs/173).

    garment_fit.py fit <garments folder> <people folder> <out folder> <person> [...]
    garment_fit.py strip <stage folder> <person> [...]

Everybody's skin is one mesh in different shapes, point for point. So a garment (garment_bake.py ``worn``)
goes from its first wearer to another by going where the skin near it goes, and is let out where it would
then cut in. It is written on the other person's own joints (wear_human.py), so that it moves with them:
``<out>/<person>/<person>__<piece>.glb``.

``strip`` makes ``<stage>/raw/<person>_b.glb``: the person with no clothes, for slim_human.py to cut down as it
does the rest (KERBSIDE_HUMANOIT=<stage>); ``fit`` puts that body, too, on their joints, as ``<person>__body.glb``.

What it reads and writes is made from Epic's character data (docs/168 "Terms"): never in the repository.
"""
from __future__ import annotations

import json
import os
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).parent))
import wear_human as W  # noqa: E402

HUMANOIT = Path(os.environ.get("KERBSIDE_WHOLE", "/Volumes/HP P700 1/Kerbside/humanoit-1223"))
SPECS = json.loads((Path(__file__).parent / "garments.json").read_text())["pieces"]
SKIN = "Character surface"
#: Not clothes: what stays on a person who is undressed (material names, the first of each mesh).
KEPT = {SKIN, "Fitted cards", "Cornea and iris", "Eyebrows", "Lashes", "Enamel and gums"}
#: How clear of the skin cloth hangs at least (metres), and shoes, whose inside is their own.
CLEAR, CLEAR_SHOES = 0.007, 0.002
#: And a top over whatever is worn below it: trousers came through a shirt at the waist (24 December).
CLEAR_OVER, OVER_MOST = 0.006, 0.03
#: Whose copy of a shop's piece brings its pictures into Unreal: the others wear the same (goods_setup.py).
FIRST = "female_01"


def write_glb(path: Path, j: dict, blob: bytes) -> None:
    text = json.dumps(j, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob += b"\0" * (-len(blob) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(blob), len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + blob)


def skin_of(person: str) -> tuple[np.ndarray, np.ndarray]:
    """The person's whole skin: its points and which way each faces."""
    g = W.Glb(HUMANOIT / f"raw/{person}.glb")
    p = next(m["primitives"][0] for m in g.j["meshes"] if g.j["materials"][m["primitives"][0]["material"]]["name"] == SKIN)
    return g.read(p["attributes"]["POSITION"]).astype(float), g.read(p["attributes"]["NORMAL"]).astype(float)


def carried(points: np.ndarray, was: np.ndarray, now: np.ndarray, near: int = 48) -> np.ndarray:
    """``points`` moved as the skin about them moved: the further off it hangs, the more of the body it follows."""
    d, i = cKDTree(was).query(points, k=near)
    reach = np.maximum(0.02, d[:, :1] * 1.3)
    w = np.exp(-((d / reach) ** 2)) + 1e-9
    w /= w.sum(1, keepdims=True)
    return points + ((now - was)[i] * w[:, :, None]).sum(1)


def let_out(points: np.ndarray, tris: np.ndarray, skin: np.ndarray, faces: np.ndarray, clear: float) -> np.ndarray:
    """Out of the skin by at least ``clear`` wherever it is close to it."""
    tree, out = cKDTree(skin), points.copy()
    keys, one = np.unique(np.round(points, 5), axis=0, return_inverse=True)   # (a seam's two edges move as one)
    one = one.ravel()
    # (Looked at all over each triangle: a coarse one whose corners are clear can still cut across a belly.)
    spots = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3] * 3, [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]])
    corners = one[tris]
    for _ in range(10):
        at = np.einsum("sk,tkc->tsc", spots, out[tris]).reshape(-1, 3)
        d, i = tree.query(at, k=4)
        away = np.einsum("nki,nki->nk", at[:, None] - skin[i], faces[i]).mean(1)
        push = np.where(d[:, 0] < 0.08, np.clip(clear - away, 0, 0.05), 0)[:, None] * faces[i].mean(1)
        most = push.reshape(len(tris), len(spots), 3)
        far = np.linalg.norm(most, axis=2)
        if far.max() < 0.0005:
            break
        most = np.take_along_axis(most, far.argmax(1)[:, None, None], 1)[:, 0]
        whole, size = np.zeros((len(keys), 3)), np.zeros(len(keys))
        for c in range(3):                                  # (each corner takes the most any of its triangles asks)
            order = np.argsort(far.max(1), kind="stable")
            whole[corners[order, c]] = np.where((far.max(1)[order] > size[corners[order, c]])[:, None], most[order], whole[corners[order, c]])
            np.maximum.at(size, corners[:, c], far.max(1))
        out += whole[one] * 0.8
    return out


def outside_of(points: np.ndarray, normals: np.ndarray, tris: np.ndarray, skin: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The outer face of a garment on somebody, looked at all over each triangle: its points and which way each faces."""
    spots = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3] * 3, [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]])
    at, way = (np.einsum("sk,tkc->tsc", spots, v[tris]).reshape(-1, 3) for v in (points, normals))
    way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-9
    _, i = cKDTree(skin).query(at)
    # (The inside of a waistband faces the skin, and its rim faces up: neither says which way is out.)
    out = (np.einsum("nk,nk->n", way, faces[i]) > 0.2) & (np.abs(way[:, 1]) < 0.6)
    return at[out], way[out]


def on_their_joints(piece: Path, points: np.ndarray, body: W.Glb, out: Path) -> None:
    """The garment's file with ``points`` for its own, hung on the joints of ``body`` (a slim person)."""
    g = W.Glb(piece)
    prim = g.j["meshes"][0]["primitives"][0]
    a = prim["attributes"]
    theirs = {W.bare(body.j["nodes"][i]["name"]): k for k, i in enumerate(body.j["skins"][0]["joints"])}
    to = np.array([theirs[W.bare(g.j["nodes"][i]["name"])] for i in g.j["skins"][0]["joints"]])
    w = g.read(a["WEIGHTS_0"]).astype("<f4")
    at = to[g.read(a["JOINTS_0"]).astype(int)].astype("<u2")
    at[w == 0] = 0
    blob, views, accessors = bytearray(), [], []

    def put(data: bytes) -> int:
        blob.extend(b"\0" * (-len(blob) % 4))
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        blob.extend(data)
        return len(views) - 1

    def listed(v: np.ndarray, kind: str, component: int, bounds: bool = False) -> int:
        accessors.append({"bufferView": put(np.ascontiguousarray(v).tobytes()), "componentType": component, "count": len(v), "type": kind,
                          **({"min": v.min(0).tolist(), "max": v.max(0).tolist()} if bounds else {})})
        return len(accessors) - 1
    into = {"POSITION": listed(points.astype("<f4"), "VEC3", 5126, True), "NORMAL": listed(g.read(a["NORMAL"]).astype("<f4"), "VEC3", 5126),
            "TEXCOORD_0": listed(g.read(a["TEXCOORD_0"]).astype("<f4"), "VEC2", 5126), "JOINTS_0": listed(at, "VEC4", 5123), "WEIGHTS_0": listed(w, "VEC4", 5126)}
    ids = listed(g.read(prim["indices"])[:, 0].astype("<u4"), "SCALAR", 5125)
    skin = body.j["skins"][0]
    back = listed(body.read(skin["inverseBindMatrices"]).astype("<f4"), "MAT4", 5126)
    nodes = [{k: v for k, v in n.items() if k not in ("mesh", "skin", "weights")} for n in body.j["nodes"]]
    holder = next(i for i, n in enumerate(body.j["nodes"]) if "mesh" in n)
    nodes[holder].update(mesh=0, skin=0)
    images = [{"name": im["name"], "mimeType": im["mimeType"], "bufferView": put(g.view(im["bufferView"]))} for im in g.j["images"]]
    write_glb(out, {"asset": {"version": "2.0", "generator": "Kerbside garment_fit.py"}, "scene": 0, "scenes": body.j["scenes"], "nodes": nodes,
                    "skins": [{"joints": skin["joints"], "inverseBindMatrices": back}], "meshes": [{"name": "garment", "primitives": [{"attributes": into, "indices": ids, "material": 0}]}],
                    "materials": [g.j["materials"][prim["material"]]], "textures": g.j["textures"], "samplers": g.j.get("samplers", [{}]), "images": images,
                    "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob) + (-len(blob) % 4)}]}, bytes(blob))


def fit(garments: Path, people: Path, out: Path, person: str, stage: Path | None = None) -> dict:
    """Every piece on ``person``. ``people``: the crowd's outfits (build/unreal-crowd), whose joints everyone moves by."""
    slim = W.Glb(HUMANOIT / f"slim/{person}.glb")
    now, faces = skin_of(person)
    told: dict[str, dict] = {}
    own = {p.stem.split("__")[0]: {"from": person, "place": next(k for k in ("shoes", "bottom", "top") if k in p.stem), "file": p} for p in sorted((garments / "worn").glob(f"own_*__{person}.glb"))}
    below: list[tuple[np.ndarray, np.ndarray]] = []
    # (What is worn below first, for the tops to go over.)
    for piece, spec in sorted({**SPECS, **own}.items(), key=lambda e: e[1]["place"] == "top"):
        file = spec.get("file", garments / f"worn/{piece}.glb")
        g = W.Glb(file)
        prim = g.j["meshes"][0]["primitives"][0]
        p = g.read(prim["attributes"]["POSITION"]).astype(float)
        tris = g.read(prim["indices"])[:, 0].reshape(-1, 3).astype(int)
        was, _ = skin_of(spec["from"])
        q = carried(p, was, now)
        r = let_out(q, tris, now, faces, CLEAR_SHOES if spec["place"] == "shoes" else CLEAR)
        if spec["place"] == "bottom":
            below.append(outside_of(r, g.read(prim["attributes"]["NORMAL"]).astype(float), tris, now, faces))
        elif spec["place"] == "top":
            over = r
            for other, way in below:
                over = let_out(over, tris, other, way, CLEAR_OVER)
            # (No further than it takes over a waistband: a flared skirt is not to blow the shirt up.)
            by = over - r
            r = r + by * np.minimum(1, OVER_MOST / (np.linalg.norm(by, axis=1, keepdims=True) + 1e-9))
        mid = out / person / f"{person}__{piece}.fit.glb"
        on_their_joints(file, r, slim, mid)
        made = W.wear(people / f"{person}.glb", mid, out / person / f"{person}__{piece}.glb", "easy", 2 if person == FIRST or piece in own else 3)
        mid.unlink()
        told[piece] = {"moved_cm": round(float(np.linalg.norm(q - p, axis=1).max()) * 100, 1), "let_out_cm": round(float(np.linalg.norm(r - q, axis=1).max()) * 100, 1), "triangles": made["triangles"]}
    if stage and (stage / f"slim/{person}_b.glb").is_file():
        told["body"] = {"triangles": W.wear(people / f"{person}.glb", stage / f"slim/{person}_b.glb", out / person / f"{person}__body.glb", "easy", 2)["triangles"]}
    return told


def strip(stage: Path, person: str) -> None:
    g = W.Glb(HUMANOIT / f"raw/{person}.glb")
    j = g.j
    for n in j["nodes"]:
        if "mesh" in n and j["materials"][j["meshes"][n["mesh"]]["primitives"][0]["material"]]["name"] not in KEPT:
            n.pop("mesh"), n.pop("skin", None), n.pop("weights", None)
    write_glb(stage / f"raw/{person}_b.glb", j, bytes(g.bin))
    hair = stage / f"raw/{person}_b-hair-near.glb"
    if not hair.exists():
        hair.symlink_to(HUMANOIT / f"raw/{person}-hair-near.glb")


if __name__ == "__main__":
    what, *rest = sys.argv[1:]
    if what == "strip":
        for who in rest[1:]:
            strip(Path(rest[0]), who)
    else:
        stage = os.environ.get("KERBSIDE_STAGE")
        for who in rest[3:]:
            print(who, json.dumps(fit(*map(Path, rest[:3]), who, Path(stage) if stage else None)), flush=True)
