"""The library of captured moves: which stretch of which take each move is (docs/199-fight.md).

A move: ``src`` (a file under the library's src folder, ``take:<name>`` for one the page has, or two files for two people
captured together), ``t`` (from, to: seconds of the take), ``what`` in plain words, ``group``, and where they matter:

    limb   what strikes: LeftHand, RightHand, LeftFoot, RightFoot
    hit    when it lands, seconds of the take; ``zone`` what it is thrown at: head, side, chin, chest, belly
    both   the other hand goes where this one does; ``tool``: this much further, for what is held (m)
    rate   played this much faster than captured (a reaction written gently is taken harder)
    loop   goes round
    root   "still": kept on the spot; else the body goes as the captured one went
    mirror the same with left and right changed over
    skip   (from, to): this much in the middle is left out (they sat and waited); ``back``: played backwards; ``sway``: forth and back, for a loop
    over   while they have not turned yet, so much further to the side they face (m): on to the middle of the seat and not its far edge
    mouth  the right hand to the mouth: when it is there is measured and said
    send   sent this much further back than captured, over the first half second (m): a fall that a blow starts
    early  the player may break off from so long before its end (s)
"""

A = "accad/Male2_bvh/Male2_"
C = "cmu/"
K = "kimodo/"
CMU = {"source": "CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), Bruce Hahne's BVH conversion", "licence": "free for research and commercial projects worldwide; credit asked for (NSF EIA-0196217)"}
ACCAD = {"source": "Open Motion Project, ACCAD, The Ohio State University (accad.osu.edu)", "licence": "CC BY 3.0, credit due"}
PAGE = {"source": "the project's own takes (docs/85: NVIDIA Kimodo from words)", "licence": "NVIDIA Open Model License: free to use and pass on"}
BALL = {"source": "BallPlay-M, github.com/wyhuai/SkillMimic", "licence": "Apache-2.0, notice kept"}


def whose(src) -> dict:
    s = src[0] if isinstance(src, (tuple, list)) else src
    return ACCAD if s.startswith("accad/") else CMU if s.startswith("cmu/") else BALL if s.startswith("ballplay/") else PAGE


def blow(name, limb, hit, zone, what, **more):
    return {"src": f"{A}{name}.bvh", "group": "blow", "limb": limb, "hit": hit, "zone": zone, "what": what, "early": 0.25, **more}


def seat(kind: str, take: str, down, sits, up, what: str, rate=1.2, **more) -> dict:
    """The three moves of one kind of seat, cut out of one take: they share the pose on the seat (docs/213)."""
    src = {"src": f"{K}{take}.npz", "group": "seat", **more}
    return {f"Seat{kind}Down": {**src, "t": down, "rate": rate, "hold": True, "part": "down", "what": f"down on to {what}"},
            f"Seat{kind}Sits": {**src, "t": sits, "loop": True, "sway": True, "root": "still", "part": "sits", "what": f"sat on {what}"},
            f"Seat{kind}Up": {**src, "t": up, "rate": rate, "part": "up", "early": 0.4, "what": f"up from {what}"}}


def turned(side: str, **more) -> dict:
    """On to a chair pushed in under a table: from beside it, sat down facing out, and turned on the seat; up again the same way back."""
    src = {"src": f"{K}SeatTurn~5.npz", "group": "seat", **more}
    way = {**src, "t": (0.35, 4.95), "skip": (1.85, 3.1), "rate": 1.3, "turns": True, "over": 0.17}
    return {f"Seat{side}Down": {**way, "hold": True, "part": "down", "what": f"on to a chair at a table from its {side.lower()}: sat down facing out, then turned on the seat"},
            f"Seat{side}Sits": {**src, "t": (5.1, 7.05), "loop": True, "sway": True, "root": "still", "part": "sits", "what": "sat on a chair at a table"},
            f"Seat{side}Up": {**way, "rate": 1.45, "back": True, "part": "up", "early": 0.35, "what": f"turned on the seat to its {side.lower()}, and up"}}


