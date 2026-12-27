"""Road paint must survive slopes, coarse way sampling and overlapping crossings."""
import json
import re
import shutil
import subprocess

import pytest

from tests.test_corridor_geometry_rules import ROOT, _extract, _page_js


def run(script):
    if not shutil.which("node"):
        pytest.skip("Node required for renderer behavior")
    result = subprocess.run(["node", "--input-type=module", "-e", script],
                            text=True, capture_output=True, timeout=30, check=False)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_lane_paint_settles_on_actual_road_not_independent_terrain():
    js = _page_js()
    rules = re.search(r"const SETTLE_RULES = \[[\s\S]*?\n\];", js).group(0)
    result = run("\n".join([
        "function attribute(values){return {count:values.length/3,getX:i=>values[i*3],getY:i=>values[i*3+1],getZ:i=>values[i*3+2],setY:(i,y)=>values[i*3+1]=y};}",
        "function mesh(surface,values){const p=attribute(values);return {isMesh:true,userData:{surface},geometry:{getAttribute:()=>p,getIndex:()=>null,computeBoundingSphere(){}}};}",
        "const road=mesh('road',[0,10,0, 4,11,0, 0,12,4]);",
        "const lane=mesh('marking',[1,0,1, 1.1,0,1, 1,0,1.1]);",
        "const crossing=mesh('crossing',[1,0,1, 1.1,0,1, 1,0,1.1]);",
        "const groups={streets:{traverse:f=>[road,lane,crossing].forEach(f)}};",
        "const SETTLE_CELL_M=2, SETTLE_COARSE_M=8; const settleKey=(x,z)=>Math.floor(x/2)*1048576+Math.floor(z/2);",
        "function refineForTerrain(g){return g;} function* refineForTerrainSteps(g){return g;} async function runStepsSliced(s){let r;while(!(r=s.next()).done);return r.value;} async function maybeYield(){}",
        rules, "async " + _extract("settleOnto", js),
        "for(const rule of SETTLE_RULES)await settleOnto(rule);",
        "console.log(JSON.stringify([lane,crossing].map(m=>m.geometry.getAttribute().getY(0))));",
    ]))
    assert 10.76 <= result[0] <= 10.82, result
    assert result[1] == pytest.approx(10.81), result


def test_separate_parallel_and_perpendicular_crosswalks_are_not_duplicates():
    js = _page_js()
    result = run("\n".join([
        "const CROSSING_DEDUPE_CELL_M=4,CROSSING_DEDUPE_ANGLE_DEG=12,crossingDrawGrid=new Map();",
        "const crossingTrimStats={trimmed:0,dropped:0},CROSSING_OVERLAP_SLACK_M2=0.15,CROSSING_MIN_AFTER_TRIM_M=3.0;",
        "function xy(x,y){return [x,y];}",
        *[_extract(n, js) for n in ("crossingDrawPose", "crossingBearingDifference", "crossingDrawConflict",
                                    "lerpLonLat", "crossingPaintRect", "crossingRingArea", "crossingOverlapArea",
                                    "crossingOverlaps", "trimCrossingClear", "shouldDrawCrossing")],
        "console.log(JSON.stringify([shouldDrawCrossing([[-10,0],[10,0]],3.7),",
        "shouldDrawCrossing([[10,0],[-10,0]],3.7),",
        "shouldDrawCrossing([[-10,4],[10,4]],3.7),",
        "shouldDrawCrossing([[0,-10],[0,10]],3.7)]));",
    ]))
    assert result == [True, False, True, True]


def test_preview_uses_actual_renderer_and_keeps_neighboring_context():
    source = (ROOT / "tools/road_paint_preview.py").read_text()
    assert 'page = (viewer / "app-model.html").read_text()' in source
    assert 'data["ways"] = [w for w in data["ways"] if touches' in source
    assert 'const PAYLOAD_URL = "sf-corridor-3d.json";' in source
    assert 'const GROUND_URL = "preview-ground.json";' in source


