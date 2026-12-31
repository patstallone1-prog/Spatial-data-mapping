# Road paint and grass there before they are seen (Unreal)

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
