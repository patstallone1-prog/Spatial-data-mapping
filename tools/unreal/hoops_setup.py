"""Basketball, brought into Unreal (docs/181-unreal-basketball.md): the courts' worn paint, the baskets, the ball and
its sounds, eight designs of basketball shoe, and the people dressed to play. AKerbsideHoops asks for all of it by name.

* ``/Game/KerbsideRuntime/Hoops``: SM_Basket and SM_Ball (hoops_models.mjs), the materials, the pictures
  (docs/textures/court; tools/people/hoops_shoes.py), the sounds (hoops_sounds.py);
* ``/Game/KerbsideRuntime/Hoops/People/<who>_hoops``: each player, on the bones of somebody who is in already;
* ``[/Script/KerbsideWorld.KerbsideHoops]`` in the project's DefaultGame.ini: who there is, and their colours.

``KERBSIDE_HOOPS`` names the folder with ``unreal`` (models, sounds), ``shoes`` (pictures, ways.json) and ``people``
(a GLB a player). What is not there is said and left out. A run cut short goes on where it stopped.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
FOLDER = "/Game/KerbsideRuntime/Hoops"
FILES = Path(os.environ.get("KERBSIDE_HOOPS", ROOT / "build/unreal-hoops"))
PICTURES = ROOT / "docs/textures/court"
WARDROBE = ROOT / "tools/people/hoops.json"
SECTION = "[/Script/KerbsideWorld.KerbsideHoops]"
BEGIN, END = "; BEGIN KERBSIDE HOOPS", "; END KERBSIDE HOOPS"
COOK = (FOLDER,)
#: Somebody new is on the bones of one of their sex who is in the city already.
BONES = {"m": "male_02", "f": "female_04"}
#: Custom primitive data of a shoe (KerbsideHoops.cpp Dress); 0-19 are the clothes', the hair's and the skin's.
DYE_SHOE = (20, 24, 28, 32)

#: The court (docs/court-surface.mjs and module 17's markings, in the court's own metres): At.xy its middle, At.zw
#: the cosine and sine of how it lies; Half.xy half its length and width, Half.z the arc, Half.w 1 for a whole court; Ends.x the rings.
COURT_HLSL = r"""
struct K {
  float H(float2 p) { float3 q = frac(p.xyx * float3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return frac((q.x + q.y) * q.z); }
  float N(float2 p) { float2 i = floor(p), f = frac(p); f = f * f * (3 - 2 * f); return lerp(lerp(H(i), H(i + float2(1, 0)), f.x), lerp(H(i + float2(0, 1)), H(i + float2(1, 1)), f.x), f.y); }
  float2 R(float2 p, float c, float s) { return float2(c * p.x + s * p.y, -s * p.x + c * p.y); }
  // A line of paint ``w`` wide, as far from it as ``d``: soft over a pixel, and paler where it is thinner than one.
  float L(float d, float px) { float h = 0.025; return saturate((h - d) / px + 0.5) * saturate(2 * h / px); }
  float Seg(float2 p, float2 a, float2 b) { float2 q = p - a, r = b - a; return length(q - r * saturate(dot(q, r) / max(dot(r, r), 1e-6))); }
} k;
float2 p = W.xy / 100;
float2 o = p - At.xy, c = float2(o.x * At.z + o.y * At.w, -o.x * At.w + o.y * At.z);
float px = max(length(fwidth(p)), 1e-4);
bool full = Half.w > 0.5, only = Half.w < -0.5;
// The markings (FIBA's figures, as the page paints them): the edge, the key, the circles, the arc.
float line_ = 0;
float2 a = abs(c);
float edge = max(a.x - Half.x, a.y - Half.y);
if (!only) {
  line_ = k.L(abs(edge), px);
  float2 e = float2(full ? a.x : -c.x, a.y);               // (toward the basket nearer it)
  float foul = Half.x - 5.79, hoop = Ends.x, stay = Half.y - 0.9;
  if (edge < 0.03) {
    line_ = max(line_, k.L(k.Seg(e, float2(foul, 2.44), float2(Half.x, 2.44)), px));
    line_ = max(line_, k.L(k.Seg(e, float2(foul, 0), float2(foul, 2.44)), px));
    line_ = max(line_, k.L(abs(length(e - float2(foul, 0)) - 1.8), px));
    float reach = sqrt(max(0, Half.z * Half.z - stay * stay)), from = hoop - reach;
    if (Half.z > stay) line_ = max(line_, k.L(k.Seg(e, float2(from, stay), float2(Half.x, stay)), px));
    if (e.x < (Half.z > stay ? from : Half.x)) line_ = max(line_, k.L(abs(length(e - float2(hoop, 0)) - Half.z), px));
    if (full) { line_ = max(line_, k.L(a.x, px)); line_ = max(line_, k.L(abs(length(c) - 1.8), px)); }
  }
}
// How bare the slab is: two scans of peeling paint, against how hard this part is used.
float wa = Texture2DSample(Wear, WearSampler, k.R(p, 0.857, 0.515) / 3.4).r, wb = Texture2DSample(Wear, WearSampler, k.R(p, 0.292, -0.956) / 8.06 + 0.37).r;
float use = k.N(p * 0.21 + 5.3) * 0.6 + k.N(p * 0.62 + 1.9) * 0.28 + k.N(p * 2.1) * 0.12;
float bare = smoothstep(0, 0.22, lerp(-0.12, 0.66, smoothstep(0.3, 0.78, use)) - (wa * 0.62 + wb * 0.38));
float3 ground = Texture2DSample(Ground, GroundSampler, p / 2.2).rgb / pow(float3(0.449, 0.425, 0.396), 2.2), slab = float3(0.285, 0.275, 0.25) * ground;
float3 surround = float3(0.0185, 0.0212, 0.0252), play = only ? float3(0.0212, 0.0252, 0.0307) : float3(0.0152, 0.0482, 0.0723);
float3 paint = lerp(play, surround, saturate((edge - 0.6) / px + 0.5));
float sun = smoothstep(0.35, 0.8, k.N(p * 0.13 + 11) * 0.7 + k.N(p * 0.47) * 0.3);
float3 coat = paint * lerp(1, ground, 0.55);
coat = lerp(coat, dot(coat, float3(0.3, 0.59, 0.11)) * 1.5 + 0.02, 0.24 * sun);
float3 col = lerp(coat, slab, bare * 0.82);
// A line is a second coat: it goes where the coat under it went, and a little sooner.
float gone = max(bare, smoothstep(0.55, 0.9, k.N(p * 3.1 + 8) * 0.55 + (1 - Texture2DSample(Wear, WearSampler, p / 1.9).r) * 0.75));
col = lerp(col, float3(0.871, 0.896, 0.863) * (0.86 - 0.2 * gone), line_ * (1 - smoothstep(0.54, 0.70, gone)));
float gate = smoothstep(0.52, 0.68, k.N(p * 0.17 + 23)), crack = Texture2DSample(Wear, WearSampler, k.R(p, 0.766, 0.643) / 5.6).g * gate;
float stain = Texture2DSample(Wear, WearSampler, k.R(p, 0.97, -0.242) / 8.5).b;
col *= (1 - 0.6 * crack) * lerp(0.74, 1.06, smoothstep(0.05, 0.75, stain));
float2 t = Texture2DSample(Normal, NormalSampler, p / 2.2).xy * 2 - 1;
NormalOut = normalize(float3(float2(t.x, -t.y) * 0.75 * (0.45 + 0.55 * bare), 1));
RoughOut = lerp(0.72, 0.9, bare);
return max(col, 0);
"""

#: The baskets' painted steel (hardware.mjs steelWear): which of eight paints by the picture's u, how worn by its v.
STEEL_HLSL = r"""
int n = clamp((int)floor(UV.x * 8), 0, 7);
float3 paints[8] = { __PAINTS__ };
float3 col = paints[n]; float worn = saturate(UV.y);
float3 w = pow(abs(normalize(N)), 6); w /= w.x + w.y + w.z; float3 q = W / 90;
float3 q2 = q * 0.37 + 0.31;
float2 a = Texture2DSample(Steel, SteelSampler, q.yz).rg * w.x + Texture2DSample(Steel, SteelSampler, q.xz).rg * w.y + Texture2DSample(Steel, SteelSampler, q.xy).rg * w.z;
float2 b = Texture2DSample(Steel, SteelSampler, q2.yz).rg * w.x + Texture2DSample(Steel, SteelSampler, q2.xz).rg * w.y + Texture2DSample(Steel, SteelSampler, q2.xy).rg * w.z;
float chip = smoothstep(1.3 - worn * 0.75, 1.42 - worn * 0.75, a.r * 0.55 + b.r * 0.6);
float3 rust = lerp(float3(0.12, 0.045, 0.02), float3(0.3, 0.12, 0.045), a.g);
col = lerp(col * (0.72 + 0.56 * b.g) * lerp(1, float3(0.86, 0.74, 0.62), smoothstep(0.5, 1, b.r) * 0.35 * step(0.01, worn)), rust, chip);
RoughOut = lerp(0.46, 0.92, chip);
return col;
"""

#: A shoe: how much of each of its three colours is at a spot (red, green, blue), its sole's the rest, and its light and dark.
SHOE_HLSL = r"""
float3 a = lerp(OwnA, A, saturate(On)), b = lerp(OwnB, B, saturate(On)), c = lerp(OwnC, C, saturate(On)), d = lerp(OwnD, D, saturate(On));
float s = saturate(1 - Share.r - Share.g - Share.b);
return saturate((a * Share.r + b * Share.g + c * Share.b + d * s) * Light * 1.35);
"""


def linear(colour: str) -> tuple[float, float, float]:
    v = [int(colour.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(round(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4, 5) for c in v)


def ink(colour: str) -> str:
    r, g, b = linear(colour)
    return f"(R={r},G={g},B={b},A=1.0)"


def players_of(book: dict, shoes: dict, there: set[str]) -> list[dict]:
    """Everybody whose body is there: {name, of, female, ways, shoe}."""
    out = []
    for o in book["outfits"]:
        if o["name"] not in there or not o.get("shoes"):
            continue
        # (``female`` is said of those made for the court; of the city's own people their name says it.)
        out.append({"name": o["name"], "of": o["of"], "new": o["of"].startswith("hoops_"), "female": bool(o.get("female", o["of"].startswith("female"))), "ways": o["ways"], "shoes": shoes[o["shoes"][0]]})
    return out


def config_block(players: list[dict], meshes: dict[str, str]) -> str:
    lines = [SECTION, "!Players=ClearArray"]
    for p in players:
        if p["name"] not in meshes:
            continue
        ways = ",".join(f"(Top={ink(w[0])},Bottom={ink(w[1])},Under={ink(w[2])})" for w in p["ways"])
        shoes = ",".join(f"(First={ink(s[0])},Second={ink(s[1])},Third={ink(s[2])},Sole={ink(s[3])})" for s in p["shoes"])
        lines.append(f'+Players=(Person="{p["name"]}",Mesh="{meshes[p["name"]]}",bFemale={"True" if p["female"] else "False"},Ways=({ways}),Shoes=({shoes}))')
    return "\n".join(lines) + "\n"


def managed(text: str, block: str) -> str:
    """``text`` (an ini) with this block in place of the last one, all else kept."""
    if BEGIN in text and END in text:
        head, rest = text.split(BEGIN, 1)
        text = head.rstrip("\n") + "\n" + rest.split(END, 1)[1].lstrip("\n")
    return text.rstrip("\n") + f"\n\n{BEGIN}\n{block}{END}\n"


# ---- in the editor ------------------------------------------------------------------------


def _lib():
    return unreal.EditorAssetLibrary


def _have(path: str):
    return _lib().load_asset(path) if _lib().does_asset_exist(path) else None


def _mark(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def _bring(files: list[tuple[Path, str, str]]) -> list[str]:
    """[(file, folder, name)]: those not in yet, or whose file has changed since."""
    from play_setup import _import
    todo = [f for f in files if (lambda a: a is None or _lib().get_metadata_tag(a, "KerbsideFrom") != _mark(f[0]))(_have(f"{f[1]}/{f[2]}"))]
    _import(todo)
    for path, folder, name in todo:
        asset = _have(f"{folder}/{name}")
        if asset is None:
            raise RuntimeError(f"Kerbside basketball: {path.name} did not come in")
        _lib().set_metadata_tag(asset, "KerbsideFrom", _mark(path))
        _lib().save_loaded_asset(asset, only_if_is_dirty=False)
    return [f[2] for f in todo]


def import_pictures() -> dict:
    from people_setup import _numbers
    shoes = sorted((FILES / "shoes").glob("*_[cnm].png"))
    made = _bring([(PICTURES / f"{n}.jpg", f"{FOLDER}/Pictures", "T_" + n.replace("-", "_")) for n in ("ball-color", "ball-normal", "ground-color", "ground-normal", "steel", "wear")]
                  + [(p, f"{FOLDER}/Pictures", f"T_shoe_{p.stem}") for p in shoes])
    for n in ["T_ground_normal", "T_steel", "T_wear"] + [f"T_shoe_{p.stem}" for p in shoes if p.stem[-1] in "cm"]:
        _numbers(_have(f"{FOLDER}/Pictures/{n}"))
    for n in ["T_ball_normal"] + [f"T_shoe_{p.stem}" for p in shoes if p.stem.endswith("_n")]:
        t = _have(f"{FOLDER}/Pictures/{n}")
        if t.get_editor_property("compression_settings") != unreal.TextureCompressionSettings.TC_NORMALMAP:
            t.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
            t.set_editor_property("srgb", False)
            _lib().save_loaded_asset(t, only_if_is_dirty=False)
    return {"pictures": len(shoes) + 6, "made": len(made)}


def import_sounds() -> int:
    waves = sorted((FILES / "unreal").glob("hoops_*.wav"))
    _bring([(p, FOLDER, p.stem) for p in waves])
    return len(waves)


def import_models() -> int:
    from play_setup import _import
    done = 0
    for name in ("SM_Basket", "SM_Ball"):
        path, want, parts = FILES / f"unreal/{name}.glb", f"{FOLDER}/{name}", f"{FOLDER}/Parts/{name}"
        if not path.exists():
            unreal.log_warning(f"Kerbside basketball: no {path}")
            continue
        old = _have(want)
        if old is None or _lib().get_metadata_tag(old, "KerbsideFrom") != _mark(path):
            if old:
                _lib().delete_asset(want)
                _lib().delete_directory(parts)
            _import([(path, parts, name)])
            mesh = next((a for a in (_lib().load_asset(p) for p in _lib().list_assets(parts, recursive=True)) if isinstance(a, unreal.StaticMesh)), None)
            if mesh is None:
                raise RuntimeError(f"Kerbside basketball: {name} came in with no mesh")
            unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, True)
            if not _lib().rename_asset(mesh.get_path_name().split(".")[0], want):
                raise RuntimeError(f"Kerbside basketball: {want} was not made")
            mesh = _have(want)
            _lib().set_metadata_tag(mesh, "KerbsideFrom", _mark(path))
            _lib().save_loaded_asset(mesh, only_if_is_dirty=False)
        done += 1
    return done


class Maker:
    """One material, made anew if its recipe has changed."""

    def __init__(self, name: str, recipe: str, folder: str = FOLDER, **settings):
        self.path, self.mark = f"{folder}/{name}", hashlib.sha256((recipe + repr(sorted((k, str(v)) for k, v in settings.items()))).encode()).hexdigest()[:16]
        self.mat = _have(self.path)
        self.kept = self.mat is not None and _lib().get_metadata_tag(self.mat, "KerbsideRecipe") == self.mark
        if self.kept:
            return
        self.lib = unreal.MaterialEditingLibrary
        if self.mat is None:
            self.mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew())
        else:
            self.lib.delete_all_material_expressions(self.mat)
        for key, value in settings.items():
            self.mat.set_editor_property(key, value)

    def node(self, cls: str, x: int, y: int, **settings):
        n = self.lib.create_material_expression(self.mat, getattr(unreal, f"MaterialExpression{cls}"), x, y)
        for key, value in settings.items():
            n.set_editor_property(key, value)
        return n

    def told(self, name: str, index: int, y: int, value=None):
        """Four numbers of the thing's own (custom primitive data)."""
        return self.node("VectorParameter", -1100, y, parameter_name=name, default_value=value or unreal.LinearColor(0, 0, 0, 0), use_custom_primitive_data=True, primitive_data_index=index)

