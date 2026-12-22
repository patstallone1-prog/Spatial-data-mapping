"""Accepted engine interiors replace a house's fitted plan, and only accepted ones."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _engine():
    pytest.importorskip("shapely")
    spec = importlib.util.spec_from_file_location("run_interior_engine", ROOT / "scripts/run_interior_engine.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _batch(folder: Path, houses: dict[str, dict]) -> None:
    folder.mkdir(parents=True)
    records, refs = [], {}
    for osm_id, house in houses.items():
        (folder / f"osm-{osm_id}.json").write_text(json.dumps(house))
        records.append({"id": f"osm-{osm_id}", "file": f"osm-{osm_id}.json", "passed": house["validation"]["passed"]})
        if house["validation"]["passed"]:
            refs[osm_id] = {"file": f"osm-{osm_id}.json", "origin_lon_lat": [-122.4, 37.8]}
    (folder / "manifest.json").write_text(json.dumps({"houses": records}))
    (folder / "map-overlay.json").write_text(json.dumps({"buildings": refs}))


def test_publishing_adds_accepted_houses_and_replaces_an_earlier_one(tmp_path) -> None:
    engine = _engine()
    site, out = tmp_path / "site", tmp_path / "build"
    site.mkdir()
    (site / "map-overlay.json").write_text(json.dumps({"buildings": {
        "1": {"file": "osm-1.json", "origin_lon_lat": [0, 0]}, "9": {"file": "osm-9.json", "origin_lon_lat": [0, 0]}}}))
    good = {"grade": "inferred", "validation": {"passed": True}}
    _batch(out / "sf-sunset/batch-000", {"1": {**good, "v": 2}, "2": good,
                                         "3": {"grade": "inferred", "validation": {"passed": False}}})
    assert engine.publish(out, site) == 2
    overlay = json.loads((site / "map-overlay.json").read_text())["buildings"]
    assert overlay["1"]["file"] == "houses/sf-sunset/osm-1.json"     # accepted again: the new one
    assert overlay["2"]["file"] == "houses/sf-sunset/osm-2.json"
    assert overlay["9"]["file"] == "osm-9.json"                      # not re-run: kept
    assert "3" not in overlay and not (site / "houses/sf-sunset/osm-3.json").exists()
    assert engine.publish(out, site) == 0                            # nothing new the second time


def test_the_map_furnishes_accepted_houses_by_default_except_in_the_headset() -> None:
    from tests.test_corridor_geometry_rules import _extract, _page_js
    gate = _extract("requestGeneratedInteriors", _page_js())
    assert 'if (HEADSET || new URLSearchParams(location.search).get("inferredInteriors") === "0") return;' in gate


def test_a_generated_interior_taken_down_can_be_requested_again() -> None:
    from tests.test_corridor_geometry_rules import _extract, _page_js
    request = _extract("requestGeneratedInterior", _page_js())
    assert "}).finally(() => {" in request and "entry.generatedInteriorPending = false;" in request


def test_a_homes_batch_goes_into_the_store_gzipped_with_its_overlay_tile(tmp_path) -> None:
    import gzip

    from smc.cloud.store import LocalStore
    engine = _engine()
    out, store = tmp_path / "build", LocalStore(tmp_path / "store")
    good = {"grade": "inferred", "validation": {"passed": True}}
    _batch(out / "sf-sunset/batch-000", {"1": good, "2": good,
                                         "3": {"grade": "inferred", "validation": {"passed": False}}})
    (out / "sf-sunset/batch-000/run.log").write_text("PASS\n")
    assert engine.publish_to_store(out / "sf-sunset/batch-000", store, out) == 2
    house = json.loads(gzip.decompress(store.get("interiors/houses/sf-sunset/osm-1.json")))
    assert house == good and store.meta("interiors/houses/sf-sunset/osm-1.json")["content_encoding"] == "gzip"
    key = engine.tile_key(-122.4, 37.8)
    tile = json.loads(gzip.decompress(store.get(f"interiors/overlay/{key}.json")))
    assert set(tile["buildings"]) == {"1", "2"}
    assert tile["buildings"]["1"]["file"] == "interiors/houses/sf-sunset/osm-1.json"
    index = json.loads(gzip.decompress(store.get("interiors/overlay/index.json")))
    assert index["tile_deg"] == engine.TILE_DEG and index["tiles"] == {key: 2}
    # Only the batch's record stays on disk, and a second publish puts nothing in again.
    assert sorted(p.name for p in (out / "sf-sunset/batch-000").iterdir()) == [
        "manifest.json", "map-overlay.json", "run.log", "store.json"]
    assert engine.publish_to_store(out / "sf-sunset/batch-000", store, out) == 0
    # A later batch in the same square adds to its tile, not replaces it.
    _batch(out / "sf-sunset/batch-001", {"4": good})
    engine.publish_to_store(out / "sf-sunset/batch-001", store, out)
    tile = json.loads(gzip.decompress(store.get(f"interiors/overlay/{key}.json")))
    assert set(tile["buildings"]) == {"1", "2", "4"}


def test_homes_take_buildings_mapped_yes_and_the_selection_is_frozen(tmp_path, monkeypatch) -> None:
    engine = _engine()
    def way(osm_id, building, **kw):
        s = 0.0001
        x, y = -122.5 + osm_id * 0.001, 37.75
        pts = [[x, y], [x + s * 1.2, y], [x + s * 1.2, y + s], [x, y + s], [x, y]]   # about 117 m2
        return {"kind": "building", "osm_id": osm_id, "tags": {"building": building}, "points": pts,
                "centroid": [x + s * 0.6, y + s * 0.5], "height_m": 7, **kw}
    ways = [way(1, "house"), way(2, "yes"), way(3, "terrace"), way(4, "yes", archetype="commercial"),
            way(5, "yes", height_m=20), way(6, "apartments"), way(7, "yes")]
    base = tmp_path / "region"
    base.mkdir()
    (base / "sf-corridor-3d.json").write_text(json.dumps({"ways": ways}))
    (base / "sf-corridor-interiors.json").write_text(json.dumps({"buildings": {}}))
    site = tmp_path / "site"
    site.mkdir()
    (site / "map-overlay.json").write_text(json.dumps({"buildings": {"7": {}}}))
    monkeypatch.setattr(engine, "region_base", lambda region: base)
    monkeypatch.setattr(engine, "PUBLISHED", site)
    assert {r["osm_id"] for r in engine.eligible("x")} == {"1"}
    rows = engine.home_selection("x", tmp_path / "out")
    assert {r["osm_id"] for r in rows} == {"1", "2", "3"}       # 7 is furnished by the site already
    (base / "sf-corridor-3d.json").write_text(json.dumps({"ways": []}))
    assert engine.home_selection("x", tmp_path / "out") == json.loads(json.dumps(rows))  # frozen


def test_an_outside_door_on_a_party_wall_is_found() -> None:
    spec = importlib.util.spec_from_file_location("build_inferred_interiors", ROOT / "scripts/build_inferred_interiors.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    def door(x0, y0, x1, y1, i):
        return {"id": f"d{i}", "rooms": ["r", "outside"],
                "segment": {"type": "LineString", "coordinates": [[x0, y0], [x1, y1]]}}
    house = {"envelope": {"party_walls": [{"edge": 1, "a": [0, 0], "b": [10, 0], "u0": 0, "u1": 10}]},
             "storeys": [{"openings": [door(4, 0, 5, 0, 1), door(0, 5, 0, 6, 2),
                                       {"id": "inner", "rooms": ["r", "s"], "segment": None}]}]}
    assert module.party_wall_conflicts(house) == ["d1"]


def test_the_page_reads_only_this_stores_house_files_and_keeps_the_sites_own() -> None:
    import re

    from tests.test_corridor_geometry_rules import _extract, _page_js
    page = _page_js()
    pattern = re.compile(re.search(r"const STORE_HOUSE_FILE = /(.+)/;", page).group(1).replace("\\\\", "\\"))
    assert pattern.match("interiors/houses/sf-sunset/osm-12.json")
    for foreign in ("https://x.invalid/interiors/houses/a/osm-1.json", "interiors/houses/../a/osm-1.json",
                    "interiors/houses/a/osm-1.json?x=1", "/interiors/houses/a/osm-1.json"):
        assert not pattern.match(foreign), foreign
    assert pattern.match("interiors/shops/sf-corridor/osm-12.json")
    store = _extract("requestStoreInteriors", page)
    # The site's own accepted interior stays, unless it is an older layout of the same shop.
    assert "if (entry.generatedInteriorRef && !(shop && shopLayout(entry.generatedInteriorRef))) continue;" in store
    assert "fileBase: store" in store and "if (shop && !shopLayoutFits(entry, ref)) continue;" in store
    # (The file is fetched by generatedInteriorSource, shared with the door's prefetch.)
    assert "generatedInteriorSource(ref)" in _extract("requestGeneratedInterior", page)
    assert "ref.fileBase || ref.base" in _extract("generatedInteriorSource", page)


def test_a_shop_layout_goes_only_into_its_own_listed_shop() -> None:
    import subprocess

    from tests.test_corridor_geometry_rules import _extract, _page_js
    page = _page_js()
    start = page.index("const SHOP_LAYOUT_KINDS")
    script = "\n".join([
        page[start:page.index(";", start) + 1],
        *(_extract(n, page) for n in ("commercialInterior", "shopLayout", "shopLayoutFits")),
        """const pts=[[0,0],[1,0],[1,1],[0,0]], shop=(n)=>({way:{points:pts,shops:[{n,t:'restaurant'}]}});
