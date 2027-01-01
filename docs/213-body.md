# 211 · Sitting, standing up, jumping, eating and drinking, going over a fence

Nothing here is motion written in code. The moves are captured takes (`tools/moves/INDEX.md`, the library in `moves-0101/` on the
big drive); what the code does is make a take fit the real thing: this seat, this fence, this body.

## Sitting (`KerbsideSeat.h`)

- **Takes** by kind of seat: chair (two ways), sofa, bench, stool, and from the left or the right of any seat that has a table before
  it. Each has a way down, sitting, and a way up. Beds use the bench's, low seats the chair's.
- **The seat** is told by the helper (`server/live/seats.mjs`, heights from `seat-shapes.json`, made by `tools/unreal/seat_shapes.mjs`):
  its height, where its edge is, its kind, and whether a table stands before it. A bench's is measured in the game.
- **Steps:** is it free; walk round it in small steps; turn; down; sit; up; clear. The start is where this take has to begin for the
  hips to end on this seat.
- **Blocked:** somebody who can walk is asked to step aside and waited for. A thing, or somebody who cannot, means no sitting and one
  short line. Getting up takes the first side that is free. The chair in court is never refused.
- **Fit:** the hips come down on the seat's real height, the soles stand on the floor (on a stool, on its rung).

`tools/moves/sit.py` has the same rule and measures it: within 3 cm of the seat and 1.2 cm of the floor, from 24 to 80 cm.
People of the city still sit as before: the city tells only that they sit and where, not on what.

## Jumping (`KerbsideJump.h`)

The knees bend from the frame Space is pressed: 0.27 s standing, 0.17 s out of a walk or a run, both feet or one on the ground. The
pace eases to 75 % by then, and that is what you leave with. A second Space does nothing, letting go of the keys does not stop it. A
climb is asked for first and has its own start, without this one. Without the takes a body jumps as it did.

## People of the city who sit (`KerbsideNpcSeat.h`)

Only the court has any: nobody of the live city is drawn indoors, and nothing ever makes one tired enough for a street bench. The helper
sends how high each one's chair or pew is (`seat_h`, `seat`; `play-court.mjs courtSeat`, 52 and 48 cm as the building is drawn), and
within 25 m they sit in the captured moves made to fit it, and go down and get up by them. Your own chair there was told as 45 cm; it is 52.

A street bench is a model that knows nothing of its seat: its long way is found from the heights under a net of points, its back from
which side is higher, and its arms are kept clear of (`UKerbsideChoices::BenchSeat`). Before a seat there has to be room for the body
from 51 cm up and, thinner, for the shins: a sofa with its table 44 cm off is sat on.

## Eating and drinking

`EatStand`, `DrinkStand`, `SitEat`, `SitDrink`. The hand is at the mouth (s): 2.10–2.43, 1.00–1.93, 1.17–1.73, 0.47–2.03. Sat down,
the two standing ones are played as the sitting ones.

The captures end a hand's breadth before the mouth, so the arm is bent on for what is missing (`KerbsideBite.h`), only while the hand
is up there: a cup to its rim, anything else to the side that is nearest. The mouth opens for it.

## Over a fence (`KerbsideClimbFit.h`)

`KerbsideClimb.cpp` says where the body is, measured from the fence's edge. The limbs were still those of the one fence in the
capture: on a high one the legs went through the boards, and the palms were up to 25 cm off the top. Now, in every frame:

1. **Arms:** the shoulders come near enough for the arms to reach, and the palms lie flat on the top till the body pushes off. On the
   way up the hands stay before the face, fingers up, and then go over the top.
2. **Beside it:** till a leg crosses, its foot and knee stay on its own side of the face.
3. **Over it:** while it crosses, foot, shin and knee are lifted by what they lack over the top, and a leg that went too high over a
   low fence is lowered. So each body lifts its legs as far as it has to.

Up to 44 cm it is a step, a leg at a time (it was 52: short legs do not clear that). Up to 1.18 m a vault. Higher: pulled up, then over.
The ground beyond may be higher or lower: everything is measured from the edge. Where the body is, is read from where it is drawn:
it stands on its shoes' soles, 2 to 3.5 cm over its own zero, and that is counted here and on a seat.

`tools/moves/climb.py <moves.bin> <people> [--old] [--low 40]` measures it on four people in their clothes, every 10 cm from 32 to 262:

| | before | now |
|---|---|---|
| palm off the top while it holds | up to 25.2 cm | on it (pressed in at most 2 cm) |
| lower leg over the top as it crosses, step | −15.8 (at 52 cm) to 29.7 cm | 1.2 to 10.5 cm |
| the same, vault | 1.2 to 12.6 cm | 3.5 to 8.0 cm |
| the same, high fence | through it (up to 30 cm deep) | −2.5 to 11.2 cm |
| legs through the face on the way up | 17 cm | 0.1 cm |

The −2.5 cm is one frame on the stoutest of them, at 162 cm.

## Tests

`tests/test_body_moves.py` measures seats, jumps and fences on the real library and people (`KERBSIDE_MOVES`, `KERBSIDE_HUMANS`), and holds
the numbers in C++ and Python together. In the engine: `Kerbside.Seat`, `Kerbside.Jump`, `Kerbside.ClimbFit`, `Kerbside.Climb`.

## Pictures

`Kerbside.AtSeat <x> <y> <yaw>`, `Kerbside.NearBench`, `Kerbside.Sit`, `Kerbside.Block [ahead] [aside]` (a box there; nothing: away),
`Kerbside.RunUp <walk|run> <cm before> [x y | planks]` (Space by itself, with a burst from the side), `Kerbside.Joints <name> [s]` (every
joint of your body, frame by frame, in a file beside the pictures).
