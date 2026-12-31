import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "unreal"))
import doors_setup  # noqa: E402
import judge_doors  # noqa: E402


def test_the_doors_are_asked_for_by_their_squares_actor_and_place():
    got = judge_doors.plan({"-1:-4": [{"id": "7/1", "at": [-8.8, 18.0, -885.4], "state": "opens", "ramp": None},
                                      {"id": "8/1", "at": [1, 2, 3], "state": "opens", "ramp": {"out": .5, "y": .1, "top": .2}}]})
    [(label, rows)] = got.items()
    assert label == "Kerbside -1,-4 — doors"
    assert rows[0] == ("7/1", doors_setup.cm([-8.8, 18.0, -885.4]), "opens", (0.0, 0.0, 0.0))
    assert rows[1][3] == (50.0, 10.0, 20.0)
