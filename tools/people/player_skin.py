"""player_skin.py <female|male>: the skin a player's sliders run between (docs/219-player.md), from player_body.py's pictures.

low/<sex>.skin_light.png and skin_deep.png: the same skin at the two ends of the scale every person of the city is on (skin_life.py);
the game goes from one to the other. skin_young.png and skin_old.png: its relief, with the folds of somebody young and somebody old.
skin_life.png: red = shade that stays, green = how rough, blue = freckles and sun spots (the game decides how many show).
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import skin_life as life

P = Path(os.environ.get("KERBSIDE_PLAYER", "/Volumes/HP P700 1/Kerbside/playtest-0101/person"))
LIGHT, DEEP = "#f3d6c0", "#4a2c1c"
Image.MAX_IMAGE_PIXELS = None


def up(v: np.ndarray, k: int) -> np.ndarray:
    return v if k == 1 else np.asarray(Image.fromarray(v.astype(np.float32)).resize((v.shape[1] * k, v.shape[0] * k), Image.BILINEAR))


def make(sex: str) -> dict:
    told: dict = {}
    for part in ("skin", "body"):
        told |= painted(sex, part, told.get("was"))
    eye_picture(sex)
    told.pop("was")
    (P / "low" / f"{sex}.skin.json").write_text(json.dumps(told))
    return told


def painted(sex: str, part: str, was=None) -> dict:
    """One of the two pictures: the head's ("skin"), with what a face has, or the body's."""
    low, top = P / "low", part == "skin"
    face = json.loads((low / f"{sex}.face.json").read_text())
    rgb = np.asarray(Image.open(low / f"{sex}.{part}_c.png").convert("RGB"), np.float32) / 255
    size, n = len(rgb), 2048
    k = size // n
    small = rgb.reshape(n, k, n, k, 3).mean((1, 3)) if k > 1 else rgb
    turn, high, head = life.places(face, n)
    if not top:
        head = np.zeros_like(head)
    lab = life.to_lab(small).astype(np.float32)
    plain = head & (np.abs(turn) < 1.3) & (high > 0) & (high < 0.12)
    told = {}
    if top:
        was = told["was"] = np.median(lab[plain], 0)
    off = np.sqrt(((lab - was) ** 2 * [0.35, 1, 1]).sum(2))
    skin = np.clip(1.6 - off / 22, 0, 1)
    eye = face["eye"][2] - face["headz"]

    def spot(t, h, wt, wh):
        return np.exp(-(((np.abs(turn) - t) / wt) ** 2) - ((high - eye - h) / wh) ** 2) * head
    blood = 1.0 * spot(0.62, -0.032, 0.34, 0.02) + 0.9 * spot(0, -0.036, 0.2, 0.014) + 0.8 * spot(1.6, -0.01, 0.16, 0.03) + 0.4 * spot(0, -0.092, 0.3, 0.012)
    tired = spot(0.42, -0.016, 0.2, 0.006)
    rng = np.random.default_rng(11)
    blot, fine = life.soft(rng.normal(size=(n, n)).astype(np.float32), 18), life.soft(rng.normal(size=(n, n)).astype(np.float32), 2)
    blot, fine = blot / blot.std(), fine / fine.std()
    shade = life.soft(np.asarray(Image.open(low / f"{sex}.{part}_ao.png").convert("L").resize((n, n), Image.BICUBIC), np.float32) / 255, 4)
    young, old = (life.folds(turn, high, eye, a, np.random.default_rng(5)) * head if top else np.zeros((n, n)) for a in (0.12, 1.25))
    # (Lips: redder than the skin, but never the pink of a doll's.)
    lips = np.clip((lab[..., 1] - was[1] - 5) / 8, 0, 1) * np.clip((1.05 - np.abs(turn)) / 0.2, 0, 1) * np.clip((eye - 0.043 - high) / 0.004, 0, 1) * np.clip((high - eye + 0.102) / 0.004, 0, 1) * head
    lips = life.soft(lips.astype(np.float32), 1)
    smooth = life.soft(lab, 30)
    for name, asked in (("light", LIGHT), ("deep", DEEP)):
        want = life.tone_for(asked)
        pale = float(np.interp(want[0], (38, 68), (0.45, 1)))
        by = (want - was)[None, None] * skin[..., None] + 0
        by = by + blood[..., None] * np.array([-2.2, 5.5, 1.6]) * pale + tired[..., None] * np.array([-3.0, 1.0, -1.5]) * pale
        by = by + blot[..., None] * np.array([0.7, 0.8, 0.3]) + fine[..., None] * np.array([0.55, 0.25, 0.2])
        lip_to = want + (np.array([-10.0, 12.0, 0.0]) if name == "light" else np.array([-1.0, 8.5, -4.0]))
        by = by * (1 - lips[..., None]) + (lip_to - smooth) * lips[..., None]
        # The detail between the two sizes stays as it was baked.
        out = np.empty_like(rgb)
        for row in range(0, size, 512):
            s = slice(row, row + 512)
            piece = life.to_lab(rgb[s]).astype(np.float32)
            for c in range(3):
                piece[..., c] += up(by[..., c].astype(np.float32), k)[s]
            lin = life.to_rgb(piece)
            out[s] = lin * (1 - (1 - up(shade, k)[s][..., None]) * np.array([0.22, 0.32, 0.36]))
        out = np.clip(out, 0, 1)
        Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(low / f"{sex}.{part}_{name}.png")
        if top:
            mean = np.median(out.reshape(n, k, n, k, 3).mean((1, 3))[plain], 0)
            told[name] = [round(float(x), 4) for x in np.where(mean <= 0.04045, mean / 12.92, ((mean + 0.055) / 1.055) ** 2.4)]
    rough = 0.70 + 0.03 * np.clip(blot, -1.5, 1.5) + 0.035 * np.clip(fine, -2, 2) + 0.05 * np.clip(young * 4, 0, 1)
    rough -= 0.10 * spot(0, -0.02, 0.17, 0.034) + 0.07 * spot(0, 0.045, 0.5, 0.02) + 0.04 * spot(0, -0.092, 0.25, 0.01)
    rough *= 1 - 0.26 * lips
    dark = life.spots(turn, high, head, eye, 62.0, 1.3, np.random.default_rng(3))[0] * (1 - lips) if top else np.zeros((n, n))
    Image.fromarray((np.clip(np.stack([shade, np.clip(rough, 0.2, 1), np.clip(dark, 0, 1)], 2), 0, 1) * 255 + 0.5).astype(np.uint8)).resize((1024, 1024), Image.BOX).save(low / f"{sex}.{part}_life.png")
    if top:
        for name, deep in (("young", young), ("old", old)):
            life.creased(low, sex, deep, turn, high, head, skin)
            (low / f"{sex}.skin_folds.png").rename(low / f"{sex}.skin_{name}.png")
    return told


def eye_picture(sex: str) -> None:
    low = P / "low"
    eyes = life.to_lab(np.asarray(Image.open(low / f"{sex}.eyes_c.png").convert("RGB"), np.float32) / 255)
    w = np.clip((eyes[..., 0] - 58) / 25, 0, 1) * np.clip(1.5 - np.hypot(eyes[..., 1], eyes[..., 2]) / 18, 0, 1)
    eyes[..., 0] -= w * (eyes[..., 0] - 72) * 0.7
    eyes[..., 2] += w * 3
    # The iris without its colour, and where it is (alpha): the game gives it one.
    m = len(eyes)
    v, u = np.mgrid[0:m, 0:m] / (m - 1.0)
    pupil = (eyes[..., 0] < 9) & (np.hypot(u - 0.5, v - 0.5) < 0.2)
    r = np.hypot(u - u[pupil].mean(), v - v[pupil].mean())
    small = float(np.sqrt(pupil.mean() / np.pi))
    # (Its rim: where the white begins.)
    rings = [float(np.median(eyes[..., 0][(r >= a) & (r < a + 0.004)])) for a in np.arange(0, 0.4, 0.004)]
    white = float(np.percentile(rings, 92))
    wide = next(k * 0.004 for k in range(int(0.16 / 0.004), 100) if rings[k] > rings[int(0.15 / 0.004)] + 0.6 * (white - rings[int(0.15 / 0.004)]))
    iris = np.clip((wide + 0.012 - r) / 0.012, 0, 1) * np.clip((r - small - 0.004) / 0.008, 0, 1)
    eyes[..., 1:] *= 1 - iris[..., None]
    mid = float(np.median(eyes[..., 0][iris > 0.9]))
    eyes[..., 0] = eyes[..., 0] * (1 - iris) + np.clip(62 + (eyes[..., 0] - mid) * 1.3, 4, 98) * iris
    out = np.dstack([np.clip(life.to_rgb(eyes), 0, 1), iris])
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(low / f"{sex}.eyes.png")
    print("   iris from", round(small, 3), "to", round(wide, 3), "round", round(float(u[pupil].mean()), 3), round(float(v[pupil].mean()), 3))


if __name__ == "__main__":
    for who in sys.argv[1:]:
        print(who, make(who))
