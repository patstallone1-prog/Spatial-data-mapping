"""Unreal stays up to date with main: the update pass, its batch export and its installer."""
import importlib.util
import json
import plistlib
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools/unreal"


def load(name):
    if str(TOOLS) not in sys.path:
        sys.path.insert(0, str(TOOLS))
    spec = importlib.util.spec_from_file_location(name, TOOLS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


au = load("auto_update")
ew = load("export_world")
inst = load("install_auto_update")


# ---- what changed ------------------------------------------------------------------------------
def test_changes_are_sorted_by_what_they_call_for():
    c = au.classify([
        "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideTraffic.cpp",
        "unreal/Plugins/KerbsideWorld/KerbsideWorld.uplugin",
        "unreal/Plugins/KerbsideWorld/README.md",
        "tools/unreal/install_runtime.py",
        "src/smc/renderer/page/module/12-what-a-roof-is-made.js",
        "docs/city/models/spawn/bench.glb",
        "docs/object-catalogue.json",
        "docs/inferred-interiors/home-kit-swap.mjs",
        "tools/unreal/export_tiles.mjs",
        "tools/unreal/setup_world.py",
        "tools/unreal/vegetation_setup.py",
        "tools/unreal/import_world.py",
        "docs/58-trials.md",
        "docs/101-house-detail.png",
        "docs/reports/2026-10-03-unreal-runtime.json",
        "tests/test_unreal_runtime.py",
        "server/city/index.mjs",
        "desktop/main.js",
    ])
    assert c["plugin"] == ["unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideTraffic.cpp",
                           "unreal/Plugins/KerbsideWorld/KerbsideWorld.uplugin",
                           "tools/unreal/install_runtime.py"]
    assert c["export"] == ["src/smc/renderer/page/module/12-what-a-roof-is-made.js",
                           "docs/city/models/spawn/bench.glb", "docs/object-catalogue.json",
                           "docs/inferred-interiors/home-kit-swap.mjs", "tools/unreal/export_tiles.mjs"]
    assert c["import"] == ["tools/unreal/setup_world.py", "tools/unreal/vegetation_setup.py",
                           "tools/unreal/import_world.py"]


def test_steps_follow_the_changes():
    page = ["src/smc/renderer/page/module/00-boot.js"]
    assert au.plan_steps([], []) == []
    assert au.plan_steps(["README.md"], ["README.md"]) == []
    assert au.plan_steps([], page) == ["export", "import"]
    assert au.plan_steps(["unreal/Plugins/KerbsideWorld/Source/A.h"], []) == ["build-plugin"]
    # The importer alone: imported again from the export made for this commit, when there is one.
    assert au.plan_steps([], ["tools/unreal/setup_world.py"], export_ready=True) == ["import"]
    assert au.plan_steps([], ["tools/unreal/setup_world.py"]) == ["export", "import"]
    # The first pass: the world is made; the plugin is built unless the project has its sources.
    assert au.plan_steps(None, None) == ["build-plugin", "export", "import"]
    assert au.plan_steps(None, None, plugin_current=True) == ["export", "import"]


# ---- revisions -----------------------------------------------------------------------------------
def test_revision_names_are_new_each_time():
    sha = "b29cd5628db5f00"
    assert au.revision_name(sha, set()) == "main_b29cd56"
    assert au.revision_name(sha, {"main_b29cd56"}) == "main_b29cd56_2"
    assert au.revision_name(sha, {"main_b29cd56", "main_b29cd56_2"}) == "main_b29cd56_3"
    assert au.REVISION_RE.fullmatch(au.revision_name(sha, set()))


CONFIG = """[/Script/EngineSettings.GameMapsSettings]
GameDefaultMap=/Engine/Maps/Templates/OpenWorld

; BEGIN KERBSIDE MANAGED RUNTIME
[/Script/EngineSettings.GameMapsSettings]
GlobalDefaultGameMode=/Script/KerbsideWorld.KerbsideGameMode

[/Script/EngineSettings.GameMapsSettings]
GameDefaultMap=/Game/KerbsideRuntime/Maps/City_r1221y.City_r1221y
EditorStartupMap=/Game/KerbsideRuntime/Maps/City_r1221y.City_r1221y
; END KERBSIDE MANAGED RUNTIME
"""


def test_default_map_is_read_and_put_back_without_touching_the_rest():
    assert au.default_revision(CONFIG) == "r1221y"
    assert au.default_revision("GameDefaultMap=/Engine/Maps/Templates/OpenWorld\n") is None
    back = au.with_default_revision(CONFIG.replace("r1221y", "main_abc1234"), "r1221y")
    assert back == CONFIG
    assert au.default_revision(au.with_default_revision(CONFIG, "")) == ""


def make_revision(project_dir: Path, rev: str) -> None:
    content = project_dir / "Content"
    maps = content / "KerbsideRuntime/Maps"
    maps.mkdir(parents=True, exist_ok=True)
    (maps / f"City_{rev}.umap").write_text("map")
    (maps / f"City_{rev}_HLODLayer_Merged.uasset").write_text("hlod")
    for folder in ("KerbsideRuntime/Tiles", "__ExternalActors__/KerbsideRuntime/Maps",
                   "__ExternalObjects__/KerbsideRuntime/Maps"):
        (content / folder / f"City_{rev}").mkdir(parents=True, exist_ok=True)
        (content / folder / f"City_{rev}" / "a.uasset").write_text("x")


def test_cleanup_keeps_current_previous_and_maps_made_by_hand(tmp_path):
    for rev in ("r1221y", "main_aaaaaaa", "main_aaaaaaa_2", "main_bbbbbbb", "main_ccccccc"):
        make_revision(tmp_path, rev)
    revisions = [{"revision": "main_aaaaaaa", "state": "good"},
                 {"revision": "main_aaaaaaa_2", "state": "failed"},
                 {"revision": "main_bbbbbbb", "state": "good"},
                 {"revision": "main_ccccccc", "state": "good"}]
    doomed = au.plan_cleanup(revisions, keep={"main_ccccccc", "main_bbbbbbb", "r1221y"})
    assert doomed == ["main_aaaaaaa", "main_aaaaaaa_2"]
    # A revision's paths are its own: not those of a retry whose name starts the same.
    paths = au.revision_paths(tmp_path, "main_aaaaaaa")
    assert len(paths) == 5 and not any("aaaaaaa_2" in str(p) for p in paths)
    assert au.revisions_on_disk(tmp_path) >= {"r1221y", "main_aaaaaaa_2", "main_ccccccc"}
    # Revisions this tool did not make are never in its list, so never removed.
    assert au.plan_cleanup([{"revision": "r1221y"}], keep=set()) == []


def test_old_exports_go_once_a_new_one_is_current(tmp_path):
    for name in ("aaaaaaaaaaaa", "bbbbbbbbbbbb"):
        (tmp_path / name).mkdir()
    assert au.plan_export_cleanup(tmp_path, {"bbbbbbbbbbbbffff"}) == [tmp_path / "aaaaaaaaaaaa"]
    assert au.plan_export_cleanup(tmp_path / "missing", set()) == []


# ---- this Mac -----------------------------------------------------------------------------------
def test_the_game_the_editor_and_imports_are_told_apart():
    engine = "/Volumes/HP P700 1/UnrealEngine/UE_5.8/Engine/Binaries/Mac"
    lines = [
        f"101 {engine}/UnrealEditor.app/Contents/MacOS/UnrealEditor /U/K/Kerbside.uproject -game -windowed",
        f"102 {engine}/UnrealEditor-Cmd /U/K/Kerbside.uproject -run=pythonscript -script=x.py",
        "103 /Users/x/Library/Services/UnrealEditorServices.app/Contents/MacOS/UnrealEditorServices",
        "104 dotnet /E/Engine/Binaries/DotNET/UnrealBuildTool/UnrealBuildTool.dll KerbsideEditor Mac",
        "105 /Applications/Kerbside.app/Contents/MacOS/Kerbside",
    ]
    found = au.classify_processes(lines)
    assert [line.split()[0] for line in found["interactive"]] == ["101"]
    assert [line.split()[0] for line in found["commandlet"]] == ["102"]
    assert [line.split()[0] for line in found["build"]] == ["104"]


def test_disk_guard_and_overnight_window(tmp_path):
    assert au.disk_refusal(9 * au.GB, au.MIN_FREE_TO_START, "x") is None
    assert "needs 8 GB" in au.disk_refusal(int(7.7 * au.GB), au.MIN_FREE_TO_START, "the internal disk")
    assert au.free_bytes(tmp_path / "not/yet/made") > 0
    assert au.in_window(3, "1-7") and not au.in_window(8, "1-7")
    assert au.in_window(23, "22-6") and au.in_window(2, "22-6") and not au.in_window(12, "22-6")
    assert au.in_window(12, None)


def test_status_and_lock_paths_are_in_the_users_library(tmp_path):
    p = au.paths_for(tmp_path)
    assert p["status"] == tmp_path / "Library/Application Support/Kerbside Unreal/status.json"
    assert p["log"] == tmp_path / "Library/Logs/Kerbside Unreal/auto-update.log"
    assert not (tmp_path / "Library").exists()


def test_one_pass_at_a_time(tmp_path):
    lock = tmp_path / "update.lock"
    assert not au.lock_held(lock)
    with au.PassLock(lock):
        assert au.lock_held(lock)
        with pytest.raises(au.Busy), au.PassLock(lock):
            pass
    assert not au.lock_held(lock)


def test_watchdog_stops_a_step_for_the_disk_or_the_game(tmp_path):
    log = tmp_path / "step.log"
    sleep = [sys.executable, "-c", "import time; time.sleep(30)"]
    started = time.monotonic()
    code, why = au.run_watched(sleep, cwd=tmp_path, env={}, log_path=log, free=lambda: au.GB,
                               poll=0.05, grace=5)
    assert "under 1.5 GB" in why and code != 0 and time.monotonic() - started < 10
    code, why = au.run_watched(sleep, cwd=tmp_path, env={}, log_path=log, free=lambda: 100 * au.GB,
                               stop_wanted=lambda: True, poll=0.05, grace=5)
    assert why == "paused: the game was started"
    code, why = au.run_watched([sys.executable, "-c", "print('done')"], cwd=tmp_path, env={},
                               log_path=log, free=lambda: 100 * au.GB, poll=0.05)
    assert (code, why) == (0, None) and "done" in log.read_text()


def test_the_apps_status_line():
    status = {"current_revision": "main_abc1234", "current_commit": "abc1234ff",
              "target_commit": "def5678aa", "step": "import", "step_started": "2026-12-21T03:10:00-08:00"}
    assert au.summary(status, running=True) == (
        "World City_main_abc1234 (main abc1234). Updating to def5678: import since 03:10.")
    done = dict(status, step=None, target_commit="eee", world_commit="eee", plugin_commit="eee")
    assert au.summary(done, running=False).endswith("Up to date with main.")
    assert not au.summary(dict(done, plugin_commit="ddd"), running=False).endswith("main.")
    assert "waiting: Unreal is open" in au.summary(
        dict(status, step=None, deferred="Unreal is open"), running=False)
    assert au.summary({}, running=False) == "The world you imported."


# ---- one pass, end to end, with the export and import stubbed ---------------------------------
STUB_EXPORT = '''
import argparse, json, pathlib
ap = argparse.ArgumentParser(); ap.add_argument("--out"); ap.add_argument("--batch"); ap.add_argument("--area")
out = pathlib.Path(ap.parse_args().out); out.mkdir(parents=True, exist_ok=True)
(out / "manifest.json").write_text("{}"); (out / "export_world.json").write_text('{"complete": true}')
'''
STUB_IMPORT = '''
import argparse, os, pathlib, re
ap = argparse.ArgumentParser(); ap.add_argument("--manifest"); ap.add_argument("--revision"); ap.add_argument("--batch")
a = ap.parse_args(); home = pathlib.Path(os.environ["KERBSIDE_PROJECT"]).parent
maps = home / "Content/KerbsideRuntime/Maps"; maps.mkdir(parents=True, exist_ok=True)
(maps / f"City_{a.revision}.umap").write_text("map")
(home / "Content/KerbsideRuntime/Tiles" / f"City_{a.revision}").mkdir(parents=True, exist_ok=True)
if os.environ.get("STUB_IMPORT_FAILS") == "1": raise SystemExit(3)
cfg = home / "Config/DefaultEngine.ini"
cfg.write_text(re.sub(r"City_\\w+\\.City_\\w+", f"City_{a.revision}.City_{a.revision}", cfg.read_text()))
'''


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.com",
                           *args], check=True, capture_output=True, text=True).stdout.strip()


