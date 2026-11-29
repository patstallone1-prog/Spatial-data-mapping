"""The designed-front paint audit (scripts/audit_exterior_paint.py, docs/84-buildings.md)."""

from __future__ import annotations

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _audit():
    spec = importlib.util.spec_from_file_location("audit_exterior_paint", ROOT / "scripts/audit_exterior_paint.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_paint_past_the_property_line_a_split_through_a_window_and_same_paint_are_found() -> None:
    audit = _audit()
    pts = [[-122.44, 37.80], [-122.4399, 37.80], [-122.4399, 37.8001], [-122.44, 37.8001]]
    plan = {"canonical_points": pts, "facades": [
        {"id": "f0", "edge": 0, "a": [0, 0], "b": [10, 0], "u0": 0, "u1": 5.2, "tenant_id": "0", "palette": {"wall": "#e3e1d9"},
         "openings": [{"kind": "window", "u": 4.5, "w": 1.5}]},
        {"id": "f1", "edge": 0, "a": [0, 0], "b": [10, 0], "u0": 5.2, "u1": 10.4, "tenant_id": "1", "palette": {"wall": "#e3e1d9"},
         "openings": []},
    ]}
    counts = audit.audit({"1": plan}, (-123, 37, -122, 38))["counts"]
    assert counts["paint_past_property_line"] == 1           # f1 runs to 10.4 on a 10 m wall
    assert counts["split_through_opening"] == 1              # the split at 5.2 is in f0's window
    assert counts["opening_outside_its_tenant"] == 1         # that window runs past f0's paint
    assert counts["touching_tenants_same_paint"] == 1
    assert audit.delta_e("#000000", "#ffffff") > 99
