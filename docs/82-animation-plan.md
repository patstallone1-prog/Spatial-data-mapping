# 82. The animation plan

> **Status, 2026-12-23:** MOSTLY BUILT (docs/85, docs/149). Open: the clips working staff need.

Asked for by the owner on 2026-11-28: "plan out exactly what animations need to exist down to micro
ones like taking something off a shelf, holding your palm cupped for sand: all these tiny animations
that must be done correctly", with the Unreal animation catalogue as a reference.

This is the list of every move the game's people need, what exists today, what is missing, and
where each missing one comes from. It covers the player's walker and the crowd (they share the
moves where they can). Section 5 says what was built in this round.

## 1. How a move is made in Kerbside

There are four ways, cheapest first. A move uses the first that reads as well as the next.

| Way | What it is | Where | Cost |
|---|---|---|---|
| **Posed** | Joint turns as curves over time, laid over the walk clip each frame | `docs/city/body-moves.mjs` (pure, tested), applied in `view.mjs` `afterPose` | No file; a few numbers |
| **Driven by the thing** | The thing's path is planned (a glass to the lips, a fork to a plate); the arm is reached to it by IK and the fingers curl round it | `eat-play.mjs`, `climb-pose.mjs` (`createLimbIK`: `reach`, `grip`, `turnAbout`) | No file |
| **Crowd channel clip** | Twelve channels per body (legs, arms, lean, twist, sway, bob, head) as keyed curves, baked once for the instanced crowd | `docs/city/clips.mjs` (`TABLE`) | A few hundred bytes each |
| **Captured clip** | Motion capture retargeted to the bodies, thinned, in one GLB per body | `docs/city/models/moves/{male,female,soldier}.glb`, `moves.json`; built by `tools/avatars/build_moves.py` and `thin_moves.py` | About 1.5 MB per body for 55 moves |

A captured clip is only added where the move is a whole-body motion that posing cannot make look
right (a jump, a stroke, a stagger). Hands and small reaches are posed or thing-driven: they have
to land exactly on the thing, which a clip cannot know.

## 2. Sources, and what may be used

