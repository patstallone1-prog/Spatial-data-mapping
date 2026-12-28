"""The grass Unreal grows is the page's: one pattern, one shader, one map of where (docs/159)."""
import importlib.util
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UNREAL = ROOT / "tools/unreal"


def setup():
    spec = importlib.util.spec_from_file_location("grass_setup", UNREAL / "grass_setup.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def node(script: str):
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], text=True, cwd=ROOT))


def test_the_shape_unreal_reads_is_the_pages_own():
    now = node("import {grassShape} from './tools/unreal/grass_sods.mjs';console.log(JSON.stringify(grassShape()));")
    assert json.loads((UNREAL / "grass_shape.json").read_text()) == now, "run: node tools/unreal/grass_sods.mjs"


def test_the_shader_is_hlsl_and_reads_only_what_it_is_given():
    g = setup()
    for word in ("vec2", "vec3", "vec4", "mix(", "fract(", "uniform", "varying"):
        assert word not in g.GRASS_WPO, word
    assert "struct FesNoise" in g.GRASS_WPO and not re.search(r"(?<!\.)\bfesNoise\(P", g.GRASS_WPO)
    for name in (*g.SOD_DATA, "Wind", "Walker", "Time", "WorldPos", "Eye", "U5"):
        assert re.search(rf"\b{name}\b", g.GRASS_WPO), name
    # Braces and brackets close: Unreal's own compiler says so only an hour into an import.
    for code in (g.GRASS_WPO, g.GRASS_COLOUR):
        assert "%(" not in code and "vec" not in code and "mix(" not in code
        for a, b in ("{}", "()", "[]"):
            assert code.count(a) == code.count(b)
    assert g.picture_file().exists() and "Seen =" in g.GRASS_COLOUR and "Texture2DSample(Ink, InkSampler" in g.GRASS_COLOUR


def test_a_sod_mesh_carries_every_blades_numbers(tmp_path):
    g = setup()
    for level in g.SHAPE["levels"]:
        gltf = json.loads(g.write_sod(tmp_path / f"sod_{level['blades']}.gltf", level["blades"]).read_text())
        attrs = gltf["meshes"][0]["primitives"][0]["attributes"]
        assert {f"TEXCOORD_{k}" for k in range(6)} <= set(attrs)
        lies = 16 if level["thatch"] else 0
        assert gltf["accessors"][attrs["POSITION"]]["count"] == level["blades"] * 6 + lies * 4
        assert gltf["accessors"][gltf["meshes"][0]["primitives"][0]["indices"]]["count"] == level["blades"] * 12 + lies * 6


def test_the_engine_side_agrees_on_levels_and_bytes():
    g = setup()
    header = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideGrass.h").read_text()
    assert f"LevelCount = {len(g.SHAPE['levels'])};" in header
    assert f"SodFloats = {len(g.SOD_DATA)};" in header
    assert "SodBytes = 16;" in header and "SOD_BYTES = 16" in (UNREAL / "grass_sods.mjs").read_text()


def test_sods_keep_a_paths_edge_and_stop_at_hard_ground():
    row = node("""
import {lawnSods,SOD_BYTES} from './tools/unreal/grass_sods.mjs';
const quad=(x0,z0,x1,z1,y)=>[x0,y,z0,x1,y,z0,x1,y,z1,x0,y,z0,x1,y,z1,x0,y,z1];
const read=(d)=>{const out={};for(let k=0;k<d.length;k+=SOD_BYTES)out[d.readInt16LE(k)+':'+d.readInt16LE(k+2)]={y:d.readFloatLE(k+4),mask:d.readUInt16LE(k+8),cover:d.readUInt8(k+12),len:d.readUInt8(k+13),kind:d.readInt8(k+14)};return out;};
const lawn={surface:'park',positions:quad(-10,-10,10,10,4)},path={surface:'path',positions:quad(0.125,-10,1.5,10,4.02)};
const wall={surface:'path',positions:[0,0,0,5,0,0,5,3,0]};
const a=lawnSods([lawn,path,wall]),s=read(a.data);
const trees=[];for(let i=0;i<12;i++)trees.push({x:-6+(i%3),z:-6+Math.floor(i/3)});
const w=read(lawnSods([lawn],trees).data);
let order=true,last=-1e9;for(let k=0;k<a.data.length;k+=SOD_BYTES){const v=a.data.readInt16LE(k+2)*100000+a.data.readInt16LE(k);if(v<=last)order=false;last=v;}
console.log(JSON.stringify({count:a.count,full:s['-5:0'],edge:s['0:0'],under:s['1:0']??null,clear:s['3:0'],outside:s['30:0']??null,wood:w['-12:-12'],open:w['18:18'],yard:read(lawnSods([{...lawn,surface:'yard'}]).data)['5:5'],order,none:lawnSods([path]).count}));
""")
    assert row["full"] == {"y": 4, "mask": 0xFFFF, "cover": 255, "len": 52, "kind": 30}
    assert row["edge"]["mask"] == 0x1111, "only the strip west of the path grows"
    assert row["under"] is None and row["outside"] is None and row["clear"]["mask"] == 0xFFFF
    assert (row["wood"]["kind"], row["open"]["kind"], row["yard"]["kind"]) == (90, 30, 0), "a wood's, a park's, a yard's"
    assert row["wood"]["len"] > row["open"]["len"] > row["yard"]["len"] and row["order"] and row["none"] == 0


def test_what_is_buried_under_a_lawn_stops_no_grass():
    """A wharf's old slab lies 15 cm under Fort Mason's park, and kept the grass off the whole of it."""
    row = node("""
import {lawnSods} from './tools/unreal/grass_sods.mjs';
const quad=(y)=>[-2,y,-2,2,y,-2,2,y,2,-2,y,-2,2,y,2,-2,y,2],lawn={surface:'park',positions:quad(4)},at=(y)=>lawnSods([lawn,{surface:'hero:concrete',positions:quad(y)}]).count;
console.log(JSON.stringify({under:at(3.85),level:at(3.98),over:at(4.05)}));
""")
    assert row == {"under": 64, "level": 0, "over": 0}


def test_the_sheet_is_kept_whole_and_saved_once():
    g, saved = setup(), []

    class Library:
        @staticmethod
        def save_loaded_asset(asset, only_if_is_dirty=True):
            saved.append(asset)

    class Sheet(dict):
        get_editor_property = dict.__getitem__
        set_editor_property = dict.__setitem__

    g.unreal = type("Unreal", (), {"EditorAssetLibrary": Library})
    sheet = Sheet(never_stream=False)
    assert g.kept_whole(g.kept_whole(sheet)) is sheet
    assert sheet["never_stream"] is True and len(saved) == 1
