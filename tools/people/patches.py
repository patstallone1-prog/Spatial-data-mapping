"""The patches of a baked picture laid out again, like beside like, with no ground between them.

``python patches.py <folder of bodies> <out folder> [name ...]``, after wear_human.py and before people_setup.py;
``python patches.py --player <ready> <low> <out folder>`` for the player's own, after player_wear.py and before player_setup.py.

A body's own clothes (and everybody's shoes) are baked into one picture of a thousand and more small patches
(slim_human.py), which lay as they fell: the trousers' beside the top's, on black. Near by that is not seen. Further
off a picture is drawn from its smaller copies, and a body from its coarser cuts, and both reach over the edge of a
patch: black lines along every seam, grey flecks in a red top, red ones in the trousers (the owner, 2 January 2027:
"dark streaks on clothing"; docs/232-body.md). Here the patches are sorted by their colour and laid close, and what
is left between them takes the colour, the folds and the shade of the nearest: reaching over an edge meets the same cloth.
Bodies that share a picture (``_2``, ``_3``, ``_4``) are moved together. Nothing is baked anew and no point moves.
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

#: Room round each patch (texels), how unlike two cloths are (of 255, each way of the colour) to lie apart, and the material.
PAD, UNLIKE, MATERIAL = 3, 26, "human_cloth"
#: A patch in full shade lay under another (a belt, a pocket): a coarser cut lays it bare, so it is no darker than this (of 255).
LEAST_SHADE = 165
#: And none anywhere than this: the game adds its own shade to what is baked, and the two together were black lines at every pocket.
DARKEST = 120


def read(path) -> tuple[dict, bytes]:
    b = Path(path).read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b[28 + n:]


def write(path, j: dict, blob: bytes) -> None:
    s = json.dumps(j, separators=(",", ":")).encode()
    s += b" " * (-len(s) % 4)
    blob += b"\0" * (-len(blob) % 4)
    Path(path).write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(s) + len(blob)) + struct.pack("<I4s", len(s), b"JSON") + s + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


def numbers(j: dict, blob: bytes, k: int) -> np.ndarray:
    a = j["accessors"][k]
    v = j["bufferViews"][a["bufferView"]]
    kind = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]]
    wide = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    at, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", 0)
    size = np.dtype(kind).itemsize * wide
    if step and step != size:
        rows = np.frombuffer(blob, "u1", step * (a["count"] - 1) + size, at)
        return np.stack([np.frombuffer(rows[i * step:i * step + size].tobytes(), kind) for i in range(a["count"])])
    return np.frombuffer(blob, kind, a["count"] * wide, at).reshape(-1, wide)


def covered(tris: np.ndarray, size: int) -> np.ndarray:
    """Which texels any of these triangles (n, 3, 2: places on the picture, 0..1) touches, by a grid finer than they are."""
    out = np.zeros((size, size), bool)
    p = tris * size
    low, high = np.floor(p.min(1)).astype(int), np.ceil(p.max(1)).astype(int)
    for (a, b, c), lo, hi in zip(p, low, high):
        x0, y0, x1, y1 = max(0, lo[0]), max(0, lo[1]), min(size, hi[0] + 1), min(size, hi[1] + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        x, y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        inside = np.ones(x.shape, bool)
        for s, t in ((a, b), (b, c), (c, a)):
            edge = ((t[0] - s[0]) * (y - s[1]) - (t[1] - s[1]) * (x - s[0])) * np.sign(area)
            inside &= edge >= -.72 * max(1e-9, np.hypot(*(t - s)))      # (touched, not only its middle)
        out[y0:y1, x0:x1] |= inside
    return out


def filled(picture: np.ndarray, cover: np.ndarray) -> np.ndarray:
    """The picture with everything no triangle touches in the colour of the nearest texel one does."""
    if cover.all() or not cover.any():
        return picture
    y, x = ndimage.distance_transform_edt(~cover, return_distances=False, return_indices=True)
    return picture[y, x]


def missed(colour: np.ndarray, patch: np.ndarray, mean: np.ndarray) -> np.ndarray:
    """Texels of a patch the baking never reached: black in a cloth that is not."""
    lit = np.r_[False, mean.max(1) > 34]
    return lit[patch] & (colour.max(2) < np.r_[0., mean.max(1)][patch] * .3)


def likes(colours: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """Which cloth each patch is of: the biggest first, and with it all that are like it."""
    kind = np.full(len(colours), -1)
    k = 0
    for i in np.argsort(-weights):
        if kind[i] < 0:
            kind[(kind < 0) & (np.abs(colours - colours[i]).max(1) < UNLIKE)] = k
            k += 1
    return kind


def laid(wide: np.ndarray, high: np.ndarray, kind: np.ndarray, size: int) -> tuple[np.ndarray, float]:
    """Where each patch goes (its corner, texels) and how much smaller all of them are: one cloth after another."""
    order = np.lexsort((-high, kind))

    def at(scale: float):
        w, h = np.ceil(wide * scale).astype(int) + 2 * PAD, np.ceil(high * scale).astype(int) + 2 * PAD
        if w.max() > size:
            return None
        to, sky = np.zeros((len(w), 2)), np.zeros(size, int)
        for i in order:            # (the lowest place there is for it, one cloth after another)
            over = ndimage.maximum_filter1d(sky, w[i], origin=-(w[i] // 2), mode="constant", cval=size)[:size - w[i] + 1]
            x = int(over.argmin())
            y = over[x]
            if y + h[i] > size:
                return None
            to[i], sky[x:x + w[i]] = (x + PAD, y + PAD), y + h[i]
        return to

    low, high_ = .2, 1.
    if at(1.) is not None:
        return at(1.), 1.
    for _ in range(14):
        mid = (low + high_) / 2
        low, high_ = (mid, high_) if at(mid) is not None else (low, mid)
    return at(low), low


def sampled(picture: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    return np.stack([ndimage.map_coordinates(picture[..., c].astype(np.float32), [y, x], order=1, mode="nearest") for c in range(picture.shape[2])], -1)


def again(uvs: list[np.ndarray], tris: list[np.ndarray], colour: np.ndarray, others: list[np.ndarray]):
    """(new places for each of ``uvs``, the colour picture and the others laid out again, how much smaller)."""
    size = colour.shape[0]
    cover = np.zeros((size, size), bool)
    for uv, tri in zip(uvs, tris):
        cover |= covered(uv[tri], size)
    patch, n = ndimage.label(cover, np.ones((3, 3)))
    boxes = ndimage.find_objects(patch)
    low = np.array([[b[1].start, b[0].start] for b in boxes], float)
    span = np.array([[b[1].stop - b[1].start, b[0].stop - b[0].start] for b in boxes], float)
    of = np.arange(1, n + 1)
    mean = np.stack([ndimage.median(colour[..., c], patch, of) for c in range(3)], -1)
    kind = likes(mean, ndimage.sum(cover, patch, of))
    if len(others) > 1:            # (and of one cloth, what lies in full shade by itself: under a pocket, inside a hem)
        shade = np.asarray(Image.fromarray(others[1][..., 0]).resize((size, size), Image.BILINEAR))
        kind = kind * 2 + (ndimage.median(shade, patch, of) < 90)
        dark = np.r_[False, ndimage.median(shade, patch, of) < 90][patch]
        lifted = others[1].copy()
        lifted[..., 0] = np.round(DARKEST + lifted[..., 0] * (1 - DARKEST / 255))
        small = np.asarray(Image.fromarray(dark).resize(others[1].shape[1::-1], Image.NEAREST))
        lifted[..., 0] = np.where(small, np.maximum(lifted[..., 0], LEAST_SHADE), lifted[..., 0])
        others = [others[0], lifted, *others[2:]]
    to, scale = laid(span[:, 0], span[:, 1], kind, size)
    bad = missed(colour, patch, mean)

    # Each texel of the new picture: which patch has it (or the nearest), and where it was.
    own = np.zeros((size, size), int)
    for i in range(n):
        x0, y0 = to[i].astype(int)
        w, h = np.ceil(span[i] * scale).astype(int)
        gx, gy = np.meshgrid(np.arange(w), np.arange(h))
        ox = np.clip(((gx + .5) / scale + low[i, 0]).astype(int), 0, size - 1)
        oy = np.clip(((gy + .5) / scale + low[i, 1]).astype(int), 0, size - 1)
        hit = patch[oy, ox] == i + 1
        own[y0:y0 + h, x0:x0 + w][hit] = i + 1
    y, x = ndimage.distance_transform_edt(own == 0, return_distances=False, return_indices=True)
    which = own[y, x] - 1
    was = np.stack([(x + .5 - to[which, 0]) / scale + low[which, 0], (y + .5 - to[which, 1]) / scale + low[which, 1]], -1) / size
    out = []
    for p in [colour, *others]:
        s = p.shape[0]
        mask = cover if s == size else np.asarray(Image.fromarray(cover).resize((s, s), Image.NEAREST))
        hole = bad if s == size else np.asarray(Image.fromarray(bad).resize((s, s), Image.NEAREST))
        small = was if s == size else np.stack([np.asarray(Image.fromarray(was[..., c].astype(np.float32)).resize((s, s), Image.NEAREST)) for c in range(2)], -1)
        out.append(np.clip(sampled(filled(p, mask & ~hole), small[..., 0] * s - .5, small[..., 1] * s - .5) + .5, 0, 255).astype(np.uint8))

    moved = []
    for uv, tri in zip(uvs, tris):
        mid = np.clip((uv[tri].mean(1) * size).astype(int), 0, size - 1)
        mine = patch[mid[:, 1], mid[:, 0]]
        of_point = np.zeros(len(uv), int)
        of_point[tri.ravel()] = np.repeat(mine, 3)
        i = np.maximum(of_point, 1) - 1
        new = ((uv * size - low[i]) * scale + to[i]) / size
        new[of_point == 0] = uv[of_point == 0]
        moved.append(new)
    return moved, out[0], out[1:], scale


def pictures_of(j: dict, material: str) -> list[int]:
    """A material's pictures: colour, relief and shade."""
    mat = next((m for m in j["materials"] if m["name"] == material), None)
    if not mat or "baseColorTexture" not in mat["pbrMetallicRoughness"]:
        return []
    slots = [mat["pbrMetallicRoughness"]["baseColorTexture"]] + [mat[k] for k in ("normalTexture", "occlusionTexture") if k in mat]
    return [j["textures"][t["index"]]["source"] for t in slots]


