"""The ground and its paint in Unreal, drawn through runtime virtual textures: no z-fighting.

The page stacks road, sidewalk, patches and paint a few millimetres apart and keeps them apart
with the GPU's depth bias, which glTF cannot carry. The exporter (ground_layers.mjs) writes each
surface's role and depth order into the manifest (``ground_layers``); this makes what Unreal
needs for them, once, under /Game/KerbsideRuntime/Ground, and dresses each city mesh:

* ``RVT_KerbsideGround`` (colour and roughness) and ``RVT_KerbsideGroundHeight`` (height), and
  one volume of each over the city, always loaded;
* ``M_KerbsideGround``: ground writes its own colour and height into them, then draws the
  composited RVT texel wherever it faces up, sits at the height the RVT holds, and is not
  stacked (vertex alpha 1). Kerb faces, places under a freeway and anything a few centimetres
  off the RVT's height draw their own colour. Two ground meshes within a few centimetres of each
  other show the very same texel, so any fight between them cannot be seen;
* ``M_KerbsidePaint``: paint writes its colour, opacity and height into the RVTs in the page's
  depth order and is not a surface of its own in the main pass. Writing its height keeps a
  line that runs under a kerb from showing on the kerb's top.

Paint that is stacked or does not face up arrives as ``<surface>:geometry`` and is drawn as the
mesh it always was. Nothing here moves a vertex or a collider.

Nanite (nanite_policy): on for ground and solid surfaces, with a fine fixed position step and a
full fallback; off for paint and paint geometry, whose thin layers Nanite's simplification
pushes asphalt through. Foliage, glass and other surfaces are left as imported.

Run from setup_world.py. KERBSIDE_GROUND_RVT=0 imports without it (as before).
"""

from __future__ import annotations

