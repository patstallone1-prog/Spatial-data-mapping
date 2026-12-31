"""Install repo-owned runtime into an existing project, preserving user-owned files.

Generates configuration and mechanically copies versioned plugin/source files. Every
subsequent install refuses to overwrite edits to previously installed source files.
No Epic/EOS credentials are copied. Existing maps/content are never removed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BEGIN = "; BEGIN KERBSIDE MANAGED RUNTIME"
END = "; END KERBSIDE MANAGED RUNTIME"

#: (Ray tracing off: Lumen here traces in software, so the ray tracing copy of every mesh was
#: built and held for nothing -- on a 16 GB Mac, memory the city itself needed. Motion blur off, as
#: the app has none: at a low frame rate it smeared the whole street.
#: MegaLights off with it: it traces in hardware only, so it lit nothing here, wrote so in red over
#: the street, and had three hundred lamps each cast a shadow of its own the plain way.)
ENGINE_CONFIG = """[/Script/EngineSettings.GameMapsSettings]
GlobalDefaultGameMode=/Script/KerbsideWorld.KerbsideGameMode

[/Script/Engine.RendererSettings]
r.AllowStaticLighting=False
r.GenerateMeshDistanceFields=True
r.DynamicGlobalIlluminationMethod=1
r.ReflectionMethod=1
r.Shadow.Virtual.Enable=1
r.Lumen.HardwareRayTracing=False
r.VirtualTextures=True
r.MegaLights.EnableForProject=False
r.DefaultFeature.AutoExposure=True
r.DefaultFeature.AutoExposure.ExtendDefaultLuminanceRange=True
r.RayTracing=False
r.RayTracing.RayTracingProxies.ProjectEnabled=False
r.DefaultFeature.MotionBlur=False

[/Script/Engine.PhysicsSettings]
DefaultGravityZ=-980.0
bSubstepping=True
MaxSubstepDeltaTime=0.008333333
MaxSubsteps=8

; Even frames (docs/157-even-frames.md): what a frame may spend, in milliseconds, on tiles being
; read, put into the world and taken out of it, and on clearing memory. What does not fit waits
; for the next frame, behind the tile's far stand-in, which is always there.
[/Script/Engine.StreamingSettings]
s.AsyncLoadingTimeLimit=2.5
s.PriorityAsyncLoadingExtraTime=2.0
s.LevelStreamingActorsUpdateTimeLimit=2.0
s.PriorityLevelStreamingActorsUpdateExtraTime=2.0
s.LevelStreamingComponentsRegistrationGranularity=4
s.LevelStreamingComponentsUnregistrationGranularity=4
s.UnregisterComponentsTimeLimit=1.0
s.UseBackgroundLevelStreaming=True
; Squares left behind are cleared from memory four at a time, not one by one (docs/157).
s.ForceGCAfterLevelStreamedOut=False
s.ContinuouslyIncrementalGCWhileLevelsPendingPurge=4

[/Script/Engine.GarbageCollectionSettings]
gc.IncrementalBeginDestroyEnabled=True
gc.CreateGCClusters=True

