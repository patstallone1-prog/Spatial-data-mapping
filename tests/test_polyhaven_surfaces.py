"""Poly Haven's near-surface photographs and park models (docs/86-surfaces-and-polyhaven.md): the
pictures are where the page reads them and the size it expects, each kind's numbers in module 02
are the ones Blender wrote, every kind is laid on something, and the models keep to the near
triangle budget and are drawn in place of the boxes they replace."""

from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NEAR = ROOT / "docs/textures/near"
STREET = ROOT / "docs/city/models/street"
MODULES = ROOT / "src/smc/renderer/page/module"
sys.path.insert(0, str(ROOT / "tools/materials"))

import polyhaven_models  # noqa: E402
import polyhaven_near  # noqa: E402


def jpeg_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    assert data[:2] == b"\xff\xd8", path
    i = 2
    while i < len(data):
        marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
        if 0xC0 <= marker <= 0xC2:
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + length
    raise AssertionError(f"{path}: no frame header")


def module(prefix: str) -> str:
    return next(MODULES.glob(f"{prefix}-*.js")).read_text()


def near_kinds() -> dict[str, dict]:
    """Module 02's Poly Haven kinds: name -> {tile_m, mean, relief, detail, source}."""
    text = module("02")
    out = {}
    for m in re.finditer(r'^\s+"?([\w-]+)"?: \{ tile_m: ([\d.]+), mean: \[([^\]]+)\], relief: ([\d.]+), detail: ([\d.]+), source: "polyhaven:(\w+)" \},$', text, re.M):
        out[m.group(1)] = {"tile_m": float(m.group(2)), "mean": [float(x) for x in m.group(3).split(",")],
                           "relief": float(m.group(4)), "detail": float(m.group(5)), "asset": m.group(6)}
    return out


def test_every_kind_has_its_two_pictures_at_the_sizes_the_page_reads():
    sources = json.loads((NEAR / "sources.json").read_text())["kinds"]
    assert set(sources) == set(polyhaven_near.KINDS)
    for kind, row in sources.items():
        assert row["license"] == "CC0-1.0" and row["source"] == "Poly Haven" and row["authors"], kind
        assert row["asset"] == polyhaven_near.KINDS[kind]["asset"], kind
        assert jpeg_size(NEAR / f"{kind}-color.jpg") == (1024, 1024), kind
        assert jpeg_size(NEAR / f"{kind}-normal.jpg") == (512, 512), kind
    # (The four older photographs, ambientCG's, are left as they were.)
    for old in ("asphalt", "concrete", "wood", "painted-wood"):
        assert (NEAR / f"{old}-color.jpg").exists() and old not in sources


def test_the_page_lays_each_kind_with_the_numbers_blender_wrote():
    sources = json.loads((NEAR / "sources.json").read_text())["kinds"]
    kinds = near_kinds()
    assert set(kinds) == set(sources)
    for kind, k in kinds.items():
        u = sources[kind]["page_uniforms"]
        assert k["asset"] == sources[kind]["asset"]
        assert k["relief"] == u["relief"] and k["detail"] == u["detail"], kind
        assert all(abs(a - b) < 0.002 for a, b in zip(k["mean"], u["mean"], strict=True)), kind
        # (Sand is read at 6 m though the photograph spans 15: its grains a walk's size.)
        assert k["tile_m"] == (6.0 if kind == "sand" else sources[kind]["tile_m"]), kind


def test_the_tuning_damps_what_the_matt_light_cannot():
    for kind, spec in polyhaven_near.KINDS.items():
        assert 0 < spec["ao"] <= 1 and 0.5 <= spec["contrast"] <= 1 and 0.7 <= spec["knee"] < 1, kind
    stats = json.loads((NEAR / "sources.json").read_text())["kinds"]
    for kind, row in stats.items():
        # Neutral pictures (the surface's colour is the city's), but for brick and stone, which are
        # the wall outright.
        r, g, b = row["page_uniforms"]["mean"]
        if kind in ("brick", "stone"):
            assert r - b > 0.05, kind
        else:
            assert max(r, g, b) - min(r, g, b) < 0.04, kind


