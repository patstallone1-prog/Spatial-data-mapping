"""A tree's twig sprays: where its leaves gather on each cluster, and pictures of the fullest nine.

Used by kit.py. A spray is a twig's end with its leaves; the nine are drawn into one 1024 px picture
with their relief beside it, all trees' leaves brought to the same lightness.
"""

import sys
import json
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components as cc
from scipy.cluster.vq import kmeans2

CELL = 340
GRID = 3
ATLAS = 1024


def weld(P, F):
    q = np.round(P * 20000).astype(np.int64)
    u, i = np.unique(q, axis=0, return_inverse=True)
    return i.reshape(-1)[F], len(u)


def comps(f, n):
    e = np.r_[f[:, :2], f[:, 1:]]
    _, l = cc(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)), False)
    return l[f[:, 0]]


def sprays(z, c, S):
    """[(tri ids, centre, growth, across, face, half-lengths, leaves)] of a cluster, each about S metres"""
    P = z[f"c:{c}:P"].astype(float)
    F = z[f"c:{c}:F"]
    lf = z[f"c:{c}:leaf"]
    f, n = weld(P, F)
    if not lf.any():
        return []
    lt = np.nonzero(lf)[0]
    g = comps(f[lt], n)
    u, g = np.unique(g, return_inverse=True)
    T = P[F[lt]]
    cen = T.mean(1)
    ar = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2
    W = np.bincount(g, ar) + 1e-12
    C = np.stack([np.bincount(g, ar * cen[:, i]) / W for i in range(3)], 1)
    k = max(1, int(round(np.prod(np.maximum(np.ptp(cen, 0) / S, 0.75)) ** 0.85)))
    k = min(k, max(1, len(u) // 3) if len(u) > 6 else 1)
    if k > 1:
        np.random.seed(5)
        m, l = kmeans2(C, k, minit="++", iter=12)
    else:
        l = np.zeros(len(u), int)
    tl = l[g]
    bt = np.nonzero(~lf)[0]
    bc = P[F[bt]].mean(1)
    out = []
    mids = {i: cen[tl == i].mean(0) for i in np.unique(tl)}
    ks = list(mids)
    near = (
        np.array(ks)[np.argmin(np.linalg.norm(bc[:, None] - np.array([mids[i] for i in ks])[None], axis=2), 1)]
        if len(bt)
        else np.zeros(0)
    )
    for i in ks:
        t = lt[tl == i]
        b = bt[near == i]
        q = cen[tl == i]
        w = ar[tl == i]
        m0 = (q * w[:, None]).sum(0) / w.sum()
        cv = ((q - m0) * w[:, None]).T @ (q - m0) / w.sum()
        ev, V = np.linalg.eigh(cv)
        d = m0 / (np.linalg.norm(m0) + 1e-9)
        n0 = V[:, 0]
        gr = d - n0 * (d @ n0)
        if np.linalg.norm(gr) < 0.3:
            gr = V[:, 2] * np.sign(V[:, 2] @ d + 1e-9)
        gr /= np.linalg.norm(gr)
        ac = np.cross(gr, n0)
        tt = P[F[t]].reshape(-1, 3) - m0
        a = tt @ gr
        x = tt @ ac
        y = tt @ n0
        lo, hi = np.percentile(a, [0.5, 99.5])
        xl, xh = np.percentile(x, [0.5, 99.5])
        m1 = m0 + gr * (lo + hi) / 2 + ac * (xl + xh) / 2
        if len(b):
            r = P[F[b]].mean(1) - m1
            b = b[(np.abs(r @ gr) < (hi - lo) / 2) & (np.abs(r @ ac) < (xh - xl) / 2)]
        out.append(
            (
                np.r_[t, b],
                m1,
                gr,
                ac,
                n0,
                ((hi - lo) / 2, (xh - xl) / 2, np.ptp(np.percentile(y, [2, 98])) / 2),
                w.sum(),
                len(np.unique(g[tl == i])),
            )
        )
    return out


def shoot(z, c, s, tex, barkc, size=CELL * 2):
    """one spray seen face on: colour, cover, normal"""
    ids, m, g, a, n, h = s[:6]
    P = z[f"c:{c}:P"][z[f"c:{c}:F"][ids]].astype(float) - m
    lf = z[f"c:{c}:leaf"][ids]
    st = z[f"c:{c}:st"][ids]
    R = np.stack([a, g, n], 1)
    Q = P @ R
    max(h[0], h[1]) * 1.04
    hx, hy = h[1] * 1.04, h[0] * 1.04
    px = np.stack([(Q[..., 0] / hx + 1) / 2 * size, (1 - (Q[..., 1] / hy + 1) / 2) * size, Q[..., 2]], -1)
    e1 = px[:, 1, :2] - px[:, 0, :2]
    e2 = px[:, 2, :2] - px[:, 0, :2]
    ar = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) / 2
    N = np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0])
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    N *= np.sign(N[:, 2:] + 1e-9)
    rng = np.random.default_rng(1)
    cnt = np.maximum(1, rng.poisson(np.minimum(ar * 2.6, 4000) + 0.4))
    cap = 9e6
    if cnt.sum() > cap:
        cnt = np.maximum(1, (cnt * cap / cnt.sum()).astype(int))
    t = np.repeat(np.arange(len(cnt)), cnt)
    u = rng.random((len(t), 2))
    k = u.sum(1) > 1
    u[k] = 1 - u[k]
    w = np.c_[1 - u.sum(1), u]
    p = (px[t] * w[..., None]).sum(1)
    x = np.clip(p[:, 0].astype(int), 0, size - 1)
    y = np.clip(p[:, 1].astype(int), 0, size - 1)
    uv = (st[t] * w[..., None]).sum(1) % 1
    L = tex.shape[0]
    col = np.where(
        lf[t][:, None], tex[((1 - uv[:, 1]) * (L - 1)).astype(int), (uv[:, 0] * (L - 1)).astype(int)], barkc
    )
    o = np.argsort(p[:, 2], kind="stable")
    C = np.zeros((size, size, 3))
    A = np.zeros((size, size))
    D = np.full((size, size), -9.0)
    M = np.zeros((size, size, 3))
    C[y[o], x[o]] = col[o]
    A[y[o], x[o]] = 1
    D[y[o], x[o]] = p[o, 2]
    M[y[o], x[o]] = N[t[o]]
    # leaves behind others stand in their shade
    dm = nd.maximum_filter(D, 13)
    sh = np.clip((dm - D) / (h[2] * 1.1 + 0.03), 0, 1)
    C *= (1 - 0.42 * sh)[..., None]
    hole = (A == 0) & (nd.uniform_filter(A, 3) > 0.6)
    ix = nd.distance_transform_edt(A == 0, return_distances=False, return_indices=True)
    A[hole] = 1
    C = C[ix[0], ix[1]]
    M = M[ix[0], ix[1]]
    r = lambda q: q.reshape(size // 2, 2, size // 2, 2, -1).mean((1, 3))
    return r(C), r(A)[..., 0], r(M)


def main(leafsp, barkc, S, only=None):
    z = np.load(f"flat/{leafsp}.npz")
    tex = np.asarray(Image.open(f"leaf/{leafsp}.png"), float) / 255
    L0 = (tex**2.2).reshape(-1, 3).mean(0)
    g0 = L0 @ [0.21, 0.72, 0.07]
    tl = tex**2.2
    tl = (tl * 0.72 + 0.28 * (tl @ np.array([0.21, 0.72, 0.07]))[..., None]) * (0.135 / g0)
    tex = np.clip(tl, 0, 1) ** (1 / 2.2)
    names = sorted({k.split(":")[1] for k in z.files if k.startswith("c:")})
    names = [n for n in names if "ead" not in n and "ecay" not in n] or names
    al = [(c, s) for c in names for s in sprays(z, c, S)]
    big = [q for q in al if 0.45 * S < max(q[1][5][:2]) * 2 < 2.4 * S] or al
    many = [q for q in big if q[1][7] >= 5]
    big = many if len(many) >= 5 else big
    big.sort(key=lambda q: -q[1][6] / (q[1][5][0] * q[1][5][1] + 0.02) * min(1, max(q[1][5][:2]) * 2 / S))
    pick = []
    used = {}
    for q in big:
        if used.get(q[0], 0) < (3 if len(names) > 3 else 5) and len(pick) < 9:
            pick.append(q)
            used[q[0]] = used.get(q[0], 0) + 1
    B = np.zeros((ATLAS, ATLAS, 3))
    A = np.zeros((ATLAS, ATLAS))
    M = np.zeros((ATLAS, ATLAS, 3))
    M[..., 2] = 1
    cells = []
    for i in range(9):
        c, s = pick[i % len(pick)]
        x0, y0 = (i % 3) * 341 + 1, (i // 3) * 341 + 1
        if i < len(pick):
            got = shoot(z, c, s, tex, np.array(barkc))
        else:
            got = [q[:, ::-1].copy() for q in shoot(z, c, s, tex, np.array(barkc))]
            got[2][..., 0] *= -1
        B[y0 : y0 + CELL, x0 : x0 + CELL], A[y0 : y0 + CELL, x0 : x0 + CELL], M[y0 : y0 + CELL, x0 : x0 + CELL] = got
        cells.append(
            dict(
                uv=[x0 / ATLAS, 1 - (y0 + CELL) / ATLAS, (x0 + CELL) / ATLAS, 1 - y0 / ATLAS],
                half=[float(s[5][0]), float(s[5][1])],
                cover=float(got[1].mean()),
            )
        )
    return B, A, M, cells


if __name__ == "__main__":
    sp, S = sys.argv[1], float(sys.argv[2])
    bark = [0.24, 0.20, 0.16]
    B, A, M, cells = main(sp, bark, S)
    im = np.dstack([B, A])
    Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8), "RGBA").save(f"kit/{sp}_spray.png")
    M /= np.linalg.norm(M, axis=2, keepdims=True) + 1e-9
    Image.fromarray(((M * 0.5 + 0.5) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(
        f"kit/{sp}_spray_n.png"
    )
    json.dump(dict(S=S, cells=cells), open(f"kit/{sp}_spray.json", "w"))
    print(sp, [round(c["cover"], 2) for c in cells])
    bg = np.array([0.62, 0.72, 0.84])
    Image.fromarray((np.clip(B * A[..., None] + bg * (1 - A[..., None]), 0, 1) * 255).astype(np.uint8)).resize(
        (560, 560)
    ).save(f"look/spray_{sp}.png")