import math
import os
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Ground"
RVT_COLOUR = "RVT_KerbsideGround"
RVT_HEIGHT = "RVT_KerbsideGroundHeight"
# (2: the tile's picture multiplied in -- the asset names changed so a project's older masters,
# vertex colour alone, are not reused.)
GROUND_MASTER = "M_KerbsideGround3"
PAINT_MASTER = "M_KerbsidePaint3"
#: The texture parameter the masters read the page's picture from (the pavement's slabs, the
#: road's asphalt, a crossing's bars), white when the surface has none.
PICTURE_PARAMETER = "Picture"
#: A sidewalk's squares as the page's shader cuts them (module 02 NEAR_SURFACE.scoredColor, its
#: walkSquares numbers): each square's own shade, grey or buff, near its neighbours'; a tooled
#: joint round each, a few millimetres of wander and wear. The exporter writes where a point is in
#: the squares' grid into the uvs, u past SQUARES_FLAG (export_tiles.mjs squaresUv); any other
#: ground keeps its colour.
SQUARES_FLAG = 2048
SQUARES_HLSL = r"""
if (UV.x < 2000.0) return Tint;
const float M = 0.9144;
float2 G = float2(UV.x - 2048.0, UV.y);
float2 Id = floor(G), Fr = G - Id;
float2 Jn = floor(G + 0.5);
float Jhx = frac(sin(Jn.x * 78.233) * 43758.5453), Jhy = frac(sin(Jn.y * 39.425) * 43758.5453);
float2 Wob = float2(0.0025 * sin(G.y * M * 5.1 + Jhx * 6.283) + 0.0012 * sin(G.y * M * 23.0 + Jhx * 17.0),
                    0.0025 * sin(G.x * M * 4.7 + Jhy * 6.283) + 0.0012 * sin(G.x * M * 19.0 + Jhy * 13.0));
float2 D = max(min(Fr, 1.0 - Fr) * M + Wob, float2(0.0, 0.0));
float H1 = frac(sin(dot(Id, float2(127.1, 311.7))) * 43758.5453);
float H2 = frac(sin(dot(Id, float2(269.5, 183.3))) * 43758.5453);
float H3 = frac(sin(dot(Id, float2(419.2, 371.9))) * 43758.5453);
float H4 = frac(sin(dot(Id, float2(91.7, 57.3))) * 43758.5453);
float H5 = frac(sin(dot(Id, float2(331.3, 23.9))) * 43758.5453);
float2 K = Id / 3.2, Ki = floor(K), Kf = K - Ki;
Kf = Kf * Kf * (3.0 - 2.0 * Kf);
float N00 = frac(sin(dot(Ki, float2(12.99, 78.23))) * 43758.5453);
float N10 = frac(sin(dot(Ki + float2(1.0, 0.0), float2(12.99, 78.23))) * 43758.5453);
float N01 = frac(sin(dot(Ki + float2(0.0, 1.0), float2(12.99, 78.23))) * 43758.5453);
float N11 = frac(sin(dot(Ki + float2(1.0, 1.0), float2(12.99, 78.23))) * 43758.5453);
float Kin = lerp(lerp(N00, N10, Kf.x), lerp(N01, N11, Kf.x), Kf.y);
float T = lerp((H1 + H2 + H3) / 3.0, Kin, 0.55);
float Buff = step(0.73, lerp(H4, Kin, 0.33));
float L = lerp(lerp(0.6, 0.73, T), lerp(0.72, 0.82, T), Buff);
float3 Tn = lerp(float3(1.035, 1.0, 0.94), float3(1.07, 1.0, 0.86), Buff);
float Warm = (H5 - 0.5) * 0.06;
Tn *= float3(1.0 + Warm, 1.0, 1.0 - Warm);
float3 Sq = pow(saturate(L * Tn), 2.2);
float2 PxG = max(fwidth(G) * M, float2(1e-5, 1e-5));
float2 HalfG = max(float2(0.0055, 0.0055), PxG * 0.75);
float2 GrG = saturate((HalfG - D) / PxG + 0.5) * (1.0 - smoothstep(M / 10.0, M / 4.0, PxG));
float Groove = max(GrG.x, GrG.y);
float Wear = 0.48 + 0.14 * (D.x <= D.y ? Jhx : Jhy);
return Sq * (1.0 - Wear * Groove);
"""
#: The page's near-surface photographs (module 02 NEAR_SURFACE: Poly Haven CC0, docs/textures/near)
#: by the ground kind each surface is: (photo, metres a photograph spans, its mean colour,
#: detail -- the share of its light and dark laid on). The asphalt's grit, the concrete's pores.
NEAR_KINDS = {
    "asphalt": ("asphalt", 3.2, (0.471, 0.471, 0.471), 1.0),
    "road-paint": ("asphalt", 3.2, (0.471, 0.471, 0.471), 0.3),
    "concrete": ("concrete", 2.4, (0.566, 0.532, 0.451), 1.0),
    "soil": ("soil", 2.0, (0.308, 0.302, 0.295), 0.9),
    "lawn": ("lawn", 2.0, (0.419, 0.413, 0.400), 0.55),
    "sand": ("sand", 6.0, (0.444, 0.438, 0.430), 0.8),
    "court": ("court", 2.0, (0.281, 0.261, 0.258), 0.7),
    "trail": ("trail", 3.0, (0.461, 0.456, 0.447), 0.85),
}
#: Which kind a surface the exporter names is (first match of a prefix wins; none: no photo).
NEAR_OF = (
    ("crossing", "road-paint"), ("marking", "road-paint"), ("bus_zone", "road-paint"),
    ("road", "asphalt"), ("parking_lot", "asphalt"), ("inferred:asphalt", "asphalt"), ("service_yard", "asphalt"),
    ("driveway", "concrete"), ("walk", "concrete"), ("front_walk", "concrete"), ("kerb", "concrete"),
    ("curb", "concrete"), ("inferred:paving", "concrete"), ("waterworks:gutter", "concrete"), ("median", "concrete"),
    ("island", "concrete"), ("plaza", "concrete"), ("tree_pit", "soil"), ("inferred:grass", "lawn"),
    ("lawn", "lawn"), ("terrain", "lawn"), ("park", "lawn"), ("pebbles", "trail"), ("trail", "trail"),
    ("court", "court"), ("sand", "sand"), ("beach", "sand"),
)


def near_kind(surface: str) -> str | None:
    name = surface.split("|")[0]
    for prefix, kind in NEAR_OF:
        if name.startswith(prefix):
            return kind
    return None


