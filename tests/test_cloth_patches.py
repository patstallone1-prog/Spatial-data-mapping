"""The passers-by's baked clothes: no black between the patches, and one cloth beside its own kind (docs/232-body.md)."""
import sys
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("scipy")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
import patches  # noqa: E402

RED, GREY, SIZE = (160, 70, 45), (105, 105, 90), 256


def strewn(seed=3):
    """Patches of a red and of a grey cloth strewn over a black picture, as the unwrapping leaves them."""
    rng, colour, uv, tri, whose = np.random.default_rng(seed), np.zeros((SIZE, SIZE, 3), np.uint8), [], [], []
    for row in range(8):
        for col in range(8):
            w, h = rng.integers(9, 24, 2)
            x, y, red = col * 32 + 4, row * 32 + 4, bool(rng.integers(2))
            colour[y - 1:y + h + 1, x - 1:x + w + 1] = RED if red else GREY
            k = len(uv)
            uv += [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
            tri += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
            whose += [red, red]
    relief, shade = np.full((SIZE, SIZE, 3), 128, np.uint8), np.where(colour.max(2, keepdims=True) > 0, 255, 0).astype(np.uint8).repeat(3, 2)
    return np.array(uv) / SIZE, np.array(tri), np.array(whose), colour, relief, shade


def copies(p):
    out = [p.astype(float)]
    while out[-1].shape[0] > 8:
        q = out[-1]
        out.append((q[::2, ::2] + q[1::2, ::2] + q[::2, 1::2] + q[1::2, 1::2]) / 4)
    return out


def off(colour, uv, tri, whose, level):
    """The most any patch's colour is off its own cloth's, seen in the picture's ``level``-th smaller copy."""
    p = copies(colour)[level]
    mid = np.clip((uv[tri].mean(1) * p.shape[0]).astype(int), 0, p.shape[0] - 1)
    return np.abs(p[mid[:, 1], mid[:, 0]] - np.where(whose[:, None], RED, GREY)).max(1)


def test_near_by_and_far_off_every_patch_has_its_own_cloths_colour():
    uv, tri, whose, colour, relief, shade = strewn()
    (moved,), new, _, scale = patches.again([uv], [tri], colour, [relief, shade])
    assert scale > .9                                             # (no less sharp)
    assert off(new, moved, tri, whose, 0).max() <= 2
    assert np.median(off(colour, uv, tri, whose, 4)) > 20         # (as it was: black and the other cloth in every one)
    assert np.median(off(new, moved, tri, whose, 4)) < 4


def test_nothing_black_is_left_and_no_shade_is_black():
    uv, tri, _, colour, relief, shade = strewn()
    _, new, (_, lit), _ = patches.again([uv], [tri], colour, [relief, shade * 0])
    assert (colour.max(2) == 0).mean() > .4 and new.max(2).min() > 60 and lit[..., 0].min() >= patches.DARKEST


def test_reaching_over_a_seam_meets_the_same_cloth():
    # (What a coarser cut does: a triangle with its corners in three patches of one cloth.)
    uv, tri, whose, colour, relief, shade = strewn()
    (moved,), new, _, _ = patches.again([uv], [tri], colour, [relief, shade])

    def wrong(u, p):
        bad = []
        for red in (True, False):
            mids = u[tri[whose == red]].mean(1)
            between = (mids[:-1, None] * np.linspace(0, 1, 9)[None, :, None] + mids[1:, None] * np.linspace(1, 0, 9)[None, :, None]).reshape(-1, 2)
            at = np.clip((between * SIZE).astype(int), 0, SIZE - 1)
            bad.append(np.abs(p[at[:, 1], at[:, 0]].astype(int) - (RED if red else GREY)).max(1) > 20)
        return np.concatenate(bad).mean()
    assert wrong(uv, colour) > .25 and wrong(moved, new) < .1


def test_who_shares_whose_pictures():
    assert patches.shares(["female_01", "female_01_2", "female_01_3", "female_01_4", "male_police_01", "male_police_01_2"]) == {
        "female_01": ["female_01"], "female_01_2": ["female_01_2", "female_01_3", "female_01_4"], "male_police_01": ["male_police_01"], "male_police_01_2": ["male_police_01_2"]}
