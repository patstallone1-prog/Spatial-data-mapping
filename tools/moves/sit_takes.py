"""Sitting down, sitting and getting up, one take for each kind of seat (docs/211), and a bite and a drink, asked of NVIDIA's
Kimodo with the project's own driver (tools/avatars/kimodo_batch.py, docs/85).

    python tools/moves/sit_takes.py --out "<library>/src/kimodo" [--workers 2] [--only SeatChair ...]

Each seat's take is one piece: stood, down, sat, up. So the three moves cut out of it (takes.py) share one pose on the seat.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
import kimodo_batch as kb  # noqa: E402

P = "A person "


def seat(down, sits, up, n=3, times=(2.0, 2.6, 2.8, 2.6), before=P + "stands still, arms hanging at the sides."):
    return {"kind": "once", "blend": "pick", "dur": 9.0, "travel": True, "prompts": [down] * n, "segs": list(zip([before, P + down, P + sits, P + up], times))}


def once(dur, *prompts, hand=None):
    return {"kind": "once", "blend": "pick", "dur": dur, "travel": False, "prompts": [P + p for p in prompts], **({"hand": hand} if hand else {})}


TAKES = {
    # An upright chair: at a table, at a desk, in court, in a waiting room.
    "SeatChair": seat("bends the knees, lowers the hips back on to a chair behind them and sits down upright, feet staying flat on the floor.",
                      "sits upright on a chair, feet flat on the floor, hands resting on the thighs.",
                      "sitting on a chair leans forward and stands straight up, feet staying in place."),
    # A sofa or an armchair: low and deep, leant back in.
    # ("Low", "soft": it sits on the floor. An armchair, and the height is the seat's own: KerbsideSeat.cpp.)
    "SeatSofa": seat("lowers the hips back on to an armchair behind them, one hand reaching back for its arm, and sits down.",
                     "sits on an armchair leaning far back against its back, feet on the floor, hands resting on the arms.",
                     "sitting on an armchair leans well forward, pushes up with both hands on its arms and stands up."),
    # A bench in the street, a bleacher: no arms, sat on loosely.
    "SeatBench": seat("sits down on a park bench behind them, both feet staying on the ground.",
                      "sits on a bench leaning forward a little, forearms resting on the thighs, hands loosely together.",
                      "sitting on a bench puts both hands on the knees and stands up."),
    # A high stool at a bar: a hip up on to it, a foot on its rung.
    "SeatStool": seat("half turned, pushes up on the toes and slides the hips back up on to a high bar stool behind them, one foot lifted on to its foot rest.",
                      "sits upright on a high bar stool, feet up on the foot rest, hands resting on the thighs.",
                      "sitting on a high bar stool puts one foot down on the floor, slides forward off it and stands."),
    # A footstool, a low step: the knees well over the hips.
    "SeatLow": seat("bends the knees deeply and sits down on a small stool as high as the shins behind them, feet staying flat on the floor.",
                    "sits on a small stool, knees a little higher than the hips, forearms resting on the knees.",
                    "sitting on a small stool leans far forward and rises to standing."),
    # The edge of a bed: the hands beside.
    "SeatBed": seat("sits down on the edge of a bed behind them, both hands going down on the mattress beside the hips.",
                    "sits on the edge of a bed, both hands flat on the mattress beside the hips, head a little down.",
                    "sitting on the edge of a bed pushes off with both hands beside the hips and stands up."),
    # (Asked again: the first stools stood for five seconds first, the first low ones sat on the floor.)
    "SeatStoolHop": seat("hops up backwards on to a high bar stool and sits on it with both feet off the ground.",
                         "sits upright on a high bar stool, both feet resting on its foot rest off the ground, hands on the thighs.",
                         "sitting on a high bar stool slides forward off it and lands standing on both feet."),
    "SeatStep": seat("sits down on a low step behind them, knees up high, feet flat on the ground in front.",
                     "sits on a low step, knees high, leaning forward with the forearms resting on the knees.",
                     "sitting on a low step leans far forward over the feet and stands up."),
    # A chair pushed in under a table, a booth: in from the side, the legs swung round after.
    "SeatSide": seat("stands beside a chair and sits down on it sideways, then turns on the seat to the left and swings both legs round to the front.",
                     "sits upright on a chair, feet flat on the floor, hands resting on the thighs.",
                     "sitting on a chair turns on the seat to the right, swings both legs out to the side and stands up.", n=4),
    # (Those stepped round the corner and stood up straight into the table. Sat down facing sideways, and turned on the seat.)
    "SeatTurn": {"kind": "once", "blend": "pick", "dur": 9.0, "travel": True, "prompts": ["turned on the seat"] * 5, "segs": [
        (P + "stands still and then sits down on a chair behind them.", 2.4),
        (P + "sitting on a chair turns to the left on the seat, stepping both feet round to the left, until the whole body faces left.", 2.4),
        (P + "sits upright on a chair, feet flat on the floor, hands resting on the thighs.", 1.2),
        (P + "sitting on a chair turns to the right on the seat, stepping both feet round to the right, until the whole body faces right, then stands up.", 4.0)]},
    # A bite and a drink (the coordinator's, under R).
    # A jump on the spot, and one out of a run off one foot: the knees bent and the arms back first (docs/211).
    "JumpStand": {**once(4.0, "stands still, bends the knees and swings both arms back, jumps straight up off both feet with the arms swinging up, lands on both feet with bent knees and stands up.",
                         "stands, crouches quickly with the arms back, jumps up in place and lands softly on both feet.",
                         "stands still and makes one vertical jump, both arms swinging back and then up, lands and stands."), "travel": True},
    "JumpRun": {**once(5.0, "runs forward, lowers the hips, leaps forward off one foot over a low obstacle, lands on the other foot and keeps running.",
                       "is running forward and jumps over a low plank in one leap, lands and runs on.",
                       "jogs forward, jumps off the left foot over a puddle, lands on the right foot and jogs on."), "travel": True},
    "EatStand": once(2.6, "standing still lifts a sandwich in the right hand to the mouth, takes a bite, lowers the hand and chews.", "standing still eats a snack with the right hand: the hand up to the mouth, a bite, the hand down again.",
                     "stands and takes one bite of food held in the right hand.", hand="right"),
    "DrinkStand": once(2.6, "standing still lifts a cup in the right hand to the lips, tips the head back a little to drink, and lowers the cup.", "stands and takes one sip from a cup in the right hand, then lowers it.",
                       "standing drinks from a bottle with the right hand and lowers it.", hand="right"),
    "SitEat": once(2.6, "sitting on a chair lifts a sandwich in the right hand to the mouth, takes a bite, lowers the hand and chews.", "sits on a chair and takes one bite of food held in the right hand.",
                   "sitting upright on a chair eats with the right hand, feet still on the floor.", hand="right"),
    "SitDrink": once(2.6, "sitting on a chair lifts a cup in the right hand to the lips, drinks, and lowers the cup.", "sits on a chair and takes one sip from a cup in the right hand, then lowers it.",
                     "sitting upright on a chair drinks from a glass with the right hand, feet still on the floor.", hand="right"),
}
plain = kb.segments_for
kb.segments_for = lambda spec, prompt: [(t, int(round(s * kb.FPS))) for t, s in spec["segs"]] if spec.get("segs") else plain(spec, prompt)
kb.MOVES = TAKES
kb.TRIES = 2
if __name__ == "__main__":
    kb.main()
