"""A tree's street forms, near and far, from its trunks and twig clusters.

    python tools/quixel_trees/kit.py <kit>...               flat/, leaf/, scans/ -> kit/<kit>.glb, .json, pictures

kits.json says which Quixel tree, leaf picture and bark each kit takes, its twigs' size (S, metres),
and its shapes with how much each is grown. A form is a shape at a size with its natural crown or a
slim one: the crown brought down to a street tree's, filled where the open-grown one was thin, and
lifted clear of a walker's head. The sprays become folded cards; the limbs are simplified trunks.
"""

import sys
import json
import struct
import time
import numpy as np
import fast_simplification as fs
from scipy.spatial import cKDTree
from limbs import limb
from spray import sprays, weld, comps, main as shoot_all
from PIL import Image

#: id: source, its leaves', twig size (m), bark scan, bark tile (metres of trunk a repeat of the picture), shapes [(letter, grown by)]
KIT = json.load(open(__file__.replace("kit.py", "kits.json")))


def simplify(P, F, n):
    if len(F) <= n or len(F) < 8:
        return P, F
    try:
        p, f = fs.simplify(P.astype(np.float32), F.astype(np.int32), target_count=max(4, int(n)), agg=7)
        return p.astype(float), f.astype(np.int64)
    except Exception:
        return P, F


def parts(P, F, ST):
    """the bark's pieces: (verts, faces, corner st, radius, length)"""
    f, n = weld(P, F)
    c = comps(f, n)
    W = np.zeros((n, 3))
    W[f.reshape(-1)] = P[F.reshape(-1)]
    o = np.argsort(c, kind="stable")
    cs = c[o]
    cut = np.r_[0, np.nonzero(np.diff(cs))[0] + 1, len(cs)]
    out = []
    for a, b in zip(cut[:-1], cut[1:]):
        t = o[a:b]
        ff = f[t]
        ff_ok = (ff[:, 0] != ff[:, 1]) & (ff[:, 1] != ff[:, 2]) & (ff[:, 0] != ff[:, 2])
        t = t[ff_ok]
        ff = ff[ff_ok]
        if len(ff) < 4:
            continue
        u, i = np.unique(ff, return_inverse=True)
        V = W[u]
        ff = i.reshape(-1, 3)
        T = V[ff]
        A = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1).sum() / 2
        L = np.linalg.norm(np.ptp(V, 0))
        out.append((V, ff, ST[t], A / (2 * np.pi * L + 1e-9), L))
    return out


def cut(p, n):
    """a piece with n faces, its corners' st from the scan's own"""
    V, f, st, r, L = p
    # (Only a trunk with hundreds of faces keeps its scan's own shape: with fewer it goes flat.)
    drawn = limb(V, f, st, n) if n < 300 else None
    if drawn is not None:
        return drawn
    v, g = simplify(V, f, n)
    T = V[f]
    c = T.mean(1, keepdims=True)
    tree = cKDTree((T * 0.93 + c * 0.07).reshape(-1, 3))
    t = v[g]
    q = (t * 0.9 + t.mean(1, keepdims=True) * 0.1).reshape(-1, 3)
    uv = st.reshape(-1, 2)[tree.query(q)[1]].reshape(-1, 3, 2).copy()
    uv[..., 0] -= np.round(uv[..., 0] - uv[:, :1, 0])
    return v, g, uv


def stem(P, h):
    """where the trunk's middle is at each height"""
    ys = np.linspace(0, h, 25)
    c = np.zeros(2)
    out = []
    for y in ys:
        k = np.abs(P[:, 1] - y) < h / 24
        q = P[k][:, [0, 2]]
        for rad in (max(0.5, h * 0.08), max(0.3, h * 0.05)):
            d = np.linalg.norm(q - c, axis=1)
            n = q[d < rad]
            if len(n):
                c = n.mean(0)
        out.append(c.copy())
    out = np.array(out)
    out[0] = out[1] if h < 1 else out[0]
    return ys, np.stack([np.convolve(np.pad(out[:, i], 2, mode="edge"), np.ones(5) / 5, "valid") for i in (0, 1)], 1)


