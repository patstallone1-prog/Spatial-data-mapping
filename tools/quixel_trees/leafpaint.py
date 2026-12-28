"""A tree's leaf picture: Quixel's scanned leaves fitted, width by width, into its own leaf outlines.

    python tools/quixel_trees/leafpaint.py <tree>...        flat/<tree>.npz, scans/ -> leaf/<tree>.png

The Megaplants files come without their pictures, so each outline the tree's leaves are cut from is
filled with a scanned leaf (Megascans Assorted, Hazel and Oak Leaves), its midrib laid on the outline's.
"""

import sys
import glob
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

N = 1024
SC = {
    "ovate": "assorted_leaves_ojiow2_2k",
    "long": "assorted_leaves_ojiok2_2k",
    "mixed": "assorted_leaves_ojckr2_2k",
    "hazel": "hazel_leaves_qgumr2_2k",
    "oak": "oak_leaves_qgkqp2_2k",
}


def scan(k):
    d = "scans/" + SC[k]
    B = np.asarray(Image.open(glob.glob(d + "/*BaseColor.jpg")[0]).convert("RGB"), float) / 255
    O = np.asarray(Image.open(glob.glob(d + "/*Opacity.jpg")[0]).convert("L")) > 128
    l, n = nd.label(O)
    out = []
    for i, s in enumerate(nd.find_objects(l), 1):
        m = l[s] == i
        if m.sum() < 6000:
            continue
        out.append((B[s], m))
    return sorted(out, key=lambda a: -a[1].sum())


def frame(m, pts=None):
    """axis coords of a mask: along 0..1 from the stalk end, across -1..1 of the local half width"""
    y, x = np.nonzero(m)
    p = np.c_[x, y].astype(float)
    c = p.mean(0)
    u, s, vt = np.linalg.svd(p - c, full_matrices=False)
    a = vt[0]
    b = np.array([-a[1], a[0]])
    t = (p - c) @ a
    w = (p - c) @ b
    lo, hi = t.min(), t.max()
    k = np.clip(((t - lo) / (hi - lo + 1e-6) * 64).astype(int), 0, 63)
    mn = np.full(64, 1e9)
    mx = np.full(64, -1e9)
    np.minimum.at(mn, k, w)
    np.maximum.at(mx, k, w)
    wd = mx - mn
    head, tail = wd[:10].mean(), wd[-10:].mean()
    if tail < head:
        t = -t
        lo, hi = -hi, -lo
        k = 63 - k
        mn = mn[::-1]
        mx = mx[::-1]
    return y, x, (t - lo) / (hi - lo + 1e-6), k, w, mn, mx


def fit(im, m, scanleaf, out):
    B, sm = scanleaf
    y, x, t, k, w, mn, mx = frame(m)
    v = (w - (mx[k] + mn[k]) / 2) / np.maximum(2, (mx[k] - mn[k]) / 2)
    sy, sx, st, sk, sw, smn, smx = frame(sm)
    sv = (sw - (smx[sk] + smn[sk]) / 2) / np.maximum(2, (smx[sk] - smn[sk]) / 2)
    G = np.zeros((96, 64, 3))
    C = np.zeros((96, 64))
    gi = (np.clip((st * 95.99).astype(int), 0, 95), np.clip(((sv * 0.94 + 1) / 2 * 63.99).astype(int), 0, 63))
    np.add.at(G, gi, B[sy, sx])
    np.add.at(C, gi, 1)
    idx = nd.distance_transform_edt(C == 0, return_distances=False, return_indices=True)
    G = (G / np.maximum(C, 1)[..., None])[idx[0], idx[1]]
    q = np.stack([t * 95, (np.clip(v, -1, 1) * 0.94 + 1) / 2 * 63])
    for c in range(3):
        out[y, x, c] = nd.map_coordinates(G[..., c], q, order=1, mode="nearest")


def mask(n):
    z = np.load(f"flat/{n}.npz")
    im = Image.new("L", (N, N))
    q = ImageDraw.Draw(im)
    for k in z.files:
        if k.startswith("c:") and k.endswith(":leaf"):
            L = z[k]
            if not L.any():
                continue
            t = z[k[:-5] + ":st"][L]
            t = t[np.random.default_rng(0).permutation(len(t))[:60000]]
            for a in t:
                if np.ptp(a, 0).max() < 0.5:
                    q.polygon([(p[0] * N, (1 - p[1]) * N) for p in a], fill=255)
    m = np.asarray(im) > 0
    return nd.binary_closing(m, iterations=2) | m


