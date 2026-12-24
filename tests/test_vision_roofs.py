"""The roof reader's parts, offline: a made-up roof measured from made-up heights, the closed lists, the driver."""

from __future__ import annotations

import json
import signal
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools/vision/roofs"
FILES = [ROOT / "tools/vision/roofs/area.py", ROOT / "tools/vision/roofs/rasters.py", ROOT / "tools/vision/roofs/photos.py",
         ROOT / "tools/vision/roofs/windows.py", ROOT / "tools/vision/roofs/surface.py", ROOT / "tools/vision/roofs/colour.py",
         ROOT / "tools/vision/roofs/place.py", ROOT / "tools/vision/roofs/greycard.py", ROOT / "tools/vision/roofs/fit.py",
         ROOT / "tools/vision/roofs/measure.py", ROOT / "tools/vision/roofs/measure_run.py", ROOT / "tools/vision/roofs/layout.py",
         ROOT / "tools/vision/roofs/labelsheet.py", ROOT / "tools/vision/roofs/sidebyside.py", ROOT / "tools/vision/roofs/score.py",
         ROOT / "tools/vision/roofs/ask.py", ROOT / "tools/vision/roofs/reader.py", ROOT / "tools/vision/roofs/bench.py",
         ROOT / "tools/vision/roofs/driver.py", ROOT / "tools/vision/roofs/tally.py", ROOT / "tools/vision/roofs/combine.py", ROOT / "tools/vision/roofs/check2010.py",
         ROOT / "tools/vision/roofs/ROOFS-FORMAT.md", ROOT / "tools/vision/roofs/kaggle_read.py",
         ROOT / "tools/vision/roofs/kernels/grids.py", ROOT / "tools/vision/roofs/kernels/read.py", ROOT / "tools/vision/roofs/vocabulary.json"]
sys.path.insert(0, str(TOOLS))
pytest.importorskip("cv2")

import ask  # noqa: E402
import check2010  # noqa: E402
import colour  # noqa: E402
import combine  # noqa: E402
import driver  # noqa: E402
import fit  # noqa: E402
import measure  # noqa: E402
import reader  # noqa: E402
import surface  # noqa: E402
from windows import CELL, Frame  # noqa: E402


def lot(wide=8.0, deep=20.0):
    """A house lot with its street side along the bottom."""
    x0, y0 = 550000.0, 4183000.0
    return Frame([[x0, y0], [x0 + wide, y0], [x0 + wide, y0 + deep], [x0, y0 + deep]], 180.0)


def heights(frame, roof, ground=10.0):
    """What Store.heights gives, for a surface ``roof(x, y)`` in metres over the ground (nan: no building)."""
    yy, xx = np.mgrid[0:frame.rows, 0:frame.cols]
    x, y = frame.left + (xx + 0.5) * CELL, frame.top - (yy + 0.5) * CELL
    inside = surface.polygon_mask(frame, frame.ring)
    noise = np.random.default_rng(1).normal(0, 0.015, x.shape)
    z = np.where(inside, ground + roof(x, y) + noise, ground + noise).astype(np.float32)
    ones = np.ones(z.shape, bool)
    return {"top": z, "mid": z, "low": z, "valid": ones, "n": ones * 5, "multi": np.zeros(z.shape, np.float32),
            "strength": np.full(z.shape, 3000, np.int32), "ground": np.full(40, ground, np.float32)}


def shape_of(roof, **size):
    frame = lot(**size)
    h = heights(frame, roof)
    s = surface.read_surface(frame, h, frame.ring)
    walls = surface.parapets(frame, frame.ring, s)
    things = surface.small_things(frame, h, s)
    return fit.fit_shape(fit.load(), surface.describe(frame, h, s, frame.ring, walls, things)), s, things


def test_every_file_is_there():
    assert all(p.exists() for p in FILES)


def test_vocabulary_is_closed_and_drawn():
    v = fit.load()
    for part in ("shapes", "materials", "features"):
        ids = [e["id"] for e in v[part]]
        assert len(ids) == len(set(ids))
    assert len(v["shapes"]) >= 40 and len(v["materials"]) >= 40
    assert all("plan" in e and e["expect"] for e in v["shapes"])
    assert all(e["lab"] and e["drawing"] for e in v["materials"])


@pytest.mark.parametrize(("roof", "want"), [
    (lambda x, y: 0 * x + 9, {"flat_plain", "flat_parapet"}),
    (lambda x, y: 11 - 0.8 * np.abs(x), {"gable_front"}),
    (lambda x, y: 11 - 0.4 * np.abs(y), {"gable_side"}),
    (lambda x, y: np.where(y > 3, 6.0, 9.0), {"flat_step_rear_low"}),
    (lambda x, y: np.where(np.abs(y) > 5, 6.0, 9.0), {"flat_setback_top"}),
    (lambda x, y: 11 - 1.4 * np.abs(x), {"gable_front"}),   # steep: once read as flat
])
def test_shapes_from_heights(roof, want):
    got, _, _ = shape_of(roof)
    assert got["id"] in want, got


