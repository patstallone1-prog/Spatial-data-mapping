# Loading (Unreal): what is there before it is seen, and tests of one corner

The owner, 30 December 2026, of the download version: the 3D grass and the road paint do not load ahead, one sees them come
in, and in some places the grass does not come at all, "like on hills toward the side of Moscone playground".

## Paint: three causes

The streets' paint is drawn into the ground's own texture (`ground_setup.py`), and the ground shows it.

| Cause | Now |
|---|---|
| The texture is made in pieces of 256 pixels when the eye first falls on them, and the engine makes **2 a frame** in a game (32 in its editor, so no editor shows it). A view needs hundreds. Every square read in has its pieces drawn again, at the same 2 | 16 (`kerbside.PaintPages`, set in `KerbsideLookAhead.cpp`, so in the packed game too) |
| Paint was read in within 200 m only, though the far ground reads the same texture: streets were bare beyond | always loaded, the whole city's: 576 models, 34 MB on disk (`streaming_setup.py assign`; a finished map: `paint_kept.py`) |
| Ground takes paint only within 6 to 9 cm of the paint's own height, and the far ground is trimmed to 20 cm | 24 cm more from 120 m off, let in over 60 m (`FAR_MATCH_CM`) |

**Seen in the game**, one corner, the texture thrown away and made anew: 0.6 s later at 2 a frame both crossings are missing and
the road is blurred grey patches; at 16 everything is there. No cost to be measured: 30 and 26 frames a second at 2 and at 16, both on a
hot Mac. Memory at that corner 15.0 GB in the editor's game, as before.

`r.VT.Flush` is no test of this: the old pieces stay on show till they are drawn again. `r.VT.MaxAnisotropy` to another value throws all away.

## Grass: laid ahead of the eye

Six rings of grass stand round the eye, each laid again after the eye has gone a step (0.6 to 4 m), one ring a frame. At 31 m/s they
come due 2.5 times a frame: worked out with the old rule, up to 1.7 m of a ring were missing at 60 frames a second and 4.6 m at 30; when running at
30 frames, 0.8 m. Now the step grows with speed, a ring is laid ahead of the eye by the way it goes, the one most overdue first, and up to three
in a frame where they would be late. Worked out the same way none is ever missing, at one ring a frame or less
(`AKerbsideGrassField::Due`, test `Kerbside.World.GrassKeepsUp`). Not yet looked at from a moving car in the game.