MOVES = {
    # ---- blows (one person, each with the moment and the place it lands) ----------------------------------------
    "JabLeft": blow("E1_JabLeft", "LeftHand", 1.13, "head", "a quick straight left to the face"),
    "JabRight": blow("E2_JabRight", "RightHand", 0.80, "head", "a quick straight right to the face"),
    "CrossLeft": blow("E3_CrossLeft", "LeftHand", 0.77, "head", "a hard straight left, the shoulder behind it"),
    "CrossRight": blow("E4_CrossRight", "RightHand", 0.68, "head", "a hard straight right, the shoulder behind it"),
    "HookLeft": blow("E5_HookLeft", "LeftHand", 0.9, "side", "a left hook round to the side of the jaw"),
    "HookRight": blow("E6_HookRight", "RightHand", 1.10, "side", "a right hook round to the side of the jaw"),
    "UppercutLeft": blow("E7_UppercutLeft", "LeftHand", 0.86, "chin", "a left uppercut under the chin"),
    "UppercutRight": blow("E8_UppercutRight", "RightHand", 0.58, "chin", "a right uppercut under the chin"),
    "BodyHookLeft": blow("E9_BodyHookLeft", "LeftHand", 1.15, "ribs", "a left hook to the ribs"),
    "BodyHookRight": blow("E10_BodyHookRight", "RightHand", 0.72, "ribs", "a right hook to the ribs"),
    "BodyCrossRight": blow("E14_BodyCrossRight", "RightHand", 1.00, "belly", "a hard right to the stomach"),
    "BodyJabLeft": blow("E16_BodyJabLeft", "LeftHand", 0.68, "belly", "a quick left to the stomach"),
    "BodyJabRight": blow("E15_BodyJabRight", "RightHand", 0.78, "belly", "a quick right to the stomach"),
    "BackfistRight": blow("E12_BackfistRight", "RightHand", 0.90, "side", "the back of the right fist to the side of the face"),
    "FrontKick": blow("G2_FrontKick", "RightFoot", 0.75, "chest", "a snapped front kick"),
    "PushKickLeft": blow("G17_PushKickLeft", "LeftFoot", 2.87, "belly", "a left foot planted on the stomach and pushed"),
    "PushKickRight": blow("G18_PushKickRight", "RightFoot", 0.90, "belly", "a right foot planted on the stomach and pushed"),
    "RoundKickLeft": blow("G14_RoundhouseBodyLeft", "LeftFoot", 0.57, "ribs", "a left kick swung round to the ribs"),
    "RoundKickRight": blow("G15_RoundhouseBodyRight", "RightFoot", 0.62, "ribs", "a right kick swung round to the ribs"),
    "Shove": {"src": f"{K}ShoveTwoHands~1.npz", "t": (0.05, 2.15), "rate": 1.4, "group": "blow", "limb": "RightHand", "both": True, "hit": 0.53, "zone": "chest", "what": "both palms to the chest, the arms straight", "early": 0.5},
    "ShoveOff": {"src": f"{K}ShoveTwoHands~2.npz", "t": (0.05, 2.1), "rate": 1.4, "group": "blow", "limb": "RightHand", "both": True, "hit": 0.53, "zone": "chest", "what": "both hands to the chest: get off", "early": 0.5},
    "ToolSwing": {"src": "take:SwingHeld~1", "t": (0.0, 1.3), "group": "blow", "limb": "RightHand", "tool": 0.2, "hit": 0.47, "zone": "side", "what": "what is in the right hand, swung round", "early": 0.3},
    # ---- a guard, and the small steps of somebody who fights ------------------------------------------------------
    "Guard": {"src": f"{A}E8_Bounce.bvh", "t": (1.2, 3.6), "loop": True, "root": "still", "group": "guard", "what": "stood ready to fight, fists up, on the balls of the feet"},
    "GuardUp": {"src": f"{A}D1_StandToReady.bvh", "t": (0.35, 1.5), "group": "guard", "what": "from standing into a guard"},
    "GuardDown": {"src": f"{A}D4_ReadyToRelax.bvh", "t": (1.35, 3.0), "group": "guard", "what": "the guard let down, back to standing", "early": 1.0},
    "GuardStep": {"src": f"{A}E4_QuickAdvance.bvh", "t": (1.1, 1.9), "group": "guard", "what": "a quick step forward with the guard up"},
    "GuardBack": {"src": f"{A}E6_QuickRetreat.bvh", "t": (2.05, 3.0), "group": "guard", "what": "a quick step back with the guard up"},
    "Taunt": {"src": f"{A}D11_ReadyToTaunt1ToReady.bvh", "t": (0.4, 2.6), "group": "guard", "what": "come on then: a taunt out of the guard", "early": 0.6},
    # ---- blocks and dodges: ``hit`` is when the arm (or the lean) is furthest -------------------------------------
    "BlockHighLeft": {"src": f"{A}E11_BlockLeftHigh.bvh", "group": "block", "limb": "LeftForeArm", "zone": "high", "what": "the left arm thrown up over the head"},
    "BlockHighRight": {"src": f"{A}E13_BlockRightHigh.bvh", "group": "block", "limb": "RightForeArm", "zone": "high", "what": "the right arm thrown up over the head"},
    "BlockLeft": {"hit": 0.87, "src": f"{A}E15_BlockLeftMiddle.bvh", "group": "block", "limb": "LeftForeArm", "zone": "middle", "what": "a blow knocked aside with the left forearm"},
    "BlockRight": {"hit": 0.9, "src": f"{A}E16_BlockRightMiddle.bvh", "group": "block", "limb": "RightForeArm", "zone": "middle", "what": "a blow knocked aside with the right forearm"},
    "BlockLowLeft": {"hit": 0.85, "src": f"{A}E12_BlockLeftLow.bvh", "group": "block", "limb": "LeftForeArm", "zone": "low", "what": "a low blow or a kick swept down with the left arm"},
    "BlockLowRight": {"hit": 1.08, "src": f"{A}E14_BlockRightLow.bvh", "group": "block", "limb": "RightForeArm", "zone": "low", "what": "a low blow or a kick swept down with the right arm"},
    "DodgeLeft": {"src": f"{A}E19_DodgeLeft.bvh", "group": "dodge", "zone": "head", "what": "the head slipped to their left"},
    "DodgeRight": {"src": f"{A}E20_DodgeRight.bvh", "group": "dodge", "zone": "head", "what": "the head slipped to their right"},
    "DuckLeft": {"src": f"{A}E21_DuckLeft.bvh", "group": "dodge", "zone": "head", "what": "ducked under to their left"},
    "DuckRight": {"src": f"{A}E22_DuckRight.bvh", "group": "dodge", "zone": "head", "what": "ducked under to their right"},
    "LeapBack": {"src": f"{A}C6_StandToRunBackwards.bvh", "t": (3.3, 4.4), "group": "dodge", "zone": "all", "what": "back out of reach, two quick steps"},
    # ---- hit -------------------------------------------------------------------------------------------------------
    "HitHeadBack": {"src": "take:HitHead~3", "t": (0.07, 1.8), "rate": 1.7, "group": "hit", "zone": "head", "goes": "back", "what": "the head knocked back"},
    "HitHeadLeft": {"src": "take:HitHead~1", "t": (0.07, 1.6), "rate": 1.6, "group": "hit", "zone": "head", "goes": "left", "what": "the head knocked back and to their left"},
    "HitHeadRight": {"src": "take:HitHead~2", "t": (0.1, 1.9), "rate": 1.7, "group": "hit", "zone": "head", "goes": "right", "what": "the head knocked back and to their right"},
    "HitBelly": {"src": "take:HitChest~3", "t": (0.1, 1.9), "rate": 1.7, "group": "hit", "zone": "belly", "goes": "fold", "what": "folded over a blow to the stomach"},
    "HitBellyRight": {"src": "take:HitChest~4", "t": (0.1, 1.7), "rate": 1.6, "group": "hit", "zone": "belly", "goes": "fold", "what": "folded over and to their right"},
    "HitBelly2": {"src": "take:HitChest~2", "t": (0.2, 1.9), "rate": 1.7, "group": "hit", "zone": "belly", "goes": "fold", "what": "folded over, slower to straighten"},
    "Reel": {"src": "take:Knockback~1", "t": (0.0, 1.95), "rate": 1.4, "group": "hit", "zone": "hard", "goes": "left", "what": "sent reeling back and to their left"},
    "ReelBack": {"src": "take:Knockback~2", "t": (0.0, 1.3), "rate": 1.3, "group": "hit", "zone": "hard", "goes": "back", "what": "sent back a step"},
    "Shoved": {"src": f"{A}C8_RunBackwardsToStand.bvh", "group": "hit", "zone": "push", "goes": "back", "tail": 1.25, "what": "stumbling backwards and catching themselves"},
    "HitFromBehind": {"src": "take:Stumble~2", "t": (0.2, 2.2), "rate": 1.15, "group": "hit", "zone": "behind", "goes": "ahead", "what": "struck from behind: a lurch forwards, the arms flung up, and caught again"},
    "ShovedStep": {"src": f"{K}ShovedBack~1.npz", "t": (0.12, 1.75), "rate": 1.2, "group": "hit", "zone": "push", "goes": "back", "what": "pushed, the arms flung out in front, a step back"},
    "ShovedBack": {"src": f"{K}ShovedBack~2.npz", "t": (0.17, 2.3), "rate": 1.2, "group": "hit", "zone": "push", "goes": "back", "what": "sent stumbling back, bent double, and upright again"},
    "HitUppercut": {"src": f"{K}HitUppercut~1.npz", "t": (0.17, 1.5), "rate": 1.15, "group": "hit", "zone": "chin", "goes": "back", "what": "the head thrown up and back, a step to catch it"},
    "HitSideLeft": {"src": f"{K}HitSideLeft~1.npz", "t": (0.33, 1.5), "rate": 1.2, "group": "hit", "zone": "head", "goes": "right", "what": "struck on the left of the face, swayed far to the right"},
    "HitSideRight": {"src": f"{K}HitSideRight~1.npz", "t": (0.2, 1.4), "rate": 1.2, "group": "hit", "zone": "head", "goes": "left", "what": "struck on the right of the face, swayed to the left"},
    "Cower": {"src": f"{C}76_03.bvh", "t": (3.0, 5.6), "group": "hit", "zone": "none", "what": "backing off with the arms up over the face", "early": 1.0},
    "Crouched": {"src": f"{C}76_03.bvh", "t": (6.5, 8.3), "group": "hit", "zone": "none", "what": "down into a crouch, arms over the head", "early": 0.6},
    # ---- down, and up again ----------------------------------------------------------------------------------------
    "FallBack": {"src": f"{C}90_18.bvh", "t": (0.55, 2.1), "send": 0.5, "group": "fall", "zone": "hard", "hold": True, "what": "off their feet and flat on the back"},
    "FallBackTurn": {"src": "take:Fall~2", "t": (0.05, 2.85), "rate": 1.2, "group": "fall", "zone": "hard", "hold": True, "what": "turned round and down"},
    "FallDown": {"src": "take:Fall~3", "t": (0.0, 1.8), "rate": 1.1, "group": "fall", "zone": "belly", "hold": True, "what": "crumpling down forwards"},
    "GetUpBack": {"src": f"{C}140_08.bvh", "t": (1.3, 5.9), "rate": 1.25, "group": "up", "what": "up from lying on the back"},
    "GetUpFront": {"src": f"{C}140_01.bvh", "t": (1.2, 5.3), "rate": 1.25, "group": "up", "what": "up from lying on the face"},
    "GetUpSide": {"src": f"{C}140_03.bvh", "t": (1.3, 6.6), "rate": 1.25, "group": "up", "what": "up from lying on the side"},
    # ---- over and up ------------------------------------------------------------------------------------------------
    "ClimbUp": {"src": f"{C}01_02.bvh", "t": (26.1, 29.6), "rate": 1.3, "group": "climb", "what": "up on to a ledge about chest high, hands first, then a foot at a time"},
    "ClimbUpQuick": {"src": f"{C}01_04.bvh", "t": (5.45, 7.45), "group": "climb", "what": "up on to a ledge with a hand hold over it"},
    "ClimbUpTurn": {"src": f"{C}01_02.bvh", "t": (3.3, 6.5), "rate": 1.3, "group": "climb", "what": "up on to the same ledge, turned side on"},
    "ClimbDown": {"src": f"{C}01_02.bvh", "t": (7.6, 10.4), "rate": 1.2, "group": "climb", "what": "down off the ledge backwards, a foot at a time"},
    "ClimbOver": {"src": f"{C}40_08.bvh", "t": (9.6, 13.0), "group": "climb", "what": "a foot up on a low thing, over it and down the other side at a jump"},
    "StepOver": {"src": f"{C}40_08.bvh", "t": (49.2, 51.4), "group": "climb", "what": "a leg swung over something knee to hip high, then the other"},
    "JumpDown": {"src": f"{C}82_03.bvh", "t": (11.5, 14.6), "group": "climb", "what": "a jump down from a ledge, landed low", "early": 1.2},
    "JumpDownLight": {"src": f"{C}82_02.bvh", "t": (9.9, 11.9), "group": "climb", "what": "a jump down from a ledge, landed on the run", "early": 0.8},
    "Vault": {"src": "take:Vault~1", "t": (0.0, 2.05), "group": "climb", "what": "a hand on a low wall and over it"},
    # (Played by the climb, which carries the body over a fence of any height: KerbsideClimb.cpp.)
    "FenceClimb": {"src": f"{K}FenceClimb~2.npz", "t": (0.5, 4.5), "rate": 1.6, "root": "carried", "group": "climb", "what": "up a high fence hand over hand, a leg over the top, then the other"},
    "FenceUp": {"src": f"{K}FenceUp~1.npz", "t": (0.3, 1.8), "root": "carried", "group": "climb", "what": "a jump at the wire, held by both hands, the feet drawn up and stood on"},
    "WallPullUp": {"src": f"{K}WallPullUp~1.npz", "t": (0.95, 3.6), "rate": 1.4, "root": "carried", "group": "climb", "what": "up a wall by the arms, a knee on the top, and stood up on it"},
    "FenceVault": {"src": f"{K}VaultOver~2.npz", "t": (0.8, 2.15), "rate": 1.2, "root": "carried", "group": "climb", "what": "both hands on a low fence, the legs drawn up and over it, and off at a walk"},
    "JumpCatch": {"src": f"{K}JumpCatch~1.npz", "t": (0.08, 1.0), "root": "carried", "hold": True, "group": "climb", "what": "a leap with both hands up, and hung by them"},
    "Land": {"src": f"{K}Land~1.npz", "t": (0.7, 1.65), "root": "carried", "group": "climb", "what": "down on both feet, deep in the knees, and up", "early": 0.5},
    "LadderUp": {"src": f"{C}14_35.bvh", "group": "climb", "file_only": True, "what": "up a ladder"},
    # ---- sitting, standing, speaking ---------------------------------------------------------------------------------
    "SitDown": {"src": "take:SitDown~2", "t": (0.0, 2.35), "group": "sit", "hold": True, "what": "down on to a chair"},
    "SitDownReach": {"src": f"{C}143_18.bvh", "t": (0.45, 2.1), "group": "sit", "hold": True, "what": "down on to a chair, a hand out behind for it"},
    "StandUp": {"src": f"{C}114_04.bvh", "t": (0.7, 2.7), "group": "sit", "what": "up from a chair, hands on the knees"},
    "StandUpSlow": {"src": f"{C}111_09.bvh", "t": (2.2, 4.1), "group": "sit", "what": "up from a chair, leaning well forward"},
    # ---- on a flight of steps (docs/232-body.md): one stride each, two steps of it, from the stand of its first foot ----
    "StairsUp": {"src": f"{C}13_35.bvh", "t": (1.95, 3.70), "loop": True, "root": "slope", "group": "stairs", "what": "walking up a flight of steps, a foot on each"},
    "StairsDown": {"src": f"{C}13_35.bvh", "t": (7.50, 9.48), "first": "RightFoot", "loop": True, "root": "slope", "group": "stairs", "what": "walking down a flight of steps, a foot on each"},
    "StairsLeap": {"src": f"{C}83_34.bvh", "t": (4.55, 6.27), "loop": True, "root": "slope", "group": "stairs", "what": "long strides up a flight of steps"},
    "SitStill": {"src": f"{C}114_05.bvh", "t": (0.1, 1.3), "loop": True, "root": "still", "group": "sit", "what": "sat on a chair, hands on the knees"},
    # (Each kind of seat its own, played by KerbsideSeat.cpp, which brings the hips to the height this seat really has.)
    **seat("Chair", "SeatChair~3", (1.9, 4.3), (4.5, 7.05), (7.5, 9.4), "an upright chair, hands on the thighs"),
    **seat("Chair2", "SeatChair~2", (2.0, 4.15), (4.5, 7.05), (7.35, 9.2), "an upright chair, a second way"),
    **seat("Sofa", "SeatBench~3", (1.85, 4.3), (4.55, 7.05), (8.2, 9.75), "a sofa or an armchair, leant back in it"),
    **seat("Bench", "SeatBench~1", (2.05, 4.3), (4.9, 7.05), (7.85, 9.65), "a bench, the hands beside on it"),
    **seat("Stool", "SeatStool~2", (4.45, 6.1), (6.15, 7.05), (7.5, 9.3), "a high stool, a foot after the other on its rung"),
    # (Something low is sat on as a chair, the knees higher; the edge of a bed as a bench. The takes asked for those, SeatLow and
    # SeatBed, begin on top of the low thing, and sit with the head bowed.)
    **turned("Right"),
    **turned("Left", mirror=True),
    # (A bite and a drink: the food is in the right hand. Feet and hips stay.)
    "EatStand": {"src": f"{K}EatStand~3.npz", "t": (0.0, 4.0), "rate": 1.4, "group": "eat", "root": "still", "mouth": True, "early": 0.6, "what": "a bite of what is in the right hand, standing"},
    "DrinkStand": {"src": f"{K}DrinkStand~2.npz", "t": (0.4, 3.8), "rate": 1.25, "group": "eat", "root": "still", "mouth": True, "early": 0.6, "what": "a drink from what is in the right hand, standing"},
    "SitEat": {"src": f"{K}SitEat~3.npz", "t": (0.1, 3.4), "rate": 1.2, "group": "eat", "root": "still", "mouth": True, "early": 0.6, "what": "a bite of what is in the right hand, sat on a chair"},
    "SitDrink": {"src": f"{K}SitDrink~2.npz", "t": (0.5, 4.0), "rate": 1.2, "group": "eat", "root": "still", "mouth": True, "early": 0.6, "what": "a drink from what is in the right hand, sat on a chair"},
    # (A cook at the worktop, KerbsideKitchen.cpp: the knife is in the right hand. Where the hands are is measured: kitchen-cook.mjs.)
    "CookChop": {"src": f"{K}CookBeat~3.npz", "t": (1.4, 4.9), "rate": 1.35, "loop": True, "best": 1.7, "root": "still", "group": "cook", "what": "chopping on a board at the waist, bent over it, the left hand holding what is cut"},
    "CookStir": {"src": f"{K}CookRound~1.npz", "t": (0.5, 6.2), "loop": True, "best": 2.6, "root": "still", "group": "cook", "what": "stirring a pan before them with the right hand"},
    "CookStirLeft": {"src": f"{K}CookRound~1.npz", "mirror": True, "t": (0.5, 6.2), "loop": True, "best": 2.6, "root": "still", "group": "cook", "what": "the same with the left hand"},
    "CookReady": {"src": f"{K}CookLean~1.npz", "t": (2.2, 7.0), "loop": True, "best": 3.0, "root": "still", "group": "cook", "what": "both hands on a worktop, putting things straight, looking down"},
    "CookPut": {"src": f"{K}CookPlate~3.npz", "t": (1.15, 3.35), "rate": 1.5, "root": "still", "group": "cook", "early": 0.3, "what": "a thing put down before them with the right hand"},
    "CookServe": {"src": f"{K}CookGive~3.npz", "t": (1.2, 3.3), "rate": 1.3, "root": "still", "group": "cook", "early": 0.3, "what": "a plate set down before them with both hands"},
    # (A jump, KerbsideJump.cpp: knees bent and arms back, off, and down again. ``jump``: when it leaves the ground, is highest, and is down.)
    "JumpStand": {"src": f"{K}JumpStand~1.npz", "t": (3.13, 4.5), "jump": (3.54, 3.74, 3.97), "group": "jump", "root": "flight", "early": 0.9, "what": "a jump on the spot off both feet, the arms back and up"},
    "JumpLeft": {"src": f"{K}JumpRun~1.npz", "t": (2.41, 3.6), "jump": (2.58, 2.83, 3.17), "group": "jump", "root": "flight", "early": 0.8, "what": "a leap out of a run off the left foot, down on the right and on"},
    "JumpRight": {"src": f"{K}JumpRun~1.npz", "mirror": True, "t": (2.41, 3.6), "jump": (2.58, 2.83, 3.17), "group": "jump", "root": "flight", "early": 0.8, "what": "a leap out of a run off the right foot, down on the left and on"},
    "WitnessRises": {"src": f"{K}WitnessRises~1.npz", "t": (0.9, 3.0), "group": "sit", "root": "still", "what": "up from a chair, unhurried, and stood still"},
    "WitnessSpeaks": {"src": f"{K}WitnessSpeaks~1.npz", "t": (1.2, 7.0), "group": "sit", "root": "still", "what": "standing and speaking, one open hand and then the other", "early": 2.0},
    "SpeakUp": {"src": f"{C}80_14.bvh", "group": "sit", "loop": True, "root": "still", "best": 3.0, "what": "standing and speaking to a room, one hand explaining"},
    "Argue": {"src": f"{C}80_48.bvh", "t": (1.9, 7.9), "group": "sit", "root": "still", "what": "standing and arguing with both hands", "early": 2.0},
    # ---- basketball (the court plays its own from the same files: tools/basketball/clips.py) ----------------------------
    "BallShot": {"src": f"{K}JumpShot~3.npz", "group": "ball", "file_only": True, "what": "a jump shot, both hands to the ball, the right follows through"},
    "BallShotSet": {"src": f"{K}SetShot~1.npz", "group": "ball", "file_only": True, "what": "a set shot, feet on the ground"},
    "BallBlock": {"src": f"{K}Contest~3.npz", "group": "ball", "file_only": True, "what": "a jump with both arms up to block a shot"},
    "BallBlockOne": {"src": f"{K}Contest~2.npz", "group": "ball", "file_only": True, "what": "a jump with one arm up to block a shot"},
    "BallHandInFace": {"src": f"{K}Closeout~2.npz", "group": "ball", "file_only": True, "what": "up to a shooter, stopped low, a hand up in the face"},
    "BallSteal": {"src": f"{K}Steal~1.npz", "group": "ball", "file_only": True, "what": "a swipe at the ball with the right hand"},
    "BallStealLunge": {"src": f"{K}Steal~3.npz", "group": "ball", "file_only": True, "what": "a lunge and a reach at the ball"},
    "BallCall": {"src": f"{K}CallForBall~2.npz", "group": "ball", "file_only": True, "what": "a hand up, asking for the ball"},
    "BallCallHands": {"src": f"{K}CallForBall~1.npz", "group": "ball", "file_only": True, "what": "both hands out in front, asking for the ball"},
    "BallBoxOut": {"src": f"{K}BoxOut~1.npz", "group": "ball", "file_only": True, "what": "wide and low, holding a man off with the back"},
    "BallCheer": {"src": f"{K}BallCheer~1.npz", "group": "ball", "file_only": True, "what": "a fist pumped and a jump, glad of a basket"},
    "BallCheerClap": {"src": f"{K}BallCheer~2.npz", "group": "ball", "file_only": True, "what": "both arms up and a clap over the head"},
    "BallBlockRim": {"src": f"{K}BallBlockRim~1.npz", "group": "ball", "file_only": True, "what": "straight up off two feet, one hand as high as it goes, and down"},
    "BallRebound": {"src": "ballplay/rebound/002_025pickle_rebound_9.pt", "group": "ball", "file_only": True, "what": "up with both hands for a rebound, and down with it"},
    "BallRebound2": {"src": "ballplay/rebound/002_015pickle_rebound_007.pt", "group": "ball", "file_only": True, "what": "a second rebound, off a step"},
    "BallDefend": {"src": f"{C}102_27.bvh", "group": "ball", "file_only": True, "what": "a defender's slide from side to side"},
    # ---- the police ---------------------------------------------------------------------------------------------------
    "CuffOn": {"src": "take:Cuffing~1", "t": (0.0, 2.75), "group": "police", "root": "still", "what": "an officer behind somebody, both hands at their wrists"},
    "HandsBehind": {"src": f"{K}HandsBehind~1.npz", "t": (0.12, 2.9), "root": "still", "hold": True, "group": "police", "what": "one hand, then the other, put behind the back and held there"},
    "Cuffed": {"src": "take:Cuffed~1", "t": (0.0, 3.0), "loop": True, "root": "still", "group": "police", "what": "stood with the hands behind the back"},
}


