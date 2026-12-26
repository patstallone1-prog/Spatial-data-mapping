"""Basketball moves no free capture has, asked of NVIDIA's Kimodo with the project's own driver
(tools/avatars/kimodo_batch.py, docs/85): passes, steals, contests, closeouts, other shots.

    kimodo_takes.py --out .mocap/kimodo [--workers 2]

The posture comes first in each prompt, then the hands. Every take is looked at before it is used
(clips.py names the ones kept).
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
import kimodo_batch as kb

B = "A basketball player "
def once(dur, *prompts, travel=True):
    return {"kind": "once", "blend": "pick", "dur": dur, "travel": travel, "prompts": list(prompts)}
def loop(dur, *prompts):
    return {"kind": "loop", "blend": "chain", "dur": dur, "travel": True, "segments": 2, "prompts": list(prompts)}
TAKES = {
    "ChestPass": once(1.2, B + "holds the ball at the chest with both hands, steps forward and pushes a two-handed chest pass straight ahead.",
                      B + "with knees bent throws a quick two-handed chest pass forward, arms extending fully, thumbs down.",
                      B + "stands with the ball in both hands and snaps a two-handed chest pass forward."),
    "BouncePass": once(1.2, B + "holds the ball at the waist with both hands, bends the knees, steps forward and pushes the ball down and forward for a bounce pass.",
                       B + "crouches low and throws a two-handed bounce pass forward toward the floor."),
    "OverheadPass": once(1.3, B + "raises the ball over the head with both hands, steps forward and throws a two-handed overhead pass.",
                         B + "standing tall holds the ball above the forehead with both hands and throws it forward."),
    "OneHandPass": once(1.2, B + "steps to the side and throws a one-handed push pass forward with the right hand from the shoulder.",
                        B + "whips a one-handed pass forward with the right hand from the hip while stepping."),
    "Steal": once(1.0, B + "in a low defensive stance quickly swipes forward with the right hand to steal the ball, then pulls the hand back.",
                  B + "crouched in a defensive stance pokes the right hand forward and down at a ball, then recovers.",
                  B + "low in a defensive stance lunges forward with the right foot and reaches with the right hand at waist height."),
    "Contest": once(1.3, B + "runs forward, jumps straight up and raises the right hand high to block a shot, then lands on both feet.",
                    B + "in a defensive stance jumps up vertically with the right arm stretched fully overhead to contest a shot, then lands.",
                    B + "steps forward and jumps with both hands high above the head to block a shot, then lands softly."),
    "Closeout": once(1.4, B + "sprints forward then chops the feet into short steps, stops in a low stance and raises one hand high to contest.",
                     B + "runs forward, slows down with short quick steps and stops crouched with the right hand up."),
    "JumpShot": once(1.6, B + "bends the knees with the ball in both hands, jumps straight up and shoots a jump shot with the right hand, following through, then lands.",
                     B + "takes a quick jump shot, rising straight up, right arm extending overhead with a wrist flick, landing on both feet.",
                     B + "catches the ball with bent knees and shoots a smooth three point jump shot with the right hand, holding the follow through."),
    "Fadeaway": once(1.7, B + "jumps backward away from the basket while shooting a fadeaway jump shot with the right hand, landing on both feet.",
                     B + "leans back and hops backward, shooting the ball with the right hand overhead, then lands."),
    "StepBack": once(1.9, B + "takes a hard step back with the left foot, plants both feet, then jumps straight up and shoots with the right hand."),
    "Floater": once(1.6, B + "runs forward, jumps off the left foot and softly pushes the ball up high with the right hand in a floater, then lands."),
    "Layup": once(1.9, B + "runs forward, takes two long steps, jumps off the left foot with the right knee up and lays the ball up high with the right hand, then lands.",
                  B + "drives forward, jumps off the left foot and stretches the right arm up to lay the ball gently against the backboard, then lands running."),
    "HookShot": once(1.7, B + "stands sideways, steps with the left foot, jumps and swings the right arm up over the head in a hook shot, then lands."),
    "ReverseLayup": once(1.9, B + "runs forward past the basket, jumps off the left foot and lays the ball up backwards over the head with the right hand, then lands."),
    "SetShot": once(1.5, B + "stands with feet together, dips the knees and shoots a free throw with the right hand without jumping, holding the follow through.", travel=False),
    "CallForBall": once(1.6, "A person stands ready with bent knees and holds both hands out in front of the chest, asking for a pass.",
                        "A person raises the right hand high and waves to ask for a pass.", travel=False),
    "Celebrate": once(1.6, "A person pumps the right fist twice in celebration.", "A person claps both hands twice in front of the chest, pleased.",
                      "A person nods and points forward with the right hand, pleased.", travel=False),
    "Dejected": once(1.8, "A person puts both hands on top of the head, disappointed, then lets them drop.", "A person shakes the head and slaps the right thigh, annoyed.", travel=False),
    "HandsOnKnees": loop(3.0, "A tired person bends forward with both hands resting on the knees, breathing hard."),
    "BoxOut": loop(1.8, B + "stands wide and low with both arms out to the sides, pushing backwards slowly with the hips to box out."),
    "DenyStance": loop(1.6, B + "slides sideways to the left in a low defensive stance with arms spread wide.",
                       B + "stands in a low wide defensive stance with both hands up and active, feet moving in small quick steps."),
}
for k, s in TAKES.items():
    s["n"] = len(s["prompts"])
kb.MOVES = TAKES
kb.TRIES = 2
if __name__ == "__main__":
    kb.main()
