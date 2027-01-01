"""A window that stands in the photograph and not in the finished map, cut into the walls as they stand (docs/177).

For each window: what must go out of the wall (boxes and counts for cut_openings.py) and what comes in instead: the window
beside it on the same storey, copied along the wall with its glass, frame, reveal, trim and curtain, and what is left of a wall
panel that was larger than the opening. Nothing else of the house is touched, and a window without such a neighbour is left out.

    python3 window_openings.py --windows windows.json --tile <tile.glb>... --rooms <rooms.glb> --base <manifest.json> \\
        --square=-4:-3 --name windows1 --out <folder>

windows.json: {house: {"base": y, "windows": [{edge, u, v, w, h, a, u_dir, n}], "kept": [the same of the windows that stand]}}, metres,
u along the wall from a, v over base, n square to the wall. Writes openings.json, in-<name> (outdoors) and, if anything goes there,
in-<name>rooms (rooms_only).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lowered_ceilings  # noqa: E402

#: How deep a wall is looked through, outside to inside; and how far round its glass a window's own parts reach.
DEPTH_M, ROUND_M = (-0.3, 0.45), 0.13
#: Panels overlap by a centimetre or two: less than this over the opening's edge is no crossing (the frame covers it).
EDGE_M, FLAT_M, THIN_M = 0.03, 0.006, 0.004
KINDS = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


class Models:
    """The models of some files near a place: per triangle its corners with every attribute they carry."""

    def __init__(self, paths, rooms: bool):
        self.parts, self.rooms = [], rooms
        for path in paths:
            data = Path(path).read_bytes()
            size = struct.unpack("<I", data[12:16])[0]
            self.parts.append((json.loads(data[20:20 + size]), data, 28 + size))

    def read(self, j, data, start, i):
        a = j["accessors"][i]
        view, kind, n = j["bufferViews"][a["bufferView"]], np.dtype(KINDS[a["componentType"]]), WIDE[a["type"]]
        step, at = view.get("byteStride") or kind.itemsize * n, start + view.get("byteOffset", 0) + a.get("byteOffset", 0)
        got = np.ndarray((a["count"], n), kind, data, at, (step, kind.itemsize))
        return got / np.iinfo(kind).max if a.get("normalized") else got

    def near(self, low, high):
        """[{surface, key, node, material, file, attributes: {name: (faces, 3, n)}}] whose box meets that one."""
        for file, (j, data, start) in enumerate(self.parts):
            for node in j["nodes"]:
                if "mesh" not in node:
                    continue
                for p in j["meshes"][node["mesh"]]["primitives"]:
                    a = j["accessors"][p["attributes"]["POSITION"]]
                    if any(a["min"][k] > high[k] or a["max"][k] < low[k] for k in range(3)):
                        continue
                    index = self.read(j, data, start, p["indices"]).ravel().astype(int)
                    corners = {k: self.read(j, data, start, v)[index].astype(float).reshape(len(index) // 3, 3, -1) for k, v in p["attributes"].items()}
                    t = corners["POSITION"]
                    k = ((t.min(1) <= high) & (t.max(1) >= low)).all(1)
                    if k.any():
                        extras = node.get("extras") or {}
                        yield {"surface": extras.get("surface", node.get("name", "")), "node": node, "material": p.get("material"), "file": file, "rooms": self.rooms, "corners": {q: v[k] for q, v in corners.items()}}


class Wall:
    """Places of one wall: u along it, v up, d square to it (inwards)."""

    def __init__(self, w: dict, base: float):
        self.a, self.u, self.n, self.base = np.array(w["a"], float), np.array(w["u_dir"], float), np.array(w["n"], float), base

    def flat(self, p):
        q = np.asarray(p)[..., [0, 2]] - self.a
        return np.stack([q @ self.u, np.asarray(p)[..., 1] - self.base, q @ self.n], -1)

    def place(self, f):
        q = self.a + f[..., 0, None] * self.u + f[..., 2, None] * self.n
        return np.stack([q[..., 0], f[..., 1] + self.base, q[..., 1]], -1)


def clip(poly: np.ndarray, axis: int, at: float, side: int) -> tuple[np.ndarray, np.ndarray]:
    """A convex polygon (rows: u, v, d, then what its corners carry) parted at a line: (beyond it, on this side). side 1: beyond is above."""
    out, back, s = [], [], (poly[:, axis] - at) * side
    for i in range(len(poly)):
        k = (i + 1) % len(poly)
        (out if s[i] >= 0 else back).append(poly[i])
        if s[i] * s[k] < 0:
            cut = poly[i] + (poly[k] - poly[i]) * (s[i] / (s[i] - s[k]))
            out.append(cut)
            back.append(cut)
    return np.array(out), np.array(back)


def round_hole(tri: np.ndarray, hole) -> list[np.ndarray]:
    """What is left of a triangle beside the hole (u0, u1, v0, v1), as triangles; all its corners carry goes along the old face."""
    left, rest = [], tri
    for axis, at, side in ((0, hole[0], -1), (0, hole[1], 1), (1, hole[2], -1), (1, hole[3], 1)):
        if len(rest) < 3:
            break
        out, rest = clip(rest, axis, at, side)
        if len(out) >= 3:
            left.append(out)
    fans = [np.array([p[0], p[i], p[i + 1]]) for p in left for i in range(1, len(p) - 1)]
    return [f for f in fans if abs((f[1, 0] - f[0, 0]) * (f[2, 1] - f[0, 1]) - (f[1, 1] - f[0, 1]) * (f[2, 0] - f[0, 0])) > 2e-7]


def crosses(f: np.ndarray, hole) -> bool:
    """Whether a flat triangle covers more of the hole than its edge."""
    rest = f
    for axis, at, side in ((0, hole[0] + EDGE_M, -1), (0, hole[1] - EDGE_M, 1), (1, hole[2] + EDGE_M, -1), (1, hole[3] - EDGE_M, 1)):
        if len(rest) < 3:
            return False
        rest = clip(rest, axis, at, side)[1]
    return len(rest) >= 3


def beside(w: dict, kept: list[dict], wall: Wall, glass: np.ndarray):
    """The window to copy: (its row, its glass's box in u and v). On the same storey, near enough as wide and as high, with glass in the models."""
    best = None
    for k in kept:
        if k["edge"] != w["edge"] or abs(k["v"] - w["v"]) > 0.4 or abs(k["w"] - w["w"]) > 0.12 * w["w"] or abs(k["h"] - w["h"]) > 0.12 * w["h"] or abs(k["u"] - w["u"]) < 0.2:
            continue
        m = (glass[:, :, 0].min(1) > k["u"] - 0.06) & (glass[:, :, 0].max(1) < k["u"] + k["w"] + 0.06) & (glass[:, :, 1].min(1) > k["v"] - 0.6) & (glass[:, :, 1].max(1) < k["v"] + k["h"] + 0.6)
        if m.any() and (best is None or abs(k["u"] - w["u"]) < abs(best[0]["u"] - w["u"])):
            g = glass[m].reshape(-1, 3)
            best = k, (g[:, 0].min(), g[:, 0].max(), g[:, 1].min(), g[:, 1].max())
    return best


def rows_of(part: dict, wall: Wall) -> np.ndarray:
    """(faces, 3, u v d and the rest of what the corners carry)."""
    c = part["corners"]
    return np.concatenate([wall.flat(c["POSITION"]), *(c[k] for k in sorted(c) if k != "POSITION")], 2)


def one(w: dict, base: float, kept: list[dict], models: list[Models]):
    """One window: (what goes out as {(surface, rooms): [boxes, count]}, what comes in as [(part, rows)], how it was), or why not."""
    wall = Wall(w, base)
    ends = np.array([wall.place(np.array([u, v, d])) for u in (-3.0, w["length"] + 3) for v in (w["v"] - 3, w["v"] + w["h"] + 3) for d in (-1.5, 1.5)])
    parts = [dict(p, rows=rows_of(p, wall)) for m in models for p in m.near(ends.min(0), ends.max(0))]
    glass = np.concatenate([np.zeros((0, 3, 3)), *(p["rows"][:, :, :3] for p in parts if p["surface"].startswith("window") and p["surface"] != "window_frame")])
    glass = glass[(abs(glass[:, :, 2]) < 0.5).all(1)]
    got = beside(w, kept, wall, glass)
    if got is None:
        return None, "no window beside it on its storey to copy"
    k, there = got
    du, dv = w["u"] + w["w"] / 2 - k["u"] - k["w"] / 2, w["v"] - k["v"]
    dv = 0.0 if abs(dv) < 0.06 else dv
    hole = (there[0] + du, there[1] + du, there[2] + dv, there[3] + dv)
    if any((glass[:, :, 0].min(1) < hole[1] - 0.05) & (glass[:, :, 0].max(1) > hole[0] + 0.05) & (glass[:, :, 1].min(1) < hole[3] - 0.05) & (glass[:, :, 1].max(1) > hole[2] + 0.05)):
        return None, "a window stands there already"
    out, back, small = {}, [], set()
    for depth in ("panel", "small"):
        for p in parts:
            f = p["rows"][:, :, :3]
            in_wall = (f[:, :, 2] > -0.07).all(1) & (f[:, :, 2] < 0.13).all(1)
            flat = np.ptp(f[:, :, 2], axis=1) < FLAT_M
            if depth == "panel":
                # Wall panels, by how deep they lie: a thin box round those the opening goes through takes whatever lies whole in it.
                hit = np.flatnonzero(in_wall & flat & (f[:, :, 0].min(1) < hole[1]) & (f[:, :, 0].max(1) > hole[0]) & (f[:, :, 1].min(1) < hole[3]) & (f[:, :, 1].max(1) > hole[2]))
                for i in hit:
                    if (np.ptp(f[i][:, 0]) > 0.2 or np.ptp(f[i][:, 1]) > 0.2) and crosses(p["rows"][i], hole):
                        for box in out.setdefault((p["surface"], p["rooms"]), []):
                            if abs(box[4] - f[i][:, 2].mean()) < 0.01:
                                box[:4] = [min(box[0], f[i][:, 0].min()), max(box[1], f[i][:, 0].max()), min(box[2], f[i][:, 1].min()), max(box[3], f[i][:, 1].max())]
                                break
                        else:
                            out[(p["surface"], p["rooms"])].append([f[i][:, 0].min(), f[i][:, 0].max(), f[i][:, 1].min(), f[i][:, 1].max(), f[i][:, 2].mean(), FLAT_M])
            else:
                # Small things on the wall there, a course's blocks: they go, as they went beside the window that is copied.
                m = in_wall & (f[:, :, 0].min(1) > hole[0] - 0.02) & (f[:, :, 0].max(1) < hole[1] + 0.02) & (f[:, :, 1].min(1) > hole[2] - 0.02) & (f[:, :, 1].max(1) < hole[3] + 0.02)
                m &= ~flat | (np.ptp(f[:, :, 0], axis=1) < 0.2) & (np.ptp(f[:, :, 1], axis=1) < 0.2)
                m &= ~np.any([[(abs(f[:, :, 2] - b[4]) < FLAT_M).all(1)] for b in out.get((p["surface"], p["rooms"]), [])] or [[np.zeros(len(f), bool)]], axis=(0, 1))
                if m.any():
                    q = f[m].reshape(-1, 3)
                    small.add(json.dumps(p["node"].get("extras")))
                    out.setdefault((p["surface"], p["rooms"]), []).append([*(v for a in (0, 1) for v in (q[:, a].min(), q[:, a].max())), (q[:, 2].min() + q[:, 2].max()) / 2, np.ptp(q[:, 2]) / 2 + 0.002])
    if not out:
        return None, "no wall there to open"
    gone, layers = [np.zeros(len(p["rows"]), bool) for p in parts], []
    for (surface, rooms), boxes in out.items():
        count = 0
        for n, p in enumerate(parts):
            if (p["surface"], p["rooms"]) != (surface, rooms):
                continue
            f = p["rows"][:, :, :3]
            for b in boxes:
                inside = lambda by: ((f[:, :, 0] > b[0] - by) & (f[:, :, 0] < b[1] + by) & (f[:, :, 1] > b[2] - by) & (f[:, :, 1] < b[3] + by) & (abs(f[:, :, 2] - b[4]) < b[5] + by - THIN_M)).all(1)   # noqa: E731, B023
                if (inside(THIN_M - 0.002) != inside(THIN_M + 0.002)).any():
                    return None, "a face lies on the edge of what goes out"
                gone[n] |= inside(THIN_M)
            count += int(gone[n].sum())
            for i in np.flatnonzero(gone[n]):
                f1 = p["rows"][i]
                if np.ptp(f1[:, 2]) < FLAT_M and (np.ptp(f1[:, 0]) > 0.2 or np.ptp(f1[:, 1]) > 0.2) or not crosses(f1, hole):
                    left = round_hole(f1, hole) if crosses(f1, hole) else [f1]
                    # (A sliver within the overlap of two panels stays away: the frame covers it.)
                    left = [t for t in left if not ((t[:, 0] > hole[0] - EDGE_M) & (t[:, 0] < hole[1] + EDGE_M) & (t[:, 1] > hole[2] - EDGE_M) & (t[:, 1] < hole[3] + EDGE_M)).all()]
                    if left:
                        back.append((p, np.array(left)))
        layers.append({"surface": surface, "rooms": rooms, "count": count, "boxes": [
            {"middle": wall.place(np.array([(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[4]])).round(5).tolist(), "along": wall.u.round(8).tolist(),
             "half": [round((b[1] - b[0]) / 2 + THIN_M, 5), round((b[3] - b[2]) / 2 + THIN_M, 5), round(b[5], 5)]} for b in boxes]})
    new = []
    for p in parts:
        f = p["rows"][:, :, :3]
        m = (f[:, :, 0] > there[0] - ROUND_M).all(1) & (f[:, :, 0] < there[1] + ROUND_M).all(1) & (f[:, :, 1] > there[2] - ROUND_M).all(1) & (f[:, :, 1] < there[3] + ROUND_M).all(1)
        m &= (f[:, :, 2] > DEPTH_M[0]).all(1) & (f[:, :, 2] < DEPTH_M[1]).all(1)
        own = (f[:, :, 0] > there[0] - 0.02).all(1) & (f[:, :, 0] < there[1] + 0.02).all(1) & (f[:, :, 1] > there[2] - 0.02).all(1) & (f[:, :, 1] < there[3] + 0.02).all(1)
        walls = [b[4] for b in out.get((p["surface"], p["rooms"]), []) if b[5] == FLAT_M]
        m &= own | ~np.any([(abs(f[:, :, 2] - d) < FLAT_M).all(1) for d in walls] or [np.zeros(len(f), bool)], axis=0)
        if json.dumps(p["node"].get("extras")) in small or p["rooms"] and not own.any():
            continue
        if p["rooms"]:
            m &= own
        if m.any():
            new.append((p, p["rows"][m] + np.array([du, dv] + [0.0] * (p["rows"].shape[2] - 2))))
    return {"wall": wall, "hole": hole, "there": there, "shift": (du, dv), "parts": parts, "gone": gone, "layers": layers, "back": back, "new": new, "small": small}, None


def looks(rows: list[np.ndarray], box, step: float = 0.04) -> list[tuple]:
    """What a look square through the wall meets, at every STEP of a window: the depths, outside to inside, to the centimetre."""
    t = np.concatenate(rows)[:, :, :3] if rows else np.zeros((0, 3, 3))
    t = t[(t[:, :, 2] > DEPTH_M[0]).all(1) & (t[:, :, 2] < DEPTH_M[1]).all(1)]
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    t, a, b, c, area = (v[abs(area) > 1e-9] for v in (t, a, b, c, area))
    out = []
    # (Not its outermost EDGE_M, where wall panels overlap: under the frame.)
    for u in np.arange(box[0] + EDGE_M + 0.0013, box[1] - EDGE_M, step):
        for v in np.arange(box[2] + EDGE_M + 0.0017, box[3] - EDGE_M, step):
            p = ((b[:, 0] - u) * (c[:, 1] - v) - (c[:, 0] - u) * (b[:, 1] - v)) / area
            q = ((c[:, 0] - u) * (a[:, 1] - v) - (a[:, 0] - u) * (c[:, 1] - v)) / area
            k = (p >= 0) & (q >= 0) & (p + q <= 1)
            d = p[k] * a[k, 2] + q[k] * b[k, 2] + (1 - p[k] - q[k]) * c[k, 2]
            out.append(tuple(sorted({round(float(x), 2) for x in d})))
    return out


def as_its_neighbour(got: dict) -> tuple[int, int]:
    """(looks through the new window that meet the same as through its neighbour, all looks)."""
    p, (du, dv) = got["parts"], got["shift"]
    skip = lambda q: json.dumps(q["node"].get("extras")) in got["small"]   # noqa: E731

    def own(q, rows):
        """The wall's and the window's own faces: what stands behind them in the room is the room's."""
        f = rows[:, :, :3]
        return f[(f[:, :, 2] < 0.13).all(1)] if q["rooms"] else f

    before = looks([own(q, q["rows"]) for q in p if not skip(q)], got["there"])
    after = looks([own(q, q["rows"][~g]) for q, g in zip(p, got["gone"], strict=True) if not skip(q)] + [own(q, r) for q, r in got["back"] + got["new"] if not skip(q)], got["hole"])
    near = lambda x, y: all(min((abs(i - j) for j in y), default=9) < 0.02 for i in x) and all(min((abs(i - j) for j in x), default=9) < 0.02 for i in y)   # noqa: E731
    return sum(near(x, y) for x, y in zip(before, after, strict=True)), len(before)


def shut_behind(got: dict, deep: float = 1.0) -> float:
    """The share of the opening with a wall of the room close behind it: a window on to that is worse than none."""
    f = np.concatenate([np.zeros((0, 3, 3)), *(q["rows"][~g][:, :, :3] for q, g in zip(got["parts"], got["gone"], strict=True) if q["surface"] in ("room_structure", "house_shell"))])
    f = f[(f[:, :, 2] > 0.13).all(1) & (f[:, :, 2] < deep).all(1)] * [1, 1, 0.3]
    met = looks([f], got["hole"], 0.1)
    return sum(bool(m) for m in met) / len(met)


def glb(models: list[Models], pieces: list[tuple[dict, np.ndarray, Wall]], surface=None) -> tuple[bytes, dict]:
    """The new pieces as one file: a mesh per old model, with that model's name, key, material and pictures."""
    body, j = bytearray(), {"asset": {"version": "2.0", "generator": "window_openings.py"}, "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "accessors": [], "bufferViews": []}
    seen, told = {}, {}

    def view(data: bytes, **more) -> int:
        while len(body) % 4:
            body.append(0)
        j["bufferViews"].append({"buffer": 0, "byteOffset": len(body), "byteLength": len(data), **more})
        body.extend(data)
        return len(j["bufferViews"]) - 1

    def picture(src, data, start, i) -> int:
        if ("texture", id(src), i) in seen:
            return seen["texture", id(src), i]
        t = src["textures"][i]
        image, new = src["images"][t["source"]], {"source": len(j.setdefault("images", []))}
        v = src["bufferViews"][image["bufferView"]]
        j["images"].append({**image, "bufferView": view(data[start + v.get("byteOffset", 0):][:v["byteLength"]])})
        if "sampler" in t:
            new["sampler"] = len(j.setdefault("samplers", []))
            j["samplers"].append(src["samplers"][t["sampler"]])
        j.setdefault("textures", []).append({**t, **new})
        seen["texture", id(src), i] = len(j["textures"]) - 1
        return len(j["textures"]) - 1

    groups: dict = {}
    for p, rows, wall in pieces:
        groups.setdefault((p["rooms"], p["file"], json.dumps(p["node"].get("extras")), p["node"].get("name"), p["material"]), []).append((p, rows, wall))
    for (rooms, file, extras, name, material), all_of in groups.items():
        src, data, start = next(m for m in models if m.rooms == rooms).parts[file]
        attributes, names = {}, sorted(k for k in all_of[0][0]["corners"] if k != "POSITION")
        pos = np.concatenate([wall.place(rows[:, :, :3]).reshape(-1, 3) for _, rows, wall in all_of]).astype("<f4")
        carried = np.concatenate([rows[:, :, 3:].reshape(-1, rows.shape[2] - 3) for _, rows, _ in all_of]).astype("<f4")
        j["accessors"].append({"bufferView": view(pos.tobytes(), target=34962), "componentType": 5126, "count": len(pos), "type": "VEC3", "min": pos.min(0).tolist(), "max": pos.max(0).tolist()})
        attributes["POSITION"], at = len(j["accessors"]) - 1, 0
        for k in names:
            n = all_of[0][0]["corners"][k].shape[2]
            j["accessors"].append({"bufferView": view(carried[:, at:at + n].tobytes(), target=34962), "componentType": 5126, "count": len(pos), "type": {2: "VEC2", 3: "VEC3", 4: "VEC4"}[n]})
            attributes[k], at = len(j["accessors"]) - 1, at + n
        j["accessors"].append({"bufferView": view(np.arange(len(pos), dtype="<u4").tobytes(), target=34963), "componentType": 5125, "count": len(pos), "type": "SCALAR"})
        index = len(j["accessors"]) - 1
        x = json.loads(extras) or {}
        if surface:
            x = {"surface": surface, "material_key": surface + "|" + x.get("material_key", "").split("|", 1)[-1]}
            name = surface + ("@" + name.split("@")[1] if "@" in name else "")
        if (rooms, file, material) not in seen:
            m = json.loads(json.dumps(src["materials"][material]))
            for holder in (m, m.get("pbrMetallicRoughness", {})):
                for k, v in holder.items():
                    if k.endswith("Texture"):
                        v["index"] = picture(src, data, start, v["index"])
            if surface:             # (the importer goes by the material's name and the mesh's too)
                m["name"] = surface
            j["materials"].append(m)
            seen[rooms, file, material] = len(j["materials"]) - 1
        told[x.get("surface", name)] = told.get(x.get("surface", name), 0) + len(pos) // 3
        j["meshes"].append({**({"name": name} if surface else {}), "primitives": [{"mode": 4, "attributes": attributes, "indices": index, "material": seen[rooms, file, material]}]})
        j["nodes"].append({"name": name, "extras": x, "mesh": len(j["meshes"]) - 1})
        j["scenes"][0]["nodes"].append(len(j["nodes"]) - 1)
    while len(body) % 4:
        body.append(0)
    j["buffers"] = [{"byteLength": len(body)}]
    head = json.dumps(j, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    return struct.pack("<4sIII4s", b"glTF", 2, 28 + len(head) + len(body), len(head), b"JSON") + head + struct.pack("<I4s", len(body), b"BIN\0") + bytes(body), told


def main(argv: list[str]) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--windows", required=True)
    ap.add_argument("--tile", nargs="+", required=True)
    ap.add_argument("--rooms", required=True)
    ap.add_argument("--base", required=True)
    ap.add_argument("--square", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--houses", default="")
    o = ap.parse_args(argv)
    models = [Models(o.tile, False), Models([o.rooms], True)]
    want, openings, pieces, told = json.loads(Path(o.windows).read_text()), [], [], {}
    for house, h in want.items():
        if o.houses and house not in o.houses.split(","):
            continue
        got, why = [], None
        for w in h["windows"]:
            one_, why = one(w, h["base"], h["kept"], models)
            if why is None:
                same, all_ = as_its_neighbour(one_)
                why = None if same >= 0.97 * all_ else f"it would not be as its neighbour: {same} of {all_} looks"
                one_["same"] = (same, all_)
                if why is None and (part := shut_behind(one_)) > 0.15:
                    why = f"a wall stands close behind it ({part:.0%} of it)"
            if why:
                break
            got.append(one_)
        if why is None and any(a is not b and a["hole"][0] < b["hole"][1] + 1.0 and b["hole"][0] < a["hole"][1] + 1.0 for a in got for b in got):
            why = "two of its windows go through the same panels of the wall: not done yet"
        if why:
            told[house] = why
            continue
        layers: dict = {}
        for g in got:
            for y in g["layers"]:
                into = layers.setdefault((y["surface"], y["rooms"]), {**y, "count": 0, "boxes": []})
                into["count"] += y["count"]
                into["boxes"] += y["boxes"]
        openings.append({"house": house, "layers": list(layers.values())})
        pieces += [(p, r, g["wall"]) for g in got for p, r in g["back"] + g["new"]]
        told[house] = {"windows": len(got), "out": sum(y["count"] for y in layers.values()), "in": sum(len(r) for g in got for _, r in g["back"] + g["new"]), "left of panels": sum(len(r) for g in got for _, r in g["back"]), "looks as beside": [g["same"] for g in got]}
    out, (ix, iz) = Path(o.out), (int(v) for v in o.square.split(":"))
    out.mkdir(parents=True, exist_ok=True)
    (out / "openings.json").write_text(json.dumps({o.square: openings}, indent=1))
    base = json.loads(Path(o.base).read_text())
    for rooms, name in ((False, o.name), (True, o.name + "rooms")):
        mine = [p for p in pieces if p[0]["rooms"] == rooms]
        if not mine:
            continue
        data, surfaces = glb(models, mine, "room_lining" if rooms else None)
        folder = out / f"in-{name}"
        file = f"{'rooms' if rooms else 'tiles'}/tile_{ix}_{iz}.glb"
        (folder / file).parent.mkdir(parents=True, exist_ok=True)
        (folder / file).write_bytes(data)
        row = next(t for t in base["tiles"] if (t["ix"], t["iz"]) == (ix, iz)) if any((t["ix"], t["iz"]) == (ix, iz) for t in base["tiles"]) else {"ix": ix, "iz": iz}
        entry = {"file": file, "triangles": sum(surfaces.values()), "surfaces": surfaces, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        tile = {k: v for k, v in row.items() if k in ("ix", "iz", "x0", "z0", "x1", "z1", "corners_lonlat", "spawn_gltf_m", "rvt_non_writers")}
        tile |= {"extras": None, "grass": None, "lines": None, "doors": None, "edges": False, "patch": name, "patch_surfaces": "^room_lining$" if rooms else "^only added, nothing taken up$"}
        tile |= {**entry, "spawn_gltf_m": None, "rooms_only": True, "rooms": {k: entry[k] for k in ("file", "bytes", "sha256", "triangles")}} if rooms else {**entry, "rooms": None}
        manifest = {k: v for k, v in base.items() if k not in ("tiles", "surfaces", "lanes", "merged_from")} | {"tiles": [tile], "surfaces": surfaces | ({f"inside:{k}": n for k, n in surfaces.items()} if rooms else {})}
        (folder / "manifest.json").write_text(json.dumps(manifest))
    print(json.dumps(told))


if __name__ == "__main__":
    main(sys.argv[1:])
