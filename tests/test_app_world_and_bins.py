"""The downloaded world (docs/world.html + tools/unreal/pack_world.mjs) and the bins as they look."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
UNREAL = ROOT / "tools/unreal"
HAVE_THREE = (UNREAL / "node_modules/three").exists()
HAVE_PACK = (UNREAL / "node_modules/@gltf-transform/core").exists()


def node(script: str, cwd: Path = UNREAL) -> dict:
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=cwd, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout.strip().splitlines()[-1])


# ---- bins ------------------------------------------------------------------------------------

@pytest.mark.skipif(NODE is None or not HAVE_THREE, reason="node and tools/unreal/node_modules/three are needed")
def test_cart_and_can_parts_are_cart_shaped_and_face_out():
    out = node("""
import * as THREE from "three";
import { cartParts, litterCanParts, CART_RINGS } from "../../docs/city/bin-models.mjs";
const p = cartParts(THREE), c = litterCanParts(THREE), box = (g) => { g.computeBoundingBox(); const b = g.boundingBox; return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]; };
let out = 0, n = 0; const pos = p.body.getAttribute("position"), nor = p.body.getAttribute("normal");
for (let i = 0; i < pos.count; i++) { if (Math.abs(nor.getY(i)) > 0.5) continue; out += pos.getX(i) * nor.getX(i) > -1e-6 ? 1 : 0; n++; }
console.log(JSON.stringify({ body: box(p.body), lid: box(p.lid), wheel: box(p.wheel), label: box(p.label), can: box(c.body), outward: out / n,
  backs: CART_RINGS.map((q) => +(q.z + q.d / 2).toFixed(3)), widths: CART_RINGS.map((q) => q.w) }));
""")
    assert out["outward"] > 0.95                                   # the body's sides face out
    assert all(b == pytest.approx(0.5) for b in out["backs"])      # the back kept upright
    assert out["widths"][0] < out["widths"][2] < out["widths"][3]  # tapering down to the wheels
    assert out["body"][4] == pytest.approx(0.945) and out["wheel"][4] == pytest.approx(0.105, abs=0.005)
    assert out["label"][2] < out["body"][2] + 0.1                  # the label is on the front
    assert out["can"][4] == pytest.approx(1.0) and out["can"][3] < 0.31


def test_refuse_round_draws_the_modelled_carts_with_labels():
    source = (ROOT / "docs/city/refuse-run.mjs").read_text()
    assert 'import { cartParts, labelCanvas, BIN_COLOURS, STREAM_LABEL } from "./bin-models.mjs";' in source
    assert "const cartGeo = cartParts(THREE);" in source and "new THREE.BoxGeometry(1.1, 0.045, 1.14)" not in source
    assert 'm.userData.surface = "furniture:wheeled_bin"' in source
    put = source.split("function putCart")[1].split("\n  }\n")[0]
    assert "LABEL[stream].setMatrixAt(labelN[stream], M2)" in put and "sz.h * 0.945" in put


def test_litter_cans_are_only_where_mapped():
    spec = importlib.util.spec_from_file_location("build_litter_cans", ROOT / "scripts/build_litter_cans.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    feats = [
        {"key": "way:1", "fields": {"point": [-122.43, 37.80], "tags": {"amenity": "waste_basket"}}},
        {"key": "way:2", "fields": {"point": [-122.44, 37.80], "tags": {"amenity": "recycling"}}},
        {"key": "way:3", "fields": {"point": [-122.45, 37.80], "tags": {"amenity": "recycling", "recycling_type": "centre"}}},
        {"key": "way:4", "fields": {"point": [-122.46, 37.80], "tags": {"amenity": "bench"}}},
        {"key": "way:1", "fields": {"point": [-122.43, 37.80], "tags": {"amenity": "waste_basket"}}},
    ]
    assert [(c["id"], c["kind"]) for c in mod.cans(feats)] == [("way:1", "litter"), ("way:2", "recycling")]
    data = json.loads((ROOT / "docs/litter-cans.json").read_text())
    assert data["schema"] == "kerbside.litter_cans/1" and len(data["cans"]) > 300
    page = (ROOT / "src/smc/renderer/page/module/21-the-electrical-network-poles-towers.js").read_text()
    assert 'fetch(asset("litter-cans.json")' in page and "await addLitterCans(" in page
    draw = (ROOT / "src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js").read_text().split("async function addLitterCans")[1].split("\n}\n")[0]
    assert "furnitureMisplaced(row.anchor.x, row.anchor.z)" in draw and 'surface = "furniture:litter_bin"' in draw
    catalogue = json.loads((ROOT / "docs/object-catalogue.json").read_text())["surfaces"]["exact"]
    assert catalogue["furniture:litter_bin"] == "furniture.litter_bin" and catalogue["furniture:wheeled_bin"] == "furniture.wheeled_bin"


# ---- the downloaded world --------------------------------------------------------------------

def test_world_page_reads_the_packed_export_and_keeps_it_on_the_device():
    page = (ROOT / "docs/world.html").read_text()
    assert '"three": "./vendor/three-0.160.0/three.module.min.js"' in page
    assert "loader.setMeshoptDecoder(MeshoptDecoder)" in page
    assert 'params.get("base") || "store/world/marina/"' in page
    assert "caches.open(CACHE)" in page and "cache.put(url, r)" in page
    # The ground in the export's order with the page's depth bias, covered ground left out.
    assert "manifest.ground_order?.[surface]" in page and "o.material.alphaTest = 0.5" in page
    # Lamps from the tiles' extras, lit at night.
    assert "for (const l of e.lamps || [])" in page and "l.intensity = n ? 18 * night : 0" in page
    for vendored in ("loaders/GLTFLoader.js", "libs/meshopt_decoder.module.js", "utils/BufferGeometryUtils.js"):
        assert (ROOT / "docs/vendor/three-0.160.0/examples/jsm" / vendored).is_file(), vendored


@pytest.mark.skipif(NODE is None or not HAVE_THREE or not HAVE_PACK, reason="node, three and @gltf-transform are needed")
def test_packing_keeps_every_triangle(tmp_path):
    out = node(f"""
