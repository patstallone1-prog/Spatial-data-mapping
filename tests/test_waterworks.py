"""Water above and below the street: drains drawn as they are built, where their water goes,
streams, sewer lids, tanks and treatment plants (smc.waterworks)."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from smc.renderer.template import renderer_source
from smc.waterworks.drains import (
    PointGrid,
    drain_form,
    follow_published,
    receiving_water,
    sf_route,
    sf_watershed,
    stream_points,
    toward_outfalls,
)
from smc.waterworks.osm import OsmWater, _num, assign_to_plants, ring_area_m2

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "src/smc/waterworks/renderer.mjs"
THREE = ROOT / "docs/vendor/three-0.160.0/three.module.min.js"


def test_each_drain_is_drawn_as_the_city_says_it_is_built():
    form = lambda t, kind="catch_basin": drain_form({"kind": kind, "type": t})  # noqa: E731
    assert form("Catch Basin Drain") == "curb_grate"
    assert form("36in Square CB with Curb Inlet (IN-GO)") == "curb_grate"
    assert form("Caltrans GDO Combination Inlet") == "curb_grate"
    assert form("Curb Inlet: Drain w/ no grate") == "curb_opening"
    assert form("Caltrans G2 Grate Inlet") == "grate" and form("Drop Inlet") == "grate"
    assert form("Trench Drain") == "trench" and form("Track Drain") == "trench"
    assert form("MH Inlet: Grated Cover") == "round_grate"
    # Not surface inlets at all: never drawn.
    for t in ("Psuedo Drain for Model ONLY", "Wetwell", "LID / Other surface flow inlet point",
              "Tree Well; drains soil of tree planter", "Scupper-Hole in wall for surface flow"):
        assert form(t) is None, t
    # A city's inlet with no type is the commonest kind; a manhole is a lid.
    assert form(None, "inlet") == "curb_grate"
    assert form(None, "manhole") == "lid"


def test_a_san_francisco_drain_goes_to_its_watersheds_plant():
    assert sf_watershed("Marina", 37.80) == "North Shore"
    assert sf_watershed("Outer Richmond", 37.78) == "Westside"
    assert sf_watershed("Mission", 37.76) == "Channel"
    assert sf_watershed("Bayview Hunters Point", 37.72) == "Yosemite"
    west = sf_route("Westside")
    assert "Oceanside" in west["to"] and "Pacific" in west["outfall"] and west["system"] == "combined"
    north = sf_route("North Shore")
    assert "Southeast" in north["to"] and "North Point" in north["storm"]
    assert all("catch basin" == sf_route(w)["via"][0] for w in ("Channel", "Islais Creek", "Sunnydale"))


def test_a_published_network_is_followed_main_by_main_to_its_outfall():
    net = {"nodes": [{"id": "i", "kind": "inlet", "p": [0, 0]}, {"id": "m", "kind": "manhole", "p": [0, 0.001]},
                     {"id": "o", "kind": "outfall", "p": [0, 0.002]}],
           "links": [{"up": "i", "down": "m", "length_m": 40, "street": "ALMADEN BLVD"},
                     {"up": "m", "down": "o", "length_m": 70, "street": "ALMADEN BLVD"}]}
    path = follow_published(net, "i")
    assert path["end"] == "o" and path["end_kind"] == "outfall" and path["length_m"] == 110
    assert path["mains"] == 2 and path["under_streets"] == ["Almaden Blvd"]
    # Pipes with no direction: toward the nearest outfall along them.
    nxt = toward_outfalls(net)
    assert nxt["i"] == ("m", 110) and nxt["m"][0] == "o"


def test_a_storm_drain_with_no_network_empties_to_the_nearest_creek():
    streams = [{"c": [[-122.0, 37.0], [-122.0, 37.01]], "name": "Matadero Creek", "kind": "stream", "under": False}]
    grid = PointGrid(stream_points(streams), cell_deg=0.005)
    near = receiving_water([-122.001, 37.005], grid)
    assert near["receiving"] == "Matadero Creek" and near["receiving_m"] < 120
    assert receiving_water([-121.5, 37.5], grid)["receiving"] == "San Francisco Bay"


def test_a_plants_round_tanks_are_clarifiers_and_digesters():
    ring = [[-122.40, 37.74], [-122.39, 37.74], [-122.39, 37.75], [-122.40, 37.75]]
    water = OsmWater(plants=[{"id": "p", "kind": "wastewater", "c": ring, "p": [-122.395, 37.745]}],
                     tanks=[{"id": "a", "p": [-122.395, 37.745], "diameter_m": 30, "under": False, "kind": "tank"},
                            {"id": "b", "p": [-122.396, 37.746], "diameter_m": 14, "height_m": 12, "under": False,
                             "kind": "tank", "content": "sewage"},
                            {"id": "c", "p": [-122.30, 37.70], "diameter_m": 30, "under": False, "kind": "tank"}])
    assign_to_plants(water)
    kinds = {t["id"]: t["kind"] for t in water.tanks}
    assert kinds == {"a": "clarifier", "b": "digester", "c": "tank"}
    assert _num("40 ft") == pytest.approx(12.192) and _num("3.5;4") == 3.5 and _num("yes") is None
    assert ring_area_m2([[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001]]) == pytest.approx(111320 * 110540 * 1e-6 * 0.999, rel=0.01)


def test_the_page_loads_the_waterworks_with_the_street_furniture():
    source = renderer_source()
    assert 'const LAZY_COMPANIONS = { furniture: ["highway_signs", "highway_tolls", "waterworks"] };' in source
    assert 'registerLazyLayer("waterworks", async () => {' in source
    assert "const WATERWORKS_TILE_PATH = /^waterworks\\/[a-z0-9-]+\\.json$/;" in source
    assert "kerb:(x,z,reach)=>nearestKerbAt(x,z,reach)" in source
    manifest = ROOT / "docs/waterworks.manifest.json"
    if manifest.exists():
        index = json.loads(manifest.read_text())
        assert index["schema"] == "kerbside.waterworks_tiles/1"
        assert (ROOT / "docs/waterworks-renderer.mjs").read_text() == RENDERER.read_text()


def _node(code: str) -> dict:
    if not shutil.which("node"):
        pytest.skip("Node required for the renderer")
    preamble = (f"import * as W from {json.dumps(RENDERER.as_uri())};\n"
                f"import * as THREE from {json.dumps(THREE.as_uri())};\n")
    out = subprocess.run(["node", "--input-type=module", "-e", preamble + code], capture_output=True, text=True,
                         check=True)
    return json.loads(out.stdout)


def test_a_curb_inlet_sits_in_the_gutter_and_the_water_runs_down_to_it():
    r = _node("""
