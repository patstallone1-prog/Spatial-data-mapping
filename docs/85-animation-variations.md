# 85. Animation variations (Kimodo)

Asked for by the owner on 2026-11-29: every animation run through NVIDIA's Kimodo (the SOMA model) at
30 fps, with 2 to 5 slight variations of each that can be blended together and applied at random so
nothing moves twice the same way -- punches, swaying arms, picking up, setting down, bending over --
including moves that did not exist but follow from the larger sequences (into the back of a police
car, the ambulance crew), each made as small loops stitched together.

This is the list of every animated thing in the game, how its variations blend, and how many it has.
The machine-readable list is `tools/avatars/kimodo_moves.py` (`MOVES`): the prompts, the kind, the
blend, the number of takes, the length and the hand for each move. The tables in section 3 are made
from it.

## 1. How the variations are made

| Step | Tool | What it does |
|---|---|---|
| Generate | `tools/avatars/kimodo_batch.py` (+ `kimodo_space.py`) | Drives NVIDIA's public Kimodo demo (the Hugging Face Space `nvidia/Kimodo`, Kimodo-SOMA-RP-v1 on an L40S) over its websocket, two sessions at a time: the timeline's prompts written, the seed drawn, Generate, the motion downloaded as NPZ (30 fps, SOMA 77 joints, standard T-pose). A loop is asked as several small loops of the same prompt, which Kimodo stitches with its own transitions. |
| Check | `kimodo_batch.py check` | Each take is checked before it is kept: the hand the move needs did the work, a move on the spot stayed within 0.5 m and did not turn more than 35 degrees (a one-off may square up to 75 and come back), a travelling loop went forward. A failed take is asked again with a new seed, up to four times. |
| Prepare | `tools/avatars/kimodo_prep.py` | A take done with the other hand (and nothing else wrong) is mirrored left for right. A one-off is trimmed to the frames where the body is busy (plus 0.15 s before and 0.3 s after). A loop is cut to the stretch whose end best runs into its start (joint positions about the hips and their speeds); a step cycle starts and ends on the left heel coming down, so all of a move's takes are in step. The seam is eased over 8 frames. Drift is taken out (on the spot), a travelling loop's forward speed and steady turn are taken out (the game moves the body), and every clip starts facing forward. |
| Retarget | `tools/avatars/build_kimodo_moves.py` (Blender, headless) | Each Mixamo bone of the game's three bodies (the crowd's male and female, the Soldier) is pointed along its SOMA bone in Kimodo's T-pose, then turned each frame by the SOMA bone's world rotation (Kimodo's T-pose is the identity, so its global rotations are exactly the turn from it). The hips travel, scaled by the hips' heights. Out: `docs/city/models/moves/variants/<body>.glb` and `variants.json` (each take's move, length, loop, blend and where its hand reaches furthest). |
| Thin | `tools/avatars/thin_moves.py --compact` | The same keyframe thinning as the captured moves; then a still channel is one key, data the same in two channels is stored once, every clip's data sits in one buffer view, and rotations are normalised 16-bit integers (a 30-microradian step). The fingers are pinned to Kimodo's own relaxed-hand pose in prep (it moves the body, not the fingers), so they cost one key each. About 22 kB a take per body. |

The captured moves (`models/moves/<body>.glb`, Quaternius and Mixamo) are left as they were: each is
take 0 of its move, and Kimodo's are takes 1 to n.

Licence: Kimodo's code is Apache-2.0; the SOMA model is released under the NVIDIA Open Model
License, which allows the outputs in a product. The generated clips are ours to ship; nothing of
the model is redistributed.

## 2. How variations are played

Pure, in `docs/city/move-variants.mjs` (tested in `tests/city_move_variants.test.mjs`):

| Blend | For | How |
|---|---|---|
| **mix** | One-off moves of one shape: punches, a hit taken, picking up, gestures, fidgets | A take at random, never the one played last; 85 % of the time a second take is laid under it at 20-45 % weight, its rate set so it starts and ends with the first (`underRate`); the tempo moved by up to 7 %. Every play is a new mixture, not one of a few takes. |
| **pick** | One-offs whose phases differ too much to average: a fall, a throw, sitting down, getting into a car | One take at random (not the last), alone; tempo within 5 %. |
| **chain** | Held loops: standing, talking, on the phone, sitting, leaning, crouched, treading water, driving | One take per time round; as it comes round the next is chosen (not the same) and cross-faded over 0.35 s; 75 % of the time a second take is laid under at 15-30 %. |
| **gait** | Step cycles: walk, run, jog, sprint, stairs, carrying, swimming | Kimodo's takes all start on the left heel, so two blend in step (the second at 10-30 %); the original clip, whose stride starts elsewhere, is only ever played alone. |

**The walker** (module 22): `playWalkerMove(name)` asks `chooseTakes` for the move's take, plays it
with the take under it (both faded in and out together; the one under follows any change to the
first's rate, such as a blow's hold), and a looped move goes on to its next take each time round.
Standing about, the idle goes round its takes, and after 7 to 22 s a fidget is chosen and played
(more yawning and stretching at night) -- only when City says nothing else has the body (`ctx.walkerCalm`:
not held by the police, in court, in a car, seated, climbing, eating or hurt) and not in first person.
A punch's landing moment is the chosen take's own (`moveReach`).

**The crowd** (npc-figures.mjs): its own smaller file per body (`variants/crowd-<body>.glb`: only
the moves in `CROWD_VARIANT_MOVES`, takes 1 to 3); the takes are baked into the bone texture beside the moves
(`Move:<name>~<k>`, up to 3 takes of each, 6,000 rows at most per body, every move's first take
before any move's second). Each ask of a move picks one of its takes (the person's own seeded draw);
a held loop goes round its takes; each person starts from their own idle take and goes round them;
and standing free (not talking, on the phone, at work or moving) they fidget now and then. A move a
body has no take of is played by its stand-in (`MOVE_STAND_IN`: CPR by Crouch, a radio call by the
phone, cuffing by Interact).

## 3. The list

Kind: **once** (a one-off) or **loop**; **travels**: the move goes somewhere (its forward speed is
taken out for a loop: the game moves the body). Takes: the number of Kimodo variations (the original,
where there is one, is one more). Length: the move's length in the game, which a one-off is trimmed
to and a loop is cut near.

### Standing and getting about (the walker's own three clips, and the crowd's idle)

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| Idle | walker's own clip | loop | chain | 5 | 4.0 s | idle, walk or run (module 22/26) |
| Walk | walker's own clip | loop, travels | gait | 4 | 1.1 s | idle, walk or run (module 22/26) |
| Run | walker's own clip | loop, travels | gait | 3 | 0.75 s | idle, walk or run (module 22/26) |
| Jog | captured clip | loop, travels | gait | 3 | 0.92 s | the same calls as before |
| Sprint | captured clip | loop, travels | gait | 3 | 0.67 s | the same calls as before |
| CrouchWalk | captured clip | loop, travels | gait | 3 | 2.0 s | the same calls as before |
| Crouch | captured clip | loop | chain | 4 | 3.0 s | the same calls as before |
| WalkCarry | captured clip | loop, travels | gait | 3 | 2.0 s | the same calls as before |
| StairsUp | captured clip | loop, travels | gait | 3 | 1.37 s | the same calls as before |
| StairsDown | captured clip | loop, travels | gait | 3 | 0.93 s | the same calls as before |
| WalkStart | new | once, travels | mix | 3 | 0.9 s | the walker's first step from standing (module 22 setAvatarAction Idle -> Walk) |
| WalkStop | new | once, travels | mix | 3 | 0.9 s | the walker's last step into standing (module 22 Walk -> Idle) |
| TurnLeft | new | once | mix | 3 | 0.9 s | a step turn in place (walkSteer) |
| TurnRight | new | once | mix | 3 | 0.9 s | a step turn in place (walkSteer) |

### Small things people do while they stand (fidgets: the crowd's idle and yours)

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| CheckWatch | new | once | mix | 3 | 2.5 s | idle fidget |
| LookAround | new | once | mix | 4 | 3.0 s | idle fidget; before crossing (look both ways) |
| Stretch | new | once | mix | 3 | 3.0 s | idle fidget |
| ScratchHead | new | once | mix | 3 | 2.0 s | idle fidget; thinking |
| Yawn | new | once | mix | 2 | 2.5 s | idle fidget at night |
| Cough | new | once | mix | 2 | 1.8 s | idle fidget |
| ShiftWeight | new | once | mix | 3 | 2.0 s | idle fidget |
| TieShoe | new | once | pick | 2 | 5.0 s | idle fidget (rare) |

### Talking and gestures

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| Talk | captured clip | loop | chain | 5 | 3.0 s | the same calls as before |
| Phone | captured clip | loop, right hand | chain | 4 | 3.0 s | the same calls as before |
| FoldArms | captured clip | loop | chain | 4 | 2.5 s | the same calls as before |
| No | captured clip | loop | chain | 3 | 2.5 s | the same calls as before |
| Yes | captured clip | once | mix | 3 | 2.0 s | the same calls as before |
| Call | captured clip | once, right hand | mix | 4 | 2.5 s | the same calls as before |
| Point | new | once, right hand | mix | 3 | 2.0 s | giving directions; talkTo |

### Hands at work: reaching, taking, giving

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| PickUp | captured clip | once, right hand | mix | 4 | 1.0 s | the same calls as before |
| PickUpFloor | new | once, right hand | mix | 4 | 2.0 s | pick up a thing from the ground (afterPose pickup) |
| SetDown | new | once, right hand | mix | 3 | 1.6 s | set a thing down (setDownPose) |
| ReachHigh | new | once, right hand | mix | 3 | 1.6 s | a high shelf (reachPose over 1.75 m) |
| HandOver | new | once, right hand | mix | 3 | 1.6 s | hand a thing to someone (favours, couriers, clerks) |
| Receive | new | once, right hand | mix | 3 | 1.6 s | take what is handed over (shop counter) |
| Interact | captured clip | once, right hand | mix | 4 | 2.0 s | the same calls as before |
| PressButton | new | once, right hand | mix | 3 | 1.2 s | lift, crossing button, till |
| OpenDoor | new | once, right hand | mix | 3 | 1.6 s | Enter at a door or gate (module 25 door swing) |
| Consume | captured clip | once, right hand | mix | 4 | 1.4 s | the same calls as before |
| WipeMouth | new | once, right hand | mix | 2 | 1.5 s | after eating (eat-play) |
| OpenChest | captured clip | once | pick | 3 | 1.4 s | the same calls as before |
| CarryTray | new | loop, travels | gait | 2 | 1.1 s | staff carrying a tray (restaurant) |
| PushCart | new | loop, travels | gait | 2 | 1.2 s | a shopping cart's handle in both hands |
| Browse | new | loop | chain | 3 | 3.0 s | a shopper at a shelf (shop-floor) |

### Tools and force

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| Push | captured clip | loop | chain | 3 | 2.7 s | the same calls as before |
| PushObject | captured clip | loop, travels | gait | 3 | 2.0 s | the same calls as before |
| Kneel | captured clip | loop | chain | 3 | 5.0 s | the same calls as before |
| Dig | captured clip | loop | chain | 3 | 4.8 s | the same calls as before |
| Chop | captured clip | loop | chain | 3 | 1.0 s | the same calls as before |
| ChopHeld | captured clip | once | mix | 3 | 1.4 s | the same calls as before |
| SwingHeld | captured clip | once, right hand | mix | 3 | 1.5 s | the same calls as before |
| SwingA | captured clip | once, right hand | mix | 3 | 0.45 s | the same calls as before |
| SwingB | captured clip | once, right hand | mix | 3 | 0.5 s | the same calls as before |
| Throw | captured clip | once, right hand | pick | 4 | 1.35 s | the same calls as before |
| Aim | captured clip | loop | chain | 2 | 2.0 s | the same calls as before |

### Fists

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| PunchGuard | captured clip | once | mix | 4 | 0.85 s | the same calls as before |
| PunchJab | captured clip | once, left hand | mix | 5 | 0.85 s | the same calls as before |
| PunchCross | captured clip | once, right hand | mix | 5 | 1.0 s | the same calls as before |
| PunchHook | captured clip | once, right hand | mix | 4 | 0.5 s | the same calls as before |
| PunchHookRec | captured clip | once | mix | 3 | 0.6 s | the same calls as before |
| Block | new | once | mix | 3 | 0.8 s | a blow coming at you while your guard is up |

### Being hit, going down, getting up

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| HitChest | captured clip | once | mix | 4 | 0.4 s | the same calls as before |
| HitHead | captured clip | once | mix | 4 | 0.45 s | the same calls as before |
| Knockback | captured clip | once, travels | pick | 3 | 0.9 s | the same calls as before |
| Stumble | new | once, travels | pick | 3 | 1.5 s | act stumble / a trip on a kerb |
| Fall | captured clip | once, travels | pick | 3 | 2.4 s | the same calls as before |
| GetUp | captured clip | once | pick | 3 | 1.6 s | the same calls as before |
| LieHurt | new | loop | chain | 3 | 4.0 s | a casualty on the ground waiting for the ambulance (crash-scene) |

### Sitting

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| SitDown | captured clip | once | pick | 3 | 1.3 s | the same calls as before |
| StandUp | captured clip | once | pick | 3 | 1.0 s | the same calls as before |
| Sit | captured clip | loop | chain | 4 | 3.0 s | the same calls as before |
| SeatIdle | captured clip | loop | chain | 5 | 4.0 s | the same calls as before |
| SitTalk | captured clip | loop | chain | 4 | 3.0 s | the same calls as before |
| SitEat | new | loop | chain | 3 | 3.0 s | seated at a served meal between bites (sitToMeal) |
| Drive | captured clip | loop | chain | 4 | 2.0 s | the same calls as before |
| LeanWall | captured clip | loop | chain | 4 | 4.0 s | the same calls as before |

### Cars, buses, the law, the ambulance (the larger sequences)

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| CarEnter | new | once | pick | 3 | 2.6 s | getting into a driver's seat (car-entry.mjs: turn, sit, legs in) |
| CarExit | new | once | pick | 3 | 2.2 s | getting out of a car (car-entry.mjs EXIT) |
| PoliceCarEnter | new | once | pick | 3 | 2.8 s | the arrested put into the back of the squad car (police.mjs seat step) |
| HandsUp | new | loop | chain | 3 | 3.0 s | police: hands up (afterPose) |
| WallSpread | new | loop | chain | 3 | 3.0 s | police: hands on the wall (police.mjs wall step) |
| Cuffed | new | loop | chain | 3 | 3.0 s | standing handcuffed (police.mjs cuffed pose) |
| CuffedWalk | new | loop, travels | gait | 3 | 1.2 s | walked to the car handcuffed (police.mjs escort) |
| Cuffing | new | once | mix | 2 | 1.6 s | the officer putting the cuffs on (police.mjs cuff step) |
| Radio | new | once | mix | 3 | 2.5 s | an officer calling it in (police patrol, crash scene) |
| Halt | new | once | mix | 2 | 1.6 s | an officer telling you to stop |
| CPR | new | loop | chain | 2 | 3.0 s | the ambulance crew at a casualty (crash-scene treat) |
| StretcherLift | new | once | pick | 2 | 2.0 s | the crew lifting the stretcher (crash-scene load) |
| StretcherCarry | new | loop, travels | gait | 2 | 1.2 s | the crew wheeling the stretcher to the ambulance |
| BusBoard | new | once, travels | pick | 2 | 1.6 s | stepping up into a bus at its stop (transit) |
| BusStand | new | loop | chain | 2 | 3.0 s | standing on a moving bus, a hand on the rail |

### Jumping, climbing, water

| Move | Was | Kind | Blend | Takes | Length | Where it plays |
|---|---|---|---|---|---|---|
| JumpUp | captured clip | once | mix | 3 | 0.25 s | the same calls as before |
| JumpStart | captured clip | once | mix | 3 | 1.3 s | the same calls as before |
| JumpAir | captured clip | loop | chain | 2 | 1.0 s | the same calls as before |
| JumpFall | captured clip | loop | chain | 2 | 0.7 s | the same calls as before |
| JumpLand | captured clip | once | mix | 3 | 1.25 s | the same calls as before |
| JumpLanding | captured clip | once | mix | 3 | 1.07 s | the same calls as before |
| Vault | new | once, travels | pick | 2 | 1.6 s | vault a low wall (climb-play) |
| Swim | captured clip | loop, travels | gait | 3 | 1.35 s | the same calls as before |
| SwimStroke | captured clip | loop, travels | gait | 2 | 2.5 s | the same calls as before |
| Tread | captured clip | loop | chain | 3 | 3.3 s | the same calls as before |
| SwimTread | captured clip | loop | chain | 2 | 3.0 s | the same calls as before |

Two notes. Kimodo's jumps are whole jumps (crouch, flight and landing in one take), while the game
plays JumpUp, JumpFall and JumpLanding as separate phases timed to the flight, so those three calls
play the captured clip exactly (`exact: true`); their takes are published for a whole-jump call to
come. And Kimodo has no water: asked to swim, it lies on the ground and strokes on the spot, which
is what the game wants (it moves the swimmer itself), so Swim and SwimStroke takes are kept when they
lie flat (`lying` in kimodo_moves.py; an upright take, a walk or a wade, is left out) and lifted to
where the captured SwimStroke floats.


## 4. What is played where (new moves)

Wired in this round:

| Move | Played by |
|---|---|
| Idle takes, fidgets (ShiftWeight, LookAround, CheckWatch, ScratchHead, Stretch, Cough, Yawn, TieShoe) | The walker standing about (module 22 `walkerIdleStep`); the crowd standing free (npc-figures `animate`) |
| WallSpread, Cuffed, CuffedWalk, PoliceCarEnter | An arrest (police.mjs `arrested`): palms on the wall, standing cuffed, walked to the car with the hands behind the back, ducked into the back seat (fitted to the seat's time). The posed arms stay as the fallback. |
| CPR | The ambulance crew kneeling at a casualty (crash-scene.mjs; Crouch where it is not baked) |
| Cuffing | An officer cuffing someone in the crowd (view.mjs `CROWD_GESTURE_MOVES`) |
| PickUpFloor, Throw | The walker picking a thing up off the ground and throwing (view.mjs `ACT_MOVES`; the captured Throw had not been played before) |
| Every existing move | Its takes, mixed (sections 2 and 3), wherever it was played before |

Wired in the second round (2026-11-29), each falling back to what was done before where a body has no take:

| Move | Played by |
|---|---|
| WalkStart, WalkStop | The walker setting off from standing and coming to a stand (module 22 `walkerGaitStep`, from `setAvatarAction` Idle -> Walk/Run and back), quickened to a 0.6 s step, never twice within 1.5 s, not in a step turn, on steps, afloat or from the eyes. Prep takes their travel out (`carried`): the page moves the body. |
| TurnLeft, TurnRight | A step turn on the spot (module 26 `walkerTurnMove` from `walkSteer`), played while the turn is held and let go when it ends; it takes over a fidget, nothing else. Prep takes the clip's own whole-body turn out (`spin`): the page turns the walker at its rate. |
| CarEnter, CarExit | Getting into and out of the driver's seat (view.mjs `entryMove`): the page still places and turns the body along car-entry.mjs, slowed and the clip quickened to meet at 2 s; the posed bends and the hip drop are skipped while it plays (`spin` in prep). |
| BusBoard | Up a bus's step (view.mjs `board`), the walker hidden inside once most of it has played; a taxi hides at once. |
| OpenDoor, PressButton, HandOver, Receive | A shop's door in and out, the garage opener, a parcel or an errand handed over, a thing taken at a counter (view.mjs `moveOnce`, only when no act already has the body). |
| ReachHigh, SetDown, PickUpFloor | The reaches (view.mjs `ACT_MOVES`): up to a shelf at 1.7 m or more, setting a thing down below 0.5 m, gathering off the ground. A shelf between keeps the posed arm (reachPose), which lands the hand on the thing. |
| Block, Stumble | A blow taken (view.mjs `knockBack`): on the guard if you threw a punch in the last 1.4 s, else off balance; not in a car or at speed (that is the knockback and the fall). |
| SeatIdle, SitEat, WipeMouth | Sat in a seat: SeatIdle, SitEat while a meal is in front of you, the mouth wiped once it is finished, then sat on (view.mjs `seatedMove`, `stepSeat`). The seated body had no pose before (from the eyes only the eye height came down). |
| PushCart | A cart, trolley, pram or hand truck pushed while it goes (view.mjs `cartMove`); anything else pushed keeps the posed arms. |
| Vault | Over a low wall (climb-play.mjs): the page's arc carries the body up and over in 0.9 s, the clip quickened to it, its rise capped at the take-off height in prep (`carried: "arc"`); the hand still lands on the top by IK. |
| StretcherLift, StretcherCarry | The ambulance crew lifting the stretcher and carrying it to the ambulance (crash-scene.mjs; baked for the crowd, Crouch where not). |
| LieHurt | Anyone down for more than 2.5 s, and a crash casualty lying on the back (view.mjs `crowdMoveFor`), after the fall. |
| HandsUp, Halt, Radio, Point | An arrest on foot (police.mjs): the officer's hand up to halt you and yours raised before the grab; the officer on the radio while talking; a witness pointing you out when they report you. |

Still built and published with no call site:

| Move | Why |
|---|---|
| Walk, Run takes for the walker's own walking | Module 26 sets the walk's rate from the pace for the original clip's stride; a take's stride differs, so a take would slide. They play where a move asks for "Walk" (the police escort). |
| BusStand | The bus rider is hidden inside the bus: there is nobody standing in the aisle to see. |
| CarryTray | No waiter walks a dining room yet (the restaurant's staff work at their stations). |
| Browse | The crowd has no shop-floor browsing state to play it on; it is baked and plays as soon as one asks for it. |

## 5. Not made with Kimodo, and why

| What | Why |
|---|---|
| Cycling (crowd `Cycle`) | Baked by IK to the bicycle's own frame and pedals; a captured ride would not keep the feet on the pedals. |
| Struck by a car (`Struck*`, crash.mjs) | Worked out from the blow, in step with the body's path. |
| The phone out of the pocket (`*:pull-*`) | IK along the phone model's path. |
| Work at a counter (`Idle:reach`, `pour`, `stir`, `chop`) | IK to the counter's top and the tool (kitchen-3d.mjs). |
| Reaches, gathering, setting down (body-moves.mjs) | A hand that must land exactly on a thing is posed to it; the Kimodo takes of PickUp, SetDown and ReachHigh are for the body. |
| Eating and drinking (eat-play.mjs) | The glass or fork's path drives the arm. |
| Climbing (climb-pose.mjs) | Holds on a wall are reached by IK. |
| The crowd's channel clips (clips.mjs: stroll, walk, brisk, jog, run, limp) | The jointed far figures' keyed channels; the near crowd is drawn with the baked clips above. |
| Animals | Kimodo moves people only. |

## 6. Making them again

    python tools/avatars/kimodo_batch.py --out <raw> --workers 2          # (scratch venv: msgpack, websockets, numpy)
    python tools/avatars/kimodo_prep.py <raw> <prep>
    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/avatars/build_kimodo_moves.py -- \
        --clips <prep> --target male=docs/city/models/moves/male.glb --target female=docs/city/models/moves/female.glb \
        --target soldier=docs/city/models/moves/soldier.glb --out docs/city/models/moves/variants
    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/avatars/build_kimodo_moves.py -- \
        --clips <prep> --target male=docs/city/models/moves/male.glb --target female=docs/city/models/moves/female.glb \
        --out docs/city/models/moves/variants --prefix crowd- --takes 3 --manifest "" --only <CROWD_VARIANT_MOVES>
    python3 tools/avatars/thin_moves.py --compact docs/city/models/moves/variants/*.glb

`--only Move ...` remakes one move's takes, `--only Move~k` one take; `--redo` asks again for takes
already made. The raw takes are not kept in the repository.

Looking them over. The batch's checks (the hand used, wandering, turning) catch a take that did the
right thing badly, not one that did something else. Kimodo sometimes reads a prompt as another
move: CPR as sitting on the ground, getting into a car as sitting the whole time, a pick-up that never
reaches the floor, hands on a wall as standing with the hands down. The prep therefore prints
`look at Move~k: ...` for each take whose head height (start, middle, end, lowest) or lean is far from
the median of its move's takes (three or more). Each was looked at on
`docs/city/variants-sheet.html?body=<a body glb>&who=male&move=<Move>` (one row per take), and asked
again with a prompt that says the posture to start from and what the arms do rather than the
object (Kimodo has no wall, no car, no patient). What still came back wrong is in `REJECTED`
(kimodo_moves.py) with the reason, and is left out; the move keeps its other takes. Prompts that
name a thing ("a paramedic", "a police car") are read less reliably than ones that name a pose.

Two moves are placed by the prep: the stairs (`ground`), caught part way up a flight, have the
cycle's lowest step put on the ground; and the swim strokes (`lying`), see section 3.
