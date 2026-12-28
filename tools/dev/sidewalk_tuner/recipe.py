"""The sidewalk's look as a set of numbers a slider can hold.

The recipe is Unreal's own (tools/unreal/ground_setup.py SQUARES_HLSL, which follows the page's
module 02 word for word). It is read from there, never copied: each slider names the text of that
recipe it stands in for, so at the sliders' defaults the recipe is the game's, number for number,
and a slider whose text has gone from the recipe stops the editor instead of doing nothing.

Only how the concrete looks. The squares' size, where their lines run, the turns, the kerb and
every height are not here, and ``check_looks_only`` holds that.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

SETUP = Path(__file__).resolve().parents[2] / "unreal" / "ground_setup.py"

#: (key, group, label, at the low end, at the high end, lowest, highest, step, the game's, off)
#: ``off``: what it is while its group is switched off.
SLIDERS = [
    ("bright", "Color", "Brightness", "darker", "lighter", 0.4, 1.6, 0.01, 0.92, 1.0),
    ("warm", "Color", "Warmth", "cooler", "warmer", -1.0, 1.0, 0.01, 0.21, 0.0),
    ("pink", "Color", "Pink or green", "greener", "pinker", -1.0, 1.0, 0.01, -0.07, 0.0),
    ("sat", "Color", "Color strength", "grey", "vivid", 0.0, 3.0, 0.01, 0.86, 1.0),
    ("tan", "Square to square", "Tan squares", "none", "many", 0.0, 0.9, 0.01, 0.19, 0.0),
    ("tancolor", "Square to square", "How tan they are", "like the rest", "deep tan", 0.0, 4.0, 0.05, 0.95, 0.0),
    ("tanlight", "Square to square", "How light they are", "darker", "lighter", -0.2, 0.25, 0.005, 0.005, 0.0),
    ("contrast", "Square to square", "Light and dark contrast", "all alike", "patchwork", 0.0, 5.0, 0.05, 1.35, 0.0),
    ("own", "Square to square", "Odd ones out", "none", "strong", 0.0, 1.0, 0.01, 0.08, 0.0),
    ("vary", "Square to square", "Warm and cool mix", "all alike", "mixed", 0.0, 0.5, 0.005, 0.02, 0.0),
    ("kin", "Square to square", "Neighbors match", "random", "in patches", 0.0, 1.0, 0.01, 0.54, 0.55),
    ("fresh", "Square to square", "Replaced squares", "none", "many", 0.0, 0.5, 0.01, 0.0, 0.0),
    ("freshtone", "Square to square", "Replaced square shade", "darker", "paler", 0.5, 1.6, 0.01, 1.2, 1.2),
    ("age", "Weathering", "Age", "newly laid", "very old", -1.0, 1.0, 0.01, 0.49, -1.0),
    ("agetone", "Weathering", "Darkening with age", "none", "strong", 0.0, 4.0, 0.05, 1.45, 0.0),
    ("fade", "Weathering", "Fading to grey", "none", "strong", 0.0, 1.0, 0.01, 0.33, 0.0),
    ("blotch", "Weathering", "Blotches", "none", "strong", 0.0, 0.7, 0.01, 0.14, 0.0),
    ("blotchsize", "Weathering", "Blotch size", "small", "large", 0.3, 4.0, 0.05, 1.05, 1.0),
    ("stain", "Weathering", "Stains and spills", "none", "strong", 0.0, 0.5, 0.01, 0.13, 0.0),
    ("grime", "Weathering", "Grimy squares", "none", "strong", 0.0, 0.7, 0.01, 0.22, 0.0),
    ("pale", "Weathering", "Pale worn patches", "none", "strong", 0.0, 0.5, 0.01, 0.05, 0.0),
    ("gum", "Weathering", "Gum and drip spots", "none", "many", 0.0, 3.0, 0.05, 1.05, 0.0),
    ("gumsize", "Weathering", "Spot size", "small", "large", 0.4, 2.0, 0.05, 1.0, 1.0),
    ("cracks", "Cracks", "How many", "none", "many", 0.0, 5.0, 0.05, 1.0, 0.0),
    ("crackwidth", "Cracks", "Thickness", "hairline", "thick", 0.3, 5.0, 0.05, 1.05, 1.0),
    ("crackdark", "Cracks", "Darkness", "faint", "black", 0.0, 1.0, 0.01, 0.8, 0.0),
    ("crackstain", "Cracks", "Stained edges", "none", "strong", 0.0, 0.9, 0.01, 0.32, 0.0),
    ("ragged", "Cracks", "Raggedness", "straight", "jagged", 0.0, 2.5, 0.05, 1.3, 1.0),
    ("shatter", "Cracks", "Shattered squares", "none", "many", 0.0, 0.4, 0.002, 0.032, 0.0),
    ("detail", "Texture", "Concrete grain", "smooth", "coarse", 0.0, 3.0, 0.05, 1.15, 0.0),
    ("grainsize", "Texture", "Grain size", "fine", "large", 60.0, 600.0, 5.0, 245.0, 240.0),
    ("relief", "Texture", "Grain shading", "flat", "rough", 0.0, 3.0, 0.05, 0.65, 0.0),
    ("speck", "Texture", "Sand specks", "none", "strong", 0.0, 1.5, 0.01, 0.05, 0.0),
    ("broom", "Texture", "Broom strokes", "none", "strong", 0.0, 1.0, 0.01, 0.0, 0.0),
    ("rough", "Texture", "Shine", "matte", "polished", 0.0, 0.7, 0.01, 0.13, 0.12),
    ("linedark", "Dividing lines", "Darkness", "invisible", "black", 0.0, 1.0, 0.01, 0.43, 0.0),
    ("linevary", "Dividing lines", "Difference line to line", "all alike", "mixed", 0.0, 0.8, 0.01, 0.14, 0.0),
    ("linewidth", "Dividing lines", "Drawn thickness (mm)", "thin", "thick", 2.0, 40.0, 0.5, 11.0, 11.0),
    ("linesoft", "Dividing lines", "Softness", "crisp", "blurred", 0.0, 0.05, 0.001, 0.001, 0.0),
    ("linedirt", "Dividing lines", "Dirt beside the lines", "none", "strong", 0.0, 0.8, 0.01, 0.23, 0.0),
    ("moss", "Dividing lines", "Moss in the lines", "none", "strong", 0.0, 2.0, 0.05, 1.0, 0.0),
]
#: Groups with no switch of their own: a sidewalk always has some color.
ALWAYS = ("Color",)

#: (the recipe's text, the same with the sliders' numbers in it). Each must stand there once. When a
#: look is put in the game its numbers go in ground_setup.py, here on the left, in the sliders' ninth
#: column, and in the page's module 02 (NEAR_SURFACE.walkLook).
CUTS = [
    ("lerp(0.0120, 0.1650, hurt)", "K_cracks * lerp(0.0120, 0.1650, hurt)"),
    ("step(1.0 - 0.0320 * hurt, odd)", "step(1.0 - K_shatter * hurt, odd)"),
    ("at + 0.169 * smoothstep", "at + K_ragged * 0.13 * smoothstep"),
    ("+ 0.039 * (float2(kbCkN(ground * 19.0", "+ K_ragged * 0.03 * (float2(kbCkN(ground * 19.0"),
    ("+ 0.0117 * (float2(kbCkN(ground * 83.0", "+ K_ragged * 0.009 * (float2(kbCkN(ground * 83.0"),
    ("half_ = lerp(0.00084, 0.00315,", "half_ = K_crackwidth * lerp(0.0008, 0.0030,"),
    ("float T = lerp((H1 + H2 + H3) / 3.0, Kin, 0.54);", "float T = lerp((H1 + H2 + H3) / 3.0, Kin, K_kin);"),
    ("step(0.81, lerp(H4, Kin, 0.324))", "step(1.0 - K_tan, lerp(H4, Kin, 0.6 * K_kin))"),
    ("lerp(lerp(0.57725, 0.75275, T), lerp(0.6025, 0.7375, T), Buff)",
     "lerp(0.665 + 0.13 * (T - 0.5) * K_contrast, 0.665 + K_tanlight + 0.1 * (T - 0.5) * K_contrast, Buff)"),
    ("lerp(float3(1.05746, 1.0049, 0.89723), float3(1.09143, 1.0049, 0.82469), Buff)",
     "(lerp(float3(1.035, 1.0, 0.94), float3(1.035, 1.0, 0.94) + K_tancolor * float3(0.035, 0.0, -0.08), Buff)"
     " * float3(1.0 + 0.12 * K_warm + 0.05 * K_pink, 1.0 - 0.07 * K_pink, 1.0 - 0.2 * K_warm + 0.05 * K_pink))"),
    ("(H5 - 0.5) * 0.02", "(H5 - 0.5) * K_vary"),
    ("float3 C = pow(saturate(L * Tn), 2.2) * 0.6808;", "float3 C = pow(saturate(L * Tn), 2.2) * 0.74 * K_bright;"),
    ("float2(0.0055, 0.0055)", "float2(0.0005 * K_linewidth, 0.0005 * K_linewidth)"),
    ("(HalfG - D) / (PxG + 0.001) + 0.5", "(HalfG - D) / (PxG + K_linesoft) + 0.5"),
    ("(0.43 + 0.14 * (D.x <= D.y ? Jhx : Jhy))", "min(K_linedark + K_linevary * (D.x <= D.y ? Jhx : Jhy), 1.0)"),
    ("float2 P = W.xy * 0.01;", "float3 Clean = C; float2 P = W.xy * 0.01;"),
    ("* 1.3 + 0.34)", "* 1.3 - 0.15 + K_age)"),
    ("wx.F(P * 2.762) * 0.55 + wx.N(P * 0.8857 + 31.7) * 0.45",
     "wx.F(P * 2.9 / K_blotchsize) * 0.55 + wx.N(P * 0.93 / K_blotchsize + 31.7) * 0.45"),
    ("min(0.14 * Blotch + 0.13 * Spill + 0.23 * Joint + 0.22 * Grime, 0.6565)",
     "min(K_blotch * Blotch + K_stain * Spill + K_linedirt * Joint + K_grime * Grime,"
     " clamp(0.62 * (K_blotch + K_stain + K_linedirt + K_grime) / 0.68, 0.62, 0.92))"),
    ("lerp(1.1675, 0.7325, smoothstep", "lerp(0.95 + 0.15 * K_agetone, max(0.95 - 0.15 * K_agetone, 0.1), smoothstep"),
    ("0.33 * Old);", "K_fade * Old);"),
    ("float3(0.9458, 0.8917, 0.805), Spill)", "float3(0.95, 0.9, 0.82), Spill * K_stain / 0.12)"),
    ("(1.0 + 0.05 * Pale)", "(1.0 + K_pale * Pale)"),
    ("(1.0 + 0.08 * (wx.H(Id + 63.1) - 0.5))", "(1.0 + K_own * (wx.H(Id + 63.1) - 0.5))"),
    ("wx.Spot(P, 0.42, 0.012, 0.034, lerp(0.084, 0.4725, Age), px)",
     "wx.Spot(P, 0.42, 0.012 * K_gumsize, 0.034 * K_gumsize, K_gum * lerp(0.08, 0.45, Age), px)"),
    ("wx.Spot(P + 13.7, 0.17, 0.004, 0.01, lerp(0.105, 0.525, Age), px)",
     "wx.Spot(P + 13.7, 0.17, 0.004 * K_gumsize, 0.01 * K_gumsize, K_gum * lerp(0.1, 0.5, Age), px)"),
    ("Wide) * Zone * (", "Wide) * K_moss * Zone * ("),
    ("float Hurt = saturate(",
     "C = lerp(C, Clean * K_freshtone, 0.85 * step(1.0 - K_fresh, wx.H(Id + 211.7)));\nfloat Hurt = saturate("),
    ("(1.0 - 0.8 * Crack.x) * (1.0 - 0.32 * Crack.y)", "(1.0 - K_crackdark * Crack.x) * (1.0 - K_crackstain * Crack.y)"),
    ("0.1 * Crack.x, 0.6, 0.97)", "0.1 * Crack.x, min(0.6, Rough), 0.97)"),
    ("C *= 1.0 + 0.05 * (wx.H(floor(P * 260.0)) - 0.5)", "C *= 1.0 + K_speck * (wx.H(floor(P * 260.0)) - 0.5)"),
    (".xxx, C, 0.86);\n",
     ".xxx, C, K_sat);\nC = max(C, float3(0.0, 0.0, 0.0))"
     " * (1.0 + K_broom * (wx.N(float2(P.x * 230.0, P.y * 2.0)) - 0.5) * (1.0 - smoothstep(0.003, 0.016, px)));\n"),
]

#: The recipe's lines that say where things are. None of the cuts may touch one.
LOCKED = (
    "const float M = 0.9144;",
    "float2 G = UV.x < 2000.0 ? UV + round(Block) * 32.0 : float2(UV.x - 2048.0, UV.y);",
    "float2 Id = floor(G), Fr = G - Id;",
    "float2 Jn = Id + step(0.5, Fr);",
    "float2 Wob = float2(0.0025 * sin(G.y * M * 5.1 + Jhx * 6.283) + 0.0012 * sin(G.y * M * 23.0 + Jhx * 17.0),",
    "float2 D = max(min(Fr, 1.0 - Fr) * M + Wob, float2(0.0, 0.0));",
)


def game_recipe() -> str:
    """SQUARES_HLSL as ground_setup.py has it now (read, not imported: that file needs Unreal)."""
    text: dict[str, str] = {}

    def value(node: ast.expr) -> str:
        if isinstance(node, ast.BinOp):
            return value(node.left) + value(node.right)
        if isinstance(node, ast.Name):
            return text[node.id]
        return ast.literal_eval(node)

    for node in ast.parse(SETUP.read_text()).body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            name = node.targets[0].id
            if name in ("CRACK_HLSL", "SQUARES_HLSL"):
                text[name] = value(node.value)
    return text["SQUARES_HLSL"]


def check_looks_only(recipe: str) -> None:
    for line in LOCKED:
        if recipe.count(line) != 1:
            raise ValueError(f"the recipe no longer says where the squares are as expected: {line}")


def with_sliders(recipe: str) -> str:
    """The recipe with every slider's number as K_<key>."""
    check_looks_only(recipe)
    for old, new in CUTS:
        if recipe.count(old) != 1:
            raise ValueError(f"the recipe has this {recipe.count(old)} times, not once: {old}")
        recipe = recipe.replace(old, new)
    check_looks_only(recipe)
    used = set(re.findall(r"\bK_(\w+)", recipe))
    # (These four act after the recipe, in the photograph's grain and the light: the page's own.)
    missing = {s[0] for s in SLIDERS} - used - {"detail", "grainsize", "relief", "rough"}
    if missing or used - {s[0] for s in SLIDERS}:
        raise ValueError(f"sliders that do nothing, or numbers with no slider: {missing or used}")
    return recipe


