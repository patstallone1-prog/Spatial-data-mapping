"""Compiles the Unreal materials' shader text (skins.py, grass_setup.py) with the engine's own shader
compiler, without starting Unreal: a second instead of the editor's sixteen gigabytes.

    python tools/unreal/check_shaders.py [--engine "/Volumes/.../UE_5.8/Engine"]

It wraps each Custom node's code as the material editor does (its inputs as arguments, a texture's
sampler beside it) and compiles it as a pixel shader. It says whether the text is a shader; what it
looks like, and whether the nodes are wired to it, only the editor shows. Exit 1 on an error, 2
where the engine or a C++ compiler is not on this machine.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENGINES = (os.environ.get("KERBSIDE_UNREAL_ENGINE", ""), "/Volumes/HP P700 1/UnrealEngine/UE_5.8/Engine", "/Users/Shared/Epic Games/UE_5.8/Engine")
MAIN = r"""
#include "ShaderConductor/ShaderConductor.hpp"
#include <cstdio>
#include <fstream>
#include <sstream>
using namespace ShaderConductor;
int main(int n, char** v) {
  int bad = 0;
  for (int i = 1; i < n; ++i) {
    std::ifstream f(v[i]); std::stringstream s; s << f.rdbuf(); std::string t = s.str();
    Compiler::SourceDesc d{}; d.source = t.c_str(); d.fileName = v[i]; d.entryPoint = "main"; d.stage = ShaderStage::PixelShader;
    Compiler::Options o{}; Compiler::TargetDesc g{}; g.language = ShadingLanguage::Hlsl; g.version = "60";
    auto r = Compiler::Compile(d, o, g);
    if (r.errorWarningMsg.Size()) fwrite(r.errorWarningMsg.Data(), 1, r.errorWarningMsg.Size(), stdout);
    if (r.hasError) { bad = 1; printf("\nFAILED %s\n", v[i]); }
  }
  return bad;
}
"""
PRE = "#define Texture2DSampleGrad(t, s, u, x, y) t.SampleGrad(s, u, x, y)\n#define Texture2DSample(t, s, u) t.Sample(s, u)\nstruct Seen { float4 SvPosition; float3 WorldPosition_CamRelative; };\n" \
      "struct Looks { row_major float4x4 TranslatedWorldToClip; row_major float4x4 ViewToClip; float4 ViewSizeAndInvSize; };\nStructuredBuffer<Looks> LooksAt;\n#define ResolvedView LooksAt[0]\n" \
      "float3 TransformLocalVectorToWorld(Seen Parameters, float3 Way) { return Way; }\n"


def shaders() -> dict[str, str]:
    """Each Custom node's code as a whole pixel shader."""
    sys.path.insert(0, str(HERE))
    import grass_setup as grass
    import ground_setup as ground
    import overhead_wire as overhead
    import quixel_trees as quixel
    import skins
    import surfaces_setup as surfaces

    def whole(body, inputs, outputs, uses_parameters=False):
        args, decl, call, fields = [], [], [], []
        for name, kind in inputs.items():
            if kind == "texture":
                args += [f"Texture2D {name}", f"SamplerState {name}Sampler"]
                decl += [f"Texture2D g{name};", f"SamplerState g{name}Sampler;"]
                call += [f"g{name}", f"g{name}Sampler"]
            else:
                args.append(f"float{kind} {name}")
                fields.append(f"float{kind} g{name};")
                # (Something that differs from pixel to pixel, so nothing is worked out beforehand.)
                call.append(f"g{name} * p.x")
        if uses_parameters:
            args.append("Seen Parameters")
            call.append("seen")
        for name, kind in outputs.items():
            args.append(f"out float{kind} {name}")
            call.append(f"o{name}")
        held = "".join(f"float{k} o{n}; " for n, k in outputs.items())
        total = " + ".join(["dot(c, 1.0)"] + [f"dot(o{n}, 1.0)" if k else f"o{n}" for n, k in outputs.items()])
        return (PRE + "\n".join(decl) + "\ncbuffer Held { " + " ".join(fields) + " };\nfloat3 node(" + ", ".join(args) + ") {\n" + body
                + "\n}\nfloat4 main(float4 p : COLOR0, float4 at : SV_Position) : SV_Target { Seen seen; seen.SvPosition = at; seen.WorldPosition_CamRelative = p.xyz; " + held
                + f"float3 c = node({', '.join(call)}); return {total}; }}\n")
    look = {"Base": 3, "Rough": "", "W": 3, "Rel": 3, "N": 3, "Side": "", "K": 4, "Mean": 4, "S": 4, "Fin": 4, "Bare": 4, "Walk": "",
            "Photo": "texture", "Relief": "texture", "Weather": "texture"}
    tuft = {**{f"U{k}": 2 for k in range(6)}, **{n: "" for n in grass.SOD_DATA}, "Wind": 4, "Walker": 4, "Time": "", "WorldPos": 3, "Eye": 3}
    ground_look = {"Base": 3, "Rough": "", "W": 3, "N": 3, "Side": "", "TileCm": "", "Detail": "", "Relief": "", "Finish": "", "Gain": 3, "Lift": 3, "Mean": 3, "Photo": "texture", "Bump": "texture"}
    tree = {"Base": 3, "Bump": 3, "Shade": 3, "N": 3, "T": 3}
    return {
        "ground": whole(ground.GRAIN_HLSL, ground_look, {"NormalOut": 3, "RoughOut": ""}),
        "ground_paint": whole(ground.GROUND_HLSL.replace("return float4(Own", "return (float3)(Own"), {"Own": 3, "Rvt": 3, "OwnRough": "", "RvtRough": "", "Z": "", "Nz": "", "Held": "", "OwnNormal": 3, "RvtNormal": 3,
                                                 "H0": "", "H1": "", "H2": "", "H3": "", "H4": ""}, {"NormalOut": 3}, uses_parameters=True).replace("(float3)(Own * (1.0 - share) + Rvt * over, saturate(rough))", "Own * (1.0 - share) + Rvt * over + saturate(rough)"),
        "tree_leaf": whole(quixel.LEAF_HLSL, {**tree, "Tint": 3}, {"NormalOut": 3, "Through": 3}),
        "tree_bark": whole(quixel.BARK_HLSL, {**tree, "Side": ""}, {"NormalOut": 3}),
        "tree_sway": whole(quixel.WPO_HLSL, {"Sway": 2, "Wind": 4, "Leaf": "", "Own": "", "Time": "", "WorldPos": 3}, {}),
        "skin": whole(skins.SKIN_HLSL, look, {"NormalOut": 3, "RoughOut": ""}),
        "overhead_corner": whole(overhead.CORNER_HLSL, {"UV": 2, "P": 3}, {"Mid": 3}, uses_parameters=True),
        "overhead_share": whole(overhead.SHARE_HLSL, {"Mid": 3, "P": 3, "Weight": ""}, {}),
        "home": whole(surfaces.HOME_HLSL, {"Boxes": "texture", "Count": "", "Origin": 4, "P": 3, "Sides": "texture", "Look": 4}, {"Gray": ""}),
        "wire": whole(surfaces.WIRE_HLSL, {"UV": 2, "W": 3, "Eye": 3, "Nrm": 3}, {}),
        "grass_tuft": whole(grass.GRASS_WPO, tuft, {"Face": 3, "Sheet": 3, "Look": 4}),
        "grass_colour": whole(grass.GRASS_COLOUR, {"Sheet": 3, "Look": 4, "Ink": "texture"}, {"Through": 3, "Seen": ""}, uses_parameters=True),
    }


