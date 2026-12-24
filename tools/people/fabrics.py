"""The one sheet of cloths everybody's tailored clothes are cut from (tailor.py).

``python fabrics.py <folder>`` writes wear_c.png (its light and dark, and the colour of what is never dyed:
buttons, zips, white stripes), wear_n.png (its folds, seams and stitches) and wear_life.png (red: shade that
stays; green: how rough; blue: how far it takes the colour a person is given). 4096 across, 16 cloths.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

np.seterr(over="ignore")
TOPS = ("tee", "stripe", "oxford", "plaid", "pique", "knit", "cardigan", "fleece", "denim", "puffer", "wool", "track")
BOTTOMS = ("jeans", "darkjeans", "chino", "slacks", "jogger", "cord", "pleat", "skirt")
PLAIN = "tee"
TILE, SHEET, PAD = 1024, 4096, 6
#: Where on a cloth's tile each part of a garment lies: left, top, right, bottom.
PARTS = {"body": (0, 0, 1024, 614), "arm": (0, 622, 1024, 950), "trim": (0, 958, 1024, 1024)}


def box_of(cloth: str, part: str) -> tuple[int, int, int, int]:
    if cloth in TOPS:
        k, (x0, y0, x1, y1) = TOPS.index(cloth), PARTS[part]
    else:
        i = BOTTOMS.index(cloth)
        k, (x0, y0, x1, y1) = len(TOPS) + i // 2, (0, 512 * (i % 2), 1024, 512 * (i % 2) + 506)
    ox, oy = (k % 4) * TILE, (k // 4) * TILE
    return ox + x0, oy + y0, ox + x1, oy + y1


def spot_of(cloth: str, part: str):
    """(u, v) in a part of a garment, 0..1 each way, to its place on the sheet."""
    x0, y0, x1, y1 = box_of(cloth, part)

    def place(u, v):
        return np.stack([(x0 + PAD + np.clip(u, 0, 1) * (x1 - x0 - 2 * PAD)) / SHEET, (y0 + PAD + np.clip(v, 0, 1) * (y1 - y0 - 2 * PAD)) / SHEET], -1)
    return place


def soft(v: np.ndarray, rx: int, ry: int | None = None) -> np.ndarray:
    for ax, r in ((1, rx), (0, rx if ry is None else ry)):
        if r < 1:
            continue
        for _ in range(3):
            pad = [(r + 1, r) if a == ax else (0, 0) for a in range(2)]
            c = np.cumsum(np.pad(v, pad, mode="wrap" if ax == 1 else "edge"), axis=ax, dtype=np.float64)
            n = v.shape[ax]
            v = (np.take(c, range(2 * r + 1, 2 * r + 1 + n), ax) - np.take(c, range(n), ax)) / (2 * r + 1)
    return v


class Part:
    """One part of a cloth being drawn: heights in millimetres, light and dark, own colours, dye and roughness."""
    def __init__(self, cloth: str, part: str, wide: float, high: float, seed: int):
        x0, y0, x1, y1 = self.box = box_of(cloth, part)
        self.w, self.h = x1 - x0, y1 - y0
        v, u = np.mgrid[0:self.h, 0:self.w].astype(np.float64)
        self.u, self.v = (u - PAD) / (self.w - 2 * PAD), (v - PAD) / (self.h - 2 * PAD)
        self.x, self.y = self.u * wide, self.v * high       # (millimetres)
        self.mm = (wide / self.w, high / self.h)
        self.rng = np.random.default_rng(seed)
        self.up, self.lum = np.zeros((self.h, self.w)), np.full((self.h, self.w), 0.92)
        self.own, self.dye, self.rough = np.ones((self.h, self.w, 3)), np.ones((self.h, self.w)), np.full((self.h, self.w), 0.86)

    def noise(self, rx: float, ry: float) -> np.ndarray:
        """Smooth noise whose lumps are about that many millimetres across and down."""
        a = soft(self.rng.normal(size=(self.h, self.w)), max(int(rx / self.mm[0] / 2), 0), max(int(ry / self.mm[1] / 2), 0))
        return a / (a.std() + 1e-9)

    def hang(self, deep: float, rx: float = 46, ry: float = 170) -> None:
        a = self.noise(rx, ry)
        self.up += deep * (np.sign(a) * np.abs(a) ** 1.3) * 0.55

    def seam(self, d: np.ndarray, where=1.0, deep: float = 0.7, stitch=None, off: float = 5.0, run=None) -> None:
        """A seam along d = 0 (millimetres off it): a groove, cloth puckered beside it, and stitches if coloured."""
        self.up -= deep * np.exp(-(d / 1.6) ** 2) * where
        self.up += 0.35 * deep * np.exp(-((np.abs(d) - 5) / 4) ** 2) * where
        self.lum *= 1 - 0.18 * np.exp(-(d / 1.8) ** 2) * where
        if stitch is not None:
            dash = 1.0 if run is None else (np.sin(run * 2 * np.pi / 4.2) > -0.35)
            on = np.exp(-((np.abs(d) - off) / 0.9) ** 4) * where * dash
            self.colour(on * 0.85, stitch)
            self.up += 0.25 * on

    def colour(self, how: np.ndarray, rgb, rough: float | None = None) -> None:
        how = np.clip(how, 0, 1)
        self.own = self.own * (1 - how[..., None]) + np.array(rgb) * how[..., None]
        self.lum = self.lum * (1 - how) + how
        self.dye *= 1 - how
        if rough is not None:
            self.rough = self.rough * (1 - how) + rough * how

    def button(self, x: float, y: float, r: float, rgb=(0.86, 0.83, 0.76), rough: float = 0.4) -> None:
        d = np.hypot(np.minimum(np.abs(self.x - x), np.abs(np.abs(self.x - x) - self.x.max())), self.y - y)
        on = 1 / (1 + np.exp((d - r) * 2.5))
        self.colour(on, rgb, rough)
        self.up += 1.1 * on - 0.5 * np.exp(-(d / (r * 0.35)) ** 2)
        self.lum *= 1 - 0.35 * np.exp(-((d - r - 1) / 1.6) ** 2)

    def patch(self, x0, x1, y0, y1, deep: float = 0.9, stitch=None, point: float = 0.0) -> None:
        """A pocket sewn on: a step up at its edges, stitched just inside."""
        low = y1 + point * (1 - np.abs(self.x - (x0 + x1) / 2) / ((x1 - x0) / 2))
        d = np.minimum(np.minimum(self.x - x0, x1 - self.x), np.minimum(self.y - y0, low - self.y))
        inside = 1 / (1 + np.exp(-d * 1.6))
        self.up += deep * inside
        self.lum *= 1 - 0.22 * np.exp(-((d + 1) / 1.8) ** 2)
        self.lum *= 1 - 0.10 * np.exp(-((self.y - y0) / 5) ** 2) * inside
        if stitch is not None:
            self.colour(np.exp(-((d - 3.2) / 0.8) ** 4) * 0.8, stitch)


OCHRE, WHITE, STEEL, DARK = (0.62, 0.42, 0.18), (0.90, 0.89, 0.85), (0.55, 0.55, 0.56), (0.10, 0.10, 0.11)


def rib(p: Part, d: np.ndarray, where: np.ndarray, step: float = 5.0) -> None:
    p.up += 0.8 * np.sin(d * 2 * np.pi / step) * where
    p.lum *= 1 + 0.10 * (np.sin(d * 2 * np.pi / step) - 0.4) * where


def front(p: Part) -> np.ndarray:
    """Millimetres from the middle of the front, less than nothing to one side."""
    return np.where(p.x > p.x.max() / 2, p.x - p.x.max(), p.x)


def weave(p: Part, cloth: str, part: str) -> None:
    """The cloth itself, before it is made into anything."""
    along, across = (p.y, p.x) if part == "body" else (p.x, p.y)
    if cloth in ("knit", "cardigan"):
        a, b = across / 7.2, along / 6.0
        q = np.abs(a % 1 - 0.5)
        loop = np.cos((b + q * 1.1) * 2 * np.pi) * 0.5 + 0.5
        p.up += 1.1 * loop * np.clip(1 - (q - 0.25) ** 2 * 14, 0, 1) - 0.9 * np.exp(-((q - 0.5) / 0.09) ** 2)
        p.lum *= 0.80 + 0.22 * loop * np.clip(1.2 - 3 * np.abs(q - 0.25), 0, 1)
        p.rough += 0.06
    elif cloth in ("denim", "jeans", "darkjeans"):
        t = np.sin((along + across) * 2 * np.pi / 3.2)
        p.lum *= 0.95 + 0.05 * t + 0.035 * p.noise(2, 24)
        p.up += 0.05 * t
    elif cloth == "pique":
        t = np.sin(p.x * 2 * np.pi / 3.6) * np.sin(p.y * 2 * np.pi / 3.6)
        p.lum *= 0.96 + 0.05 * t
        p.up += 0.10 * t
    elif cloth == "cord":
        rib(p, p.y, np.ones_like(p.y), 4.4)
    elif cloth in ("wool", "fleece"):
        p.lum *= 1 + 0.035 * p.noise(3, 3) + 0.03 * p.noise(12, 12)
        p.up += 0.10 * p.noise(3, 3)
        p.rough += 0.06
    elif cloth in ("puffer", "track"):
        p.rough -= 0.30 if cloth == "puffer" else 0.24
        p.lum *= 1 + 0.02 * p.noise(6, 6)
    else:
        p.lum *= 1 + 0.018 * p.noise(2.2, 2.2) + 0.018 * p.noise(9, 9)
    if cloth == "stripe":
        s = (along % 34) / 34
        p.colour(1 / (1 + np.exp((np.abs(s - 0.5) - 0.24) * 90)), WHITE)
    if cloth == "plaid":
        def band(q, step, at, wide):
            return 1 / (1 + np.exp((np.abs((q / step - at + 0.5) % 1 - 0.5) - wide) * 150))
        p.lum *= 0.86
        for q in (across, along):
            p.lum *= 1 - 0.36 * band(q, 74, 0.3, 0.14) - 0.12 * band(q, 74, 0.72, 0.05)
            p.colour(band(q, 74, 0.55, 0.014) * 0.6, WHITE)
        p.lum *= 0.97 + 0.03 * np.sin((along + across) * 2 * np.pi / 3)


def body(cloth: str) -> Part:
    p = Part(cloth, "body", 1100, 800, 11 + TOPS.index(cloth))
    f, side, far = front(p), np.abs(np.abs(p.x - 550) - 275), p.y.max()
    weave(p, cloth, "body")
    p.hang({"puffer": 0.6, "knit": 2.0, "cardigan": 2.0, "wool": 1.3, "denim": 1.6, "fleece": 2.6, "track": 2.8}.get(cloth, 2.4))
    # Drags from the armpits across the chest and back.
    for s in (275, 825):
        q = (p.x - s) * 0.8 + (p.y - 250) * (0.55 if s == 275 else -0.55)
        p.up += 1.1 * np.sin(q / 13) * np.exp(-(((p.x - s) / 120) ** 2) - ((p.y - 330) / 110) ** 2)
    if cloth != "puffer":
        p.seam(side, np.clip((p.y - 260) / 30, 0, 1), 0.6)
    hem = far - p.y
    if cloth in ("tee", "stripe", "pique"):
        p.seam(hem - 20, deep=0.25)
        p.seam(p.y - 26, np.ones_like(p.y), 0.35)
    if cloth in ("knit", "cardigan", "fleece", "track"):
        r = 1 / (1 + np.exp(-(58 - hem) * 0.6))
        rib(p, p.x, r)
        p.seam(hem - 60, deep=0.9)
    if cloth in ("oxford", "plaid", "denim", "cardigan", "wool", "pique"):
        wide = {"pique": 15, "wool": 0, "cardigan": 17}.get(cloth, 16)
        reach = 230 if cloth == "pique" else far
        on = np.clip((reach - p.y) / 3, 0, 1)
        if wide:
            p.up += 0.9 / (1 + np.exp((np.abs(f) - wide) * 1.4)) * on
            p.seam(np.abs(f) - wide, on, 0.6, OCHRE if cloth == "denim" else None, 4)
            p.lum *= 1 - 0.30 * np.exp(-((f + wide) / 2.4) ** 2) * on
        every = {"pique": 62, "wool": 110, "cardigan": 98, "denim": 104}.get(cloth, 82)
        for k in range(12):
            y = {"wool": 420, "cardigan": 235, "pique": 92}.get(cloth, 58) + k * every
            if y > min(reach, far) - 34 or (cloth == "wool" and k > 1):
                break
            p.button(24 if cloth == "wool" else 0, y, {"wool": 11, "cardigan": 9, "denim": 8}.get(cloth, 5.6), {"wool": DARK, "cardigan": (0.32, 0.22, 0.14), "denim": (0.60, 0.45, 0.26)}.get(cloth, (0.90, 0.88, 0.82)))
    if cloth in ("oxford", "plaid"):
        p.patch(72, 178, 300, 412, 0.8, None, 14)
        if cloth == "plaid":
            p.patch(1100 - 178, 1100 - 72, 300, 412, 0.8, None, 14)
        p.seam(p.y - 210, np.clip((np.abs(p.x - 550) - 0) / 9, 0, 1) * (np.abs(p.x - 550) < 250), 0.6)
        p.seam(hem - 12, deep=0.35)
    if cloth == "denim":
        p.lum *= 1 + 0.10 * p.noise(60, 90) * 0.6
        for s in (1, -1):
            c = 125 if s == 1 else 975
            p.patch(c - 58, c + 58, 305, 425, 1.0, OCHRE, 18)
            p.patch(c - 60, c + 60, 292, 330, 1.0, OCHRE, 20)
            p.button(c, 336, 6.5, (0.60, 0.45, 0.26))
            p.seam(p.x - (c + s * -62 + (p.y - 420) * s * 0.10), np.clip((p.y - 430) / 10, 0, 1) * np.clip((hem - 52) / 5, 0, 1), 0.7, OCHRE, 4)
        p.seam(p.y - 292, 1.0, 0.8, OCHRE, 4)
        p.seam(hem - 50, 1.0, 0.9, OCHRE, 5)
    if cloth == "fleece":
        wide = 168 + 0.0 * p.y
        d = np.minimum(np.minimum(wide - np.abs(f) - np.clip((560 - p.y) / 105, 0, 1) * 46, p.y - 455), hem - 60)
        p.up += 1.6 / (1 + np.exp(-d * 1.2))
        p.seam(d - 4, deep=0.5)
        p.lum *= 1 - 0.20 * np.exp(-((d + 1.5) / 3) ** 2)
        for s in (-1, 1):                                   # the hood's strings
            g = f - s * (36 + 5 * np.sin(p.y / 28 + s))
            on = np.exp(-(g / 3.0) ** 4) * (p.y > 70) * (p.y < 250 + 18 * s)
            p.colour(on * 0.9, WHITE)
            p.up += 2.2 * on
    if cloth in ("puffer", "track"):
        z = 1 / (1 + np.exp((np.abs(f) - 4.2) * 2.2))
        p.colour(z, STEEL if cloth == "puffer" else WHITE, 0.45)
        p.up += 0.8 * z * (np.sin(p.y * 2 * np.pi / 3.4) > 0)
        p.up += 0.8 / (1 + np.exp((np.abs(np.abs(f) - 11) - 6) * 1.4))
        p.lum *= 1 - 0.28 * np.exp(-((np.abs(f) - 6) / 2) ** 2)
        for s in (105, 995):
            d = (p.x - s) * (1 if s < 550 else -1) * 0.92 - (p.y - 520) * 0.38
            p.seam(d, (np.abs(p.y - 520) < 75) * 1.0, 1.5)
            p.lum *= 1 - 0.30 * np.exp(-(d / 3) ** 2) * (np.abs(p.y - 520) < 75)
    if cloth == "puffer":
        q = (p.y + 6 * np.sin(p.x / 60)) / 92
        puff = np.abs(np.sin(q * np.pi)) ** 0.55
        p.up += 13 * puff + 1.0 * p.noise(16, 40) * (1 - puff ** 3)
        p.lum *= 0.80 + 0.20 * puff
    if cloth == "track":
        for s in (-1, 1):
            d = np.abs(np.abs(p.x - 550) - 550 + 0) * 0 + p.y - 262 - 0.10 * np.abs(f)
            p.colour(np.exp(-((d - 9 * s) / 4.0) ** 6) * 0.95, WHITE)
    if cloth == "wool":
        for s in (1, -1):
            c = 150 if s == 1 else 950
            d = np.maximum(np.abs(p.x - c) - 72, np.abs(p.y - 560) - 24)
            p.up += 1.1 / (1 + np.exp(d * 1.2))
            p.lum *= 1 - 0.26 * np.exp(-((d + 0.5) / 2) ** 2)
        d = np.maximum(np.abs(p.x - 118) - 48, np.abs(p.y - 318 - 0.06 * p.x) - 9)
        p.up += 0.9 / (1 + np.exp(d * 1.2))
        p.lum *= 1 - 0.24 * np.exp(-((d + 0.5) / 2) ** 2)
        p.seam(p.x - 550, np.clip((p.y - 160) / 40, 0, 1), 0.6)
    return p


def arm(cloth: str) -> Part:
    p = Part(cloth, "arm", 590, 380, 41 + TOPS.index(cloth))
    weave(p, cloth, "arm")
    # Creases gathered inside the elbow, and pushed up at the wrist.
    inner = 0.55 + 0.45 * np.cos((p.v - 0.25) * 2 * np.pi)
    k = {"puffer": 0.4, "wool": 0.7, "knit": 1.1, "cardigan": 1.1}.get(cloth, 1.0)
    q = p.x + 16 * np.sin(p.v * 2 * np.pi * 2 + 1) + 5 * p.noise(40, 60)
    p.up += k * 2.6 * np.sin(q / 6.6) * np.exp(-((p.x - 285) / 62) ** 2) * (0.35 + 0.65 * inner)
    p.up += k * 1.5 * np.sin(q / 7.5 + 2) * np.exp(-((p.x - 510) / 52) ** 2)
    p.hang(1.4 * k, 130, 34)
    p.seam(p.y - 380 * 0.5, deep=0.5)
    far = p.x.max() - p.x
    if cloth in ("knit", "cardigan", "fleece", "track"):
        rib(p, p.y, 1 / (1 + np.exp(-(54 - far) * 0.6)))
        p.seam(far - 56, deep=0.9)
    if cloth in ("oxford", "plaid", "denim"):
        p.seam(far - 62, 1.0, 0.8, OCHRE if cloth == "denim" else None, 4)
        p.up += 0.8 / (1 + np.exp((far - 62) * 1.2))
        p.button(590 - 30, 380 * 0.62, 5.6, (0.60, 0.45, 0.26) if cloth == "denim" else (0.90, 0.88, 0.82))
    if cloth == "wool":
        for i in range(3):
            p.button(590 - 26 - 17 * i, 380 * 0.60, 6.5, DARK)
    if cloth == "puffer":
        puff = np.abs(np.sin(p.x / 84 * np.pi)) ** 0.55
        p.up += 11 * puff
        p.lum *= 0.80 + 0.20 * puff
    if cloth == "track":
        for s in (-1, 1):
            p.colour(np.exp(-((p.y - 30 - 9 * s) / 4.0) ** 6) * 0.95, WHITE)
    return p


def trim(cloth: str) -> Part:
    p = Part(cloth, "trim", 420, 50, 71 + TOPS.index(cloth))
    if cloth in ("knit", "cardigan", "track", "tee", "stripe"):
        rib(p, p.x, np.ones_like(p.x), 4.4)
    else:
        weave(p, "wool" if cloth in ("wool",) else "tee" if cloth in ("oxford", "plaid", "pique") else cloth, "body")
        if cloth == "plaid":
            p.lum *= 0.72 + 0.22 * (np.sin(p.x * 2 * np.pi / 74) > 0)
        p.seam(p.y.max() - p.y - 5, deep=0.4, stitch=OCHRE if cloth == "denim" else None, off=2)
    if cloth == "fleece":
        p.lum *= 1 + 0.02 * p.noise(4, 4)
    return p


def leg(cloth: str) -> Part:
    p = Part(cloth, "leg", 1050 if cloth not in ("pleat", "skirt") else 750, 580 if cloth not in ("pleat", "skirt") else 1150, 101 + BOTTOMS.index(cloth))
    weave(p, cloth, "leg")
    x, y, far = p.x, p.y, p.x.max() - p.x
    if cloth in ("pleat", "skirt"):
        if cloth == "pleat":
            q = (p.v * 30) % 1
            p.up += 7 * q
            p.lum *= 0.72 + 0.28 * np.clip(q * 5, 0, 1)
        else:
            p.hang(2.2, 260, 60)
            p.seam(np.abs(y - 575) - 288, deep=0.6)
        p.seam(x - 38, deep=0.8)
        return p
    jeans = cloth in ("jeans", "darkjeans")
    stitch = OCHRE if cloth == "jeans" else (0.2, 0.2, 0.22) if cloth == "darkjeans" else None
    # Pulled at the fork and the knee, slack at the shin, broken over the shoe.
    knee, behind, face = np.exp(-((x - 555) / 70) ** 2), 0.5 - 0.5 * np.cos(p.v * 2 * np.pi), 0.5 + 0.5 * np.cos(p.v * 2 * np.pi)
    q = x + 15 * np.sin(p.v * 4 * np.pi) + 6 * p.noise(60, 60)
    k = {"slacks": 0.55, "jogger": 1.35}.get(cloth, 1.0)
    p.up += k * 2.8 * np.sin(q / 7.5) * knee * (0.3 + 0.7 * behind)
    p.up += k * 2.6 * np.sin(q / 8.5 + 1) * np.exp(-((far - 70) / 70) ** 2)
    d = (x - 175) * 0.75 - np.minimum(y, 580 - y) * 0.65
    p.up += k * 1.7 * np.sin(d / 9) * np.exp(-((x - 190) / 70) ** 2) * face
    p.hang(1.7 * k, 190, 40)
    waist = 1 / (1 + np.exp((x - 38) * 1.0))
    for at in (145, 435):
        p.seam(y - at, 1 - waist, 0.8, stitch if at == 435 else None, 4, x)
    if cloth == "jogger":
        rib(p, y, waist + 1 / (1 + np.exp((far - 128) * 0.6)), 5)
        for s in (12, 568):
            on = np.exp(-((y - s - 3 * np.sin(x / 14)) / 3) ** 4) * (x > 24) * (x < 170)
            p.colour(on * 0.9, WHITE)
            p.up += 2 * on
    else:
        p.up += 1.2 * waist
        p.seam(x - 40, 1.0, 0.6, stitch, 3, y)
        fly = np.minimum(y, 580 - y)
        p.seam(fly - 1, (1 - waist) * (x < 190), 0.7)
        p.seam(np.hypot(np.maximum(x - 150, 0) * 1.0, fly - 0) - 34 * np.clip((200 - x) / 40, 0, 1), (1 - waist) * (x < 190) * (y < 290), 0.4, stitch, 0.5, x)
        for at in (70, 215, 290 + 75):                      # belt loops
            on = 1 / (1 + np.exp((np.abs(y - at) - 5) * 1.6)) * (x < 44) * (x > 2)
            p.up += 1.6 * on
        p.button(20, 6, 8, (0.60, 0.45, 0.26) if jeans else DARK)
    # Hip pockets before, patch pockets (or a slit) behind.
    slant = y - 62 - (x - 42) * (0.62 if not jeans else 0.0) - (np.sqrt(np.clip((x - 42) / 78, 0, 1)) * 78 if jeans else 0)
    p.seam(slant, (x > 42) * (x < 190) * (y < 145) * 1.0, 1.0, stitch, 4, x)
    if jeans:
        across0, across1 = 580 * 0.31, 580 * 0.475
        w = np.minimum(np.minimum(y - across0, across1 - y), np.minimum(x - 108, 232 + 14 * (1 - np.abs(y - (across0 + across1) / 2) / 48) - x))
        inside = 1 / (1 + np.exp(-w * 1.5))
        p.up += 1.0 * inside
        p.lum *= 1 - 0.24 * np.exp(-((w + 1) / 1.8) ** 2)
        p.colour(np.exp(-((w - 3.2) / 0.8) ** 4) * 0.8, stitch)
        p.seam(x - 88 - 24 * np.cos((p.v - 0.5) * 2 * np.pi * 1.0), behind > 0.35, 0.7, stitch, 4, y)
        # Worn pale on the thighs, the knees and every edge; whiskers at the hip.
        worn = 0.62 if cloth == "jeans" else 0.22
        pale = np.exp(-((x - 400) / 190) ** 2) * np.clip(face, 0, 1) ** 1.6 + 0.6 * np.exp(-((x - 300) / 150) ** 2) * behind ** 3
        p.lum = p.lum * (0.66 + 0.30 * worn * pale + 0.035 * p.noise(50, 30)) + 0.05 * worn * np.sin(d / 9) * np.exp(-((x - 170) / 60) ** 2) * face
        edge = p.up - soft(p.up, 5)
        p.lum *= 1 + 0.10 * worn * np.clip(edge, -1, 1.5)
        p.seam(far - 14, 1.0, 0.8, stitch, 2, y)
    else:
        p.seam(x - 132, (np.abs(y - 580 * 0.39) < 55) * 1.0, 1.4)
        p.lum *= 1 - 0.28 * np.exp(-((x - 132) / 2.2) ** 2) * (np.abs(y - 580 * 0.39) < 55)
        if cloth != "jogger":
            p.seam(far - 30, deep=0.3)
    if cloth == "slacks":
        for at in (2, 290, 578):
            p.up += 2.0 * np.exp(-np.abs(y - at) / 4.5) * (x > 70)
    return p


def sheet() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    colour, normal, life = (np.zeros((SHEET, SHEET, 3), np.uint8) for _ in range(3))
    normal[:] = (128, 128, 255)
    life[:] = (255, 220, 255)
    colour[:] = 200
    for cloth in TOPS + BOTTOMS:
        for p in ([body(cloth), arm(cloth), trim(cloth)] if cloth in TOPS else [leg(cloth)]):
            x0, y0, x1, y1 = p.box
            hollow = np.clip((soft(p.up, 9) - p.up) * 0.10, 0, 0.55) + np.clip((soft(p.up, 3) - p.up) * 0.12, 0, 0.35)
            shade = np.clip(1 - hollow, 0.35, 1)
            rgb = p.own * np.clip(p.lum, 0, 1)[..., None] * (0.55 + 0.45 * shade[..., None])
            gy, gx = np.gradient(p.up)
            n = np.stack([-gx / p.mm[0], gy / p.mm[1], np.ones_like(gx)], -1)
            n[..., :2] = np.clip(n[..., :2], -1.4, 1.4)
            n /= np.linalg.norm(n, axis=2, keepdims=True)
            at = (slice(y0, y1), slice(x0, x1))
            # (The own colours are light as it is; the sheet is kept as the eye sees it.)
            colour[at] = (np.clip(rgb, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)
            normal[at] = ((n + 1) * 127.5 + 0.5).astype(np.uint8)
            life[at] = (np.clip(np.stack([shade, p.rough, p.dye], -1), 0, 1) * 255 + 0.5).astype(np.uint8)
    return colour, normal, life


if __name__ == "__main__":
    from PIL import Image
    to = Path(sys.argv[1])
    to.mkdir(parents=True, exist_ok=True)
    c, n, life = sheet()
    Image.fromarray(c).save(to / "wear_c.png")
    Image.fromarray(n).save(to / "wear_n.png")
    Image.fromarray(life).resize((2048, 2048), Image.BOX).save(to / "wear_life.png")
    print("sheet", to)