def commit(origin, files):
    for name, text in files.items():
        (origin / name).parent.mkdir(parents=True, exist_ok=True)
        (origin / name).write_text(text)
    git(origin, "add", "-A")
    git(origin, "commit", "-q", "-m", "change")
    return git(origin, "rev-parse", "HEAD")


@pytest.fixture
def world(tmp_path, monkeypatch):
    origin = tmp_path / "origin"
    origin.mkdir()
    git(origin, "init", "-q", "-b", "main")
    commit(origin, {"tools/unreal/export_world.py": STUB_EXPORT, "tools/unreal/import_world.py": STUB_IMPORT,
                    "tools/unreal/install_runtime.py": "", "tools/unreal/build_macos.py": "",
                    "unreal/Plugins/KerbsideWorld/A.h": "//", "docs/data.json": "{}", "README.md": "x"})
    repo = tmp_path / "repo"
    subprocess.run(["git", "clone", "-q", str(origin), str(repo)], check=True)
    project = tmp_path / "Unreal Projects/Kerbside/Kerbside.uproject"
    (project.parent / "Config").mkdir(parents=True)
    project.write_text("{}")
    (project.parent / "Config/DefaultEngine.ini").write_text(CONFIG)
    make_revision(project.parent, "r1221y")
    paths = au.paths_for(tmp_path / "home")
    monkeypatch.setattr(au, "unreal_processes", lambda: {"interactive": [], "commandlet": [], "build": []})
    monkeypatch.setattr(au, "free_bytes", lambda path: 100 * au.GB)
    monkeypatch.setattr(au, "exports_root", lambda checkout, drive=None: tmp_path / "exports")
    monkeypatch.setattr(au, "unreal_paths", lambda *a: (tmp_path / "engine", tmp_path / "xcode", project))

    def run(*extra):
        args = au.parse(["--checkout", str(tmp_path / "live"), "--repo", str(repo), *extra])
        return au.Pass(args, au.logger(None), paths).run()

    return {"origin": origin, "project": project, "paths": paths, "run": run, "tmp": tmp_path}


