"""Paint reaches Unreal through the ground RVT, not as coplanar meshes that fight (ground_layers)."""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
UNREAL = ROOT / "tools/unreal"
HAVE_THREE = (UNREAL / "node_modules/three").exists()


def module(name: str, monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", types.ModuleType("unreal"))
    spec = importlib.util.spec_from_file_location(name, UNREAL / f"{name}.py")
    found = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(found)
    return found


def node(script: str) -> dict:
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=UNREAL, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout.strip().splitlines()[-1])


# A 10 m road square at y=0, a 1 m paint square on it 2 mm up, a freeway deck 6 m over half of
# the road, and terrain 3 m below the road (hidden: it does not make the road stacked).
SCENE = """
import * as G from "./ground_layers.mjs";
const quad = (x0, z0, x1, z1, y) => new Float32Array([x0,y,z0, x1,y,z0, x1,y,z1, x0,y,z0, x1,y,z1, x0,y,z1]);
const road = quad(0, 0, 10, 10, 0), paint = quad(2, 2, 3, 3, 0.002), deck = quad(5, 0, 10, 10, 6), terrain = quad(-5, -5, 15, 15, -3);
const paintFar = quad(7, 7, 8, 8, 0.002);
const grid = G.groundGrid([{position: road}, {position: deck}, {position: terrain, terrain: true}]);
"""


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_only_what_is_covered_is_stacked_and_paint_keeps_clear_of_other_levels():
    out = node(SCENE + """
const writers = G.groundGrid([{position: road}, {position: deck}]);
const onDeck = quad(6, 6, 7, 7, 6.002);
console.log(JSON.stringify({
  roadUnderDeck: G.coveredAt(grid, 7, 0, 7), roadOpen: G.coveredAt(grid, 1, 0, 1), deck: G.coveredAt(grid, 7, 6, 7),
  terrainUnderRoad: G.coveredAt(grid, 1, -3, 1),
  paintOpen: [...G.trianglesWhere(grid, paint, G.coveredAt)], paintUnderDeck: [...G.trianglesWhere(grid, paintFar, G.coveredAt)],
  paintOnDeckOverRoad: [...G.trianglesWhere(writers, onDeck, G.otherLevelAt)],
  paintOverTunnelOnly: [...G.trianglesWhere(G.groundGrid([{position: road}]), paint, G.otherLevelAt)],
}));""")
    assert out["roadUnderDeck"] is True and out["roadOpen"] is False   # under the freeway: own colour
    assert out["deck"] is False                                        # the deck itself writes the RVT
    assert out["terrainUnderRoad"] is True                             # covered terrain writes nothing
    assert out["paintOpen"] == [0, 0] and out["paintUnderDeck"] == [1, 1]
    assert out["paintOnDeckOverRoad"] == [1, 1]   # a writing level below: stays a mesh, as before
    assert out["paintOverTunnelOnly"] == [0, 0]   # a tunnel below writes nothing: RVT paint


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_roles_come_from_the_catalogue_and_priority_from_the_page_depth_order():
    out = node("""
import { readFileSync } from "node:fs";
import * as G from "./ground_layers.mjs";
const catalogue = JSON.parse(readFileSync("../../docs/object-catalogue.json", "utf8"));
const s = new G.SurfaceStats();
const up = new Float32Array([0,0,0, 1,0,0, 1,0,1]);
s.note("road", G.depthOrder({}), up, [0]);
s.note("walk_underlay", G.depthOrder({polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2}), up, [0]);
s.note("marking", G.depthOrder({polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8}), up, [0]);
s.note("crossing", G.depthOrder({polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10}), up, [0]);
s.note("bike", G.depthOrder({}), up, [0]);
s.note("building", G.depthOrder({}), up, [0]);
s.note("marking:geometry", G.depthOrder({polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8}), up, [0]);
const r = G.surfaceRoles(s, catalogue);
console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.layer, v.priority ?? null, v.archetype]]))));
""")
    assert out["road"] == ["ground", 0, "ground.road"]
    assert out["walk_underlay"] == ["ground", 1, "ground.sidewalk"]
    assert out["bike"] == ["paint", 2, "ground.paint"]           # no bias of its own: still over the road
    assert out["marking"] == ["paint", 3, "ground.paint"]
    assert out["crossing"] == ["paint", 4, "ground.paint"]       # drawn over lane paint, as on the web
    assert out["building"][0] is None
    assert out["marking:geometry"][0] is None                    # kept as a mesh, never RVT paint


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_audit_counts_fights_left_in_the_main_pass_not_rvt_paint():
    out = node(SCENE + """
const meshes = (paintRole) => [{surface: "road", role: "ground", position: road},
  {surface: "walk_underlay", role: "ground", position: quad(0, 0, 10, 10, 0.004)},
  {surface: "marking", role: paintRole, position: paint}];
console.log(JSON.stringify({before: G.coplanarOverlaps(meshes(null)), after: G.coplanarOverlaps(meshes("paint"))}));
""")
    before, after = out["before"], out["after"]
    assert before["risk_m2"] == pytest.approx(2.0, rel=0.05)     # paint over both ground layers
    assert after["risk_m2"] == 0                                 # paint is RVT only now
    assert after["resolved_m2"] == pytest.approx(100, rel=0.05)  # two ground layers read one texel


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_baked_colour_is_the_page_colour_with_stacked_ground_marked():
    out = node("""
import * as G from "./ground_layers.mjs";
const vc = {itemSize: 3, array: new Float32Array([0.5, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])};
console.log(JSON.stringify({
  withVertex: [...G.bakedColours(6, vc, [0.2, 0.4, 0.8], (t) => (t ? 0 : 1))],
  plain: [...G.bakedColours(3, null, [0.2, 0.4, 0.8], () => 0.5)],
}));""")
    w = out["withVertex"]
    assert w[:4] == pytest.approx([0.1, 0.2, 0.4, 1])            # vertex colour x material colour
    assert w[12:16] == pytest.approx([0.2, 0.4, 0.8, 0])         # second triangle stacked: no RVT write
    assert out["plain"][:4] == pytest.approx([0.2, 0.4, 0.8, 0.5])


