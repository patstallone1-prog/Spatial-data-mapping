"""Actual shared kernels: probability, bounded residency, stair clearance and intake."""
import importlib.util
import json
import subprocess
from pathlib import Path

import pytest

from tests.test_corridor_geometry_rules import _extract, _page_js
from tests.test_walking_and_interiors import TestWalls as WallsFixture

ROOT = Path(__file__).resolve().parents[1]


def test_a_sods_blades_are_spread_evenly_however_many_stand_and_no_level_change_is_seen():
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    script = f"import * as g from {json.dumps(uri)};" + """
const all=g.sodBlades(),again=g.sodBlades();
const even=g.SOD_LEVELS.map(l=>{const q=[0,0,0,0];for(const b of all.slice(0,l.blades))q[(b.x<.25?0:1)+(b.z<.25?0:2)]++;return Math.min(...q)/l.blades;});
const next=g.SOD_LEVELS.slice(0,-1).map((l,i)=>g.bladesAt(l.to)/g.SOD_LEVELS[i+1].blades);
console.log(JSON.stringify({same:JSON.stringify(all)===JSON.stringify(again),even,next,inside:all.every(b=>b.x>=0&&b.x<.5&&b.z>=0&&b.z<.5)}));
"""
    row = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True))
    assert row["same"] and row["inside"]
    assert min(row["even"]) >= .12, "no quarter of a sod is left bare at any distance"
    # Where a level ends, the blades it has over the next one's have already shrunk to nothing.
    assert all(r <= 1.02 for r in row["next"]), row["next"]


def test_nature_lod_retains_same_tree_detail_thirty_percent_farther():
    uri = (ROOT / "docs/nature-runtime.mjs").as_uri()
    script = f"import {{plantLODWeights}} from {json.dumps(uri)};" + """
console.log(JSON.stringify([180,220,260,600,710,820].map(d=>plantLODWeights(d*1.3))));
"""
    near, mixed, middle, start, fade, far = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", script], text=True))
    assert near == [1, 0, 0] and middle == [0, 1, 0] and far == [0, 0, 1]
    assert mixed == pytest.approx([.5, .5, 0])
    assert start == [0, 1, 0] and fade == pytest.approx([0, .5, .5])


def test_grass_is_drawn_round_the_eye_only_where_it_grows_and_never_behind_it():
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    script = f"import * as g from {json.dumps(uri)};" + """
class Group{constructor(){this.children=[];this.visible=true;}add(v){this.children.push(v);}remove(v){this.children=this.children.filter(x=>x!==v);}}
class Geometry{constructor(){this.attributes={};}setAttribute(k,v){this.attributes[k]=v;}setIndex(v){this.index=v;}dispose(){this.disposed=true;}}
class Attribute{constructor(array,size){this.array=array;this.itemSize=size;}}
class Mesh{constructor(g,m){this.geometry=g;this.material=m;}}
class Material{dispose(){}}
const THREE={Group,Mesh,InstancedBufferGeometry:Geometry,BufferAttribute:Attribute,InstancedBufferAttribute:Attribute,MeshStandardMaterial:Material};
let t=0;Object.defineProperty(performance,'now',{value:()=>(t+=.0005)});
const parent=new Group(),grass=g.createGrassStrands(THREE,{parent,sample:(x,z)=>x>=0&&x<20.125&&z>=-20&&z<20?{y:3}:null});
const run=view=>{for(let i=0;i<400;i++){t+=40;grass.update(2,2,1.7,view);}
  const out=[];for(const m of grass.group.children){if(!m.visible)continue;const a=m.geometry.attributes;for(let k=0;k<m.geometry.instanceCount;k++)out.push([...a.sodA.array.slice(k*3,k*3+3),a.sodB.array[k*4+2]]);}return out;};
const round=run(null),ahead=run({x:2,y:4.7,z:2,dx:0,dz:-1,half:.6});
const edge=round.filter(s=>s[0]===20.25).map(s=>s[3]);
const out={n:round.length,off:round.filter(s=>s[0]<0||s[0]>20.5||s[1]!==3).length,edge:[...new Set(edge)],ahead:ahead.length,behind:ahead.filter(s=>s[2]>6).length,
 up:run({x:2,y:60,z:2,dx:0,dz:-1,half:.6}).length,blades:g.grassStats()[0].blades,lifted:grass.group.children.every(m=>m.userData.liftedOntoGround)};
grass.dispose();out.remaining=parent.children.length;console.log(JSON.stringify(out));
"""
    row = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True))
    assert row["n"] > 2000 and row["off"] == 0 and row["lifted"]
    # A path cuts a sod where it runs: only the first column of squares grows (bits 0, 4, 8, 12).
    assert row["edge"] == [0x1111]
    assert 0 < row["ahead"] < row["n"] * .6 and row["behind"] == 0
    assert row["up"] == 0, "from high up the lawn's own picture is all there is"
    assert row["remaining"] == 0


