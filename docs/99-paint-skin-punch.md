# 99. Paint round the islands, the crowd's skin, the walker's glow and walls, and blows that land (2026-12-04)

The owner's list, 12-04:

1. The other issues in the handoff and in docs/98.
2. Street paint and lanes drawn to go with the kerb islands as naturally as possible.
3. The crowd faded pale again, with too little range.
4. The walker sticking and walking half into walls, and a bluish glow on the walker that should
   go.
5. Blows: the arm goes out, then the person reacts, but the impact is never seen. They asked for
   correct collisions, both a fist on a person and a fist on a car's window.

For each one, this note gives what was wrong, why, and what was done. Measurements are at the
end.

## 1. Paint round the islands (module 15, `kbPaintAroundIslands`, `kbCentreHatch`)

**What was wrong.** Every lane line and centre line ran straight on under the islands, and only
the median-edge line was ever cut. The 2025 aerials at Fillmore and Chestnut, and the MUTCD's
approach markings for an obstruction (3B.10), show a different pattern:
- The lines are led off on a taper, ten along for one across.
- They run past the island a hand's breadth off its kerb.
- They come back on the same taper.
- The double yellow parts round a median's nose, one line down each side, with yellow bars across
  the widening gap ahead of the nose.

**What was done.** Every centre line and lane line is now densified to 0.5 m and led round the
islands it meets (`kbPaintAroundIslands`):
- It moves away from the island's middle by as little as clears it by 0.3 m.
- It is tapered in and out at 10:1, over 4 m at least.
- A line that would have to move more than its kind allows stops 1 m short of the nose and
  starts again past the tail:
  - centre lines may move 2.6 m;
  - lane lines and edge lines may move 1.2 m.
- A moved point is kept only where it is still on the carriageway and off the island.

The two lines of a double yellow come from one densified run, point for point. That lets
`kbCentreHatch` lay the bars between them where they part. Turn arrows are not laid within 1.6 m
of an island.

The islands it reads are `SURVEYED_ISLANDS`. These are every shape the one builder lays
(docs/98), not only the survey's.

Some paint does not go round an island at all but stops at its kerb. A City probe of every paint
triangle against every island found 2,898 still on the islands. All of it came from two sources:
- **Module 16's lines across the roadway filled to the kerbs.** These ran down Marina
  Boulevard's lit median (islands over the lane model, docs/98). They are now cut by
  `kbSegmentsOffIslands`.
- **A bike lane's edge over a median's nose.** Bike lanes are now cut by `kbOffIslands`:
  - the green where the lane's middle is on an island;
  - each edge line on its own, so a lane beside an island keeps its line.

  This covers both places bike lanes are drawn (modules 06 and 15).

## 2. The crowd's skin (`docs/city/npc-figures.mjs`, `docs/city/wardrobe.mjs`)

Three causes, all held by `tests/crowd_skin.test.mjs`:
- Each skin photograph was divided by the young one's average, so every older person came out
  paler and greyer.
- Both averages were taken over the whole sheet, mostly its beige fill, not over where the body
  takes its colour.
- The light tones sat on the ACES tone mapper's shoulder. There, white and East Asian skin washed
  out to the same flat yellow.

The fixes:
- Each photograph is now taken about its own average, measured at the body's skin UVs.
- No tone is drawn lighter than `SKIN_LIGHTEST`.
- The white and East Asian anchors are apart, pink against olive.
- A light skin's lightness has a real spread.

## 3. The walker's glow and walls

**The glow.** The bluish glow was the night rim, a light added to the walker after dark so it
could be picked out. It has been taken out of the page modules (02, 27, 30), `view.mjs` and
`environment-runtime.mjs`. The magic camera's pale-blue outline (`0x6fb8d8`) is a different thing.
It shows only when a building stands between the camera and the walker, and it was kept.

**Half into walls.** The cause was the City's own shove to keep the walker clear (`keepClear`),
which moved the avatar with no wall check. Three other places moved the body without the walls:
- getting off a bus;
- leaving a taxi;
- getting off a bike.

All four now go through `moveWalker`.

**Stuck.** A walker already inside a footprint is now let walk out of it:
- module 23 `walkerFootprintInside`;
- `walkerFootprintBlocked` with a from-point.

Before this, every step was refused.

## 4. Blows that land

### 4.1 A fist on a person: why the impact was not seen

Seven causes were found, measured in the headless City.

1. **The hand followed was the hidden figure's.** The Soldier is kept hidden as `soldier-figure`
   under the MakeHuman body, and `getObjectByName` found its bones first. The fist being tested
   was one nobody could see. Now `climb-pose.mjs activeFigure` gives the shown figure, and every
   bone lookup goes through it: the punch, the climb, the jaw, the portrait and the magic camera.
2. **The punch was timed by the base clip.** Kimodo's takes of a punch land at 0.43–0.93 s. The
   original clip lands at 0.21 s. The window for watching the fist was the original's. Now each
   take's own reach (`moveReach`) sets the window, and the act lasts as long as the take does.
