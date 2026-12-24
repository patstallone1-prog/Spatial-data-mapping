"""What the photographs say about a roof: where it lies on them, what is in shade, colours, patches, materials.

The photographs are not true orthophotos: a roof stands off its mapped place by up to several metres,
depending on its height and on where the aeroplane was. ``lean`` finds that offset by laying the measured
height steps (LiDAR) over the photograph's own edges. Shade is worked out from the same surface and the
sun, then colours are clustered in CIELAB from sunlit roof only. No model takes part.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

from windows import CELL

REACH_M = 6.0


def to_lab(rgb: np.ndarray, power=(1.0, 1.0, 1.0)) -> np.ndarray:
    """CIELAB (D65) of 8-bit sRGB after the flight's correction, one power per band in linear light (greycard.py)."""
    v = np.asarray(rgb, np.float32) / 255
    v = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4) ** np.asarray(power, np.float32)
    v = np.clip(v, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055).astype(np.float32)
    shape = v.shape
    return cv2.cvtColor(v.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(shape)


def to_hex(lab) -> str:
    rgb = cv2.cvtColor(np.array(lab, np.float32).reshape(1, 1, 3), cv2.COLOR_LAB2RGB)[0, 0]
    return "#{:02x}{:02x}{:02x}".format(*np.clip(np.round(rgb * 255), 0, 255).astype(int))


def delta_e(a, b) -> float:
    """CIEDE2000."""
    l1, a1, b1 = (float(v) for v in a)
    l2, a2, b2 = (float(v) for v in b)
    c = (math.hypot(a1, b1) + math.hypot(a2, b2)) / 2
    g = 0.5 * (1 - math.sqrt(c**7 / (c**7 + 25**7)))
    a1, a2 = a1 * (1 + g), a2 * (1 + g)
    c1, c2 = math.hypot(a1, b1), math.hypot(a2, b2)
    h1 = math.degrees(math.atan2(b1, a1)) % 360 if c1 else 0.0
    h2 = math.degrees(math.atan2(b2, a2)) % 360 if c2 else 0.0
    dh = 0.0 if c1 * c2 == 0 else (h2 - h1 + 180) % 360 - 180
    dl, dc = l2 - l1, c2 - c1
    big_h = 2 * math.sqrt(c1 * c2) * math.sin(math.radians(dh / 2))
    lm, cm = (l1 + l2) / 2, (c1 + c2) / 2
    hm = h1 + h2 if c1 * c2 == 0 else (h1 + dh / 2) % 360
    t = (1 - 0.17 * math.cos(math.radians(hm - 30)) + 0.24 * math.cos(math.radians(2 * hm))
         + 0.32 * math.cos(math.radians(3 * hm + 6)) - 0.2 * math.cos(math.radians(4 * hm - 63)))
    sl = 1 + 0.015 * (lm - 50) ** 2 / math.sqrt(20 + (lm - 50) ** 2)
    sc, sh = 1 + 0.045 * cm, 1 + 0.015 * cm * t
    rt = -2 * math.sqrt(cm**7 / (cm**7 + 25**7)) * math.sin(math.radians(60 * math.exp(-(((hm - 275) / 25) ** 2))))
    return math.sqrt((dl / sl) ** 2 + (dc / sc) ** 2 + (big_h / sh) ** 2 + rt * dc / sc * big_h / sh)


# ---- where the roof lies on the photograph ---------------------------------------------------------
def _edges(image: np.ndarray, cap: float):
    gx = np.abs(cv2.Sobel(image, cv2.CV_32F, 1, 0, ksize=3))
    gy = np.abs(cv2.Sobel(image, cv2.CV_32F, 0, 1, ksize=3))
    return np.minimum(gx, cap), np.minimum(gy, cap)


def lean(rgb: np.ndarray, z: np.ndarray, outline: np.ndarray, expected=None) -> dict:
    """The roof's offset on the photograph (metres, frame axes: +x right, +y to the rear) and how sure.

    ``expected`` (dx, dy) narrows the search to 1.5 m round what the neighbours show."""
    light = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)[..., 0].astype(np.float32)
    light = cv2.GaussianBlur(light, (3, 3), 0.8)
    photo = _edges(light, 120.0)
    step = _edges(cv2.medianBlur(z.astype(np.float32), 3), 12.0)
    ys, xs = np.nonzero(cv2.dilate(outline.astype(np.uint8), np.ones((9, 9), np.uint8)))
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    near = cv2.dilate(outline.astype(np.uint8), np.ones((9, 9), np.uint8))[y0:y1, x0:x1].astype(np.float32)
    total = None
    for p, d in zip(photo, step, strict=True):
        template = cv2.GaussianBlur(d, (3, 3), 0.8)[y0:y1, x0:x1] * near
        if template.std() < 1e-3:
            continue
        score = cv2.matchTemplate(p, template, cv2.TM_CCOEFF_NORMED)
        total = score if total is None else total + score
    if total is None:
        return {"dx": 0.0, "dy": 0.0, "peak": 0.0, "clear": 0.0}
    total = total / 2
    sy, sx = np.mgrid[0:total.shape[0], 0:total.shape[1]]
    dx, dy = (sx - x0) * CELL, -(sy - y0) * CELL
    allowed = np.hypot(dx, dy) <= REACH_M
    if expected is not None:
        allowed &= np.hypot(dx - expected[0], dy - expected[1]) <= 1.5
        total = total - 0.03 * np.hypot(dx - expected[0], dy - expected[1])
    else:
        total = total - 0.004 * np.hypot(dx, dy)
    if not allowed.any():
        return {"dx": 0.0, "dy": 0.0, "peak": 0.0, "clear": 0.0}
    scored = np.where(allowed, total, -1)
    r, c = np.unravel_index(int(scored.argmax()), scored.shape)
    peak = float(scored[r, c])
    away = allowed & (np.hypot(dx - dx[r, c], dy - dy[r, c]) > 1.25)
    second = float(scored[away].max()) if away.any() else 0.0

    def fine(a, b, c_):
        bend = a - 2 * b + c_
        return 0.0 if bend >= -1e-6 else float(np.clip(0.5 * (a - c_) / bend, -0.5, 0.5))

    fx = fine(total[r, c - 1], total[r, c], total[r, c + 1]) if 0 < c < total.shape[1] - 1 else 0.0
    fy = fine(total[r - 1, c], total[r, c], total[r + 1, c]) if 0 < r < total.shape[0] - 1 else 0.0
    return {"dx": round(float(dx[r, c]) + fx * CELL, 2), "dy": round(float(dy[r, c]) - fy * CELL, 2),
            "peak": round(peak, 3), "clear": round(peak - second, 3)}