    def picture(self, name: str, asset: str, y: int, kind: str = "color"):
        kinds = {"color": unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, "numbers": unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR, "normal": unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL}
        return self.node("TextureSampleParameter2D", -900, y, parameter_name=name, texture=_have(f"{FOLDER}/Pictures/{asset}"), sampler_type=kinds[kind])

    def object(self, asset: str, y: int, kind: str = "numbers"):
        kinds = {"color": unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, "numbers": unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR}
        return self.node("TextureObject", -900, y, texture=_have(f"{FOLDER}/Pictures/{asset}"), sampler_type=kinds[kind])

    def custom(self, code: str, ports: dict, returns: str = "3", outputs: dict | None = None):
        import skins
        n = skins.custom(self.mat, code, list(ports), returns=returns, outputs=outputs, at=(-400, 0), description=self.path.rsplit("/", 1)[1])
        for pin, (source, out) in ports.items():
            if not self.lib.connect_material_expressions(source, out, n, pin):
                raise RuntimeError(f"Kerbside basketball: {self.path}'s {pin} did not connect")
        return n

    def out(self, **ends):
        """base_color=(node, pin)..., or a number."""
        for i, (key, source) in enumerate(ends.items()):
            if isinstance(source, (int, float)):
                source = (self.node("Constant", -300, 600 + i * 80, r=float(source)), "")
            if not self.lib.connect_material_property(source[0], source[1], getattr(unreal.MaterialProperty, f"MP_{key.upper()}")):
                raise RuntimeError(f"Kerbside basketball: {self.path}'s {key} did not connect")