const kerb = {x: 10, z: 0, nx: 1, nz: 0, ax: 0, az: 1};
const seat = W.seatDrain("curb_grate", 9.7, 0.2, kerb);
const open = W.seatDrain("curb_opening", 9.7, 0.2, kerb);
const far = W.seatDrain("grate", 2, 0, kerb);
// The street falls to the south (+z): the gutter north of the drain drains into it.
const sides = W.uphillSides(seat, (x, z) => -0.05 * z);
process.stdout.write(JSON.stringify({seat, open, far, sides}));
""")
    assert r["seat"]["atKerb"] and r["seat"]["x"] < 10 and r["seat"]["kx"] == 10
    assert r["open"]["x"] == 10
    assert not r["far"]["atKerb"]
    assert [s["side"] for s in r["sides"]] == [-1]


def test_the_renderer_draws_each_kind_and_keeps_routes():
    r = _node("""
const tile = {schema: "kerbside.waterworks/1", routes: [{to: "Southeast Treatment Plant", basis: "SFPUC watershed"}],
  streams: [{id: "s", k: "stream", w: 2, c: [[0, 0], [0, 0.0005], [0.0003, 0.001]]},
            {id: "u", k: "stream", w: 2, under: true, c: [[0, 0], [0, 0.001]]}],
  drains: [{id: "d1", p: [0.0001, 0], f: "curb_grate", s: "combined", r: 0},
           {id: "d2", p: [0.0002, 0], f: "trench", s: "storm"}],
  lids: [{id: "l1", p: [0.0003, 0], f: "lid", s: "combined", inferred: true, r: 0}],
  tanks: [{id: "t", p: [0.001, 0.001], diameter_m: 20, kind: "tank"},
          {id: "w", p: [0.002, 0.001], diameter_m: 10, kind: "tower"},
          {id: "c", p: [0.003, 0.001], diameter_m: 30, kind: "clarifier"}],
  basins: [{id: "b", p: [0.004, 0.0015], c: [[0.004, 0.001], [0.0045, 0.001], [0.0045, 0.002], [0.004, 0.002]]}],
  plants: [{id: "p", name: "Southeast Treatment Plant", kind: "wastewater"}], underground: [{id: "r", kind: "reservoir"}]};