def build(kid, near_cards=1500, far_cards=260, near_bark=2600, far_bark=230):
    K = KIT[kid]
    z = np.load(f"flat/{K['src']}.npz")
    S = K["S"]
    rng = np.random.default_rng(9)
    forms = {}
    types = {}
    for c in sorted({k.split(":")[1] for k in z.files if k.startswith("c:")}):
        sp = [] if "ead" in c.lower() and "leaf" not in c.lower() else sprays(z, c, S)
        lf = z[f"c:{c}:leaf"]
        b = []
        if (~lf).any() and (~lf).sum() < 4e5:
            for p in parts(z[f"c:{c}:P"], z[f"c:{c}:F"][~lf], z[f"c:{c}:st"][~lf]):
                if p[3] > 0.0045 and p[4] > 0.35:
                    b.append((*cut(p, max(10, min(60, p[4] * p[3] * 2600))), p[3], p[4]))
        types[c] = (sp, b)
    cells = json.load(open(f"kit/{K['leaf']}_spray.json"))["cells"]
    ca = np.array([c["half"][0] / c["half"][1] for c in cells])
    np.array([max(c["half"]) for c in cells])
    for letter, grown in K["shapes"]:
        P = z[f"{letter}:trunk:P"].astype(float)
        trunk = parts(P, z[f"{letter}:trunk:F"], z[f"{letter}:trunk:st"])
        W = z[f"{letter}:which"]
        M = z[f"{letter}:M"]
        pro = [str(x) for x in z[f"{letter}:protos"]]
        C = []
        G = []
        N = []
        H = []
        Q = []
        bark = []
        for w, m in zip(W, M):
            if pro[w] not in types:
                continue
            sp, b = types[pro[w]]
            R = m[:3, :3]
            sc = np.linalg.norm(R, axis=1).mean()
            for s in sp:
                C.append(s[1] @ R + m[3, :3])
                G.append(s[2] @ R / sc)
                N.append(s[4] @ R / sc)
                H.append(np.array(s[5]) * sc)
                Q.append(s[7])
            for v, f, uv, r, L in b:
                bark.append((v @ R + m[3, :3], f, uv, r * sc, L * sc))
        C, G, N, H = map(np.array, (C, G, N, H))
        P[:, 1].min()
        C = C * grown
        h0 = max(np.percentile(C[:, 1] + H[:, 0], 99.7), P[:, 1].max() * grown)
        ys, ax = stem(
            np.concatenate([p[0] for p in sorted(trunk, key=lambda p: -p[4] * p[3])[:3]]) * grown,
            P[:, 1].max() * grown,
        )
        axis = lambda y: np.stack([np.interp(y, ys, ax[:, i]) for i in (0, 1)], 1)
        # grown: the same twigs, more of them
        if grown > 1.2:
            k = int(round(grown**1.7))
            C = np.repeat(C, k, 0)
            sz = H.max(1).repeat(k)
            G, N, H = (a.repeat(k, 0) for a in (G, N, H))
            j = rng.normal(size=C.shape) * (sz[:, None] * (grown - 1) * 0.55)
            j[::k] = 0
            C = C + j
            C[:, 1] = np.maximum(C[:, 1], h0 * 0.18)
        low = np.percentile(C[:, 1], 4)
        foot = K.get("base", 0.30) * h0
        lift = (
            (
                lambda y, low=low, foot=foot, h0=h0: np.where(
                    y < low, y * (foot / low), foot + (y - low) * (h0 - foot) / (h0 - low)
                )
            )
            if low > foot * 1.12
            else (lambda y: y)
        )
        C[:, 1] = lift(C[:, 1])
        ax = np.stack([np.interp(ys, lift(ys), ax[:, i]) for i in (0, 1)], 1)
        d = C[:, [0, 2]] - axis(C[:, 1])
        rad = np.linalg.norm(d, axis=1)
        R95 = np.percentile(rad + H.mean(1) * 0.5, 95)
        variants = [("natural", min(1, K.get("wide", 0.42) * h0 / R95))]
        slim = max(0.42, min(1, K.get("slim", 0.125) * h0 / R95))
        if slim < 0.8 * variants[0][1]:
            variants.append(("slim", slim))
        for vn, k in variants:
            squeeze = lambda p, kk=k: (lambda a, q: np.c_[a[:, 0] + q[:, 0], p[:, 1], a[:, 1] + q[:, 1]])(
                axis(p[:, 1]),
                (p[:, [0, 2]] - axis(p[:, 1]))
                * (
                    (
                        kk
                        + (1 - kk)
                        * np.exp(-((np.linalg.norm(p[:, [0, 2]] - axis(p[:, 1]), axis=1) / (0.03 * h0 + 0.08)) ** 2))
                    )[:, None]
                ),
            )
            c = squeeze(C) if k < 1 else C.copy()
            clear = min(2.3, 0.30 * h0) if K.get("street", True) else 0
            okc = c[:, 1] - H[:, 0] * 0.55 > clear
            cc = c[okc]
            g = G[okc]
            n = N[okc]
            hh = H[okc]
            if len(cc) < 20:
                okc = c[:, 1] > clear * 0.6
                cc, g, n, hh = c[okc], G[okc], N[okc], H[okc]
            # filled: the crown's own twigs again, a little aside, until their leaves cover it as a street tree's do
            cov = np.mean([q["cover"] for q in cells])
            area = (4 * hh[:, 0] * hh[:, 1] * cov).sum()
            ww = 2 * np.percentile(np.linalg.norm(cc[:, [0, 2]] - axis(cc[:, 1]), axis=1), 95)
            need = K.get("full", 4.2) * np.pi / 4 * ww * (cc[:, 1].max() - cc[:, 1].min())
            more = int(np.ceil(min(12, need / area)))
            if more > 1:
                m = len(cc)
                cc, g, n, hh = (np.repeat(a, more, 0) for a in (cc, g, n, hh))
                j = rng.normal(size=cc.shape) * (hh.max(1)[:, None] * (1.25 if kid == "rowan" else 0.75))
                j[::more] = 0
                cc = cc + j
                tw = rng.normal(size=g.shape) * 0.45
                tw[::more] = 0
                g = g + tw
                n = n + rng.normal(size=n.shape) * 0.35
                kk = rng.random(len(cc)) < min(1, need / area / more) + 0
                kk[::more] = True
                cc, g, n, hh = cc[kk], g[kk], n[kk], hh[kk]
            # a tuft on its own, away from the crown, is left out
            reach = 0.16 * (cc[:, 1].max() - cc[:, 1].min()) + 1e-6
            company = np.array([len(q) for q in cKDTree(cc).query_ball_point(cc, reach)])
            ok = company >= 0.22 * np.median(company)
            cc, g, n, hh = cc[ok], g[ok], n[ok], hh[ok]
            mid = np.array([*axis(np.array([cc[:, 1].mean()]))[0]])
            top = cc[:, 1].max()
            bot = cc[:, 1].min()
            rr = np.percentile(np.linalg.norm(cc[:, [0, 2]] - axis(cc[:, 1]), axis=1), 95) + 1e-6
            form = {}
            for tier, want in (("near", near_cards), ("far", far_cards)):
                want = int(want * (1 if k == 1 else 0.8) * min(1.25, max(0.45, h0 / 11)))
                m = len(cc)
                if m > want:
                    # an even thinning: leaves near the crown's skin kept first, a place at a time
                    rel = np.linalg.norm(
                        np.c_[
                            (cc[:, [0, 2]] - axis(cc[:, 1])) / rr,
                            (cc[:, 1] - (top + bot) / 2) / ((top - bot) / 2 + 1e-6),
                        ],
                        axis=1,
                    )
                    cell = (top - bot) * rr * rr * 4 / want
                    e = max(0.05, cell ** (1 / 3) * 0.8)
                    key = np.floor(cc / e).astype(int)
                    _, ki = np.unique(key, axis=0, return_inverse=True)
                    ki = ki.reshape(-1)
                    order = np.lexsort((-rel + rng.random(m) * 0.7,))
                    rank = np.zeros(m)
                    cnt = {}
                    for i in order:
                        rank[i] = cnt.get(ki[i], 0)
                        cnt[ki[i]] = cnt.get(ki[i], 0) + 1
                    keep = np.lexsort((-rel + rng.random(m) * 0.5, rank))[:want]
                    grow = min(1.6 if tier == "near" else 3.2, (m / want) ** 0.44)
                else:
                    keep = np.arange(m)
                    grow = 1
                a, gg, nn, h2 = cc[keep], g[keep], n[keep], hh[keep] * grow
                cen = np.c_[axis(a[:, 1])[:, 0], np.full(len(a), bot + (top - bot) * 0.42), axis(a[:, 1])[:, 1]]
                gg = gg / (np.linalg.norm(gg, axis=1, keepdims=True) + 1e-9)
                nn = nn - gg * (nn * gg).sum(1, keepdims=True)
                nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-9
                x = np.cross(gg, nn)
                asp = h2[:, 0] / h2[:, 1]
                sz = np.sqrt(h2[:, 0] * h2[:, 1])
                ch = np.array([np.sqrt(c["half"][0] * c["half"][1]) for c in cells])
                score = (
                    np.abs(np.log(asp[:, None] / ca[None]))
                    + rng.random((len(a), 9)) * 0.8
                    + 0.9 * np.abs(np.log(sz[:, None] / ch[None]))
                )
                ci = score.argmin(1)
                flip = rng.random(len(a)) < 0.5
                sz = np.clip(sz, ch[ci] * 0.55, ch[ci] * (1.7 if tier == "near" else 3.4))
                hg = sz * np.sqrt(ca[ci])
                hx = sz / np.sqrt(ca[ci])
                o = (a - cen) / np.array([rr, (top - bot) / 2 + 1e-6, rr])
                on = o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-6)
                dep = np.clip(np.linalg.norm(o, axis=1), 0, 1.15)
                nn = np.where(((nn * on).sum(1) < 0)[:, None], -nn, nn)
                fold = 0.22 if tier == "near" else 0
                shade = np.clip(0.52 + 0.46 * dep + 0.08 * o[:, 1], 0.45, 1.05) * rng.uniform(0.9, 1.1, len(a))
                hue = rng.normal(size=len(a)) * 0.05
                cols = np.array([-1, 0, 1]) if tier == "near" else np.array([-1, 1])
                V = []
                U = []
                Nn = []
                Co = []
                uvb = np.array([cells[i]["uv"] for i in ci])
                for r in (-1, 1):
                    for q in cols:
                        V.append(
                            a
                            + gg * (hg * r)[:, None]
                            + x * (hx * q * (1 - 0.03))[:, None]
                            - nn * (hx * fold * abs(q) * 2 - hx * fold)[:, None]
                        )
                        uu = np.where(flip, -q, q)
                        U.append(
                            np.stack(
                                [
                                    uvb[:, 0] + (uvb[:, 2] - uvb[:, 0]) * (uu + 1) / 2,
                                    uvb[:, 1] + (uvb[:, 3] - uvb[:, 1]) * (r + 1) / 2,
                                ],
                                1,
                            )
                        )
                        q1 = (
                            on * 0.62 + nn * 0.38 + x * (q * 0.18)[..., None]
                            if False
                            else on * 0.62 + nn * 0.38 + x * (q * 0.18)
                        )
                        Nn.append(q1 / np.linalg.norm(q1, axis=1, keepdims=True))
                        Co.append(np.stack([shade * (1 + hue), shade, shade * (1 - hue)], 1))
                k2 = len(cols)
                nq = len(a)
                V, U, Nn, Co = (np.stack(t, 1).reshape(nq * 2 * k2, -1) for t in (V, U, Nn, Co))
                b0 = np.arange(nq)[:, None] * 2 * k2
                I = np.concatenate(
                    [b0 + np.array([j, j + 1, j + k2 + 1, j, j + k2 + 1, j + k2]) for j in range(k2 - 1)], 1
                ).reshape(-1)
                form[tier + ":leaves"] = (V, Nn, U, Co, I)
                # bark: the trunk, its limbs, and the clusters' own branches, the thin ones left to the twigs' pictures
                hmin = 0.0075 if tier == "near" else 0.03
                pr = [(p, p[3] * grown, p[4] * grown, 0) for p in trunk] + [
                    (p, p[3], p[4], 1) for p in bark if tier == "near" and p[3] > 0.009
                ]
                al = sorted(pr, key=lambda p: -p[1] * p[2])[:4]
                pr = [
                    p
                    for p in pr
                    if p[1] * (1 if tier == "near" else 1) > hmin * max(0.5, h0 / 12) and p[2] > 0.045 * h0
                ]
                pr = pr if len(pr) > 3 else al
                pr.sort(key=lambda p: -p[1] * p[2])
                pr = pr[: 140 if tier == "near" else 14]
                wt = np.array([(p[1] ** 0.55) * (p[2] ** 0.8) for p in pr])
                wt /= wt.sum()
                lim = near_bark if tier == "near" else far_bark
                BV = []
                BN = []
                BU = []
                for p, w in zip(pr, wt):
                    if p[3]:
                        v, f, uv = p[0][:3]
                        v = v * 1.0

                    else:
                        v, f, uv = cut(p[0], max(8 if tier == "far" else 14, w * lim))
                        v = v * grown
                    v = v.copy()
                    v[:, 1] = lift(v[:, 1])
                    if k < 1:
                        v = squeeze(v)
                    if p[3] and v[:, 1].min() < clear * 0.9:
                        continue
                    if (
                        not p[3]
                        and p is not pr[0]
                        and len(BV) > 1
                        and v[:, 1].max() < clear * 1.05
                        and np.linalg.norm(np.ptp(v, 0)[[0, 2]]) > 0.25 * h0 * 0.2
                    ):
                        continue
                    t = v[f]
                    fn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
                    vv = np.zeros_like(v)
                    [np.add.at(vv, f[:, i], fn) for i in range(3)]
                    vv /= np.linalg.norm(vv, axis=1, keepdims=True) + 1e-12
                    BV.append(t.reshape(-1, 3))
                    BN.append(vv[f].reshape(-1, 3))
                    BU.append(uv.reshape(-1, 2) * np.array([1, grown**0.5]))
                BV, BN, BU = map(np.concatenate, (BV, BN, BU))
                key = np.round(np.c_[BV * 2000, BN * 50, BU * 500]).astype(np.int64)
                _, i0, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
                BV, BN, BU = BV[i0], BN[i0], BU[i0]
                ao = np.clip(
                    0.62
                    + 0.38
                    * np.linalg.norm(
                        (BV - np.array([mid[0], (top + bot) / 2, mid[1]])) / np.array([rr, (top - bot) / 2, rr]),
                        axis=1,
                    ),
                    0.55,
                    1,
                )
                form[tier + ":bark"] = (BV, BN, BU, np.repeat(ao[:, None], 3, 1), inv.reshape(-1))
            lv = form["near:leaves"][0]
            ht = float(np.percentile(lv[:, 1], 99.8))
            wd = float(2 * np.percentile(np.linalg.norm(lv[:, [0, 2]] - axis(lv[:, 1]), axis=1), 96))
            forms[f"{letter.lower()}{'' if grown == 1 else round(grown)}-{vn}"] = dict(
                form=form, height=ht, width=wd, clear=float(np.percentile(lv[:, 1], 1)), grown=grown, shape=letter
            )
    return forms


