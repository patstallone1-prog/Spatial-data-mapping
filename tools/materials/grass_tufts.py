"""Scanned grass, cut into single blades and set again as tufts: docs/textures/grass (docs/183).

A scanned grass (a Quixel Megascans plant, or Poly Haven's) is a sheet of blades and small tufts
photographed flat, with a picture of what is grass and what is not. Drawn as it comes, a clump is
thousands of triangles and one colour. Here the sheet is cut into its separate pieces, each stood
on its root, and tufts are set from them: a dozen or more blades to a tuft, each its own height,
lean and way round. The page and Unreal then stand some hundreds of tufts to a square metre, every
one two quads (docs/grass-strands.mjs).

Every strand is given a colour of its own as it is set: dark healthy green, a lighter one, yellow or
brown, by the shares of its sward (SHARES), under the scan's own light and dark and its own dry tips.
In a row the cells run from the greenest to the driest, and where a sward is parched the shader takes
the drier ones. (Picked in the shader instead, from a number a strand, the colours sparkled: a small
picture of two strands' numbers is a third strand's.)

    python tools/materials/grass_tufts.py <raw dir>                 # every sheet found under it
    python tools/materials/grass_tufts.py <raw dir> --out <dir>

``raw``: a folder a sheet, holding a colour picture and an opacity picture whose names hold
"basecolor", "albedo" or "diffuse", and "opacity" or "alpha". A Megascans download, unzipped, is
such a folder. Needs numpy, Pillow and scipy.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SIZE, SEED = 1024, 1227
GAP = 3
#: The sheet: a row a sward (y, height, cells, cell width), and the two thatches under them, which
#: repeat. The same numbers as TUFT_SHEET in docs/grass-strands.mjs (a test holds them together).
ROWS = {"lawn": (0, 128, 4, 256), "park": (128, 192, 8, 128), "wild": (320, 320, 8, 128)}
#: The strands' colours (sRGB): deep green, a middle one, a light one, yellow, brown; and what share of
#: a sward each has, in its greenest cell and in its driest.
COLOURS = np.array([[60, 98, 36], [92, 130, 48], [138, 168, 72], [198, 182, 100], [142, 110, 70]], dtype=np.float32) / 255
SHARES = {"lawn": ([0.40, 0.36, 0.22, 0.015, 0.005], [0.28, 0.34, 0.24, 0.09, 0.05]), "park": ([0.38, 0.35, 0.21, 0.04, 0.02], [0.24, 0.30, 0.24, 0.14, 0.08]),
          "wild": ([0.32, 0.32, 0.20, 0.10, 0.06], [0.12, 0.18, 0.20, 0.31, 0.19]), "green": ([0.34, 0.33, 0.20, 0.08, 0.05],) * 2, "dry": ([0.12, 0.18, 0.18, 0.30, 0.22],) * 2}
THATCH = {"green": (0, 640, 384), "dry": (384, 640, 384)}


def pictures(folder: Path, whole: bool = False) -> tuple[Path, Path] | None:
    """The colour and the opacity picture of one sheet; ``whole``: of the far stand-ins beside it, each a
    plant photographed standing (a Megascans pack's Billboard pictures)."""
    files = [p for p in sorted(folder.rglob("*")) if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".tga")]
    files = [p for p in files if ("billboard" in p.name.lower()) == whole and "preview" not in p.name.lower()]

    def find(*words):
        return next((p for w in words for p in files if w in p.name.lower()), None)
    colour, opacity = find("basecolor", "albedo", "diffuse"), find("opacity", "alpha")
    return (colour, opacity) if colour and opacity else None


def colour_of(rng, sward: str, dry: float) -> np.ndarray:
    """One strand's colour, ``dry`` 0..1 of the way from the greenest cell's shares to the driest's."""
    low, high = SHARES[sward]
    share = np.array(low) * (1 - dry) + np.array(high) * dry
    c = COLOURS[int(rng.choice(5, p=share / share.sum()))]
    return np.clip(c * rng.uniform(0.86, 1.14) + rng.uniform(-0.02, 0.02, 3), 0, 1).astype(np.float32)


