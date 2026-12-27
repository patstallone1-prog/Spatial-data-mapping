"""What the city's surfaces are made of, as the page draws it: photographs, relief and depth.

glTF carries a picture and a colour. The page's shader lays more over most of the city (module 02):
the near photograph of a surface's kind (NEAR_SURFACE: painted boards, stucco, brick, metal...)
and, on a building's wall, the relief its cladding is built in (WALL_RELIEF: courses, laps,
shingles; scanned or worked out), both in metres of the world, not the surface's own uvs. Without
them every wall in Unreal was one flat colour. The exporter names each tile material with its skin
(``building__kb1a2b3c4dx``) and writes the skins' numbers in the manifest (``skins``); this turns a
skin into the pictures and parameters of the city's surface material (surfaces_setup.py).

The colour a wall was measured or painted stays the page's: a photograph only adds its light and
dark about its own mean, so its mean over a wall is one.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

try:
    import unreal
except ImportError:  # (the plain parts are tested outside Unreal)
    unreal = None

HERE = Path(__file__).resolve().parent
PICTURES = "/Game/KerbsideRuntime/Surfaces/Photos"
MARK = re.compile(r"^(?P<surface>.*?)__kb(?P<skin>[0-9a-f]{8})x")
NONE, NEAR, RELIEF = 0, 1, 2
#: The metres of relief worth walking the eye into (deeper than a stucco's grain).
WALKED_M = 0.007
#: A wall whose export said nothing of its finish (made before docs/183): matt, clean, whole.
PLAIN = {"rough": 0.0, "vary": 0.0, "wear": 0.0, "grime": 0.0, "bump": 0.0, "bare": (0.3, 0.3, 0.3), "field": 1}
#: The one picture of weather every wall wears (tools/materials/wall_weather.py).
WEATHER = ("walls", "weather.jpg")


def split(slot: str) -> tuple[str, str | None]:
    """A material slot's (surface, skin id): the exporter's name for it, whatever Unreal appended."""
    found = MARK.match(slot)
    return (found["surface"], found["skin"]) if found else (slot, None)


def folders() -> dict[str, Path]:
    """Where the pictures are: this repository's, or beside the script in the packaged plugin."""
    docs = HERE.parents[1] / "docs/textures"
    root = docs if docs.exists() else HERE / "textures"
    return {"near": root / "near", "relief": root / "relief", "walls": root / "walls", "patterns": HERE / "textures"}


def patterns() -> dict:
    path = folders()["patterns"] / "patterns.json"
    return json.loads(path.read_text())["patterns"] if path.exists() else {}


def _photos() -> dict:
    """The scanned walls' numbers (module 02 WALL_RELIEF_SHADER.photos), from their own sources.json."""
    path = folders()["relief"] / "sources.json"
    found = json.loads(path.read_text()) if path.exists() else {}
    return found.get("reliefs", {})


def linear(c: float) -> float:
    """The page's own reading of a mean colour (a power of 2.2)."""
    return max(float(c), 0.0) ** 2.2


def parameters(spec: dict | None, photos: dict | None = None, made: dict | None = None) -> dict | None:
    """A skin's pictures and material parameters:

    colour, relief: (folder, file) of its two pictures; K: repeats a metre along and up, depth in
    metres, kind (NEAR or RELIEF); Mean: its colour picture's mean (linear) and mean height; S:
    how much of its shade, its facing and its hollows are laid on, and the slow unevenness; Fin: how
    rough it is, how unevenly, the share of its paint gone, how much dirt shows; Bare: what is under
    the paint (linear), and in one number whose shapes it goes in (1 render's chips), whether the
    boards stand (2) and whether it is a roof (4), and after the point how far the paint's own bumps show;
    None where the page lays nothing over the surface.
    """
    if not spec:
        return None
    relief, near = spec.get("relief"), spec.get("near")
    if relief:
        pattern = relief["pattern"]
        if relief.get("photo"):
            entry = (_photos() if photos is None else photos).get(pattern)
            source, suffix, mean = "relief", "jpg", [linear(c) for c in (entry or {}).get("mean", [0.5] * 3)]
        else:
            entry = (patterns() if made is None else made).get(pattern)
            source, suffix, mean = "patterns", "png", [0.5] * 3
        if entry:
            tile, finish = entry["tile_m"], {**PLAIN, **(relief.get("finish") or {})}
            return {"colour": (source, f"{pattern}-color.{suffix}"), "relief": (source, f"{pattern}-nh.{suffix}"),
                    "K": (1 / tile[0], 1 / tile[1], entry["depth_m"], RELIEF), "Mean": (*mean, entry["mean_height"]),
                    "S": (relief.get("shade", 1), relief.get("normal", 1), relief.get("ao", 0.4), relief.get("breakup", 1)),
                    "Fin": (finish["rough"], finish["vary"], finish["wear"], finish["grime"]),
                    "Bare": (*finish["bare"], (1 if finish["field"] else 0) + (2 if relief.get("up") else 0) + (4 if relief.get("roof") else 0) + 0.9 * finish["bump"])}
    if near:
        photo = near.get("photo") or near["kind"]
        return {"colour": ("near", f"{photo}-color.jpg"), "relief": ("near", f"{photo}-normal.jpg"),
                "K": (1 / near["tile_m"], 1 / near["tile_m"], 0.0, NEAR), "Mean": (*[linear(c) for c in near["mean"]], 1.0),
                "S": (near.get("detail", 1), near.get("relief", 0.5), 0.0, 0.5), "Fin": (0.0, 0.0, 0.0, 0.0), "Bare": (0.3, 0.3, 0.3, 1)}
    return None