def status(world):
    return json.loads(world["paths"]["status"].read_text())


def maps(world):
    return sorted(p.stem for p in (world["project"].parent / au.MAPS).glob("*.umap"))


def test_a_pass_keeps_the_last_good_world_until_the_new_one_is_in(world, monkeypatch):
    run, origin = world["run"], world["origin"]
    assert run("--dry-run") == 0 and not world["paths"]["status"].exists()
    first = git(origin, "rev-parse", "HEAD")
    assert run() == 0
    s = status(world)
    assert s["current_revision"] == f"main_{first[:7]}" and s["previous_revision"] is None
    assert s["plugin_commit"] == s["world_commit"] == first and s["last_error"] is None
    assert (world["tmp"] / "live/.git").exists()

    # A merge that changes nothing Unreal shows: nothing happens.
    readme = commit(origin, {"README.md": "y"})
    assert run() == 0 and status(world)["world_commit"] == readme and len(maps(world)) == 2

    # The game is open: the pass waits.
    second = commit(origin, {"docs/data.json": '{"a": 1}'})
    monkeypatch.setattr(au, "unreal_processes",
                        lambda: {"interactive": ["1 UnrealEditor -game"], "commandlet": [], "build": []})
    assert run() == 0 and "Unreal is open" in status(world)["deferred"]
    assert status(world)["world_commit"] == readme
    monkeypatch.setattr(au, "unreal_processes", lambda: {"interactive": [], "commandlet": [], "build": []})
    assert run() == 0
    s = status(world)
    assert (s["current_revision"], s["previous_revision"]) == (f"main_{second[:7]}", f"main_{first[:7]}")

    # A failed import leaves the last good map the default, and its half-made map goes next time.
    third = commit(origin, {"docs/data.json": '{"a": 2}'})
    monkeypatch.setenv("STUB_IMPORT_FAILS", "1")
    assert run() == 1
    s = status(world)
    assert s["current_revision"] == f"main_{second[:7]}" and s["last_error"]["step"] == "import"
    config = (world["project"].parent / "Config/DefaultEngine.ini").read_text()
    assert au.default_revision(config) == f"main_{second[:7]}"
    monkeypatch.delenv("STUB_IMPORT_FAILS")
    assert run() == 0
    s = status(world)
    # (The failed attempt's map was removed before the retry; the retry has a name of its own.)
    assert s["current_revision"] == f"main_{third[:7]}_2" and s["revisions"][-1]["state"] == "good"
    assert not (world["project"].parent / au.MAPS / f"City_main_{third[:7]}.umap").exists()
    log = (world["paths"]["logs"] / f"export-{third[:9]}.log").read_text()
    assert log.count("export_world.py") == 1, "the retry reuses the export already made"
    # Current and previous kept, the oldest made here removed, the one made by hand left.
    assert maps(world) == sorted(["City_r1221y", f"City_main_{second[:7]}", f"City_main_{third[:7]}_2"])
    assert [p.name for p in (world["tmp"] / "exports").iterdir()] == [third[:12]]


