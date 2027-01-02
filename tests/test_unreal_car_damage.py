"""The twins a damaged car wears (tools/unreal/car_damage_setup.py): the plain parts, without Unreal."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))
import car_damage_setup as damage  # noqa: E402

PLUGIN = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld"


def test_the_table_is_as_large_in_the_shader_the_game_and_the_sidecar():
    header = (PLUGIN / "Public/KerbsideCarMarks.h").read_text()
    wide, high, rows = (int(n) for n in re.search(r"Wide = (\d+), High = (\d+), Rows = (\d+)", header).groups())
    assert (wide, high, rows) == (damage.WIDE, damage.HIGH, damage.ROWS)
    assert int(re.search(r"RowData = (\d+)", header).group(1)) == damage.ROW_DATA
    shader = damage.SHADER.read_text()
    assert f"#define KD_W {wide}.0" in shader and f"#define KD_H {high}.0" in shader
    nx, ny, nz = (int(n) for n in re.search(r"nx: (\d+), ny: (\d+), nz: (\d+)", (ROOT / "docs/city/car-dents.mjs").read_text()).groups())
    assert (nx * nz, ny + 1) == (wide, high)


def test_every_node_is_whole_and_says_all_it_gives_back():
    for kind, (_, outputs, inputs, code) in damage.CODE.items():
        text = damage.code_of(kind)
        assert text.count("{") == text.count("}"), kind
        assert "return" in code
        for name in outputs:
            assert re.search(rf"\b{name} = ", code), (kind, name)
        for name in inputs:
            assert re.search(rf"\b{name}\b", code), (kind, name)


def test_a_twin_lies_beside_its_own():
    assert damage.twin_name("/Game/A/M_X.M_X") == "/Game/A/M_X_Hurt"
