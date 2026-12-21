"""The library of the owner's Spawn pieces (tools/spawn-kit): every model listed is a real glTF of
the size and budget its index says, sourced as the owner's own, and every model the page asks for
is in it."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STREET = ROOT / "docs/city/models/spawn"
INTERIOR = ROOT / "docs/interior-assets/spawn"
PAGE = ROOT / "src/smc/renderer/page/module"


def _index(folder: Path, name: str) -> dict:
    data = json.loads((folder / name).read_text())
    assert data["schema"] == "kerbside.spawn_models/1"
    return data["models"]


def test_every_model_is_a_gltf_within_its_budget_and_the_owners_own():
    for folder, name, budget in ((STREET, "models.json", 12_000), (INTERIOR, "library.json", 30_000)):
        models = _index(folder, name)
        assert models, folder
        for key, row in models.items():
            glb = folder / row["file"]
            assert glb.read_bytes()[:4] == b"glTF", key
            assert 0 < row["triangles"] <= budget, key
            assert row["license"] == "owner's content" and row["source"].startswith("https://"), key
            assert all(v > 0 for v in row["size_m"]), key
            if row["far_file"]:
                assert (folder / row["far_file"]).read_bytes()[:4] == b"glTF", key
                assert row["far_triangles"] <= row["triangles"], key
            # Small enough to fetch as you walk past.
            assert glb.stat().st_size < 1_200_000, key


#: Spawn street models placed by placeStreetModels alone (module 10), one model at every distance.
SINGLE = {"bollard", "a-board", "street-tub", "patio-shade"}


def test_the_page_asks_only_for_models_in_the_library():
    street = _index(STREET, "models.json")
    js = "\n".join(p.read_text() for p in sorted(PAGE.glob("*.js")))
    asked = set(re.findall(r'"spawn/([a-z0-9-]+)"', js))
    asked |= {f"{m}" for m in re.findall(r'models: \[([^\]]+)\]', js[js.index("STREET_OBJECT_KINDS"):]) for m in re.findall(r'"([a-z0-9-]+)"', m)}
    assert asked, "no Spawn models asked for"
    for model in asked:
        assert model in street, model
        # (A model drawn the same at every distance has no far file: the bollard, a.board, tub, shade.)
        single = re.search(rf'{model.replace("-", "_")}: \{{[^}}]*far: false', js) or model in SINGLE
        assert street[model]["far_file"] or single, f"{model}: drawn as a near/far pair"
    kit = (ROOT / "docs/city/line-kit.mjs").read_text()
    interior = _index(INTERIOR, "library.json")
    for file in re.findall(r'"(till-\d+)\.glb"', kit):
        assert file in interior, file


def test_the_street_objects_are_mapped_points_with_known_kinds():
    data = json.loads((ROOT / "docs/street-objects.json").read_text())
    assert data["schema"] == "kerbside.street_objects/1" and "ODbL" in data["source"]
    kinds = {"hydrant", "post_box", "drinking_fountain", "bollard", "phone_box", "news_rack"}
    assert {o["kind"] for o in data["objects"]} <= kinds
    assert len(data["objects"]) > 1000
    for o in data["objects"][:200]:
        lon, lat = o["p"]
        assert -122.6 < lon < -122.3 and 37.6 < lat < 37.9
    catalogue = json.loads((ROOT / "docs/object-catalogue.json").read_text())["surfaces"]["exact"]
    for surface in ("furniture:hydrant", "furniture:post_box", "furniture:drinking_fountain", "furniture:bollard",
                    "furniture:phone_box", "furniture:news_rack", "furniture:tree_grate", "house_trim"):
        assert surface in catalogue, surface
