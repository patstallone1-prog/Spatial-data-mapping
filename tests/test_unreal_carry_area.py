"""tools/unreal/carry_area.py: an area from a second Mac, put into the map as files."""

import importlib.util
import json
import shutil
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location("carry_area", Path(__file__).parents[1] / "tools/unreal/carry_area.py")
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)
MAP = "City_r1223d"
A, T, L = f"__ExternalActors__/KerbsideRuntime/Maps/{MAP}", f"KerbsideRuntime/Tiles/{MAP}", "KerbsideRuntime/Surfaces/Looks"


def write(root, rel, text):
    (root / rel).parent.mkdir(parents=True, exist_ok=True)
    (root / rel).write_text(text)


def everything(root):
    return {p.relative_to(root).as_posix(): p.read_text() for p in root.rglob("*") if p.is_file()}


@pytest.fixture
def macs(tmp_path):
    here, there = tmp_path / "here/Content", tmp_path / "there/Content"
    for i in range(30):
        write(here, f"{A}/0/AA/OLD{i}.uasset", f"old {i}")
    write(here, f"{A}/{C.OCEAN}", "ocean")
    write(here, f"KerbsideRuntime/Maps/{MAP}.umap", "map")
    write(here, f"{L}/MI_a.uasset", "look a")
    write(here, f"{T}/tile_1_1_old/m.uasset", "model")
    shutil.copytree(here, there)
    base = C.state(there, MAP)
    for i in range(10):
        (there / f"{A}/0/AA/OLD{i}.uasset").unlink()
    for i in range(8):
        write(there, f"{A}/1/BB/NEW{i}.uasset", f"new {i}")
    write(there, f"{A}/{C.OCEAN}", "ocean, written again")
    write(there, f"KerbsideRuntime/Maps/{MAP}.umap", "map, written again")
    write(there, f"{L}/MI_a.uasset", "look a, saved again")
    write(there, f"{L}/MI_b.uasset", "look b")
    write(there, f"{T}/tile_1_1_v9/m.uasset", "new model")
    write(there, f"{T}/Doors_v9/d.uasset", "doors")
    out = tmp_path / "v9.tar"
    C.pack(there, base, base, "v9", out, "abc")
    return here, there, base, out, tmp_path / "keep"


def test_put_in_undone_and_put_in_again(macs):
    here, there, _, out, keep = macs
    was = everything(here)
    assert "10 actors away, 8 new, 29 in the map" in C.put(here, out, keep, [])
    now, theirs = everything(here), everything(there)
    own = {f"{A}/{C.OCEAN}", f"KerbsideRuntime/Maps/{MAP}.umap", f"{L}/MI_a.uasset"}
    assert set(now) == set(theirs) and {k for k in now if now[k] != theirs[k]} == own and all(now[k] == was[k] for k in own)
    assert "already" in C.put(here, out, keep, []) and everything(here) == now
    C.undo(here, out, keep)
    assert everything(here) == {**was, f"{L}/MI_b.uasset": "look b"}
    C.put(here, out, keep, [])
    assert everything(here) == now
    with pytest.raises(C.Stop):
        C.settle(here, out, keep, 7)
    C.settle(here, out, keep, 8)
    assert not (keep / "v9/replaced").exists() and everything(here) == now
    with pytest.raises(C.Stop):
        C.undo(here, out, keep)


@pytest.mark.parametrize("spoil", ["changed", "missing", "look", "model", "stray"])
def test_stops_before_it_touches_anything(macs, spoil):
    here, _, _, out, keep = macs
    if spoil == "missing":
        (here / f"{A}/0/AA/OLD3.uasset").unlink()
    else:
        rel = {"changed": f"{A}/0/AA/OLD3.uasset", "look": f"{L}/MI_b.uasset", "model": f"{T}/tile_1_1_v9/m.uasset", "stray": f"{T}/Doors_v9/x.uasset"}[spoil]
        write(here, rel, "somebody else's")
    was = everything(here)
    with pytest.raises(C.Stop) as why:
        C.put(here, out, keep, [])
    assert everything(here) == was and not keep.exists() and ".uasset" in str(why.value)


def test_our_look_stays_only_where_that_is_said(macs):
    here, _, _, out, keep = macs
    write(here, f"{L}/MI_b.uasset", "look b, made here")
    C.put(here, out, keep, [L])
    assert (here / f"{L}/MI_b.uasset").read_text() == "look b, made here"