def glb(path, forms, meta):
    B = bytearray()
    acc = []
    views = []
    meshes = []
    nodes = []

    def put(a, t, tgt, mm=False, norm=False):
        while len(B) % 4:
            B.append(0)
        views.append(dict(buffer=0, byteOffset=len(B), byteLength=a.nbytes, target=tgt))
        B.extend(a.tobytes())
        d = dict(
            bufferView=len(views) - 1,
            componentType={"f": 5126, "I": 5125, "B": 5121}[a.dtype.char],
            count=len(a),
            type=t,
        )
        if norm:
            d["normalized"] = True
        if mm:
            d.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        acc.append(d)
        return len(acc) - 1

    for n, f in forms.items():
        for part, (V, N, U, C, I) in f["form"].items():
            m = dict(
                name=f"{n}:{part}",
                primitives=[
                    dict(
                        attributes=dict(
                            POSITION=put(V.astype("f"), "VEC3", 34962, True),
                            NORMAL=put(N.astype("f"), "VEC3", 34962),
                            TEXCOORD_0=put(np.c_[U[:, 0], 1 - U[:, 1]].astype("f"), "VEC2", 34962),
                            COLOR_0=put(
                                (np.clip(C / 1.1, 0, 1) * 255)
                                .round()
                                .astype(np.uint8)[:, [0, 1, 2]]
                                .repeat(1, 1)
                                .copy()
                                if False
                                else np.c_[(np.clip(C / 1.15, 0, 1) * 255).round(), np.full(len(C), 255)].astype(
                                    np.uint8
                                ),
                                "VEC4",
                                34962,
                                norm=True,
                            ),
                        ),
                        indices=put(I.astype("I").reshape(-1), "SCALAR", 34963),
                    )
                ],
            )
            meshes.append(m)
            nodes.append(dict(name=m["name"], mesh=len(meshes) - 1))
    J = json.dumps(
        dict(
            asset=dict(version="2.0", generator="kerbside trees"),
            scene=0,
            scenes=[dict(nodes=list(range(len(nodes))))],
            nodes=nodes,
            meshes=meshes,
            accessors=acc,
            bufferViews=views,
            buffers=[dict(byteLength=len(B))],
        )
    ).encode()
    J += b" " * (-len(J) % 4)
    B += b"\0" * (-len(B) % 4)
    open(path, "wb").write(
        struct.pack("<III", 0x46546C67, 2, 28 + len(J) + len(B))
        + struct.pack("<II", len(J), 0x4E4F534A)
        + J
        + struct.pack("<II", len(B), 0x004E4942)
        + bytes(B)
    )