def test_presidio_uniform_lane_topology_cannot_use_eight_lane_junction_sample():
    from tests.test_corridor_geometry_rules import _run_lanes

    payload = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())
    ways = [w for w in payload["ways"] if w.get("osm_id") in (1090200059, 224200971, 680243312)]
    assert len(ways) == 3
    result = _run_lanes("\n".join([
        "const KERB_RENDER_UNIFORM=true;",
        f"const ways={json.dumps(ways)};",
        "console.log(JSON.stringify(ways.map(w=>{const original=JSON.stringify(w.xs);",
        "const bands=[0,10,20,30,80].map(s=>crossSectionBands(w,s,w.road_m/2));",
        "return {tag:w.lanes,counts:bands.map(b=>b?.filter(q=>q.kind==='travel'||q.kind==='turn').length),",
        "stable:bands.every(b=>JSON.stringify(b)===JSON.stringify(bands[0])),",
        "inside:bands.every(b=>b&&b.every(q=>q.left<=w.road_m/2+.001&&q.right>=-w.road_m/2-.001)),",
        "factsUnchanged:original===JSON.stringify(w.xs)};})));",
    ]))
    for way in result:
        assert way["counts"] == [way["tag"]] * 5
        assert way["stable"] and way["inside"] and way["factsUnchanged"]


def test_road_direction_cannot_treat_no_or_wrong_city_direction_as_oneway():
    from smc.facts.direction import oneway_direction
    from tests.test_corridor_geometry_rules import _run_lanes

    cases = [
        {"oneway": "WB", "lanes": 4, "lanes_fwd": 2, "lanes_back": 2},
        {"oneway": "WB", "points": [[-122.44,37.78],[-122.44,37.79]]},
        {"osm_oneway": "no", "oneway": "WB", "lanes": 2},
        {"osm_oneway": "yes", "lanes": 3},
        {"osm_oneway": "-1"},
        {"oneway": "WB", "points": [[-122.44,37.78],[-122.45,37.78]]},
    ]
    result = _run_lanes(f"const cases={json.dumps(cases)};console.log(JSON.stringify(cases.map(onewaySign)));")
    assert result == [0, 0, 0, 1, -1, 1]
    assert result == [oneway_direction(w) for w in cases]


def test_uniform_policy_ends_crossing_on_drawn_road_not_other_streets_survey():
    from tests.test_corridor_geometry_rules import _run_crossing

    result = _run_crossing("""
const KERB_RENDER_UNIFORM=true;
const ll=(x,z)=>[x/metersPerLon,-z/metersPerLat];
addCarriagewaySegment(-30,0,30,0,6);
// A pair of curb returns from a different survey geometry would shorten it.
addOfficialCurbGridSegment(officialCurbGrid,-20,-2,20,-2);
addOfficialCurbGridSegment(officialCurbGrid,-20,3,20,3);
const span=crossingRectanglePoints([ll(0,-7),ll(0,0),ll(0,7)]);
console.log(JSON.stringify({length:wayLength(span),source:span.provenance}));
""")
    assert result["length"] == pytest.approx(12)
    assert result["source"] == "road_width_fallback"


def test_warning_panel_stands_clear_of_the_carriageway_at_a_skew_kerb_and_keeps_its_frame():
    js = _page_js()
    def pads(walk_from):
        return run("\n".join([
            "const TACTILE_PAD_MIN_W_M=1.22,TACTILE_PAD_MAX_W_M=1.52,TACTILE_PAD_DEPTH_M=.91,TACTILE_PAD_SETBACK_M=.18;",
            "const PAD_STEP_IN_M=4,PAD_ON_WALK_IN_M=.08,ISLAND_LANDING_AHEAD_M=6;",
            "const tactilePadStats={steppedOn:0,offWalk:0,offWalkAt:[],notLaid:0};",
            "function xy(x,z){return [x,-z];}function insideCarriageway(x,z,slack){return z<slack;}",
            # The walk as laid begins ``walk_from`` m in from the carriageway's edge (z = 0).
            f"function pavementSurfaceAt(x,z){{return z>={walk_from}?0.15:null;}}",
            "function pavementTopAt(x,z){return z>=0?0.15:undefined;}",
            _extract("tactilePadCorners", js),
            _extract("padOnLaidPavement", js),
            "console.log(JSON.stringify([0,.4,1].map(x=>{const a=[x,.1],b=[x-1,-5];",
            "return tactilePadCorners(a,b,3.7);})));",
        ]))
    result = pads(0)
    # A crossing mapped to end short of the walk: its pad steps in along it until all of it is on
    # the walk as laid -- never left hanging over the ground between (docs/103).
    for pad in pads(1.5):
        assert pad and min(p[1] for p in pad["corners"]) >= 1.5 - 0.08 - 1e-9
        assert min(p[1] for p in pad["corners"]) < 1.5 + 0.35
    for pad in result:
        assert pad and all(p[1] >= -.05 for p in pad["corners"])
        # The frame the ramp under it is built from (docs/103, module 19 crossingRampDrops).
        assert abs(pad["outX"] ** 2 + pad["outZ"] ** 2 - 1) < 1e-9
        assert abs(pad["outX"] * pad["acrossX"] + pad["outZ"] * pad["acrossZ"]) < 1e-9
    body = _extract("placeTactilePad", js) + _extract("addTactileWarningPad", js)
    # No concrete decal laid over the squares round the pad: the ramp under it is the walk itself.
    assert "addCrossingLandingPad" not in body and "crossingLandingCorners" not in js
    # A pad that would lie on another crossing's slides along its kerb; it is never shared.
    assert "tactilePadStats.slid += 1" in body and "tactilePadFrames.push(pad)" in body


