"""What a home can be furnished with, brought into Unreal (tools/unreal/home_pieces_setup.py): the plain parts."""
import json
import re

import home_pieces_setup
import package_app
import play_setup
import surfaces_setup

PLUGIN = home_pieces_setup.ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideHomeEditor.cpp"


def test_the_list_names_each_model_once_with_its_licence(tmp_path):
    pieces = json.loads(home_pieces_setup.LIST.read_text())["pieces"]
    names = [p["mesh"] for p in pieces.values()]
    assert len(names) == len(set(names)) > 400
    assert {p["licence"] for p in pieces.values()} <= {"CC0-1.0", "CC-BY-4.0", "project"}
    assert all(p["by"] for p in pieces.values() if p["licence"] == "CC-BY-4.0")
    (tmp_path / f"{names[0]}.glb").write_bytes(b"")
    here, missing = home_pieces_setup.wanted(tmp_path)
    assert [e["mesh"] for e in here] == [f"SM_{names[0]}"] and len(missing) == len(names) - 1


def test_the_plugin_looks_where_they_are_put_and_a_packaged_game_has_them():
    text = PLUGIN.read_text()
    assert f'HomeFolder = TEXT("{home_pieces_setup.FOLDER}/")' in text
    masters = dict(re.findall(r'\{ TEXT\("(M_\w+)"\), TEXT\("(M_\w+)"\) \}', text))
    assert masters == {was: name for name, (was, _, _) in surfaces_setup.HOME_MASTERS.items()}
    assert surfaces_setup.HOME_FOLDER == home_pieces_setup.FOLDER
    assert home_pieces_setup.FOLDER in play_setup.COOK and home_pieces_setup.FOLDER in package_app.BY_NAME


def test_the_line_on_the_ground_is_not_grey_in_a_packaged_game():
    import material_flags
    where = home_pieces_setup.marked()
    assert "instanced_static_meshes" in material_flags.usages_for(where[play_setup.BOX_MATERIAL])
    assert all("nanite" in material_flags.usages_for(path) for path in where.values())
