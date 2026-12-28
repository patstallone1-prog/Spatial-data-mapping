"""One Quixel Megaplants tree, out of its USD files into one array file.

    blender -b -P tools/quixel_trees/flatten.py -- src/<tree> flat/<tree>.npz

First of the five steps that make the Megascans street trees (docs/189-megascans-trees.md); all are
run from one work folder, outside this repository. A Megaplants tree is a trunk mesh and a few twig
clusters set on it many times over. Written out: each cluster once (points, faces, which faces are
leaf, the leaf outlines' picture coordinates), and for each shape (A to D) its trunk and where every
cluster sits.
"""

import sys
import glob
import os
import numpy as np

np.seterr(all="ignore")
from pxr import Usd, UsdGeom

src, out = sys.argv[sys.argv.index("--") + 1 :][:2]


def tri(counts, idx):
    counts = np.asarray(counts)
    idx = np.asarray(idx)
    starts = np.concatenate([[0], np.cumsum(counts)[:-1]])
    c = []
    f = []
    for n in np.unique(counts):
        s = starts[counts == n]
        fi = np.nonzero(counts == n)[0]
        for k in range(1, n - 1):
            c.append(np.stack([s, s + k, s + k + 1], 1))
            f.append(fi)
    c = np.concatenate(c)
    f = np.concatenate(f)
    o = np.argsort(f, kind="stable")
    return c[o], f[o], idx


def mesh(p):
    m = UsdGeom.Mesh(p)
    P = np.array(m.GetPointsAttr().Get(), np.float32)
    cn = m.GetFaceVertexCountsAttr().Get()
    c, f, idx = tri(cn, m.GetFaceVertexIndicesAttr().Get())
    api = UsdGeom.PrimvarsAPI(p)
    d = {}
    for k in ("st", "st2", "st3", "st4", "displayColor"):
        v = api.GetPrimvar(k)
        if v and v.HasValue():
            a = np.array(v.ComputeFlattened(), np.float32)
            i = v.GetInterpolation()
            d[k] = (
                a[c.reshape(-1)].reshape(*c.shape, -1)
                if i == "faceVarying"
                else a[idx[c]]
                if i in ("vertex", "varying")
                else np.broadcast_to(a[0], (*c.shape, a.shape[-1])).copy()
            )
    leaf = np.zeros(len(cn), bool)
    names = []
    for ch in p.GetChildren():
        if ch.GetTypeName() == "GeomSubset":
            names.append(ch.GetName())
            if ch.GetName().lower().startswith("twosided"):
                leaf[np.array(UsdGeom.Subset(ch).GetIndicesAttr().Get(), int)] = True
    M = np.array(UsdGeom.XformCache().GetLocalToWorldTransform(p))
    return dict(P=P, F=idx[c], leaf=leaf[f], M=M, **d), names


def inst_of(p, world):
    i = UsdGeom.PointInstancer(p)
    pr = i.GetPrototypesRel().GetTargets()
    w = np.array(i.GetProtoIndicesAttr().Get(), int)
    n = len(w)
    q = (
        np.array([(q.GetReal(), *q.GetImaginary()) for q in i.GetOrientationsAttr().Get()], np.float32)
        if i.GetOrientationsAttr().Get()
        else np.tile([1, 0, 0, 0], (n, 1)).astype(np.float32)
    )
    sc = i.GetScalesAttr().Get()
    S = np.array(sc if sc else np.ones((n, 3)), np.float32)
    P = np.array(i.GetPositionsAttr().Get(), np.float32)
    x, y, z = q[:, 1], q[:, 2], q[:, 3]
    W = q[:, 0]
    R = np.stack(
        [
            1 - 2 * (y * y + z * z),
            2 * (x * y + z * W),
            2 * (x * z - y * W),
            2 * (x * y - z * W),
            1 - 2 * (x * x + z * z),
            2 * (y * z + x * W),
            2 * (x * z + y * W),
            2 * (y * z - x * W),
            1 - 2 * (x * x + y * y),
        ],
        1,
    ).reshape(-1, 3, 3)
    M = np.tile(np.eye(4), (n, 1, 1))
    M[:, :3, :3] = R * S[:, :, None]
    M[:, 3, :3] = P  # row vectors, as USD
    return pr, w, M @ np.array(world)


XC = UsdGeom.XformCache()
LEAFY = ("leaf", "leaves", "needle", "blossom", "flower", "petal")


