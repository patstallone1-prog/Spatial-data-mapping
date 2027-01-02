"""Every city surface that is not ground in the page's colours: its vertex colour times its picture.

The page colours most of the city per vertex -- a house's stucco, trim and paint, a fence's
boards, a sign's face -- and lays a picture over it (a canvas the page draws, a Poly Haven
photograph). The exporter keeps both (export_tiles.mjs: COLOR_0, the material's picture named
``kx_<hash>``). Interchange's glTF materials keep only the picture and the base colour factor:
the vertex colour, which carries most of the city's colour, was lost, and the houses came in
white. Here every such slot takes an instance of ``M_KerbsideSkin`` (or
``M_KerbsideSkinCut`` where the page cuts the picture's alpha):

    base colour = vertex colour x Picture x Tint;   roughness, metallic as the page set them

and over that, what the surface is made of (skins.py): the photograph of its kind and its relief,
laid in metres of the world -- a brick wall's courses, painted boards, a pole's scuffed steel.

Ground and paint (ground_setup), windows and rooms (interiors_setup) and foliage
(foliage_setup) keep their own materials: only a slot still holding the tile's own Interchange
material is changed. One instance a look, shared by every tile.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import struct

import overhead_wire
import skins

try:
    import unreal
except ImportError:  # (tests import the plain parts)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Surfaces"
# (Skin: with the photographs and relief -- names of their own, so a project's older masters are
# not reused.)
SOLID = "M_KerbsideSkin3"
CUT = "M_KerbsideSkinCut3"
#: A sign's face: cut out like the page's (alphaTest 0.5) and one-sided, as the page draws it, so
#: its back is the sign's back, not its words mirrored.
#: White sheeting gives back about seven tenths of the light: at all of it the sun washed the words
#: off a sign, and its thin letters are read a mip sharper than the ground's.
SIGN = "M_KerbsideSignFace3"
SIGN_WHITE, SIGN_MIP_BIAS = 0.7, -1.0
SIGN_SURFACES = ("furniture:sign", "furniture_sign", "storefront_sign", "furniture:road_legend", "furniture_road_legend",
                 "furniture:shelter_ad", "furniture_shelter_ad")
#: What a shopfront's sign is made of besides its words: awning cloth, canopies, boxes, a blade's body. The page draws
#: them from both sides (storefront-renderer.mjs), whichever way a front's outline runs; one-sided they were not there at all.
BOARD = "M_KerbsideSignBoard"
BOARD_SURFACES = ("storefront_sign",)
#: Chain link: its wires worked out from where they lie on the sheet, as the page's shader does. How much of a pixel they
#: cover is the wire's own share of it, worked out exactly (each family of wires is a comb; the pixel takes a slice of it),
#: and the sheet is drawn that much over what is behind it. It was cut out, wires widened to a pixel and thinned again by a
#: grain that changed every frame: standing still the frames' average was a fine net; walking, each frame's grain lay on
#: another part of the picture and the fence smeared into a pane of frosted glass (the owner, 2026-12-30, docs/202).
#: It writes where it stands and how it moves (output_translucent_velocity) wherever a wire covers a third of a pixel, so
#: the anti-aliasing carries the wires along with you; further off the net is a thin even veil with nothing in it to smear.
WIRE = "M_KerbsideWire"
WIRE_SURFACE = re.compile(r"^(fence[:_](chainlink(?![:_ ]*(post|rail))|court)|park[:_]garden_fence(?![:_ ]*post))")
#: The sheet's uv runs once over WIRE_REPEAT diamonds (export_tiles.mjs wireUv); a wire is 4.8 mm of 50.
WIRE_REPEAT, WIRE_SPACING_CM, WIRE_HALF, WIRE_CLIP = 8, 5.0, 0.048, 0.33
WIRE_HLSL = f"""
float2 Q = float2(UV.x + UV.y, UV.x - UV.y) * {WIRE_REPEAT}.0;
float2 DX = ddx(Q), DY = ddy(Q), Wide = clamp(sqrt(DX * DX + DY * DY), 1e-4, 64.0);
float Face = max(abs(dot(normalize(Nrm), normalize(Eye - W))), 0.15);
float2 Off = abs(frac(Q) - 0.5);
float Knot = (1.0 - smoothstep(0.0, 0.16, Off.x)) * (1.0 - smoothstep(0.0, 0.16, Off.y)) * saturate(1.0 - 4.0 * max(Wide.x, Wide.y));
float Half = min({WIRE_HALF} / Face, 0.276) * (1.0 + 1.2 * Knot);
float2 A = Q - 0.5 * Wide, B = Q + 0.5 * Wide;
float2 Upto = floor(B) * 2.0 * Half + clamp(frac(B) - (0.5 - Half), 0.0, 2.0 * Half), From = floor(A) * 2.0 * Half + clamp(frac(A) - (0.5 - Half), 0.0, 2.0 * Half);
float2 Share = saturate((Upto - From) / Wide);
return 1.0 - (1.0 - Share.x) * (1.0 - Share.y);
"""
#: Which shader the material was made from, kept on it: an older one is made again in place, and the fences keep it.
WIRE_TAG, WIRE_MADE = "KerbsideWire", hashlib.sha256((WIRE_HLSL + f"translucent {WIRE_CLIP}").encode()).hexdigest()[:12]
#: Advertising lit from behind, or by its own floodlights, after dark (module 19 nightLitFace): how
#: much of its own picture it gives as light. A kiosk's or a billboard's body has no picture, and is not.
LIT_FACES = {"furniture:shelter_ad": 0.6, "furniture:ad_column": 0.6, "furniture:ad_panel": 0.6, "furniture:billboard": 0.45}
#: Surfaces with materials of their own elsewhere, by the first word of their name: leaves and
#: bark (foliage_setup), the water. (Any name with "tree" or "water" in it was once left alone,
#: and "street" has one: every street lamp, tree grate and drain cover came in white.)
KEEP = re.compile(r"^(foliage|tree|grass|water)(:|$)")
TINT_NAMES = ("basecolorfactor", "basecolor", "diffusecolor")
ROUGH_NAMES = ("roughnessfactor", "roughness")
METAL_NAMES = ("metallicfactor", "metallic")


def kept(surface: str) -> bool:
    """A surface another setup dresses."""
    return bool(KEEP.match(surface.split("|")[0].lower()))


#: Surfaces the export cuts out by their picture (glTF alphaMode MASK), by name (``learn``).
#: Unreal cannot be asked: with Substrate on, Interchange brings a cut-out in as translucent, the
#: same as glass (InterchangeglTFPipeline.cpp), and every sign was taken for a window -- pale, its
#: back's words showing through its front.
CUT_OUT: set[str] = set()


def cut_out_names(source) -> set[str]:
    """The surfaces of one .glb that are cut out by their pictures."""
    with open(source, "rb") as f:
        size = struct.unpack("<12xI4x", f.read(20))[0]
        document = json.loads(f.read(size))
    return {m["name"].split("|")[0] for m in document.get("materials", []) if m.get("alphaMode") == "MASK"}


def learn(source) -> None:
    CUT_OUT.update(cut_out_names(source))


def see_through(material, surface: str) -> bool:
    """Glass: a slot drawn blended keeps its own material (interiors_setup gives a window its own)."""
    # (By the name before its bar too, as the export's names are read: "fence:chainlink|property" was glass, and the nets along
    # 17 squares' properties were posts and a rail with nothing between. docs/202.)
    if surface in CUT_OUT or surface.split("|")[0] in CUT_OUT or material is None:
        return False
    try:
        return material.get_blend_mode() not in (unreal.BlendMode.BLEND_OPAQUE, unreal.BlendMode.BLEND_MASKED)
    except Exception:  # (an engine without it)
        return False


def own_tile_material(path: str) -> bool:
    """A material Interchange made for a tile (the only kind changed here)."""
    return "/Tiles/" in path and "/Materials/" in path


def pick(names: list[str], wanted: tuple[str, ...]) -> str | None:
    """The first of ``names`` matching ``wanted`` in order (case, spaces and _ ignored).

    Never one that says how a texture is laid: Interchange leaves a factor of 1 out, and with no
    BaseColorFactor there the next name with "basecolor" in it was BaseColorTexture_TilingMethod,
    (1, 1, 0) -- as a tint, yellow. Every white sign was yellow and every green one lime."""
    flat = {n: n.lower().replace("_", "").replace(" ", "") for n in names}
    flat = {n: f for n, f in flat.items() if "texture" not in f}
    for want in wanted:
        for name, f in flat.items():
            if want in f:
                return name
    return None


def look_key(master: str, picture: str | None, tint, rough: float, metal: float, skin: str | None = None) -> str:
    """The name of one look's instance: the same look in any tile shares it."""
    raw = f"{master}|{picture}|{','.join(f'{c:.3f}' for c in tint)}|{rough:.2f}|{metal:.2f}" + (f"|{skin}" if skin else "")
    return f"MI_{master[2:]}_{hashlib.sha1(raw.encode()).hexdigest()[:12]}"


