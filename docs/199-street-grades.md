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

`node tools/dev/street_grades/audit.mjs` (no browser), as it is after the review below:

```
2102 ways, 452 streets, 1282 crossings, 4326 kerb corners
left as surveyed: 118 places off their street's line, 0 pairs of streets that do not meet
the streets
  the middle, off the survey                     median 0.3  90 % under 1.3  99 % under 4.9 cm
  the crown, over the two gutters                median 11.4  90 % under 19.9  99 % under 21.2 cm
  along the kerb, off its neighbours: surveyed   median 0.8  90 % under 3.1  99 % under 10.3 cm
                                      graded     median 0.4  90 % under 1.5  99 % under 5.1 cm
  ground across the kerb's line: surveyed        median 2.3  90 % under 5.3  99 % under 16.7 cm
                                 graded          median 0.7  90 % under 2.1  99 % under 7.3 cm
  walks that fall to the street at 0.5 to 5 %: surveyed 59 %, graded 83 %
  setbacks before a near house steeper than 1 in 12: surveyed 16.3 %, graded 2.0 %
the squares: 4550 walks, 317 km
  as they were: 528 triangles, a run's squares off its own kerb: 90 % under 0.8, 99 % under 3.5 degrees
  graded:       690 triangles, 0.0 degrees
```

## Reviewed, 2026-12-31

The finished ground of the whole corridor was scanned for steps the survey does not have (7 million places). Each fault
below has a test that fails without its repair (`tests/street_grades.test.mjs`), but for the time the squares take, which was measured.

| What was wrong | Where, at worst | Now |
|---|---|---|
| A tile kept its heights in half millimetres in 16 bits: more than 33 m between its lowest and highest did not fit | Lombard, 7.4 m too low | a unit for each tile |
| A kerb without readings (another street lies there) ran on in a straight line without end | Broadway, one kerb 36 m over the other | it keeps its height to the street's middle |
| Inside a hairpin the nearest place on the street jumps from one bend to the next | crooked Lombard, 3.5 m | every pass of a street has its say; what winds tighter than its own width stays as surveyed (212 m of Lombard, else only street ends) |
| A street shaped ground that lies on another level | Guy Place over Essex Street, Broadway's terraces | each street says only what is near the surveyed ground (`far_m`) |
| A street's shape reached into levelled hard courts behind the walk | 32 of 140 courts, corners moved 0.2 to 1.9 m | a court keeps its level (`courtOff`); 6 are left, on a street's own band |
| The squares were laid anew from all walks for every group of walks | 1.2 s on the page's main thread, again and again as walks come in | 0.16 s, the same squares in the same order |
| A strip filled in under the walks was one run from its first point to its last, aslant to every kerb where it bends | city-wide | piece by piece it has the squares of the walk nearest to it |
| Three metres of a walk's line cut across a corner counted as a run of their own | Chestnut and Fillmore, a patch of squares turned by 22 degrees | they go with the walk they end |
| Two walks laid along one kerb, and walks without a kerb beside one, each counted from its own corner | Chestnut and Fillmore, double joints | one count for both |

The squares of all the city's real walks, `tools/dev/street_grades/walks.mjs`, in the playable area (2 m cells, those under houses
too, so a measure to compare by): askew to one another by more than 4 degrees 15.1 km before, 3.9 km graded; joints more than
6 cm beside one another 6.3 km before, **26.6 km graded**. The second is the price of a count for each kerb, and is not solved.

Left: steps of up to 0.6 m at the Broadway tunnel's mouth (x 0 to 215, z 130 to 195) and of 0.2 m at the north end of Van Ness.

## In the Unreal export

`node tools/unreal/export_tiles.mjs --street-grades ...`. Off unless asked for; the manifest's frame says `street_grades: true`,
so squares with it and without it are never put together (`merge_exports.py` compares the frames, `--resume` refuses).

- The exporter runs the page's own module, so road, walks, kerbs, paint, fences, doors, posts and the terrain under the
  streets all come from the page's one height (`terrainHeightAt`). Nothing in `tools/unreal` reads the height grid by itself,
  and the checkers read the finished squares.
- `pavement_squares.mjs` now lays the walks by the rule the page laid them by (`walkGrid.turn`). It took the city's directions,
  did not know the page's triangles again, and fell back to 6 m cells: broken squares at every turn.
- `recut_squares.mjs` refuses such an export: it lays the squares the city's way.
- The foundations were built from the page's drawn frames, of which an export has none: the exporter asks for them.
- House floors written down before (`house-floors.json`) are heights over the old ground. A `--ground-only` export lays out the
  floors of its own squares, and moves those of the houses over the line by what the street moved them.

`tools/dev/street_grades/ground.mjs` counts what is wrong in a finished square, one export beside another. So far there is one side
only, the ground's shapes with the grades on (the run was stopped before it wrote its tiles):

| | -6:0, Fillmore from Union to Vallejo (steep) | -6:-2, Chestnut and Fillmore (flat) |
|---|---|---|
| bare terrain over the street or its walks | 0 m2 | 0 m2 |
| the least it lies under them | 16 cm | 7 cm |
| kerb over the gutter at the corners, middle one (5 and 95 of a hundred) | 10.6 (1.4 to 13.2) cm | 11.1 (0.6 to 13.7) cm |

The export takes its time over the whole city's page, which it builds whichever squares are asked for; the grades are not what is slow.
On the streets of one square the page's own cutting makes the same 15,341 corners with them and without, a height costs 0.02
microseconds and not 0.01, and a tile of heights 0.2 ms.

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

## Before it can be on

- Both squares exported both ways, and compared: gaps, slits, layers over each other, steps, the squares' shape. No export with
  `--street-grades` has run to its end yet, so the squares cut for Unreal and the foundations in an export have been tested in
  parts only.
- "Off is byte for byte what it was" shown by an export of the branch's starting point beside one of the branch.
- The joints that do not meet (above).
- In the Unreal city it is all squares or none: a graded square does not meet an ungraded one at their line, and houses, rooms,
  doors and far copies stand on the same ground, so they are exported and imported again with it.

## Not done

- Two oddities on Columbus are there with the flag off too, and are left: a car park's asphalt showing through the walk at
  Filbert, and an unscored strip of paving along the kerb at Green.