# ---- shade -----------------------------------------------------------------------------------------
def shadow(z: np.ndarray, azimuth: float, elevation: float, reach_m: float = 30.0) -> np.ndarray:
    """Cells the sun does not reach. ``azimuth``: where the sun is, degrees anticlockwise from the frame's +x."""
    dx, dy = math.cos(math.radians(azimuth)), -math.sin(math.radians(azimuth))
    rise = math.tan(math.radians(elevation)) * CELL
    limit = np.full(z.shape, -np.inf, np.float32)
    rows, cols = z.shape
    top = float(z.max() - np.percentile(z, 5))
    steps = int(min(reach_m, top / math.tan(math.radians(elevation)) + 1) / CELL)
    k = 1.0
    while k <= steps:
        m = np.float32([[1, 0, -dx * k], [0, 1, -dy * k]])
        moved = cv2.warpAffine(z, m, (cols, rows), flags=cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=-1e3)
        np.maximum(limit, moved - rise * k, out=limit)
        k += 1.0 if k < 24 else 2.0
    return limit > z + 0.15


def sun_at(day: int, hour: float, lat: float = 37.797, lon: float = -122.43) -> tuple[float, float]:
    """Compass azimuth and elevation of the sun on day ``day`` of the year at ``hour`` UTC (to about half a degree)."""
    g = 2 * math.pi / 365 * (day - 1 + (hour - 12) / 24)
    late = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g)
                     - 0.040849 * math.sin(2 * g))
    dec = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g)
           + 0.000907 * math.sin(2 * g) - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    turn = math.radians((hour * 60 + late + 4 * lon) / 4 - 180)
    phi = math.radians(lat)
    up = math.asin(math.sin(phi) * math.sin(dec) + math.cos(phi) * math.cos(dec) * math.cos(turn))
    az = math.atan2(math.sin(turn), math.cos(turn) * math.sin(phi) - math.tan(dec) * math.cos(phi)) + math.pi
    return math.degrees(az) % 360, math.degrees(up)


#: The middle day of each flight.
DAY = {"noaa-2022": 218, "noaa-2025": 38}


def find_sun(light: np.ndarray, z: np.ndarray, area: np.ndarray, day: int, bearing: float, hours=None) -> tuple[float, float]:
    """The hour (UTC) whose shadows on the measured surface best part dark cells from light ones, and the
    correlation. The flight's date is known, so the sun can only be on that day's path: one unknown."""
    v = light[area].astype(np.float32)
    v = (v - v.mean()) / max(float(v.std()), 1e-3)
    best = (0.0, -1.0)
    for hour in hours if hours is not None else np.arange(16.0, 25.6, 0.33):
        azimuth, up = sun_at(day, float(hour))
        if up < 15:
            continue
        dark = shadow(z, frame_angle(azimuth, bearing), up)[area]
        share = float(dark.mean())
        if not 0.02 < share < 0.95:
            continue
        score = float((v[~dark].mean() - v[dark].mean()) * math.sqrt(share * (1 - share)))
        if score > best[1]:
            best = (round(float(hour), 2), score)
    return best[0], round(best[1], 3)


def frame_angle(azimuth: float, bearing: float) -> float:
    """A compass direction as an angle anticlockwise from +x in the frame of a building whose street side
    faces ``bearing`` (there -y points along ``bearing``)."""
    return (270 - (azimuth - bearing)) % 360