def baked(values: dict[str, float]) -> str:
    """The recipe with chosen numbers written in: what goes back into ground_setup.py."""
    numbers = {s[0]: float(values.get(s[0], s[8])) for s in SLIDERS}
    return re.sub(r"\bK_(\w+)", lambda m: f"({numbers[m.group(1)]:.5f})", with_sliders(game_recipe()))


def glsl(recipe: str, name: str) -> str:
    """The recipe in the browser's language, as ``vec3 name(...)`` with its helpers' names ending in it."""
    helpers, body = recipe.split("} wx;", 1)
    for gone in ("struct FKbCracks {", "} ck;", "struct FKbWx {"):
        helpers = helpers.replace(gone, "")
    body = body.replace("fwidth(UV) * M", "Px").replace("[branch] ", "")
    out = helpers + (f"vec3 {name}(float2 UV, float2 Block, float3 Tint, float Rough, float3 W, float3 N,"
                     f" float Squares, float2 Px, out float RoughOut) {{") + body + "}\n"
    out = re.sub(r"\b(?:ck|wx)\.", "", out)
    out = out.replace("dot(C, float3(0.2126, 0.7152, 0.0722)).xxx", "float3(dot(C, float3(0.2126, 0.7152, 0.0722)))")
    out = re.sub(r"(pow\((?:saturate\(L \* Tn\)|0\.665 \* float3\([^)]*\))), 2\.2\)", r"\1, float3(2.2))", out)
    for old, new in (("float2", "vec2"), ("float3", "vec3"), ("float4", "vec4"), ("frac", "fract"), ("lerp", "mix"),
                     ("fmod", "mod"), ("atan2", "atan")):
        out = re.sub(rf"\b{old}\b", new, out)
    return re.sub(r"\b(kbCkH|kbCkN|kbCracks|H|N|F|Spot)\(", rf"{name}_\1(", out)


def page_data() -> dict:
    game = game_recipe()
    return {
        "sliders": [dict(zip(("key", "group", "label", "low", "high", "min", "max", "step", "game", "off"), s, strict=True))
                    for s in SLIDERS],
        "always": list(ALWAYS),
        "tuned": glsl(with_sliders(game), "tuned"),
        "game": glsl(game, "game"),
    }