| Source | Licence | Use here |
|---|---|---|
| Quaternius Universal Animation Library 1 and 2 | CC0 | Used (PR #251): most of the 55 moves |
| Mixamo (Adobe) | Free to use in projects; the raw FBX must not be redistributed | Used (PR #252, #254): exported per move, retargeted and thinned; raw files never committed |
| Epic: Game Animation Sample (GASP), Lyra, City Sample crowd, Paragon, Unreal Learning content, Fab "Unreal Engine only" items | Unreal Engine EULA: content may be used only in Unreal Engine products | **Not used in the web page.** Usable only by `unreal/`. Read as a reference list (below) |
| Fab items marked "Standard" licence (not UE-only) | Varies per item | Possible, item by item, after reading its licence line; none needed this round |
| CMU motion capture database | Free for any use | A fallback for whole-body moves Mixamo lacks |
| Hand poses | None needed | Posed (finger curl by `grip`, a cup by a turn of the hand) |

**The Unreal catalogue on this Mac.** The owner's Unreal project (`~/Documents/Unreal
Projects/Kerbside`) holds the city tiles and foliage only: no animation assets. No Epic sample
content is installed (`/Users/Shared/Epic Games` is empty). Nothing from Unreal could be imported,
and nothing would be by licence: GASP and its motion-matching set (about 500 moves of walking,
starts, stops, pivots, turns in place, idles, traversal: vault, mantle, hurdle) are UE-only. They
were used as the reference for what a full locomotion set has, and the list below follows its
breakdown where it fits a city game.

## 3. The list

Status: **done** (exists and is played), **posed** (exists as a posed or thing-driven move),
**clip** (captured clip exists), **missing**, **built** (built in this round, 2026-11-28).

### 3.1 Standing and getting about

| Move | Status | How / source |
|---|---|---|
| Idle (weight shifts, breathing) | done | Crowd `idle` channel clip; walker's clip idle |
| Walk, brisk, stroll, jog, run, sprint | done | Crowd gaits (`clips.mjs`), walker's clips (Jog, Sprint) |
| Walk start (first step from standing) | posed | Way-on ramp (`walkWayOn`); a captured start is missing (Mixamo "Start Walking") |
| Walk stop (planting the last step) | missing | Mixamo "Stop Walking"; low priority |
| Step turn in place (quarter turn a step) | done | `walkSteer` step turns, Walk clip at 1.35x |
| Pivot round (turn back, one or two steps) | done | `walkSteer` turn back |
| Side step (making way) | done | Crowd `sidestep` |
| Walk carrying a box (both arms) | done | Crowd `walk_carry`; walker WalkCarry clip |
| Walk with a bag in one hand | done | Crowd `walk_bag` |
| Walk on the phone / texting | done | Crowd `walk_phone`, `walk_text` |
| Limp (hurt) | done | Crowd `limp` |
| Stairs up and down | clip | StairsUp, StairsDown (Mixamo) |
| Kerb step up / down | done | Blend of the stairs clips by the rise |
| Crouch, crouch walk | clip | Crouch, CrouchWalk (Quaternius) |
| Push a heavy thing along | clip | PushObject (Mixamo) |
| Jump: crouch, up, fall, land | clip | JumpUp, JumpFall, JumpLanding (Mixamo) |
| Climb a wall or fence, perch, drop | posed | `climb-pose.mjs` (IK to holds) |
| Vault a low wall | posed | `climb-play.mjs` |
| Swim stroke, tread | clip | SwimStroke, SwimTread |
| Sit down, sit, stand up | clip | SitDown, SeatIdle, StandUp |
| Lie down to rest, get up | posed | Rest pose; GetUp clip |
| Lean on a wall | clip | LeanWall |

### 3.2 Hands and arms: reaching and taking (the micro moves)

| Move | Status | How |
|---|---|---|
| Reach to a high shelf (above the head: arm up, on the toes) | **built** | `reachPose(t, h)` with h over 1.75 m: arm to 2.4 rad, heels up 6 cm |
| Reach to an eye-level shelf (arm out at the shoulder) | **built** | `reachPose`, h about 1.4 m |
| Reach to a waist shelf | **built** | `reachPose`, h about 0.9 m |
| Reach to a low shelf (knees bent, back over) | **built** | `reachPose`, h under 0.75 m: legs bent by `legsFor`, back over |
| Reach to the floor (squat) | **built** | `reachPose` h near 0 (as `gatherPose`) |
| Close the hand on a thing (grip, by its size) | **built** (one size) | `createLimbIK().grip(hand, amount)` as the reach arrives; grip amount by kind: a can 1.0, a card 0.6 |
| Pinch (a blade of grass, a coin, a card) | **built** | `gatherPose(t, "pinch")`: grip 0.6 |
| Cupped palm (sand, dirt, gravel, water) | **built** | `gatherPose(t, "cup")`: grip 0.35, the hand turned palm-up 0.5 rad |
| Take a card off a hook (lift, then draw it toward you) | posed | The reach to its height; the lift off the hook is missing (a 4 cm rise at the take) |
| Put a thing back on a shelf / set it on a table | **built** | `setDownPose(t, h)`: the reach, the hand opening after the take moment |
| Set a thing down on the ground | **built** | `setDownPose(t, 0)` (was the two-handed pick-up squat) |
| Pick up a thing from the ground (two hands, a box) | posed | The pick-up squat (`afterPose` "pickup") |
| Strain at a thing too heavy | posed | "strain" (shake) |
| Take a thing handed to you over a counter | **built** | `reachPose` at the counter's height (1.05 m), turned to the clerk, the hand closing on it |
| Hand a thing over to someone | missing | Pose: the thing held out at chest height, the hand opening as it is taken; 0.6 s. Next round |
| Carry a product in the hand | **built** | The model in the right hand (`showProduct`) |
| Carry a basket on the forearm / push a cart | posed | The basket is placed in front; the arm pose to hold its handle is missing |
| Carry a plate (flat on the hand) | posed | `eat-play.mjs` plate on the left hand |
| Carry a tray (two hands) | missing | Pose both forearms level; for staff |
| Open a door by its handle; push a door | missing | Pose: reach to the handle height (`reachPose` h 1.0) then the arm drawn back / pushed; the door's own swing exists |
| Press a button (lift, crossing, till) | missing | `reachPose` to the button, the index out (grip 0.8 with the index left straight) |
| Pay at a till (card to the reader) | missing | Reach to the reader, a tap |
| Wave, hail a taxi | done | Crowd `wave`, `hail` |
| Point | missing | Arm out at the shoulder, index out |
| Phone: out of the pocket, to the ear, read, put away | done (crowd) / missing (walker) | Crowd channels and the phone model; the walker's take-out for the phone app (party 1) is a posed reach from the hip pocket to the chest, then up to the ear |
| Fold arms | clip | FoldArms |
| Yes / no gestures, talking hands | clip | Yes, No, Talk, SitTalk |

### 3.3 Eating and drinking

| Move | Status | How |
|---|---|---|
| Sip from a glass, a mug, a bottle; through a straw | posed | `eat-play.mjs`: the glass to the lips and tipped as it empties |
| Bite a burger, a sandwich (two hands), a slice | posed | `eat-play.mjs` |
| Knife and fork: saw a piece, fork to the mouth | posed | `eat-play.mjs` "cut" |
| Spoon soup level to the mouth | posed | `eat-play.mjs` "spoon" |
| Fork or chopsticks, a forkful | posed | `eat-play.mjs` "scoop" |
| Pick fries with the fingers | posed | `eat-play.mjs` "pick" |
| Chew, swallow (jaw, throat) | posed | Jaw bone turns, a nod on the swallow |
| Your own arms eating, seen from your eyes | **built** | `fp-arms.mjs`: in first person the walker is drawn with its head bone scaled away and the eyes' near plane at 0.24 m, so the arms eat-play reaches to the food are in view; the food comes up 0.3 m before the eyes |
| Sit down to a served meal at its table | **built** | A click on the plate: walked to the seat nearest it, sat facing the table (`sitToMeal`) |
| Pick up the plate, carry it, put it on another table | missing | The plate is in eat-play's left hand when eaten standing; a "carry" kind for the served plate and a set-down on a table top is the next step with party 2's plate physics |
| Wipe the mouth with a napkin | missing | Low priority |

### 3.4 Work, tools and force

| Move | Status | How |
|---|---|---|
| Punch: jab, cross, hook, guard | clip | PunchJab, PunchCross, PunchHook, PunchGuard |
| Swing a held tool across / overhead | clip | SwingHeld, ChopHeld |
| Thrust, stab, ram | posed | `swingPose` variants |
| Saw, pry, hammer, carve | posed | `afterPose` work strokes |
| Dig with a spade | clip | Dig |
| Throw | clip | Throw |
| Shove a person / push a thing | clip | Push, PushObject |
| Hammer a nail held by the other hand | posed | The left hand at the nail, the hammer driven |
| Kitchen: chop, stir, flip, plate up | posed | `kitchen-3d.mjs` cook |
| Mechanic: under a car, at an engine | posed | `workshop-3d.mjs` |

### 3.5 Getting hurt, the law, cars

| Move | Status | How |
|---|---|---|
| Hit to the head / chest, knocked back, fall, get up | clip | HitHead, HitChest, Knockback, Fall, GetUp |
| Struck by a car (thrown, onto the bonnet, under) | party 2 | `hit-reaction.mjs` |
| Hands up, hands on the wall, cuffed, sat in the back | posed | `afterPose` police poses |
| Get into a car (open, duck, sit, swing the legs in), out | posed | `car-entry.mjs`; the door's handle reach is missing (as 3.2 open a door) |
| Drive (hands on the wheel, turning it) | clip | Drive |
| Ride a bicycle | done (crowd) | Cycle clip baked by IK to the frame |
| Board a bus (step up), sit | missing | StairsUp for the step, then Sit |

## 4. What is missing, in order, and where each comes from

1. **Hand a thing over to someone** (a courier's parcel at the door, a favour): posed, in
   `body-moves.mjs` beside `reachPose` (`givePose`). No file. (Taking what a clerk hands over is built.)
2. **Open a door by its handle, press a button, pay at a reader**: `reachPose` to the height plus
   a pull, a push or a straight index. No file.
3. **The served plate carried and set on another table**: a "plate" carry with the plate on the
   left hand (eat-play has the hold) and `setDownPose` onto a table top. Waits on party 2's plate
   body (to move it you hold it).
4. **Lift a card off a hook**: the reach plus a 4 cm lift and a draw toward you.
5. **Walk start and stop** (captured): Mixamo "Start Walking" and "Stop Walking", built with
   `build_moves.py --mixamo` and thinned (about 40 kB each per body after thinning).
6. **Basket handle on the forearm, cart handle in both hands**: posed arms while carrying.
7. **Board a bus**: the stairs clip on the step.
8. **Point**, **wipe the mouth**: posed, low priority.

Nothing in this list needs a source that costs money or that the licences above forbid.

## 5. Built in this round (2026-11-28)

In `docs/city/body-moves.mjs` (tested in `tests/city_body_moves.test.mjs`), played by
`view.mjs` (`reachFor`, `afterPose`, `stepBody`):

- `reachPose(t, h, hand)`: one arm out to a thing `h` metres over the floor. The arm's angle comes
  from the height against the shoulder (1.45 m); under knee height the knees bend and the back goes
  over; over 1.75 m the heels come up. The hand opens on the way out and closes as it arrives
  (`REACH.take`, half way), then the arm comes back with it.
- `gatherPose(t, "pinch" | "cup")`: the reach to the ground in a squat, the hand pinched for grass
  or leaves, cupped (palm up, fingers half closed) for dirt, sand, gravel.
- `setDownPose(t, h)`: the reach, the hand opening just after it gets there.
- Used by: taking a product off a shelf (at the product's own height), putting one back, setting
  down what a click picked up, taking a little of the ground. The hips are lowered by the pose's
  drop and the fingers curled by `createLimbIK().grip`.

No new clip files: the sizes of `models/moves/*.glb` are unchanged.
- `docs/city/fp-arms.mjs` (2026-11-29, tested in `tests/city_fp_arms.test.mjs`): your arms from
  your eyes while eating. No clip: one bone's scale, the walker's visibility and the near plane,
  each put back when the eating ends.
- A product in your hands in first person is held in view (0.55 m ahead, 0.2 m right, 0.24 m
  down, `view.mjs placeHandProduct`); in third person it is in the right hand.

## 6. Variations (2026-11-29)

Every move in this list now has 2 to 5 takes generated by NVIDIA's Kimodo, mixed and chosen at
random each time it is played, and the arrest and the ambulance crew have captured moves of their
own: docs/85-animation-variations.md.