#: The surface as the page's two shaders draw it, in Unreal's world (z up, left-handed, cm).
#: N: the surface's normal, out of the side seen; W: the point; Rel: the same from the camera
#: (fine enough to take a pixel's step of). A wall's picture is laid along its run and up it.
#: Out: the colour, NormalOut (world) and RoughOut.
SKIN_HLSL = r"""
float3 n = normalize(N) * Side;
NormalOut = n; RoughOut = Rough;
if (K.w < 0.5) return Base;
float3 P = W * 0.01, dx = ddx(Rel) * 0.01, dy = ddy(Rel) * 0.01;
float dist = length(Rel) * 0.01;
bool wall = K.w > 1.5;
float flags = floor(Bare.w + 0.001), bump = saturate((Bare.w - flags) / 0.9);
bool roof = flags > 3.5, stands = fmod(flags, 4.0) > 1.5, chips = fmod(flags, 2.0) > 0.5;
if (wall && !roof && abs(n.z) > 0.93) return Base;
float3 f = n;
if (!wall) f = abs(n.z) > 0.6 ? float3(0, 0, sign(n.z)) : abs(n.x) > abs(n.y) ? float3(sign(n.x), 0, 0) : float3(0, sign(n.y), 0);
float run = length(f.xy);
float3 T = run > 1e-3 ? float3(f.y, -f.x, 0) / run : float3(1, 0, 0);
float3 B = cross(T, f);
float2 k = float2(K.x, -K.y);
float2 uv = float2(dot(P, T), dot(P, B)) * k;
float2 gx = float2(dot(dx, T), dot(dx, B)) * k, gy = float2(dot(dy, T), dot(dy, B)) * k;
float3 M = max(Mean.rgb, 0.02), C = Base;
if (!wall) {
  float3 a = Texture2DSampleGrad(Photo, PhotoSampler, uv, gx, gy).rgb;
  float2x2 turn = float2x2(0.8, 0.6, -0.6, 0.8);
  float3 b = Texture2DSampleGrad(Photo, PhotoSampler, mul(turn, uv) * 0.37 + 0.31, mul(turn, gx) * 0.37, mul(turn, gy) * 0.37).rgb;
  float3 d = lerp(a, a * (b / M), 0.35) / M;
  C *= lerp(float3(1, 1, 1), clamp(d, 0.0, 2.5), S.x);
  float3 r = Texture2DSampleGrad(Relief, ReliefSampler, uv, gx, gy).rgb * 2.0 - 1.0;
  NormalOut = normalize(T * r.x * S.y + B * r.y * S.y + n * max(r.z, 0.2));
  RoughOut = saturate(Rough + (0.5 - saturate(dot(d, float3(0.3333, 0.3333, 0.3333)) * 0.5)) * 0.18);
  return C;
}
// The eye's ray walked into the pattern, near enough to see it slant.
float3 V = -normalize(Rel);
float vz = max(dot(V, n), 0.0);
float px = max(length(dx), length(dy));
float walk = Walk * step(0.0069, K.z) * (1.0 - smoothstep(10.0, 18.0, dist)) * (1.0 - smoothstep(K.z * 1.5, K.z * 4.0, px));
[branch] if (walk > 0.01) {
  float2 dir = -float2(dot(V, T), dot(V, B)) / max(vz, 0.12) * K.z * walk * k;
  float steps = floor(lerp(14.0, 6.0, vz)), layer = 1.0 / steps, d0 = 0.0, d1 = 0.0;
  float2 at = uv;
  float h1 = 1.0 - Texture2DSampleGrad(Relief, ReliefSampler, at, gx, gy).b, h0 = h1;
  [loop] for (int i = 0; i < 14; i++) {
    if (float(i) >= steps || d1 >= h1) break;
    d0 = d1; h0 = h1; d1 += layer; at += dir * layer;
    h1 = 1.0 - Texture2DSampleGrad(Relief, ReliefSampler, at, gx, gy).b;
  }
  float under = h1 - d1, over = h0 - d0;
  uv += dir * (over - under > 1e-5 ? d0 + (d1 - d0) * saturate(over / (over - under)) : d1);
}
float3 r = Texture2DSampleGrad(Relief, ReliefSampler, uv, gx, gy).rgb;
float3 shade = clamp(Texture2DSampleGrad(Photo, PhotoSampler, uv, gx, gy).rgb / M, 0.0, 2.5);
C *= lerp(float3(1, 1, 1), shade, S.x);
C *= lerp(1.0, (0.62 + 0.38 * r.b) / (0.62 + 0.38 * Mean.w), S.z);
// A painted wall is never one value: a few per cent, over metres.
float2 m = uv / k;
float slow = sin(m.x * 1.7 + sin(m.y * 1.1) * 1.9) * sin(m.y * 2.3 + sin(m.x * 0.7) * 1.3);
C *= 1.0 + slow * 0.03 * S.w;
float2 lean = (r.rg * 2.0 - 1.0) * S.y;
NormalOut = normalize(T * lean.x + B * lean.y + n * sqrt(max(1.0 - dot(lean, lean), 0.04)));
// Hollows are rougher than the faces the weather has smoothed.
RoughOut = saturate(Rough + (Mean.w - r.b) * 0.22);
if (Fin.x < 0.01) return C;
// The weather, as the page's own shader has it (module 02, docs/183): one picture for every wall. Red is
// the order wood loses its paint in, green render's; blue is dirt.
const float WX = 1.0 / 2.2;
float2 wu = float2(m.x, m.y) * WX, wx = gx / k * WX, wy = gy / k * WX;
if (stands) { wu = wu.yx; wx = wx.yx; wy = wy.yx; }
float3 a4 = Texture2DSampleGrad(Weather, WeatherSampler, wu, wx, wy).rgb;
float2 mx = gx / k, my = gy / k;
float dirt = Texture2DSampleGrad(Weather, WeatherSampler, m * float2(0.17, 0.11) + 0.37, mx * 0.17, my * 0.17).b;
float rain = Texture2DSampleGrad(Weather, WeatherSampler, m * float2(0.83, 0.045) + 0.71, mx * float2(0.83, 0.045), my * float2(0.83, 0.045)).b;
// (The paint's own bumps, 4 and 11 mm, near: a roller's nap.)
bump *= (1.0 - smoothstep(8.0, 17.0, dist)) * (1.0 - smoothstep(0.0015, 0.005, px));
#define KB_HASH(p) frac(sin(dot(fmod(p, 256.0), float2(127.1, 311.7))) * 43758.5453)
#define KB_NOISE(i, f) lerp(lerp(KB_HASH(i), KB_HASH(i + float2(1, 0)), f.x), lerp(KB_HASH(i + float2(0, 1)), KB_HASH(i + float2(1, 1)), f.x), f.y)
[branch] if (bump > 0.01) {
  float3 h = 0.0;
  [unroll] for (int b = 0; b < 3; b++) {
    float2 step = float2(b == 1, b == 2), p1 = m * 240.0 + step * 0.5, p2 = m * 90.0 + step * 0.4;
    float2 i1 = floor(p1), f1 = frac(p1), i2 = floor(p2), f2 = frac(p2);
    f1 = f1 * f1 * (3.0 - 2.0 * f1); f2 = f2 * f2 * (3.0 - 2.0 * f2);
    h[b] = KB_NOISE(i1, f1) * 0.55 + KB_NOISE(i2, f2) * 0.45;
  }
  C *= 1.0 + (h.x - 0.5) * 0.1 * bump;
  lean -= (h.yz - h.x) * 0.55 * bump;
  NormalOut = normalize(T * lean.x + B * lean.y + n * sqrt(max(1.0 - dot(lean, lean), 0.04)));
}
// Which places are worst: metres across, most of a wall none at all; the south and west sides more.
float2 z4 = m / 4.0 + 5.0, z1 = m / 1.5;
float4 zi = floor(float4(z4, z1)), zf = frac(float4(z4, z1)); zf = zf * zf * (3.0 - 2.0 * zf);
float zone = smoothstep(0.45, 0.95, KB_NOISE(zi.xy, zf.xy) * 0.7 + KB_NOISE(zi.zw, zf.zw) * 0.3);
#undef KB_NOISE
#undef KB_HASH
float side = 0.7 + 0.6 * saturate(dot(n.xy, float2(-0.6, 0.8)));
// (A channel keeps its paint: it is the faces and their edges that go.)
float lost = Fin.z * side * (0.12 + 3.4 * zone * zone) * smoothstep(0.35, 0.7, r.b);
float order = chips ? a4.g : a4.r, soft = 0.012 + min(0.2, px * 4.0);
float gone = lost > 0.0005 ? smoothstep(1.0 - lost - soft, 1.0 - lost + soft, order) : 0.0;
float rim = lost > 0.0 ? smoothstep(1.0 - lost * 2.6 - 0.02, 1.0 - lost, order) * (1.0 - gone) * smoothstep(0.0, 0.01, lost) : 0.0;
C *= 1.0 - 0.3 * rim;
C = lerp(C, Bare.rgb * (0.72 + 0.56 * a4.b), gone);
float grime = Fin.w * (0.75 * smoothstep(0.35, 1.0, dirt) + 0.6 * smoothstep(0.62, 1.0, rain) + 0.7 * (1.0 - smoothstep(0.1, 0.55, r.b)));
C *= lerp(float3(1, 1, 1), float3(0.62, 0.58, 0.51), clamp(grime, 0.0, 0.5));
RoughOut = clamp(Fin.x + Fin.y * (a4.b - 0.5) + 0.5 * grime + 0.42 * gone + 0.12 * rim, 0.06, 1.0);
return C;
"""