def _tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _set(obj, name, value):
    obj.set_editor_property(name, value)


def lit_face(surface: str) -> float:
    return next((v for k, v in LIT_FACES.items() if surface.replace("_", ":", 1).startswith(k) or surface.startswith(k)), 0.0)


def is_sign(surface: str) -> bool:
    return surface.startswith(SIGN_SURFACES)


def sign_master(surface: str, cut: bool, pictured: bool, lit: float = 0.0) -> str | None:
    """The master a sign's slot wears; None for what is no sign. Words cut out of nothing are one-sided, so they are never
    read mirrored; a shopfront's own pieces are seen from both sides: a picture that fills its piece on BOARD, colour on SOLID."""
    if not is_sign(surface) and not (lit > 0 and pictured):
        return None
    if cut or (lit > 0 and pictured) or not surface.startswith(BOARD_SURFACES):
        return SIGN
    return BOARD if pictured else SOLID


#: The woods of the houses' floors (docs/floor-finish.mjs: oak, walnut, mahogany, beam wood), by the name of the page's
#: picture: a board's width and middling length in metres, how much wood one picture is, and 1 where its grain runs up it.
#: The page cuts the picture into boards in its shader, which no export carries: here every floor was one metre of wood
#: laid again and again (the owner, 2026-12-31). docs/210.
BOARDS = "M_KerbsideBoards"
WOODS = {"kx_7ccaab0b2c8fb1e9": (0.14, 1.4, 1.1, 0.0), "kx_e78b126a04d78c9f": (0.12, 1.2, 1.0, 1.0),
         "kx_0e23a19f904b5c0b": (0.11, 1.1, 1.0, 0.0), "kx_79a57b3e193de611": (0.16, 1.6, 1.2, 0.0),
         # (The new homes' own, docs/230: docs/floor-finish.mjs, named by home-shell.mjs.)
         "homefloor_oak": (0.14, 1.4, 1.1, 0.0), "homefloor_walnut": (0.12, 1.2, 1.0, 1.0), "homefloor_mahogany": (0.11, 1.1, 1.0, 0.0), "homefloor_beamwood": (0.16, 1.6, 1.2, 0.0),
         "homefloor_oakPale": (0.18, 1.9, 1.3, 0.0), "homefloor_oakHoney": (0.13, 1.5, 1.2, 0.0), "homefloor_oakGrey": (0.19, 2.0, 1.3, 0.0), "homefloor_walnutSoft": (0.12, 1.4, 1.2, 0.0)}