3. **The wall's clock against the clip's.** The mixer steps at most 0.1 s a frame (module 26
   `stepAvatar`), so on slow frames the clip ran behind the wall. A take of a slower tempo did
   the same. Three things were timed by the wall:
   - when the move ended;
   - when the fist was looked for;
   - when the punch was given up.

   All three fell before the fist was out. Now:
   - a move played once ends when its clip reaches its end (module 22 `walkerMoveEndsAt`);
   - the punch is watched on the take's own clock (`moveClock`);
   - the act is kept while an undecided punch's take still plays.

   See `tests/walker_move_clock.test.mjs`.
4. **The punch came across the body.** Kimodo measured each take's reach straight ahead of the
   hips (`ahead_m`), but a boxer's fist comes in at an angle. `PunchJab~5` lands 0.92 m out and
   only 0.70 m ahead. The body faced square at the target, so the fist went past it. Now the take
   is played once on a bare copy of the figure's bones, off the scene (module 22
   `walkerTakeAim`), to find where its fist lands: the angle and the distance from the body.
   Then:
   - the walker turns by that angle (`faceFist`, eased over 0.12 s);
   - the step in stands off by that distance (`aimTake`).
5. **The lean into a short punch was undone.** The step in set the body back on its own line
   every frame. Now the step carries what the lunge has leant (`pose.punch.lean`).
6. **The person's reaction waited for the server.** The stagger or fall is now set the moment
   the fist meets the body, before the reply. A stagger the reply turns into a fall becomes a
   fall from where the stagger had carried them.
7. **The crowd's hit takes started late.**
   - Eight of Kimodo's nine takes of a blow stand still for 0.1–0.3 s before the head moves.
   - They peak at 0.4–0.9 s.
   - `HitChest~1` hardly moves at all: 8° in a second.

   Now each take is baked with where the head first turns 6°, and it is started there, less
   0.04 s. A take that turns the head less than 12° is not played where another take is. The
   blend into a blow is also 0.05 s, not the usual fade (`HIT_FADE_S`).

   The stumble back also played UAL's `Hit_Knockback` one time in four. That clip throws the
   body to the floor: its hips go from 0.9 m to 0.04 m in 0.2 s. So a person who only stumbled
   was drawn lying flat and then stood straight up. The stumble now plays only Kimodo's
   `Knockback` takes, which stay on their feet (`BASE_NOT_THE_MOVE`). See
   `tests/crowd_hits.test.mjs`.

8. **Hit back before they moved.** When the city answered "hit back", the walker was at once:
   - knocked 1.5 m back;
   - given a Block or Stumble;
   - told the health it cost.

   That happened the moment the walker's own punch landed. The other person only squared up and
   never swung, because the crowd had no punch to play.

   Now the person who hits back:
   - follows the walker;
   - comes out of their stumble first;
   - closes to 0.78 m;
   - throws the captured cross (`PunchCross`, now baked for the crowd).

   The knock-back, the red at the edge of the view and the notice come when its fist gets there
   (at 0.29 s, its reach time). If the walker is out of reach by then, the swing misses.

   The city keeps the blow back as owed (`world.mjs` `p.counter`) and settles it when the page
   reports it (`cmd_hit_back`):
   - It used to take the health the moment the walker's punch landed.
   - A miss is taken only 1.6 m or more from where the person stood.
   - A blow back never reported lands when it falls due, after 6 s (`step`).
   - The thrown-item path and the no-one-to-throw-it path settle it at once.

### 4.2 A fist on a car (`docs/city/car-strike.mjs`)

A car was not something X could be aimed at. Now a car standing within reach is a target
(`carInReach`), and the punch is stepped in at it like a person:
- The fist is followed to the car's surface (`carGap`). The side glass is set 0.07 m in from the
  body above the waist line, and the cabin runs from the A pillar to the C pillar.
- The blow lands where the fist meets it.
- What it does there comes from the material engine's strike, on the catalogue's own car parts
  (`carBlow`):
  - tempered glass breaks all at once into dice;
  - 0.8 mm steel holds against a fist.
- Blows on one pane add up.
- The city keeps the record (`world.mjs strike_vehicle`):
  - the broken pane on the car's record;
  - the hand cut by glass, or bruised by steel;
  - vandalism booked, with the alarm of a parked car.

See `tests/car_strike.test.mjs`.

The walker's punch is about 19 J. Tempered side glass needs about 30 J from a fist, so a bare
fist bounces off a window. A crowbar breaks one.

## Measured (headless City)

| | Before | After |
|---|---|---|
| Punches at a person that met the body (probe, standing 0.6–0.95 m off) | 1 of 3 | 4 of 4 (fist within 0.01–0.2 m of the middle; stagger the same frame) |
| Hit back | knocked back at once, before they moved | "squares up", then "hits you back: -7 health" when their cross lands |
| Car punch | not possible | lands where the fist meets it: the glass of a saloon ("it holds (19 J, 1.8 kN)"), the door of a van, whose glass is above a fist |
| Paint triangles on an island (every one checked against every island) | 2,898 on 5 islands | 0 |
| Paint led round or cut at islands | 0 m | 9 m led round, 299 m cut |
| Crowd stumble drawn lying flat | 1 in 4 | 0 |
| Blow takes standing still before the head moves | 8 of 9, 0.1–0.3 s | started at the head's first move |