# ---- in the editor ------------------------------------------------------------------------


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def asset_name(file: str) -> str:
    return "T_" + re.sub(r"[^A-Za-z0-9]+", "_", Path(file).stem)


def ensure_pictures(wanted: list[tuple[str, str]], flat: bool) -> dict:
    """Each (folder, file) as a texture, imported once; ``flat``: facing and height, not colour
    (kept linear, in the format that keeps its three channels apart)."""
    where, out, todo = folders(), {}, []
    for folder, file in sorted(set(wanted)):
        source = where[folder] / file
        if not _load(f"{PICTURES}/{asset_name(file)}"):
            if not source.exists():
                unreal.log_warning(f"Kerbside skins: {source} is missing; its surfaces keep their plain colour")
                continue
            task = unreal.AssetImportTask()
            for key, value in (("filename", str(source)), ("destination_path", PICTURES), ("destination_name", asset_name(file)),
                               ("automated", True), ("replace_existing", True), ("save", True)):
                task.set_editor_property(key, value)
            todo.append(task)
    if todo:
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(todo)
    for folder, file in sorted(set(wanted)):
        texture = _load(f"{PICTURES}/{asset_name(file)}")
        if not texture:
            continue
        srgb, kind = not flat, unreal.TextureCompressionSettings.TC_BC7 if flat else unreal.TextureCompressionSettings.TC_DEFAULT
        if texture.get_editor_property("srgb") != srgb or texture.get_editor_property("compression_settings") != kind:
            texture.set_editor_property("compression_settings", kind)
            texture.set_editor_property("srgb", srgb)
            unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
        out[(folder, file)] = texture
    return out