#: The page's blend (02 kbNsD): the photograph and a second, turned, larger sampling of it, over
#: its mean, laid on by Detail; fading out far off, where the photograph would only repeat.
GRAIN_HLSL = r"""
if (Detail <= 0.0) return Base;
float2 uv = W.xy / TileCm;
float3 C = Texture2DSample(Photo, PhotoSampler, uv).rgb;
float2 uv2 = float2(0.8 * uv.x + 0.6 * uv.y, -0.6 * uv.x + 0.8 * uv.y) * 0.37 + 0.31;
float3 C2 = Texture2DSample(Photo, PhotoSampler, uv2).rgb;
float3 M = max(Mean, 0.02);
float3 D = lerp(C, C * (C2 / M), 0.35) / M;
float F = 1.0 - smoothstep(6000.0, 12000.0, distance(W, Cam));
return lerp(Base, Base * lerp(float3(1.0, 1.0, 1.0), clamp(D, 0.0, 2.5), Detail), F);
"""
#: A picture's alpha as the page cuts it (alphaTest): faint specks a page discards (a crossing's
#: gaps carry the worn paint's flecks at a few percent) are nothing, not a faint white.
CUT_HLSL = "return VA * saturate((PA - 0.4) * 5.0);"
PHOTOS = "/Game/KerbsideRuntime/Ground/Photos"


def ensure_photos() -> dict:
    """The near photographs in Unreal, imported once from docs/textures/near."""
    root = Path(__file__).resolve().parents[2] / "docs/textures/near"
    out, todo = {}, []
    for photo in sorted({v[0] for v in NEAR_KINDS.values()}):
        path = f"{PHOTOS}/{photo}-color"
        if not unreal.EditorAssetLibrary.does_asset_exist(path) and (root / f"{photo}-color.jpg").exists():
            task = unreal.AssetImportTask()
            task.filename = str(root / f"{photo}-color.jpg")
            task.destination_path = PHOTOS
            task.automated = True
            task.replace_existing = True
            task.save = True
            todo.append(task)
    if todo:
        _tools().import_asset_tasks(todo)
    for photo in sorted({v[0] for v in NEAR_KINDS.values()}):
        tex = _load(f"{PHOTOS}/{photo}-color")
        if tex:
            out[photo] = tex
    return out


#: Where Interchange's glTF materials keep a base colour picture.
BASE_COLOUR_NAMES = ("basecolortexture", "basecolor", "diffuse", "albedo", "picture")
CONTRACT = "rvt-v1"
GEOMETRY_SUFFIX = ":geometry"
#: Archetypes the exporter may call ground (ground_layers.mjs GROUND_ARCHETYPES) and paint.
GROUND_ARCHETYPES = {
    "ground.road", "ground.sidewalk", "ground.kerb", "ground.curb_ramp", "ground.terrain",
    "ground.tree_pit", "ground.lawn", "ground.court", "ground.trail", "ground.forest_floor",
    "ground.sand", "ground.gutter", "ground.deck",
}
PAINT_ARCHETYPE = "ground.paint"
#: Texels of the colour RVT, cm; the height RVT is coarser.
COLOUR_TEXEL_CM = 1.2
HEIGHT_TEXEL_CM = 5.0
TILE_PX = 256
#: Ground shows the RVT where its height is within MATCH cm of the RVT's, fading over FADE cm:
#: above the few millimetres between stacked layers, below a kerb's 10-18 cm.
HEIGHT_MATCH_CM = 6.0
HEIGHT_FADE_CM = 3.0
#: Faces up enough to take paint (|normal z|), fading over UP_FADE.
UP_MIN = 0.85
UP_FADE = 0.10
GROUND_ROUGHNESS = 0.88
PAINT_ROUGHNESS = 0.6
#: Nanite position step 2^-5 cm (0.3 mm): a fixed step, not Nanite's automatic one for a 250 m mesh.
NANITE_POSITION_PRECISION = 5

#: The ground material's choice, per pixel: its own colour or the RVT's. Mirrored by
#: ground_blend() below, which the tests check.
GROUND_HLSL = f"""
float up = saturate((abs(Nz) - {UP_MIN}) / {UP_FADE});
float match = 1.0 - saturate((abs(Z - RvtHeight) - {HEIGHT_MATCH_CM}) / {HEIGHT_FADE_CM});
float use = up * match * step(0.5, Writes);
return float4(lerp(Own, Rvt, use), lerp(OwnRough, RvtRough, use));
"""


def enabled() -> bool:
    return os.environ.get("KERBSIDE_GROUND_RVT", "1") != "0"


