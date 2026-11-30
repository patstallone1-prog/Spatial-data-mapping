"""Every move the game's people play, with the variations Kimodo makes of each (docs/85).

NVIDIA's Kimodo (Kimodo-SOMA-RP, a motion diffusion model trained on 700 h of optical motion
capture; NVIDIA Open Model License, outputs usable in a product) is asked for each move by text
prompts, at 30 fps. A move gets 2-5 variations: the same action done slightly differently -- the
weight on the other foot, the arm a little higher, quicker or more tired -- so that no two people
(and no two of your own punches) move alike. Each variation is a clip in
``docs/city/models/moves/variants/<body>.glb`` named ``<Move>~<k>``; the original clip (where one
exists) is variation 0.

How a move's variations are played (``blend``; docs/85 section 2):

- ``mix``: a one-off move. One variation is played, chosen at random (never the one just played),
  with a second laid over it at 20-45 % weight, fitted to the first's length -- every play is a new
  mixture, not one of a few takes.
- ``pick``: a one-off whose phases differ too much to average (a fall, a throw, getting into a
  car): one variation, at random, played alone.
- ``chain``: a held loop (standing, talking, sitting). It is made of short loops, and each time
  one comes round the next is chosen (never the same twice running) and cross-faded at the seam;
  a second one is laid under it at 15-30 % so the seams never show as the same pose.
- ``gait``: a step cycle (jog, sprint, stairs, swimming). Variations are cut to start on the same
  footfall, so two can be blended in step; the second at up to 30 %.

``prompts``: one per variation (k = 1..n). ``dur``: the length of the move in the game (s; a
one-off is trimmed to its action, a loop is cut to a whole number of cycles near it). ``hand``:
the hand that must do the work (a variation using the other is generated again). ``segments``: a
loop made of small loops (a list of prompts run back to back, stitched by Kimodo's transitions)
before the best loop is cut from it.
"""

from __future__ import annotations

#: The model, and how it is asked.
MODEL = "Kimodo-SOMA-RP-v1"
FPS = 30

# Short-hands for the prompts: every variation keeps the person on the spot unless the move
# travels, and facing forward.
_SPOT = " The person stays on the spot."


def _v(*prompts: str) -> list[str]:
    return list(prompts)


#: name -> spec. ``new``: a move the game had no clip for (posed, or not done at all): ``hook`` says
#: where it is played.
#: A stroke swum lying flat (``lying``): Kimodo has no water, so its swimmer lies on the ground and
#: strokes on the spot (the batch's "did not go forward" does not apply: the game moves the body);
#: the prep lifts it to where the captured SwimStroke floats, as fractions of the standing hips'
#: height: up (its hips 1.41 m over the rig's origin, against 0.97 m standing) and ahead (0.56 m).
FLOAT = {"up": 1.46, "ahead": 0.58}