[ConsoleVariables]
gc.AllowIncrementalReachability=1
gc.AllowIncrementalGather=1
gc.IncrementalReachabilityTimeLimit=0.002
gc.IncrementalGatherTimeLimit=0.002
; Cleared though files are being read: in a city something always is, and the engine waited for that to end. Seventy
; squares stood in memory where seventeen were in the city (2026-12-27).
gc.PerformGCWhileAsyncLoading=1
wp.Runtime.BlockOnSlowStreaming=0
wp.Runtime.MaxLoadingStreamingCells=2
; The light's map of shapes is not begun again while a shape near by has only its coarsest version: with the store of
; shapes full the finer ones never come, and the hill streets stood at 13 frames a second for it (docs/203).
r.AOGlobalDistanceField.RecacheClipmapsWithPendingStreaming=0
r.PSOPrecaching=1
r.PSOPrecache.ProxyCreationWhenPSOReady=1
"""
INPUT_CONFIG = """[/Script/Engine.InputSettings]
+AxisMappings=(AxisName="KerbsideForward",Scale=1.0,Key=W)
+AxisMappings=(AxisName="KerbsideForward",Scale=-1.0,Key=S)
+AxisMappings=(AxisName="KerbsideForward",Scale=1.0,Key=Up)
+AxisMappings=(AxisName="KerbsideForward",Scale=-1.0,Key=Down)
+AxisMappings=(AxisName="KerbsideRight",Scale=1.0,Key=D)
+AxisMappings=(AxisName="KerbsideRight",Scale=-1.0,Key=A)
+AxisMappings=(AxisName="KerbsideRight",Scale=1.0,Key=Right)
+AxisMappings=(AxisName="KerbsideRight",Scale=-1.0,Key=Left)
+AxisMappings=(AxisName="KerbsideYaw",Scale=1.0,Key=MouseX)
+AxisMappings=(AxisName="KerbsidePitch",Scale=-1.0,Key=MouseY)
"""

#: Read by the game alone, when it is started with -CustomConfig=KerbsidePlay (launch_macos.py), never by the editor or its scripts.
#: The engine's list of every file in the project took 1.5 GB, and the game waited for it at its start: the map names the files it
#: wants, and reads its own actors by itself. The second file is as needed as the first: with no such list, the engine's asset
#: manager reads the whole of /Game itself, looking for labels that only packaging uses. (Leaving the tiles out of the list by the
#: engine's own filter, BlacklistPackagePathScanFilters, did nothing in a game: tried 2026-12-28.)
PLAY = "KerbsidePlay"
PLAY_CONFIG = {"DefaultEngine.ini": """[AssetRegistry]
EditorGameScansAR=False
""", "DefaultGame.ini": """[/Script/Engine.AssetManagerSettings]
!PrimaryAssetTypesToScan=ClearArray
"""}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def managed_config(text: str, block: str) -> str:
    if BEGIN in text:
        start = text.index(BEGIN)
        if END not in text[start:]:
            raise ValueError("Malformed managed config; refusing to overwrite")
        stop = text.index(END, start) + len(END)
        text = text[:start] + text[stop:]
    return text.rstrip() + "\n\n" + BEGIN + "\n" + block.rstrip() + "\n" + END + "\n"


def engine_config(text: str) -> str:
    """A plugin update must not reset a successfully imported city to OpenWorld."""
    block = ENGINE_CONFIG
    if BEGIN in text and END in text:
        previous = text.split(BEGIN, 1)[1].split(END, 1)[0]
        maps = [line for line in previous.splitlines() if any(
            line.startswith(key + "=/Game/KerbsideRuntime/")
            for key in ("GameDefaultMap", "EditorStartupMap"))]
        if maps:
            block += "\n[/Script/EngineSettings.GameMapsSettings]\n" + "\n".join(maps) + "\n"
    return block


def optional_plugins(env: dict | None = None) -> tuple[list[str], list[str]]:
    """(repo plugins to copy, engine plugins to enable) beyond the base runtime, each opt-in: a
    project that lists a plugin its engine does not have will not open.

    KERBSIDE_CROWD=1: the KerbsideCrowd plugin (ZoneGraph lanes, Smart Object spots; it enables
    ZoneGraph, SmartObjects, StateTree and Mass itself). KERBSIDE_CESIUM_PLUGIN=1: Cesium for
    Unreal, once it is installed in the engine (Fab / Epic launcher).
    """
    env = os.environ if env is None else env
    copy = ["KerbsideCrowd"] if env.get("KERBSIDE_CROWD") == "1" else []
    enable = list(copy) + (["CesiumForUnreal"] if env.get("KERBSIDE_CESIUM_PLUGIN") == "1" else [])
    return copy, enable


#: "KerbsideWater 2.cpp": what iCloud calls its other version of a file rewritten while it synced.
NUMBERED = re.compile(r"^(?P<stem>.+) \d+(?P<suffix>\.[^.]+)$")


def clear_synced_copies(home: Path, installed) -> dict:
    """Take iCloud's numbered copies of the installed sources out of the build's way.

    A project under ~/Documents is synced by iCloud, and Unreal compiles every .cpp in a module's
    folder: one numbered copy there and nothing builds. A copy the same as its original is removed;
    one that differs is kept, moved to Saved/KerbsideInstall/synced-copies. Only copies of files
    this installer put there are looked at."""
    done = {"removed": 0, "kept": []}
    originals = set(installed)
    for folder in {p.parent for p in originals}:
        if not folder.is_dir():
            continue
        for path in sorted(folder.iterdir()):
            named = NUMBERED.match(path.name)
            original = path.with_name(named["stem"] + named["suffix"]) if named else None
            if original not in originals or not path.is_file() or not original.is_file():
                continue
            if digest(path) == digest(original):
                path.unlink()
                done["removed"] += 1
                continue
            rel = path.relative_to(home)
            kept = home / "Saved/KerbsideInstall/synced-copies" / rel.parent / f"{digest(path)[:12]} {path.name}.txt"
            kept.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(path), kept)
            done["kept"].append(str(kept.relative_to(home)))
    return done


def install(project: Path) -> dict:
    project = project.resolve()
    if project.suffix != ".uproject" or not project.is_file():
        raise ValueError("Pass an existing .uproject, not a directory")
    home = project.parent
    registry = home / "Saved/KerbsideInstall/manifest.json"
    previous = json.loads(registry.read_text()) if registry.exists() else {"files": {}}
    extra_copies, extra_enabled = optional_plugins()
    copies = {}
    for name in ["KerbsideWorld", *extra_copies]:
        plugin = ROOT / "unreal/Plugins" / name
        copies.update({home / "Plugins" / name / p.relative_to(plugin): p
                       for p in plugin.rglob("*") if p.is_file() and p.suffix in {".h", ".cpp", ".cs", ".inl", ".uplugin"}})
    # The supplied project is currently Blueprint-only. Add a minimal host only if absent.
    host = ROOT / "unreal/Kerbside/Source"
    for source in host.rglob("*"):
        if source.is_file():
            target = home / "Source" / source.relative_to(host)
            if not target.exists() or str(target.relative_to(home)) in previous["files"]:
                copies[target] = source
    for target, source in copies.items():
        rel = str(target.relative_to(home))
        # (One already the same as ours loses nothing: put there by hand, it is only not on the record yet.)
        if target.exists() and digest(target) not in (previous["files"].get(rel), digest(source)):
            raise ValueError(f"User-modified/unmanaged source: {target}; refusing overwrite")
    synced = clear_synced_copies(home, copies)
    metadata = json.loads(project.read_text())
    modules = metadata.setdefault("Modules", [])
    if not modules:
        modules.append({"Name": "Kerbside", "Type": "Runtime", "LoadingPhase": "Default"})
    plugins = metadata.setdefault("Plugins", [])
    for name in ("KerbsideWorld", "CelestialVault", "PythonScriptPlugin", "EditorScriptingUtilities", "Interchange", "InterchangeEditor", "Water", "ChaosVehiclesPlugin",
                 # (Its grown sample trees stand in for species not yet grown: vegetation_setup.)
                 "ProceduralVegetationEditor",
                 *extra_enabled):
        entry = next((p for p in plugins if p["Name"] == name), None)
        if entry is None:
            plugins.append({"Name": name, "Enabled": True})
        else:
            entry["Enabled"] = True
    backup = home / "Saved/KerbsideInstall/original"
    for target in (project, home / "Config/DefaultEngine.ini", home / "Config/DefaultInput.ini"):
        dest = backup / target.relative_to(home)
        if target.exists() and not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(target, dest)
    for target, source in copies.items():
        target.parent.mkdir(parents=True, exist_ok=True)
        # (One already as it should be is left alone: each file rewritten is one iCloud may copy.)
        if not target.exists() or digest(target) != digest(source):
            shutil.copy2(source, target)
    project.write_text(json.dumps(metadata, indent=2) + "\n")
    for name, block in (("DefaultEngine.ini", ENGINE_CONFIG), ("DefaultInput.ini", INPUT_CONFIG)):
        path = home / "Config" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        original = path.read_text() if path.exists() else ""
        path.write_text(managed_config(original, engine_config(original) if name == "DefaultEngine.ini" else block))
    for name, block in PLAY_CONFIG.items():
        path = home / "Config/Custom" / PLAY / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(managed_config(path.read_text() if path.exists() else "", block).lstrip())
    result = {"schema_version": 1, "source": str(ROOT), "project": str(project), "synced_copies": synced,
              "files": {str(p.relative_to(home)): digest(p) for p in copies}}
    registry.parent.mkdir(parents=True, exist_ok=True)
    registry.write_text(json.dumps(result, indent=2) + "\n")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    args = parser.parse_args()
    print(json.dumps(install(args.project), indent=2))