def test_an_island_has_a_pad_at_every_crossing_that_ends_on_it_or_none():
    js = _page_js()
    start = js.index("const padBareIslands = (() => {")
    code = js[start:js.index("for (const pad of deferredTactilePads) {", start)]
    # Three crossings meet in the middle of an island: ``fit`` of their pads have room there (docs/183).
    def bare(fit):
        return run("\n".join([
            "const ISLAND_LANDING_AHEAD_M=6,tactilePadStats={slid:0,unplaced:0,steppedOn:0};",
            "const isle={name:'refuge'};function xy(x,y){return [x,y];}",
            "function crossingEndOnDivider(){return null;}function crossingEndInRoad(){return false;}",
            "function padOnSurveyedIsland(x,z){return Math.hypot(x,z)<3;}",
            "function kbNearestIsland(x,z,r){return Math.hypot(x,z)<2+r?{s:{island:isle}}:null;}",
            f"function placeTactilePad(e,b,w,taken){{return taken.length<{fit}?{{corners:[e]}}:null;}}",
            "const deferredTactilePads=[[10,0],[0,10],[-10,0]].map(p=>({points:[p,[0,0]],width:3}));",
            code, "console.log(JSON.stringify([padBareIslands.size,tactilePadStats.bareIslands]));",
        ]))
    assert bare(3) == [0, 0]
    assert bare(1) == [1, 1]
    assert "padBareIslands.has(padIslandOf(end, before))" in js


def test_lane_offsets_outside_the_drawn_carriageway_are_not_painted():
    js = _page_js()
    result = run("\n".join([
        "const MARK_W=.102,JUNCTION_CLEAR_M=1;function xy(x,y){return [x,y];}",
        "function densifyWay(p){return p;}function crosswiseCarriagewayAt(){return false;}",
        "function insideIntersection(){return false;}function insideCarriageway(x,z,slack){return Math.abs(z)<4-slack;}",
        "function wayLength(p){return p.length?Math.hypot(p.at(-1)[0]-p[0][0],p.at(-1)[1]-p[0][1]):0;}",
        _extract("markingRunsClearOfJunctions", js),
        "console.log(JSON.stringify([markingRunsClearOfJunctions([[0,0],[5,0],[10,0]],{}).length,",
        "markingRunsClearOfJunctions([[0,5],[5,5],[10,5]],{}).length]));",
    ]))
    assert result == [1, 0]


def test_recorded_walk_width_cannot_bypass_measured_curb_fit():
    js = _page_js()
    # Every piece laid is fitted (a footpath's runs off the streets, or the walk whole).
    # (Then a mapped sidewalk's road-side edge is taken to the drawn kerb, docs/137b.)
    assert "let fitted = walkWidthAgainstMeasuredKerbs(piece, widthMeters), at = piece;" in js
    assert "fitWalkOffRoadway(piece, fitted)" in js
    assert "const fitted = way.walk_m ? widthMeters" not in js


