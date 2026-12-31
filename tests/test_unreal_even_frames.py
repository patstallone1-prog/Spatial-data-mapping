"""The freeze report's reading of a trace, and Unreal's daylight against the app's (docs/156, 157)."""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
import freezes  # noqa: E402

SOURCE = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"


def row(thread, name, start, end, depth):
    return {"ThreadName": thread, "TimerName": name, "StartTime": str(start), "EndTime": str(end), "Depth": str(depth)}


def test_only_frames_over_the_limit_are_stops():
    rows = [row("GameThread", freezes.FRAME, 0, 0.016, 0), row("GameThread", freezes.FRAME, 1, 1.2, 0), row("GameThread", "Other", 2, 3, 0)]
    stops = freezes.frames_that_stopped(rows, 80)
    assert [round(s["ms"]) for s in stops] == [200]


def test_a_functions_own_time_is_without_what_it_called():
    own = freezes.own_time([(0, 0.1, 0, "Tick"), (0.01, 0.09, 1, "AddToWorld"), (0.02, 0.05, 2, "Register")], 0, 0.1)
    assert {k: round(v) for k, v in own.items()} == {"Tick": 20, "AddToWorld": 50, "Register": 30}


def test_the_thread_that_was_busy_held_the_frame_and_waiting_is_not_work():
    rows = [row("GameThread", freezes.FRAME, 0, 0.2, 0), row("GameThread", "GameThreadWaitForTask", 0.01, 0.19, 1),
            row("RenderThread 1", "UploadTile", 0.0, 0.17, 0)]
    told = freezes.explain({"start": 0, "end": 0.2, "ms": 200}, rows)
    assert told["held_by"] == "RenderThread 1" and told["doing"] == "setting up the picture"
    assert told["threads"]["RenderThread 1"]["functions"][0][0] == "UploadTile"
    assert freezes.summary([told])["functions"][0]["what"] == "UploadTile"


def test_a_frame_nothing_was_busy_in_was_the_machines():
    told = freezes.explain({"start": 0, "end": 0.2, "ms": 200}, [row("GameThread", freezes.FRAME, 0, 0.01, 0)])
    assert told["held_by"] is None and told["doing"] == "waiting on the machine"