def test_a_plugin_change_rebuilds_the_plugin_only(world):
    run, origin = world["run"], world["origin"]
    assert run() == 0
    before = maps(world)
    sha = commit(origin, {"unreal/Plugins/KerbsideWorld/A.h": "// changed"})
    assert run("--dry-run") == 0
    assert run() == 0
    s = status(world)
    assert s["plugin_commit"] == s["world_commit"] == sha and maps(world) == before
    assert (world["paths"]["logs"] / f"build-plugin-{sha[:9]}.log").exists()
    # The importer alone changed: imported again from the export the world was made from.
    exports = sorted(p.name for p in (world["tmp"] / "exports").iterdir())
    importer = commit(origin, {"tools/unreal/setup_world.py": "# changed"})
    assert run() == 0
    s = status(world)
    assert s["current_revision"] == f"main_{importer[:7]}" and s["world_commit"] == importer
    assert not (world["paths"]["logs"] / f"export-{importer[:9]}.log").exists()
    assert sorted(p.name for p in (world["tmp"] / "exports").iterdir()) == exports


# ---- the batch export ----------------------------------------------------------------------------
def test_export_batches_cover_each_tile_once_in_rows():
    tiles = ew.area_tiles("marina")
    assert len(tiles) == 35
    batches = ew.plan_batches(tiles + tiles[:3], 12)
    assert [len(b) for b in batches] == [12, 12, 11]
    flat = [t for b in batches for t in b]
    assert flat == sorted(set(tiles), key=lambda t: (t[1], t[0]))
    assert ew.only_arg(batches[0][:2]) == "-10:-5;-9:-5"
    with pytest.raises(ValueError):
        ew.plan_batches(tiles, 0)