def test_whole_bike_edge_stripe_fits_inside_its_lane():
    result = run("\n".join([
        "const BIKE_EDGE_W_M=.18;", _extract("bikePaintEdgeOffset", _page_js()),
        "console.log(JSON.stringify([1.75,2.4].map(w=>bikePaintEdgeOffset(w)+BIKE_EDGE_W_M/2-w/2)));",
    ]))
    assert result == pytest.approx([-.02, -.02])


def test_short_corner_connector_cannot_expand_to_a_full_road_crossing():
    from tests.test_corridor_geometry_rules import _run_crossing

    result = _run_crossing("""
const ll=(x,z)=>[x/metersPerLon,-z/metersPerLat];
addCarriagewaySegment(-20,0,20,0,4.21);
// A link at the rounded end cap passes the old 2.5 m road-overlap test.
const link=[ll(19,-1.9),ll(19,1.9)];
const full=[ll(18,-5),ll(18,5)];
console.log(JSON.stringify({link:crossingRectanglePoints(link).length,full:crossingRectanglePoints(full).length}));
""")
    assert result == {"link": 0, "full": 2}


def _paint_surface_fixture(body):
    js = _page_js()
    rules = re.search(r"const SETTLE_RULES = \[[\s\S]*?\n\];", js).group(0)
    return run("\n".join([
        "function attribute(v){return {count:v.length/3,getX:i=>v[i*3],getY:i=>v[i*3+1],getZ:i=>v[i*3+2],setY:(i,y)=>v[i*3+1]=y};}",
        "function mesh(surface,v){const p=attribute(v);let idx=null;return {isMesh:true,userData:{surface},geometry:{getAttribute:()=>p,getIndex:()=>idx,setIndex:i=>{idx={count:i.length,getX:j=>i[j]};},computeBoundingSphere(){}}};}",
        "const SETTLE_CELL_M=2,SETTLE_COARSE_M=8;const settleKey=(x,z)=>Math.floor(x/2)*1048576+Math.floor(z/2);",
        "function refineForTerrain(g){return g;} function* refineForTerrainSteps(g){return g;} async function runStepsSliced(s){let r;while(!(r=s.next()).done);return r.value;}async function maybeYield(){}",
        rules, "async " + _extract("settleOnto", js), body,
    ]))


def test_paint_centre_cannot_sink_under_an_overlapping_road_triangle():
    result = _paint_surface_fixture("""
const road=mesh('road',[-10,0,-10,30,0,-10,-10,0,30]);
const peak=mesh('road',[1,.5,1,2,.5,1,1,.5,2]);
const paint=mesh('marking',[0,0,0,4,0,0,0,0,4]);
const groups={streets:{traverse:f=>[road,peak,paint].forEach(f)}};
await settleOnto(SETTLE_RULES.at(-1));
const p=paint.geometry.getAttribute();
console.log(JSON.stringify((p.getY(0)+p.getY(1)+p.getY(2))/3));
""")
    assert result >= .5299


def test_concrete_clips_only_the_affected_paint_not_neighbouring_crossings():
    result = _paint_surface_fixture("""
const road=mesh('road',[-10,0,-10,30,0,-10,-10,0,30]);
const walk=mesh('walk',[-1,.15,-1,4,.15,-1,-1,.15,4]);
const a=mesh('crossing',[0,0,0,1,0,0,0,0,1]);
const b=mesh('crossing',[5,0,0,6,0,0,5,0,1]);
const groups={streets:{traverse:f=>[road,walk,a,b].forEach(f)}};
await settleOnto(SETTLE_RULES.at(-1));
console.log(JSON.stringify([a,b].map(m=>m.geometry.getIndex()?.count??3)));
""")
    assert result == [0, 3]