def engine(asked: str | None = None) -> Path | None:
    for root in (asked, *ENGINES):
        if root and (Path(root) / "Binaries/ThirdParty/ShaderConductor/Mac/libShaderConductor.dylib").exists():
            return Path(root)
    return None


def check(root: Path) -> tuple[bool, str]:
    library = root / "Binaries/ThirdParty/ShaderConductor/Mac"
    with tempfile.TemporaryDirectory() as at:
        work = Path(at)
        (work / "main.cpp").write_text(MAIN)
        built = subprocess.run(["clang++", "-std=c++17", "-I", str(root / "Source/ThirdParty/ShaderConductor/ShaderConductor/Include"), str(work / "main.cpp"),
                                str(library / "libShaderConductor.dylib"), f"-Wl,-rpath,{library}", "-o", str(work / "check")], capture_output=True, text=True)
        if built.returncode:
            return False, built.stderr
        files = []
        for name, text in shaders().items():
            files.append(work / f"{name}.hlsl")
            files[-1].write_text(text)
        ran = subprocess.run([str(work / "check"), *map(str, files)], capture_output=True, text=True)
        return ran.returncode == 0, ran.stdout


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--engine")
    root = engine(p.parse_args(argv).engine)
    if not root or not shutil.which("clang++"):
        print("no Unreal engine or no clang++ on this machine: nothing checked")
        return 2
    good, said = check(root)
    print(said.strip() or f"{', '.join(shaders())}: compiled")
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