def test_the_tile_grid_is_the_exporters_frame():
    # The corridor's bbox: 4.88 km by 2.62 km about its middle -> 20 x 12 tiles of 250 m.
    bbox = {"south": 37.786, "west": -122.4475, "north": 37.8095, "east": -122.392}
    grid = ew.grid_from_bbox(bbox, 250)
    xs, zs = {t[0] for t in grid}, {t[1] for t in grid}
    assert (min(xs), max(xs), min(zs), max(zs)) == (-10, 9, -6, 5) and len(grid) == 240
    assert set(ew.area_tiles("marina")) <= set(grid)
    assert len(ew.grid_from_bbox(bbox, 250, pad=1)) == 22 * 14


def test_export_commands_and_resumed_batches(tmp_path):
    cmd = ew.export_command("node", tmp_path / "b01", [(-9, -4), (-8, -4)], heap_mb=10500)
    assert cmd[:3] == ["node", "--max-old-space-size=10500", "tools/unreal/export_tiles.mjs"]
    assert cmd[cmd.index("--only") + 1] == "-9:-4;-8:-4" and "--region" not in cmd
    assert ew.water_command("node", tmp_path)[-2:] == ["--water-only", str(tmp_path)]
    assert ew.parse_tiles("-9:-4; -8,-4") == [(-9, -4), (-8, -4)]
    with pytest.raises(ValueError):
        ew.parse_tiles("-9:-4:-3")
    folder = tmp_path / "b01"
    assert not ew.batch_done(folder, [(-9, -4)], "abc")
    folder.mkdir()
    (folder / "manifest.json").write_text(json.dumps({"renderer_sha256": "abc", "tiles": [{"ix": -9, "iz": -4}]}))
    assert ew.batch_done(folder, [(-9, -4), (-8, -4)], "abc")
    assert not ew.batch_done(folder, [(-9, -4)], "a newer page")
    assert not ew.batch_done(folder, [(-8, -4)], "abc")


