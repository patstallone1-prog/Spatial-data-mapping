# 131 — Jumping onto things, standing on them, climbing them, and stacks

What was asked: a jump made while moving, right next to a thing large enough to stand on, lands
on it; what happens then is the thing's own physics (a pillow gives, a table holds); you can
push off it again; the jump stays about as high as it was; a thing too high is jumped at,
caught and climbed, with a stand-up at the top; a box with high sides is fallen into; walking
off a thing is a fall; a tower cannot simply be climbed, and each thing in a stack has its own
centre of gravity and falls by itself when it is too far over the edge of what it rests on,
pushing what it touches.

It is built into the stack that was there, not beside it:

| Piece | File | What it is |
|---|---|---|
| The rules | `docs/city/stand-on.mjs` (pure) | A body's real top, the jump's lock, pads, stability object by object, the push-off |
| The solver | `docs/city/physics-ring.mjs` (Jolt since docs/148; Rapier before) | Someone stood on a thing is a body in the ring; things may be several boxes; stacks wake |
| The page | `docs/city/stand-play.mjs`, hooks in `climb-play.mjs` and `view.mjs` | What is near, the walker on a top, the flights |
| The data | `docs/object-catalogue.json`, `bodies.mjs` | Foam and fibre fill as substances; cushion and pillow bodies; a `pad` on sofa, armchair, bed |
| The scenarios | `docs/city/physics-scenarios.json` (`stand`) | Twelve cases the ring must land, shared like the push scenarios |

## 1. The jump as it was, and what the lock may add

The walker's jump is `handling.mjs jumpOf`: the legs' push against body weight and load.
At the starting strength (20) with nothing carried the body rises **0.343 m** (take-off
2.59 m/s); at strength 100, 0.779 m. A flight is `climb-play.mjs`'s: gravity 9.81, down where
the ground is.

The lock (`stand-on.mjs lockOn`) is asked when Space is pressed while moving at 0.5 m/s or
more. It looks at what is near and picks one of three:

| Outcome | When | What happens |
|---|---|---|
| **land** | A level patch a foot fits on (a disc of 0.13 m radius), within 0.75 m (+0.12 m per m/s of pace), within about 63° of the way you are going, no higher than the jump reaches, and with room to stand there: none of the page's walls between (`ctx.wallsStop`: a building's outline the walk is kept out of) and nothing else near standing up through where the body would be | A flight under gravity from the legs' own take-off to a point 0.24 m onto the top |
| **catch** | The edge is within 1 m and no higher than the hands reach at the top of the jump | The edge is caught; the climbing system's moves take over |
| **none** | Standing still, facing away, too far, or too high | A plain jump, as before |

Heights, for the starting legs:

| | Height above the feet |
|---|---|
| The legs' apex (baseline) | 0.343 m |
| The most the lock makes it (`lock_add_m` 0.08) | 0.423 m |
| Highest top landed on (apex + 0.08 + knees tucked 0.38 − 0.04 clearance) | 0.76 m |
| Highest edge caught (apex + standing reach 2.17) | 2.51 m |
| Above that | nothing: a plain jump |

The body never rises more than the legs' apex plus 0.08 m. A top higher than the apex is
reached the way a person reaches it: the knees come up (at most 0.38 m, the climbing's
`tuck_m`), the feet meet the top at the top of the jump, and the body then stands up out of
that crouch (0.22 s plus 0.9 s per metre of crouch). On the sheet a jump onto a 0.45 m bench
peaked at 0.32 m and onto a 0.70 m block at no more than 0.43 m (test: "the lock keeps the
jump the legs' own").

The old "hop onto a low thing" for climbable kinds (a scripted arc 0.25 m above the top)
still serves a standing jump at a fence or a street bench; a moving jump uses the lock.

## 2. A body's real top, and the box with high sides

A thing's standing surfaces come from its drawn shape, not its bounding box. `stand-on.mjs`
keeps a **top height field** per kind of thing: over the thing's plan, up to 14 cells on its
longer side, each cell holding the height of the highest surface there (`rasterTop` puts each
drawn triangle in: faces that look up fill the cells they cover, and every edge marks the
cells it crosses so a side thinner than a cell still stands).

- `patches` finds the level areas and whether a foot fits on each. A box's 4 cm rim is a patch
  but not one to stand on; its floor is.
- `underfoot` is what feet at a height are on or above. Falling into a box you reach its
  floor. From inside, its sides are higher than a step and stop you (`stepBlocked`).
- Each cell also keeps the lowest point anything drawn in it reaches (`lo`, `lowAt`). A thing
  whose underside there is more than the walker's height (1.8 m) above the feet is overhead,
  walked under, not a wall: a bus shelter's roof is drawn as its own part, and before this its
  top (2.4 m) stopped every step under it.
- The thing stood on stays the thing stood on while its top under the feet is as high as any
  other's within 3 cm (`underfoot`'s `keep`): a bench set in a shelter's seat, both 0.46 m, no
  longer swap from frame to frame. A clearly higher top stepped onto is taken.
