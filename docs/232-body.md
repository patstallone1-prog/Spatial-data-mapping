# 232. The body: no waiting, stairs, fences, clothes

The owner's play test of 1.4.0 (2 January 2027). Each part says what was wrong, what the rule is now, and what holds it.

## A blow never locks you out (`KerbsideBlowTime.h`, `KerbsideMoves.cpp`, docs/199)

The keys were held from the press to the end of the captured move: 1.2 s on average, 1.65 at most. Now:

- The step up to somebody and the wind-up run together, and the blow lands sooner.
- The keys are yours again right after it lands (`FActing::Free`). The rest of the swing goes on over the walk: the legs are the walk's, the
  arms the blow's (`LegShare`). Walking, turning, blocking and the next blow may all begin then; a blow pressed earlier waits for that moment.
- A fist at nobody takes no keys at all.
- The other begins to react as the blow comes in, and may hit back as soon as they are over it, while your arm is still on its way back.
  Who comes at you takes no keys from you; walk out of their reach and they miss.
- A reach, a throw, a hand-over is done with the arms while you walk.

Worked out from the library at 0.6 m apart: keys back after 0.43 s on average, 0.68 at most. `tests/test_blow_time.py`, `Kerbside.World.*`.

## A talk does not wait (`talk-bar.mjs`, `street-manners.mjs`, `serve.mjs`)

| From your last word, lines of 4 s | before | now |
|---|---|---|
| the next choices | 2.7 s | 0 s |
| their answer is sent off | 0.3 s | 0.05 s (page), 0.08 s early (Unreal: it has a way to go) |

What you could say next is fetched at the press, while you speak; what you could begin with, while you stand before somebody. A price is
still heard out before you answer it. The helper steps at once after something you do (`stepNow`), and the game asks for the outcome as soon
as it is told of it, not at the next tenth of a second. New choices never come up within 0.6 s of a press: a key pressed twice picked from
what had just appeared. `tests/talk_gaps.test.mjs`.

`Kerbside.GapLog 1` writes each of these moments into the log with the seconds since the key (not in the published game).

## A question takes only its own keys (`KerbsideChoices`)

From 30 December 2026 to 2 January 2027 a question on the screen took W A S D along with the arrows, and X, R, Q, T, the aim and Enter with
them. On the street one comes by itself beside anybody, so you stood there. Now W A S D always walk. `UKerbsideChoices::IsItsOwn`
says what a question has: one you opened yourself (a door, a car, the till) all other keys; one on the street its numbers, the arrows,
the click, Esc, and Enter once an answer is chosen. Any other deed puts it away. `Kerbside.Choices`.

## Stairs (`KerbsideStairs.h`, `KerbsideStairWalk.h`)

A move for stairs was in the library and nothing chose it. The ground ahead is read; where it is a flight, the body goes along the line of
its treads in a captured climb (CMU 13_35 up and down, 83_34 two at a time), each foot on its tread, at a pace people climb at (80 cm/s, 150
at a run). The drawn body and both views rise no faster than the flight's own slope. `tests/test_stairs.py`, `Kerbside.World.Stairs` (five
kinds of steps, three paces, up and down). `Kerbside.StairLog [s]` tells what stops somebody on a real stair.

**The edge of a tread (`UKerbsideMovement::IsTreadEdge`).** In a home of two storeys nobody came up (89 Cervantes Blvd, 2 January 2027). Its
stair is one mesh of triangles, thin boards over risers. Touched at its edge, the engine gives the direction of the first triangle it met,
which was the tread's underside, and takes the edge for a wall. Now an edge with level ground just behind it is stood on. The tests'
stairs were boxes, where this does not happen; two are made of boards now.

## Fences (`KerbsideClimb.cpp`)

In the air nothing lower than 26 cm over the feet was looked for, and nothing under 32 cm was taken hold of: over a fence of 35 to 65 cm the
body slid with the legs up to 27 cm in it. A jump that came down short of a fence forgot it. Now a jump takes hold of any fence it meets, by a
hand on it and the legs over in one movement, as the knees bend, in the air, or landed and run on. `Kerbside.World.FenceRun`: five kinds, six
heights, two paces, two slants, four run-ups.

## Clothes (`tools/people`)

- **Dark streaks.** A passer-by's own clothes are one baked picture of a thousand and more small patches, top and trousers mixed, on black.
  The coarser cuts for people further off, and the picture's smaller copies, reach over a patch's edge: black lines, grey cracks in a red
  top, red flecks in the trousers. `patches.py` lays like beside like and fills what is between with the nearest cloth; shade baked where
  one thing lay under another is no longer black. The player's pieces are one garment a picture: there only the ground is filled (`--player`).
- **Bare bellies.** The long-sleeved shirt is a short one: eleven people wore it, both officers and both paramedics among them. `hems.py` lets
  it down over the trousers.
- **Teeth at the waistband, man and woman.** The shirt lay at the very surface of the trousers. It is tucked half a centimetre inside, from just over
  the band (`player_tailor.inside`). Any deeper, and the hips come through it over the band: `player_fit.py holes` counts that, run it after
  every change here.
- **Black slivers** (the seat of the jeans, under straps and flaps). Where cloth cut down to few triangles folds sharply, a corner kept its old
  direction and looked into its own face, which was black from every side. `facing.py` bends such directions back; no point moves.
- **Flecks of skin on a shirt ten metres off.** The coarser cuts miss the true surface by more than the few millimetres between skin and cloth.
  `under.py` lets covered skin lie 2.2 cm deeper, less towards collar, cuff and hem. The player's own does it in the material.

In this order: `wear_human.py`, `hems.py`, `patches.py`, `facing.py`, `under.py`, `people_setup.py`; and `player_wear.py`, `player_glb.py`, `patches.py --player`,
`facing.py`, `player_setup.py`. Bodies that changed: `KERBSIDE_HUMANS=<bodies> python3 people_setup.py <project's Content>` before the editor runs it.
The new mesh comes in on the bones that are there, or every captured move would have to be imported again.
`tests/test_cloth_patches.py`, `tests/test_shirt_hems.py`, `tests/test_shirt_tucked.py`, `tests/test_cloth_facing.py`, `tests/test_skin_under.py`, `tests/test_people_bones.py`.

## Answers nobody heard (2 January, third look)

Asked about the weekend, a woman answered by a caption and no sound. Each subject of the script is recorded in two or three voices, and the choice
"Talk about ..." did not ask whose: 176 of 855 answers were silent. Now only what this person can say aloud is offered (`npc-script.mjs`
`subjectFor`), and who has no subject has "Small talk"; 4 of 863 are left, all to an insult (`tests/talk_aloud.test.mjs`). The 18 words a talk is
closed with (`leave.done`, "That's all I've got.") are recorded in no voice: captions until there is a batch for them.

## A belt of skin over the trousers (2 January, third look)

As an officer took hold of the player, a ragged strip of skin showed over the trousers. What is tucked in lay there where the skin lies, or up to 5 mm
under it: along 339 of 754 looks at the man's waist the skin was outermost. `under.py --player <ready>` lets both bodies in by 1.5 cm from the
upper thigh to just over the band, where every top with every trousers or skirt covers them. Drawn twisted by 32 degrees, front, side and back:
no skin but the hands. Order: player_wear, player_glb, patches --player, facing, **under --player**, player_setup.
