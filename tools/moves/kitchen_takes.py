"""A cook's hands (docs/212): chopping, a pan, a plate, the oven, asked of NVIDIA's Kimodo with the project's own driver
(tools/avatars/kimodo_batch.py, docs/85). No free recording has them standing at a worktop.

    python tools/moves/kitchen_takes.py --out "<library>/src/kimodo" [--workers 2] [--only CookChop ...]

Look at what comes with tools/moves/sheet.py, name the good ones in takes.py, then build.py and tools/unreal/moves_setup.py again.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
import kimodo_batch as kb  # noqa: E402

P = "A person "


def at(dur, *prompts, hand=None):
    return {"kind": "once", "blend": "pick", "dur": dur, "travel": False, "prompts": [P + p for p in prompts], **({"hand": hand} if hand else {})}


TAKES = {
    # Chopping and stirring asked for as that hardly moved the hand: a hatchet on a table, and a cauldron, have the strokes and the circles.
    "CookBeat": at(5.0, "stands and plays a small drum at waist height in front of them with a stick in the right hand, quick even beats up and down, the left hand resting still beside it.",
                   "stands at a workbench at waist height hammering with the right hand, quick short hits one after another, the left hand holding the piece still, looking down at it.",
                   "stands at a table and chops wood into small sticks on it with a hatchet in the right hand, the forearm going up and down in a steady fast rhythm, left hand flat on the table.",
                   "stands knocking on a table in front of them with the right fist over and over, the forearm lifting and dropping each time, looking down.", hand="right"),
    "CookRound": at(5.0, "stands and stirs a big cauldron in front of them with a long spoon in the right hand, wide slow circles at waist height, looking down into it.",
                    "stands wiping a table in front of them with the right hand in big round circles, the left hand resting on the table, looking down.", hand="right"),
    "CookPlate": at(2.6, "standing at a counter picks something up beside them with the right hand and sets it down gently on a plate in front of them at waist height, looking down.",
                    "stands at a waist-high table, lifts food with both hands and places it carefully on a plate in front of them, then lets go.",
                    "standing reaches forward with the right hand at waist height and puts a small thing down on a table in front of them, the left hand steadying the plate."),
    "CookGive": at(2.2, "standing upright pushes a plate away from them with both hands over a counter at waist height, arms going straight out forward, then draws the hands back.",
                   "standing tall slides something forward over a high table with both palms, both arms stretching out in front, and lets go.",
                   "stands on both feet, both hands together in front of the belly, reaches both arms forward and down to set a plate on a bar, then lowers the arms."),
    "CookLean": at(5.0, "stands at a kitchen counter, both hands resting flat on it in front at waist height, leaning on the arms a little, looking down and then up.",
                   "standing leans forward on both straight arms, palms on a waist-high table in front of them, waiting, shifting the weight from foot to foot."),
}
kb.MOVES = TAKES
kb.TRIES = 2
if __name__ == "__main__":
    kb.main()
