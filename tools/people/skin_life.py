"""Skin that looks lived in: a believable tone, blood under it, oil and dry on it, shade that stays.

Humanoit's palest came out white as paper and its darkest nearly black. Each person keeps their place from
light to dark, but the scale runs from a warm fair tan to a deep brown that light can still be read on.
`python skin_life.py <name>` writes <name>.skin.png, <name>.skin_life.png and <name>.cloth_life.png beside the slim body
(life: red = shade, green = how rough, as glTF packs them). wear_human.py puts them on.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SLIM = Path(os.environ.get("KERBSIDE_HUMANOIT", "/Volumes/HP P700 1/Kerbside/humanoit-1223")) / "slim"
#: Lightness a recipe asks for -> the skin it gets (CIELAB: lightness, red, yellow).
ASKED = (15, 21, 32, 43, 56, 69, 78, 87)
LIGHT = (32, 34, 40, 47.5, 57, 64, 68, 71)
RED = (13, 14, 16.5, 18, 18.5, 18, 17.5, 17)
YELLOW = (19, 20.5, 24, 27, 29.5, 28.5, 27, 25.5)
WHITE = np.array([0.95047, 1.0, 1.08883])
INTO = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])


def to_lab(rgb: np.ndarray) -> np.ndarray:
    """sRGB 0..1 to CIELAB."""
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    t = lin @ INTO.T / WHITE
    f = np.where(t > 0.008856, np.cbrt(t), 7.787 * t + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def to_rgb(lab: np.ndarray) -> np.ndarray:
    y = (lab[..., 0] + 16) / 116
    f = np.stack([y + lab[..., 1] / 500, y, y - lab[..., 2] / 200], -1)
    t = np.where(f > 0.206893, f ** 3, (f - 16 / 116) / 7.787) * WHITE
    lin = np.clip(t @ np.linalg.inv(INTO).T, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def tone_for(asked: str) -> np.ndarray:
    """The skin someone gets who was asked for in this colour."""
    light = float(to_lab(np.array([int(asked[i:i + 2], 16) / 255 for i in (1, 3, 5)]))[0])
    return np.array([np.interp(light, ASKED, row) for row in (LIGHT, RED, YELLOW)])


def soft(v: np.ndarray, r: int) -> np.ndarray:
    """A quick blur, three boxes deep."""
    for _ in range(3):
        for ax in (0, 1):
            pad = [(r + 1, r) if a == ax else (0, 0) for a in range(v.ndim)]
            c = np.cumsum(np.pad(v, pad, mode="edge"), axis=ax, dtype=np.float64)
            n = v.shape[ax]
            v = (np.take(c, range(2 * r + 1, 2 * r + 1 + n), ax) - np.take(c, range(n), ax)) / (2 * r + 1)
    return v.astype(np.float32)


def places(face: dict, n: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Where each point of the head's picture is: how far round from the nose (radians), its height over the head joint, and is it the head."""
    v, u = np.mgrid[n - 1:-1:-1, 0:n] / (n - 1.0)
    e, p = face["be"], face["bp"]
    far = (np.abs((u - 0.5) * 2) * ((1 + e) ** p - e ** p) + e ** p) ** (1 / p) - e
    return np.sign(u - 0.5) * far * np.pi, (v - 0.27) / 0.725 * (face["hi"] - face["lo"]) + face["lo"] - face["headz"], v > 0.27


#: Across the face from the middle, metres a radian (the head's own roundness).
ROUND = 0.085


