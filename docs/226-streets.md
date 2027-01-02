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
| crossings of a street | 1,671 | 950 |
| without stripes | 1,011 | 12 |
| of those, more than 1 m in from the curb | not measured | 4 |
| stood still over 75 s | 81 | 1 |
| reached the end of their walk | 391 | 335 |
| people seen on foot | 2,396 | 1,938 |

The four: a service lane 3 m wide at (-721, 554), twice, and 3.5 to 3.9 m of street at (-1474, -352), twice. Who steps aside for
another is no longer carried off the sidewalk where the curb comes in (`walk-rails.mjs`).

Ways over a median or a corner lead by its "islands"; the file names them by crossing and end. And two people who
"stood still" were on a walk of no length, between two doors at one corner, spread over minutes: it is walked now at their own pace.

## No crowd on one piece of sidewalk

Chestnut Street on a Sunday at noon had 25 people on the fullest 50 m of sidewalk, and up to 20 within 5 m of each other.
It was so before the crossings' rule as well: many days lead to the same restaurants. Now:

- everybody has their own taste in ways (`WALK.taste`): up to 35 % longer, or up to 120 m, is as good to them, so both sides and other crossings are used;
- a piece of 50 m holds 12 (`server/live/crowd.mjs`). A walk that would begin into a full one is not shown. Nobody already seen is taken away.

| Chestnut, Sunday 11:48, 130 m round | before | now |
|---|---|---|
| people outdoors | 215 | 146 |
| waiting to cross | 27 | 10 |
| on the fullest 50 m, mean (most) | 25 (32) | 14 (20) |
| most within 5 m of each other, middle (worst) | 14 (20) | 9 (12) |

## Nobody in a wall, nobody sitting on air

A door in a court behind the house is gone to through the house: in at the front, and not seen in the rooms (`outside`). In the
test of the new parts 3 of 3,000 sightings on foot are in a wall, 38 of 3,800 before.

The people sitting in the air by Marina Boulevard belonged to the event on Marina Green, whose circle reached over the curb. It is
on the grass now, and in Unreal nobody sits down there, for no seat is drawn (`lawnSeats`). On the page they still sit on the lawn.

## The map's mends

`tools/unreal/mend_streets.py` does all of it in one start of the editor, by two plans made from the
models in the map itself, read out of their own files (`map_pieces.py`):

- **Openings** (`street_mends.py`). A tree's opening is a thin sheet over the sidewalk, which runs on under it;
  on the page depth offsets tell them apart, Unreal has none. Of 2,824 the sidewalk came through 661; in the middle
  case they were a millimetre or two apart. 2,320 go up until 8 mm lie between, with their earth, grate and pebbles.
  The gap alone was not enough: in the picture a wedge of the sidewalk still lay over the sheet. So the sidewalk is cut away under
  2,797 openings, 3 cm within their edge (`outline`, `KerbsideMends.CutWithin`); 27 of an odd shape stay as they are. One stands on the
  sheet there: the step stops if a sheet is not solid.
- **Poles** (`street_mends.py`). Of 3,776 poles 49 reached over the street. 44 go to the nearest place behind a curb, with
  what hangs on them and the ends of their wires; five with no sidewalk near (three posts, two trolley poles without a wire) are taken out. The lenses and lamps' lights go along; the collision is the model's own triangles and so goes too.
- **Shelters.** One of the four that reach over a curb stands in the roadway, (-1309, 594): it goes 1.05 m in. Two stand on boarding platforms and one on the sidewalk, and stay.
- **Leaves** (`leaves_plan.py`, `leaves_model.py`). Twelve small drifts of scanned leaves (ambientCG, CC0), four kinds by the
  tree, laid 30,800 times under 5,592 trees and along the gutters; drawn to 55 m, no shadow, no collision. None under
  palms and conifers, in houses, on stripes or in the middle of a street.

- **Trees in houses** (`crowns_in_walls.py`). Of 5,608 trees the crowns of 815 reached more than 40 cm into a building, measured with every
  leaf of each tree's own model and the buildings as exported, bays with them. The first of these that is enough: turned (457), smaller, not under
  three quarters (164), moved up to 30 cm from the wall (69), a slim form of its own kind (114). 11 are done as well as that goes and still reach 0.4 to
  0.8 m in, one of them 3.35 m, at (-21, -931): a tree in a courtyard, over which the export draws a roof. No trunk stands in a building. None is taken away. The far copies hold the same trees and change with them.

Changed in the map: the files of the models `tree_pit*`, `pebbles*`, `furniture_tree_grate*`, `walk*` (not what is laid under it) and some `furniture_*`; the
pads' looks; the living city's actor (signal lenses on moved poles); 144 new actors "Kerbside leaves x,z". The far
copies need no building: a centimetre and a pole's half metre are not seen from there.

### The order, once more, in another project

After everything that brings in sidewalks, tree openings, street furniture, ground or stripes; before the far copies and the packing. Rooms and
homes may come before or after.

1. If sidewalks, openings, furniture or ground came in anew since 2 January 2027: copy the map's models out and plan again,
   `street_mends.py <Tiles/City_r1223d> --out street-mends.json.gz` and `leaves_plan.py`; if stripes or sidewalks did, also
   `stripes_as_drawn.py` and `block_walks.py` (the helper's files); if trees or houses did, `crowns_in_walls.py`.
2. Build the plugin: it must hold `KerbsideLeaves.cpp` with `CutWithin` and `RestandTrees`.
3. One start of the editor without a window, `mend_streets.py`, with `KERBSIDE_LEVEL`, `KERBSIDE_MENDS`, `KERBSIDE_LEAVES`, `KERBSIDE_CROWNS` and `KERBSIDE_BACKUP`
   (an empty folder for the files as they were). It does, in this order: look (stops here, with nothing changed, if the map is not as
   planned), move (openings up, poles and shelters in, their lenses and lights), cut, pads, crowns, leaves, save.
4. Each mended model carries a tag, so a second run does not move or cut it twice.