def test_ground_wears_the_paint_on_it_by_how_much_there_is_and_only_at_its_height(monkeypatch):
    g = module("ground_setup", monkeypatch)
    own, white = (0.3, 0.3, 0.3), (1.0, 1.0, 1.0)

    def at(**k):
        k = {"z": 0, "heights": [0] * 5, "nz": 1, "opacity": 1, **k}
        colour, rough = g.ground_blend(own, white, 0.9, 0.6, **k)
        return [round(c, 6) for c in colour], round(rough, 6)
    road = ([0.3] * 3, 0.9)
    assert at() == ([1.0] * 3, 0.6)                         # road under a lane line: the line
    # Between a crossing's bars and where paint has flaked away there is none: the road, not the
    # black of an empty texel (Nanite ground writes nothing into the texture itself).
    assert at(opacity=0) == road
    assert at(opacity=0.5) == ([0.65] * 3, 0.75)            # a worn edge: half of each
    assert at(nz=0.0) == road                               # a kerb's face keeps its own colour
    assert at(z=15) == road                                 # a kerb's top over a line at road level
    assert at(z=500) == road                                # a deck over a painted road
    assert at(z=0.4) == at()                                # a few mm between stacked ground layers
    # A line's edge, where the height's own texel is half empty: whole, by the texel beside it.
    assert at(z=1000, heights=[420, 1000, 0, 1000, 420]) == at()
    # The far ground is trimmed to 20 cm, and takes the paint all the same; a deck far off does not.
    assert at(z=20, away=20000) == at() and at(z=20) == road and at(z=20, away=g.FAR_FROM_CM) == road
    assert at(z=400, away=20000) == road
    far = (UNREAL.parents[1] / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideFar.h").read_text()
    finest = float(re.search(r"FinestCm = ([\d.]+)f", far)[1])
    assert finest <= g.FAR_MATCH_CM < 60 and f"{g.FAR_MATCH_CM}" in g.GROUND_HLSL
    # The HLSL is generated from the same constants the Python mirror reads.
    for value in (g.UP_MIN, g.UP_FADE, g.HEIGHT_MATCH_CM, g.HEIGHT_FADE_CM, g.EMPTY):
        assert str(value) in g.GROUND_HLSL
    source = (UNREAL / "ground_setup.py").read_text()
    assert 'if layer == "paint" and not unreal.KerbsideWorldLibrary.configure_ground_layer(' in source
    assert '_set(there, "r", 1.0)' in source and 'out, "Specular"' in source   # paint's share, over EMPTY


def test_roles_are_checked_against_the_catalogue(monkeypatch):
    sw = module("setup_world", monkeypatch)
    g = module("ground_setup", monkeypatch)
    good = {"surfaces": {"road": {"layer": "ground", "priority": 0}, "marking": {"layer": "paint", "priority": 3},
                         "marking:geometry": {"layer": None}}}
    g.validate(good, sw.archetype, sw.blocks)
    with pytest.raises(ValueError, match="exported as paint"):
        g.validate({"surfaces": {"building": {"layer": "paint", "priority": 1}}}, sw.archetype, sw.blocks)
    with pytest.raises(ValueError, match="exported as ground"):
        g.validate({"surfaces": {"marking": {"layer": "ground", "priority": 1}}}, sw.archetype, sw.blocks)
    # Paint kept as a mesh is still catalogued paint: no collision, no shadow.
    assert sw.archetype("marking:geometry")["id"] == "ground.paint" and not sw.blocks("marking:geometry")


def test_volume_covers_every_tile_square_with_fine_texels(monkeypatch):
    g = module("ground_setup", monkeypatch)
    manifest = {"tiles": [{"x0": -250, "x1": 0, "z0": 0, "z1": 250}, {"x0": 0, "x1": 2750, "z0": 250, "z1": 500}]}
    corner, size = g.volume_box(manifest, {"height_m": [-3.0, 120.0]})
    # (Any height San Francisco has, whatever the first areas': a hill's street added later has paint.)
    assert corner == (-25000, 0, -1200) and size[0] == size[1] == 300000 and size[2] == 30400
    log2 = g.tile_count_log2(size[0], g.COLOUR_TEXEL_CM)
    assert size[0] / (g.TILE_PX << log2) <= 1.2                  # 3 km: ~1 cm texels
    assert g.tile_count_log2(10_000_000, 1.2) == 12               # never past the engine's limit
    assert g.layers({}) is None                                   # an older export imports as before
    with pytest.raises(ValueError, match="contract"):
        g.layers({"ground_layers": {"contract": "rvt-v0"}})


CITY = [(ix, iz) for ix, iz in ((-10, 3), (-9, -4), (-6, 2), (-5, -6), (-3, 3), (0, -2))]


def test_the_textures_are_the_whole_citys_and_a_batch_of_tiles_leaves_them(monkeypatch):
    """Every batch used to size them for itself: fit for 500 m and laid over 1,500, the paint had teeth."""
    g = module("ground_setup", monkeypatch)
    source = (UNREAL / "ground_setup.py").read_text()
    assert "ensure_textures(size[0] if place else None)" in source
    boxed = {"tiles": [{"x0": x * 250, "x1": (x + 1) * 250, "z0": z * 250, "z1": (z + 1) * 250} for x, z in CITY]}
    corner, size = g.volume_box(boxed, {"height_m": g.GROUND_HEIGHTS_M})
    assert corner[:2] == (-250000, -150000) and size[0] == 275000
    fine = g.texels(corner, size)
    assert fine["colour_texel_cm"] < 0.55 and fine["height_texel_cm"] < 2.2
    assert g.tile_count_log2(size[0], g.COLOUR_TEXEL_CM) == 11      # (2048 tiles a side, not 4096: its table is four times that)
    assert "ground_setup.fit_volumes(subsystem, TILES)" in (UNREAL / "widen_city.py").read_text()


def eaten(texel, height_texel, step, degrees, width):
    """How far (cm) inside a painted bar's true edge GROUND_HLSL begins to draw it, place by place along it."""
    import numpy as np
    c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
    at = 160

    def held(size, x, y):           # the texture: one sample a texel at its middle, read back between four
        u, v = (x - 1.3) / size - 0.5, (y - 0.7) / size - 0.5
        i, j = np.floor(u), np.floor(v)
        on = lambda i, j: (np.abs(-(1.3 + (i + 0.5) * size) * s + (0.7 + (j + 0.5) * size) * c) <= width / 2).astype(float)  # noqa: E731
        a, b = u - i, v - j
        return (on(i, j) * (1 - a) + on(i + 1, j) * a) * (1 - b) + (on(i, j + 1) * (1 - a) + on(i + 1, j + 1) * a) * b

    along, out = np.meshgrid(np.arange(-at / 2, at / 2, 0.5), np.arange(0, width / 2, 0.05))
    x, y = along * c - out * s, along * s + out * c
    off = np.min([(1 - held(height_texel, x + dx * step, y + dy * step)) * 800 for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))], axis=0)
    seen = (1 - np.clip((off - 6) / 3, 0, 1)) * held(texel, x, y) > 0.5
    return np.array([width / 2 - out[:, k][seen[:, k]].max(initial=0) for k in range(along.shape[1])])