def test_a_lawn_is_mown_a_park_let_grow_and_a_wood_wild():
    """The owner, 2026-12-27: lawns well trimmed, parks a little taller and uneven, a wood much taller, in clumps."""
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    script = f"import * as g from {json.dumps(uri)};" + """
const trees=[];for(let i=0;i<40;i++)trees.push({x:-50+(i%8)*4,z:Math.floor(i/8)*4});
const woods=g.woodsFrom(trees);console.log(JSON.stringify({woods:[woods(-40,8),woods(40,8)],sward:g.SWARD}));
"""
    row = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True))
    assert row["woods"] == [True, False]
    lawn, park, wood = (row["sward"][k] for k in ("lawn", "park", "forest"))
    assert [k["kind"] for k in (lawn, park, wood)] == [0, 1, 3]
    assert lawn["len"] * 20 <= 7 and lawn["len"] * 1.5 <= park["len"] <= lawn["len"] * 2.5, "6 cm, and 10"
    assert wood["len"] >= park["len"] * 2.5
    source = _page_js()
    assert "grassLibrary.SWARD.forest:row.park?grassLibrary.SWARD.park:grassLibrary.SWARD.lawn" in source


def test_no_ground_shows_between_the_tufts():
    """Under every level but the last a thatch lies over the whole sod, a square to each of its sixteen."""
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    script = f"import * as g from {json.dumps(uri)};" + """
const q=g.SOD_M/g.SOD_CUTS,at=g.sodThatch().map(b=>[Math.round(b.x/q),Math.round(b.z/q),b.rank]);
console.log(JSON.stringify({at,thatch:g.SOD_LEVELS.map(l=>l.thatch),reach:g.THATCH_REACH,to:g.SOD_LEVELS.map(l=>l.to)}));
"""
    row = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True))
    assert {(x, z) for x, z, _ in row["at"]} == {(x, z) for x in range(4) for z in range(4)}
    assert all(rank < 0 for *_, rank in row["at"])
    assert row["thatch"] == [True] * 5 + [False] and row["reach"][1] < row["to"][4], "gone before the level without it"


def test_the_sheet_of_tufts_is_laid_out_as_the_shader_reads_it():
    import re

    from PIL import Image
    tool = (ROOT / "tools/materials/grass_tufts.py").read_text()
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    sheet = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", f"import * as g from {json.dumps(uri)};console.log(JSON.stringify(g.TUFT_SHEET))"], text=True))
    rows = re.search(r"^ROWS = (.*)$", tool, re.M).group(1)
    thatch = re.search(r"^THATCH = (.*)$", tool, re.M).group(1)
    assert [list(v) for v in eval(rows).values()] == sheet["rows"] and [list(v) for v in eval(thatch).values()] == sheet["thatch"]
    picture = Image.open(ROOT / "docs/textures/grass/tufts.png")
    assert picture.mode == "RGBA" and picture.size == (sheet["size"],) * 2
    alpha = picture.getchannel("A")
    for x, y, n in sheet["thatch"]:
        assert alpha.crop((x, y, x + n, y + n)).getextrema() == (255, 255), "the thatch has no hole"
    for k, (y, h, cells, w) in enumerate(sheet["rows"]):
        for cell in range(cells):
            share = sum(1 for v in alpha.crop((cell * w, y, (cell + 1) * w, y + h)).getdata() if v > 127) / (w * h)
            assert (0.5 if k == 0 else 0.2) < share < 0.95, (k, cell, share)


