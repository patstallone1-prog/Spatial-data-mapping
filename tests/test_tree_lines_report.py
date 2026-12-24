"""The list of block sides where a tree leaves too little sidewalk (docs/170)."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("tree_lines_report", ROOT / "tools/dev/tree_lines_report.py")
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


def tree(number, path, x=-1500):
    return {"id": str(number), "path_m": path, "at": [-122.44, 37.8], "x": x, "z": -500}


def test_the_tightest_block_side_comes_first_and_a_clear_one_is_not_listed():
    data = {"blocks": [{"street": "Wide", "trees": [tree(1, 2.0), tree(2, None)]}, {"street": "Narrow", "trees": [tree(3, 1.1), tree(4, 3.0)]},
                       {"street": "Tight", "trees": [tree(5, 0.6), tree(6, 1.0)]}]}
    assert [b["street"] for b in report.blocks(data)] == ["Tight", "Narrow"]
    text = report.report(data)
    assert "| Tight | 24 in | 2 of 2 | 1 |" in text and "| Narrow | 43 in | 1 of 2 | none |" in text and "Wide" not in text
    assert "In the Marina: **2 block sides**, 3 trees under 48 inches, 1 of them under 36." in text


def test_a_tree_past_the_drawn_sidewalk_is_counted_and_not_called_narrow():
    data = {"blocks": [{"street": "775070055", "trees": [tree(1, -3.0), tree(2, 1.0, x=900)]}]}
    text = report.report(data)
    assert "- 1 more stand past the edge" in text and "| an unnamed lane | 39 in | 1 of 2 |" in text
    assert text.index("an unnamed lane") > text.index("## Elsewhere")


def test_exactly_the_least_width_is_allowed():
    assert report.blocks({"blocks": [{"street": "A", "trees": [tree(1, 1.2192)]}]}) == []