def test_a_painted_edge_is_straight(monkeypatch):
    g = module("ground_setup", monkeypatch)
    for degrees in (0, 9.5, 30, 45):
        for width in (37.0, 10.2):       # a crossing's bar, a lane line
            assert eaten(0.5245, 2.098, g.BESIDE_CM, degrees, width).max() < 0.5, (degrees, width)
    # (As the city had it: texels of 2.3 and 9.2 cm.)
    assert eaten(2.289, 9.155, g.BESIDE_CM, 9.5, 37.0).max() > 2.5


def test_nanite_is_off_for_paint_on_for_ground_and_solids_else_as_imported(monkeypatch):
    g = module("ground_setup", monkeypatch)
    assert g.nanite_policy("marking", "paint", False, "ground.paint") is False
    assert g.nanite_policy("marking:geometry", None, False, "ground.paint") is False
    assert g.nanite_policy("road", "ground", True, "ground.road") is True
    assert g.nanite_policy("building", None, True, "building.exterior") is True
    assert g.nanite_policy("foliage:broadleaf", None, False, "vegetation.foliage") is True   # Nanite foliage
    assert g.nanite_policy("bench", None, False, "furniture.bench") is None
    # The wires over the street are thinner than what Nanite may leave out (docs/209).
    assert g.nanite_policy("furniture:trolley_wire", None, False, "furniture.overhead_wire") is False
    assert g.nanite_policy("furniture_overhead_wire", None, False, "furniture.overhead_wire") is False
    source = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    body = source.split("bool UKerbsideWorldLibrary::ConfigureSurfaceNanite")[1].split("\n}\n")[0]
    assert "Settings.PositionPrecision" in body and "FallbackPercentTriangles = 1.f" in body
    assert body.index("NotifyNaniteSettingsChanged()") < body.index("FinishCompilation(PendingMeshes)")
    layer = source.split("bool UKerbsideWorldLibrary::ConfigureGroundLayer")[1].split("\n}\n")[0]
    # (Never: with Exclusive the paint was drawn over the road as well, black between its bars.)
    assert "ERuntimeVirtualTextureMainPassType::Never;" in layer and "SetTranslucentSortPriority(" in layer