def ground_blend(own, rvt, own_rough, rvt_rough, z, rvt_height, nz, writes):
    """GROUND_HLSL in Python: (colour, roughness) a ground pixel draws."""
    sat = lambda v: max(0.0, min(1.0, v))  # noqa: E731
    up = sat((abs(nz) - UP_MIN) / UP_FADE)
    match = 1.0 - sat((abs(z - rvt_height) - HEIGHT_MATCH_CM) / HEIGHT_FADE_CM)
    use = up * match * (1.0 if writes >= 0.5 else 0.0)
    return tuple(o + (r - o) * use for o, r in zip(own, rvt, strict=True)), own_rough + (rvt_rough - own_rough) * use


def layers(manifest: dict) -> dict | None:
    """The export's ground layers, or None for an export made before them (imported as before)."""
    found = manifest.get("ground_layers")
    if not found:
        return None
    if found.get("contract") != CONTRACT:
        raise ValueError(f"Ground layer contract {found.get('contract')!r} is not {CONTRACT!r}; re-export")
    return found


def role(surface: str, ground: dict | None) -> tuple[str | None, int]:
    """("ground" | "paint" | None, RVT sort priority) for one tile surface."""
    if not ground:
        return None, 0
    entry = ground["surfaces"].get(surface) or ground["surfaces"].get(surface.split("|")[0]) or {}
    return entry.get("layer"), int(entry.get("priority") or 0)


def validate(ground: dict, archetype, blocks) -> None:
    """The exporter's roles agree with the catalogue the importer reads: ground is catalogued
    ground, paint is catalogued paint and never solid. Stops the import otherwise."""
    for surface, entry in ground["surfaces"].items():
        layer = entry.get("layer")
        if not layer:
            continue
        found = archetype(surface)["id"]
        if layer == "ground" and found not in GROUND_ARCHETYPES:
            raise ValueError(f"{surface!r} exported as ground but catalogued {found!r}")
        if layer == "paint" and (found != PAINT_ARCHETYPE or blocks(surface)):
            raise ValueError(f"{surface!r} exported as paint but catalogued {found!r}")
        if layer == "paint" and surface.endswith(GEOMETRY_SUFFIX):
            raise ValueError(f"{surface!r}: paint kept as geometry cannot go into the RVT")
        if not 0 <= int(entry.get("priority") or 0) <= 127:
            raise ValueError(f"{surface!r}: RVT priority out of range")


def volume_box(manifest: dict, ground: dict) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """(corner, size) in Unreal cm of a square volume over every tile and the ground's heights.

    Tiles are in glTF metres (x east, z south, y up); the probe-calibrated import places glTF
    (x, y, z) at world (x, z, y) * 100, as the spawn and the grass are placed. Square, so a
    texel is square; two metres of headroom above and below the ground.
    """
    tiles = manifest["tiles"]
    x0, x1 = min(t["x0"] for t in tiles) * 100, max(t["x1"] for t in tiles) * 100
    y0, y1 = min(t["z0"] for t in tiles) * 100, max(t["z1"] for t in tiles) * 100
    low, high = ground.get("height_m") or (-50.0, 400.0)
    side = max(x1 - x0, y1 - y0)
    z0, z1 = (low - 2) * 100, (high + 2) * 100
    return (x0, y0, z0), (side, side, max(z1 - z0, 100.0))


def tile_count_log2(side_cm: float, texel_cm: float, low: int = 6, high: int = 12) -> int:
    """The RVT's size in tiles (log2) for texels no larger than texel_cm over side_cm."""
    tiles = side_cm / texel_cm / TILE_PX
    return max(low, min(high, math.ceil(math.log2(max(tiles, 1)))))


#: Nanite foliage: trunks, crowns and shrubs (KERBSIDE_NANITE_FOLIAGE=0 leaves them as imported).
FOLIAGE_ARCHETYPES = {"vegetation.tree", "vegetation.foliage", "vegetation.shrub"}


def nanite_policy(surface: str, layer: str | None, blocking: bool, archetype_id: str) -> bool | None:
    """True / False to set Nanite on / off, or None to leave the surface as imported."""
    if layer == "paint" or archetype_id == PAINT_ARCHETYPE:
        return False
    if layer == "ground" or blocking:
        return True
    if archetype_id in FOLIAGE_ARCHETYPES and os.environ.get("KERBSIDE_NANITE_FOLIAGE", "1") != "0":
        return True
    return None


def preserve_area(archetype_ids: list[str]) -> bool:
    """Leaf cards keep their area as Nanite simplifies them, so a crown stays full far away."""
    return any(a in {"vegetation.foliage", "vegetation.shrub"} for a in archetype_ids)


# ---- in the editor ------------------------------------------------------------------------