#: P: where the point is (cm); Board: a row of WOODS. Boards lie along the streets' grid (GRID_DEG), so they run square to
#: the walls. Each row is shifted and its joints are moved each by its own amount; each board reads its own piece of the
#: picture, turned end for end or over, a little larger or smaller, in its own shade. A joint thinner than a pixel fades.
GRID_DEG = -9.1
BOARDS_HLSL = f"""
struct Boards
{{
    float H(float A, float B)
    {{
        uint h = uint(int(A)) * 1597334677u ^ uint(int(B)) * 3812015801u;
        h = (h ^ (h >> 16)) * 73244475u; h = (h ^ (h >> 15)) * 741103597u; h ^= h >> 13;
        return float(h & 16777215u) / 16777216.0;
    }}
    float Joint(float Row, float I) {{ return I + (H(Row * 8.0 + 1.0, I) - 0.5) * 0.6; }}
}} K;
const float2 Along = float2({math.cos(math.radians(GRID_DEG)):.5f}, {math.sin(math.radians(GRID_DEG)):.5f}), Over = float2(-Along.y, Along.x);
float2 m = P.xy * 0.01, uv = float2(dot(m, Along), dot(m, Over));
float2 dx = ddx(Rel.xy) * 0.01, dy = ddy(Rel.xy) * 0.01;
dx = float2(dot(dx, Along), dot(dx, Over)); dy = float2(dot(dy, Along), dot(dy, Over));
float v = uv.y / Board.x, row = floor(v), len = Board.y * (0.8 + 0.4 * K.H(row * 8.0, 7.0));
float t = uv.x / len + K.H(row * 8.0, 11.0), i = floor(t);
if (t < K.Joint(row, i)) i -= 1.0; else if (t >= K.Joint(row, i + 1.0)) i += 1.0;
float from = K.Joint(row, i), upto = K.Joint(row, i + 1.0);
float2 at = float2((t - from) * len, (v - row) * Board.x), size = float2((upto - from) * len, Board.x);
#define KB(n) K.H(row * 8.0 + n, i)
float2 turn = float2(KB(2.0) < 0.5 ? -1.0 : 1.0, KB(3.0) < 0.5 ? -1.0 : 1.0) / (Board.z * (0.85 + 0.35 * KB(4.0)));
float2 read = at * turn + float2(KB(5.0), KB(6.0)), gx = dx * turn, gy = dy * turn;
if (Board.w > 0.5) {{ read = read.yx; gx = gx.yx; gy = gy.yx; }}
float3 wood = Texture2DSampleGrad(Picture, PictureSampler, read, gx, gy).rgb;
float tone = K.H(row * 8.0 + 7.0, i), warm = K.H(row * 8.0 + 7.0, i + 4096.0);
wood *= (0.84 + 0.30 * tone) * lerp(float3(1.03, 1.0, 0.95), float3(0.98, 1.0, 1.04), warm);
#undef KB
float px = max(max(length(dx), length(dy)), 1e-5), gap = min(min(at.x, size.x - at.x), min(at.y, size.y - at.y));
float joint = saturate((0.0012 - gap) / px + 0.5) * saturate(0.0024 / px);
return wood * (1.0 - 0.55 * joint);
"""
#: How lit a room is by night (0..1) at P (cm): about four rooms in ten, each a warm pool of light
#: some metres across that falls off into the next (the page lights four or five windows in ten, by
#: a hash of where each is: module 02 nightWindows). One text for the rooms and, past where rooms are
#: drawn, for the glass before them (interiors_setup), so a window does not change as you walk up.
LAMPLIT_HLSL = """
struct Lamplit
{
    float Hash(float3 C) { return frac(sin(dot(C, float3(12.9898, 78.233, 37.719))) * 43758.5453); }
    float At(float3 P)
    {
        // (Kept small: the sine of a large number is not the same on every graphics card.)
        float3 Q = float3(P.xy / 460.0, P.z / 330.0), C = floor(Q), F = Q - C;
        C -= floor(C / 289.0) * 289.0;
        F = smoothstep(0.25, 0.75, F);
        float A = lerp(lerp(Hash(C), Hash(C + float3(1, 0, 0)), F.x), lerp(Hash(C + float3(0, 1, 0)), Hash(C + float3(1, 1, 0)), F.x), F.y);
        C.z += 1.0;
        float B = lerp(lerp(Hash(C), Hash(C + float3(1, 0, 0)), F.x), lerp(Hash(C + float3(0, 1, 0)), Hash(C + float3(1, 1, 0)), F.x), F.y);
        return smoothstep(0.50, 0.66, lerp(A, B, F.z));
    }
} L;
"""
#: The colour of a lamp in a room, as light on what is in it.
LAMPLIGHT = "float3(1.0, 0.70, 0.40)"