def test_streaming_keeps_one_per_city_actors_loaded_and_tiles_streamed(monkeypatch):
    s = module("streaming_setup", monkeypatch)
    assert s.streamed("Kerbside 3,-2 — road") and s.streamed("Kerbside grass -1,4")
    assert not s.streamed("Kerbside — ground RVT volume (colour)") and not s.streamed("Kerbside — wet streets (gloss)")
    assert not s.streamed("Kerbside — road-grounded spawn")
    assert s.hlod_kind(["ground.road"], "ground") == "ground"
    assert s.hlod_kind(["building.exterior"], None) == "buildings"
    assert s.hlod_kind(["vegetation.tree"], None) == "trees"
    assert s.hlod_kind(["ground.paint"], "paint") is None and s.hlod_kind(["furniture.bollard"], None) is None
    command = s.hlod_build_command("/E", "/P/K.uproject", "/Game/M")
    assert "-Builder=WorldPartitionHLODsBuilder" in command and command[1:3] == ["/P/K.uproject", "/Game/M"]
    config = (UNREAL / "install_runtime.py").read_text()
    assert "r.VirtualTextures=True" in config


def test_importer_wires_ground_streaming_and_nanite_in_order():
    source = (UNREAL / "setup_world.py").read_text()
    assert source.index("ground.nanite(mesh") < source.index("configure_world_mesh(mesh, blocking)")
    assert "streaming_setup.new_level(levels, LEVEL)" in source and "streaming.finish(actors)" in source
    assert source.index("streaming.finish(actors)") < source.index("levels.save_current_level()")
    assert '"ground_rvt": ground.report()' in source
    for script in ("validate_world.py", "update_environment.py", "foliage_setup.py", "apply_world_changes.py"):
        assert "streaming_setup.load_everything()" in (UNREAL / script).read_text(), script