def _tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _set(obj, name: str, value) -> None:
    try:
        obj.set_editor_property(name, value)
    except Exception as error:     # noqa: BLE001 -- say which property this engine lacks
        raise RuntimeError(f"{type(obj).__name__}.{name} could not be set ({error}); "
                           "import with KERBSIDE_GROUND_RVT=0 and report the engine version") from error


def ensure_texture(name: str, material_type, tile_count: int):
    path = f"{FOLDER}/{name}"
    texture = _load(path)
    if texture is None:
        factory_class = getattr(unreal, "RuntimeVirtualTextureFactory", None)
        texture = _tools().create_asset(name, FOLDER, unreal.RuntimeVirtualTexture,
                                        factory_class() if factory_class else None)
        if texture is None:
            raise RuntimeError(f"Could not create {path}")
    _set(texture, "material_type", material_type)
    _set(texture, "tile_size", 2)                 # 2^(2+6) = 256 px
    _set(texture, "tile_border_size", 2)
    _set(texture, "tile_count", tile_count)
    unreal.EditorAssetLibrary.save_loaded_asset(texture)
    return texture


def ensure_textures(side_cm: float) -> dict:
    kinds = unreal.RuntimeVirtualTextureMaterialType
    return {"colour": ensure_texture(RVT_COLOUR, kinds.BASE_COLOR_NORMAL_ROUGHNESS, tile_count_log2(side_cm, COLOUR_TEXEL_CM)),
            "height": ensure_texture(RVT_HEIGHT, kinds.WORLD_HEIGHT, tile_count_log2(side_cm, HEIGHT_TEXEL_CM))}