const place = (lon, lat) => ({x: lon * 88000, z: -lat * 111000});
const kerb = (x, z) => ({x: x, z: 0.2, nx: 0, nz: 1, ax: 1, az: 0});
const g = W.buildWaterworks(THREE, [tile], {place, ground: () => 0, kerb, document: null,
  kerbSegments: () => [[0, 0, 40, 0, 5]]});
const near = g.userData.near(8.8, 0, 3);
const surfaces = [...new Set(g.children.map(c => c.userData.surface))].sort();
process.stdout.write(JSON.stringify({summary: g.userData.summary, near, surfaces}));
""")
    s = r["summary"]
    assert s["streams"] == 1 and s["drains"] == 2 and s["lids"] == 1 and s["lids_inferred"] == 1
    assert s["tanks"] == 1 and s["towers"] == 1 and s["clarifiers"] == 1 and s["basins"] == 1
    assert s["plants"] == 1 and s["underground"] == 1 and s["gutters_m"] > 0
    assert r["near"][0]["route"]["to"] == "Southeast Treatment Plant"
    assert {"waterworks:sewer_lid", "waterworks:storm_drain", "waterworks:gutter", "waterworks:stream",
            "waterworks:water_tank", "waterworks:clarifier", "waterworks:treatment_basin"} <= set(r["surfaces"])


def test_the_build_files_each_thing_by_its_tile_to_a_tenth_of_a_metre():
    import importlib.util

    from smc.waterworks import MANIFEST_SCHEMA, SCHEMA

    spec = importlib.util.spec_from_file_location("build_waterworks", ROOT / "scripts/build_waterworks.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    assert SCHEMA == "kerbside.waterworks/1" and MANIFEST_SCHEMA == "kerbside.waterworks_tiles/1"
    assert build.tile_of(-122.4417, 37.8046) == (-1225, 378)
    row = build._compact({"id": "x", "p": [-122.44171234, 37.80461234], "c": [[1.12345678, 2.12345678]]})
    assert row["p"] == [-122.441712, 37.804612] and row["c"] == [[1.123457, 2.123457]]
    inside = build.Area([(-122.45, 37.80, -122.43, 37.81)])
    assert inside(-122.44, 37.805) and not inside(-122.40, 37.805)
    routes = build.Routes()
    assert routes.add({"to": "a"}) == 0 and routes.add({"to": "b"}) == 1 and routes.add({"to": "a"}) == 0
    assert build.city_of("san-francisco:catch_basin:N-1") == "san-francisco" and build.city_of("osm:n1") is None


def test_the_strip_lies_level_with_the_street_and_falls_in_a_rounded_dish_only_at_its_drain():
    # docs/190 (the owner, 2026-12-27): the strip at the street's own height all along; at a drain it is
    # let down, its edge coming round in a quarter circle to the kerb either side of the grate.
    r = _node("""