    def done(self, *flags):
        import material_flags
        if flags:
            material_flags.mark(self.mat, flags)
        self.lib.recompile_material(self.mat)
        _lib().set_metadata_tag(self.mat, "KerbsideRecipe", self.mark)
        _lib().save_loaded_asset(self.mat, only_if_is_dirty=False)
        return self.mat


def make_materials() -> list[str]:
    done = []
    # (Painted on the ground there, by a decal: KerbsideHoops.cpp StandUp.)
    m = Maker("M_HoopsCourt", COURT_HLSL, tangent_space_normal=False, material_domain=unreal.MaterialDomain.MD_DEFERRED_DECAL, blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT)
    if not m.kept:
        at, half, ends = (m.node("VectorParameter", -1100, i * 180, parameter_name=n, default_value=unreal.LinearColor(*v)) for i, (n, v) in enumerate((("At", (0, 0, 1, 0)), ("Half", (12, 6, 6.75, 1)), ("Ends", (10.4, 6, 0, 0)))))
        n = m.custom(COURT_HLSL, {"W": (m.node("WorldPosition", -1100, 540), ""), "At": (at, "RGBA"), "Half": (half, "RGBA"), "Ends": (ends, "RGBA"),
                                  "Ground": (m.object("T_ground_color", 0, "color"), ""), "Normal": (m.object("T_ground_normal", 200), ""), "Wear": (m.object("T_wear", 400), "")}, outputs={"NormalOut": "3", "RoughOut": "1"})
        m.out(base_color=(n, ""), normal=(n, "NormalOut"), roughness=(n, "RoughOut"), specular=0.35, opacity=1.0)
        m.done()
        done.append("court")
    models = FILES / "unreal/models.json"
    paints = json.loads(models.read_text())["palette"] if models.exists() else [[0.34, 0.36, 0.37]]
    code = STEEL_HLSL.replace("__PAINTS__", ", ".join("float3(%s)" % ", ".join(f"{v:.4f}" for v in p) for p in (paints + [[0.3, 0.3, 0.3]] * 8)[:8]))
    m = Maker("M_HoopsSteel", code)
    if not m.kept:
        n = m.custom(code, {"UV": (m.node("TextureCoordinate", -900, 0), ""), "W": (m.node("WorldPosition", -900, 120), ""), "N": (m.node("VertexNormalWS", -900, 240), ""), "Steel": (m.object("T_steel", 360), "")}, outputs={"RoughOut": "1"})
        m.out(base_color=(n, ""), roughness=(n, "RoughOut"), metallic=0.12)
        m.done("nanite")
        done.append("steel")
    m = Maker("M_HoopsBall", "ball 1")
    if not m.kept:
        m.out(base_color=(m.picture("Picture", "T_ball_color", 0), "RGB"), normal=(m.picture("Relief", "T_ball_normal", 300, "normal"), "RGB"), roughness=0.72, specular=0.35)
        m.done("nanite")
        done.append("ball")
    m = Maker("M_HoopsCord", "cord 1")
    if not m.kept:
        m.out(base_color=(m.node("Constant3Vector", -400, 0, constant=unreal.LinearColor(0.80, 0.78, 0.72, 1)), ""), roughness=0.9, specular=0.2)
        m.done("instanced_static_meshes")
        done.append("cord")
    clear = {"blend_mode": unreal.BlendMode.BLEND_TRANSLUCENT, "shading_model": unreal.MaterialShadingModel.MSM_UNLIT}
    for name, code in (("M_HoopsAim", "return 0.95;"), ("M_HoopsRing", "float r = length(UV - 0.5) * 2; float e = max(fwidth(r), 1e-4); return Told.a * saturate((r - 0.84) / e) * saturate((0.98 - r) / e);")):
        m = Maker(name, code, **clear)
        if m.kept:
            continue
        from live_city_setup import _to_the_eye
        told = m.told("Told", 0, 0, unreal.LinearColor(1, 1, 1, 0.8))
        n = m.custom(code, {"Told": (told, "RGBA"), "UV": (m.node("TextureCoordinate", -900, 300), "")}, returns="1")
        ink = told
        if name == "M_HoopsAim":
            # (Each dot has a dark edge: white ones were not to be seen against a bright sky.)
            ink = m.custom("return lerp(float3(0.004, 0.006, 0.012), Told.rgb, smoothstep(0.58, 0.72, dot(normalize(N), normalize(V))));",
                           {"Told": (told, "RGBA"), "N": (m.node("VertexNormalWS", -900, 420), ""), "V": (m.node("CameraVectorWS", -900, 520), "")})
        m.out(emissive_color=(_to_the_eye(m.mat, ink), ""), opacity=(n, ""))
        m.done(*(("instanced_static_meshes",) if name == "M_HoopsAim" else ()))
        done.append(name)
    m = Maker("M_HoopsShoe", SHOE_HLSL + "calm 1")
    if not m.kept:
        share, relief, life = m.picture("Picture", "T_shoe_court_high_c", 0, "numbers"), m.picture("Relief", "T_shoe_court_high_n", 260, "normal"), m.picture("Life", "T_shoe_court_high_m", 520, "numbers")
        ports = {"Share": (share, "RGB"), "Light": (share, "A")}
        for i, (n, at) in enumerate(zip("ABCD", DYE_SHOE)):
            told = m.told(f"Dye{n}", at, 800 + i * 160)
            ports[n] = (told, "")
            if n == "A":
                ports["On"] = (told, "A")
            ports[f"Own{n}"] = (m.node("VectorParameter", -1300, 800 + i * 160, parameter_name=f"Own{n}", default_value=unreal.LinearColor(0.8, 0.8, 0.8, 1)), "")
        n = m.custom(SHOE_HLSL, ports)
        # (The leather's grain at its whole height glittered: a shoe is a few dozen pixels, its grain far less than one.)
        calm = m.custom("return normalize(float3(N.xy * 0.45, N.z));", {"N": (relief, "RGB")})
        gloss = m.custom("return max(lerp(M.g, 0.3, M.b * 0.8), 0.3);", {"M": (life, "RGB")}, returns="1")
        m.out(base_color=(n, ""), normal=(calm, ""), ambient_occlusion=(life, "R"), roughness=(gloss, ""), specular=0.3)
        m.done("skeletal_mesh")
        done.append("shoe")
    return done


def shoe_look(design: str):
    """The material of one design, in its first colours for whoever is not dyed (people_setup.dress_person)."""
    folder, name = f"{FOLDER}/Looks", f"MI_shoe_{design}"
    mi, mel = _have(f"{folder}/{name}"), unreal.MaterialEditingLibrary
    if mi is None:
        mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mi, _have(f"{FOLDER}/M_HoopsShoe"))
    for slot, end in (("Picture", "c"), ("Relief", "n"), ("Life", "m")):
        mel.set_material_instance_texture_parameter_value(mi, slot, _have(f"{FOLDER}/Pictures/T_shoe_{design}_{end}"))
    for n, colour in zip("ABCD", json.loads((FILES / "shoes/ways.json").read_text())[design][0]):
        mel.set_material_instance_vector_parameter_value(mi, f"Own{n}", unreal.LinearColor(*linear(colour), 1))
    mel.update_material_instance(mi)
    _lib().save_loaded_asset(mi, only_if_is_dirty=False)
    return mi