def test_roots_use_drawn_triangle_plane_not_bilinear_terrain_at_retaining_edges():
    uri = (ROOT / "docs/grass-strands.mjs").as_uri()
    script = f"import {{triangleGroundSampler}} from {json.dumps(uri)};" + """
const vertices=[[0,0,0],[4,0,0],[4,4,4],[0,8,4]],ids=[0,1,2,0,2,3];
const mesh={geometry:{getAttribute:()=>({getX:i=>vertices[i][0],getY:i=>vertices[i][1],getZ:i=>vertices[i][2]}),
 getIndex:()=>({count:ids.length,getX:i=>ids[i]})}};
const at=triangleGroundSampler([mesh]);console.log(JSON.stringify([at(3,1),at(1,3),at(-1,0),at(2,2)]));
"""
    assert json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True)) == [1, 5, None, 2]


def test_recessed_stairs_can_be_climbed_but_room_and_side_walls_stay_solid():
    result = WallsFixture()._run("""
const AVATAR_STAND_Y=.9;
function walkerGroundAt(x,z){return z<0?0:Math.min(1.36,(Math.floor(z/.3)+1)*.17);}
const surface=()=>0;surface.stairs=true;
entry.doors.push({edge:0,t0:.41,t1:.59,width:1.8,cx:5,cz:0,ux:1,uz:0,nx:0,nz:1,
  open:false,stoopPlan:{width:1.8,depth:3.6,steps:8},stoopSurface:surface});
avatar.position.y=.9;
const moved=moveWalker(0,7),at={...avatar.position};
console.log(JSON.stringify({moved,at,side:stairRecessClear(entry,5.8,1),
room:stairRecessClear(entry,5,4),landing:stairRecessClear(entry,5,3)}));
""", extra=("stairRecessClear",))
    assert result["moved"] > 4.5
    assert 2.8 < result["at"]["z"] <= 3.3 + 1e-9
    assert result["at"]["y"] == pytest.approx(2.26)
    assert result["landing"] and not result["side"] and not result["room"]


def test_zoom_does_not_turn_climbing_into_flying_and_flat_speed_is_unchanged():
    script = "const SLOPE_BASE_SPEED = 5.36;" + _extract("walkSurfaceSpeed", _page_js()) + """
console.log(JSON.stringify([walkSurfaceSpeed(100,{factor:.55,stairs:true}),
walkSurfaceSpeed(100,{factor:.6,grade:.2}),walkSurfaceSpeed(5.36,{factor:1.5,grade:-.35}),
walkSurfaceSpeed(5.36,{factor:.6,grade:.3}),walkSurfaceSpeed(5.36,{factor:1,grade:0})]));
"""
    stairs, zoomed_up, down, up, flat = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    assert stairs == 1.35 and flat == 5.36
    assert zoomed_up == pytest.approx(5.36 * .6), "zoomed out, a hill is still walked at a body's pace"
    assert down == pytest.approx(5.36 * 1.5) and down > flat > up, "downhill is the quicker way"


def test_retired_world_releases_blades_and_triangle_sampler_instead_of_rebuilding_it():
    source = _page_js()
    host = _extract("releaseHostWorld", source)
    assert "grassStrands.dispose()" in host and "grassStrands=null;grassSurfaceAt=null" in host
    release = source.split("release() {", 1)[1].split("footprintGrid.clear()", 1)[0]
    assert "grassStrands.dispose()" in release and "grassSurfaceAt=null" in release


def test_connector_schedule_starts_each_envelope_before_second_job_and_before_lidar():
    spec = importlib.util.spec_from_file_location("gap_runner", ROOT / "scripts/run_gap_intake.py")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    jobs = runner.interleaved([{"name": n} for n in ["a-gap-p0-0", "a-gap-p0-1", "b-gap-p0-0"]])
    schedule = runner.schedule(jobs, ["discover", "osm", "terrain", "lidar"])
    assert [j["name"] for j in jobs] == ["a-gap-p0-0", "b-gap-p0-0", "a-gap-p0-1"]
    assert [(j["name"], s) for j, s in schedule[:4]] == [
        ("a-gap-p0-0", "discover"), ("a-gap-p0-0", "osm"),
        ("b-gap-p0-0", "discover"), ("b-gap-p0-0", "osm")]
    assert all(s in {"terrain", "lidar"} for _, s in schedule[6:])