@pytest.mark.parametrize("after", range(0, 34, 3))
def test_broken_off_anywhere_it_goes_on_or_back(macs, after):
    here, _, _, out, keep = macs
    was = everything(here)
    copy = here.parents[1] / "again/Content"
    shutil.copytree(here, copy)
    try:
        C.put(copy, out, keep / "z", [])
        with pytest.raises(KeyboardInterrupt) if after < 32 else pytest.MonkeyPatch.context():
            C.put(here, out, keep, [], stop_after=after)
        if after % 2:
            C.put(here, out, keep, [])
            assert everything(here) == everything(copy)
        elif after < 32:
            C.undo(here, out, keep)
            got = everything(here)
            got.pop(f"{L}/MI_b.uasset", None)
            assert got == was
    finally:
        shutil.rmtree(copy)


def test_a_real_project_needs_the_lock_and_no_unreal(macs, monkeypatch):
    here, _, _, out, keep = macs
    (here.parent / "Kerbside.uproject").write_text("{}")
    monkeypatch.setattr(C, "lock_is_mine", lambda: False)
    monkeypatch.setattr(C, "running", list)
    with pytest.raises(C.Stop, match="lock"):
        C.put(here, out, keep, [])
    monkeypatch.setattr(C, "lock_is_mine", lambda: True)
    monkeypatch.setattr(C, "running", lambda: ["12"])
    with pytest.raises(C.Stop, match="Unreal runs"):
        C.put(here, out, keep, [])


def test_a_pack_is_one_import_and_nothing_else(macs, tmp_path):
    _, there, base, _, _ = macs
    write(there, f"{A}/0/AA/OLD20.uasset", "moved by hand")
    with pytest.raises(C.Stop, match="changed in its place"):
        C.pack(there, base, base, "v9", tmp_path / "x.tar", "")
    write(there, f"{A}/0/AA/OLD20.uasset", "old 20")
    write(there, f"{T}/tile_1_1_old/m.uasset", "another area's model")
    with pytest.raises(C.Stop, match="tile_1_1_old"):
        C.pack(there, base, base, "v9", tmp_path / "x.tar", "")


def test_the_second_area_brings_the_looks_of_the_first(macs, tmp_path):
    here, there, base, out, keep = macs
    before = json.loads(json.dumps(C.state(there, MAP)))
    (there / f"{A}/0/AA/OLD15.uasset").unlink()
    write(there, f"{A}/2/CC/NEXT.uasset", "next")
    write(there, f"{T}/tile_2_1_v10/m.uasset", "model")
    m = C.pack(there, before, base, "v10", tmp_path / "v10.tar", "")
    assert f"{L}/MI_b.uasset" in m["add"] and m["counts"]["actor"] == 1 and list(m["delete"]) == [f"{A}/0/AA/OLD15.uasset"]
    C.put(here, tmp_path / "v10.tar", keep, [])      # (either first)
    C.put(here, out, keep, [])
    assert len([1 for k in everything(here) if k.startswith(A)]) == 31 - 10 + 8 - 1 + 1


def test_a_step_over_the_whole_map_here_is_known_and_nothing_else(macs):
    here, _, _, out, keep = macs
    before = C.state(here, MAP)
    for i in range(0, 30, 2):
        write(here, f"{A}/0/AA/OLD{i}.uasset", f"old {i}, lower")
    steps = C.known(before, C.state(here, MAP))
    was = everything(here)
    with pytest.raises(C.Stop, match="5 files"):
        C.put(here, out, keep, [])
    assert everything(here) == was
    C.put(here, out, keep, [], None, steps)
    assert "already" in C.put(here, out, keep, []) and (keep / f"v9/replaced/{A}/0/AA/OLD4.uasset").read_text() == "old 4, lower"
    C.undo(here, out, keep)
    assert everything(here) == {**was, f"{L}/MI_b.uasset": "look b"}
    write(here, f"{A}/0/AA/OLD4.uasset", "somebody's")
    with pytest.raises(C.Stop, match="1 files"):
        C.put(here, out, keep, [], None, steps)
    (here / f"{A}/0/AA/OLD20.uasset").unlink()
    with pytest.raises(C.Stop, match="went in that step"):
        C.known(before, C.state(here, MAP))
