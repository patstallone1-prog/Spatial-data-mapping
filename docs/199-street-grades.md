# 199 · The shape of the streets

2026-12-30. The owner's ask, in short: streets come out flat, where a real one is curved down to its edges and away
from the middle of a crossing; one line of readings a block, smoothed, should do; every building on a level floor,
houses with stairs keeping them; the pavement's squares bent with the hill but not out of shape, parallel to the kerb,
with narrow triangles where a corner is diagonal.

**Off by default.** `?grades=1` on the page's address, or `globalThis.__kerbsideStreetGrades = true` before it runs.
Off, nothing new is fetched and the ground, the squares and the houses are what they were.

## What it does

- **The street** (`docs/street-grades.mjs`). Ways that go on into each other are one street. Three lines are read along it
  from the survey, the middle and the two kerbs, and each is smoothed. The middle stands over the line between the kerbs by
  1.2 to 3.5 % of the half width, 20 cm at most: the crown. A crossing's middle is one height for every street in it, and its
  kerb corners are read where they are, so the streets meet and fall away from it.
- **The walk** rises 2 % from the kerb to the houses, on to a wall that stands near, and is back on the surveyed ground 4 m
  behind that.
- **The kerb's height is not touched.** Road and walk are laid on one continuous ground, as before, so the kerb stands
  over the road what it stood.
- **The survey is not changed** (`TERRAIN.surveyed`). Where the ground is far off its street's line (a deck, a portal, a cut)
  it is left as surveyed and named in the report: `kerbsideStreetGrades()`.
- **The squares** (`docs/walk-turns.mjs`, `OWN_TURN`). Each straight run of walk has the frame of its own kerb, in place of the
  nearest of the city's few directions. Lengths are measured up the hill. Where two runs meet at an angle, the difference is
  a triangle.
- **The foundations** (`docs/house-foundation.mjs`, module 25e). A home's floor is already level. Along a street its wall
  stands on concrete, level on top and stepped with the hill, open at doors, garages and stairs. Inferred: nothing
  records a foundation.

## Measured, over the whole corridor

`node tools/dev/street_grades/audit.mjs` (no browser):

```
2102 ways, 452 streets, 1282 crossings, 4326 kerb corners, laid in 640 ms
left as surveyed: 118 places off their street's line, 0 pairs of streets that do not meet
the streets
  the middle, off the survey                     median 0.3  90 % under 1.3  99 % under 4.9 cm
  the crown, over the two gutters                median 12.1  90 % under 20.0  99 % under 21.2 cm
  along the kerb, off its neighbours: surveyed   median 0.8  90 % under 3.1  99 % under 10.4 cm
                                      graded     median 0.4  90 % under 1.6  99 % under 4.8 cm
  ground across the kerb's line: surveyed        median 2.3  90 % under 5.3  99 % under 17.0 cm
                                 graded          median 0.7  90 % under 2.3  99 % under 12.2 cm
  walks that fall to the street at 0.5 to 5 %: surveyed  59 %
  walks that fall to the street at 0.5 to 5 %: graded    84 %
  setbacks before a near house steeper than 1 in 12: surveyed  16.3 %
  setbacks before a near house steeper than 1 in 12: graded    1.2 %
the squares: 4550 walks, 317 km
  as they were: 528 triangles
    a run's squares off its own kerb             median 0.4  90 % under 0.8  99 % under 3.5 degrees
    a row's way off its kerb by the run's end    median 47.3  90 % under 96.2  99 % under 400.5 cm
  graded: 690 triangles
    a run's squares off its own kerb             median 0.0  90 % under 0.0  99 % under 0.0 degrees
```

## Looking at it

`tools/dev/street_grades/look.mjs` photographs and measures real corners in the real page, with it off or on;
`sheet.mjs` puts two sets side by side. `guarded.sh` ends the browser before the Mac runs short of memory.

The cuts are taken across what is drawn, not from the rule. The most a road or walk bends within a metre, before and after:

| Cut | Before | After |
|---|---|---|
| Fillmore, mid-block | 5.1 cm | 1.5 cm |
| Green, mid-block | 7.4 cm | 1.5 cm |
| Union, mid-block | 7.0 cm | 1.5 cm |
| Filbert, mid-block | 5.5 cm | 2.2 cm |
| Union and Fillmore, corner to corner | 5.0 cm | 2.7 cm |
| Green and Fillmore, corner to corner | 1.7 cm | 2.9 cm |
| Columbus, mid-block | 5.1 cm | 3.5 cm |
| Stockton, mid-block | 4.5 cm | 1.6 cm |

Kerbs along Fillmore and Green, every 2 m: median 11 to 13 cm, lower only where a drive crosses.

Two things the pictures found:

- The survey has the ground under a house at the house's height, and its 2 m cells smear that step over the setback in front.
  Where a wall stands within 3.4 m of the walk, the walk's grade now goes on to its foot (`bench_m`).
- At a corner on a hill, one street's setback runs along the other street's walk and was drawn as a grass bank on it. What a
  street has shaped is not a bank (module 16).

## Not done

- Unreal's own squares (`tools/unreal/pavement_squares.mjs`) still take the city's directions, so its export is unchanged there.
- Two oddities on Columbus are there with the flag off too, and are left: a car park's asphalt showing through the walk at
  Filbert, and an unscored strip of paving along the kerb at Green.