const tile = {schema: "kerbside.waterworks/1", drains: [{id: "d1", p: [20 / 88000, -4 / 111000], f: "curb_grate", s: "storm"}]};
const place = (lon, lat) => ({x: lon * 88000, z: -lat * 111000});
const kerb = (x, z) => ({x: x, z: 5, nx: 0, nz: 1, ax: 1, az: 0});
const ground = (x, z) => 0.08 * x;
const g = W.buildWaterworks(THREE, [tile], {place, ground, kerb, document: null, roadTop: 0.06,
  kerbSegments: () => [[0, 0, 40, 0, 5]], gutterSeen: () => false});
const pan = g.children.find(c => c.name === "waterworks-gutters");
const p = pan.geometry.getAttribute("position"), k = pan.geometry.getAttribute("kbSink");
const under = (i) => ground(p.getX(i), p.getZ(i)) + 0.06 - p.getY(i);
let away = 0, atDrain = 0, sinkGap = 0, outer = {};
for (let i = 0; i < p.count; i += 1) {
  if (p.getZ(i) < 0) continue;   // (the drain's side of the street)
  const d = Math.abs(p.getX(i) - 20), across = 5 - p.getZ(i);
  sinkGap = Math.max(sinkGap, Math.abs(k.getX(i) - under(i) - 0.002));
  if (d > 1) away = Math.max(away, Math.abs(under(i))); else atDrain = Math.max(atDrain, under(i));
  for (const [name, at] of [["grate", 0.2], ["turn", 0.75], ["far", 1.5]]) if (Math.abs(d - at) < (name === "far" ? 0.6 : 0.05)) outer[name] = Math.max(outer[name] || 0, across);
}
const names = g.children.map(c => c.name);
const grate = g.children.find(c => c.name === "waterworks-grates-in-gutter");
const m = new THREE.Matrix4(); grate.getMatrixAt(0, m);
process.stdout.write(JSON.stringify({away, atDrain, sinkGap, outer, G: W.GUTTER, S: W.SIZE,
  sunken: !!pan.material.userData.sunken, apron: names.includes("waterworks-drain-aprons"), flatGrate: names.includes("waterworks-grates"),
  grateUnder: ground(m.elements[12], m.elements[14]) + 0.06 - m.elements[13],
  dish: [W.dishDepth(0, 0), W.dishDepth(0, W.SIZE.gutter), W.dishDepth(0.45 + W.SIZE.gutter, 0), W.dishDepth(2, 0)],
  rim: [0.1, 0.2, 0.3, 0.4].map((d) => Math.hypot(d, W.dishEdge(0.45 + d)))}));
""")
    G, S = r["G"], r["S"]
    assert r["away"] < 0.003, "level with the street along the block"
    assert abs(r["atDrain"] - G["deep_m"]) < 0.004 and r["sinkGap"] < 1e-5
    # The strip is 8 inches; the dish comes out to the pan's 18 in front of the grate and curves in beside it.
    assert abs(r["outer"]["far"] - S["strip"]) < 0.01 and abs(r["outer"]["grate"] - S["gutter"]) < 0.01
    assert S["strip"] < r["outer"]["turn"] < S["gutter"]
    assert all(abs(d - S["gutter"]) < 1e-9 for d in r["rim"]), "a quarter circle"
    assert r["dish"] == [G["deep_m"], 0, 0, 0]
    assert r["sunken"], "seen through the road's top by its depth, not lifted over it"
    # The grate lies on the floor of the dish, inside its lip, and there is no flat apron over the strip.
    assert not r["apron"] and not r["flatGrate"]
    assert abs(r["grateUnder"] - G["deep_m"]) < 0.01
    assert S["grateAcross"] + 0.02 <= S["gutter"] - G["lip_m"] + 0.011
    source = RENDERER.read_text()
    assert "vFragDepth = max(1.0 + gl_Position.w - kbPull * max(-kbV.z, 0.0), 1.0001);" in source
    assert "if (!onPan) placed.apron.push(" in source


def test_the_gutter_pan_lies_against_the_kerb_as_drawn_and_only_where_the_photograph_shows_one():
    # Chestnut Street, 2026-11-22: the pan was laid on the block's middle offset as the roadway
    # test found it (with 0.3 m of slack), half a metre out from the kerb the page drew, with
    # asphalt between them -- a second, pale kerb in the street -- and straight on across a bus
    # stop where the kerb stepped out. It is put on the drawn kerb now, turning with it, and left
    # out where the aerial photograph shows none.
    r = _node("""