RECIPE = {
    "japanese_medlar": (["long"], [0], (0.80, 0.86, 0.72)),
    "norway_maple": (["mixed"], None, (0.92, 0.98, 0.9)),
    "european_beech": (["ovate"], [0, 1, 5], (0.86, 0.92, 0.84)),
    "european_aspen": (["hazel"], [0, 1, 2], (0.95, 1, 0.92)),
    "silver_birch": (["hazel"], [4, 5, 6], (0.95, 1, 0.9)),
    "black_alder": (["hazel"], [0, 1, 3], (0.72, 0.82, 0.72)),
    "goat_willow": (["long"], [0], (0.82, 0.88, 0.9)),
    "yoshino_cherry": (["ovate"], [2, 3], (0.9, 0.95, 0.85)),
    "rowan_saplings": (["long"], [0], (0.88, 0.94, 0.85)),
    "european_spindle": (["ovate"], [0, 1, 5], (0.62, 0.74, 0.66)),
    "english_oak": (["oak"], [0, 1, 2], (0.75, 0.83, 0.72)),
    "common_hazel": (["hazel"], [0, 1, 2], (0.9, 0.95, 0.9)),
}


def paint(n):
    rng = np.random.default_rng(3)
    out = np.zeros((N, N, 3))
    m = mask(n)
    if n in ("aleppo_pine", "baltic_pine"):
        base = np.array([0.20, 0.27, 0.12] if n[0] == "a" else [0.17, 0.25, 0.13])
        out[:] = base
        nz = nd.gaussian_filter(rng.normal(size=(N, N)), 3)
        out *= 1 + 0.9 * nz[..., None]
        out = np.clip(out, 0, 1)
    else:
        ks, pick, mul = RECIPE[n]
        S = [s for k in ks for s in scan(k)]
        S = [S[i] for i in pick if i < len(S)] if pick else [S[0]]
        l0, c = nd.label(nd.binary_erosion(m, iterations=9 if n == "japanese_medlar" else 1))
        ix = nd.distance_transform_edt(l0 == 0, return_distances=False, return_indices=True)
        l = l0[ix[0], ix[1]] * m
        j = 0
        mean = np.concatenate([s[0][s[1]] for s in S]).mean(0)
        out[:] = mean * 0.9
        for i, s in enumerate(nd.find_objects(l), 1):
            mm = l[s] == i
            a = mm.sum()
            if a < 900:
                continue
            o = out[s]
            if n == "norway_maple":
                nz = nd.gaussian_filter(rng.normal(size=mm.shape), 6)
                nz /= nz.std() + 1e-6
                o[mm] = (mean * np.array([0.85, 1, 0.7]) * (1 + 0.07 * nz[..., None]))[mm]
                dt = nd.distance_transform_edt(mm)
                fat = dt > 8
                y, x = np.nonzero(fat)
                if len(y) > 50:
                    py, px = np.nonzero(mm & ~nd.binary_dilation(nd.binary_opening(mm, iterations=7), iterations=3))
                    c0 = np.array([x.mean(), y.mean()])
                    far = np.array([px.mean(), py.mean()]) if len(px) else c0 + [0, 60]
                    d = (far - c0) / (np.linalg.norm(far - c0) + 1e-6)
                    R = np.sqrt(fat.sum() / np.pi)
                    b = c0 + d * R * 0.7
                    L = Image.new("L", mm.shape[::-1])
                    q = ImageDraw.Draw(L)
                    an = np.arctan2(-d[1], -d[0])
                    for g in (-1.35, -0.68, 0, 0.68, 1.35):
                        q.line(
                            [tuple(b), tuple(b + R * 2 * np.array([np.cos(an + g), np.sin(an + g)]))],
                            fill=255,
                            width=4,
                        )
                    v = np.asarray(L.filter(ImageFilter.GaussianBlur(1.2)), float) / 255 * mm
                    o += v[..., None] * (np.array([0.70, 0.75, 0.45]) - o) * 0.55
            else:
                fit(None, mm, S[j % len(S)], o)
                j += 1
            o[mm] *= np.array(mul) * (1 + rng.uniform(-0.07, 0.07))
        # (stalks and anything between: the leaf's own edge colour carried outward)
        big = nd.binary_opening(m, iterations=2)
        idx = nd.distance_transform_edt(~big, return_distances=False, return_indices=True)
        out = out[idx[0], idx[1]]
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(f"leaf/{n}.png")
    sh = out * np.where(m, 1, 0.25)[..., None]
    return Image.fromarray((np.clip(sh, 0, 1) * 255).astype(np.uint8)).resize((300, 300))


if __name__ == "__main__":
    for n in sys.argv[1:]:
        paint(n).save(f"look/leaf_{n}.png")