def test_every_kind_is_laid_on_a_surface():
    text = "".join(p.read_text() for p in MODULES.glob("*.js")) + (ROOT / "docs/nature-runtime.mjs").read_text()
    marks = {"stucco": '? "stucco"', "lawn": 'return NEAR_SURFACE.mark(texture, "lawn")', "soil": 'NEAR_SURFACE.mark(texture, "soil")',
             "sand": 'NEAR_SURFACE.mark(sandTexture(), "sand")', "roof-gravel": 'NEAR_SURFACE.mark(texture, "roof-gravel")',
             "court": 'NEAR_SURFACE.mark(texture, "court")', "stone": 'flatWallTexture("stone")', "brick": 'flatWallTexture("brick")',
             "trail": 'nearSurface:"trail"', "metal": 'nearSurface: "metal"'}
    assert set(marks) == set(polyhaven_near.KINDS)
    for kind, mark in marks.items():
        assert mark in text, f"{kind}: nothing marks it"
    m07 = module("07")
    assert 'material?.name === "stucco" ? "stucco"' in m07
    m13 = module("13")
    assert 'function stoneWallTexture() { return flatWallTexture("stone"); }' in m13
    assert 'function brickWallTexture() { return flatWallTexture("brick"); }' in m13
    # The masked park grass has its own hook: it lays the near photographs itself.
    m16 = module("16")
    assert "near.patch(shader, kind)" in m16 and "kindOf(material)" in m16


def test_the_park_models_keep_to_the_near_budget_and_replace_the_boxes():
    every = json.loads((STREET / "models.json").read_text())["models"]
    budget = json.loads((ROOT / "docs/city/objects.json").read_text())["lod"]["near_max_triangles"]
    # (The rest of the street folder is the owner's own Spawn pieces: test_spawn_library.py.)
    manifest = {name: row for name, row in every.items() if row["license"] != "owner's content"}
    assert set(manifest) == set(polyhaven_models.MODELS)
    for name, row in manifest.items():
        glb = STREET / row["file"]
        assert glb.read_bytes()[:4] == b"glTF", name
        assert row["license"] == "CC0-1.0" and row["authors"], name
        assert row["triangles"] <= budget, name
        assert all(f["metal"] == 0.0 and f["roughness"] >= 0.5 for f in row["finish"]), name
        assert glb.stat().st_size < 400_000, name
    # Sized along the ground only: a seat 0.45 m up, a table top 0.75 m.
    assert abs(manifest["picnic-table"]["size_m"][1] - 0.746) < 0.01
    assert 0.8 < manifest["park-bench"]["size_m"][1] < 0.95
    m18 = module("18")
    assert 'PARK_MODEL_FOR = [["park:picnic", "picnic-table"], ["park:bench", "park-bench"]]' in m18
    assert "city/models/street/${model}.glb" in m18 and "box.visible = false" in m18
    assert "placeParkModule(benchParts(" not in m18 and "placeParkModule(picnicParts(" not in m18


def test_the_office_models_are_the_set_fitted_cc0_and_small():
    office = ROOT / "docs/city/models/office"
    manifest = json.loads((office / "models.json").read_text())["models"]
    assert set(manifest) == set(polyhaven_models.OFFICE)
    for name, row in manifest.items():
        glb = office / row["file"]
        assert glb.read_bytes()[:4] == b"glTF", name
        assert row["license"] == "CC0-1.0" and row["authors"], name
        assert row["triangles"] <= polyhaven_models.OFFICE[name]["triangles"], name
        assert glb.stat().st_size < 200_000, name
    # Desks fitted along the ground (their own height); a 15-inch laptop, not Poly Haven's 65 cm one.
    assert manifest["office-desk"]["size_m"][0] == 1.4 and 0.7 < manifest["office-desk"]["size_m"][1] < 0.8
    assert abs(manifest["laptop"]["size_m"][0] - 0.36) < 0.01