def folds(turn: np.ndarray, high: np.ndarray, eye: float, age: float, rng) -> np.ndarray:
    """How deep the skin is folded at each point of the head's picture, in millimetres: the lines a face
    has at any age -- brow, beside the nose, under the eyes, round the neck -- each shallow and a little crooked."""
    x, y, out = turn * ROUND * 1000, (high - eye) * 1000, np.zeros_like(turn)      # (mm from the nose, mm above the eyes)

    def line(cx, cy, deep, wide):
        """A crease through points: ``cx`` along, ``cy`` up, fading to its ends."""
        nonlocal out
        cx, cy = np.asarray(cx, float), np.asarray(cy, float)
        steep = np.ptp(cy) > np.ptp(cx)
        a, b = (cy, cx) if steep else (cx, cy)
        o = np.argsort(a)
        at, off = (y, x) if steep else (x, y)
        u = (at - a[o][0]) / max(a[o][-1] - a[o][0], 1e-6)
        ends = np.clip(np.minimum(u, 1 - u) * 4, 0, 1)
        gap = off - np.interp(at, a[o], b[o])
        out += 1.8 * deep * ends * (np.exp(-(gap / wide) ** 2) - 0.35 * np.exp(-((gap - 2.2 * wide) / (1.6 * wide)) ** 2) - 0.35 * np.exp(-((gap + 2.2 * wide) / (1.6 * wide)) ** 2))
    wave = lambda n, k: np.cumsum(rng.normal(0, k, n)) - k  # noqa: E731
    for k in range(int(rng.integers(2, 4))):                # the brow
        xs = np.linspace(-34 + rng.uniform(0, 10), 34 - rng.uniform(0, 10), 9)
        line(xs, 34 + 9.5 * k + 0.0016 * xs ** 2 * rng.uniform(-1, 1) + wave(9, 0.5), 0.05 + 0.13 * age * rng.uniform(0.6, 1.2), 1.3)
    for side in (-1, 1):
        w = rng.uniform(0.8, 1.15)
        line(side * np.array([15, 19, 24, 28]), [-34, -44, -56, -68], (0.12 + 0.2 * age) * w, 1.9)       # nose to mouth
        line(side * np.array([14, 22, 31, 40]), [-9, -13, -14, -11], (0.10 + 0.14 * age) * w, 1.5)       # under the eye
        for k in range(3):                                                                                # its corner
            line(side * np.array([51, 57, 63 + 2 * k]), np.array([3, 4, 6]) + (k - 1) * np.array([1.5, 5, 9]), 0.10 * age * w, 0.8)
        line(side * np.array([3.5, 4.5]) , [22, 12], 0.12 * age * w, 1.1)                                  # between the brows
    for k in range(2):                                      # the neck
        xs = np.linspace(-70, 70, 9)
        line(xs, -128 - 19 * k + 0.0012 * xs ** 2 + wave(9, 0.7), 0.16 + 0.16 * age, 1.6)
    lips = np.exp(-((y + 68) / 7.5) ** 2) * np.exp(-(x / 20) ** 4)
    return out + lips * 0.05 * np.sin(x * 3.1 + 0.6 * np.sin(y * 0.9))


def creased(folder: Path, name: str, deep: np.ndarray, turn: np.ndarray, high: np.ndarray, head: np.ndarray, still: np.ndarray) -> None:
    """The person's own relief (<name>.skin_n.png) with the folds added: <name>.skin_folds.png."""
    im = Image.open(folder / f"{name}.skin_n.png").convert("RGB")
    n = len(turn)
    nrm = np.asarray(im.resize((n, n), Image.BICUBIC), np.float32) / 127.5 - 1
    across = np.maximum(np.abs(np.gradient(turn, axis=1)) * ROUND * 1000, 0.05)
    up = np.maximum(np.abs(np.gradient(high, axis=0)) * 1000, 0.05)
    slope = np.stack([np.gradient(deep, axis=1) / across, -np.gradient(deep, axis=0) / up], -1)          # (a fold goes in: down is up)
    nrm[..., :2] += np.clip(slope, -0.45, 0.45) * (head * still)[..., None]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-4)
    Image.fromarray(((nrm + 1) * 127.5 + 0.5).astype(np.uint8)).save(folder / f"{name}.skin_folds.png")