def test_a_box_is_found_where_it_stands():
    _, _, things = shape_of(lambda x, y: np.where((np.abs(x - 1) < 0.75) & (np.abs(y + 2) < 0.75), 9.9, 9.0))
    assert len(things) == 1
    assert np.hypot(things[0]["at"][0] - 1, things[0]["at"][1] + 2) < 0.3
    assert abs(things[0]["height_m"] - 0.9) < 0.15


def test_a_light_well_is_found_and_a_low_rear_is_not_one():
    _, s, _ = shape_of(lambda x, y: np.where((np.abs(x) < 1.2) & (np.abs(y) < 1.5), 1.0, 9.0))
    assert len(s["wells"]) == 1
    _, s, _ = shape_of(lambda x, y: np.where(y > 3, 4.0, 9.0))
    assert not s["wells"]


def test_leftovers_of_walls_are_not_things():
    assert surface.crumb([[0, 0], [5, 0], [5, 3], [4.7, 3], [4.7, 0.3], [0, 0.3]])
    assert not surface.crumb([[0, 0], [2, 0], [2, 1], [0, 1]]) and not surface.crumb(None)
    box = {"ring": [[0, 0], [3, 0], [3, 2], [0, 2]], "area_m2": 6.0, "kind": "machinery"}
    assert measure._side_of({"from": [0, 2.2], "to": [3, 2.2]}, [box])
    assert not measure._side_of({"from": [0, 4], "to": [3, 4]}, [box])
    assert measure._is_post({"at": [1, 4.2]}, [{"from": [0, 4], "to": [3, 4]}])


def test_outline_moves_onto_the_edges():
    frame = lot()
    h = heights(frame, lambda x, y: 0 * x + 9)
    z = np.roll(h["mid"], 3, axis=1)
    dx, dy, gain = surface.outline_offset(frame, z)
    assert abs(dx - 0.75) <= 0.26 and abs(dy) <= 0.26 and gain > 0


def test_colour_steps():
    assert colour.delta_e([50, 0, 0], [50, 0, 0]) == 0
    white, black = colour.to_lab(np.uint8([[[255, 255, 255], [0, 0, 0]]]), (1.8, 1.8, 2.0))[0]
    assert white[0] > 99 and black[0] < 1   # the tone curve leaves both ends alone
    best = colour.fit_material(fit.load()["materials"], [92, 0, 2], 1.0, 3.0, 5000)
    assert best["family"] == "membrane"


def roof_result():
    numbers = {"flat": 1.0, "pitched": 0.0, "levels": 1, "parapet": 0.6}
    return {"state": "measured", "revision": "r", "shape": {"id": "flat_parapet", "numbers": numbers}, "main_part": "p1",
            "parts": [{"id": "p1", "pitch_deg": 1.0, "colour": {"lab": [92, 0, 2]}, "material": {"grain": 3.0}}],
            "features": [{"id": "f1", "kind": "vent", "at": [0, 0], "size": [0.5, 0.5], "height_m": 0.4},
                         {"id": "f2", "kind": "parapet", "from": [0, 0], "to": [1, 0]},
                         {"id": "f3", "kind": "railing", "from": [0, 0], "to": [3, 0], "height_m": 1.0}]}


def test_combined_record_keeps_place_and_caps_confidence():
    got = roof_result() | {"district": "Marina", "block": "1", "outline": [[-1, -1], [1, -1], [1, 1]], "ground_height_navd88_m": 5.0, "roof_edge": [],
                           "height_m": {"main": 9.0, "top": 10.0}, "facets": [],
                           "place": {"lon": 0, "lat": 0, "origin_utm10n": [10.0, 20.0], "street": "X", "street_side_faces_deg": 180.0, "outline_moved_m": [0, 0]}}
    got["shape"] |= {"confidence": 0.95, "closest": "flat_parapet", "coarse": "flat", "runner_up": {"id": "flat_plain"}}
    got["parts"][0] |= {"kind": "flat", "area_m2": 9.0, "height_m": 9.0, "ring": []}
    got["parts"][0]["colour"] |= {"hex": "#ffffff", "source": "noaa-2022", "confidence": 0.9}
    got["parts"][0]["material"] |= {"id": "membrane_white", "family": "membrane", "runner_up": {"id": "gravel_white"}, "confidence": 0.5}
    for f in got["features"]:
        f.update(how="measured", confidence=0.95)
    out = combine.compact(got)
    frame = lot()
    assert np.allclose(out["x_axis"], frame.u, atol=1e-4) and np.allclose(out["y_axis"], frame.v, atol=1e-4)
    assert out["shape"]["confidence"] <= 0.85
    rail = next(t for t in out["things"] if t["kind"] == "railing")
    assert rail["confidence"] <= 0.31 and rail["not_proven"]
    assert "not_proven" not in next(t for t in out["things"] if t["kind"] == "vent")


