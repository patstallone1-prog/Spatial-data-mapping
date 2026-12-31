"""Moves no free recording has, asked of NVIDIA's Kimodo with the project's own driver (tools/avatars/kimodo_batch.py,
docs/85): over a chain-link fence, up a wall at arm's reach, a two-handed shove, hit from the side and from behind, a
take-down's two halves, speaking from the witness stand.

    python tools/moves/kimodo_takes.py --out "/Volumes/HP P700 1/Kerbside/moves-1230/src/kimodo" [--workers 2]

(a scratch venv with msgpack, websockets, numpy.) Look at what comes with tools/moves/sheet.py, name the good ones in
takes.py, then build.py and tools/unreal/moves_setup.py again.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
import kimodo_batch as kb  # noqa: E402

P = "A person "


def once(dur, *prompts, travel=True):
    return {"kind": "once", "blend": "pick", "dur": dur, "travel": travel, "prompts": list(prompts), "n": len(prompts)}


TAKES = {
    "FenceClimb": once(5.0, P + "grabs a tall chain-link fence with both hands above the head, climbs up it foot over foot, swings one leg over the top, then the other, climbs down the other side and drops to the ground.",
                       P + "climbs over a two metre fence: hands high, pulls up, a leg over the top, turns, lowers down and lands on both feet."),
    "FenceUp": once(2.6, P + "climbs straight up a chain-link fence, hand over hand and foot over foot."),
    "VaultOver": once(2.0, P + "places the left hand on a waist-high wall, jumps and swings both legs sideways over it, and lands on the other side.",
                      P + "jumps over a low obstacle sideways, one hand supporting on it, both legs passing over together.",
                      P + "runs and hurdles over a waist-high barrier."),
    "WallPullUp": once(3.0, P + "jumps up, catches the edge of a high wall with both hands, pulls up and climbs on to the top, ending standing.",
                       P + "reaches up to a ledge at head height, pulls the body up with both arms, gets a knee on it and stands up."),
    "ShoveTwoHands": once(1.4, P + "steps forward and shoves hard with both palms at chest height, arms fully straight, then steps back.",
                          P + "angrily pushes someone away with both hands to the chest."),
    "ShovedBack": once(1.6, P + "is shoved hard in the chest and staggers three steps backwards, arms flung forward, then regains balance.",
                       P + "is pushed backwards, stumbles two steps back and stays standing."),
    "HitSideLeft": once(1.3, P + "is punched on the left side of the jaw, the head snaps to the right and the body turns right, one step to the side."),
    "HitSideRight": once(1.3, P + "is punched on the right side of the jaw, the head snaps to the left and the body turns left, one step to the side."),
    "HitFromBehind": once(1.6, P + "is struck from behind between the shoulders, lurches two steps forward and turns round."),
    "HitUppercut": once(1.5, P + "takes an uppercut under the chin, the head snaps up and back, and they stagger one step backwards."),
    "ArrestDown": once(3.6, P + "standing with both arms twisted behind the back is forced down on to both knees and then flat on to the stomach.",
                       P + "keeps both hands clasped behind the back at the waist, kneels down, leans forward and lies face down on the floor.",
                       P + "with the hands behind the back sinks to the knees and stays kneeling upright, hands still behind the back.", travel=False),
    "ArrestOver": once(3.6, P + "bends forward over someone, holds both their wrists behind their back, pushes them down and kneels on one knee beside them.",
                       P + "drops to one knee, back straight, and presses down firmly with both hands on something lying on the floor in front.",
                       P + "standing pushes down with both hands at waist height, bends the knees and goes down on one knee, the head up.", travel=False),
    "CuffStanding": once(3.0, P + "stands behind someone, takes their right wrist, then their left wrist, and handcuffs both at waist height.", travel=False),
    "HandsBehind": once(2.2, P + "standing upright puts first the right hand and then the left hand behind the back and holds them together.", travel=False),
    "WitnessRises": once(3.6, P + "sitting on a chair stands up slowly, straightens the jacket and stands still with the hands together in front.", travel=False),
    "WitnessSpeaks": once(5.0, P + "standing still speaks to a courtroom, opening one hand and then the other, calm.", P + "standing speaks earnestly, a hand on the chest, then open to the front.", travel=False),
}
kb.MOVES = TAKES
kb.TRIES = 2
if __name__ == "__main__":
    kb.main()