if __name__ == "__main__":
    for kid in sys.argv[1:]:
        t = time.time()
        K = KIT[kid]

        lf = K["leaf"]
        B, A, M, cells = shoot_all(lf, K.get("twig", [0.24, 0.20, 0.16]), K.get("leafS", K["S"]))
        Image.fromarray((np.clip(np.dstack([B, A]), 0, 1) * 255).astype(np.uint8), "RGBA").save(f"kit/{kid}_leaf.png")
        M /= np.linalg.norm(M, axis=2, keepdims=True) + 1e-9
        Image.fromarray(((M * 0.5 + 0.5) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(
            f"kit/{kid}_leaf_n.png"
        )
        json.dump(dict(cells=cells), open(f"kit/{lf}_spray.json", "w"))
        F = build(kid)
        glb(f"kit/{kid}.glb", F, K)
        R = {
            n: dict(
                height=round(f["height"], 2),
                width=round(f["width"], 2),
                clear=round(f["clear"], 2),
                tris={p: len(v[4]) // 3 for p, v in f["form"].items()},
            )
            for n, f in F.items()
        }
        json.dump(R, open(f"kit/{kid}.json", "w"), indent=1)
        print(kid, f"{time.time() - t:.0f}s")
        [print("  ", n, r) for n, r in R.items()]