def night_input(material, x: int, y: int):
    """The city's night, 0 by day .. 1 (lighting_setup's collection)."""
    import lighting_setup
    night = unreal.MaterialEditingLibrary.create_material_expression(material, unreal.MaterialExpressionCollectionParameter, x, y)
    _set(night, "collection", lighting_setup.ensure_collection())
    _set(night, "parameter_name", "Night")
    return night


#: The same masters for the rooms of your own home where it was changed: nothing is drawn inside the boxes its texture holds, two
#: pixels a box, the first round all the rest (its middle and turn; its half sizes and its heights, all from HomeOrigin; UKerbsideHomeEditor::Show writes them).
#: And while it is looked at in the editor (HomeLook: how many sides its rooms have, at what height walls end, 1 for what has walls in it or 2 for the house's shell, and which way one looks): what is in
#: none of its rooms is not drawn, walls end low but for those behind the room in hand, and what is not of that room is plain gray. HomeSides, two pixels a side: its
#: ends; whether it is of the room in hand, whether its wall is whole (1), low (0) or low with stairs beside it (-1), and which way is in (UKerbsideHomeEditor::Dress, IsWhole).
HOME_FOLDER = "/Game/KerbsideRuntime/Home"
HOME_MASTERS = {"M_KerbsideHome4": (SOLID, False, False), "M_KerbsideHomeBoards4": ("M_KerbsideBoards", False, True), "M_KerbsideHomeCut4": (CUT, True, False)}
HOME_HLSL = """
Gray = 0.0;
int n = (int)(Count + 0.5), m = (int)(Look.x + 0.5);
float3 p = P - Origin.xyz;
for (int i = 0; n > 0 && i <= n; i++)
{
    float4 a = Boxes.Load(int3(0, i, 0)), b = Boxes.Load(int3(1, i, 0));
    float2 d = p.xy - a.xy;
    bool inside = p.z > b.z && p.z < b.w && abs(d.x * a.z + d.y * a.w) < b.x && abs(d.y * a.z - d.x * a.w) < b.y;
    if (i == 0 && !inside) break;
    if (i > 0 && inside) return 0.0;
}
if (m < 1) return 1.0;
bool home = false, own = false, mine = false, low = false, whole = false, past = false, ours = false, pastwhole = false, before = false;
// (Where what is so high is seen against the floor: UKerbsideHomeEditor::Slant.)
float2 seen = p.xy + float2(cos(Look.w), sin(Look.w)) * 0.81 * max(0.0, p.z - Look.y + 20.0);
for (int k = 0; k < m; k++)
{
    float4 e = Sides.Load(int3(0, k, 0)), f = Sides.Load(int3(1, k, 0));
    float2 w = e.zw - e.xy, q = p.xy - e.xy;
    float l = max(length(w), 0.01), t = dot(q, w) / l, o = dot(q, f.zw);
    if ((e.y > p.y) != (e.w > p.y) && p.x < w.x * q.y / w.y + e.x) { home = !home; if (f.x > 0.5) own = !own; }
    if (f.x > 0.5 && (e.y > seen.y) != (e.w > seen.y) && seen.x < w.x * (seen.y - e.y) / w.y + e.x) before = !before;
    if (t > -17.0 && t < l + 17.0 && o > -17.0 && o < 20.0)
    {
        past = true;
        if (f.x > 0.5) ours = true;
        if (f.y > 0.5 && t > -9.0 && t < l + 9.0) pastwhole = true;
        if (t > -9.0 && t < l + 9.0 && o > -9.0)
        {
            if (f.x > 0.5) mine = true;
            if (f.y > 0.5) whole = true;
            if (f.y > -0.5 || o < 9.0) low = true;
        }
    }
}
// (Past the outermost rooms there is their outer wall, and then nothing of this home's.)
if (!home)
{
    if (!past || p.z < Look.y - 26.0) return 0.0;
    low = true;
    whole = pastwhole;
    mine = ours;
}
// (The shell is there for the outer walls' inner faces only; and nothing of another room stands before the one in hand.)
else if (Look.z > 1.5 && !low) return 0.0;
if (!own && !mine && before) return 0.0;
if (low && !whole && Look.z > 0.5 && p.z > Look.y) return 0.0;
Gray = own || mine ? 0.0 : 1.0;
return 1.0;
"""


def _there(mat, world, flat):
    """1 where the home's own rooms are drawn, 0 in a box of what was changed."""
    mel = unreal.MaterialEditingLibrary
    boxes = mel.create_material_expression(mat, unreal.MaterialExpressionTextureObjectParameter, -900, 1700)
    _set(boxes, "parameter_name", "HomeBoxes")
    if flat:
        _set(boxes, "texture", flat)
    _set(boxes, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    count = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -900, 1800)
    _set(count, "parameter_name", "HomeCount")
    _set(count, "default_value", 0.0)
    origin = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -900, 1900)
    _set(origin, "parameter_name", "HomeOrigin")
    sides = mel.create_material_expression(mat, unreal.MaterialExpressionTextureObjectParameter, -900, 2000)
    _set(sides, "parameter_name", "HomeSides")
    if flat:
        _set(sides, "texture", flat)
    _set(sides, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    look = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -900, 2100)
    _set(look, "parameter_name", "HomeLook")
    _set(look, "default_value", unreal.LinearColor(0, 0, 0, 0))
    node = skins.custom(mat, HOME_HLSL, ["Boxes", "Count", "Origin", "P", "Sides", "Look"], returns="1", outputs={"Gray": "1"}, at=(-400, 1700), description="Kerbside home: what was changed is left out")
    for key, source, pin in (("Boxes", boxes, ""), ("Count", count, ""), ("Origin", origin, "RGBA"), ("P", world["W"], ""), ("Sides", sides, ""), ("Look", look, "RGBA")):
        if not mel.connect_material_expressions(source, pin, node, key):
            raise RuntimeError(f"home: {key} did not connect")
    return node


