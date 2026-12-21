"""Where no species has been grown for the city, Unreal's own grown sample trees stand in for the
page's crowns of cards (tools/unreal/vegetation_setup.py, 2026-12-21)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _vegetation():
    spec = importlib.util.spec_from_file_location("vegetation_setup", ROOT / "tools/unreal/vegetation_setup.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_street_trees_take_the_engine_broadleaf_and_conifers_the_conifer(monkeypatch):
    veg = _vegetation()
    for kind in ("model:round", "model:gnarled", "model:slender"):
        assert all("Deciduous" in p for p in veg.engine_sample_paths(kind)), kind
    assert all("Conifer" in p for p in veg.engine_sample_paths("conifer"))
    assert veg.engine_sample_paths("palm") == [], "no palm is shipped: the page's palms stay"
    monkeypatch.setenv("KERBSIDE_ENGINE_TREES", "0")
    assert veg.engine_sample_paths("model:round") == []


def test_the_project_enables_the_plugin_whose_trees_are_used():
    source = (ROOT / "tools/unreal/install_runtime.py").read_text()
    assert '"ProceduralVegetationEditor",' in source
    veg = (ROOT / "tools/unreal/vegetation_setup.py").read_text()
    # Only a static mesh is planted as instances; a grown city species comes first.
    assert "isinstance(found, unreal.StaticMesh)" in veg and "static_from_skeletal(found" in veg
    assert 'for path in [f"{FOLDER}/{asset_name(kind)}", *samples]:' in veg
    assert json.loads((ROOT / "docs/object-catalogue.json").read_text())