def lit_cells(lab: np.ndarray, area: np.ndarray, dark: np.ndarray | None) -> np.ndarray:
    """Sunlit cells of ``area``: outside the worked-out shadow, and not dark blue against the rest."""
    ok = area.copy()
    if dark is not None:
        ok &= ~(cv2.dilate(dark.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
    if ok.sum() < 0.12 * area.sum():
        ok = area.copy()
    if ok.sum() < 8 or dark is not None:   # with the sun known, a dark roof is a dark roof
        return ok
    level = float(np.percentile(lab[..., 0][ok], 75))
    return ok & ~((lab[..., 0] < 0.5 * level) & (lab[..., 2] < -7))


# ---- colours ---------------------------------------------------------------------------------------
def clusters(lab: np.ndarray, at: np.ndarray, most: int = 5, merge: float = 7.0) -> tuple[np.ndarray, list[dict]]:
    """k-means in CIELAB (lightness at 0.7 weight), close clusters joined; biggest first."""
    pts = lab[at].astype(np.float32)
    if len(pts) < 12:
        return np.zeros(at.shape, np.int32), []
    scaled = pts * np.float32([0.7, 1, 1])
    k = min(most, max(1, len(pts) // 60))
    cv2.setRNGSeed(7)
    _, lab_of, _ = cv2.kmeans(scaled, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 0.3), 2,
                              cv2.KMEANS_PP_CENTERS)
    lab_of = lab_of[:, 0]
    groups = [[i] for i in range(k) if (lab_of == i).any()]
    while len(groups) > 1:
        mids = [np.median(pts[np.isin(lab_of, g)], 0) for g in groups]
        pairs = [(delta_e(mids[i], mids[j]), i, j) for i in range(len(groups)) for j in range(i)]
        gap, i, j = min(pairs)
        if gap > merge:
            break
        groups[j] += groups.pop(i)
    groups.sort(key=lambda g: -int(np.isin(lab_of, g).sum()))
    image = np.zeros(at.shape, np.int32)
    flat = np.zeros(len(pts), np.int32)
    out = []
    for n, g in enumerate(groups, 1):
        mine = np.isin(lab_of, g)
        flat[mine] = n
        mid = np.median(pts[mine], 0)
        out.append({"lab": [round(float(v), 1) for v in mid], "hex": to_hex(mid), "share": round(float(mine.mean()), 3)})
    image[at] = flat
    return image, out


def texture(lab: np.ndarray, at: np.ndarray) -> float:
    """Fine grain: spread of lightness against its 1.25 m surroundings."""
    if at.sum() < 12:
        return 0.0
    light = lab[..., 0]
    return round(float(np.std((light - cv2.blur(light, (5, 5)))[at])), 2)


# ---- materials -------------------------------------------------------------------------------------
def inside(value: float, lo: float, hi: float, soft: float) -> float:
    """1 within the range, falling to 0 over ``soft`` outside it."""
    if lo <= value <= hi:
        return 1.0
    return max(0.0, 1 - (lo - value if value < lo else value - hi) / soft)


def rank_materials(materials: list[dict], lab, pitch: float, grain: float, strength: float | None = None,
                   skip: tuple[str, ...] = ("deck", "solar", "green", "glazed")) -> list[tuple[float, dict]]:
    """Every entry of the closed list with how well it fits, best first."""
    scored = []
    for m in materials:
        if m["family"] in skip:
            continue
        gap = min(math.sqrt(0.5 * (lab[0] - p[0]) ** 2 + (lab[1] - p[1]) ** 2 + (lab[2] - p[2]) ** 2) for p in m["lab"])
        s = math.exp(-((gap / 13) ** 2)) * (0.25 + 0.75 * inside(pitch, *m["pitch"], 7)) * (
            0.7 + 0.3 * inside(grain, *m["texture"], 5))
        if strength is not None and "strength" in m:
            s *= 0.4 + 0.6 * inside(strength, *m["strength"], 700)
        s *= m.get("common", 1.0)
        scored.append((s, m))
    scored.sort(key=lambda t: -t[0])
    return scored


def fit_material(materials: list[dict], lab, pitch: float, grain: float, strength: float | None = None,
                 skip: tuple[str, ...] = ("deck", "solar", "green", "glazed")) -> dict:
    """The closest entries of the closed list: best one, runner-up, and the best score of each family."""
    scored = rank_materials(materials, lab, pitch, grain, strength, skip)
    best, second = scored[0], scored[1]
    families: dict[str, float] = {}
    for s, m in scored:
        families.setdefault(m["family"], round(s, 3))
    order = sorted(families.items(), key=lambda t: -t[1])
    return {"id": best[1]["id"], "family": best[1]["family"], "score": round(best[0], 3),
            "runner_up": {"id": second[1]["id"], "score": round(second[0], 3)},
            "families": dict(order[:3]), "family_margin": round(order[0][1] - (order[1][1] if len(order) > 1 else 0), 3),
            "proof": best[1]["at_25cm"]}