import * as THREE from "three";
import {{ GLTFExporter }} from "three/examples/jsm/exporters/GLTFExporter.js";
import {{ writeFileSync, mkdirSync }} from "node:fs";
import {{ packWorld }} from "./pack_world.mjs";
globalThis.FileReader ||= class {{ readAsArrayBuffer(b) {{ b.arrayBuffer().then((a) => {{ this.result = a; this.onloadend?.(); }}); }} readAsDataURL(b) {{ b.arrayBuffer().then((a) => {{ this.result = "data:application/octet-stream;base64," + Buffer.from(a).toString("base64"); this.onloadend?.(); }}); }} }};
const dir = "{tmp_path}/export"; mkdirSync(dir + "/tiles", {{ recursive: true }});
const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 2, 10, 4, 1, 4), new THREE.MeshStandardMaterial());
mesh.position.set(120, 1, 80); scene.add(mesh);
const glb = await new GLTFExporter().parseAsync(scene, {{ binary: true }});
writeFileSync(dir + "/tiles/tile_0_0.glb", Buffer.from(glb));
writeFileSync(dir + "/manifest.json", JSON.stringify({{ tile_m: 250, frame: {{}}, ground_layers: {{ surfaces: {{ road: {{ layer: "ground", priority: 2 }}, bench: {{ layer: null }} }} }},
  tiles: [{{ file: "tiles/tile_0_0.glb", ix: 0, iz: 0, x0: 0, z0: 0, x1: 250, z1: 250, bytes: glb.byteLength, spawn_gltf_m: [1, 2, 3] }}] }}));
const m = await packWorld(dir, "{tmp_path}/packed", {{ log: () => {{}} }});
console.log(JSON.stringify({{ tris: m.tiles[0].triangles, order: m.ground_order, spawn: m.spawn_gltf_m, schema: m.schema }}));
""")
    assert out["tris"] == 96 and out["order"] == {"road": {"layer": "ground", "priority": 2}}
    assert out["spawn"] == [1, 2, 3] and out["schema"] == "kerbside.downloaded_world/1"


def test_a_world_is_published_under_its_own_version_with_a_fresh_pointer(tmp_path):
    import importlib.util
    spec = importlib.util.spec_from_file_location("upload_world", ROOT / "tools/unreal/upload_world.py")
    up = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(up)
    (tmp_path / "tiles").mkdir()
    (tmp_path / "tiles/tile_0_0.glb").write_bytes(b"glb")
    (tmp_path / "notes.txt").write_text("not served")
    (tmp_path / "manifest.json").write_text(json.dumps({"title": "T", "tiles": [{"file": "tiles/tile_0_0.glb"}], "bytes": 3}))
    version, files, pointer = up.plan(tmp_path, "marina")
    keys = {k for k, *_ in files}
    assert keys == {f"world/marina/{version}/manifest.json", f"world/marina/{version}/tiles/tile_0_0.glb"}
    assert all(cache == up.IMMUTABLE for *_, cache in files) and up.FRESH == "no-cache"
    assert pointer["base"] == f"{version}/" and pointer["tiles"] == 1
    page = (ROOT / "docs/world.html").read_text()
    assert 'new URL("latest.json", ROOT_URL)' in page and "pointer.base" in page
