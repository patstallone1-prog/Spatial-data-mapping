# 209 · Driving in Unreal, and a picture that holds still from a car

## The car

`AKerbsideCar` (KerbsidePlay.cpp) drives by the page's own rules (`docs/city/car-control.mjs`, docs/57), with its numbers but where noted.

| | before | now |
|---|---|---|
| W held, 0 to 50 km/h | 3.6 s | 4.9 s, the pedal going down in 0.7 s |
| Top | 112 km/h | 71 km/h |
| W let go at 50 | rolls 93 m | rolls 146 m |
| S from 50 | 11.2 m | 14.4 m, harder the longer it is held |
| S held after the stop | backs away at once | stands 0.35 s first, then backs, 15 km/h at most |
| W and S together | crept | the brake has it |
| Hand brake from 50 | 10.6 m | the same |
| Tightest bend at 10, 30, 50 km/h | 4.1, 10.1, 28.0 m | 4.0, 12.6, 35.1 m |
| Half the wheel at 50 km/h | 28.0 m: the same as all of it | 70 m |
| A tap of 0.1 s on D at 50 km/h | 11.5 degrees | 0.4 degrees |
| One lane over at 50 km/h, straight again | 1.6 s | 2.0 s |

**What was wrong with the steering.** The wheel's angle was turned into a bend first and cut to what the tyres hold after. At 30 km/h
less than half of the wheel was the limit already, at 50 a sixth of it, so every touch of a key was a full swing. Now the whole of the wheel is the tightest
bend there is at that speed. It turns quickly at a crawl and calmly at speed, and comes back faster than it went. In a bend the tyres have less to push
with, so with W and D held the car settles near 17 km/h and gets round a corner.

**The top.** 72 km/h (45 mph) is over the 40 to 56 km/h the streets are signed for, and stops within a third of a block.

## The flicker

`kerbside.Steady` (KerbsideSteady.h) has a bit for each cause; 0 is the engine as it comes, 7 is on.

1. **The sky (1).** Clouds are worked out for one pixel in sixteen. In the engine's usual way (`r.VolumetricRenderTarget.Mode 0`) the sky
   beside anything nearer than 5 km drops what it knew from the frames before and shows that one grainy ray, as a block of 4 x 4 pixels: 8 x 8 on
   the screen at half resolution (VolumetricRenderTarget.usf, `bApplyDisoclusion`). In a city that is the edge of everything, and in a
   moving car it is a new edge each frame. Mode 2 casts as many rays and fills in every pixel, behind whatever stands there.
2. **Thin lines (2).** The smoothing (TSR) can hold a line that is hit in one frame and missed in the next. It counts that in time: at 60
   frames a second a wire flickering in 6 frames of 10 is held to 67 %, at 30 to 10 %, at 25 to 0. Counted in frames it is 67 % at any.
3. **Wires' shadows (4).** Thinner than the shadow map can hold. None now, as on the page.
4. **Wires in Nanite (content, not in the plugin).** All 99 wire models were Nanite's to draw. It may leave out what is less than a pixel
   off, and past 12 m that is a whole wire of 2.6 cm. The importer keeps them off it now; the models in a project need
   `KERBSIDE_REFRESH=overhead` (refresh_looks.py) and a new cook.
5. **To try (8).** TSR's own look for thin things by depth. It may smear leaves: off until seen.

`Kerbside.Burst <name> [frames] [seconds from now]` takes frames in a row for measuring.