MOVES: dict[str, dict] = {
    # ---- standing and getting about (the walker's own three clips, and the crowd's idle) ------
    "Idle": {"kind": "loop", "blend": "chain", "n": 5, "dur": 4.0, "base": True, "segments": 3, "prompts": _v(
        "A person stands relaxed, breathing, shifting their weight slightly from one foot to the other.",
        "A person stands idle with arms loose at their sides, glancing a little to the left and right.",
        "A person stands waiting, weight on the right leg, then settles back onto both feet.",
        "A person stands still, rolls their shoulders slightly and lets their arms hang.",
        "A person stands casually, touching their hands together in front of them, then letting go.")},
    "Walk": {"kind": "loop", "blend": "gait", "n": 4, "dur": 1.1, "base": True, "travel": True, "segments": 2, "prompts": _v(
        "A person walks forward at a normal pace, arms swinging naturally.",
        "A person walks forward casually, arms swinging a little less, relaxed shoulders.",
        "A person walks forward purposefully with a slightly longer stride.",
        "A person walks forward at an easy pace, head turning slightly as they look around.")},
    "Run": {"kind": "loop", "blend": "gait", "n": 3, "dur": 0.75, "base": True, "travel": True, "segments": 2, "prompts": _v(
        "A person runs forward at a steady pace.",
        "A person runs forward, arms pumping, leaning a little forward.",
        "A person jogs quickly forward with a loose relaxed running style.")},
    "Jog": {"kind": "loop", "blend": "gait", "n": 3, "dur": 0.92, "travel": True, "segments": 2, "prompts": _v(
        "A person jogs forward at an easy pace.",
        "A person jogs forward lightly with relaxed arms.",
        "A person jogs forward, slightly tired, arms low.")},
    "Sprint": {"kind": "loop", "blend": "gait", "n": 3, "dur": 0.67, "travel": True, "segments": 2, "prompts": _v(
        "A person sprints forward as fast as they can.",
        "A person sprints forward, arms driving hard.",
        "A person sprints forward, leaning forward, long strides.")},
    "CrouchWalk": {"kind": "loop", "blend": "gait", "n": 3, "dur": 2.0, "travel": True, "segments": 2, "prompts": _v(
        "A person walks forward slowly while crouching low.",
        "A person sneaks forward in a crouch, carefully placing each foot.",
        "A person moves forward crouched, knees bent, one hand slightly forward for balance.")},
    "Crouch": {"kind": "loop", "blend": "chain", "n": 4, "dur": 3.0, "segments": 3, "prompts": _v(
        "A person crouches down and stays crouched, shifting their balance a little." + _SPOT,
        "A person squats on their heels and looks around." + _SPOT,
        "A person crouches low, resting forearms on their knees." + _SPOT,
        "A person crouches and adjusts their footing." + _SPOT)},
    "WalkCarry": {"kind": "loop", "blend": "gait", "n": 3, "dur": 2.0, "travel": True, "segments": 2, "prompts": _v(
        "A person walks forward carrying a box in both arms in front of them.",
        "A person walks forward carrying a heavy box held against their chest.",
        "A person walks forward carefully carrying a wide box with both hands.")},
    "StairsUp": {"kind": "loop", "ground": True, "blend": "gait", "n": 3, "dur": 1.37, "travel": True, "segments": 2, "prompts": _v(
        "A person walks up a flight of stairs.",
        "A person climbs stairs at a steady pace, one hand near the rail.",
        "A person walks up stairs, a little tired.")},
    "StairsDown": {"kind": "loop", "ground": True, "blend": "gait", "n": 3, "dur": 0.93, "travel": True, "segments": 2, "prompts": _v(
        "A person walks down a flight of stairs.",
        "A person walks down stairs carefully, looking at their feet.",
        "A person walks down stairs quickly.")},
    "WalkStart": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.9, "new": True, "travel": True, "carried": True, "hook": "the walker's first step from standing (module 22 setAvatarAction Idle -> Walk)", "prompts": _v(
        "A person standing still starts walking forward.",
        "A person standing still steps off with the left foot and walks forward.",
        "A person standing still starts walking forward briskly.")},
    "WalkStop": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.9, "new": True, "travel": True, "carried": True, "hook": "the walker's last step into standing (module 22 Walk -> Idle)", "prompts": _v(
        "A person walking forward comes to a stop and stands still.",
        "A person walking forward slows down and stops, feet together.",
        "A person walking forward stops abruptly.")},
    "TurnLeft": {"kind": "once", "spin": True, "blend": "mix", "n": 3, "dur": 0.9, "new": True, "hook": "a step turn in place (walkSteer)", "prompts": _v(
        "A person standing turns ninety degrees to their left in place.",
        "A person turns to the left with two small steps.",
        "A person pivots on the spot to face left.")},
    "TurnRight": {"kind": "once", "spin": True, "blend": "mix", "n": 3, "dur": 0.9, "new": True, "hook": "a step turn in place (walkSteer)", "prompts": _v(
        "A person standing turns ninety degrees to their right in place.",
        "A person turns to the right with two small steps.",
        "A person pivots on the spot to face right.")},

    # ---- small things people do while they stand (fidgets: the crowd's idle and yours) --------
    "CheckWatch": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.5, "new": True, "hook": "idle fidget", "prompts": _v(
        "A person lifts their left wrist and looks at their watch, then lowers it." + _SPOT,
        "A person glances at the watch on their left wrist." + _SPOT,
        "A person checks the time on their wrist impatiently." + _SPOT)},
    "LookAround": {"kind": "once", "blend": "mix", "n": 4, "dur": 3.0, "new": True, "hook": "idle fidget; before crossing (look both ways)", "prompts": _v(
        "A person standing looks to the left, then to the right." + _SPOT,
        "A person standing turns their head to look over their shoulder, then back." + _SPOT,
        "A person standing looks left and right as if about to cross a street." + _SPOT,
        "A person standing looks up and around curiously." + _SPOT)},
    "Stretch": {"kind": "once", "blend": "mix", "n": 3, "dur": 3.0, "new": True, "hook": "idle fidget", "prompts": _v(
        "A person stretches their arms above their head and then relaxes." + _SPOT,
        "A person stretches their back, arms out, then lets them fall." + _SPOT,
        "A person rolls their neck and stretches their shoulders." + _SPOT)},
    "ScratchHead": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.0, "new": True, "hook": "idle fidget; thinking", "prompts": _v(
        "A person scratches the back of their head with their right hand." + _SPOT,
        "A person rubs the back of their neck with their right hand." + _SPOT,
        "A person touches their chin, thinking." + _SPOT)},
    "Yawn": {"kind": "once", "blend": "mix", "n": 2, "dur": 2.5, "new": True, "hook": "idle fidget at night", "prompts": _v(
        "A person yawns and covers their mouth with their hand." + _SPOT,
        "A person yawns and stretches a little." + _SPOT)},
    "Cough": {"kind": "once", "blend": "mix", "n": 2, "dur": 1.8, "new": True, "hook": "idle fidget", "prompts": _v(
        "A person coughs into their elbow." + _SPOT,
        "A person sneezes into their hand." + _SPOT)},
    "ShiftWeight": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.0, "new": True, "hook": "idle fidget", "prompts": _v(
        "A person standing shifts their weight onto the left leg." + _SPOT,
        "A person standing shifts their weight onto the right leg and puts a hand on their hip." + _SPOT,
        "A person standing crosses one foot over the other." + _SPOT)},
    "TieShoe": {"kind": "once", "blend": "pick", "n": 2, "dur": 5.0, "new": True, "hook": "idle fidget (rare)", "prompts": _v(
        "A person kneels down on one knee, ties their shoelace and stands back up." + _SPOT,
        "A person bends down to tie their shoe and stands up." + _SPOT)},

    # ---- talking and gestures -----------------------------------------------------------------
    "Talk": {"kind": "loop", "blend": "chain", "n": 5, "dur": 3.0, "segments": 3, "prompts": _v(
        "A person stands talking to someone, gesturing with both hands." + _SPOT,
        "A person stands talking, one hand moving as they explain something." + _SPOT,
        "A person stands chatting casually, shrugging a little." + _SPOT,
        "A person stands listening and nodding, then speaks with a small hand gesture." + _SPOT,
        "A person stands arguing politely, pointing with their right hand." + _SPOT)},
    "Phone": {"kind": "loop", "blend": "chain", "n": 4, "dur": 3.0, "segments": 3, "hand": "right", "prompts": _v(
        "A person stands talking on a phone held to their right ear." + _SPOT,
        "A person stands on a phone call, right hand at the ear, left hand gesturing." + _SPOT,
        "A person stands on the phone, shifting weight while listening." + _SPOT,
        "A person holds a phone to their right ear and paces a little on the spot." + _SPOT)},
    "FoldArms": {"kind": "loop", "blend": "chain", "n": 4, "dur": 2.5, "segments": 3, "prompts": _v(
        "A person stands with arms folded across their chest." + _SPOT,
        "A person stands with arms crossed, shifting weight impatiently." + _SPOT,
        "A person stands with folded arms, tapping a foot." + _SPOT,
        "A person stands with arms crossed, looking around." + _SPOT)},
    "No": {"kind": "loop", "blend": "chain", "n": 3, "dur": 2.5, "segments": 2, "prompts": _v(
        "A person shakes their head no and waves a hand dismissively." + _SPOT,
        "A person shakes their head and crosses their arms." + _SPOT,
        "A person shakes their head slowly, disappointed." + _SPOT)},
    "Yes": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.0, "prompts": _v(
        "A person nods yes." + _SPOT,
        "A person nods enthusiastically and gives a thumbs up." + _SPOT,
        "A person nods slowly in agreement." + _SPOT)},
    "Call": {"kind": "once", "blend": "mix", "n": 4, "dur": 2.5, "hand": "right", "prompts": _v(
        "A person raises their right arm and waves to get someone's attention." + _SPOT,
        "A person waves hello with their right hand." + _SPOT,
        "A person hails a taxi with their right arm raised high." + _SPOT,
        "A person calls out and beckons someone over with their right hand." + _SPOT)},
    "Point": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.0, "new": True, "hand": "right", "hook": "giving directions; talkTo", "prompts": _v(
        "A person points ahead with their right arm." + _SPOT,
        "A person points to the right with their right hand while talking." + _SPOT,
        "A person points at something down the street." + _SPOT)},

    # ---- hands at work: reaching, taking, giving ---------------------------------------------
    "PickUp": {"kind": "once", "blend": "mix", "n": 4, "dur": 1.0, "hand": "right", "prompts": _v(
        "A person picks up an object from a table with their right hand." + _SPOT,
        "A person reaches forward and takes something off a table." + _SPOT,
        "A person picks something up from a counter and looks at it." + _SPOT,
        "A person quickly grabs an item from a shelf at waist height." + _SPOT)},
    "PickUpFloor": {"kind": "once", "blend": "mix", "n": 4, "dur": 2.0, "new": True, "hand": "right", "hook": "pick up a thing from the ground (afterPose pickup)", "prompts": _v(
        "A person bends down and picks something up from the floor with their right hand." + _SPOT,
        "A person standing up squats down, picks an object up off the ground and stands up again." + _SPOT,
        "A person standing bends at the waist to pick up something small from the ground with their right hand, then straightens up." + _SPOT,
        "A person crouches, picks up a box with both hands and stands up." + _SPOT)},
    "SetDown": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.6, "new": True, "hand": "right", "hook": "set a thing down (setDownPose)", "prompts": _v(
        "A person bends down and puts an object on the floor." + _SPOT,
        "A person standing up places something on a table in front of them." + _SPOT,
        "A person carefully sets a box down on the ground." + _SPOT)},
    "ReachHigh": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.6, "new": True, "hand": "right", "hook": "a high shelf (reachPose over 1.75 m)", "prompts": _v(
        "A person reaches up to a high shelf with their right hand and takes something." + _SPOT,
        "A person stands on their toes to reach something high up." + _SPOT,
        "A person reaches up above their head and pulls an item down." + _SPOT)},
    "HandOver": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.6, "new": True, "hand": "right", "hook": "hand a thing to someone (favours, couriers, clerks)", "prompts": _v(
        "A person hands an object to someone in front of them with their right hand." + _SPOT,
        "A person gives a package to someone with both hands." + _SPOT,
        "A person passes something across a counter." + _SPOT)},
    "Receive": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.6, "new": True, "hand": "right", "hook": "take what is handed over (shop counter)", "prompts": _v(
        "A person reaches out and takes an object handed to them." + _SPOT,
        "A person receives a package with both hands." + _SPOT,
        "A person takes a bag across a counter." + _SPOT)},
    "Interact": {"kind": "once", "blend": "mix", "n": 4, "dur": 2.0, "hand": "right", "prompts": _v(
        "A person reaches forward and presses a button with their right hand." + _SPOT,
        "A person reaches out and turns a handle in front of them." + _SPOT,
        "A person operates a machine in front of them with their right hand." + _SPOT,
        "A person reaches forward to touch something at chest height." + _SPOT)},
    "PressButton": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.2, "new": True, "hand": "right", "hook": "lift, crossing button, till", "prompts": _v(
        "A person presses a button on the wall with their right index finger." + _SPOT,
        "A person pushes a crosswalk button and waits." + _SPOT,
        "A person taps a card on a payment terminal." + _SPOT)},
    "OpenDoor": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.6, "new": True, "hand": "right", "hook": "Enter at a door or gate (module 25 door swing)", "prompts": _v(
        "A person grabs a door handle with their right hand and pulls the door open.",
        "A person pushes a door open with their right hand and steps forward.",
        "A person opens a door by its handle.")},
    "Consume": {"kind": "once", "blend": "mix", "n": 4, "dur": 1.4, "hand": "right", "prompts": _v(
        "A person drinks from a bottle held in their right hand." + _SPOT,
        "A person takes a bite of food held in their right hand." + _SPOT,
        "A person sips from a cup." + _SPOT,
        "A person eats something quickly from their hand." + _SPOT)},
    "WipeMouth": {"kind": "once", "blend": "mix", "n": 2, "dur": 1.5, "new": True, "hand": "right", "hook": "after eating (eat-play)", "prompts": _v(
        "A person wipes their mouth with a napkin." + _SPOT,
        "A person wipes their mouth with the back of their hand." + _SPOT)},
    "OpenChest": {"kind": "once", "blend": "pick", "n": 3, "dur": 1.4, "prompts": _v(
        "A person bends down, lifts open the lid of a chest on the floor and straightens up." + _SPOT,
        "A person opens the lid of a box on the floor." + _SPOT,
        "A person opens a car trunk and looks inside." + _SPOT)},
    "CarryTray": {"kind": "loop", "blend": "gait", "n": 2, "dur": 1.1, "new": True, "travel": True, "segments": 2, "hook": "staff carrying a tray (restaurant)", "prompts": _v(
        "A waiter walks forward carrying a tray at shoulder height on one hand.",
        "A person walks forward carefully carrying a tray with both hands.")},
    "PushCart": {"kind": "loop", "blend": "gait", "n": 2, "dur": 1.2, "new": True, "travel": True, "segments": 2, "hook": "a shopping cart's handle in both hands", "prompts": _v(
        "A person walks forward pushing a shopping cart with both hands.",
        "A person walks slowly pushing a cart.")},
    "Browse": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.0, "new": True, "segments": 3, "hook": "a shopper at a shelf (shop-floor)", "prompts": _v(
        "A person stands looking at items on a shelf in front of them." + _SPOT,
        "A person leans in to read a label on a shelf." + _SPOT,
        "A person browses a shelf, looking up and down." + _SPOT)},

    # ---- tools and force ---------------------------------------------------------------------
    "Push": {"kind": "loop", "blend": "chain", "n": 3, "dur": 2.7, "segments": 2, "prompts": _v(
        "A person shoves someone with both hands." + _SPOT,
        "A person standing upright pushes hard forward with both hands at chest height against something heavy." + _SPOT,
        "A person pushes someone away angrily." + _SPOT)},
    "PushObject": {"kind": "loop", "blend": "gait", "n": 3, "dur": 2.0, "travel": True, "segments": 2, "prompts": _v(
        "A person pushes a heavy crate forward with both hands, walking slowly.",
        "A person leans into a heavy object and pushes it forward.",
        "A person pushes a stalled car forward.")},
    "Kneel": {"kind": "loop", "blend": "chain", "n": 3, "dur": 5.0, "segments": 3, "prompts": _v(
        "A person kneels on one knee and works on something on the ground with their hands." + _SPOT,
        "A person kneels and fixes something low in front of them." + _SPOT,
        "A person kneels on both knees, working with their hands." + _SPOT)},
    "Dig": {"kind": "loop", "blend": "chain", "n": 3, "dur": 4.8, "segments": 2, "prompts": _v(
        "A person digs with a shovel." + _SPOT,
        "A person shovels dirt, lifting and throwing it to the side." + _SPOT,
        "A person digs a hole with a spade, tired." + _SPOT)},
    "Chop": {"kind": "loop", "blend": "chain", "n": 3, "dur": 1.0, "segments": 2, "prompts": _v(
        "A person chops wood with an axe." + _SPOT,
        "A person swings an axe down at a log repeatedly." + _SPOT,
        "A person chops with a heavy tool, tired." + _SPOT)},
    "ChopHeld": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.4, "prompts": _v(
        "A person swings a heavy axe overhead and down with both hands." + _SPOT,
        "A person brings a sledgehammer down with both hands." + _SPOT,
        "A person chops downward with a heavy tool." + _SPOT)},
    "SwingHeld": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.5, "hand": "right", "prompts": _v(
        "A person swings a bat across in front of them with the right hand." + _SPOT,
        "A person swings a stick sideways." + _SPOT,
        "A person swings a club in a wide arc." + _SPOT)},
    "SwingA": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.45, "hand": "right", "prompts": _v(
        "A person slashes forward with a sword in their right hand." + _SPOT,
        "A person swings a stick down and across with their right hand." + _SPOT,
        "A person makes a quick forehand swing with their right hand." + _SPOT)},
    "SwingB": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.5, "hand": "right", "prompts": _v(
        "A person swings a sword backhand with their right hand." + _SPOT,
        "A person makes a quick backhand swing." + _SPOT,
        "A person slashes across from right to left." + _SPOT)},
    "Throw": {"kind": "once", "blend": "pick", "n": 4, "dur": 1.35, "hand": "right", "prompts": _v(
        "A person throws a ball overhand with their right arm." + _SPOT,
        "A person throws a rock forward overhand." + _SPOT,
        "A person tosses an object underhand with their right hand." + _SPOT,
        "A person throws something hard and far with their right arm." + _SPOT)},
    "Aim": {"kind": "loop", "blend": "chain", "n": 2, "dur": 2.0, "segments": 2, "prompts": _v(
        "A person aims a pistol forward with both hands." + _SPOT,
        "A person holds a pistol aimed forward, steady." + _SPOT)},

    # ---- fists -------------------------------------------------------------------------------
    "PunchGuard": {"kind": "once", "blend": "mix", "n": 4, "dur": 0.85, "prompts": _v(
        "A person raises their fists into a boxing guard." + _SPOT,
        "A person brings both fists up to protect their face." + _SPOT,
        "A person squares up and raises their fists, ready to fight." + _SPOT,
        "A person takes a fighting stance with fists up." + _SPOT)},
    "PunchJab": {"kind": "once", "blend": "mix", "n": 5, "dur": 0.85, "hand": "left", "prompts": _v(
        "A person throws a quick jab with the left fist." + _SPOT,
        "A person throws a sharp left jab and pulls it back to guard." + _SPOT,
        "A person snaps a short left jab, leaning slightly forward." + _SPOT,
        "A person throws a relaxed left jab." + _SPOT,
        "A person throws a fast straight punch with the left hand." + _SPOT)},
    "PunchCross": {"kind": "once", "blend": "mix", "n": 5, "dur": 1.0, "hand": "right", "prompts": _v(
        "A person throws a powerful right cross punch." + _SPOT,
        "A person throws a straight right punch, turning their hips." + _SPOT,
        "A person throws a hard right hand punch and brings it back." + _SPOT,
        "A person punches forward with the right fist." + _SPOT,
        "A person throws a heavy right punch, stepping into it." + _SPOT)},
    "PunchHook": {"kind": "once", "blend": "mix", "n": 4, "dur": 0.5, "hand": "right", "prompts": _v(
        "A person throws a right hook punch." + _SPOT,
        "A person swings a wide right hook." + _SPOT,
        "A person throws a tight right hook to the head." + _SPOT,
        "A person throws a looping right punch." + _SPOT)},
    "PunchHookRec": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.6, "prompts": _v(
        "A person recovers from a punch and returns to a fighting stance." + _SPOT,
        "A person pulls their fist back after a hook and raises their guard." + _SPOT,
        "A person resets their stance after throwing a punch." + _SPOT)},
    "Block": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.8, "new": True, "hook": "a blow coming at you while your guard is up", "prompts": _v(
        "A person blocks a punch with their forearms." + _SPOT,
        "A person flinches and covers their head with their arms." + _SPOT,
        "A person ducks and covers." + _SPOT)},

    # ---- being hit, going down, getting up ---------------------------------------------------
    "HitChest": {"kind": "once", "blend": "mix", "n": 4, "dur": 0.4, "prompts": _v(
        "A person gets punched in the stomach and doubles over slightly." + _SPOT,
        "A person is hit in the chest and recoils." + _SPOT,
        "A person takes a blow to the body and staggers a little." + _SPOT,
        "A person is shoved in the chest and leans back." + _SPOT)},
    "HitHead": {"kind": "once", "blend": "mix", "n": 4, "dur": 0.45, "prompts": _v(
        "A person gets punched in the face and their head snaps back." + _SPOT,
        "A person is hit on the side of the head and turns away." + _SPOT,
        "A person takes a punch to the jaw and staggers." + _SPOT,
        "A person is slapped and recoils." + _SPOT)},
    "Knockback": {"kind": "once", "blend": "pick", "n": 3, "dur": 0.9, "travel": True, "prompts": _v(
        "A person is hit hard and stumbles backwards.",
        "A person is pushed and staggers back two steps.",
        "A person gets knocked back and catches their balance.")},
    "Stumble": {"kind": "once", "blend": "pick", "n": 3, "dur": 1.5, "new": True, "travel": True, "hook": "act stumble / a trip on a kerb", "prompts": _v(
        "A person walking trips and stumbles forward, then regains their balance.",
        "A person stumbles sideways and catches themselves.",
        "A person trips on something and nearly falls.")},
    "Fall": {"kind": "once", "blend": "pick", "n": 3, "dur": 2.4, "travel": True, "prompts": _v(
        "A person collapses and falls to the ground.",
        "A person is knocked down and falls onto their back.",
        "A person faints and slumps to the ground.")},
    "GetUp": {"kind": "once", "blend": "pick", "n": 3, "dur": 1.6, "prompts": _v(
        "A person lying on their back gets up to a standing position." + _SPOT,
        "A person lying on the ground rolls over and pushes themselves up to stand." + _SPOT,
        "A person lying flat on the ground slowly gets up to standing, hurt." + _SPOT)},
    "LieHurt": {"kind": "loop", "blend": "chain", "n": 3, "dur": 4.0, "new": True, "segments": 3, "hook": "a casualty on the ground waiting for the ambulance (crash-scene)", "prompts": _v(
        "A person lies on their back on the ground, injured, moving slightly." + _SPOT,
        "A person lies on the ground holding their leg in pain." + _SPOT,
        "A person lies on their side on the ground, breathing heavily." + _SPOT)},

    # ---- sitting -----------------------------------------------------------------------------
    "SitDown": {"kind": "once", "blend": "pick", "n": 3, "dur": 1.3, "prompts": _v(
        "A person standing sits down on a chair behind them." + _SPOT,
        "A person sits down on a bench, putting a hand down first." + _SPOT,
        "A person tiredly drops into a chair." + _SPOT)},
    "StandUp": {"kind": "once", "blend": "pick", "n": 3, "dur": 1.0, "prompts": _v(
        "A person sitting on a chair stands up." + _SPOT,
        "A person sitting pushes on their knees and stands up." + _SPOT,
        "A person quickly gets up from a chair." + _SPOT)},
    "Sit": {"kind": "loop", "blend": "chain", "n": 4, "dur": 3.0, "segments": 3, "prompts": _v(
        "A person sits on a chair, relaxed." + _SPOT,
        "A person sits on a bench, leaning back slightly." + _SPOT,
        "A person sits with their hands on their knees, looking around." + _SPOT,
        "A person sits leaning forward, elbows on knees." + _SPOT)},
    "SeatIdle": {"kind": "loop", "blend": "chain", "n": 5, "dur": 4.0, "segments": 3, "prompts": _v(
        "A person sits on a bench, relaxed, shifting slightly." + _SPOT,
        "A person sits on a chair with legs crossed." + _SPOT,
        "A person sits and looks at their phone in their lap." + _SPOT,
        "A person sits, leaning back, arms resting." + _SPOT,
        "A person sits fidgeting, tapping a foot." + _SPOT)},
    "SitTalk": {"kind": "loop", "blend": "chain", "n": 4, "dur": 3.0, "segments": 3, "prompts": _v(
        "A person sits on a chair talking, gesturing with their hands." + _SPOT,
        "A person sits at a table chatting, leaning forward." + _SPOT,
        "A person sits talking and nodding." + _SPOT,
        "A person sits and laughs while talking." + _SPOT)},
    "SitEat": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.0, "new": True, "segments": 3, "hook": "seated at a served meal between bites (sitToMeal)", "prompts": _v(
        "A person sits at a table eating with a fork." + _SPOT,
        "A person sits at a table, eating and chewing, looking around." + _SPOT,
        "A person sits at a table and drinks from a glass." + _SPOT)},
    "Drive": {"kind": "loop", "blend": "chain", "n": 4, "dur": 2.0, "segments": 3, "prompts": _v(
        "A person sits driving a car, both hands on the steering wheel." + _SPOT,
        "A person sits driving, turning the steering wheel slightly." + _SPOT,
        "A person sits driving with one hand on the wheel." + _SPOT,
        "A person sits driving, glancing at the mirrors." + _SPOT)},
    "LeanWall": {"kind": "loop", "blend": "chain", "n": 4, "dur": 4.0, "segments": 3, "prompts": _v(
        "A person leans with their back against a wall, relaxed." + _SPOT,
        "A person leans against a wall with arms crossed." + _SPOT,
        "A person leans on a wall with one foot up against it." + _SPOT,
        "A person leans against a wall looking at a phone." + _SPOT)},

    # ---- cars, buses, the law, the ambulance (the larger sequences) --------------------------
    "CarEnter": {"kind": "once", "spin": True, "blend": "pick", "n": 3, "dur": 2.6, "new": True, "hook": "getting into a driver's seat (car-entry.mjs: turn, sit, legs in)", "prompts": _v(
        "A person opens a car door, ducks down and sits into the driver's seat, swinging their legs in.",
        "A person gets into a car, lowering into the seat and pulling their legs inside.",
        "A person climbs into a car seat quickly.")},
    "CarExit": {"kind": "once", "spin": True, "blend": "pick", "n": 3, "dur": 2.2, "new": True, "hook": "getting out of a car (car-entry.mjs EXIT)", "prompts": _v(
        "A person sitting in a car swings their legs out and stands up out of the car.",
        "A person gets out of a car, pushing up from the seat.",
        "A person climbs out of a car and steps away.")},
    "PoliceCarEnter": {"kind": "once", "blend": "pick", "n": 3, "dur": 2.8, "new": True, "hook": "the arrested put into the back of the squad car (police.mjs seat step)", "prompts": _v(
        "A person standing with hands behind their back bends forward, ducks their head low and sits down onto a low seat.",
        "A standing person with wrists behind their back bows their head and lowers themselves down into a car seat.",
        "A handcuffed person bends and gets into the back of a police car.")},
    "HandsUp": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.0, "new": True, "segments": 2, "hook": "police: hands up (afterPose)", "prompts": _v(
        "A person raises both hands above their head and holds them up, surrendering." + _SPOT,
        "A person puts their hands up nervously." + _SPOT,
        "A person slowly raises their hands to shoulder height, palms out." + _SPOT)},
    "WallSpread": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.0, "new": True, "segments": 2, "hook": "police: hands on the wall (police.mjs wall step)", "prompts": _v(
        # (Kimodo has no wall: the arms are said, not the wall -- straight out ahead at shoulder
        # height, the weight forward onto them.)
        "A person leans forward with both arms stretched straight out in front at shoulder height, palms flat, feet wide apart." + _SPOT,
        "A person standing with feet apart leans slightly forward, both arms straight out ahead at head height, palms forward, head bowed." + _SPOT,
        "A person stands with feet wide apart and both arms raised straight ahead, palms pressed forward, leaning in." + _SPOT)},
    "Cuffed": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.0, "new": True, "segments": 2, "hook": "standing handcuffed (police.mjs cuffed pose)", "prompts": _v(
        "A person stands with their hands behind their back, handcuffed, head down." + _SPOT,
        "A person stands handcuffed, shifting their weight nervously." + _SPOT,
        "A person stands with hands behind their back, looking around." + _SPOT)},
    "CuffedWalk": {"kind": "loop", "blend": "gait", "n": 3, "dur": 1.2, "new": True, "travel": True, "segments": 2, "hook": "walked to the car handcuffed (police.mjs escort)", "prompts": _v(
        "A person walks forward slowly with their hands behind their back.",
        "A handcuffed person walks forward, head down, hands behind their back.",
        "A person with hands behind their back is walked forward reluctantly.")},
    "Cuffing": {"kind": "once", "blend": "mix", "n": 2, "dur": 1.6, "new": True, "hook": "the officer putting the cuffs on (police.mjs cuff step)", "prompts": _v(
        "A police officer stands, both hands together in front at waist height, clicking handcuffs onto someone's wrists." + _SPOT,
        "A person grabs someone's wrists in front of them and twists them together." + _SPOT)},
    "Radio": {"kind": "once", "blend": "mix", "n": 3, "dur": 2.5, "new": True, "hook": "an officer calling it in (police patrol, crash scene)", "prompts": _v(
        "A police officer presses the radio on their left shoulder and speaks into it." + _SPOT,
        "A person tilts their head and talks into a radio on their shoulder." + _SPOT,
        "A person holds a radio to their mouth and talks." + _SPOT)},
    "Halt": {"kind": "once", "blend": "mix", "n": 2, "dur": 1.6, "new": True, "hook": "an officer telling you to stop", "prompts": _v(
        "A police officer holds up their hand, signalling to stop." + _SPOT,
        "A person points and shouts at someone to stop." + _SPOT)},
    "CPR": {"kind": "loop", "blend": "chain", "n": 2, "dur": 3.0, "new": True, "segments": 2, "hook": "the ambulance crew at a casualty (crash-scene treat)", "prompts": _v(
        "A person kneeling upright on both knees pushes straight down with both hands stacked, again and again, like chest compressions." + _SPOT,
        "A person kneels beside someone on the ground and checks on them." + _SPOT)},
    "StretcherLift": {"kind": "once", "blend": "pick", "n": 2, "dur": 2.0, "new": True, "hook": "the crew lifting the stretcher (crash-scene load)", "prompts": _v(
        "A person bends down and lifts a heavy stretcher handle with both hands, standing up." + _SPOT,
        "A person squats, grabs a low bar with both hands and lifts it to waist height." + _SPOT)},
    "StretcherCarry": {"kind": "loop", "blend": "gait", "n": 2, "dur": 1.2, "new": True, "travel": True, "segments": 2, "hook": "the crew wheeling the stretcher to the ambulance", "prompts": _v(
        "A person walks forward pushing a stretcher with both hands low in front of them.",
        "A person walks forward holding a heavy bar with both hands at waist height.")},
    "BusBoard": {"kind": "once", "blend": "pick", "n": 2, "dur": 1.6, "new": True, "travel": True, "hook": "stepping up into a bus at its stop (transit)", "prompts": _v(
        "A person steps up onto a bus step, holding the rail with their right hand.",
        "A person climbs up two steps into a bus.")},
    "BusStand": {"kind": "loop", "blend": "chain", "n": 2, "dur": 3.0, "new": True, "segments": 2, "hook": "standing on a moving bus, a hand on the rail", "prompts": _v(
        "A person stands holding an overhead rail with their right hand, swaying as a bus moves." + _SPOT,
        "A person stands on a moving bus holding a pole, balancing." + _SPOT)},

    # ---- jumping, climbing, water ------------------------------------------------------------
    "JumpUp": {"kind": "once", "blend": "mix", "n": 3, "dur": 0.25, "prompts": _v(
        "A person crouches and jumps straight up." + _SPOT,
        "A person jumps up with both feet." + _SPOT,
        "A person springs up into a jump, arms swinging up." + _SPOT)},
    "JumpStart": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.3, "prompts": _v(
        "A person crouches down, getting ready to jump." + _SPOT,
        "A person bends their knees and swings their arms back to jump." + _SPOT,
        "A person loads up for a big jump." + _SPOT)},
    "JumpAir": {"kind": "loop", "blend": "chain", "n": 2, "dur": 1.0, "segments": 2, "prompts": _v(
        "A person is in the air in the middle of a jump, legs tucked." + _SPOT,
        "A person falls through the air, arms out for balance." + _SPOT)},
    "JumpFall": {"kind": "loop", "blend": "chain", "n": 2, "dur": 0.7, "segments": 2, "prompts": _v(
        "A person falls through the air, arms flailing slightly." + _SPOT,
        "A person drops down from a height, legs ready to land." + _SPOT)},
    "JumpLand": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.25, "prompts": _v(
        "A person lands from a jump, bending their knees, and stands up." + _SPOT,
        "A person lands heavily from a jump and recovers." + _SPOT,
        "A person lands lightly on both feet." + _SPOT)},
    "JumpLanding": {"kind": "once", "blend": "mix", "n": 3, "dur": 1.07, "prompts": _v(
        "A person lands from a jump with knees bending deeply, then rises." + _SPOT,
        "A person drops onto both feet from a jump, absorbing the landing." + _SPOT,
        "A person lands a jump and takes a breath." + _SPOT)},
    "Vault": {"kind": "once", "blend": "pick", "n": 2, "dur": 1.6, "new": True, "travel": True, "carried": "arc", "hook": "vault a low wall (climb-play)", "prompts": _v(
        "A person vaults over a low wall, putting one hand on it.",
        "A person climbs quickly over a low fence.")},
    "Swim": {"kind": "loop", "blend": "gait", "n": 3, "dur": 1.35, "travel": True, "segments": 2, "lying": FLOAT, "prompts": _v(
        "A person swims forward with a front crawl stroke.",
        "A person swims forward doing the front crawl, breathing to the side.",
        "A person swims forward slowly.")},
    "SwimStroke": {"kind": "loop", "blend": "gait", "n": 2, "dur": 2.5, "travel": True, "segments": 2, "lying": FLOAT, "prompts": _v(
        "A person swims breaststroke forward.",
        "A person swims breaststroke slowly.")},
    "Tread": {"kind": "loop", "blend": "chain", "n": 3, "dur": 3.3, "segments": 3, "prompts": _v(
        "A person treads water, moving arms and legs to stay afloat." + _SPOT,
        "A person floats upright in water, sculling with their hands." + _SPOT,
        "A person treads water and looks around." + _SPOT)},
    "SwimTread": {"kind": "loop", "blend": "chain", "n": 2, "dur": 3.0, "segments": 3, "prompts": _v(
        "A person treads water calmly." + _SPOT,
        "A person treads water, tired." + _SPOT)},
}

