"""The Megascans tree build's way to the store (tools/quixel_trees/publish.py)."""

import importlib.util
import json
import re
from pathlib import Path

import pytest

TOOLS = Path(__file__).resolve().parents[1] / "tools" / "quixel_trees"


def _publish():
    spec = importlib.util.spec_from_file_location("quixel_publish", TOOLS / "publish.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _build(folder: Path) -> Path:
    folder.mkdir()
    (folder / "trees.json").write_text(json.dumps({"kits": {"oak": {}}}))
    for name in (
        "far.glb",
        "oak.glb",
        "oak-leaf.webp",
        "oak-leaf-n.webp",
        "oak-bark.webp",
        "oak-bark-n.webp",
    ):
        (folder / name).write_bytes(name.encode())
    return folder


class _Store:
    def __init__(self):
        self.put = []

    def put_file(self, key, source, content_type, cache_control):
        assert source.is_file() and content_type and "immutable" in cache_control
        self.put.append(key)


def test_a_build_goes_up_under_its_own_name_and_its_index_last(tmp_path):
    publish = _publish()
    build, store = _build(tmp_path / "b"), _Store()
    prefix = publish.publish(build, store)
    assert prefix == f"trees/{publish.stamp(build)}"
    assert len(store.put) == 7 and store.put[-1] == f"{prefix}/trees.json"
    at = publish.lay_out(build, tmp_path / "store")
    assert (at / "oak.glb").is_file() and at.name == publish.stamp(build)


def test_a_changed_file_changes_the_name_and_a_missing_one_stops_it(tmp_path):
    publish = _publish()
    build = _build(tmp_path / "b")
    was = publish.stamp(build)
    (build / "oak.glb").write_bytes(b"other")
    assert publish.stamp(build) != was
    (build / "oak-leaf.webp").unlink()
    with pytest.raises(SystemExit, match=r"oak-leaf\.webp"):
        publish.check(build)


def test_every_kit_built_by_a_script_has_a_source():
    sources = json.loads((TOOLS / "sources.json").read_text())
    kits = json.loads((TOOLS / "kits.json").read_text())
    assert set(kits) <= set(sources)
    palms = (TOOLS / "palms.py").read_text()
    for name in set(sources) - set(kits):
        assert re.search(rf"make\(\s*[\"']{name}[\"']", palms), name


def test_a_limb_keeps_its_thickness_at_a_few_dozen_faces():
    """Simplified as a mesh, a branch went flat and stood in the crown as a black blade (2026-12-27)."""
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    spec = importlib.util.spec_from_file_location("quixel_limbs", TOOLS / "limbs.py")
    limbs = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(limbs)
    # A bent branch, 3 m long and 8 cm thick at its foot, half that at its tip.
    s = np.linspace(0, 1, 120)
    P = np.stack([0.5 * s**2, 3 * s, 0.2 * np.sin(3 * s)], 1)
    r = 0.04 * (1 - 0.5 * s)
    V, F, U = limbs.tube(P, r, 20, 1.0, 0)
    step = np.linalg.norm(np.diff(P, axis=0), axis=1)
    solid = float((np.pi * r[1:] ** 2 * step).sum())

    def volume(v, f):
        t = v[f] - v.mean(0)
        return float(np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6)

    for n in (24, 60, 200):
        v, f, uv = limbs.limb(V, F, U, n)
        assert len(f) <= n + 8 and uv.shape == (len(f), 3, 2)
        assert 0.5 < volume(v, f) / solid < 1.35, n   # (positive: its faces look outward)
        assert v[:, 1].min() < 0.05 and v[:, 1].max() > 2.8