def test_plan_prints_batches_without_exporting(capsys):
    assert ew.main(["--plan", "--batch", "12"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("35 tiles of 250 m in 3 batches") and '--only "-10:-5;' in out


# ---- the installer -------------------------------------------------------------------------------
def test_launch_agent_runs_the_checkouts_updater_in_the_background(tmp_path):
    checkout, logs = tmp_path / "live", tmp_path / "logs"
    agent = plistlib.loads(inst.agent_plist("/opt/homebrew/bin/python3", checkout, logs,
                                            extra=["--world-hours", "1-7"], path="/usr/bin:/bin"))
    assert agent["Label"] == "com.kerbside.unreal-auto-update"
    assert agent["ProgramArguments"] == ["/opt/homebrew/bin/python3", str(checkout / "tools/unreal/auto_update.py"),
                                         "--checkout", str(checkout), "--world-hours", "1-7"]
    assert agent["StartInterval"] == 1800 and agent["RunAtLoad"] is True
    assert agent["ProcessType"] == "Background" and agent["Nice"] == 10 and agent["LowPriorityIO"]
    assert agent["StandardOutPath"] == str(logs / "launchd.log")
    assert plistlib.loads(inst.agent_plist("p", checkout, logs, background=False))["ProcessType"] == "Standard"


def test_the_app_pauses_an_update_and_opens_the_last_good_world(tmp_path):
    script = inst.app_script("/opt/homebrew/bin/python3", tmp_path / "live", tmp_path / "logs",
                             engine=Path("/Volumes/HP P700 1/UnrealEngine/UE_5.8"),
                             xcode=Path("/Volumes/HP P700 1/Xcode.app"),
                             project=Path("/Users/me/Documents/Unreal Projects/Kerbside/Kerbside.uproject"))
    assert script.startswith("#!/bin/bash\n")
    assert "--status" in script and "--yield-to-game" in script and "display notification" in script
    assert "ENGINE='/Volumes/HP P700 1/UnrealEngine/UE_5.8'" in script
    assert "launch_macos.py\" --project \"$PROJECT\" --engine \"$ENGINE\"" in script
    assert "DDC='/Volumes/HP P700 1/Kerbside/unreal-ddc'" in script and "DerivedDataCache" in script
    exe = tmp_path / "kerbside-unreal"
    exe.write_text(script)
    assert subprocess.run(["bash", "-n", str(exe)]).returncode == 0
    info = plistlib.loads(inst.app_info_plist())
    assert info["CFBundleExecutable"] == "kerbside-unreal" and info["CFBundlePackageType"] == "APPL"


def test_installer_dry_run_writes_nothing_and_prints_the_launchctl_lines(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(inst.auto_update, "unreal_paths",
                        lambda *a: (Path("/E/UE_5.8"), Path("/X/Xcode.app"), Path("/P/Kerbside.uproject")))
    dirs = ["--agents-dir", str(tmp_path / "agents"), "--apps-dir", str(tmp_path / "apps"),
            "--logs-dir", str(tmp_path / "logs"), "--checkout", str(tmp_path / "live")]
    assert inst.main(["--dry-run", "--print-commands", *dirs]) == 0
    out = capsys.readouterr().out
    assert "<key>StartInterval</key>" in out and "#!/bin/bash" in out
    assert "launchctl bootstrap gui/$(id -u)" in out and "kickstart -k" not in out
    assert not any((tmp_path / d).exists() for d in ("agents", "apps", "logs", "live"))
    assert inst.main(["--print-commands", *dirs]) == 0
    assert capsys.readouterr().out.splitlines()[1].startswith("launchctl bootstrap")


def test_an_import_stopped_for_the_game_or_failing_twice(world, monkeypatch):
    run, origin = world["run"], world["origin"]
    assert run() == 0
    good = status(world)["current_revision"]
    sha = commit(origin, {"docs/data.json": '{"b": 1}'})
    real = au.run_watched

    def game_starts(command, **kw):
        if any(str(part).endswith("import_world.py") for part in command):
            real(command, **kw)
            return -15, "paused: the game was started"
        return real(command, **kw)

    monkeypatch.setattr(au, "run_watched", game_starts)
    assert run() == 0
    s = status(world)
    assert s["deferred"].startswith("paused") and s["current_revision"] == good
    assert s["revisions"][-1]["state"] == "stopped"
    monkeypatch.setattr(au, "run_watched", real)
    # Two failures of one commit: then it waits for the next commit rather than retrying.
    monkeypatch.setenv("STUB_IMPORT_FAILS", "1")
    assert run() == 1 and run() == 1
    assert run() == 0
    s = status(world)
    assert s["world_commit"] != sha and s["current_revision"] == good
    assert sum(r["state"] == "failed" for r in s["revisions"]) == 2
    monkeypatch.delenv("STUB_IMPORT_FAILS")
    newer = commit(origin, {"docs/data.json": '{"b": 2}'})
    assert run() == 0 and status(world)["current_revision"] == f"main_{newer[:7]}"