def test_plane_of_scattered_points():
    p = np.random.default_rng(2).uniform(0, 6, (60, 2))
    pitch, down, _ = check2010.plane(np.column_stack([p, 9 - 0.5 * p[:, 0]]))
    assert abs(pitch - 26.57) < 0.1 and down[0] > 0


def test_question_and_answer_stay_inside_the_lists():
    text, asked = ask.question(fit.load(), roof_result())
    assert asked["things"] == ["f1", "f3"] and "flat_parapet" in asked["shapes"]
    good = ask.read_back('<think>{"shape": 1}</think> Sure: {"shape": "flat_parapet", "covering": "membrane_white", "things": {"1": "nothing", "2": "dragon"}}', asked)
    assert good["shape"] == "flat_parapet" and good["covering"] == "membrane_white"
    assert good["things"] == {"f1": "nothing"} and good["unanswered"] == 1
    assert ask.read_back('{"shape": "igloo", "covering": "straw"}', asked)["shape"] is None
    with pytest.raises(ValueError):
        ask.read_back("I cannot say.", asked)
    ask.read_back(reader.StandIn().ask([], text)["text"], asked)


def test_trial_calls_run_out(tmp_path):
    ledger = reader.Ledger(tmp_path / "calls.jsonl", 2)
    ledger.take("a")
    ledger.take("b")
    with pytest.raises(reader.Refused):
        reader.Ledger(tmp_path / "calls.jsonl", 2).take("c")


def test_retry_after():
    assert reader.retry_after("7") == 7 and reader.retry_after(None) is None and reader.retry_after("99999") == 3600


def quiet(tmp_path):
    status = driver.Status(tmp_path / "status.json", beat=60)
    status.stopped.set()
    return status


def test_reading_waits_retries_and_never_repeats(tmp_path):
    asked, waits = [], []
    trouble = {"b": [reader.Wait("http 429", 42), None], "c": [ValueError("x")] * 3}

    def one(i):
        asked.append(i)
        exc = trouble.get(i, []).pop(0) if trouble.get(i) else None
        if exc:
            raise exc
        return {"id": i}

    class Clock(driver.Breaker):
        def failed(self, asked_wait=None):
            waits.append(super().failed(asked_wait))
            return 0

    got = driver.read_all(["a", "b", "c"], one, tmp_path / "read", quiet(tmp_path), lambda: False, Clock(), sleep=lambda s: None)
    assert got == {"done": 2, "failed": 1} and waits == [42] and asked.count("c") == 3
    asked.clear()
    driver.read_all(["a", "b", "c"], one, tmp_path / "read", quiet(tmp_path), lambda: False, Clock())
    assert asked == []


def test_breaker_waits_longer():
    b = driver.Breaker()
    waits = [b.failed() for _ in range(8)]
    assert waits == sorted(waits) and waits[-1] == driver.WAITS[-1]


WORKER = """
import json, sys, time
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import driver, reader
root = Path(sys.argv[2])
status = driver.Status(root / "status.json", beat=0.2)
def one(i):
    with (root / "asked.log").open("a") as f: f.write(i + "\\n")
    if i == "05" and not (root / "hung").exists():
        (root / "hung").write_text("x"); time.sleep(600)
    time.sleep(0.05)
    return {"id": i}
driver.read_all([f"{n:02d}" for n in range(12)], one, root / "read", status, lambda: False, driver.Breaker())
status.close()
"""


def test_killed_and_hung_workers_are_taken_up_again(tmp_path):
    (tmp_path / "worker.py").write_text(WORKER)
    command = [sys.executable, str(tmp_path / "worker.py"), str(TOOLS), str(tmp_path)]
    first = subprocess.Popen(command)
    while len(list((tmp_path / "read").glob("[0-9]*.json")) if (tmp_path / "read").exists() else []) < 3:
        time.sleep(0.02)
    first.send_signal(signal.SIGKILL)
    first.wait()
    kept = {p.name: p.stat().st_mtime_ns for p in (tmp_path / "read").glob("[0-9]*.json")}
    assert driver.watch(tmp_path, command, stall=1.5, look=0.2) == 0
    assert len(list((tmp_path / "read").glob("[0-9]*.json"))) == 12
    assert all((tmp_path / "read" / n).stat().st_mtime_ns == t for n, t in kept.items())
    assert "no progress" in json.loads((tmp_path / "watchdog.jsonl").read_text().splitlines()[0])["why"]