def test_connector_registration_never_overwrites_bounds_or_existing_storage(tmp_path):
    spec = importlib.util.spec_from_file_location("gap_runner", ROOT / "scripts/run_gap_intake.py")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    registry, local, external = tmp_path / "registry.json", tmp_path / "local", tmp_path / "external"
    registry.write_text('{"regions":[]}')
    local.mkdir()
    job = {"name": "test-gap-p0-0", "bbox": [1, 2, 3, 4], "adapter": "test", "reason": "fixture"}
    runner.prepare([job], external, registry, local)
    assert (local / job["name"]).resolve() == external / job["name"]
    assert json.loads(registry.read_text())["regions"][0]["built"] is False
    with pytest.raises(ValueError, match="bounds"):
        runner.prepare([{**job, "bbox": [1, 2, 3, 5]}], external, registry, local)


def test_sparse_region_response_floor_requires_independent_matching_probe():
    from scripts.fetch_region_osm import response_floor
    box = [37.6, -122.5, 37.622, -122.47]
    caps = {"bbox": box, "osm": {"highway_ways": 469, "buildings": 1195}}
    assert response_floor(caps, box) == 1332  # The genuine 1,800-element cell is not empty.
    assert response_floor(caps, [1, 2, 3, 4]) == 2000
    assert response_floor({"bbox": box, "osm": {}}, box) == 2000
    assert response_floor({"bbox": box, "osm": {"highway_ways": 0, "buildings": 0}}, box) == 1


def test_a_sparse_cell_is_held_to_a_count_of_its_own_query_from_a_whole_planet_mirror():
    import json as _json

    from scripts.fetch_region_osm import GLOBAL_MIRRORS, count_query, expected_elements
    query = '[out:json][timeout:60];(way["highway"](1,2,3,4););out geom;'
    assert count_query(query) == '[out:json][timeout:60];(way["highway"](1,2,3,4););out count;'
    with pytest.raises(ValueError):
        count_query("node(1,2,3,4);out;")
    # The Swiss mirror answers the Bay Area with nothing; it is never asked to count.
    assert not any("osm.ch" in m for m in GLOBAL_MIRRORS)
    asked = []

    def busy_then_counted(url):
        asked.append(url)
        if len(asked) == 1:  # a refusal dressed as an answer is not a count of zero
            return _json.dumps({"remark": "runtime error: Query timed out", "elements": []}).encode()
        return _json.dumps({"elements": [{"type": "count", "tags": {"total": "18", "ways": "12"}}]}).encode()

    assert expected_elements(query, fetch=busy_then_counted, pause_s=0) == 18
    assert "out+count" in asked[-1] or "out%20count" in asked[-1]
    assert expected_elements(query, fetch=lambda url: (_ for _ in ()).throw(OSError("502")),
                             attempts=2, pause_s=0) is None


def test_a_failed_stage_prints_the_end_of_its_log(tmp_path):
    from scripts.ingest_region import log_tail
    log = tmp_path / "ingest.log"
    log.write_text("".join(f"line {i}\n" for i in range(100)))
    assert log_tail(log, 3) == ["line 97", "line 98", "line 99"]
    assert log_tail(tmp_path / "missing.log") == []


def test_intake_checkpoint_requires_present_parseable_unchanged_artifact(tmp_path):
    spec = importlib.util.spec_from_file_location("gap_runner", ROOT / "scripts/run_gap_intake.py")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    path = tmp_path / "osm_ways.json"
    assert runner.artifact_receipt("osm", tmp_path) is None
    path.write_text("[")
    assert runner.artifact_receipt("osm", tmp_path) is None
    path.write_text("[]")
    assert runner.artifact_receipt("osm", tmp_path) is None
    path.write_text('[{"kind":"building"}]')
    before = runner.artifact_receipt("osm", tmp_path)
    assert before and before["bytes"] == path.stat().st_size
    path.write_text('[{"kind":"street"}]')
    assert runner.artifact_receipt("osm", tmp_path) != before