@pytest.mark.skipif(NODE is None or not HAVE_THREE, reason="node and tools/unreal/node_modules/three are needed")
def test_page_module_stubs_remote_imports():
    source = (UNREAL / "export_tiles.mjs").read_text()
    assert "globalThis.__kerbsideRemote" in source
    assert 'from "https?:\\/\\/' in source


@pytest.mark.skipif(NODE is None or not HAVE_THREE, reason="node and tools/unreal/node_modules/three are needed")
def test_compare_fails_when_geometry_is_lost_fights_grow_or_load_grows():
    out = node("""
import { compareTiles } from "./compare_exports.mjs";
const tile = (surfaces, extra = {}) => ({ file: "t.glb", bytes: 1000, meshes: 3, triangles: Object.values(surfaces).reduce((s, v) => s + v.triangles, 0),
  surfaces, coplanar: { risk_m2: 5, resolved_m2: 0, top: [] }, ...extra });
const base = [tile({ road: { triangles: 100 }, marking: { triangles: 20 } })];
const roles = { road: { layer: "ground" }, marking: { layer: "paint" } };
const good = [tile({ road: { triangles: 100 }, marking: { triangles: 18 }, "marking:geometry": { triangles: 2 } },
  { bytes: 1100, meshes: 4, coplanar: { risk_m2: 0.5, resolved_m2: 3, top: [] } })];
const lost = [tile({ road: { triangles: 99 }, marking: { triangles: 20 } })];
const worse = [tile({ road: { triangles: 100 }, marking: { triangles: 20 } }, { bytes: 2000, coplanar: { risk_m2: 9, resolved_m2: 0, top: [] } })];
console.log(JSON.stringify({ good: compareTiles(base, good, roles), lost: compareTiles(base, lost, roles).failures,
  worse: compareTiles(base, worse, roles).failures }));
""")
    assert out["good"]["failures"] == []
    row = out["good"]["tiles"][0]
    assert row["main_pass_triangles"] == [120, 102] and row["rvt_only_triangles"] == 18
    assert any("road has 99" in f for f in out["lost"])
    assert any("bytes" in f for f in out["worse"]) and any("coplanar risk" in f for f in out["worse"])