#: Takes looked at (kimodo_prep.py's posture check, docs/city/variants-sheet.html) and left out:
#: Kimodo read the prompt as something else, and asking again gave the same reading. A move keeps
#: its other takes.
REJECTED: dict[str, str] = {
    "CPR~1": "sits on the ground, hands in the lap: no kneeling, no compressions",
    "GetUp~3": "starts kneeling, not on the ground",
    "OpenChest~1": "ends bent over, does not straighten up",
    "PickUpFloor~2": "crouched from start to end: never stands",
    "PickUpFloor~3": "never bends to the floor",
    "PoliceCarEnter~1": "seated from start to end: never gets in",
    "PoliceCarEnter~2": "stays bent over standing: never sits",
    "Push~2": "bent double throughout",
    "SeatIdle~2": "sits on the floor, not on a seat",
    "SetDown~2": "starts already bent over",
    "WallSpread~2": "kneels with the hands on the ground",
}

#: Moves in the game that Kimodo is not asked for, and why (docs/85 section 4).
NOT_GENERATED = {
    "Cycle": "the crowd's cycling is baked by IK to the bicycle's own frame and pedals; a captured ride would not keep the feet on the pedals",
    "Struck*": "struck by a car (crash.mjs STRUCK_CLIPS) is worked out from the blow, in step with the body's path",
    "Walk:pull-*, Idle:pull-*": "the phone out of the pocket is IK to the phone model's path",
    "Idle:reach, Idle:pour, Idle:stir, Idle:chop": "work at a counter is IK to the counter's top and the tool",
    "reachPose, gatherPose, setDownPose": "a hand that has to land exactly on a thing is posed to it (body-moves.mjs); the Kimodo PickUp/SetDown/ReachHigh variations are laid under it for the body",
    "eat-play": "a glass or a fork to the lips is driven by the thing's path",
    "climb-pose": "holds on a wall are reached by IK",
    "animals": "Kimodo moves people only",
}


def all_variants():
    """(move, k, prompt) for every variation asked of Kimodo."""
    for name, spec in MOVES.items():
        for k, prompt in enumerate(spec["prompts"], start=1):
            yield name, k, prompt


if __name__ == "__main__":
    import json
    total = sum(len(s["prompts"]) for s in MOVES.values())
    new = sum(1 for s in MOVES.values() if s.get("new"))
    print(json.dumps({"moves": len(MOVES), "new": new, "variations": total}))
    for name, s in MOVES.items():
        assert len(s["prompts"]) == s["n"], name
        assert 2 <= s["n"] <= 5, name
