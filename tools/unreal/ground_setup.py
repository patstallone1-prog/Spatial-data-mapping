"""The ground and its paint in Unreal, drawn through runtime virtual textures: no z-fighting.

The page stacks road, sidewalk, patches and paint a few millimetres apart and keeps them apart
with the GPU's depth bias, which glTF cannot carry. The exporter (ground_layers.mjs) writes each
surface's role and depth order into the manifest (``ground_layers``); this makes what Unreal
needs for them, once, under /Game/KerbsideRuntime/Ground, and dresses each city mesh:

* ``RVT_KerbsideGroundRanked`` (the paint: its colour, facing, roughness and how much of it there
  is) and ``RVT_KerbsideGroundHeight`` (the height of the ground it lies on), and one volume of each
  over the city, always loaded;
* ``M_KerbsidePaint6``: paint (and a crossing's pads, set flush in their ramps) writes itself into
  them in the page's depth order, and is never drawn as a mesh of its own;
* ``M_KerbsideGround6``: ground draws its own colour, and over it the paint the textures hold
  wherever it faces up at the height that paint lies at. Kerb faces, a deck over a painted road and
  a walk beside a line keep their own colour.

The textures hold paint alone. Ground does not write into them: it is Nanite, and in UE 5.8 a Nanite
mesh writes nothing into a runtime virtual texture (Nanite::FSceneProxyBase::
DrawStaticElementsInternal is empty). An earlier material took a texel for the road's with the paint
on it, and drew the black of an empty one between a crossing's bars.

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
import re

import skins

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Ground"
RVT_COLOUR = "RVT_KerbsideGroundRanked"
RVT_HEIGHT = "RVT_KerbsideGroundHeight"
# (Each change of what a master draws takes a new name, or a project keeps its older one. 4: the
# photographs' relief, the asphalt's stones, paint peeling in flakes, the crossing pads' domes.
# 5: asphalt, concrete and paint as light as they are. 6: the textures are paint over nothing.)
GROUND_MASTER = "M_KerbsideGround6"
PAINT_MASTER = "M_KerbsidePaint6"
#: How much paint a texel holds, in the colour texture's specular: paint writes 1 by its opacity over
#: what the engine clears an empty texel to (FClearValueBinding::DefaultNormal8Bit; its colour is 0,
#: so what is read is the paint's colour already times its share).
EMPTY = round(128.0 / 255.0, 5)
#: How far over its ground the page floats a paint (cm), so its picture does not fight the road's: a
#: crossing 6, any other 3. It writes the height of the ground it lies on, not its own: at 6 a crossing
#: stood at the very edge of what a ground takes (HEIGHT_MATCH_CM), and tore wherever the road dipped.
FLOAT_DATA = 0        # custom primitive data
FLOAT_CM = 3.0
FLOATS_CM = {"crossing": 6.0, "crossing_edges": 6.0}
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
return Sq * 0.74 * (1.0 - Wear * Groove);
"""
#: The page's near-surface photographs (module 02 NEAR_SURFACE: Poly Haven CC0, docs/textures/near)
#: by the ground kind each surface is: (photo, metres a photograph spans, its mean colour,
#: detail -- the share of its light and dark laid on, relief -- how hard its facing bends the
#: light). The asphalt's grit, the concrete's pores. "tactile": a crossing pad (no photograph:
#: its domes are worked out, PAINT_HLSL).
NEAR_KINDS = {
    "asphalt": ("asphalt", 3.2, (0.471, 0.471, 0.471), 1.0, 0.9),
    "road-paint": ("asphalt", 3.2, (0.471, 0.471, 0.471), 0.3, 0.45),
    "concrete": ("concrete", 2.4, (0.566, 0.532, 0.451), 1.0, 0.6),
    "soil": ("soil", 2.0, (0.308, 0.302, 0.295), 0.9, 0.8),
    "lawn": ("lawn", 2.0, (0.419, 0.413, 0.400), 0.55, 0.5),
    "sand": ("sand", 6.0, (0.444, 0.438, 0.430), 0.8, 0.6),
    "court": ("court", 2.0, (0.281, 0.261, 0.258), 0.7, 0.4),
    "trail": ("trail", 3.0, (0.461, 0.456, 0.447), 0.85, 0.7),
    "tactile": ("concrete", 2.4, (0.566, 0.532, 0.451), 0.25, 0.0),
}
#: What a kind draws finer than its photograph (the masters' ``Finish``): asphalt its stones; on
#: the paint master, a line its flakes, a crossing pad its domes.
FINISH = {"asphalt": 1.0, "road-paint": 1.0, "tactile": 2.0}
#: What the page's colour is times, and what is added, to be as light as the thing is: the page's
#: asphalt gives back 0.2% of the light and its paint 85%, right under its own lamps; under a real
#: sky the road was a black hole beside a white walk. (Street asphalt about 6%, worn paint 65%.)
ALBEDO = {"asphalt": (1.0, (0.050, 0.049, 0.047)), "road-paint": (0.76, (0.0, 0.0, 0.0))}
#: Which kind a surface the exporter names is (first match of a prefix wins; none: no photo).
NEAR_OF = (
    ("tactile", "tactile"), ("crossing", "road-paint"), ("marking", "road-paint"), ("bus_zone", "road-paint"),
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


#: The page's noises (module 02 NEAR_SURFACE.grainPars), as a struct a Custom node can hold.
NOISE_HLSL = r"""
struct FKb {
  float H(float2 p) { float3 q = frac(p.xyx * float3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return frac((q.x + q.y) * q.z); }
  float N(float2 p) { float2 i = floor(p), f = frac(p); f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(H(i), H(i + float2(1, 0)), f.x), lerp(H(i + float2(0, 1)), H(i + float2(1, 1)), f.x), f.y); }
  // The nearest stone: how far, the gap to the next, which.
  float3 Stones(float2 p) {
    float2 i = floor(p), f = frac(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      float2 g = float2(x, y); float h = H(i + g); float d = length(g + float2(h, frac(h * 57.31)) - f);
      if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
    }
    return float3(d1, d2 - d1, id);
  }
} kb;
"""
#: The page's blend (02 kbNsD): the photograph and a second, turned, larger sampling of it, over
#: its mean, laid on by Detail; its relief (NormalOut, in the world); the asphalt's own stones
#: (Finish 1: basalt, grey, pale and red-brown chert in a dark binder, patches leaner and richer,
#: hairline cracks). Drawn into the ground's virtual texture as well as on the ground, so nothing
#: here fades by the distance to the camera: a page of it is kept however the camera moves, and
#: its smaller versions are what is seen far off.
GRAIN_HLSL = NOISE_HLSL + r"""
float3 n = normalize(N) * Side;
NormalOut = n; RoughOut = Rough;
Base = Base * Gain + Lift;
if (Detail <= 0.0) return Base;
float3 f = abs(n.z) > 0.6 ? float3(0, 0, 1) : abs(n.x) > abs(n.y) ? float3(sign(n.x), 0, 0) : float3(0, sign(n.y), 0);
bool level = abs(n.z) > 0.6;
float3 T = level ? float3(1, 0, 0) : float3(f.y, -f.x, 0), B = level ? float3(0, -1, 0) : float3(0, 0, 1);
float2 uv = float2(dot(W, T), -dot(W, B)) / TileCm;
float px = max(max(length(ddx(uv)), length(ddy(uv))) * TileCm * 0.01, 1e-5);
float3 C = Texture2DSample(Photo, PhotoSampler, uv).rgb;
float2 uv2 = float2(0.8 * uv.x + 0.6 * uv.y, -0.6 * uv.x + 0.8 * uv.y) * 0.37 + 0.31;
float3 C2 = Texture2DSample(Photo, PhotoSampler, uv2).rgb;
float3 M = max(Mean, 0.02);
float3 D = lerp(C, C * (C2 / M), 0.35) / M;
float3 Out = Base * lerp(float3(1, 1, 1), clamp(D, 0.0, 2.5), Detail);
float3 r = Texture2DSample(Bump, BumpSampler, uv).rgb * 2.0 - 1.0;
float2 lean = r.rg * Relief;
if (level && Finish > 0.5) {
  float2 p = fmod(abs(W.xy) * 0.01, 64.0);
  float fine = 1.0 - smoothstep(0.004, 0.014, px), mid = 1.0 - smoothstep(0.02, 0.07, px);
  if (fine > 0.0) {
    float3 s = kb.Stones(p * 85.0);
    float3 t = s.z < 0.46 ? float3(0.62, 0.62, 0.62) : s.z < 0.78 ? float3(1, 1, 1) : s.z < 0.91 ? float3(1.42, 1.38, 1.28)
      : s.z < 0.965 ? float3(1.28, 0.98, 0.80) : float3(2.1, 2.1, 2.1);
    t *= 0.9 + 0.2 * kb.H(floor(p * 340.0));
    float body = smoothstep(0.03, 0.13, s.y);
    float3 g = lerp(float3(0.46, 0.46, 0.46), t, body) / 0.8;
    Out = lerp(Out, Out * g, fine * 0.85);
    RoughOut = lerp(RoughOut, RoughOut + (s.z > 0.78 ? -0.12 : 0.04) * body, fine);
  }
  if (mid > 0.0) {
    float speck = step(0.962, kb.H(floor(p * 30.0))) * (1.0 - smoothstep(0.012, 0.04, px));
    float lean2 = (kb.N(p * 7.0) - 0.5) * 0.2 + (kb.N(p * 1.3 + 9.1) - 0.5) * 0.15 + (kb.N(p * 0.31 + 4.7) - 0.5) * 0.1;
    Out *= 1.0 + mid * (speck * 0.5 + lean2);
    float gate = smoothstep(0.56, 0.72, kb.N(p * 0.11 + 3.1));
    float v = kb.N(p * 0.9) + 0.5 * kb.N(p * 2.3 + 11.7) + 0.07 * kb.N(p * 15.0);
    float slope = length(float2(ddx(v), ddy(v))) / px;
    float off = abs(v - 0.78) / max(slope, 0.05);
    float crack = (1.0 - smoothstep(0.0015, 0.003 + px, off)) * min(1.0, 0.006 / (px + 0.002));
    Out *= 1.0 - 0.62 * crack * gate * mid;
  }
}
NormalOut = normalize(T * lean.x + B * lean.y + n * max(r.b, 0.2));
return Out;
"""
#: Paint, into the ground's virtual texture (module 02 NEAR_SURFACE.grainColor "paint", module 09
#: tactileDomes). Finish 1, a painted line: worn by zones, crazed and peeled away in flakes where
#: it is worn, the road seen through; its film smooths the asphalt under it. Finish 2, a crossing
#: pad: six truncated domes a 48 cm tile, each flank facing its own way, dirt round its foot.
#: UV: the pad's own tile. AlphaOut: how much paint is left.
PAINT_HLSL = NOISE_HLSL + r"""
float3 n = normalize(N) * Side; if (n.z < 0.0) n = -n;
NormalOut = n; RoughOut = Rough; AlphaOut = Alpha;
float2 p = fmod(abs(W.xy) * 0.01, 64.0);
float px = max(max(length(ddx(W.xy)), length(ddy(W.xy))) * 0.01, 1e-5);
float2 g1 = W.xy / TileCm;
float3 grit = Texture2DSample(Photo, PhotoSampler, g1).rgb / max(Mean, 0.02);
float3 r = Texture2DSample(Bump, BumpSampler, g1).rgb * 2.0 - 1.0;
Base = Base * Gain + Lift;
if (Finish < 0.5) return Base;
if (Finish < 1.5) {
  float close = 1.0 - smoothstep(0.006, 0.02, px);
  float zone = kb.N(p * 0.31 + 2.3) * 0.55 + kb.N(p * 0.93 + 8.1) * 0.3 + kb.N(p * 2.7 + 1.7) * 0.15;
  float worn = smoothstep(0.38, 0.86, zone);
  float2 q = p * 38.0 + float2(kb.N(p * 11.0), kb.N(p * 11.0 + 5.3)) * 1.6;
  float3 flake = kb.Stones(q), big = kb.Stones(q * 0.32 + 31.0), bit = kb.Stones(q * 3.4 + 13.0);
  float gone = max(step(lerp(0.985, 0.32, worn), flake.z), step(lerp(1.2, 0.55, worn), big.z) * step(0.25, flake.z));
  float craze = (1.0 - smoothstep(0.015, 0.05, flake.y)) * smoothstep(0.15, 0.6, worn) * step(0.5, kb.H(floor(q) + 3.0));
  float left = step(0.8, bit.z) * step(0.18, bit.y);
  AlphaOut = Alpha * (1.0 - gone * (1.0 - left) * close);
  float3 C = Base * lerp(float3(1, 1, 1), clamp(grit, 0.0, 2.0), Detail);
  C *= 1.0 - (0.02 + 0.22 * worn * worn) * (1.0 - close);
  C *= (1.0 - 0.45 * craze * close) * (1.0 - 0.12 * worn * close) * (1.0 - 0.05 * close * kb.N(p * 6.0));
  NormalOut = normalize(float3(r.r * Relief, -r.g * Relief, 0) + n * max(r.b, 0.2));
  RoughOut = saturate(Rough + 0.2 * worn);
  return C;
}
float2 d = UV * 6.0 - 0.375, c = frac(d + 0.5) - 0.5;
float rad = length(c), flank = smoothstep(0.13, 0.26, rad), top = 1.0 - flank;
float show = 1.0 - smoothstep(0.1, 0.42, max(length(ddx(d)), length(ddy(d))));
// Which way the pad's own two ways run on the ground.
float2 wx = ddx(W.xy), wy = ddy(W.xy); float det = wx.x * wy.y - wx.y * wy.x; det = abs(det) < 1e-9 ? 1e-9 : det;
float2 du = float2(ddx(d.x), ddy(d.x)), dv = float2(ddx(d.y), ddy(d.y));
float2 U = float2(wy.y * du.x - wx.y * du.y, wx.x * du.y - wy.x * du.x) / det, V = float2(wy.y * dv.x - wx.y * dv.y, wx.x * dv.y - wy.x * dv.x) / det;
U /= max(length(U), 1e-6); V /= max(length(V), 1e-6);
float2 out2 = rad > 1e-4 ? c / rad * (flank * (1.0 - flank) * 4.0) : float2(0, 0);
NormalOut = normalize(n + float3(U * out2.x + V * out2.y, 0) * 0.95 * show);
float foot = flank * (1.0 - smoothstep(0.26, 0.36, rad)), cell = kb.H(floor(d / 12.0)), dirt = kb.N(p * 9.0) * 0.6 + kb.N(p * 41.0) * 0.4;
// (Federal yellow as a street wears it: the panel scuffed grey, the domes' tops rubbed paler.)
float3 yellow = float3(0.52, 0.315, 0.028) * (0.93 + 0.14 * cell);
float3 C = lerp(yellow, float3(0.20, 0.17, 0.115), saturate(0.10 + 0.34 * smoothstep(0.35, 0.85, dirt) * flank + 0.22 * foot * show));
C = lerp(C, float3(0.62, 0.45, 0.13), 0.35 * top * show * smoothstep(0.3, 0.7, dirt));
RoughOut = 0.72 - 0.16 * top * show;
return C * lerp(float3(1, 1, 1), clamp(grit, 0.0, 2.0), Detail);
"""
#: A picture's alpha as the page cuts it (alphaTest): faint specks a page discards (a crossing's
#: gaps carry the worn paint's flecks at a few percent) are nothing, not a faint white.
CUT_HLSL = "return VA * saturate((PA - 0.4) * 5.0);"
PHOTOS = "/Game/KerbsideRuntime/Ground/Photos"


def ensure_photos() -> dict:
    """The near photographs in Unreal, imported once from docs/textures/near (skins.folders)."""
    root = skins.folders()["near"]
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
#: Laid flush in the ground it is on, as paint is: a crossing pad (ground_layers.mjs FLUSH_ARCHETYPES).
FLUSH_ARCHETYPES = {"ground.tactile"}
#: Texels of the colour RVT, cm (a dome of a crossing pad is 2.3 cm, a road's stone 1.2); the
#: height RVT is coarser.
COLOUR_TEXEL_CM = 0.5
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
// The nearest of five heights round here: a texel of it ({HEIGHT_TEXEL_CM} cm) at a line's edge is half
// empty, and one alone ate the edge off every line and letter.
float off = min(abs(Z - H0), min(min(abs(Z - H1), abs(Z - H2)), min(abs(Z - H3), abs(Z - H4))));
float over = up * (1.0 - saturate((off - {HEIGHT_MATCH_CM}) / {HEIGHT_FADE_CM}));
float paint = saturate((Held - {EMPTY}) / (1.0 - {EMPTY}));
float share = over * paint;
NormalOut = normalize(lerp(OwnNormal, RvtNormal, share));
float rough = OwnRough * (1.0 - share) + over * max(RvtRough - {EMPTY} * (1.0 - paint), 0.0);
return float4(Own * (1.0 - share) + Rvt * over, saturate(rough));
"""

#: Where the four heights beside a point are read: a texel out, or a pixel's width where that is more.
BESIDE_HLSL = f"return max({HEIGHT_TEXEL_CM}, 0.75 * max(length(ddx(W.xy)), length(ddy(W.xy))));"


def enabled() -> bool:
    return os.environ.get("KERBSIDE_GROUND_RVT", "1") != "0"


def ground_blend(own, paint, own_rough, paint_rough, z, heights, nz, opacity):
    """GROUND_HLSL in Python: (colour, roughness) a ground pixel draws under paint of ``opacity``,
    read as the texture holds it (its colour and roughness over an empty texel's)."""
    sat = lambda v: max(0.0, min(1.0, v))  # noqa: E731
    rvt = tuple(c * opacity for c in paint)
    rvt_rough, held = (paint_rough * opacity + EMPTY * (1 - opacity)), opacity + EMPTY * (1 - opacity)
    up = sat((abs(nz) - UP_MIN) / UP_FADE)
    over = up * (1.0 - sat((min(abs(z - h) for h in heights) - HEIGHT_MATCH_CM) / HEIGHT_FADE_CM))
    there = sat((held - EMPTY) / (1.0 - EMPTY))
    share = over * there
    rough = own_rough * (1 - share) + over * max(rvt_rough - EMPTY * (1 - there), 0.0)
    return tuple(o * (1 - share) + r * over for o, r in zip(own, rvt, strict=True)), sat(rough)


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
        if layer == "paint" and (found not in {PAINT_ARCHETYPE, *FLUSH_ARCHETYPES} or blocks(surface)):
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


#: Glass is never Nanite's to draw: with it on, every window in the city was the engine's grey
#: default material, bright white in the sun.
GLASS = re.compile(r"^(window|house_window|canonical_window|glass)(:|\||$)")
#: Nanite foliage: trunks, crowns and shrubs (KERBSIDE_NANITE_FOLIAGE=0 leaves them as imported).
FOLIAGE_ARCHETYPES = {"vegetation.tree", "vegetation.foliage", "vegetation.shrub"}


def nanite_policy(surface: str, layer: str | None, blocking: bool, archetype_id: str) -> bool | None:
    """True / False to set Nanite on / off, or None to leave the surface as imported."""
    if layer == "paint" or archetype_id == PAINT_ARCHETYPE or archetype_id in FLUSH_ARCHETYPES:
        return False
    if GLASS.match(surface):
        return False
    if layer == "ground" or blocking:
        return True
    if archetype_id in FOLIAGE_ARCHETYPES and os.environ.get("KERBSIDE_NANITE_FOLIAGE", "1") != "0":
        return True
    return None


def seen_through(mesh) -> bool:
    """Whether any of a mesh's materials is translucent."""
    slots = (slot.get_editor_property("material_interface") for slot in mesh.get_editor_property("static_materials"))
    return any(m is not None and "TRANSLUCENT" in str(m.get_blend_mode()).upper() for m in slots)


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
    unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
    return texture


def ensure_textures(side_cm: float) -> dict:
    kinds = unreal.RuntimeVirtualTextureMaterialType
    return {"colour": ensure_texture(RVT_COLOUR, kinds.BASE_COLOR_NORMAL_SPECULAR, tile_count_log2(side_cm, COLOUR_TEXEL_CM)),
            "height": ensure_texture(RVT_HEIGHT, kinds.WORLD_HEIGHT, tile_count_log2(side_cm, HEIGHT_TEXEL_CM))}


def _graph(name: str, textures: dict, paint: bool, bump=None):
    """GROUND_MASTER / PAINT_MASTER: the vertex colour (the exporter bakes it, RGBA)
    times the page's picture of the surface (``Picture``, its uvs), as the page draws it."""
    path = f"{FOLDER}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", True)
    _set(mat, "tangent_space_normal", False)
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
    rough = X(unreal.MaterialExpressionScalarParameter, -1400, 20)
    _set(rough, "parameter_name", "Roughness")
    _set(rough, "default_value", PAINT_ROUGHNESS if paint else GROUND_ROUGHNESS)
    # What it is made of (GRAIN_HLSL, PAINT_HLSL), by the kind's parameters.
    ports = {"Base": shade, "Rough": rough, **skins.world_inputs(mat, -1400, -1500)}
    ports.pop("Rel")
    for i, (key, default) in enumerate((("TileCm", 320.0), ("Detail", 0.0), ("Relief", 0.0), ("Finish", 0.0))):
        ports[key] = X(unreal.MaterialExpressionScalarParameter, -1400, -1160 + i * 60)
        _set(ports[key], "parameter_name", key)
        _set(ports[key], "default_value", default)
    for key, value, y in (("Gain", 1.0, -1010), ("Lift", 0.0, -955)):
        ports[key] = X(unreal.MaterialExpressionVectorParameter, -1700, y)
        _set(ports[key], "parameter_name", key)
        _set(ports[key], "default_value", unreal.LinearColor(value, value, value, 1))
    ports["Mean"] = X(unreal.MaterialExpressionVectorParameter, -1400, -900)
    _set(ports["Mean"], "parameter_name", "Mean")
    _set(ports["Mean"], "default_value", unreal.LinearColor(0.19, 0.19, 0.19, 1))
    for key, texture, sampler, y in (("Photo", white, "COLOR", -820), ("Bump", bump, "LINEAR_COLOR", -740)):
        ports[key] = X(unreal.MaterialExpressionTextureObjectParameter, -1400, y)
        _set(ports[key], "parameter_name", key)
        if texture:
            _set(ports[key], "texture", texture)
        _set(ports[key], "sampler_type", getattr(unreal.MaterialSamplerType, f"SAMPLERTYPE_{sampler}"))
    outputs = {"NormalOut": "3", "RoughOut": "1"}
    if paint:
        ports["UV"] = X(unreal.MaterialExpressionTextureCoordinate, -1600, -620)
        ports["Alpha"] = cut
        outputs["AlphaOut"] = "1"
    grain = skins.custom(mat, PAINT_HLSL if paint else GRAIN_HLSL, list(ports), returns="3", outputs=outputs, at=(-950, -560),
                         description="Kerbside paint and pads" if paint else "Kerbside near photograph and relief")
    for key, source in ports.items():
        if not mel.connect_material_expressions(source, "", grain, key):
            raise RuntimeError(f"{name}: {key} did not connect")
    shade = grain
    where = X(unreal.MaterialExpressionWorldPosition, -1200, 240)
    z = X(unreal.MaterialExpressionComponentMask, -1000, 240)
    for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
        _set(z, channel, on)
    mel.connect_material_expressions(where, "", z, "")
    if paint:
        # Into the RVTs: its colour, facing, roughness and height, by its opacity.
        out = X(unreal.MaterialExpressionRuntimeVirtualTextureOutput, -400, 400)
        mel.connect_material_expressions(shade, "", out, "BaseColor")
        mel.connect_material_expressions(grain, "RoughOut", out, "Roughness")
        mel.connect_material_expressions(grain, "NormalOut", out, "Normal")
        mel.connect_material_expressions(grain, "AlphaOut", out, "Opacity")
        floats = X(unreal.MaterialExpressionScalarParameter, -1000, 320)
        _set(floats, "parameter_name", "FloatCm")
        _set(floats, "default_value", FLOAT_CM)
        _set(floats, "use_custom_primitive_data", True)
        _set(floats, "primitive_data_index", FLOAT_DATA)
        lies = X(unreal.MaterialExpressionSubtract, -700, 280)
        mel.connect_material_expressions(z, "", lies, "A")
        mel.connect_material_expressions(floats, "", lies, "B")
        mel.connect_material_expressions(lies, "", out, "WorldHeight")
        there = X(unreal.MaterialExpressionConstant, -650, 620)
        _set(there, "r", 1.0)
        if not mel.connect_material_expressions(there, "", out, "Specular"):
            raise RuntimeError(f"{name}: the paint's share did not connect")
    if paint:
        # (Only an editor preview shows these: the paint is never drawn but into the RVTs.)
        mel.connect_material_property(shade, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(grain, "RoughOut", unreal.MaterialProperty.MP_ROUGHNESS)
        mel.connect_material_property(grain, "NormalOut", unreal.MaterialProperty.MP_NORMAL)
    else:
        kinds = unreal.RuntimeVirtualTextureMaterialType
        sample = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, -500)
        _set(sample, "virtual_texture", textures["colour"])
        _set(sample, "material_type", kinds.BASE_COLOR_NORMAL_SPECULAR)
        beside = X(unreal.MaterialExpressionCustom, -1200, 900)
        _set(beside, "code", BESIDE_HLSL)
        _set(beside, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT1)
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", "W")
        _set(beside, "inputs", [ci])
        mel.connect_material_expressions(where, "", beside, "W")
        heights = []
        for i, (dx, dy) in enumerate(((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))):
            height = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, 700 + 220 * i)
            _set(height, "virtual_texture", textures["height"])
            _set(height, "material_type", kinds.WORLD_HEIGHT)
            if i:
                way = X(unreal.MaterialExpressionConstant3Vector, -1500, 700 + 220 * i)
                _set(way, "constant", unreal.LinearColor(dx, dy, 0, 0))
                step = X(unreal.MaterialExpressionMultiply, -1300, 700 + 220 * i)
                mel.connect_material_expressions(way, "", step, "A")
                mel.connect_material_expressions(beside, "", step, "B")
                there = X(unreal.MaterialExpressionAdd, -1100, 700 + 220 * i)
                mel.connect_material_expressions(where, "", there, "A")
                mel.connect_material_expressions(step, "", there, "B")
                if not any(mel.connect_material_expressions(there, "", height, pin)
                           for pin in ("World Position", "WorldPosition", "World Position (Absolute)")):
                    raise RuntimeError(f"{name}: height {i} did not connect")
            heights.append(height)
        normal = X(unreal.MaterialExpressionVertexNormalWS, -1200, 360)
        nz = X(unreal.MaterialExpressionComponentMask, -1000, 360)
        for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
            _set(nz, channel, on)
        mel.connect_material_expressions(normal, "", nz, "")
        custom = X(unreal.MaterialExpressionCustom, -600, -300)
        _set(custom, "code", GROUND_HLSL)
        _set(custom, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
        _set(custom, "description", "Kerbside ground: its own colour, and the paint on it")
        normal_out = unreal.CustomOutput()
        _set(normal_out, "output_name", "NormalOut")
        _set(normal_out, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
        _set(custom, "additional_outputs", [normal_out])
        names = ["Own", "Rvt", "OwnRough", "RvtRough", "Z", "Nz", "Held", "OwnNormal", "RvtNormal", "H0", "H1", "H2", "H3", "H4"]
        inputs = []
        for n in names:
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            inputs.append(ci)
        _set(custom, "inputs", inputs)
        for source, pin, name_ in ((shade, "", "Own"), (sample, "BaseColor", "Rvt"), (grain, "RoughOut", "OwnRough"),
                                   (grain, "NormalOut", "OwnNormal"), (sample, "Normal", "RvtNormal"),
                                   (sample, "Roughness", "RvtRough"), (z, "", "Z"),
                                   (nz, "", "Nz"), (sample, "Specular", "Held"),
                                   *((h, "WorldHeight", f"H{i}") for i, h in enumerate(heights))):
            if not mel.connect_material_expressions(source, pin, custom, name_):
                raise RuntimeError(f"{name}: {name_} did not connect")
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
        mel.connect_material_expressions(grain, "RoughOut", switch_r, "No")
        switch_n = X(unreal.MaterialExpressionVirtualTextureFeatureSwitch, -150, 0)
        mel.connect_material_expressions(custom, "NormalOut", switch_n, "Yes")
        mel.connect_material_expressions(grain, "NormalOut", switch_n, "No")
        mel.connect_material_property(switch_n, "", unreal.MaterialProperty.MP_NORMAL)
        mel.connect_material_property(switch_c, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(switch_r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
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
        # Their relief, the same pictures the walls' photographs have (skins.py).
        reliefs = skins.ensure_pictures([("near", f"{v[0]}-normal.jpg") for v in NEAR_KINDS.values()], flat=True)
        self.bumps = {file[: -len("-normal.jpg")]: texture for (_, file), texture in reliefs.items()}
        self.counts = {"ground_meshes": 0, "paint_meshes": 0, "paint_geometry_meshes": 0,
                       "nanite_on": 0, "nanite_off": 0, "nanite_as_imported": 0}
        if not self.layers:
            return
        validate(self.layers, archetype, blocks)
        corner, size = volume_box(manifest, self.layers)
        self.textures = ensure_textures(size[0])
        self.ground = _graph(GROUND_MASTER, self.textures, paint=False, bump=self.bumps.get("asphalt"))
        self.paint = _graph(PAINT_MASTER, self.textures, paint=True, bump=self.bumps.get("asphalt"))
        self.volumes = place_volumes(actors, self.textures, corner, size) if place else []
        self.box = {"corner_cm": corner, "size_cm": size,
                    "colour_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], COLOUR_TEXEL_CM)), 3),
                    "height_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], HEIGHT_TEXEL_CM)), 3)}

    def nanite(self, mesh, surfaces: list[str], blocking: bool, archetype_ids: list[str]) -> None:
        """Before ConfigureWorldMesh: Nanite on, off or as imported, by what the surface is."""
        decisions = {nanite_policy(s, role(s, self.layers)[0], blocking, a) for s, a in zip(surfaces, archetype_ids, strict=True)}
        decision = False if False in decisions else True if True in decisions else None
        if decision is not False and seen_through(mesh):
            decision = False      # (a sign cut from a picture: Nanite draws nothing see-through)
        if decision is None:
            self.counts["nanite_as_imported"] += 1
            return
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, decision, NANITE_POSITION_PRECISION,
                                                                    preserve_area(archetype_ids), blocking):
            raise RuntimeError(f"Nanite setup failed for {mesh.get_name()}")
        self.counts["nanite_on" if decision else "nanite_off"] += 1

    def dress(self, component, surfaces: list[str], tile: dict) -> str | None:
        """Ground or paint material on one city mesh, and paint's place in the RVTs; returns its
        layer."""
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
        if layer == "paint" and not unreal.KerbsideWorldLibrary.configure_ground_layer(
                component, [self.textures["colour"], self.textures["height"]], False, priority):
            raise RuntimeError(f"RVT setup failed for {component.get_name()}")
        master = self.ground if layer == "ground" else self.paint
        for i, surface in enumerate(surfaces):
            component.set_material(i, self.pictured_material(master, picture_of(component.get_material(i)), near_kind(surface)))
        if layer == "paint":
            component.set_cast_shadow(False)
            component.set_default_custom_primitive_data_float(FLOAT_DATA, FLOATS_CM.get(surfaces[0].split("|")[0], FLOAT_CM))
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
                    _, tile_m, mean, detail, relief = near
                    if near[0] in self.bumps:
                        mel.set_material_instance_texture_parameter_value(mi, "Bump", self.bumps[near[0]])
                        mel.set_material_instance_scalar_parameter_value(mi, "Relief", relief)
                    mel.set_material_instance_scalar_parameter_value(mi, "Finish", FINISH.get(kind, 0.0))
                    gain, lift = ALBEDO.get(kind, (1.0, (0.0, 0.0, 0.0)))
                    mel.set_material_instance_vector_parameter_value(mi, "Gain", unreal.LinearColor(gain, gain, gain, 1))
                    mel.set_material_instance_vector_parameter_value(mi, "Lift", unreal.LinearColor(*lift, 1))
                    mel.set_material_instance_texture_parameter_value(mi, "Photo", photo)
                    mel.set_material_instance_scalar_parameter_value(mi, "TileCm", tile_m * 100.0)
                    mel.set_material_instance_vector_parameter_value(mi, "Mean", unreal.LinearColor(*[c ** 2.2 for c in mean], 1))
                    mel.set_material_instance_scalar_parameter_value(mi, "Detail", detail)
                unreal.EditorAssetLibrary.save_loaded_asset(mi, only_if_is_dirty=False)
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