const place = (lon, lat) => ({x: lon * 88000, z: -lat * 111000});
// The drawn kerb: 6.6 m out, stepped out a metre between x = 15 and 25 (a bus bulb), and three
// metres between 30 and 36 (further than a pan is ever moved to meet a kerb).
const edge = (x) => (x >= 15 && x <= 25 ? 5.6 : x >= 30 && x <= 36 ? 3.6 : 6.6);
const kerb = (x, z, reach) => { const s = z >= 0 ? 1 : -1;
  return Math.abs(edge(x) - Math.abs(z)) <= reach ? {x, z: s * edge(x), nx: 0, nz: s, ax: 1, az: 0} : null; };
// The roadway as the slack test sees it: 0.3 m short of the kerb.
const onRoad = (x, z, slack = 0.4) => Math.abs(z) < edge(x) - slack;
const build = (gutterSeen) => W.buildWaterworks(THREE, [{schema: "kerbside.waterworks/1"}], {place,
  ground: () => 0, kerb, onRoad, document: null, kerbSegments: () => [[0, 0, 40, 0, 6]], gutterSeen});
const panOf = (g) => g.children.find(c => c.name === "waterworks-gutters");
const at = (pan) => { const p = pan.geometry.getAttribute("position"), out = [];
  // (Two corners a sample: a finger's width under the kerb's foot, the asphalt's edge.)
  for (let i = 0; i < p.count; i += 2) out.push([p.getX(i), p.getZ(i), p.getZ(i + 1)]); return out; };
const all = at(panOf(build()));
// (Away from where this kerb jumps: there the strip goes round in a curve.)
const calm = all.filter(([x]) => [15, 25, 30, 36].every((j) => Math.abs(x - j) > 2.1));
const kerbGap = Math.max(...calm.map(([x, outer]) => Math.abs(Math.abs(outer) - (edge(x) + 0.03))));
const inBulb = all.filter(([x]) => x > 17.2 && x < 22.8).map(([, outer]) => Math.abs(outer));
const inDeep = all.filter(([x]) => x > 31.3 && x < 34.7).map(([, outer]) => Math.abs(Math.abs(outer) - 3.63));
const seen = panOf(build((x) => x >= 20));
const back = at(panOf(W.buildWaterworks(THREE, [{schema: "kerbside.waterworks/1"}], {place, ground: () => 0, kerb, onRoad, document: null,
  kerbSegments: () => [[0, 0, 40, 0, 6]], cleared: (x, z) => x > 3 && x < 11 && z > 6.5 && z < 9})));
const widthAt = (pan, test) => at(pan).filter(([x]) => test(x)).map(([, o, i]) => Math.abs(o - i));
process.stdout.write(JSON.stringify({kerbGap, inDeep, back: [1, -1].map((s) => back.filter(([x, z]) => x > 5.2 && x < 8.8 && Math.sign(z) === s).map(([, z]) => Math.abs(z))), inBulb: [Math.min(...inBulb), Math.max(...inBulb)],
  width: Math.max(...all.map(([, o, i]) => Math.abs(o - i))), sides: new Set(all.map(([, o]) => Math.sign(o))).size,
  unseen: widthAt(seen, (x) => x > 2 && x < 14), pan: widthAt(seen, (x) => x > 27.1 && x < 28.4),
  colour: panOf(build()).material.color.getHex()}));
