# 156. The light through the day and the night

The owner, 2026-12-22: keep the day-and-night cycle, two thirds light and one third dark, but give
the daylight four parts of its own (morning 20 %, late morning 20 %, afternoon 25 %, evening 35 %),
longer warm light, shadows that lengthen to sunset, a night with moonlight and really dark corners,
and less flat fill; without moving the sun from where it is or making the city darker than it is.

## The clock is as it was

A game day is **72 real minutes**, 48 of light and 24 of dark (the owner's decision of 2026-11-14,
`docs/city/rules.json`). The request speaks of a rotation of about four hours. The day was left at
72 minutes: wages, rent, shop hours and the server's books all go by it. It is one setting
(`clock.day_minutes`, `clock.night_minutes`) if four hours is wanted.

## The daylight's four parts

`docs/day-look.mjs` is a curve from sunrise (0) to sunset (1): the sun's strength and colour, the
sky's fill and its colour, the haze's colour and the exposure. The sun's **place** is never asked or
changed; the shares say what its light is like by how much of the day has gone.

| Part | Share | Real minutes | Sunlight | Character |
|---|---|---|---|---|
| Morning | 20 % | 9.6 | 3,300 to 5,200 K | gold and soft, blue shade |
| Late morning | 20 % | 9.6 | 5,200 to 5,800 K | clear and crisp |
| Afternoon | 25 % | 12 | 5,800 to 5,100 K | the strongest, warming |
| Evening | 35 % | 16.8 | 5,100 to 2,700 K | warm from early on, golden, then red |

The difference between a warm sun and a cool sky is the contrast. No grade is laid over the picture
afterwards, so brick stays brick and glass keeps its shine.

## Night

The moon's light is stronger than it was, and cooler; the fill from everywhere is lower. What is lit
stands out of it: windows, street lamps, shops. An unlit yard is dark but can be made out.

## Shade

* The fine shadows near you (`docs/fine-shadows.mjs`) now last until the sun is 2 degrees up, not 5,
  so evening shadows go on lengthening to the end.
* Under balconies, awnings, eaves and trees, and at the foot of a wall, the sky's fill is cut by how
  much of the sky is hidden there (`kbUnder`, `kbFoot` in module 02), read from the stand-in map the
  page has already: no new pass, no new light.
* The haze takes the sun's colour looking toward it and the sky's looking away.

The number of lights never changes while the city runs: that remakes every shader and stops the
frame (docs/157).

## Unreal

`KerbsideDaylight` has the same curve and the same clock, so both cities are at the same hour in
the same light; `tests/test_unreal_even_frames.py` holds its numbers to the page's.
`KerbsideCelestialSky` puts them on the engine's own sun, moon, sky, atmosphere, exposure limits and
contact shadows. `Kerbside.Hour 18.5` in the console holds an hour; `-KerbsideClock=live` goes by
San Francisco's own time instead.

Two faults found on 2026-12-23, both from pictures that looked wrong beside the clock:

* **The sky stood still.** It asked Unreal's language data for San Francisco's time. In the game that
  gave nothing back, and the sky stayed at the hour the map was saved at: 1 in the morning looked
  like 9. The hour is worked out by `FKerbsideGameClock::PacificHours` now, and once an hour the log
  says which hour was asked for, which the sky has and where its sun is (`Kerbside sky:`).
* **There was no sun.** The clouds' shadow on the ground was at full strength in every weather, and
  under a partly cloudy sky it covered the whole district. It goes by how much of the sky is covered
  (`CloudShade`): a hint of it up to half, all of it when overcast. The moon's the same.
  **Corrected 2026-12-23:** that was set on `CloudShadowStrength`, which is not the one the ground
  reads (`CloudShadowOnSurfaceStrength`), so the city still had no sun. Both are set now, and under
  half cover the clouds cast none. Seen by turning things off one at a time in one run: a line
  `!console command` in a tour file is put to the console on the way to the next stop.