def two(a, b, t, what, group, **more):
    return {"src": (f"{C}{a}.bvh", f"{C}{b}.bvh"), "t": t, "what": what, "group": group, "people": 2, **more}


#: Two people captured together: the first is A, who begins it.
TOGETHER = {
    "PullArm": two("18_03", "19_03", (0.15, 3.1), "A takes B by the arm and hauls; B leans back and holds on", "grab", hold_at=0.95),
    "PullArm2": two("18_04", "19_04", (0.15, 3.3), "the same, B gives way and is drawn along", "grab", hold_at=0.85),
    "PullElbow": two("18_05", "19_05", (0.5, 3.6), "A walks up behind, takes B by the elbow and drags them off backwards", "takedown", hold_at=1.15),
    "PullElbow2": two("18_06", "19_06", (0.45, 3.3), "A takes B by the elbow from in front, B twists away and is held", "takedown", hold_at=1.15),
    "LeadAway": two("18_07", "19_07", (0.05, 2.4), "A leads B along by the arm", "police"),
    "HelpUp": two("22_01", "23_01", (0.9, 4.6), "B sits low; A bends, takes the hand and pulls them up", "help", hold_at=1.9),
    "HelpUp2": two("23_02", "22_02", (0.2, 3.3), "the same, quicker", "help", hold_at=0.95),
    "StumbleInto": two("22_12", "23_12", (0.0, 1.9), "A stumbles into B and is caught", "bump"),
    "HoldBack": two("22_10", "23_10", (0.0, 3.0), "A steps between with the arms out and holds B behind them", "stepin"),
    "ShieldOver": two("23_11", "22_11", (0.5, 3.4), "A bends over B with both arms round the back, B goes down under it", "takedown", hold_at=1.4),
    "Quarrel": two("18_10", "19_10", (0.6, 9.0), "a quarrel: hands thrown about, close up", "quarrel"),
    "Quarrel2": two("18_11", "19_11", (0.6, 9.0), "a second quarrel", "quarrel"),
    "Comfort": two("22_05", "23_05", (0.2, 4.0), "A puts both hands on B's shoulders", "help"),
    "ArmRound": two("22_07", "23_07", (0.05, 2.3), "A puts a hand on B's shoulder", "help"),
    "Handshake": two("18_01", "19_01", (0.1, 2.4), "they walk up and shake hands", "meet"),
    "HighFive": two("20_11", "21_11", None, "a high five in passing", "meet"),
    "ThreatStool": two("22_20", "23_20", (0.3, 3.1), "A gets up with a stool overhead; B shrinks down on their seat", "quarrel"),
}

#: The credit that has to stand in the game (CC BY, Apache) or is asked for (CMU).
CREDITS = ["Some movements: Open Motion Project by ACCAD / The Ohio State University, CC BY 3.0 (creativecommons.org/licenses/by/3.0), cut, retargeted.",
           "Some movements were obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.",
           "Some basketball movements: BallPlay-M, SkillMimic, copyright 2024 Yinhuai Wang, Apache-2.0."]