""")
    assert r["kerbGap"] < 0.02, "the pan's outer edge on the drawn kerb everywhere"
    assert 5.5 < r["inBulb"][0] and r["inBulb"][1] < 5.64, "round the bulb, not straight across it"
    # (A bay further back than a sample is ever moved: once nothing was laid there. It is one strip now, round the bay.)
    assert r["inDeep"] and max(r["inDeep"]) < 0.02, "along the bay's own kerb, never straight on across the road"
    assert abs(r["width"] - 0.49) < 0.02 and r["sides"] == 2
    # (Walk taken back from this line, docs/184: its strip goes back with it, to where the road now stops, and is not
    # left alone in the road. The other side keeps its own.)
    assert min(r["back"][0]) > 8.4 and max(r["back"][1]) < 6.7, r["back"]
    # (Three centimetres of it under the kerb's foot.)
    # Where the photograph shows no pan, an 8 inch strip up to the kerb (the owner, 2026-12-20);
    # the 18 inch pan where it shows one.
    assert r["unseen"] and all(abs(w - 0.23) < 0.02 for w in r["unseen"]), r["unseen"]
    assert r["pan"] and all(abs(w - 0.49) < 0.02 for w in r["pan"]), r["pan"]
    # Weathered concrete between the asphalt and the walk, warmer than the walk's squares (a flat
    # olive band, 0x66665f, read as a strip of paint down Lombard Street's median).
    assert r["colour"] == 0xB0A48F, "warm weathered concrete, not grey and not olive"


def test_the_page_asks_the_photograph_before_it_lays_a_pan():
    page = renderer_source()
    assert "gutterSeen:gutterInPhotograph" in page
    assert 'return best?.verdict !== "absent";' in page
    assert "loadImageryTruth(),\n  ]);" in page


def test_a_drain_is_moved_off_a_kerb_that_is_let_down_and_its_mouth_lies_on_the_kerb():
    # A mouth in the kerb's face, drawn where a crossing's ramp has none, was a black box
    # standing 11 cm out of the ramp in front of its pad. No drain is built on a ramp now
    # (docs/184): it goes along the kerb to where the kerb is whole, or is left out.
    r = _node("""
const place = (lon, lat) => ({x: lon * 88000, z: -lat * 111000});
const kerb = (x, z) => ({x: x, z: 5, nx: 0, nz: 1, ax: 1, az: 0});
const built = (form, low) => { const g = W.buildWaterworks(THREE, [{schema: "kerbside.waterworks/1",
  drains: [{id: "d1", p: [20 / 88000, -4 / 111000], f: form, s: "storm"}]}],
  {place, ground: () => 0, kerb, document: null, roadTop: 0.06, kerbSegments: () => [[0, 0, 40, 0, 5]], kerbLow: low}), m = new THREE.Matrix4();
  const slot = g.children.find((c) => c.name === "waterworks-curb-openings"); let out = null;
  if (slot) { slot.getMatrixAt(0, m); const b = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)).applyMatrix4(m); out = { x: m.elements[12], front: 5 - b.min.z }; }
  return { names: g.children.map((c) => c.name).filter((n) => /grates|curb-/.test(n)).sort(), slot: out }; };
process.stdout.write(JSON.stringify({kerb: built("curb_grate", () => false), opening: built("curb_opening", () => false),
  ramp: built("curb_grate", (x) => Math.abs(x - 20) < 2), nowhere: built("curb_grate", () => true)}));
""")
    assert r["kerb"]["names"] == ["waterworks-curb-lips", "waterworks-curb-openings", "waterworks-grates-in-gutter"] == r["ramp"]["names"]
    assert r["opening"]["names"] == ["waterworks-curb-lips", "waterworks-curb-openings"]
    assert r["nowhere"]["names"] == []
    assert abs(r["kerb"]["slot"]["x"] - 20) < 0.3 and 2.7 < abs(r["ramp"]["slot"]["x"] - 20) < 4
    # The kerb's face leans out 3 cm to its foot: the mouth is on it, not 14 cm out in the gutter.
    assert 0 < r["kerb"]["slot"]["front"] < 0.07