@pytest.mark.skipif(NODE is None or not HAVE_THREE, reason="node and tools/unreal/node_modules/three are needed")
def test_compare_can_list_a_layer_the_baseline_missed_without_counting_it_as_load():
    out = node("""
import { compareTiles } from "./compare_exports.mjs";
const tile = (surfaces, extra = {}) => ({ file: "t.glb", bytes: 1000, meshes: 3, triangles: Object.values(surfaces).reduce((s, v) => s + v.triangles, 0),
  surfaces, coplanar: { risk_m2: 5, resolved_m2: 0, top: [] }, ...extra });
const base = [tile({ road: { triangles: 100 } })];
const next = [tile({ road: { triangles: 100 }, "furniture:bench": { triangles: 400, meshes: 2, bytes: 900 } }, { bytes: 1900, meshes: 5 })];
console.log(JSON.stringify({ strict: compareTiles(base, next, {}).failures, allowed: compareTiles(base, next, {}, { allowAdded: true }) }));
""")
    assert any("new surface furniture:bench" in f for f in out["strict"])
    assert out["allowed"]["failures"] == []
    row = out["allowed"]["tiles"][0]
    assert row["added_totals"] == {"triangles": 400, "meshes": 2, "bytes": 900} and row["main_pass_triangles"] == [100, 100]


def test_exporter_waits_for_the_street_furniture_layer():
    source = (UNREAL / "export_tiles.mjs").read_text()
    main = source.split("async function main()")[1]
    assert "await settleFurniture(k);" in main
    assert main.index("await settleFurniture(k);") < main.index("const roots = GROUPS")
    body = source.split("async function settleFurniture")[1].split("\n}\n")[0]
    assert "globalThis.kerbsideReady?.ground" in body and "groups.furniture?.visible" in body


def test_exporter_stand_in_browser_reads_the_world_files_the_page_asks_for():
    source = (UNREAL / "export_tiles.mjs").read_text()
    assert "head: stub()" in source                       # the page appends its loading style to <head>
    assert 'new URL(String(url?.url ?? url), "http://localhost/").pathname' in source


def test_a_kerb_is_the_walks_pour_and_only_a_walk_has_squares(monkeypatch):
    """The page's kerbs and medians are the walk's middle grey over a dark canvas; in Unreal they were the canvas."""
    ground = module("ground_setup", monkeypatch)
    made_of = {"9421d7fe": {"near": {"scored": "lip"}}, "f5cfcfb9": {"near": {"scored": "walk"}}, "ac9958cd": {"near": {"kind": "roof-gravel"}}}
    scored = lambda slot: ground.Ground.scored(types.SimpleNamespace(made_of=made_of), slot)  # noqa: E731
    assert [scored(f"{s}x") for s in ("kerb__kb9421d7fe", "walk__kbf5cfcfb9", "building__kbac9958cd")] == ["lip", "walk", None]
    assert "lip" in ground.POURED and "walk" not in ground.POURED
    canvas = [(c / 255) ** 2.2 for c in (100, 103, 96)]
    pour = [(0.665 * c) ** 2.2 * 0.74 * 0.93 for c in (1.075, 0.995, 0.85)]   # SQUARES_HLSL's upright faces
    assert [round(c * g, 2) for c, g in zip(canvas, ground.POUR_GAIN, strict=True)] == pytest.approx([round(p, 2) for p in pour], abs=0.02)