def home_masters(flat, weather) -> list[str]:
    for name, (_, cut, boards) in HOME_MASTERS.items():
        _master(name, cut, flat=flat, weather=weather, boards=boards, lifted=True)
    return [*HOME_MASTERS, home_gray()]


#: What is out of reach in the home editor: floors a little darker than what stands on them.
HOME_GRAY = "M_KerbsideHomeGray"
GRAYS = (0.17, 0.2)


def home_gray() -> str:
    """One plain colour (Colour), for the pieces that stand in the other rooms and the dark plate under the house."""
    path = f"{HOME_FOLDER}/{HOME_GRAY}"
    if _load(path):
        return HOME_GRAY
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(HOME_GRAY, HOME_FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for key, value in (("two_sided", True), ("used_with_nanite", True), ("used_with_static_lighting", True)):
        _set(mat, key, value)
    colour = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -400, 0)
    _set(colour, "parameter_name", "Colour")
    _set(colour, "default_value", unreal.LinearColor(GRAYS[1], GRAYS[1], GRAYS[1], 1))
    for value, where, y in ((0.95, unreal.MaterialProperty.MP_ROUGHNESS, 200), (0.0, unreal.MaterialProperty.MP_SPECULAR, 300)):
        flat = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -400, y)
        _set(flat, "r", value)
        mel.connect_material_property(flat, "", where)
    mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return HOME_GRAY


