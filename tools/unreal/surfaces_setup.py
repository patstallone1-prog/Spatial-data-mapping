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
import re
import struct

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
#: Chain link: its wires worked out from where they lie on the sheet, as the page's shader does, never thinner than a
#: pixel, and past where they can be told apart a veil as dense as the wire is. Its cut-out picture's wires, 5 pixels in
#: 512, averaged away below the cut a few steps off, and every court was a ring of posts with nothing between them.
#: A wire widened to a pixel is thinned by as much, and gives way to the veil little by little: left whole, a fence was
#: four fifths solid 20 m off and one fifth just past it, a dark round patch in the fence that went where the player went.
WIRE = "M_KerbsideWire"
WIRE_SURFACE = re.compile(r"^fence[:_](chainlink(?![:_ ]*(post|rail))|court)")
#: The sheet's uv runs once over WIRE_REPEAT diamonds (export_tiles.mjs wireUv); a wire is 4.8 mm of 50.
WIRE_REPEAT, WIRE_SPACING_CM, WIRE_HALF = 8, 5.0, 0.048
WIRE_HLSL = f"""
float2 Q = float2(UV.x + UV.y, UV.x - UV.y) * {WIRE_REPEAT}.0;
float Away = max(length(Eye - W), 1.0), Pixel = 2.0 * Away / max(View.ViewToClip[0][0] * View.ViewSizeAndInvSize.x, 1.0) / {WIRE_SPACING_CM};
float Face = max(abs(dot(normalize(Nrm), (Eye - W) / Away)), 0.15);
float2 Off = abs(frac(Q) - 0.5);
float Half = max({WIRE_HALF}, 0.6 * Pixel / sqrt(Face));
float Knot = (1.0 - smoothstep(0.0, 0.16, Off.x)) * (1.0 - smoothstep(0.0, 0.16, Off.y));
float Wires = min(Off.x, Off.y) < Half * (1.0 + 1.2 * Knot) ? 1.0 : 0.0;
float Full = min(0.8, 4.0 * {WIRE_HALF} / Face), Kept = min(1.0, Full / (4.0 * min(Half, 0.5) * (1.0 - min(Half, 0.5))));
float2 At = Parameters.SvPosition.xy + 5.588238 * float(View.StateFrameIndexMod8);
float Grain = frac(52.9829189 * frac(dot(At, float2(0.06711056, 0.00583715))));
return Grain < lerp(Wires * Kept, Full, smoothstep(0.2, 0.5, Pixel / Face)) ? 1.0 : 0.0;
"""
#: Which shader the material was made from, kept on it: an older one is made again in place, and the fences keep it.
WIRE_TAG, WIRE_MADE = "KerbsideWire", hashlib.sha256(WIRE_HLSL.encode()).hexdigest()[:12]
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
    if surface in CUT_OUT or material is None:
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


def _master(name: str, cut: bool, two_sided: bool = True, flat=None, weather=None, white: float = 1.0, mip_bias: float = 0.0):
    """``flat``: any linear texture, the relief's stand-in until an instance gives its own."""
    path = f"{FOLDER}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", two_sided)
    _set(mat, "tangent_space_normal", False)
    _set(mat, "used_with_nanite", True)
    _set(mat, "used_with_static_lighting", True)
    _set(mat, "used_with_instanced_static_meshes", True)
    if cut:
        _set(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
        _set(mat, "opacity_mask_clip_value", 0.5)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    vertex = X(unreal.MaterialExpressionVertexColor, -900, -200)
    picture = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 0)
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
    mel.connect_material_expressions(picture, "RGB", a, "B")
    b = X(unreal.MaterialExpressionMultiply, -400, 0)
    mel.connect_material_expressions(a, "", b, "A")
    mel.connect_material_expressions(lit, "", b, "B")
    ports = {"Base": b, "Rough": rough, **skins.world_inputs(mat, -900, 560)}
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
        mel.connect_material_property(alpha, "", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def wire_master():
    """Chain link's own material (WIRE): the vertex colour and a tint, cut to its wires; it throws no shadow, as the page's does not."""
    path = f"{FOLDER}/{WIRE}"
    found = _load(path)
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, WIRE_TAG) == WIRE_MADE:
        return found
    mel = unreal.MaterialEditingLibrary
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or _tools().create_asset(WIRE, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for name, value in (("two_sided", True), ("used_with_nanite", True), ("used_with_static_lighting", True), ("used_with_instanced_static_meshes", True),
                        ("blend_mode", unreal.BlendMode.BLEND_MASKED), ("opacity_mask_clip_value", 0.5)):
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
    none, shade = X(unreal.MaterialExpressionConstant, -500, 650), X(unreal.MaterialExpressionShadowReplace, -250, 500)
    _set(none, "r", 0.0)
    if not mel.connect_material_expressions(wires, "", shade, "Default") or not mel.connect_material_expressions(none, "", shade, "Shadow"):
        raise RuntimeError(f"{WIRE}: the shadow's switch did not connect")
    mel.connect_material_property(shade, "", unreal.MaterialProperty.MP_OPACITY_MASK)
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
        self.wire = wire_master()
        self.looks: dict = {}
        self.counts = {"slots": 0, "kept": 0, "cut": 0, "skinned": 0}

    def skin(self, skin: str | None) -> dict | None:
        """A skin's parameters where both its pictures are in the project."""
        made = self.skins.get(skin) if skin else None
        return made if made and made["colour"] in self.photos and made["relief"] in self.reliefs else None

    def look(self, material, surface: str = "", skin: str | None = None, indoors: bool = False, lit: float = 0.0):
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
        master = self.wire if wire else {SIGN: self.sign, BOARD: self.board, SOLID: self.solid}[wears] if sign else self.cut if cut else self.solid
        made = None if sign or wire else self.skin(skin)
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
            skin = skins.split(slots[i])[1] if slots else None
            mi, cut = self.look(material, surface, skin=skin, indoors=indoors, lit=lit_face(surface))
            self.counts["skinned"] += int(self.skin(skin) is not None)
            component.set_material(i, mi)
            self.counts["cut"] += int(cut)
            done += 1
        self.counts["slots"] += done
        return done

    def report(self) -> dict:
        return {**self.counts, "looks": len(self.looks), "skins": len(self.skins)}