**Seen from the moving car** (30 December, 21:25, Fort Mason's meadow). The rings keep up, and there was still an edge 28 m ahead that went along
with the car: the strands end there, and past them the ground was a dry lawn's brown (red and green alike in its picture), where the strands
are one green everywhere. The page paints ten kinds of lawn, a park its own. `ground_setup.py lawn_gain` now gives each picture the
strands' mean green (`LAWN_MEANS`, read out of the exports), and `KERBSIDE_REFRESH=lawns` puts it on the lawns already made; the far
stand-ins are made after it. The road's paint is there to the horizon at 110 km/h.

With `-AsyncLoadingThread` the same drive went at 15 to 21 frames a second with 18 of 338 frames over 100 ms, where it had been 6 to 9 with most
of them over; 551 m in 22 s, never held for loading.

## Grass missing by Moscone

Every grass square was read out of the map's own files and drawn over the parks. In the squares that are built the grass is whole, on slopes too.
What has none was never built for Unreal: `-5:-3` and `-5:-2`, the eastern two thirds of Moscone, and `-4:-3`, the side of the Fort Mason meadow that
faces it. There one sees the far city, which has no 3D grass. These squares are to be built.

## A finished map

```
python3 tools/unreal/paint_kept.py <the map's actor folder> paint.json
KERBSIDE_LEVEL=... KERBSIDE_PAINT=paint.json   UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/paint_kept.py
```

Done to City_r1223d on 30 December: 543 actors changed, none added or gone. It can be run again after an import.

## Frames of 170 ms while squares are read: the test runs, not the packed app

A drive at 80 km/h in a photo run fell to 6 to 9 frames a second, 88 frames of about 185 ms in 22 s. Recorded (`-trace=cpu,frame`), frame by frame: the
time went into opening a model's file (`ProcessLinkerLoadPackageSummary`, 512 times, middle 0.9 ms, 15 of them 100 to 200 ms) and into asking
whether a file is there (`DoesPackageExistEx`). The files lie on a USB drive, and now and then it answers late. Unreal reads them **on the game's own
thread** when the game is started from the editor with its loose files (log: "Async Loading Thread: false"); in a packed game it reads beside the game, and
from one file. It was so before the paint and the grass: the runs of the same morning have 172 to 177 ms, the afternoon before 94.

So a photo run's drive says little about the packed app's. That is measured in the app itself with `-KerbsideMemory` (docs/195).

## The hill streets at 13 frames a second: the light's map of shapes

Lumen keeps a rough map of all shapes round the eye. Its two nearest rings are begun again as long as a shape in them has only its coarsest version
(`GlobalDistanceField.usf`, `NumMips == 1`), in the hope of a finer one. By Gough and Pacific the store of shapes is full (288 MB, target 256, 5 free),
the finer one never comes, and the map was made anew without end. One thing switched off at a time, 30 December, editor's program, 1600 x 900:

| | Pacific/Gough | Gough/Union |
|---|---|---|
| as it was | 13 | 11.5 |
| without shadows, plants, people, Nanite, glass, or half the pixels | 11 to 14 | |
| the map not updated at all | 46 | |
| `r.AOGlobalDistanceField.RecacheClipmapsWithPendingStreaming=0` | 36 | 38 |

The last is the setting now. The map still follows the eye and everything that moves or arrives; it only does not wait for finer versions. Pictures before
and after show no difference in the light, but both were taken at the lowest step of `KerbsideFramePace` (step 5: 42 % of the picture's pixels, light 1), and
the map had been made with the old setting first. A run that started with the
new one (22:19) had 39, 39 and 35 frames a second at Gough/Union, Gough up and Pacific/Gough, 2 or 3 frames over 100 ms in place of 74 to 84, and right
light in the streets. It still went down from step 2 to 4 (42 ms a frame at step 2, 38 at step 3).

The figures compare like with like: the step was 5 all through, at both places. It had fallen there from 2 within half a minute BECAUSE of this fault, so
the fault also cost the fine bounced light (from step 4 on the coarse one) and more than half of the pixels wherever it stood.
"The graphics 61 to 70 ms" of the tour line was mostly waiting, not work: believe `gpu` in the lines of single frames.

### A black patch on a wall after a jump

What comes with a jump (start, a click on the map) is in the map by its coarsest shape, and with the setting above it stayed so: a wall 40 m off at the
Moscone playground stood black after 7 s and still after 60. One `r.AOGlobalDistanceFieldForceUpdateOnce 1` and it was nearly gone 6 s later, at 42 frames
a second with no measured frame over 51 ms. `KerbsideLookAhead` now does that 3, 10 and 30 s after a jump and 2 s after everything is in, not oftener.

A dark streak stayed on that wall and does not fade. It is there with the engine's own setting too, and with a store of 384 MB, and is gone with the
bounced light switched off: that house's own fault in the bounced light, not found yet. (31 December, `KerbsideSmall=120`.)

## Tests of one corner load one corner (Unreal)

The owner, 30 December 2026: fewer and larger tests, and tests that load only the part of the city they need.

`-KerbsideSmall=<metres>` after look.sh's own arguments (`KerbsideSmall.cpp`), for example `-KerbsideSmall=80`:

- squares are read only so far from where the player is (a tour's stop); rooms by the same share of their own ring; 40 m at the least;
- nothing is made ready ahead, in view or behind;
- the far stand-ins are never read, the far city is taken out: past the edge there is sky;
- people have bodies no further off than that, and fewer of them;
- a tour begins 6 s after the start, once its squares are in, not after a fixed minute.

That minute was the largest single part of a start: on 30 December everything was in 75 s after the program began, and the first
stop came at 135 s. A run of the whole city can pass `-KerbsideShotsAfter=15` for the same.

**Not for** pictures of far streets or of the bay, nor for judging loading, memory or how fast the city runs. Those keep the whole city.

Every run says once in the log `Kerbside start: all in <s> after the program began, <MB> held; small, 80 m` (or `the whole city`).

### Measured

30 December, evening, the same build: `-KerbsideSmall=120` had everything in after 51 s with 12.7 GB held, the whole city after 61 s with
13.4 GB. So a small test saves ten seconds and 0.6 GB, not more: most of a start is the program itself. What saves time is several looks in one run
and `-KerbsideShotsAfter=15` in place of the minute's wait (25 where people or cars are needed: the city's helper sends them 16 to 30 s after
its start).

**A drive needs a car.** `Kerbside.DriveFrom` takes the nearest parked one. After midnight by the game's clock there was none in the street, and the
run was no drive: set the clock with `KERBSIDE_LIVE_AHEAD_MIN` (72 minutes are a day).