def spots(turn, high, head, eye, light: float, much: float, rng) -> tuple[np.ndarray, np.ndarray]:
    """(how much darker each point is for a mole, a freckle or a sun spot, how much of it is red)."""
    n = len(turn)
    dark, red = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    v, u = np.mgrid[0:n, 0:n]

    def dot(t, h, mm, much, into):
        d = np.hypot((turn - t) * ROUND, high - eye - h) * 1000
        into += much * np.exp(-np.maximum(d / mm, 0) ** 3) * head
    for _ in range(int(rng.integers(3, 8))):                # moles on the face and neck
        dot(rng.uniform(-1.25, 1.25), rng.uniform(-0.15, 0.05), rng.uniform(0.9, 1.9), rng.uniform(0.6, 1), dark)
    for _ in range(int(rng.integers(2, 6))):                # a mark or two that will be gone next week
        dot(rng.uniform(-1.0, 1.0), rng.uniform(-0.1, 0.05), rng.uniform(1.0, 2.0), rng.uniform(0.3, 0.7), red)
    for _ in range(int(rng.integers(2, 9))):                # the sun's: large and faint
        dot(rng.choice([-1, 1]) * rng.uniform(0.5, 1.5), rng.uniform(-0.05, 0.06), rng.uniform(2.0, 4.0), rng.uniform(0.12, 0.28), dark)
    for _ in range(int(rng.integers(26, 48))):              # and on the arms and the rest
        a, b, r = rng.integers(0, int(n * 0.86)), rng.integers(int(n * 0.74), n), rng.uniform(1.0, 2.3)
        box = (slice(max(b - 9, 0), b + 9), slice(max(a - 9, 0), a + 9))
        dark[box] += rng.uniform(0.3, 0.9) * np.exp(-(np.hypot(u[box] - a, v[box] - b) / r) ** 3)
    # Freckles: many small ones of many sizes, thick over the nose and cheeks, thin on the arms.
    where = np.exp(-((np.abs(turn) - 0.42) / 0.5) ** 2 - ((high - eye + 0.024) / 0.026) ** 2) * head
    field = np.zeros((n, n), np.float32)
    for r, share, k in ((1, 0.006, 16), (2, 0.0022, 40)):
        field += np.clip(soft((rng.random((n, n)) < share).astype(np.float32), r) * k * (1.4 if r == 2 else 1), 0, 1)
    dark += np.clip(field, 0, 1) * np.clip(where * 1.2 + 0.18 * head + 0.3 * ~head, 0, 1) * much * float(np.interp(light, (34, 60, 70), (0.25, 0.6, 0.85)))
    return np.clip(dark, 0, 1.2), np.clip(red, 0, 1)


def person(name: str) -> str:
    """Who wears an outfit: female_03_2 and female_03_b are female_03."""
    parts = name.removesuffix("_hoops").split("_")
    return "_".join(parts[:-1]) if len(parts[-1]) == 1 else "_".join(parts)