def shares(names: list[str]) -> dict[str, list[str]]:
    """Who wears whose pictures: ``female_01_3`` those of ``female_01_2``; ``female_01`` its own."""
    out: dict[str, list[str]] = {}
    for name in sorted(names):
        tail = name.rsplit("_", 1)[1]
        out.setdefault(name[:-1] + "2" if len(tail) == 1 and tail in "345" else name, []).append(name)
    return out


def main(folder: str, out: str, only: list[str]) -> None:
    source, to = Path(folder), Path(out)
    to.mkdir(parents=True, exist_ok=True)
    for first, all_ in shares([p.stem for p in source.glob("*.glb")]).items():
        if only and first not in only:
            continue
        files = {n: read(source / f"{n}.glb") for n in all_}
        j, blob = files[first]
        images = pictures_of(j, MATERIAL)
        if not images:
            print(first, "has no picture of its clothes")
            continue

        def picture(k: int) -> np.ndarray:
            v = j["bufferViews"][j["images"][k]["bufferView"]]
            at = v.get("byteOffset", 0)
            return np.asarray(Image.open(io.BytesIO(blob[at:at + v["byteLength"]])).convert("RGB"))
        parts = [(n, p) for n in all_ for m in files[n][0]["meshes"] for p in m["primitives"] if files[n][0]["materials"][p["material"]]["name"] == MATERIAL]
        uvs = [numbers(*files[n], p["attributes"]["TEXCOORD_0"]) for n, p in parts]
        tris = [numbers(*files[n], p["indices"]).reshape(-1, 3).astype(int) for n, p in parts]
        pictures = [picture(k) for k in images]
        moved, colour, rest, scale = again([u.astype(float) for u in uvs], tris, pictures[0], pictures[1:])
        new = {k: p for k, p in zip(images, [colour, *rest])}
        # The skin keeps its places (the face has half of them): only its ground is filled.
        skins = [(n, p) for n in all_ for m in files[n][0]["meshes"] for p in m["primitives"] if files[n][0]["materials"][p["material"]]["name"] == "human_skin"]
        for k in pictures_of(j, "human_skin"):
            p = picture(k)
            bare = np.zeros(p.shape[:2], bool)
            for n, q in skins:
                bare |= covered(numbers(*files[n], q["attributes"]["TEXCOORD_0"])[numbers(*files[n], q["indices"]).reshape(-1, 3).astype(int)].astype(float), p.shape[0])
            new[k] = filled(p, bare)
        for n in all_:
            jn, bn = files[n]
            body = bytearray(bn)
            for (who, p), uv in zip(parts, moved):
                if who != n:
                    continue
                a = jn["accessors"][p["attributes"]["TEXCOORD_0"]]
                v = jn["bufferViews"][a["bufferView"]]
                if v.get("byteStride", 8) != 8:
                    raise SystemExit(f"{n}: its places are among other numbers")
                at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
                body[at:at + 8 * len(uv)] = uv.astype("<f4").tobytes()
                for key, of in (("min", uv.min(0)), ("max", uv.max(0))):
                    if key in a:
                        a[key] = [float(q) for q in of]
            if n == first:                # (the pictures, written at the end of it; what was there is left out)
                keep, views = bytearray(), []
                mine = {jn["images"][k]["bufferView"]: k for k in new}
                for i, v in enumerate(jn["bufferViews"]):
                    if i in mine:
                        f = io.BytesIO()
                        Image.fromarray(new[mine[i]]).save(f, "PNG", optimize=True)
                        data = f.getvalue()
                    else:
                        data = bytes(body[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
                    keep += b"\0" * (-len(keep) % 4)
                    views.append({**v, "byteOffset": len(keep), "byteLength": len(data)})
                    keep += data
                jn["bufferViews"], body = views, keep
            jn["buffers"][0]["byteLength"] = len(body) + (-len(body) % 4)
            write(to / f"{n}.glb", jn, bytes(body))
        print(f"{first}: {len(all_)} bodies, patches at {100 * scale:.0f} %", flush=True)


def pieces(ready: str, low: str, out: str) -> None:
    """The player's own clothes (player_wear.py): a picture a garment, so it is only the ground of each that is filled, in its
    colour, its relief and its shade and dye. Transparency stays as it is. Written to ``out``, by the same names."""
    to = Path(out)
    to.mkdir(parents=True, exist_ok=True)
    for p in sorted(Path(ready).glob("*male__*.glb")):
        sex, piece = p.stem.split("__")
        files = [f for end in ("c", "n", "life") if (f := Path(low) / f"{sex}-{piece}.{end}.png").exists()]
        j, blob = read(p)
        worn = [q for m in j["meshes"] for q in m["primitives"] if j["materials"][q["material"]]["name"] == "human_piece"]
        if not worn or not files:
            continue
        for f in files:
            i = Image.open(f)
            a = np.asarray(i)
            cover = np.zeros(a.shape[:2], bool)
            for q in worn:
                cover |= covered(numbers(j, blob, q["attributes"]["TEXCOORD_0"])[numbers(j, blob, q["indices"]).reshape(-1, 3).astype(int)].astype(float), a.shape[0])
            Image.fromarray(filled(a, cover), i.mode).save(to / f.name, "PNG", optimize=True)
        print(f"{p.stem}: {len(files)} pictures, {100 * (1 - cover.mean()):.0f} % of them was ground", flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "--player":
        pieces(*sys.argv[2:5])
        sys.exit()
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