def test_unreals_daylight_is_the_apps():
    cpp = (SOURCE / "Private/KerbsideDaylight.cpp").read_text()
    keys = [[float(n) for n in re.findall(r"-?\d+\.\d*(?=f)", line)] for line in cpp.split("Keys[] = {")[1].split("};")[0].splitlines() if "{" in line]
    said = subprocess.run(["node", "--input-type=module", "-e",
                           "import {KEYS} from './docs/day-look.mjs'; import {CLOCK_SPEC,makeClock} from './docs/city/clock.mjs';"
                           "const c=makeClock(CLOCK_SPEC);console.log(JSON.stringify({keys:KEYS.map(k=>[k.u,k.sun,k.kelvin,k.fill,k.exposure,...k.haze]),"
                           "spec:CLOCK_SPEC,epoch:c.epoch}))"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    app = json.loads(said)
    assert keys == app["keys"]
    header = (SOURCE / "Public/KerbsideDaylight.h").read_text()
    assert f"DayMinutes = {app['spec']['day_minutes']}.0, NightMinutes = {app['spec']['night_minutes']}.0" in header
    assert f"Latitude = {app['spec']['lat']}, Longitude = {app['spec']['lon']}" in header
    assert float(re.search(r"Epoch = ([\d.]+)", cpp)[1]) * 1000 == app["epoch"]


def test_a_frames_budgets_are_set_and_nothing_blocks_on_a_tile():
    import install_runtime
    config = install_runtime.ENGINE_CONFIG
    limits = {k: float(v) for k, v in re.findall(r"^(s\.[A-Za-z]*(?:TimeLimit|ExtraTime))=([\d.]+)$", config, re.M)}
    assert len(limits) == 5 and all(v <= 2.5 for v in limits.values())
    assert "wp.Runtime.BlockOnSlowStreaming=0" in config


def test_the_city_has_two_levels_and_the_far_one_is_always_there():
    """In full near the player and one stand-in of the rest; a layer the map is not told of is
    dropped at the build, and the map's own took everything instead (a second city in memory)."""
    import streaming_setup as s
    assert set(s.LAYERS) == {"ground", "buildings", "trees"}
    cell = float(re.search(r"CELL_M = (\d+)", (ROOT / "tools/unreal/cells.mjs").read_text())[1])
    assert s.CELL_CM == cell * 100 and 1.5 * s.CELL_CM <= s.NEAR_CM <= 30000
    source = (ROOT / "tools/unreal/streaming_setup.py").read_text()
    assert 'set_editor_property("is_spatially_loaded", False)' in source and '"enable_auto_lod_generation", bool(kind)' in source
    assert "streaming.set_up_map(" in (ROOT / "tools/unreal/setup_world.py").read_text()
    cpp = (SOURCE / "Private/KerbsideStreaming.cpp").read_text()
    assert "SetDefaultHLODLayer(nullptr)" in cpp and "bIsSpatiallyLoaded = false" in cpp and "NewObject<UNullNavSysConfig>" in cpp
    command = s.hlod_build_command("/E", "/P.uproject", "/Game/M")
    assert "-SetupHLODs" in command and "-BuildHLODs" in command


def test_an_ordinary_frame_is_picked_after_the_loading_and_away_from_the_stops():
    long, usual = [0.9] * 40, [0.03] * 60
    at, rows = 0.0, []
    for took in long + usual[:20] + [0.3] + usual:
        rows.append(row("GameThread", freezes.FRAME, at, at + took, 0))
        at += took
    found = freezes.ordinary(rows, 80)
    assert found["frames"] == 30 and abs(found["ms"] - 900) < 1
    assert freezes.ordinary(rows[:10], 80) is None


def test_a_crash_reporter_that_will_not_end_is_stopped_before_the_city_starts():
    from launch_macos import spent_reporters
    listing = """22817 02:53:57 CrashReportClien CrashReportClient /a/CrashReport-UE-Kerbside-pid-21685
53514    00:40 CrashReportClien CrashReportClient /a/b -Unattended
  860 04:54:04 Google Chrome /Applications/Google Chrome.app CrashReportClient
  900 1-00:00:01 CrashReportClien CrashReportClient"""
    assert spent_reporters(listing) == [22817, 900]


def test_the_far_city_is_made_by_our_own_builders_which_a_mac_has():
    """Unreal's Mesh Approximate is built for Windows alone, and stops the build on a Mac."""
    import streaming_setup as s
    head = (SOURCE / "Public/KerbsideFar.h").read_text()
    for layer in ("ground", "buildings"):
        assert f"class KERBSIDEWORLD_API U{s.LAYERS[layer][1]} " in head
    assert "MESH_APPROXIMATE" not in {builder for _, builder in s.LAYERS.values()}
    cpp = (SOURCE / "Private/KerbsideFar.cpp").read_text()
    assert f"{s.FOLDER}/{s.FAR_MATERIAL}.{s.FAR_MATERIAL}" in cpp
    # One mesh, trimmed, with nothing in memory for physics, paths or distance fields.
    for wanted in ("Nanite.TrimRelativeError = TrimFor(", "bGenerateMeshDistanceField = false", "MarkAsNotHavingNavigationData()",
                   "bNeverNeedsCookedCollisionData = true"):
        assert wanted in cpp
    assert "Pane" in s.FAR_NIGHT and "Night" in s.FAR_NIGHT


def test_the_stand_ins_build_says_whether_it_finished():
    import build_hlods
    assert not build_hlods.outcome("LogWorldPartition: Error: no")["finished"]
    assert build_hlods.outcome("LogInit: Display: Success - 0 error(s), 3 warning(s)")["finished"]
    assert build_hlods.outcome("Display: [1 / 14] Building HLOD actor HL_KerbsideTrees/a...\nDisplay: [2 / 14] Building HLOD actor b...")["built"] == 2


def test_the_lights_map_of_shapes_is_not_made_anew_without_end():
    """With the store of shapes full the hill streets stood at 13 frames a second (docs/203)."""
    import install_runtime
    variables = install_runtime.ENGINE_CONFIG.split("[ConsoleVariables]", 1)[1].split("\n[", 1)[0]
    assert "\nr.AOGlobalDistanceField.RecacheClipmapsWithPendingStreaming=0\n" in variables


def test_after_an_arrival_the_map_of_shapes_is_made_anew_a_few_times():
    """What came with a jump is in the map by its coarsest shape until then: a black patch on a wall (docs/203)."""
    text = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLookAhead.cpp").read_text()
    watch = text.split("void UKerbsideLookAhead::WatchArrival", 1)[1].split("\nvoid ", 1)[0]
    assert watch.count("r.AOGlobalDistanceFieldForceUpdateOnce") == 1
    assert watch.index("MapIn -= Dt") < watch.index("MapIn = 2.f")