- `partsOf` turns the same field into at most 8 boxes for the ring, so the ring's body is a
  floor and four sides, never a block. Before this every moving thing in the ring was one
  cuboid on its bounding box.

Tested exactly: a box 1.2 × 1.2 m with 0.5 m sides is jumped into and the walker stands at
0.05 m (its floor), not 0.5 m; walking at its far side for three seconds leaves them inside;
a drop from above the middle of a 0.9 m one ends on its floor; in the ring a small crate
dropped over it comes to rest at 0.06 m, where on the old single block it rested at 0.90 m.

A box too high to jump into is caught at its rim as a thin top: the climbing's straddle goes
over it and climbs down inside, onto its floor.

## 3. Standing on it: the rules first, the ring when they say so

Standing on a thing is one of two modes, chosen by the rules each time you land and each
5 cm you walk:

- **still**: the rules say it simply holds (it is held down, or its stack's centres of gravity
  are well inside their supports and the landing cannot slide it). No simulation runs. The
  walker is on its top by `underfoot`, walks about with the arrows, is stopped by anything
  more than a step high, and falls off its edge.
- **ring**: anything else. The walker's feet become a body in the moving-body ring.

`needsRing` gives the reason: `unstable` (a centre of gravity outside its support), `near the
edge` (within 4 cm), or `light` (the landing's push along the ground is more than the floor's
friction gives back in the landing's 0.12 s).

### The walker in the ring

`physics-ring.mjs stand` puts the feet in as a body of the walker's whole mass (a 26 × 10 ×
26 cm block, kept upright), resting on the thing by the solver's own contact. So the weight
bears where they stand, through that thing onto everything under it, and what holds them to
it along the ground is friction (0.8 against the thing's own, averaged).

- `walkLoad` walks the feet (a walking foot is set down, not dragged: its friction is off
  while it walks, and the legs' start or stop is given to the thing over 0.4 s).
- `footing` says where the feet are, how fast, what they are on (a thing's key, `fixed`, or
  nothing) and how upright that thing is.
- `unload` takes them off, with the push-off's blow.
- The ring is not let go while someone is on it; its bodies still sleep.

A first version added the walker's mass rigidly to the body stood on. That was wrong: a stool
landed on at a run carried the mass over with it and flew 18 m. Feet as their own body, held
by friction only, fixed it.

The walker comes off a thing in the ring when nothing has been under the feet for 0.2 s,
when the thing leans past 28°, or when it is going along the floor faster than 1.1 m/s under
someone standing still ("It goes from under you"). The fall from there is the jump's own.

### Soft things

A pad gives by its material's stiffness from the mechanics data: a spring under a flat punch,
k = 2E*a, the same law `bodies.mjs drop` uses for a thing landing on a soft floor, up to 70 %
of the pad's thickness, with a damped spring so it goes down and comes back.

| Thing | Pad | Give under 75 kg |
|---|---|---|
| Sofa, armchair | 0.12 m polyurethane foam (E 60 kPa) | 6.4 cm |
| Bed | 0.20 m foam | 6.4 cm |
| Cushion, pillow | 0.15 / 0.14 m polyester fill (E 8 kPa) | bottoms out at 10.5 / 9.8 cm |
| Table, crate, bench | none | 0 |

The thing is drawn pressed down by what it has given (its holder scaled), the walker stands
that much lower, and a jump off it loses height to the work the pad takes.

### Pushing off

`pushOff` takes the legs' take-off, the thing's mass and its friction on the floor. The
floor's friction on the thing is what the push is against. Where the push along the ground
is more than that, the thing goes back and the walker gets less. Off a 300 kg thing a 2.5 m/s
push gives all 2.5 m/s and the thing stays; off a 4 kg stool it gives 2.1 m/s and the stool
goes back at about 0.4 m/s. The ring is given only what friction left, at once, and slides the
thing to rest.

## 4. Too high for a jump: catch, climb, stand up

`lockOn` returns the edge (its place, its outward normal, how far it runs, whether a top to
stand on is behind it). `climb-play.mjs catchBody` makes the climbing system's own face of it
(kind `low`: the top to hold, the face to smear on) and begins a climb caught at the top.
Up then does the system's mantle: press, a foot up, stand. That last move is the stand-up; at
its end the walker is in the stand state on the top. Tested on a 1.4 m cabinet.

Before the catch the rules are asked whether the thing holds a climber hung on its side
(their weight 0.3 m off its face, the climbing's own figure). If not, it "comes over as you
pull on it" and the ring pulls it down.

## 5. Stability and stacks

`stackState` works object by object. For each thing: what it rests on (the overlap of its
foot with the tops under it), what it carries (itself and all on it, passed down from the
top), where the centre of gravity of that falls, and how far inside its support that is. A
negative margin goes over, in the direction from the support to the centre of gravity.

- A stool with someone at its middle: stable. Hung on its side: over, toward the weight.
- Four 0.4 m crates, 9 kg each: stood on square, stable; hung on the top edge, unstable.
- Three crates stepped out 10 cm each and a fourth 36 cm out on the third: only the fourth is
  unstable. Weighted at its inner end it holds.
- Five crates each 20 cm over: every joint is inside its edge, the foot is not: the whole goes.
- A plank on two crates is borne where each is under it.

The ring carries these out with its own solver. Run as the shared scenarios:

| Scenario | Result |
|---|---|
| A table (28 kg) landed on at a walk | Holds; moved under 0.3 m; feet at 0.75 m |
| A stool (4 kg) landed on at a run | Goes over |
| A bookcase 0.3 m deep, 1.9 m tall, hung on at its top | Comes over (60–120°) |
| Four crates stood on square | Hold |
| Four crates landed on at a run | Go over, from the top; the bottom one stays |
| The overhanging fourth crate | Falls alone; the other three move under 8 cm |
| The same, with a small crate beside the stack | The falling one strikes it and pushes it |
| A box with sides | What falls in lands on its floor |
| Walking off a crate | You fall to the floor; the crate stays |
| Pushing off a 6 kg crate / a 60 kg table | Kicked back / stays |

What was changed in the ring, and why:

- `movable.parts`: a moving thing may be several boxes, its mass shared by volume.
- A load keeps the ring alive (it was torn down after 0.5 s of rest or 6 s in all).
- `wake(x, z, r)`: the ring's bodies start asleep, so an overhanging box hung in the air until
  something touched it. `stand` wakes what is within 3 m (at most 16); `wake` does the same
  for a stack someone has built.
- Blows are spread over a few steps; a body's whole momentum given a light thing in one step
  drove it through the floor.

The caps are unchanged: 30 steps a second, 2,000 fixed and 100 moving bodies.

A stack someone has built is seen without being stood on. Every 2 s on foot `stand-play.mjs`
looks at what is near; where anything rests on anything it asks `stackState`, and where one
thing's centre of gravity is more than 3 cm past its support it wakes the ring there once
(`settle()` does it at once: for whatever puts a thing down). A thing with nothing seen under
it (a cushion on a sofa's seat, below the sofa's own top) is taken as held, not as in the air.

One honest limit: a tower of separate crates hung on at its top comes apart from the top (the
top crate is pulled off) rather than going over as one piece. That is what separate boxes do.
A one-piece tall thing goes over whole.

## 6. Cost

- Almost everything is decided by the rules. On the sheet, jumping onto a bolted bench, into
  a fixed box and up a cabinet never asked for the ring at all.
- What is near is the proximity's own list (within 6 m), looked through again only after
  moving 0.4 m or 400 ms, at most 24 things kept, one new shape made a look.
- Shapes: one per kind of thing (surface, size and what is drawn), at most 64, about 200
  floats each. Twenty tables make one shape. A thing drawn in more than 60,000 triangles is
  its box.
- A look over 20 tables takes under 1 ms in node (test). Entries, poses and the ring's thing
  are written over, not made.
- The ring with a stood-on tower among 60 other pieces of furniture: the worst step under
  8 ms in node (test); bodies that are not touched sleep.

Page measurements are in section 8.

## 7. Tests and pictures

- `tests/city_stand_on.test.mjs` (15): the rules.
- `tests/city_stand_ring.test.mjs` (15): the scenarios in the ring.
- `tests/city_stand_play.test.mjs` (12): the page's side on a stand-in page with real three.js
  furniture, the real climbing, the bodies' law and the real ring.
- `docs/city/stand-sheet.html?case=bench|walkoff|table|box|high|bed|stool|tower|stack`: each
  case with the real modules and the walker's figure.

## 8. In the page

### The walker stuck after landing (2026-12-14), and why

The first run in the real page jumped at a street bench under a bus shelter by a shop front on
Lombard Street. After landing the city said "stood on the shelter at 11.55 m" while the
figure stood at 11.99 m and did not move for 5.7 s of Up held. What it was (found by a second
run with a trap on the figure's height that kept where each change came from):

- **The height.** `avatar.position.y` is the rig's origin, 0.9 m (`AVATAR_STAND_Y`) above the
  feet. 11.99 is the ground (11.09) plus 0.9: the figure was on the pavement, not on the seat.
- **Who put it there.** `view.mjs keepClear`, the city's shove out of the way of people and
  cars within 0.62 m, runs in the city's tick after the walk. Three people were waiting in the
  shelter. Each frame it shoved the walker through the page's step (module 23 `moveWalker`),
  and a step puts the feet on the ground. The stand put them back on the seat; the shove took
  them off again before the frame was drawn. (`animateWalk` also lowers the figure to the
  ground for a moment, but puts the height back itself.)
- **The surface.** The landing really was on the shelter's seat: the shelter is drawn as
  separate parts, and the seat is one. The first run's script printed the bench it had
  searched from, not the thing the lock chose. A seat and a bench at the same height could
  still swap from frame to frame; `keep` (section 2) fixes that.
- **Up did nothing.** The shelter's roof is a separate part 2.3 m up. It counted as a wall, so
  it stopped every step under it, in every direction (section 2).

Fixed: `keepClear` stands down while the climb has the body (on a top, on a face, in the air).
The roof is now overhead, and the thing stood on is kept. Two guards were added for the same
kind of fault: module 22 `keepWalkerOutside` also stands down while the climb has the body. An
attached region's `guestFrame` calls it every frame, and it puts a walker found inside a
building's outline back on the ground. The lock also never lands where the page's walls keep
the walker out. The stand-in page's frames now run the page's own `keepClear` (from view.mjs)
and `keepWalkerOutside` (from module 22), with a step that puts the feet on the ground as the
page's does. The new tests fail on the code before the fix.

### What the real page showed after the fix (2026-12-14, second run)

The run used the same place: the shelter by the shop front at Lombard and Fillmore (x -1453.4,
z -244.9). The ground there is 11.09 m and the seat's top 11.55 m. Feet are shown below as the
figure's origin less 0.9 m.

| | Before (first run) | After |
|---|---|---|
| Take-off | feet 11.09 | feet 11.09 |
| Highest the figure rose in the air | 0.22 m once, then pulled back | 0.46 m (onto the seat, not above it) |
| Just after landing | feet 11.09 (the ground); stand state 11.55 | feet **11.553**; stand state 11.553 on the shelter's seat |
| ~3 s later, nothing held | feet 11.09 | feet 11.553 |
| Left held 0.65 s | did not move | turned about (yaw 0.34 to 3.38) |
| Up held 0.3 s | did not move | off the seat's front edge, fell, on the ground: feet 11.102, `climbing: false`, 0.87 m from where it stood |
| Up held on | did not move | walks on foot as usual |

On the seat the walk's pace could not be measured: the seat's front edge was 0.2 m away, so
the first 0.3 s of Up walked off it. The pace on a top (1.25 m/s) is from the stand-in page.
Left turned the walker about twice as fast as `turn_rad_s` (2.4 rad/s) would; I have not
looked into why.

**Too high for a jump: catch and climb.** At the shelter's roof (2.28 m above the feet), the
jump caught its edge (mode `climb` at once). After 3 s of Up held the feet were at 13.37 m (the
roof's top) and the mode was `air`. With Up still held, the climb had stood the walker up on
the roof, walked straight across its 1.7 m and off the back. That is fixed: Up held on from a
climb is ignored until it is let go and pressed again (tested in the stand-in page). The second
run was the last one allowed, so the walker standing still on the roof after the climb has
not been seen in the page. The stand-up at the top is the climbing's mantle, done in the pose
(`climb-pose.mjs`), not a separate clip. No picture of it was taken: the run's picture
`/private/tmp/claude-501/s/383259347158/scratchpad/jump/r3-climb.png` was taken after the fall.

Heap and frame time (headless, 1280x800): 2,825 MB / 10.9 fps at load; 3,523 MB / 14 fps after
the walking. The difference is the city filling in (67 to 200 people), not this work.