@pytest.mark.parametrize("vertices", [[[0, 0], [20, 0]], [[0, 0], [2, 0], [7, 0], [20, 0]]])
def test_dash_geometry_has_exact_lengths_independent_of_way_sampling(vertices):
    js = _page_js()
    result = run("\n".join([
        "const DASH_M=3.05,GAP_M=9.14;function xy(x,y){return [x,y];}",
        "function mitredEdges(p,w){return {left:p.map(q=>[q[0],q[1]-w/2]),right:p.map(q=>[q[0],q[1]+w/2])};}",
        "const THREE={BufferGeometry:class {setAttribute(n,a){this[n]=a;}setIndex(i){this.indices=i;}computeVertexNormals(){}},Float32BufferAttribute:class {constructor(a){this.array=a;}},Mesh:class{constructor(g){this.geometry=g;this.userData={};}},MeshStandardMaterial:class{}};",
        *[_extract(n, js) for n in ("lerpLonLat", "dashRuns", "paintedLine")],
        f"const g=paintedLine({json.dumps(vertices)},.102,0xffffff,0,{{dash:true}}).geometry;",
        "let length=0;for(let i=0;i<g.position.array.length;i+=12)length+=Math.abs(g.position.array[i+6]-g.position.array[i]);",
        "console.log(JSON.stringify({length,min:Math.min(...g.position.array.filter((v,i)=>i%3===0)),max:Math.max(...g.position.array.filter((v,i)=>i%3===0))}));",
    ]))
    assert result["length"] == pytest.approx(6.10, abs=1e-5)
    assert result["min"] == 0
    assert result["max"] == pytest.approx(15.24, abs=1e-5)


def test_tree_pits_are_set_into_the_pavement_not_under_its_edge():
    """Chestnut's sidewalk shards: pits lay on the terrain, and the pavement's own triangles stood
    up through them -- most where a higher footway's edge ran along a pit's edge."""
    js = _page_js()
    rule = re.search(r"const PIT_SETTLE_RULE = \{[\s\S]*?\};", js).group(0)
    result = run("\n".join([
        "function attribute(v){return {count:v.length/3,getX:i=>v[i*3],getY:i=>v[i*3+1],getZ:i=>v[i*3+2],setY:(i,y)=>v[i*3+1]=y};}",
        "function mesh(surface,v){const p=attribute(v);return {isMesh:true,userData:{surface},geometry:{getAttribute:()=>p,getIndex:()=>null,computeBoundingSphere(){}}};}",
        "const SETTLE_CELL_M=2,SETTLE_COARSE_M=8;const settleKey=(x,z)=>Math.floor(x/2)*1048576+Math.floor(z/2);",
        "function* refineForTerrainSteps(g){return g;} async function runStepsSliced(s){let r;while(!(r=s.next()).done);return r.value;}async function maybeYield(){}",
        # The kerbside pavement, wide and low; the mapped footway over it ending at x = 1.1, 7 cm higher.
        "const low=mesh('walk',[-10,10,-10, 30,10,-10, -10,10,30]);",
        "const high=mesh('walk_narrow',[-10,10.07,-10, 1.1,10.07,-10, 1.1,10.07,30, -10,10.07,-10, 1.1,10.07,30, -10,10.07,30]);",
        # A pit straddling the footway's edge (a vertex at x = 1.2, just off it), and one corner in the lawn.
        "const pit=mesh('tree_pit',[0,9,0, 1.2,9,0, 0,9,1.2, 1.2,9,1.2, 40,9,40]);",
        "const groups={streets:{traverse:f=>[low,high].forEach(f)},ground:{traverse:f=>[pit].forEach(f)}};",
        rule, _extract("fillFromNearestSettled", js), "async " + _extract("settleOnto", js),
        "await settleOnto(PIT_SETTLE_RULE);",
        "const p=pit.geometry.getAttribute();",
        "console.log(JSON.stringify([0,1,2,3,4].map(i=>+p.getY(i).toFixed(3))));",
    ]))
    # On the higher sheet wherever it is within a hand's breadth, so it cannot rise through the soil.
    assert result[:4] == [10.078, 10.078, 10.078, 10.078]
    # Nothing under it and no pit vertex near: left where the terrain put it.
    assert result[4] == 9.0


def test_tree_pits_are_settled_once_the_ground_and_the_streets_are_down():
    js = _page_js()
    assert "tree_pit" in re.search(r"const STREET_GRID_SURFACES = \[[^\]]*\]", js).group(0)
    streets = js[js.index("await settleOntoPavement();"):]
    assert streets.index("groundReady.then(") < streets.index("settleOnto(PIT_SETTLE_RULE)") < 400