def test_a_street_wire_is_a_line_in_every_frame_and_not_a_row_of_dots(tmp_path):
    # (The shader's own text on the processor, beside the solid tube it was. docs/209.)
    if not shutil.which("clang++"):
        pytest.skip("no C++ compiler here")
    import wire_paper
    got = wire_paper.run(tmp_path)
    assert got["was"]["over"][1] > 0.3 and got["was"]["street"][0] > 0.1      # solid: half of the wire over the street is not there
    assert max(got["now"]["over"][1], got["now"]["street"][1]) < 0.005           # (where a line comes into the part looked at)
    assert got["now"]["over"][0] < 0.05 and got["now"]["street"][0] < 0.02
    assert abs(got["now"]["ink"].mean() / got["was"]["ink"].mean() - 1) < 0.03   # as faint as it is thin: no fatter, no paler
    assert got["motion"][0] < 0.02 and got["motion"][1] < 0.3                    # it moves as its wire does


def test_wires_get_their_material_from_an_import_and_from_the_refresh(tmp_path):
    import overhead_wire as o
    for name in ("furniture:trolley_wire", "furniture_overhead_wire_-10_4", "furniture:overhead_wire"):
        assert o.OVERHEAD.match(name), name
    for name in ("furniture:trolley_pole", "fence:chainlink", "furniture:wire"):
        assert not o.OVERHEAD.match(name), name
    surfaces, refresh = ((ROOT / f"tools/unreal/{n}.py").read_text() for n in ("surfaces_setup", "refresh_looks"))
    assert "master = self.overhead if over else" in surfaces and 'overhead_wire.dress(component.get_editor_property("static_mesh"))' in surfaces
    assert "return overhead_wire.refresh()" in refresh and '"overhead_wire.py"' in (ROOT / "tools/unreal/package_plugin.py").read_text()
    # The steel frames where wires cross have the wires' name (module 21) and are not wires: told by shape, left as they are, and all are looked at first.
    page = next((ROOT / "src/smc/renderer/page/module").glob("21-*.js")).read_text()
    assert 'color: 0x141617' in page and 'surface: "furniture:trolley_wire", source: "openstreetmap", part: "crossing_frame"' in page
    assert all(abs(((c / 255 + 0.055) / 1.055) ** 2.4 - f) < 0.0005 for c, f in zip((0x14, 0x16, 0x17), o.FRAME, strict=True))
    black, grey = (0.007, 0.008, 0.0086), (0.0252, 0.0296, 0.0284)
    assert o.sorted_out([("a", True, "L1", grey), ("b", False, "L2", black), ("c", True, "L3", grey)]) == (["L1", "L3"], [])
    assert len(o.sorted_out([("a", True, "L1", grey), ("b", False, "L1", black)])[1]) == 1      # one look for both
    assert len(o.sorted_out([("a", True, "L1", grey), ("b", False, "L2", grey)])[1]) == 1       # not known
    source = (ROOT / "tools/unreal/overhead_wire.py").read_text()
    step = source[source.index("def refresh("):]
    assert step.index("raise RuntimeError(f\"nothing was written") < step.index("keep([") < step.index("master()") < step.index("dress(mesh)")
    assert "over = bool(mesh) and overhead_wire.is_wire(mesh)" in surfaces
    # The furthest a corner is moved is what the bounds are let out by, and the wire is gone before it would need more.
    assert f"{o.WIDEST})" in o.CORNER_HLSL and f"({o.WIDEST} * 0.5 - {o.HALF}) / {o.REACH}" in o.SHARE_HLSL and o.REACH > 0.5 ** 0.5
    # The way back: the oldest copy is kept, and nothing is put back from a folder that is not whole.
    content, folder = tmp_path / "Content", tmp_path / "kept"
    (content / "Tiles").mkdir(parents=True)
    wire = content / "Tiles/wire.uasset"
    wire.write_bytes(b"as it was")
    assert o.keep([wire], content, folder) == 1
    wire.write_bytes(b"new")
    assert o.keep([wire], content, folder) == 0 and o.back(folder, content) == 1 and wire.read_bytes() == b"as it was"
    wire.write_bytes(b"new")
    (folder / "Tiles/wire.uasset").write_bytes(b"broken")
    with pytest.raises(RuntimeError):
        o.back(folder, content)
    assert wire.read_bytes() == b"new"
