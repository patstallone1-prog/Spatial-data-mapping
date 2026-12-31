"""Kerbside in Unreal packed as its own Mac app (tools/unreal/package_app.py)."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
import package_app  # noqa: E402


def test_the_cook_and_the_app_go_to_the_drive_given(tmp_path):
    command = package_app.uat_command(Path("/E"), Path("/P/Kerbside.uproject"), "City_r1222q", tmp_path, Path("/C"))
    options = next(c for c in command if c.startswith("-AdditionalCookerOptions="))
    assert '-LocalDataCachePath="/C"' in options and '-ZenDataPath="/C/Zen"' in options, "a drive's name has spaces"
    assert "-NoAsyncLoadingThread" in options and "MemoryMaxUsedPhysical=8000" in options and "-KerbsideCalmCook" in options and "AsyncStaticMeshCompilation=0" in options and "-iterate" in command, "in 16 GB, and gone on with if it stops"
    assert "-ubtargs=-NoUBA -MaxParallelActions=4" in command, "compiled plainly: Intermediate is a link"
    assert command[:2] == ["/E/Engine/Build/BatchFiles/RunUAT.sh", "BuildCookRun"]
    assert "-map=/Game/KerbsideRuntime/Maps/City_r1222q" in command
    for flag in (f"-CookOutputDir={tmp_path / 'cook'}", f"-stagingdirectory={tmp_path / 'stage'}", f"-archivedirectory={tmp_path}"):
        assert flag in command
    with pytest.raises(ValueError):
        package_app.uat_command(Path("/E"), Path("/P/K.uproject"), "../x", tmp_path, Path("/C"))


def test_the_default_map_is_the_projects(tmp_path):
    (tmp_path / "Config").mkdir()
    (tmp_path / "Config/DefaultEngine.ini").write_text(
        "[/Script/EngineSettings.GameMapsSettings]\nGameDefaultMap=/Game/KerbsideRuntime/Maps/City_r1222q.City_r1222q\n")
    assert package_app.default_map(tmp_path / "Kerbside.uproject") == "City_r1222q"


def test_the_app_is_found_and_linked_not_over_a_real_app(tmp_path):
    app = tmp_path / "out/Mac/Kerbside.app"
    app.mkdir(parents=True)
    (tmp_path / "out/stage/Mac/Kerbside.app").mkdir(parents=True)
    assert package_app.archived_app(tmp_path / "out") == app
    home = tmp_path / "home"
    link = package_app.link_into_applications(app, home)
    assert link.is_symlink() and link.resolve() == app.resolve()
    package_app.link_into_applications(app, home)          # again: the link is replaced
    link.unlink()
    (home / "Applications" / package_app.LINK_NAME).mkdir()
    with pytest.raises(FileExistsError):
        package_app.link_into_applications(app, home)


def test_xcode_finds_the_project_beside_a_linked_intermediate(tmp_path):
    project = tmp_path / "Mine/Kerbside.uproject"
    away = tmp_path / "drive/work/ProjectIntermediate"
    away.mkdir(parents=True)
    (project.parent / "Build/Mac").mkdir(parents=True)
    project.write_text("{}")
    (project.parent / "Intermediate").symlink_to(away)
    assert [p.name for p in package_app.beside_intermediate(project)] == ["Build"]
    assert (away.parent / "Build/Mac").is_dir()
    assert package_app.beside_intermediate(project) == [], "once"
    # An Intermediate of its own needs nothing.
    plain = tmp_path / "Plain/Kerbside.uproject"
    (plain.parent / "Intermediate").mkdir(parents=True)
    (plain.parent / "Build").mkdir()
    assert package_app.beside_intermediate(plain) == []


def test_the_projects_settings_for_an_app_of_its_own(tmp_path):
    project, engine = tmp_path / "Mine/Kerbside.uproject", tmp_path / "UE"
    (project.parent / "Config").mkdir(parents=True)
    (engine / "Engine/Build/Mac/Resources").mkdir(parents=True)
    (engine / "Engine/Build/Mac/Resources/Unrestricted.entitlements").write_text("<plist/>")
    (project.parent / "Config/DefaultEngine.ini").write_text(
        "[/Script/EngineSettings.GameMapsSettings]\nGameDefaultMap=/Engine/Maps/Templates/OpenWorld\n\n[/Script/Engine.RendererSettings]\nr.Substrate=True\n")
    game = project.parent / "Config/DefaultGame.ini"
    game.write_text('[/Script/KerbsideWorld.KerbsideLiveCity]\nRepoPath=/Users/me/kerbside\n[/Script/UnrealEd.ProjectPackagingSettings]\n+DirectoriesToAlwaysCook=(Path="/Game/KerbsideRuntime/People")\n')
    assert len(package_app.ready_project(project, engine, "City_r1222q")) == 3
    text = (project.parent / "Config/DefaultEngine.ini").read_text()
    assert package_app.default_map(project) == "City_r1222q" and "OpenWorld" not in text and "r.Substrate=True" in text
    assert text.count("Unrestricted.entitlements") == 2, "a Shipping app has no network by default, and the rules' helper needs it"
    text = game.read_text()
    assert text.count('"/Game/KerbsideRuntime/People"') == 1 and '"/Game/KerbsideRuntime/Live"' in text
    assert "RepoPath=/Users/me/kerbside" in text and "+IniKeyDenylist=RepoPath" in text, "kept here, left out of the app"
    assert '+DirectoriesToNeverCook=(Path="/MetaHuman")' in text
    assert package_app.ready_project(project, engine, "City_r1222q") == [], "once"


def test_put_together_from_what_is_packed(tmp_path):
    command = package_app.app_command(Path("/E"), Path("/P/Kerbside.uproject"), tmp_path)
    assert "-skipcook" in command and "-cook" not in command and "-archive" not in command, "nothing packed twice, nothing kept twice"
    assert "-clientconfig=Shipping" in command and "-compressed" in command and f"-stagingdirectory={tmp_path / 'stage'}" in command


def test_packed_on_one_mac_with_the_program_of_another(tmp_path):
    """The city packed alone, and the app put together with a program that was compiled somewhere else: nothing is compiled."""
    cook = package_app.cook_command(Path("/E"), Path("/P/Kerbside.uproject"), "City_r1223d", tmp_path / "my cache")
    assert cook[0].endswith("UnrealEditor-Cmd") and "-run=Cook" in cook and "-map=/Game/KerbsideRuntime/Maps/City_r1223d" in cook
    assert f"-LocalDataCachePath={tmp_path / 'my cache'}" in cook, "one argument, and no quotes in it: no shell reads it"
    assert "-KerbsideCalmCook" in cook and not any("Zen" in a and "NoZen" not in a and a != "-skipzenstore" for a in cook)
    there = package_app.app_command(Path("/E"), Path("/P/Kerbside.uproject"), tmp_path, built=True)
    here = package_app.app_command(Path("/E"), Path("/P/Kerbside.uproject"), tmp_path)
    assert "-build" in here and [a for a in here if a != "-build"] == there