def stand_ins(folder: Path, size: int = 2048) -> list[dict]:
    """The whole tufts of a pack that has them, as cut() gives its pieces."""
    found = pictures(folder, whole=True)
    if not found:
        return []
    colour = np.asarray(Image.open(found[0]).convert("RGB").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255
    mask = np.asarray(Image.open(found[1]).convert("L").resize((size, size), Image.LANCZOS), dtype=np.float32)
    mask = mask / max(mask.max(), 1)
    # A tuft's outer strands stand apart from it: joined to find the tuft, not to draw it.
    labels, _ = ndimage.label(ndimage.binary_dilation(mask > 0.3, iterations=3))
    out = []
    for k, box in enumerate(ndimage.find_objects(labels), 1):
        a = mask[box] * (labels[box] == k)
        ys, xs = np.nonzero(a > 0.4)
        if len(ys) < 1500:
            continue
        crop = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
        a, rgb = a[crop], colour[box][crop]
        # A row of clumps is cut into pieces about as wide as they are high, side by side.
        h, w = a.shape
        parts = max(1, round(w / (h * 1.6)))
        for n in range(parts):
            at = slice(n * w // parts, (n + 1) * w // parts)
            m, c = a[:, at], rgb[:, at]
            foot = np.nonzero((m > 0.4).sum(axis=1) > m.shape[1] * 0.12)[0]
            if not len(foot) or foot[-1] < h * 0.8:
                continue          # (it does not stand on the row's ground)
            m, c = m[:foot[-1] + 1], c[:foot[-1] + 1]
            lum = (c * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=2)
            mean = float((lum * m).sum() / max(m.sum(), 1))
            dry = np.clip((c[:, :, 0] - c[:, :, 1]) / np.maximum(c[:, :, 1], 0.02) * 2.2 + 0.62, 0, 1)
            out.append({"lum": np.clip(lum / max(mean, 0.01), 0, 2), "dry": dry, "mask": m, "blade": False, "whole": True, "sheet": folder.name})
    return out


def cut(folder: Path, size: int = 2048) -> list[dict]:
    """The separate pieces of a sheet, each stood on its root: {lum, dry, mask, blade (one strand, not a tuft)}."""
    found = pictures(folder)
    if not found:
        return []
    colour = np.asarray(Image.open(found[0]).convert("RGB").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255
    mask = np.asarray(Image.open(found[1]).convert("L").resize((size, size), Image.LANCZOS), dtype=np.float32)
    mask = mask / max(float(np.percentile(mask, 99.5)), 1)
    labels, count = ndimage.label(mask > 0.5)
    out = []
    for k, box in enumerate(ndimage.find_objects(labels), 1):
        h, w = box[0].stop - box[0].start, box[1].stop - box[1].start
        piece = labels[box] == k
        area = int(piece.sum())
        # Neither dust nor a patch of ground: a strand or a tuft fills little of the box round it.
        if area < 500 or max(h, w) < 90 or max(h, w) > size * 0.6 or area > 0.42 * h * w and min(h, w) > 60:
            continue
        rgb = colour[box]
        lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=2)
        dry = np.clip((rgb[:, :, 0] - rgb[:, :, 1]) / np.maximum(rgb[:, :, 1], 0.02) * 2.2 + 0.32, 0, 1)
        a = mask[box] * piece
        # Along its length: the principal axis. A lone strand is wider at its root than at its tip.
        ys, xs = np.nonzero(piece)
        c = np.cov(np.stack([xs, ys]))
        values, vectors = np.linalg.eigh(c)
        long = vectors[:, 1]
        blade = values[1] > 14 * max(values[0], 1e-3)
        if blade and max(h, w) < 0.14 * size:
            continue          # (a seed head or a broken end, not a strand)
        angle = np.degrees(np.arctan2(long[0], -long[1])) if blade else 0.0
        layers = [ndimage.rotate(v, angle, reshape=True, order=1) for v in (lum, dry, a)]
        ys, xs = np.nonzero(layers[2] > 0.5)
        if not len(ys):
            continue
        layers = [v[ys.min():ys.max() + 1, xs.min():xs.max() + 1] for v in layers]
        if blade:
            rows = (layers[2] > 0.5).sum(axis=1)
            q = max(1, len(rows) // 4)
            if rows[:q].mean() > rows[-q:].mean():
                layers = [v[::-1] for v in layers]
        mean = float((layers[0] * layers[2]).sum() / max(layers[2].sum(), 1))
        out.append({"lum": np.clip(layers[0] / max(mean, 0.01), 0, 2), "dry": layers[1], "mask": layers[2], "blade": bool(blade), "sheet": folder.name})
    return out


class Sheet:
    def __init__(self, h: int, w: int, wrap: bool = False):
        self.px = np.zeros((h, w, 4), dtype=np.float32)
        self.wrap = wrap

    def lay(self, piece: dict, x: float, y: float, tall: float, lean: float, strand: np.ndarray, shade: float, flip: bool, wide: float = 1.0, dryer: float = 0.0):
        """One piece stood with its root at (x, y), ``tall`` pixels high, leant by ``lean`` degrees."""
        k = tall / piece["mask"].shape[0]
        w = max(2, int(round(piece["mask"].shape[1] * k * wide)))
        if not piece.get("whole") and piece["mask"].shape[0] > 4 * piece["mask"].shape[1]:
            w = min(w, 7 + int(tall / 45))     # (a strand, never a leaf across half the tuft)
        h = max(3, int(round(tall)))

        def fit(v, scale):
            v = v[:, ::-1] if flip else v
            return np.asarray(Image.fromarray((np.clip(v / scale, 0, 1) * 255).astype("uint8")).resize((w, h), Image.LANCZOS), dtype=np.float32) / 255 * scale
        a, lum, dry = fit(piece["mask"], 1), fit(piece["lum"], 2), fit(piece["dry"], 1)
        # Where the root stands across the piece: its lowest rows.
        foot = a[-max(1, h // 14):].sum(axis=0)
        rx = float((foot * np.arange(w)).sum() / max(foot.sum(), 1e-3)) if foot.sum() > 0 else w / 2
        pad = int(np.hypot(w, h)) + 2
        big = np.zeros((2 * pad, 2 * pad, 3), dtype=np.float32)
        top, left = pad - h, pad - int(round(rx))
        big[top:top + h, left:left + w] = np.dstack([lum * a, dry * a, a])
        if abs(lean) > 0.5:
            big = ndimage.rotate(big, -lean, reshape=False, order=1)
        a = np.clip(big[:, :, 2], 0, 1)
        ys, xs = np.nonzero(a > 0.02)
        if not len(ys):
            return
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        a, lum, dry = a[y0:y1, x0:x1], big[y0:y1, x0:x1, 0] / np.maximum(a[y0:y1, x0:x1], 1e-3), big[y0:y1, x0:x1, 1] / np.maximum(a[y0:y1, x0:x1], 1e-3)
        ty, tx = np.arange(y0, y1) - pad + int(round(y)), np.arange(x0, x1) - pad + int(round(x))
        H, W = self.px.shape[:2]
        if self.wrap:
            ty, tx = ty % H, tx % W
            iy, ix = np.ix_(ty, tx)
        else:
            ky, kx = (ty >= 0) & (ty < H), (tx >= 0) & (tx < W)
            if not ky.any() or not kx.any():
                return
            a, lum, dry = a[ky][:, kx], lum[ky][:, kx], dry[ky][:, kx]
            iy, ix = np.ix_(ty[ky], tx[kx])
        under = self.px[iy, ix]
        # The strand over another shades it along its own edge.
        near = np.clip(ndimage.gaussian_filter(a, 1.6) * 1.25, 0, 1)[:, :, None]
        under[:, :, :3] *= 1 - 0.42 * near
        s = np.clip(a * 1.35 - 0.12, 0, 1)[:, :, None]
        dry = np.clip(dry + dryer - 0.35, 0, 1)[:, :, None] * 0.55
        if strand.ndim == 2:
            # A whole tuft's strands fan out from its foot: a colour for each of the fan's ribs.
            fan = (tx[None, :] - x) / np.maximum((y - ty[:, None]) * 0.9 + w * 0.3, 1)
            rib = (np.arctan(fan * 1.4) / np.pi + 0.5) * len(strand) * 1.3 + 0.5 * np.sin(ty[:, None] * 0.05 + fan * 9)
            rib = np.clip(rib if self.wrap else rib[ky][:, kx], 0, 1e4)
            # (Each runs into the next, over the tuft's own one colour, or a leaf across two was cut in two.)
            k, f = np.floor(rib).astype(int), (rib % 1)[:, :, None]
            f = f * f * (3 - 2 * f)
            strand = 0.45 * strand[:2].mean(axis=0) + 0.55 * (strand[k % len(strand)] * (1 - f) + strand[(k + 1) % len(strand)] * f)
        else:
            strand = strand[None, None]
        own = strand * (1 - dry) + COLOURS[3] * 0.9 * dry
        own = np.clip(own * (np.clip(lum, 0.35, 1.8)[:, :, None] ** 0.8) * shade, 0, 1)
        self.px[iy, ix] = np.dstack([under[:, :, :3] * (1 - s) + own * s, np.maximum(under[:, :, 3], s[:, :, 0])])


def dilate(px: np.ndarray, rounds: int = 12) -> np.ndarray:
    """The colours carried out past the grass's edge, so a smaller picture of it has no dark rim."""
    solid = px[:, :, 3] > 0.2
    where = ndimage.distance_transform_edt(~solid, return_distances=True, return_indices=True)
    out = px.copy()
    close = where[0] <= rounds
    for c in range(3):
        out[:, :, c] = np.where(close, px[:, :, c][tuple(where[1])], COLOURS[1][c] * 0.8)
    return out


def tufts(pieces: list[dict], rng: np.random.Generator) -> np.ndarray:
    sheet = np.zeros((SIZE, SIZE, 4), dtype=np.float32)
    blades = [p for p in pieces if p["blade"]]
    whole = [p for p in pieces if p.get("whole")]
    clumps = whole or [p for p in pieces if not p["blade"]] or blades
    # Whole tufts, where a pack has them: a lawn's from the mown-looking pack, the rest from the wild ones.
    low = [p for p in whole if "clump" in p["sheet"].lower()] or whole
    tall = [p for p in whole if "wild" in p["sheet"].lower()] or whole
    kept = {"lawn": low, "park": tall + low, "wild": tall}
    # A lawn is mown: its strands run out of the top of the cell, cut; a park's are let grow, each
    # its own height; the wild ones stand tall among short, and fall about.
    plan = {"lawn": dict(blades=78, clumps=12, tall=(1.0, 1.55), lean=15, wide=(0.42, 0.74), spread=1.0),
            "park": dict(blades=30, clumps=5, tall=(0.42, 0.97), lean=19, wide=(0.36, 0.66), spread=0.72),
            "wild": dict(blades=30, clumps=4, tall=(0.3, 0.97), lean=17, wide=(0.34, 0.62), spread=0.48)}
    for name, (y0, h, cells, w) in ROWS.items():
        p = plan[name]
        for cell in range(cells):
            s = Sheet(h - 2 * GAP, w - 2 * GAP)
            H, W = s.px.shape[:2]
            order = ["c"] * p["clumps"] + ["b"] * p["blades"]
            rng.shuffle(order)
            for n, which in enumerate(order):
                deep = n / len(order)
                x = W / 2 + (rng.random() - 0.5) * W * p["spread"]
                away = (x - W / 2) / (W / 2)
                pool = blades if which == "b" and blades else (kept[name] or clumps)
                piece = pool[int(rng.integers(len(pool)))]
                share = rng.uniform(*p["tall"])
                if which == "c" and piece.get("whole"):
                    share *= 0.8 if name != "lawn" else 0.6     # (as they stood, a little under the tallest strands)
                elif which == "c":
                    share *= 0.5 if name != "lawn" else 0.62
                lean = np.clip(rng.normal(away * p["lean"] * 1.1, p["lean"] * 0.55), -42, 42)
                s.lay(piece, x, H + 1, share * H, lean,
                      np.stack([colour_of(rng, name, cell / (cells - 1)) for _ in range(38)]) if piece.get("whole") else colour_of(rng, name, cell / (cells - 1)), 0.66 + 0.44 * deep, rng.random() < 0.5, rng.uniform(*p["wide"]) if which == "b" else 1.0)
            sheet[y0 + GAP:y0 + h - GAP, cell * w + GAP:(cell + 1) * w - GAP] = dilate(s.px)
    # The thatch: strands lying every way over one another, the lower the darker, and no gap.
    for name, (x0, y0, n) in THATCH.items():
        s = Sheet(n, n, wrap=True)
        s.px[:, :, :3], s.px[:, :, 3] = COLOURS[0] * 0.55, 1
        total = 2600
        pool = blades or clumps
        for k in range(total):
            piece = pool[int(rng.integers(len(pool)))]
            s.lay(piece, rng.random() * n, rng.random() * n, rng.uniform(30, 84), rng.uniform(-180, 180), colour_of(rng, name, 0), 0.5 + 0.5 * k / total,
                  rng.random() < 0.5, rng.uniform(0.4, 0.8), 0.28 if name == "dry" else 0.0)
        s.px[:, :, 3] = 1
        sheet[y0:y0 + n, x0:x0 + n] = s.px
    return sheet


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("raw", type=Path)
    ap.add_argument("--out", type=Path, default=ROOT / "docs/textures/grass")
    ap.add_argument("--name", default="tufts")
    ap.add_argument("--credit", type=Path, help="a JSON list of {asset, name, page, authors, license}, one a sheet used")
    a = ap.parse_args(argv)
    folders = [p for p in sorted(a.raw.iterdir()) if p.is_dir()] or [a.raw]
    pieces = [piece for f in folders for piece in cut(f) + stand_ins(f)]
    if len(pieces) < 6:
        raise SystemExit(f"only {len(pieces)} strands found under {a.raw}")
    for f in folders:
        mine = [p for p in pieces if p["sheet"] == f.name]
        print(f.name, len(mine), "pieces,", sum(p["blade"] for p in mine), "of them single strands,", sum(bool(p.get("whole")) for p in mine), "whole tufts")
    sheet = tufts(pieces, np.random.default_rng(SEED))
    a.out.mkdir(parents=True, exist_ok=True)
    file = a.out / f"{a.name}.png"
    Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype("uint8"), "RGBA").save(file, optimize=True)
    solid = sheet[:, :, 3] > 0.5
    stats = {k: round(float(solid[y:y + h].mean()), 3) for k, (y, h, _c, _w) in ROWS.items()}
    credit = json.loads(a.credit.read_text()) if a.credit else [{"asset": f.name} for f in folders]
    (a.out / f"{a.name}.json").write_text(json.dumps({"schema": "kerbside.grass_tufts/1", "tool": "tools/materials/grass_tufts.py", "size": SIZE,
                                                      "strands_cut": len(pieces), "covered": stats, "sources": credit}, indent=1) + "\n")
    print(file, file.stat().st_size, stats)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
