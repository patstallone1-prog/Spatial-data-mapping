"""The racing club's Python tools: the courses' pictures, and the list of what is recorded (tools/race, docs/222-racing.md)."""

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def load(name: str):
    spec = importlib.util.spec_from_file_location(f"race_{name}", ROOT / "tools" / "race" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def corner() -> dict:
    """East for 40 m, then north round a corner of 8 m."""
    pts = [[x, 0.0] for x in range(0, 41, 2)]
    pts += [[40 + 8 * math.sin(a), -8 + 8 * math.cos(a)] for a in (0.3, 0.6, 0.9, 1.2, 1.5)]
    pts += [[48.0, -8.0 - z] for z in range(2, 41, 2)]
    return {"id": "t", "name": "Test", "ring": False, "step": 2, "length": 90, "pts": pts, "left": [1.5] * len(pts), "right": [2.0] * len(pts)}


def test_a_course_is_drawn_with_its_one_bend(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    draw, course = load("draw"), corner()
    assert len(draw.bends(course)) == 1
    wide, high = 200, 200
    np.full(wide * high, 150, dtype=np.uint8).tofile(tmp_path / "t.gray")
    doc = {"x0": -20, "z0": -70, "w": wide, "h": high, "R": 0.5, "course": course, "names": [["Test Street", 0, 0, 40, 0]]}
    (tmp_path / "t.json").write_text(json.dumps(doc))
    monkeypatch.setattr(sys, "argv", ["draw.py", str(tmp_path)])
    draw.main()
    with Image.open(tmp_path / "t.png") as whole:
        assert whole.width == 1700
        # (On the line, half way along the first street.)
        red, _, blue = whole.getpixel((40 * 17, 70 * 17))
        assert red < 40 and blue > 220
    assert (tmp_path / "t-bends.png").exists()


def test_what_is_recorded_is_what_is_said() -> None:
    words = json.loads((ROOT / "docs" / "city" / "race-words.json").read_text(encoding="utf-8"))
    jobs = load("record").lines()
    his = [line for group in words["founder"].values() for line in group]
    yours = [line for group in words["you"].values() for line in group]
    assert len(jobs) == len(his) + 2 * len(yours)
    assert {job["text"] for job in jobs} == {line["t"] for line in his + yours}
    assert len({(job["voice"], job["id"]) for job in jobs}) == len(jobs), "no clip twice"
