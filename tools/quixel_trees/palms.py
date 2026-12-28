"""The palms and the cabbage tree: scanned Quixel fronds set on trunks in scanned Quixel palm bark.

    python tools/quixel_trees/palms.py                      scans/ -> kit/palmfan, palmfeather, cabbage

Quixel has no grown palm tree, so the fronds and the bark are theirs and the arrangement is ours.
"""

import glob
import json
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from kit import glb

rng = np.random.default_rng(4)
A = 1024
C = 512


def bleed(rgb, a):
    ix = nd.distance_transform_edt(a < 0.5, return_distances=False, return_indices=True)
    return rgb[ix[0], ix[1]]


def tone(im, lum=0.12, sat=0.75):
    a = np.asarray(im, float) / 255
    rgb, al = a[..., :3] ** 2.2, a[..., 3]
    k = al > 0.6
    w = np.array([0.21, 0.72, 0.07])
    rgb = rgb * sat + (1 - sat) * (rgb @ w)[..., None]
    rgb *= lum / max(1e-4, (rgb[k] @ w).mean())
    return np.clip(bleed(np.clip(rgb, 0, 1) ** (1 / 2.2), al), 0, 1), al


def atlas(cells, path):
    B = np.zeros((A, A, 3))
    L = np.zeros((A, A))
    uv = []
    for i, im in enumerate(cells):
        x, y = (i % 2) * C, (i // 2) * C
        q = Image.new("RGBA", (C, C))
        w, h = im.size
        s = min((C - 8) / w, (C - 8) / h)
        im = im.resize((int(w * s), int(h * s)), Image.LANCZOS)
        q.paste(im, ((C - im.size[0]) // 2, C - 4 - im.size[1]))
        r, a = tone(q)
        B[y : y + C, x : x + C] = r
        L[y : y + C, x : x + C] = a
        uv.append((x / A, 1 - (y + C) / A, (x + C) / A, 1 - y / A))
    Image.fromarray((np.dstack([B, L]) * 255).astype(np.uint8), "RGBA").save(path + "_leaf.png")
    Image.new("RGB", (64, 64), (128, 128, 255)).save(path + "_leaf_n.png")
    return uv


def tex(d):
    return Image.open(glob.glob(f"scans/{d}/Textures/*2K_B-O.png")[0]).convert("RGBA")


class M:
    def __init__(s):
        s.V = []
        s.N = []
        s.U = []
        s.C = []
        s.I = []
        s.n = 0

    def add(s, V, N, U, C, I):
        s.V.append(V)
        s.N.append(N)
        s.U.append(U)
        s.C.append(C)
        s.I.append(np.asarray(I) + s.n)
        s.n += len(V)

    def out(s):
        return tuple(np.concatenate(a) for a in (s.V, s.N, s.U, s.C, s.I))


def trunk(m, h, r0, r1, sides, rows, bend, tile):
    t = np.linspace(0, 1, rows)
    a = np.linspace(0, 2 * np.pi, sides + 1)
    r = r1 + (r0 - r1) * np.exp(-t * 5)
    r[0] *= 1.12
    cx = bend * t**2
    V = np.stack(
        [cx[:, None] + r[:, None] * np.cos(a), (t[:, None] * h * np.ones_like(a)), r[:, None] * np.sin(a)], -1
    ).reshape(-1, 3)
    N = np.stack(
        [np.cos(a) * np.ones((rows, 1)), np.zeros((rows, sides + 1)), np.sin(a) * np.ones((rows, 1))], -1
    ).reshape(-1, 3)
    U = np.stack(
        [
            np.ones((rows, 1)) * np.linspace(0, max(1, round(2 * np.pi * r1 / tile)), sides + 1),
            t[:, None] * h / tile * np.ones_like(a),
        ],
        -1,
    ).reshape(-1, 2)
    c = np.clip(0.75 + 0.3 * (1 - t[:, None] ** 8 * 0.6) * np.ones_like(a), 0, 1).reshape(-1, 1).repeat(3, 1)
    k = sides + 1
    I = [
        q
        for i in range(rows - 1)
        for j in range(sides)
        for q in (i * k + j, (i + 1) * k + j, (i + 1) * k + j + 1, i * k + j, (i + 1) * k + j + 1, i * k + j + 1)
    ]
    m.add(V, N, U, c, I)
    return np.array([bend, h, 0])


def frond(m, top, az, up, L, W, droop, uv, col, seg, cols, fold=0.18):
    """a frond leaving ``top`` at ``up`` radians over level, falling as it goes"""
    d = np.array([np.cos(az), 0, np.sin(az)])
    sd = np.array([-np.sin(az), 0, np.cos(az)])
    p = top.copy()
    an = up
    P = [p.copy()]
    D = []
    for i in range(seg):
        v = d * np.cos(an) + np.array([0, 1, 0]) * np.sin(an)
        D.append(v)
        p = p + v * L / seg
        P.append(p.copy())
        an -= droop / seg
    D.append(D[-1])
    q = np.linspace(-1, 1, cols)
    V = []
    N = []
    U = []
    for i, (p, v) in enumerate(zip(P, D)):
        n = np.cross(sd, v)
        n *= np.sign(n[1] + 1e-9) if abs(n[1]) > 0.05 else 1
        for a in q:
            V.append(p + sd * a * W / 2 - n * abs(a) * W * fold)
            w = n * 0.75 + np.array([0, 0.35, 0]) + d * 0.1 + sd * a * 0.2
            N.append(w / np.linalg.norm(w))
            U.append((uv[0] + (uv[2] - uv[0]) * (a + 1) / 2, uv[1] + (uv[3] - uv[1]) * i / seg))
    c = np.array([np.asarray(col) * (0.62 + 0.45 * i / seg) for i in range(seg + 1) for _ in q])
    I = [
        z
        for i in range(seg)
        for j in range(cols - 1)
        for z in (
            i * cols + j,
            i * cols + j + 1,
            (i + 1) * cols + j + 1,
            i * cols + j,
            (i + 1) * cols + j + 1,
            (i + 1) * cols + j,
        )
    ]
    m.add(np.array(V), np.array(N), np.array(U), c, I)


def crown(m, top, n, L, W, lo, hi, droop, uv, far, cols=3, seg=6, green=(1, 1, 1), dead=0):
    n = int(n * (0.62 if far else 1))
    k = 1.35 if far else 1
    for i in range(n):
        f = (i + 0.5) / n
        up = hi + (lo - hi) * f**0.8
        s = rng.uniform(0.88, 1.1)
        c = np.array(green) * rng.uniform(0.85, 1.12) * (1.05 - 0.28 * f)
        frond(
            m,
            top + np.array([0, -0.12 * f * L * 0.4, 0]),
            i * 2.39996 + rng.uniform(-0.15, 0.15),
            up,
            L * s * (1 - 0.12 * (1 - f)),
            W * s * k,
            droop * (1.15 - 0.5 * (1 - f)),
            uv[rng.integers(len(uv))],
            c,
            3 if far else seg,
            2 if far else cols,
            0 if far else 0.18,
        )
    for i in range(int(dead * (0.5 if far else 1))):
        frond(
            m,
            top + np.array([0, -0.35 - rng.random() * 0.9, 0]),
            i * 2.39996,
            -1.15 - rng.random() * 0.3,
            L * 0.8,
            W * 0.75 * k,
            0.25,
            uv[rng.integers(len(uv))],
            np.array([1.15, 0.80, 0.52]) * rng.uniform(0.55, 0.85),
            2,
            2,
            0,
        )


def make(kid, cells, barkscan, shapes, desc):
    uv = atlas(cells, f"kit/{kid}")
    F = {}
    for a, b in (("BaseColor", ""), ("Normal", "_n")):
        Image.open(glob.glob(f"scans/{barkscan}_1k/*{a}.jpg")[0]).convert("RGB").resize(
            (512, 512), Image.LANCZOS
        ).save(f"kit/{kid}_bark{b}.jpg", quality=88)
    for name, fn in shapes.items():
        form = {}
        for tier in ("near", "far"):
            global rng
            rng = np.random.default_rng(len(name) * 7 + len(kid))
            lm, bm = M(), M()
            fn(lm, bm, uv, tier == "far")
            form[tier + ":leaves"] = lm.out()
            form[tier + ":bark"] = bm.out()
        v = form["near:leaves"][0]
        F[name] = dict(
            form=form,
            height=float(v[:, 1].max()),
            width=float(2 * np.percentile(np.hypot(v[:, 0], v[:, 2]), 97)),
            clear=float(v[:, 1].min()),
        )
    glb(f"kit/{kid}.glb", F, None)
    R = {
        n: dict(
            height=round(f["height"], 2),
            width=round(f["width"], 2),
            clear=round(f["clear"], 2),
            tris={p: len(q[4]) // 3 for p, q in f["form"].items()},
        )
        for n, f in F.items()
    }
    json.dump(R, open(f"kit/{kid}.json", "w"), indent=1)
    print(kid, R)


fan = tex("chinese_fan_palm_ud4geejja_ue_mid")
k = 2048 / 1100
cr = lambda b: fan.crop(tuple(int(v * k) for v in b))
stem = cr((773, 540, 783, 960))


def alone(im):
    a = np.asarray(im).copy()
    l, n = nd.label(nd.binary_dilation(a[..., 3] > 90, iterations=2))
    if n > 1:
        a[..., 3] = np.where(l == 1 + np.argmax(nd.sum(np.ones(l.shape), l, range(1, n + 1))), a[..., 3], 0)
    return Image.fromarray(a, "RGBA")


def withstem(im, share=0.36):
    im = alone(im)
    w, h = im.size
    H = int(h / (1 - share))
    o = Image.new("RGBA", (w, H))
    s = stem.resize((max(6, w // 34), H - h + h // 12))
    o.paste(s, (w // 2 - s.size[0] // 2, h - h // 12), s)
    o.alpha_composite(im)
    return o


def centred(im, bx):  # the blade's own base brought to the middle
    w, h = im.size
    half = max(bx, w - bx)
    o = Image.new("RGBA", (2 * half, h))
    o.paste(im, (half - bx, 0))
    return o


A1 = centred(cr((438, 8, 634, 264)), int(107 * k))
D1 = cr((222, 150, 484, 528)).rotate(-90, expand=True)
D1 = centred(D1, int((528 - 325) * k))
C1 = cr((194, 540, 549, 1086)).rotate(-90, expand=True)
C1 = centred(C1, int((1086 - 815) * k))
E1 = cr((733, 150, 926, 430)).rotate(-90, expand=True)
E1 = centred(E1, int((430 - 287) * k))


def fanpalm(h, r, n, L, dead):
    return lambda l, b, uv, far: crown(
        l,
        trunk(b, h, r * 1.5, r, 8 if far else 14, 4 if far else 12, h * 0.03, 0.9),
        n,
        L,
        L * 0.80,
        -0.75,
        1.25,
        0.9,
        uv,
        far,
        3,
        5,
        (1, 1, 0.95),
        dead,
    )


if __name__ == "__main__":
    make(
        "palmfan",
        [withstem(q) for q in (A1, D1, C1, E1)],
        "palm_bark_th5kbavk",
        {
            "a-natural": fanpalm(4.6, 0.16, 34, 1.5, 14),
            "b-natural": fanpalm(9.5, 0.17, 40, 1.7, 30),
            "c-natural": fanpalm(16, 0.19, 44, 1.8, 46),
        },
        "",
    )
    t = tex("tropical_palm_rkqjj_ue_mid")
    q = 2048 / 480
    tr = lambda b: t.crop(tuple(int(v * q) for v in b))

    def feather(h, r, n, L, W, lo, droop, rt):
        return lambda l, b, uv, far: crown(
            l,
            trunk(b, h, r * rt, r, 8 if far else 14, 4 if far else 12, h * 0.02, 1.1),
            n,
            L,
            W,
            lo,
            1.3,
            droop,
            uv,
            far,
            3,
            7,
            (0.95, 1, 0.95),
            0,
        )

    # (cells as on the picture, 480 across: each with its stalk down)
    make(
        "palmfeather",
        [*(alone(tr(b)) for b in ((3, 2, 152, 236), (335, 2, 470, 234), (196, 254, 320, 474), (328, 254, 474, 480)))],
        "palm_bark_tiglajzdy",
        {
            "date-natural": feather(5.2, 0.38, 64, 3.3, 1.15, -0.55, 1.25, 1.15),
            "datetall-natural": feather(10, 0.36, 64, 3.6, 1.2, -0.55, 1.25, 1.2),
            "queen-natural": feather(6, 0.14, 17, 2.7, 1.2, -0.25, 1.7, 1.6),
            "queentall-natural": feather(11, 0.16, 19, 3.0, 1.3, -0.25, 1.7, 1.7),
        },
        "",
    )
    al = tex("alexandra_palm_ukgkcilia_ue_mid")

    def straps(js):  # a tuft of the scanned blades, side by side
        # a fan of the scanned blades from one point at the foot
        o = Image.new("RGBA", (620, 820))
        js = sorted(js, key=lambda b: b[3] - b[1])
        js = js[::2] + js[1::2][::-1]
        for j, (x0, y0, x1, y1) in enumerate(js):
            m = alone(al.crop(tuple(int(v * q) for v in (x0, y0, x1, y1))))
            m = m.resize((46, int(640 + 90 * np.sin((j + 0.5) / len(js) * np.pi))), Image.LANCZOS)
            c = Image.new("RGBA", (620, 820))
            c.paste(m, (310 - 23, 812 - m.size[1]))
            o.alpha_composite(c.rotate(-(j - (len(js) - 1) / 2) * 7.5, center=(310, 860), resample=Image.BICUBIC))
        return o

    B = [
        (28, 20, 40, 194),
        (61, 10, 73, 180),
        (90, 8, 104, 184),
        (166, 8, 180, 176),
        (204, 14, 218, 186),
        (224, 8, 236, 140),
        (158, 150, 170, 330),
        (186, 146, 200, 320),
        (258, 40, 272, 214),
        (340, 20, 352, 190),
    ]

    def cabbage(h, heads, L, r):
        def f(l, b, uv, far):
            top = trunk(b, h * 0.62, r * 1.5, r, 8 if far else 12, 4 if far else 8, 0, 0.7)
            for i in range(heads):
                a = i * 2.4 + 0.4
                e = top + np.array(
                    [
                        np.cos(a) * h * 0.13 * (heads > 1),
                        h * (0.30 - 0.07 * (i % 3)),
                        np.sin(a) * h * 0.13 * (heads > 1),
                    ]
                )
                p0, p1 = top - np.array([0, 0.05, 0]), e
                dr = p1 - p0
                ln = np.linalg.norm(dr)
                sd = 7
                ang = np.linspace(0, 2 * np.pi, sd + 1)
                x = np.cross(dr / ln, [0, 0, 1.0])
                x /= np.linalg.norm(x)
                y = np.cross(dr / ln, x)
                ring = [p + (x * np.cos(t) + y * np.sin(t)) * r * s for p, s in ((p0, 0.85), (p1, 0.55)) for t in ang]
                nn = [(x * np.cos(t) + y * np.sin(t)) for _ in (0, 1) for t in ang]
                b.add(
                    np.array(ring),
                    np.array(nn),
                    np.array([(t / 6.283, s * ln / 0.7) for s in (0, 1) for t in ang]),
                    np.full((2 * (sd + 1), 3), 0.85),
                    [z for j in range(sd) for z in (j, j + sd + 1, j + sd + 2, j, j + sd + 2, j + 1)],
                )
                crown(l, e, 30, L, L * 0.75, -0.9, 1.45, 0.55, uv, far, 3, 3, (1, 1, 0.95), 0)

        return f

    make(
        "cabbage",
        [straps([B[(i + j * 3) % 10] for j in range(7)]) for i in range(4)],
        "palm_bark_tiglajzdy",
        {
            "a-natural": cabbage(3.6, 1, 0.95, 0.10),
            "b-natural": cabbage(5.6, 4, 1.0, 0.13),
            "c-natural": cabbage(8.2, 6, 1.05, 0.18),
        },
        "",
    )