def _graph(name: str, textures: dict, paint: bool):
    """M_KerbsideGround3 / M_KerbsidePaint3: the vertex colour (the exporter bakes it, RGBA)
    times the page's picture of the surface (``Picture``, its uvs), as the page draws it."""
    path = f"{FOLDER}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", True)
    _set(mat, "used_with_nanite", True)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    vertex = X(unreal.MaterialExpressionVertexColor, -1600, -200)
    picture = X(unreal.MaterialExpressionTextureSampleParameter2D, -1600, -420)
    _set(picture, "parameter_name", PICTURE_PARAMETER)
    white = _load("/Engine/EngineResources/WhiteSquareTexture")
    if white:
        _set(picture, "texture", white)
    _set(picture, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    tint = X(unreal.MaterialExpressionMultiply, -1350, -300)
    mel.connect_material_expressions(vertex, "", tint, "A")
    mel.connect_material_expressions(picture, "RGB", tint, "B")
    # Its alpha: the vertex's (ground writes where it is not stacked) times the picture's (a
    # crossing's bars, a painted line's broken edge).
    # A sidewalk's squares (SQUARES_HLSL); paint has none.
    shade = tint
    if not paint:
        coords = X(unreal.MaterialExpressionTextureCoordinate, -1600, -620)
        shade = X(unreal.MaterialExpressionCustom, -1150, -520)
        _set(shade, "code", SQUARES_HLSL)
        _set(shade, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
        _set(shade, "description", "Kerbside sidewalk squares")
        ports = []
        for n in ("UV", "Tint"):
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            ports.append(ci)
        _set(shade, "inputs", ports)
        mel.connect_material_expressions(coords, "", shade, "UV")
        mel.connect_material_expressions(tint, "", shade, "Tint")
    # The page's photograph laid over it, near (GRAIN_HLSL), by the kind's parameters.
    grain = X(unreal.MaterialExpressionCustom, -950, -560)
    _set(grain, "code", GRAIN_HLSL)
    _set(grain, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    _set(grain, "description", "Kerbside near photograph")
    ports = []
    for n in ("Base", "W", "Cam", "TileCm", "Mean", "Detail", "Photo"):
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", n)
        ports.append(ci)
    _set(grain, "inputs", ports)
    world = X(unreal.MaterialExpressionWorldPosition, -1400, -760)
    cam = X(unreal.MaterialExpressionCameraPositionWS, -1400, -700)
    tile_cm = X(unreal.MaterialExpressionScalarParameter, -1400, -640)
    _set(tile_cm, "parameter_name", "TileCm")
    _set(tile_cm, "default_value", 320.0)
    mean = X(unreal.MaterialExpressionVectorParameter, -1400, -580)
    _set(mean, "parameter_name", "Mean")
    _set(mean, "default_value", unreal.LinearColor(0.19, 0.19, 0.19, 1))
    detail = X(unreal.MaterialExpressionScalarParameter, -1400, -520)
    _set(detail, "parameter_name", "Detail")
    _set(detail, "default_value", 0.0)
    photo = X(unreal.MaterialExpressionTextureObjectParameter, -1400, -460)
    _set(photo, "parameter_name", "Photo")
    if white:
        _set(photo, "texture", white)
    mel.connect_material_expressions(shade, "", grain, "Base")
    mel.connect_material_expressions(world, "", grain, "W")
    mel.connect_material_expressions(cam, "", grain, "Cam")
    mel.connect_material_expressions(tile_cm, "", grain, "TileCm")
    mel.connect_material_expressions(mean, "", grain, "Mean")
    mel.connect_material_expressions(detail, "", grain, "Detail")
    mel.connect_material_expressions(photo, "", grain, "Photo")
    shade = grain
    cut = X(unreal.MaterialExpressionCustom, -1350, -120)
    _set(cut, "code", CUT_HLSL)
    _set(cut, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    ports = []
    for n in ("VA", "PA"):
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", n)
        ports.append(ci)
    _set(cut, "inputs", ports)
    mel.connect_material_expressions(vertex, "A", cut, "VA")
    mel.connect_material_expressions(picture, "A", cut, "PA")
    rough = X(unreal.MaterialExpressionScalarParameter, -1200, 0)
    _set(rough, "parameter_name", "Roughness")
    _set(rough, "default_value", PAINT_ROUGHNESS if paint else GROUND_ROUGHNESS)
    up = X(unreal.MaterialExpressionConstant3Vector, -1200, 120)
    _set(up, "constant", unreal.LinearColor(0, 0, 1, 0))
    where = X(unreal.MaterialExpressionWorldPosition, -1200, 240)
    z = X(unreal.MaterialExpressionComponentMask, -1000, 240)
    for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
        _set(z, channel, on)
    mel.connect_material_expressions(where, "", z, "")
    # Into the RVTs: colour, roughness, height, and (paint) its opacity; ground's alpha is 1
    # where it writes and 0 where it is stacked.
    out = X(unreal.MaterialExpressionRuntimeVirtualTextureOutput, -400, 400)
    mel.connect_material_expressions(shade, "", out, "BaseColor")
    mel.connect_material_expressions(rough, "", out, "Roughness")
    mel.connect_material_expressions(up, "", out, "Normal")
    mel.connect_material_expressions(z, "", out, "WorldHeight")
    mel.connect_material_expressions(cut, "", out, "Opacity")
    if paint:
        # Seen only where no RVT volume draws the paint (Exclusive): as the mesh it was.
        mel.connect_material_property(shade, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    else:
        kinds = unreal.RuntimeVirtualTextureMaterialType
        sample = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, -500)
        _set(sample, "virtual_texture", textures["colour"])
        _set(sample, "material_type", kinds.BASE_COLOR_NORMAL_ROUGHNESS)
        height = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, -260)
        _set(height, "virtual_texture", textures["height"])
        _set(height, "material_type", kinds.WORLD_HEIGHT)
        normal = X(unreal.MaterialExpressionVertexNormalWS, -1200, 360)
        nz = X(unreal.MaterialExpressionComponentMask, -1000, 360)
        for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
            _set(nz, channel, on)
        mel.connect_material_expressions(normal, "", nz, "")
        custom = X(unreal.MaterialExpressionCustom, -600, -300)
        _set(custom, "code", GROUND_HLSL)
        _set(custom, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
        _set(custom, "description", "Kerbside ground: own colour or the ground RVT")
        names = ["Own", "Rvt", "OwnRough", "RvtRough", "Z", "RvtHeight", "Nz", "Writes"]
        inputs = []
        for n in names:
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            inputs.append(ci)
        _set(custom, "inputs", inputs)
        for source, pin, name_ in ((shade, "", "Own"), (sample, "BaseColor", "Rvt"), (rough, "", "OwnRough"),
                                   (sample, "Roughness", "RvtRough"), (z, "", "Z"), (height, "WorldHeight", "RvtHeight"),
                                   (nz, "", "Nz"), (cut, "", "Writes")):
            mel.connect_material_expressions(source, pin, custom, name_)
        rgb = X(unreal.MaterialExpressionComponentMask, -350, -320)
        for channel, on in (("r", True), ("g", True), ("b", True), ("a", False)):
            _set(rgb, channel, on)
        alpha = X(unreal.MaterialExpressionComponentMask, -350, -200)
        for channel, on in (("r", False), ("g", False), ("b", False), ("a", True)):
            _set(alpha, channel, on)
        mel.connect_material_expressions(custom, "", rgb, "")
        mel.connect_material_expressions(custom, "", alpha, "")
        # Without virtual texturing (a scalability level, a platform): the ground's own colour.
        switch_c = X(unreal.MaterialExpressionVirtualTextureFeatureSwitch, -150, -320)
        mel.connect_material_expressions(rgb, "", switch_c, "Yes")
        mel.connect_material_expressions(shade, "", switch_c, "No")
        switch_r = X(unreal.MaterialExpressionVirtualTextureFeatureSwitch, -150, -160)
        mel.connect_material_expressions(alpha, "", switch_r, "Yes")
        mel.connect_material_expressions(rough, "", switch_r, "No")
        mel.connect_material_property(switch_c, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(switch_r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def base_colour_parameter(names: list[str]) -> str | None:
    """Which of a glTF material's texture parameters is its base colour picture."""
    for want in BASE_COLOUR_NAMES:
        for name in names:
            if want in name.lower().replace("_", "").replace(" ", ""):
                return name
    return None


def picture_of(material):
    """The page's picture on the material Interchange made for a surface (its base colour), or
    None (a surface the page paints by colour alone)."""
    if material is None or not isinstance(material, unreal.MaterialInstance):
        return None
    try:
        values = list(material.get_editor_property("texture_parameter_values"))
    except Exception:  # (not an instance with parameters)
        return None
    named = {str(v.get_editor_property("parameter_info").get_editor_property("name")): v.get_editor_property("parameter_value")
             for v in values}
    which = base_colour_parameter(list(named))
    return named.get(which) if which else None


def place_volumes(actors, textures: dict, corner, size) -> list:
    """One RVT volume per texture over the whole city, always loaded (not World Partition
    streamed): the RVT is one texture, and an unloaded volume would blank it everywhere."""
    placed = []
    for key, texture in textures.items():
        volume = actors.spawn_actor_from_class(unreal.RuntimeVirtualTextureVolume, unreal.Vector(*corner))
        if volume is None:
            raise RuntimeError("Could not place a runtime virtual texture volume")
        volume.set_actor_label(f"Kerbside — ground RVT volume ({key})")
        volume.set_folder_path("Kerbside/Ground")
        volume.set_actor_scale3d(unreal.Vector(*size))
        component = volume.get_component_by_class(unreal.RuntimeVirtualTextureComponent)
        _set(component, "virtual_texture", texture)
        try:
            volume.set_editor_property("is_spatially_loaded", False)
        except Exception:  # noqa: BLE001 -- not a World Partition map: always loaded anyway
            pass
        placed.append(volume)
    return placed


class Ground:
    """What setup_world.py needs per mesh, made once per import."""

    def __init__(self, manifest: dict, actors, archetype, blocks, place: bool = True):
        """``place``: put the RVT volumes in the map (False for a batch adding tiles to a map
        that already has them: setup_world's KERBSIDE_IMPORT_PHASE=tiles)."""
        self.layers = layers(manifest) if enabled() else None
        self.pictured: dict = {}
        self.photos = ensure_photos()
        self.counts = {"ground_meshes": 0, "ground_non_writer_meshes": 0, "paint_meshes": 0, "paint_geometry_meshes": 0,
                       "nanite_on": 0, "nanite_off": 0, "nanite_as_imported": 0}
        if not self.layers:
            return
        validate(self.layers, archetype, blocks)
        corner, size = volume_box(manifest, self.layers)
        self.textures = ensure_textures(size[0])
        self.ground = _graph(GROUND_MASTER, self.textures, paint=False)
        self.paint = _graph(PAINT_MASTER, self.textures, paint=True)
        self.volumes = place_volumes(actors, self.textures, corner, size) if place else []
        self.box = {"corner_cm": corner, "size_cm": size,
                    "colour_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], COLOUR_TEXEL_CM)), 3),
                    "height_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], HEIGHT_TEXEL_CM)), 3)}

    def nanite(self, mesh, surfaces: list[str], blocking: bool, archetype_ids: list[str]) -> None:
        """Before ConfigureWorldMesh: Nanite on, off or as imported, by what the surface is."""
        decisions = {nanite_policy(s, role(s, self.layers)[0], blocking, a) for s, a in zip(surfaces, archetype_ids, strict=True)}
        decision = False if False in decisions else True if True in decisions else None
        if decision is None:
            self.counts["nanite_as_imported"] += 1
            return
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, decision, NANITE_POSITION_PRECISION,
                                                                    preserve_area(archetype_ids)):
            raise RuntimeError(f"Nanite setup failed for {mesh.get_name()}")
        self.counts["nanite_on" if decision else "nanite_off"] += 1

    def dress(self, component, surfaces: list[str], tile: dict) -> str | None:
        """Ground or paint material and RVT settings on one city mesh; returns its layer.

        Ground the exporter found mostly covered in this tile (a tunnel: ``rvt_non_writers``)
        takes the ground material but writes nothing into the RVT, so its colour and height
        never land under the street above it.
        """
        if not self.layers:
            return None
        found = {role(s, self.layers) for s in surfaces}
        if len(found) != 1:
            raise RuntimeError(f"Mixed ground layers in one mesh: {surfaces}")
        layer, priority = found.pop()
        if any(s.endswith(GEOMETRY_SUFFIX) for s in surfaces):
            self.counts["paint_geometry_meshes"] += 1
        if layer is None:
            return None
        writes = not (layer == "ground" and set(surfaces) & set(tile.get("rvt_non_writers") or []))
        textures = [self.textures["colour"], self.textures["height"]]
        if writes and not unreal.KerbsideWorldLibrary.configure_ground_layer(component, textures, layer == "ground", priority):
            raise RuntimeError(f"RVT setup failed for {component.get_name()}")
        if not writes:
            self.counts["ground_non_writer_meshes"] += 1
        master = self.ground if layer == "ground" else self.paint
        for i, surface in enumerate(surfaces):
            component.set_material(i, self.pictured_material(master, picture_of(component.get_material(i)), near_kind(surface)))
        if layer == "paint":
            component.set_cast_shadow(False)
        self.counts[f"{layer}_meshes"] += 1
        return layer

    def pictured_material(self, master, picture, kind: str | None = None):
        """The master with the surface's picture and the page's photograph for its kind (one
        instance a master, picture and kind, shared by every tile); the master itself where the
        surface has neither."""
        near = NEAR_KINDS.get(kind) if kind else None
        photo = self.photos.get(near[0]) if near else None
        if picture is None and photo is None:
            return master
        key = (master.get_name(), picture.get_path_name() if picture else "", kind if photo else "")
        if key not in self.pictured:
            tag = (picture.get_name() if picture else "plain") + (f"_{kind}" if photo else "")
            name = f"MI_{master.get_name()}_{tag}".replace("-", "_")[:120]
            path = f"{FOLDER}/Pictured/{name}"
            mi = _load(path)
            if not mi:
                mel = unreal.MaterialEditingLibrary
                mi = _tools().create_asset(name, f"{FOLDER}/Pictured", unreal.MaterialInstanceConstant,
                                           unreal.MaterialInstanceConstantFactoryNew())
                mel.set_material_instance_parent(mi, master)
                if picture:
                    mel.set_material_instance_texture_parameter_value(mi, PICTURE_PARAMETER, picture)
                if photo:
                    _, tile_m, mean, detail = near
                    mel.set_material_instance_texture_parameter_value(mi, "Photo", photo)
                    mel.set_material_instance_scalar_parameter_value(mi, "TileCm", tile_m * 100.0)
                    mel.set_material_instance_vector_parameter_value(mi, "Mean", unreal.LinearColor(*[c ** 2.2 for c in mean], 1))
                    mel.set_material_instance_scalar_parameter_value(mi, "Detail", detail)
                unreal.EditorAssetLibrary.save_loaded_asset(mi)
            self.pictured[key] = mi
            self.counts["pictured_materials"] = len(self.pictured)
        return self.pictured[key]

    def report(self) -> dict:
        if not self.layers:
            return {"enabled": False, "reason": "KERBSIDE_GROUND_RVT=0" if not enabled() else "export has no ground_layers"}
        return {"enabled": True, "contract": CONTRACT, "volume": self.box, **self.counts,
                "stacked_ground_triangles": self.layers.get("stacked_ground_triangles", 0),
                "paint_rvt_triangles": self.layers.get("paint_rvt_triangles", 0),
                "paint_geometry_triangles": self.layers.get("paint_geometry_triangles", 0)}