def parts(stage, root, protos):
    """[(mesh dict, 4x4)] of everything under root, the instancers inside it opened up; root's own transform left out."""
    inv = np.linalg.inv(np.array(XC.GetLocalToWorldTransform(root)))
    got = []
    it = iter(Usd.PrimRange(root))
    for p in it:
        path = str(p.GetPath())
        if p.IsA(UsdGeom.PointInstancer):
            pr, w, M = inst_of(p, np.array(XC.GetLocalToWorldTransform(p)) @ inv)
            for j, t in enumerate(pr):
                k = w == j
                if not k.any():
                    continue
                for g, m in parts(stage, stage.GetPrimAtPath(t), protos):
                    for mm in M[k]:
                        got.append((g, m @ mm))
            it.PruneChildren()
            continue
        if p.IsA(UsdGeom.Mesh):
            g, n = mesh(p)
            path.split("/")[-1].lower()
            g["names"] = n
            if not n and any(w in path.lower() for w in LEAFY):
                g["leaf"][:] = True
            got.append((g, np.array(XC.GetLocalToWorldTransform(p)) @ inv))
    return got


def join(ps):
    P = []
    F = []
    o = 0
    rest = {k: [] for k in ("leaf", "st", "st2", "displayColor")}
    for g, m in ps:
        P.append((np.c_[g["P"], np.ones(len(g["P"]))] @ m)[:, :3].astype(np.float32))
        F.append(g["F"] + o)
        o += len(g["P"])
        n = len(g["F"])
        rest["leaf"].append(g["leaf"])
        for k, w in (("st", 2), ("st2", 2), ("displayColor", 3)):
            rest[k].append(g[k][..., :w] if k in g and g[k].shape[-1] >= w else np.zeros((n, 3, w), np.float32))
    return dict(P=np.concatenate(P), F=np.concatenate(F), **{k: np.concatenate(v) for k, v in rest.items()})


D = {}
vs = []
files = sorted(
    f
    for f in glob.glob(src + "/*")
    if f.lower().endswith(".usd") and not any(w in f.lower() for w in ("foliage", "branches"))
)
for vi, fn in enumerate(files):
    s = Usd.Stage.Open(fn)
    XC = UsdGeom.XformCache()
    v = chr(65 + vi)
    vs.append(v)
    allin = [p for p in s.TraverseAll() if p.IsA(UsdGeom.PointInstancer)]
    pro = set()
    for p in allin:
        for t in UsdGeom.PointInstancer(p).GetPrototypesRel().GetTargets():
            pro.add(str(t))
    inside = lambda path: any(path.startswith(t + "/") for t in pro)
    top = [p for p in allin if not inside(str(p.GetPath())) and "/Branches/" not in str(p.GetPath())]
    tr = []
    for p in s.TraverseAll():
        path = str(p.GetPath())
        if p.IsA(UsdGeom.Mesh) and not inside(path) and "/Branches/" not in path:
            g, n = mesh(p)
            tr.append((g, np.array(XC.GetLocalToWorldTransform(p))))
    T = join(tr)
    for a, b in T.items():
        D[f"{v}:trunk:{a}"] = b
    which = []
    Ms = []
    pn = []
    for p in top:
        pr, w, M = inst_of(p, XC.GetLocalToWorldTransform(p))
        used = [str(t) for t in pr]
        for j in np.unique(w):
            nm = used[j].split("/")[-1]
            if nm not in pn:
                pn.append(nm)
            if f"c:{nm}:P" not in D:
                q = parts(s, s.GetPrimAtPath(used[j]), pro)
                if not q:
                    print("   empty", nm)
                    continue
                C = join(q)
                for a, b in C.items():
                    D[f"c:{nm}:{a}"] = b
                print(
                    "   cluster",
                    nm,
                    "tris",
                    len(C["F"]),
                    "leaf",
                    int(C["leaf"].sum()),
                    "size",
                    np.ptp(C["P"], 0).round(2),
                    "from",
                    C["P"].min(0).round(2),
                )
            k = w == j
            which += [pn.index(nm)] * int(k.sum())
            Ms.append(M[k])
    D[f"{v}:protos"] = np.array(pn)
    D[f"{v}:which"] = np.array(which)
    D[f"{v}:M"] = np.concatenate(Ms) if Ms else np.zeros((0, 4, 4))
    P = T["P"]
    lf = sum(int(D[f"c:{pn[w]}:leaf"].sum()) for w in which if f"c:{pn[w]}:leaf" in D)
    c = D[f"{v}:M"][:, 3, :3]
    print(
        os.path.basename(fn),
        v,
        "trunk tris",
        len(T["F"]),
        "size",
        np.ptp(P, 0).round(1),
        "base y",
        P[:, 1].min().round(2),
        "clusters",
        len(which),
        "leaf tris",
        lf,
        "cluster reach",
        np.abs(c).max(0).round(1) if len(c) else 0,
    )
D["shapes"] = np.array(vs)
np.savez(out, **D)