def custom(material, code: str, inputs: list[str], *, returns: str, outputs: dict[str, str] | None = None, at=(-600, 0), description=""):
    """A Custom node: ``inputs`` by name, ``outputs`` {name: type} beside its return value."""
    kinds = {n: getattr(unreal.CustomMaterialOutputType, f"CMOT_FLOAT{n}") for n in (1, 2, 3, 4)}
    node = unreal.MaterialEditingLibrary.create_material_expression(material, unreal.MaterialExpressionCustom, *at)
    node.set_editor_property("code", code)
    node.set_editor_property("output_type", kinds[int(returns)])
    node.set_editor_property("description", description)
    ports = []
    for name in inputs:
        port = unreal.CustomInput()
        port.set_editor_property("input_name", name)
        ports.append(port)
    node.set_editor_property("inputs", ports)
    extra = []
    for name, kind in (outputs or {}).items():
        port = unreal.CustomOutput()
        port.set_editor_property("output_name", name)
        port.set_editor_property("output_type", kinds[int(kind)])
        extra.append(port)
    if extra:
        node.set_editor_property("additional_outputs", extra)
    return node


def world_inputs(material, x: int, y: int) -> dict:
    """The expressions every world-laid shader reads: W, Rel, N, Side."""
    make = unreal.MaterialEditingLibrary.create_material_expression
    where = make(material, unreal.MaterialExpressionWorldPosition, x, y)
    rel = make(material, unreal.MaterialExpressionWorldPosition, x, y + 80)
    rel.set_editor_property("world_position_shader_offset", unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE)
    return {"W": where, "Rel": rel, "N": make(material, unreal.MaterialExpressionVertexNormalWS, x, y + 160),
            "Side": make(material, unreal.MaterialExpressionTwoSidedSign, x, y + 240)}