def lively(name: str, look: dict, folder: Path = SLIM) -> dict:
    """The person's skin and shade, written beside their slim body. Returns the tones, before and after."""
    n = 1024
    who = person(name)                                      # (the same skin in every outfit)
    face = json.loads((folder / f"{name}.face.json").read_text())
    rgb = np.asarray(Image.open(folder / f"{name}.skin_c.png").convert("RGB"), np.float32) / 255
    used = rgb.sum(2) > 0.02
    mask = folder / f"{name}.scalp.png"
    scalp = np.asarray(Image.open(mask).convert("L").resize((n, n)), np.float32) / 255 if mask.is_file() else np.zeros((n, n), np.float32)
    turn, high, head = places(face, n)
    lab = to_lab(rgb)
    plain = used & head & (scalp < 0.05) & (np.abs(turn) < 1.3) & (high > 0) & (high < 0.12)
    was = np.median(lab[plain], 0)
    want = tone_for(look["skin"])
    # What is skin moves with the tone; brows, teeth and dyed scalp, which are far from it, stay.
    off = np.sqrt(((lab - was) ** 2 * [0.35, 1, 1]).sum(2))
    skin = np.clip(1.6 - off / 22, 0, 1) * (1 - scalp)
    gums = np.zeros((n, n), bool)
    gums[int(n * 0.85):, int(n * 0.865):] = True
    skin[gums] = 0
    new = want + (lab - was) * [0.9 if was[0] > 50 else 1.05, 1.0, 1.0]
    # Blood near the surface: cheeks, nose, ears, chin; a cooler brow; and a faint unevenness all over.
    eye = face["eye"][2] - face["headz"]

    def spot(t, h, wt, wh):
        return np.exp(-(((np.abs(turn) - t) / wt) ** 2) - ((high - eye - h) / wh) ** 2) * head
    blood = 1.0 * spot(0.62, -0.032, 0.34, 0.02) + 0.9 * spot(0, -0.036, 0.2, 0.014) + 0.8 * spot(1.6, -0.01, 0.16, 0.03) + 0.4 * spot(0, -0.092, 0.3, 0.012)
    tired = spot(0.42, -0.016, 0.2, 0.006)
    rng = np.random.default_rng(int.from_bytes(who.encode()[-6:], "little"))
    blot = soft(rng.normal(size=(n, n)).astype(np.float32), 9)
    blot /= blot.std() + 1e-6
    fine = soft(rng.normal(size=(n, n)).astype(np.float32), 1)
    fine /= fine.std() + 1e-6
    pale = float(np.interp(want[0], (38, 68), (0.35, 1)))
    new += blood[..., None] * np.array([-2.2, 5.5, 1.6]) * pale + tired[..., None] * np.array([-3.0, 1.0, -1.5]) * pale
    new += blot[..., None] * np.array([0.7, 0.8, 0.3]) + fine[..., None] * np.array([0.55, 0.25, 0.2])
    much = look.get("freckles", float(rng.choice([0.25, 0.4, 0.6, 1.0]) if want[0] > 50 else rng.choice([0.3, 0.5, 0.7])))
    dark, red = spots(turn, high, head, eye, float(want[0]), float(much), rng)
    new += dark[..., None] * np.array([-23.0, 4.0, 1.0]) * float(np.interp(want[0], (34, 68), (0.55, 1))) + red[..., None] * np.array([-3.0, 8.0, 2.0]) * pale
    # Lines in a face hold a little shade and a little blood.
    age = float(look.get("age", rng.uniform(0.25, 0.75)))
    deep = folds(turn, high, eye, age, rng) * head
    new -= np.clip(deep, 0, 0.4)[..., None] * np.array([9.0, -5.0, 0.0])
    out = lab * (1 - skin[..., None]) + new * skin[..., None]
    shade = soft(np.asarray(Image.open(folder / f"{name}.skin_ao.png").convert("L").resize((n, n), Image.BICUBIC), np.float32) / 255, 3)
    # Light that gets into a fold comes back red: half of the shade is in the colour itself.
    lin = to_rgb(out)
    lin *= (1 - (1 - shade[..., None]) * np.array([0.22, 0.32, 0.36]))
    Image.fromarray((np.clip(np.where(used[..., None], lin, rgb), 0, 1) * 255 + 0.5).astype(np.uint8)).save(folder / f"{name}.skin.png")
    # Skin is dry nearly all over: a little oil on the brow and nose, damp lips; hair's shade on the scalp.
    rough = 0.70 + 0.03 * np.clip(blot, -1.5, 1.5) + 0.035 * np.clip(fine, -2, 2) + 0.05 * np.clip(deep * 4, 0, 1) - 0.05 * np.clip(dark, 0, 1)
    rough -= 0.10 * spot(0, -0.02, 0.17, 0.034) + 0.07 * spot(0, 0.045, 0.5, 0.02) + 0.04 * spot(0, -0.092, 0.25, 0.01)
    lips = np.clip((lab[..., 1] - was[1] - 7) / 8, 0, 1) * head * (np.abs(turn) < 0.6) * (high < eye - 0.045) * (high > eye - 0.1)
    rough = rough * (1 - 0.26 * lips) * (1 - scalp) + 0.8 * scalp
    life = np.stack([shade, np.clip(rough, 0.2, 1), np.zeros_like(shade)], 2)
    Image.fromarray((life * 255 + 0.5).astype(np.uint8)).resize((512, 512), Image.BOX).save(folder / f"{name}.skin_life.png")
    creased(folder, name, deep, turn, high, head, skin)
    cloth = folder / f"{name}.cloth_ao.png"
    if cloth.is_file():
        s = np.asarray(Image.open(cloth).convert("L").resize((512, 512)), np.float32) / 255
        lum = np.asarray(Image.open(folder / f"{name}.cloth_c.png").convert("L").resize((512, 512), Image.BOX), np.float32) / 255
        r = np.clip(0.86 - 0.1 * (lum - soft(lum, 6)) * 4, 0.6, 0.95)
        Image.fromarray((np.stack([s, r, np.zeros_like(s)], 2) * 255 + 0.5).astype(np.uint8)).save(folder / f"{name}.cloth_life.png")
    # Eyes: whites are never white; a little warm, a little grey.
    e = folder / f"{name}.eyes_c.png"
    if e.is_file():
        q = to_lab(np.asarray(Image.open(e).convert("RGB"), np.float32) / 255)
        w = np.clip((q[..., 0] - 58) / 25, 0, 1) * np.clip(1.5 - np.hypot(q[..., 1], q[..., 2]) / 18, 0, 1)
        q[..., 0] -= w * (q[..., 0] - 70) * 0.75
        q[..., 2] += w * 3
        Image.fromarray((np.clip(to_rgb(q), 0, 1) * 255 + 0.5).astype(np.uint8)).save(folder / f"{name}.eyes.png")
    after = np.median(to_lab(np.asarray(Image.open(folder / f"{name}.skin.png"), np.float32) / 255)[plain], 0)
    return {"was": [round(float(x), 1) for x in was], "now": [round(float(x), 1) for x in after], "asked": look["skin"]}


if __name__ == "__main__":
    people = {person(p["name"]): p["look"] for f in ("humans.json", "hoops_players.json") for p in json.loads((Path(__file__).parent / f).read_text())}
    for who in sys.argv[1:] or sorted(people):
        print(who, json.dumps(lively(who, people[person(who)])))
