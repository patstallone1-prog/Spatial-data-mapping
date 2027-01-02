# Streets: crossings, poles, tree openings, leaves (2 January 2027)

The owner's play test of 1.4.0: people crossed in the middle of the road, some poles stood in the street,
sidewalk squares showed through at the trees, and no leaves lay anywhere.

## Nobody crosses without stripes

`server/live/stripes.json.gz` holds the crossings' paint as it is in Unreal: read from the squares' own
files (`tools/unreal/stripes_as_drawn.py`), a grid of 0.25 m, with the color of the paint. Nearly all
stripes are white (18,600 m²), those by schools yellow (210 m²); either counts. The bumpy pads at the corners
are another surface and another yellow, named apart in the file (`colors.pads`), and never in the grid. In
the game their yellow is now a deeper one (`ground_setup.PAD_GAIN`); before, the two looked nearly the same.

Why they crossed bare road: 74 crossings of the plan have no paint in the game, and the ways through a junction went
straight from corner to corner.

`server/live/block-walks.json.gz` (`tools/unreal/block_walks.py`) holds a line along every sidewalk and the
painted crossings that tie them (437; a planned one without paint is no tie). `block-walks.mjs` looks at every
way on foot as it is planned, however far ahead: more than 2.5 m of street with no stripes within 0.9 m, and the
way is made anew along the sidewalks and over painted crossings. Where none leads there, they do not go.

Not counted as a street: the mouth of a driveway, a car park's lane, an alley. Not held to it: who flees, fights or
is arrested (their steps are the fight's, not a way), and ground outside the 41 squares, which nobody has painted.

Everybody at the crossings made two old faults plain. A car that stands over a crossing is walked round after
20 s (5 s at a driveway), where the two used to wait for each other. And who is late on a longer way finishes it
in place of vanishing when their day has them indoors (`stillWalking`, at most 8 minutes of the city's time).

`node tools/unreal/crossings_count.mjs --hours 8,12.5,17.5` counts it.
Four places, three hours of the day, five real minutes each (an hour is two to three):

| | before | after |
|---|---|---|
| crossings of a street | 1,671 | 1,090 |
| without stripes | 1,011 | 14 |
| of those, more than 1 m in from the curb | not measured | 3 |
| stood still over 75 s | 81 | 2 |
| reached the end of their walk | 391 | 449 |
| people seen on foot | 2,396 | 2,191 |

The three: a service lane 3 m wide at (-721, 554), twice, and 3.3 m of street at (-1473, -352). Who steps aside for
another is no longer carried off the sidewalk where the curb comes in (`walk-rails.mjs`).

## The map's mends

`tools/unreal/mend_streets.py` does all of it in one start of the editor, by two plans made from the
models in the map itself, read out of their own files (`map_pieces.py`):

- **Openings** (`street_mends.py`). A tree's opening is a thin sheet over the sidewalk, which runs on under it;
  on the page depth offsets tell them apart, Unreal has none. Of 2,824 the sidewalk came through 661; in the middle
  case they were a millimetre or two apart. 2,320 go up until 8 mm lie between, with their earth, grate and pebbles.
- **Poles** (`street_mends.py`). Of 3,776 poles 50 reached over the street. 45 go to the nearest place behind a curb, with
  what hangs on them and the ends of their wires; five with no sidewalk near (three posts, two trolley poles without a wire) are taken out.
- **Leaves** (`leaves_plan.py`, `leaves_model.py`). Twelve small drifts of scanned leaves (ambientCG, CC0), four kinds by the
  tree, laid 30,800 times under 5,592 trees and along the gutters; drawn to 55 m, no shadow, no collision. None under
  palms and conifers, in houses, on stripes or in the middle of a street.

Changed in the map: the files of the models `tree_pit*`, `pebbles*`, `furniture_tree_grate*` and some `furniture_*`; the
pads' looks; the living city's actor (signal lenses on moved poles); 144 new actors "Kerbside leaves x,z". The far
copies need no building: a centimetre and a pole's half metre are not seen from there.