def import_players() -> tuple[list[dict], dict[str, str]]:
    import people_setup
    people = FILES / "people"
    there = {p.stem for p in people.glob("*_hoops.glb")} if people.exists() else set()
    if not there:
        unreal.log_warning(f"Kerbside basketball: nobody in {people}; the courts are yours alone")
        return [], {}
    players = players_of(json.loads(WARDROBE.read_text()), json.loads((FILES / "shoes/ways.json").read_text()), there)
    inside = {p["name"]: p["mesh"] for p in json.loads((Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/people.json").read_text())["people"]}
    meshes = {}
    for p in players:
        bones = BONES["f" if p["female"] else "m"] if p["new"] else p["of"]
        if bones not in inside:
            unreal.log_warning(f"Kerbside basketball: {bones} is not in the project; {p['name']} is left out")
            continue
        skeleton = _lib().load_asset(inside[bones].split(".")[0]).get_editor_property("skeleton")
        look = people_setup.import_look(people / f"{p['name']}.glb", bones, skeleton, folder=f"{FOLDER}/People/{p['name']}", pictures_of=p["name"] if p["new"] else None)
        meshes[p["name"]] = look["mesh"]
        unreal.log(f"Kerbside basketball: {p['name']} is in ({look['levels']} levels)")
        unreal.SystemLibrary.collect_garbage()
    return players, meshes


def install() -> dict:
    done = {"pictures": import_pictures(), "sounds": import_sounds(), "models": import_models(), "materials": make_materials()}
    players, meshes = import_players()
    config = Path(unreal.Paths.project_dir()) / "Config/DefaultGame.ini"
    config.write_text(managed(config.read_text() if config.exists() else "", config_block(players, meshes)))
    done["players"] = sorted(meshes)
    unreal.log(f"Kerbside basketball: {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