def _master(name: str, cut: bool, two_sided: bool = True, flat=None, weather=None, white: float = 1.0, mip_bias: float = 0.0, boards: bool = False, lifted: bool = False):
    """``flat``: any linear texture, the relief's stand-in until an instance gives its own. ``lifted``: HOME_MASTERS."""
    folder = HOME_FOLDER if lifted else FOLDER
    path = f"{folder}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", two_sided)
    _set(mat, "tangent_space_normal", False)
    _set(mat, "used_with_nanite", True)
    _set(mat, "used_with_static_lighting", True)
    _set(mat, "used_with_instanced_static_meshes", True)
    if cut or lifted:
        _set(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
        _set(mat, "opacity_mask_clip_value", 0.5)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    vertex = X(unreal.MaterialExpressionVertexColor, -900, -200)
    picture = X(unreal.MaterialExpressionTextureObjectParameter if boards else unreal.MaterialExpressionTextureSampleParameter2D, -900, 0)
    _set(picture, "parameter_name", "Picture")
    if mip_bias:
        _set(picture, "mip_value_mode", unreal.TextureMipValueMode.TMVM_MIP_BIAS)
        _set(picture, "const_mip_value", mip_bias)
    blank = _load("/Engine/EngineResources/WhiteSquareTexture")
    if blank:
        _set(picture, "texture", blank)
    tint = X(unreal.MaterialExpressionVectorParameter, -900, 260)
    _set(tint, "parameter_name", "Tint")
    _set(tint, "default_value", unreal.LinearColor(1, 1, 1, 1))
    lit = X(unreal.MaterialExpressionMultiply, -600, 220)
    mel.connect_material_expressions(tint, "", lit, "A")
    _set(lit, "const_b", white)
    rough = X(unreal.MaterialExpressionScalarParameter, -600, 360)
    _set(rough, "parameter_name", "Roughness")
    _set(rough, "default_value", 0.8)
    metal = X(unreal.MaterialExpressionScalarParameter, -600, 460)
    _set(metal, "parameter_name", "Metallic")
    _set(metal, "default_value", 0.0)
    a = X(unreal.MaterialExpressionMultiply, -600, -100)
    mel.connect_material_expressions(vertex, "", a, "A")
    world = skins.world_inputs(mat, -900, 560)
    if boards:
        _set(picture, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
        board = X(unreal.MaterialExpressionVectorParameter, -1150, 700)
        _set(board, "parameter_name", "Board")
        _set(board, "default_value", unreal.LinearColor(0.14, 1.4, 1.1, 0.0))
        laid = skins.custom(mat, BOARDS_HLSL, ["Picture", "P", "Rel", "Board"], returns="3", at=(-750, 0), description="Kerbside floor boards")
        for key, source, pin in (("Picture", picture, ""), ("P", world["W"], ""), ("Rel", world["Rel"], ""), ("Board", board, "RGBA")):
            if not mel.connect_material_expressions(source, pin, laid, key):
                raise RuntimeError(f"{name}: {key} did not connect")
        mel.connect_material_expressions(laid, "", a, "B")
    else:
        mel.connect_material_expressions(picture, "RGB", a, "B")
    b = X(unreal.MaterialExpressionMultiply, -400, 0)
    mel.connect_material_expressions(a, "", b, "A")
    mel.connect_material_expressions(lit, "", b, "B")
    ports = {"Base": b, "Rough": rough, **world}
    for i, (key, default) in enumerate((("K", (1, 1, 0, 0)), ("Mean", (0.5, 0.5, 0.5, 0.6)), ("S", (1, 1, 0.4, 1)),
                                          ("Fin", (0, 0, 0, 0)), ("Bare", (0.3, 0.3, 0.3, 1)))):
        ports[key] = X(unreal.MaterialExpressionVectorParameter, -1150, 900 + i * 110)
        _set(ports[key], "parameter_name", f"Skin{key}")
        _set(ports[key], "default_value", unreal.LinearColor(*default))
    ports["Walk"] = X(unreal.MaterialExpressionScalarParameter, -900, 1240)
    _set(ports["Walk"], "parameter_name", "ReliefWalk")
    _set(ports["Walk"], "default_value", 1.0)
    for key, texture, sampler, y in (("Photo", blank, "COLOR", 1320), ("Relief", flat, "LINEAR_COLOR", 1420), ("Weather", weather or flat, "LINEAR_COLOR", 1520)):
        ports[key] = X(unreal.MaterialExpressionTextureObjectParameter, -900, y)
        _set(ports[key], "parameter_name", f"Skin{key}")
        if texture:
            _set(ports[key], "texture", texture)
        _set(ports[key], "sampler_type", getattr(unreal.MaterialSamplerType, f"SAMPLERTYPE_{sampler}"))
    skin = skins.custom(mat, skins.SKIN_HLSL, list(ports), returns="3", outputs={"NormalOut": "3", "RoughOut": "1"},
                        at=(-200, 0), description="Kerbside skin: photograph and relief")
    for key, source in ports.items():
        # (A vector parameter's first pin is its colour alone; the shaders read all four.)
        pin = "RGBA" if key in ("K", "Mean", "S", "Fin", "Bare") else ""
        if not mel.connect_material_expressions(source, pin, skin, key):
            raise RuntimeError(f"{name}: {key} did not connect")
    mel.connect_material_property(skin, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(skin, "NormalOut", unreal.MaterialProperty.MP_NORMAL)
    mel.connect_material_property(skin, "RoughOut", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(metal, "", unreal.MaterialProperty.MP_METALLIC)
    if two_sided:   # (every master but the signs')
        from live_city_setup import _to_the_eye
        indoors = X(unreal.MaterialExpressionScalarParameter, -200, 700)
        _set(indoors, "parameter_name", "Indoors")
        _set(indoors, "default_value", 0.0)
        lamp = skins.custom(mat, LAMPLIT_HLSL + f"return Indoors * Night > 0.001 ? Colour * {LAMPLIGHT} * (Indoors * Night * 0.85 * L.At(P)) : 0.0;",
                            ["Colour", "Indoors", "Night", "P"], returns="3", at=(0, 600), description="Kerbside lamplight in the rooms")
        for key, source in (("Colour", skin), ("Indoors", indoors), ("Night", night_input(mat, -200, 800)),
                            ("P", X(unreal.MaterialExpressionWorldPosition, -200, 900))):
            if not mel.connect_material_expressions(source, "", lamp, key):
                raise RuntimeError(f"{name}: {key} did not connect")
        mel.connect_material_property(_to_the_eye(mat, lamp), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    else:
        from live_city_setup import _to_the_eye
        face = X(unreal.MaterialExpressionScalarParameter, -200, 700)
        _set(face, "parameter_name", "LitFace")
        _set(face, "default_value", 0.0)
        shone = skins.custom(mat, "return Colour * (Face * Night);", ["Colour", "Face", "Night"], returns="3", at=(0, 600),
                             description="Kerbside poster, lit after dark")
        for key, source in (("Colour", skin), ("Face", face), ("Night", night_input(mat, -200, 800))):
            if not mel.connect_material_expressions(source, "", shone, key):
                raise RuntimeError(f"{name}: {key} did not connect")
        mel.connect_material_property(_to_the_eye(mat, shone), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    if cut:
        alpha = X(unreal.MaterialExpressionMultiply, -600, 160)
        mel.connect_material_expressions(vertex, "A", alpha, "A")
        mel.connect_material_expressions(picture, "A", alpha, "B")
    if lifted:
        there = held = _there(mat, world, flat)
        if cut:
            both = X(unreal.MaterialExpressionMultiply, -400, 160)
            mel.connect_material_expressions(alpha, "", both, "A")
            mel.connect_material_expressions(there, "", both, "B")
            there = both
        mel.connect_material_property(there, "", unreal.MaterialProperty.MP_OPACITY_MASK)
        # (Out of reach: its own colour gone, by lamplight too.)
        plain = skins.custom(mat, "return lerp(Colour, abs(N.z) > 0.7 ? Grays.x : Grays.y, Gray);", ["Colour", "N", "Gray", "Grays"], returns="3", at=(100, 0), description="Kerbside home: gray where it is not the room in hand")
        grays = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -200, 200)
        _set(grays, "parameter_name", "HomeGrays")
        _set(grays, "default_value", unreal.LinearColor(*GRAYS, 0, 0))
        for key, source, pin in (("Colour", skin, ""), ("N", world["N"], ""), ("Gray", held, "Gray"), ("Grays", grays, "")):
            if not mel.connect_material_expressions(source, pin, plain, key):
                raise RuntimeError(f"{name}: {key} did not connect")
        mel.connect_material_property(plain, "", unreal.MaterialProperty.MP_BASE_COLOR)
        if not mel.connect_material_expressions(plain, "", lamp, "Colour"):
            raise RuntimeError(f"{name}: the lamplight did not connect")
    elif cut:
        mel.connect_material_property(alpha, "", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def wire_master():
    """Chain link's own material (WIRE): the vertex colour and a tint, drawn over what is behind it by its wires' share of the
    pixel; it throws no shadow, as the page's does not. A mesh that wears it is not Nanite (ground_setup.nanite_policy): Nanite draws nothing see-through."""
    path = f"{FOLDER}/{WIRE}"
    found = _load(path)
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, WIRE_TAG) == WIRE_MADE:
        return found
    mel = unreal.MaterialEditingLibrary
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or _tools().create_asset(WIRE, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for name, value in (("two_sided", True), ("used_with_static_lighting", True), ("used_with_instanced_static_meshes", True),
                        ("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT), ("opacity_mask_clip_value", WIRE_CLIP), ("output_translucent_velocity", True),
                        ("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_NON_DIRECTIONAL)):
        _set(mat, name, value)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    vertex, tint, colour = X(unreal.MaterialExpressionVertexColor, -900, -200), X(unreal.MaterialExpressionVectorParameter, -900, 0), X(unreal.MaterialExpressionMultiply, -600, -100)
    _set(tint, "parameter_name", "Tint")
    _set(tint, "default_value", unreal.LinearColor(0.0109, 0.0130, 0.0144, 1))
    mel.connect_material_expressions(vertex, "", colour, "A")
    mel.connect_material_expressions(tint, "", colour, "B")
    mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
    for name, value, y, port in (("Roughness", 0.42, 200, unreal.MaterialProperty.MP_ROUGHNESS), ("Metallic", 0.0, 300, unreal.MaterialProperty.MP_METALLIC)):
        number = X(unreal.MaterialExpressionScalarParameter, -600, y)
        _set(number, "parameter_name", name)
        _set(number, "default_value", value)
        mel.connect_material_property(number, "", port)
    wires = skins.custom(mat, WIRE_HLSL, ["UV", "W", "Eye", "Nrm"], returns="1", at=(-500, 450), description="Kerbside chain link")
    for key, cls, y in (("UV", unreal.MaterialExpressionTextureCoordinate, 450), ("W", unreal.MaterialExpressionWorldPosition, 550),
                        ("Eye", unreal.MaterialExpressionCameraPositionWS, 650), ("Nrm", unreal.MaterialExpressionVertexNormalWS, 750)):
        if not mel.connect_material_expressions(X(cls, -900, y), "", wires, key):
            raise RuntimeError(f"{WIRE}: {key} did not connect")
    if not mel.connect_material_property(wires, "", unreal.MaterialProperty.MP_OPACITY):
        raise RuntimeError(f"{WIRE}: its wires did not connect")
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.set_metadata_tag(mat, WIRE_TAG, WIRE_MADE)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def _values(mi, prop: str) -> dict:
    try:
        rows = list(mi.get_editor_property(prop))
    except Exception:  # (not an instance with parameters)
        return {}
    return {str(r.get_editor_property("parameter_info").get_editor_property("name")): r.get_editor_property("parameter_value")
            for r in rows}


def _is_cut(material) -> bool:
    """Interchange's instance of a masked or blended glTF material (the exporter writes alphaTest).

    Interchange keeps an opaque parent and overrides the blend mode on the instance, so the
    instance's own blend mode is asked first (the parent alone said "opaque" for every sign)."""
    try:
        mode = material.get_blend_mode()
        if mode is not None:
            return mode != unreal.BlendMode.BLEND_OPAQUE
    except Exception:  # (an engine without it: the overrides, then the parents)
        pass
    try:
        over = material.get_editor_property("base_property_overrides")
        if over.get_editor_property("override_blend_mode"):
            return over.get_editor_property("blend_mode") != unreal.BlendMode.BLEND_OPAQUE
    except Exception:  # (not an instance)
        pass
    parent = material
    for _ in range(6):
        nxt = parent.get_editor_property("parent") if isinstance(parent, unreal.MaterialInstance) else None
        if nxt is None:
            break
        parent = nxt
    if isinstance(parent, unreal.Material):
        return parent.get_editor_property("blend_mode") != unreal.BlendMode.BLEND_OPAQUE
    name = parent.get_name().lower() if parent else ""
    return "mask" in name or "blend" in name or "transl" in name


class Surfaces:
    def __init__(self, manifest: dict | None = None):
        #: Each skin the export names (skins.py), as pictures and parameters.
        self.skins = {i: made for i, spec in ((manifest or {}).get("skins") or {}).items() if (made := skins.parameters(spec))}
        self.photos = skins.ensure_pictures([m["colour"] for m in self.skins.values()], flat=False)
        self.reliefs = skins.ensure_pictures([m["relief"] for m in self.skins.values()] or [("near", "metal-normal.jpg")], flat=True)
        flat = next(iter(self.reliefs.values()), None)
        weather = skins.ensure_pictures([skins.WEATHER], flat=True).get(skins.WEATHER)
        self.solid = _master(SOLID, False, flat=flat, weather=weather)
        self.cut = _master(CUT, True, flat=flat, weather=weather)
        self.sign = _master(SIGN, True, two_sided=False, flat=flat, weather=weather, white=SIGN_WHITE, mip_bias=SIGN_MIP_BIAS)
        self.board = _master(BOARD, False, flat=flat, weather=weather, white=SIGN_WHITE, mip_bias=SIGN_MIP_BIAS)
        self.boards = _master(BOARDS, False, flat=flat, weather=weather, boards=True)
        self.wire = wire_master()
        self.overhead = overhead_wire.master()
        self.looks: dict = {}
        self.counts = {"slots": 0, "kept": 0, "cut": 0, "skinned": 0}

    def skin(self, skin: str | None) -> dict | None:
        """A skin's parameters where both its pictures are in the project."""
        made = self.skins.get(skin) if skin else None
        return made if made and made["colour"] in self.photos and made["relief"] in self.reliefs else None

    def look(self, material, surface: str = "", skin: str | None = None, indoors: bool = False, lit: float = 0.0, over: bool = False):
        from ground_setup import picture_of
        picture = picture_of(material)
        lit = lit if picture else 0.0
        vectors = _values(material, "vector_parameter_values")
        scalars = _values(material, "scalar_parameter_values")
        t = vectors.get(pick(list(vectors), TINT_NAMES)) if vectors else None
        tint = (t.r, t.g, t.b) if t is not None else (1.0, 1.0, 1.0)
        rk, mk = pick(list(scalars), ROUGH_NAMES), pick(list(scalars), METAL_NAMES)
        rough = float(scalars[rk]) if rk else 0.8
        metal = float(scalars[mk]) if mk else 0.0
        cut = _is_cut(material)
        wears = sign_master(surface, cut, picture is not None, lit)
        sign = wears is not None
        cut = cut or wears == SIGN
        wire = cut and not sign and bool(WIRE_SURFACE.match(surface.lower()))
        master = self.overhead if over else self.wire if wire else {SIGN: self.sign, BOARD: self.board, SOLID: self.solid}[wears] if sign else self.cut if cut else self.solid
        wood = WOODS.get(picture.get_name()) if picture and master is self.solid else None
        master = self.boards if wood else master
        made = None if sign or wire or over else self.skin(skin)
        name = look_key(master.get_name(), picture.get_path_name() if picture else None, tint, rough, metal,
                        (repr(sorted(made.items())) if made else "") + ("|indoors" if indoors else "") + (f"|lit{lit}" if lit else "") or None)
        if name in self.looks:
            return self.looks[name], cut
        mi = _load(f"{FOLDER}/Looks/{name}")
        if not mi:
            mel = unreal.MaterialEditingLibrary
            mi = _tools().create_asset(name, f"{FOLDER}/Looks", unreal.MaterialInstanceConstant,
                                       unreal.MaterialInstanceConstantFactoryNew())
            mel.set_material_instance_parent(mi, master)
            if picture and not wire:
                mel.set_material_instance_texture_parameter_value(mi, "Picture", picture)
            mel.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(*tint, 1.0))
            mel.set_material_instance_scalar_parameter_value(mi, "Roughness", rough)
            mel.set_material_instance_scalar_parameter_value(mi, "Metallic", metal)
            if wood:
                mel.set_material_instance_vector_parameter_value(mi, "Board", unreal.LinearColor(*wood))
            if lit:
                mel.set_material_instance_scalar_parameter_value(mi, "LitFace", lit)
            if indoors and not sign:
                mel.set_material_instance_scalar_parameter_value(mi, "Indoors", 1.0)
            if made:
                mel.set_material_instance_texture_parameter_value(mi, "SkinPhoto", self.photos[made["colour"]])
                mel.set_material_instance_texture_parameter_value(mi, "SkinRelief", self.reliefs[made["relief"]])
                for key in ("K", "Mean", "S", "Fin", "Bare"):
                    mel.set_material_instance_vector_parameter_value(mi, f"Skin{key}", unreal.LinearColor(*made[key]))
            unreal.EditorAssetLibrary.save_loaded_asset(mi, only_if_is_dirty=False)
        self.looks[name] = mi
        return mi, cut

    def dress(self, component, surfaces: list[str], slots: list[str] | None = None, indoors: bool = False) -> int:
        """Each slot of one city mesh still holding its tile's own material; returns how many.
        ``slots``: the slots' own names, which carry their skins (skins.split). ``indoors``: a room's, lamplit by night."""
        done = 0
        for i, surface in enumerate(surfaces):
            material = component.get_material(i)
            if material is None or kept(surface) or see_through(material, surface) or not own_tile_material(material.get_path_name()):
                self.counts["kept"] += 1
                continue
            mesh = component.get_editor_property("static_mesh") if overhead_wire.OVERHEAD.match(surface.lower()) else None
            over = bool(mesh) and overhead_wire.is_wire(mesh)   # (not the steel frames where wires cross, which have the same name)
            if over:                                            # (its material needs to know where each wire's middle is)
                overhead_wire.dress(mesh)
            skin = skins.split(slots[i])[1] if slots else None
            mi, cut = self.look(material, surface, skin=skin, indoors=indoors, lit=lit_face(surface), over=over)
            self.counts["skinned"] += int(self.skin(skin) is not None)
            component.set_material(i, mi)
            self.counts["cut"] += int(cut)
            done += 1
        self.counts["slots"] += done
        return done

    def report(self) -> dict:
        return {**self.counts, "looks": len(self.looks), "skins": len(self.skins)}