const ref={kind:'restaurant',name:'Isa',footprint:pts,file:'interiors/shops/sf-corridor/osm-1.json'};
console.log(JSON.stringify([
  shopLayoutFits(shop('Isa'),ref), shopLayoutFits(shop('Chotto'),ref),
  shopLayoutFits({way:{points:pts,shops:[{n:'Isa'},{n:'B'}]}},ref),
  shopLayoutFits({way:{points:[[0,0],[2,0],[2,2],[0,0]],shops:[{n:'Isa'}]}},ref),
  shopLayoutFits({way:{points:pts,shops:[]}},ref),
  shopLayout(ref), shopLayout({file:'../inferred-stores/retail-osm-1.json'}), shopLayout({file:'houses/a/osm-1.json'}),
]));""",
    ])
    out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True)
    assert json.loads(out.stdout) == [True, False, False, False, False, True, True, False]


def test_a_front_door_never_stands_on_a_party_wall_while_another_wall_will_take_it() -> None:
    from tests.test_corridor_geometry_rules import _extract, _page_js
    spot = _extract("frontDoorSpot", _page_js())
    assert "const open = long.filter((w) => !partyWall(feature, w));" in spot
    assert "walls !== open || !partyWall(feature, best)" in spot


def test_a_tile_another_run_wrote_keeps_its_houses_when_this_run_adds_to_it(tmp_path) -> None:
    import gzip

    from smc.cloud.store import LocalStore
    engine = _engine()
    store = LocalStore(tmp_path / "store")
    key = engine.tile_key(-122.4, 37.8)
    # The cloud put house 7 in this square; the Mac's run (no ledger of it) adds house 1.
    other = {"schema": "kerbside.inferred_house_overlay/1", "tile": key,
             "buildings": {"7": {"file": "interiors/houses/sf-sunset/osm-7.json", "origin_lon_lat": [-122.4, 37.8]}}}
    store.put(f"interiors/overlay/{key}.json", gzip.compress(json.dumps(other).encode()))
    store.put("interiors/overlay/index.json", gzip.compress(json.dumps(
        {"schema": "kerbside.inferred_house_tiles/1", "tile_deg": engine.TILE_DEG, "tiles": {key: 1, "1_1": 4}}).encode()))
    _batch(tmp_path / "out/sf-sunset/batch-000", {"1": {"grade": "inferred", "validation": {"passed": True}}})
    assert engine.publish_to_store(tmp_path / "out/sf-sunset/batch-000", store) == 1
    tile = json.loads(gzip.decompress(store.get(f"interiors/overlay/{key}.json")))
    assert set(tile["buildings"]) == {"1", "7"}
    index = json.loads(gzip.decompress(store.get("interiors/overlay/index.json")))
    assert index["tiles"] == {key: 2, "1_1": 4}


def test_a_cloud_home_batch_is_the_macs_batch_and_its_houses_are_stored_by_the_controller() -> None:
    from smc.cloud.stages import home_batch, home_publish
    batch = home_batch("sf-sunset", 7, "abcd1234abcd1234")
    command = batch.command[0]
    assert command[command.index("--batch") + 1] == "sf-sunset:7" and "--homes" in command
    assert command[command.index("--batch-key") + 1] == "abcd1234abcd1234"
    assert batch.resource == "cpu" and batch.save == ["build/interior-homes/sf-sunset/batch-007"]
    assert "--batch-ids" not in command
    named = home_batch("sf-sunset", 7, "abcd1234abcd1234", ["11", "22"]).command[0]
    assert named[named.index("--batch-ids") + 1] == "11,22"
    store = home_publish(batch)
    assert store.resource == "control" and store.depends == [batch.id] and store.restore_from == [batch.id]


def test_a_batch_key_ignores_float_noise_but_not_a_changed_home() -> None:
    spec = importlib.util.spec_from_file_location("engine_runner", ROOT / "scripts/run_interior_engine.py")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    row = {"osm_id": "1", "footprint": {"coordinates": [[[4.391429348590091, 4.4416679997013375]]]}, "shell_height_m": 6.0}
    noisy = {**row, "footprint": {"coordinates": [[[4.391429348590092, 4.4416679997013371]]]}}
    moved = {**row, "footprint": {"coordinates": [[[4.3915, 4.4416679997013375]]]}}
    assert runner.batch_key([row]) == runner.batch_key([noisy])
    assert runner.batch_key([row]) != runner.batch_key([moved])


def test_a_generated_interior_with_no_shell_stands_inside_a_lining_of_its_outside_walls() -> None:
    """The city's batched facade is drawn from the street only: an engine restaurant (never
    shelled) showed the street through every outside wall from inside, and the footprint the
    walker collides with stopped them at a wall that was not there to see."""
    import shutil
    import subprocess

    from tests.test_corridor_geometry_rules import _extract, _page_js
    page = _page_js()
    request = _extract("requestGeneratedInterior", page)
    assert "if (!entry.homeShell && !house.envelope?.windows_customized) {" in request
    assert "outsideWallLining(entry, holder, floorY" in request and "interior.group = holder;" in request
    # The fitted plans keep the same lining, from the same function.
    assert "outsideWallLining(entry, entry.homeShell ? null : group, floorY, height)" in _extract("buildInterior", page)
    assert "plasterMaterial = new THREE.MeshStandardMaterial({ color: 0xece6dc, roughness: 0.92, side: THREE.DoubleSide })" in page
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the renderer's own code")
    # A 10 x 8 m box with a 1 m door in its first wall: the lining runs round all four walls,
    # less the doorway, and a lintel stands over the door.
    script = "\n".join([
        "const INTERIOR_WALL_INSET_M=0.08, DOOR_HEIGHT_M=2.1, plasterMaterial={};",
        "class Mesh{constructor(g,m){this.geometry=g;this.material=m;this.userData={};}}",
        "const THREE={Mesh, BufferGeometry: class {setAttribute(k,v){this[k]=v;} computeVertexNormals(){}},",
        "  Float32BufferAttribute: class {constructor(a){this.array=a;}}};",
        "const liningMitre=()=>[0,0];",
        "const insideFootprint=(e,x,z)=>x>0&&x<10&&z>0&&z<8;",
        _extract("wallQuads", page),
        "const LINING_PAINT=new Map();",
        _extract("liningGlass", page),
        _extract("glassOnRing", page),
        _extract("liningMaterial", page),
        _extract("outsideWallLining", page),
        "const entry={local:[[0,0],[10,0],[10,8],[0,8],[0,0]],doors:[{edge:0,t0:0.45,t1:0.55}]};",
        "const kids=[]; const group={add:(m)=>kids.push(m)};",
        "const r=outsideWallLining(entry,group,0,3);",
        "const len=(m)=>{const p=m.geometry.position.array;let s=0;for(let i=0;i<p.length;i+=18)s+=Math.hypot(p[i+3]-p[i],p[i+5]-p[i+2]);return s;};",
        "console.log(JSON.stringify({wall:len(kids[0]),lintel:len(kids[1]),n:kids.length,thresholds:r.thresholds.length,"
        "none:outsideWallLining(entry,null,0,3).thresholds.length}));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    assert got["wall"] == pytest.approx(36 - 1, abs=1e-6)
    assert got["lintel"] == pytest.approx(1, abs=1e-6)
    assert got["n"] == 3 and got["thresholds"] == 1 and got["none"] == 1


def test_the_lining_is_cut_round_the_storefront_glass_and_wears_the_house_paint() -> None:
    """A restaurant's lining stood solid behind every storefront window: a blank white wall seen
    from inside and from the street (docs/84-buildings.md). It is cut at each window of the
    designed front -- under the sill, over the head, and reveals back to the facade -- and is
    painted the layout's own first wall colour."""
    import shutil
    import subprocess

    from tests.test_corridor_geometry_rules import _extract, _page_js
    page = _page_js()
    assert "house.style?.walls?.[0] || null" in _extract("requestGeneratedInterior", page)
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the renderer's own code")
    # The same 10 x 8 m box; its first wall (z = 0, x 0..10) carries the designed front, whose
    # plan is in metres east/north of an origin at the page's (0, 0): z = -north. Two windows,
    # 2 m and 3 m wide, sills 0.5 m, 2 m tall, either side of the door.
    script = "\n".join([
        "const INTERIOR_WALL_INSET_M=0.08, DOOR_HEIGHT_M=2.1, plasterMaterial={plaster:true}, HOUSE_DETAIL=null;",
        "class Mesh{constructor(g,m){this.geometry=g;this.material=m;this.userData={};}}",
        "const THREE={Mesh, BufferGeometry: class {setAttribute(k,v){this[k]=v;} computeVertexNormals(){}},",
        "  Float32BufferAttribute: class {constructor(a){this.array=a;}},",
        "  MeshStandardMaterial: class {constructor(o){Object.assign(this,o);}}, Color: class {constructor(c){this.c=c;}}, DoubleSide: 2};",
        "const liningMitre=()=>[0,0];",
        "const insideFootprint=(e,x,z)=>x>0&&x<10&&z>0&&z<8;",
        "const xy=()=>[0,0];",
        "const storeExteriorFor=()=>({origin_lon_lat:[0,0],facades:[{a:[0,0],b:[10,0],openings:["
        "{kind:'window',u:1,w:2,v:0.5,h:2},{kind:'door',u:4.5,w:1,v:0,h:2.1},{kind:'window',u:6,w:3,v:0.5,h:2}]}]});",
        _extract("wallQuads", page),
        "const LINING_PAINT=new Map();",
        _extract("liningGlass", page),
        _extract("glassOnRing", page),
        _extract("liningMaterial", page),
        _extract("outsideWallLining", page),
        "const entry={local:[[0,0],[10,0],[10,8],[0,8],[0,0]],doors:[{edge:0,t0:0.45,t1:0.55}],way:{}};",
        "const kids=[]; const group={add:(m)=>kids.push(m)};",
        "outsideWallLining(entry,group,0,3,'#d8c5a9');",
        "const len=(m)=>{const p=m.geometry.position.array;let s=0;for(let i=0;i<p.length;i+=18)s+=Math.hypot(p[i+3]-p[i],p[i+5]-p[i+2]);return s;};",
        "const glass=liningGlass(entry);",
        "const panes=kids.find(k=>k.userData.surface==='interior_window_reveal');",
        "const p=panes.geometry.position.array; let area=0;",
        "for(let i=0;i<p.length;i+=9){const u=[p[i+3]-p[i],p[i+4]-p[i+1],p[i+5]-p[i+2]],v=[p[i+6]-p[i],p[i+7]-p[i+1],p[i+8]-p[i+2]];"
        "area+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;}",
        "console.log(JSON.stringify({wall:len(kids[0]),edges:[...glass.keys()],panes:glass.get(0),"
        "paint:kids[0].material.color.c,plaster:Boolean(kids[0].material.plaster),area}));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    # Only the door's wall has glass; its two windows are found at their places along it.
    assert got["edges"] == [0]
    assert [round(x, 6) for x in got["panes"][0]] == [0.1, 0.3, 0.5, 2.5]
    assert [round(x, 6) for x in got["panes"][1]] == [0.6, 0.9, 0.5, 2.5]
    # Full height lining: the 36 m round less the 1 m door and the 5 m of windows.
    assert got["wall"] == pytest.approx(36 - 1 - 5, abs=1e-6)
    # Under the sills (0.5 m) and over the heads (0.5 m) of 5 m of windows, plus the reveals.
    assert got["area"] == pytest.approx(5 * 0.5 + 5 * 0.5 + 4 * 2 * 0.08 + 2 * 5 * 0.08, abs=1e-3)
    assert got["paint"] == "#d8c5a9" and not got["plaster"]
