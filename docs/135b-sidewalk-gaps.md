# 135b. Sidewalk gaps: squares, chunks and whole frontages

The owner walked from Chestnut & Fillmore toward Cervantes and found a square of sidewalk
missing, a chunk missing, and a whole block frontage with no sidewalk at all (asphalt up to the
houses, with small jagged bits of paving against the walls). Each of these was one example of a
cause that repeats across the map. This note covers the causes, how they were measured across the
whole City area, and what is still open.

## How it is measured

`tools/dev/sidewalk_audit/audit.js` runs in a loaded City page (after `kb_page --mode city`).
`report.py` prints the result and `plot.py` draws pictures of chosen places.

- **Where sidewalk should be.** For every street carriageway segment (skipping driveways, parking
  aisles, junction pieces and tunnels), the audit marks 0.5 m cells on both sides, from 0.5 m past
  the kerb out to 3 m. Each band stops at the first building, road, junction box, road fill,
  built island or stale island. A station counts as a median, not a frontage, if its band ends on
  road, island or fill, or if another carriageway lies within 8 m before any building.
- **What is drawn there.** Every flat triangle in the guest scene is rasterised onto the same
  0.5 m grid. Each surface goes into a family: walk (walk, kerb, inferred paving, plaza, median,
  tactile, tree pit, ramps), low (underlays, except `road_edge*`, which is road), road, other
  (yards, parks, grass, lots) or bare terrain. A walk cell only counts if it sits at least 1 cm
  above any road or other surface. Inferred paving 7 mm above `road_edge_underlay` looks like
  asphalt on screen.
- **Holes.** Missing cells are joined 8-way into holes and sorted by size:
  - speck: under 0.75 m²
  - square: under 6 m² and under 4 m long
  - chunk: under 15 m long
  - run: 15 m or longer

  For each hole the audit records why: which surfaces cover it, whether a walk is laid there but
  buried, whether OpenStreetMap left the side undrawn, whether kerbside fill covers it, whether
  `settleStreetShapes` cut there (`STREET_SHAPE_CUTS`), and the pavement lay log
  (`kerbsideLayLog`).
- **Before and after on one build.** `?sidewalk1216=off` puts back every part of this change.
  `?sidewalk1216=sides,scraps,driveways,backstop` puts back only the parts named.

The numbers below come from one load each, with `--settle 5`.

## The causes

### 1. Whole frontages: a side handed over to a footway that was never drawn

`walkSidesToDraw` (module 09) skipped a street side when OpenStreetMap tagged the street's
sidewalks as mapped separately (`sidewalk=separate`, `sidewalk:left=no` and similar) and at least
half of the six samples along that side had any mapped footway within 11 m. The far side's
footway, across a narrow street, counted for the near side. The separately mapped sidewalk itself
is not drawn either: when it runs along the street's own walk, module 15 defers it to the street
(`mappedSidewalkIsStreetWalk`). Each one deferred to the other, so nothing was laid. The kerbside
fill (module 16b) then laid `road_edge_underlay` asphalt from the kerb to the buildings. Where it
met the walk fill near a walk's end, it left the jagged pieces of paving against the walls.

This is what the owner saw on Fillmore's east side, north of Cervantes. At (-1481, -572) the
column read: `road_edge_underlay` at 6.750 m, inferred paving at 6.757 m, no walk, and
`pavementSurfaceAt` empty. Before the change, the audit found 57 runs of 15 m or more (7,472 m²)
and almost all of them had this cause: Marina Blvd, North Point, Beach, Cervantes, Fillmore.

**Fix.** A tagged side is now laid like any other side, with one exception: it is skipped if it
faces the other half of its own divided street across a median. That check is `sideFacesRoadway`,
which probes outward from the middle 70% of the side, stops at buildings, and asks
`carriagewayAlongAt` whether a parallel carriageway is there. It is needed because laying the
median sides of divided streets that aren't mapped as twins put walk on islands. A cross street
does not count (the first version that took any carriageway lost Cervantes Blvd's south-west
frontage). Sides decided this way are marked `round` in `frontageSides` and in the hooks.

### 2. Chunks and squares cut out with a scrap or island piece

`settleStreetShapes` (module 18) joins everything walkable on a 0.5 m grid into pieces. It then
removes scraps, which are pieces mostly on the roadway, and cuts "clipped" pieces to their island.
A scrap that touched the block's sidewalk, such as a crossing landing or a strip of underlay, took
part of the sidewalk with it. Chestnut & Fillmore's south-east corner (-1467, -348) lost 10 m²
this way.

**Fix.** A scrap now gives up only the triangles that lie on the roadway, as decided by
`shapeRoadwayAt`: inside a carriageway, a junction box, road fill, a stale island, or between
carriageway edges on two opposite sides within 8 m. Anything off the roadway is the block's
sidewalk and stays (`offRoadKept`). Island pieces are trimmed at their kerb as before. Applying
the roadway test to islands too was tried and dropped: it left the footway-width rim past island
kerbs, and the island audit rose by about 50 m² at Bay & Laguna (-1250, -812).

### 3. Driveway mouths: a gap in the sidewalk as wide as the driveway

`kerbsideBlockedAt` and `walkFitsAt` (module 09) refused a station whenever any carriageway was
there, including a driveway, a parking aisle or a lot entrance running under the sidewalk. Each
driveway mouth became a 2 to 8 m gap. The kerbside fill then laid asphalt in it, so the sidewalk
looked cut through at every garage. `pavementRunsOutsideCarriageway` already asked only about
street carriageways (`insideStreetCarriageway`). Pavement laying now does the same, through
`kerbsideRoad()`.

### 4. Squares at crossing ends: the crossing backstop sat on top of the ramp

`addCrossingAsphaltBackstop` laid its asphalt bed at road-top height, 0.55 m past each crossing
end, so it covered the foot of the ramp and the walk there. In the old run this was the most
common key among squares (`road:crossing-backstop`). The bed is now 2 cm below road top
(`CROSSING_BACKSTOP_DROP_M`). It still fills gaps under the crossing, but no longer covers the
walk.

## Results (whole City area, Marina guest)

|                       | before (`sidewalk1216=off`) | after       |
|-----------------------|-----------------------------|-------------|
| expected sidewalk     | 99,966 m²                   | 100,173 m²  |
| missing, not specks   | **8,793.8 m²**              | **502.6 m²**|
| runs ≥ 15 m           | 57 / 7,472.0 m²             | 3 / 205.3 m²|
| chunks                | 84 / 895.3 m²               | 24 / 194.5 m²|
| squares               | 334 / 426.5 m²              | 80 / 102.8 m²|
| specks                | 625 / 202.5 m²              | 418 / 130.8 m²|
| City load to ready    | 137 s                       | 139-140 s   |

The audit takes about 7.6 s to run. The added page work is per side and per station only: no
whole-scene pass, and nothing per triangle except the existing cut in module 18.

Only cause 1 (sides) is reverted with `?sidewalk1216=sides`, and the other three stay on: runs
57 / 7,472 m², chunks 67 / 835 m², squares 138 / 179 m². So nearly all the runs and chunks came
from cause 1, and most of the squares came from causes 2 to 4.

### Island audit (tools/dev/island_audit, near 20 m)

|                        | before        | after         |
|------------------------|---------------|---------------|
| pavement_on_road_seen  | 402 / 176.2 m²| 527 / 179.1 m²|
| pavement_on_road_low   | 305 / 84.0 m² | 174 / 42.4 m² |
| pavement_stale         | 76 / 73.4 m²  | 62 / 67.5 m²  |
| islands_not_drawn      | 4             | 4             |
| plates_misfacing       | 1             | 1             |
| furniture_on_road      | 4             | 4             |

The "seen" area is up by 2.9 m², and its cell count went from 402 to 527. Those added cells are
walk: frontage that is now laid reaches into existing junction corners. Most are at Bay & Laguna
(-1250, -812 and -1255, -810), plus some at (-1962, -866). These were already the worst places
in the island audit, and the same corner-into-junction class shows at (-1235, -795) before and
after. The low and stale counts improved.

## Pictures

Scratch only, not committed (`/private/tmp/claude-501/s/955837241171/scratchpad/sidewalk/`). Each shows before on the left and after on the right:

- `ba_cerv_top.jpg`: Fillmore & Cervantes from above, the owner's whole missing block. Before:
  Fillmore's east side and Cervantes' south-west side are asphalt up to the houses. After: both
  have sidewalk.
- `ba_cerv_street.jpg`: at street level on Fillmore's east side, looking toward Cervantes.
- `ba_chestnut_top.jpg` and `ba_plot1.png`: Chestnut & Fillmore, where the walker starts.
  Before, the red cells in the audit plot are missing sidewalk along the south frontage. After,
  there is a continuous walk.
- `ba_northpoint_top.jpg` and `ba_plot2.png`: Fillmore & North Point, a 356 m² run before.
- `ba_avila_top.jpg`, `ba_webster_top.jpg`: two other places.

## Tests

- `tests/sidewalk_gaps.test.mjs`:
  - `walkSidesToDraw` marks round sides, keeps the old rule under the switch, and still leaves
    out the twin and service sides of divided streets.
  - `shapeRoadwayAt` covers road, just past the kerb, pavement, between twins, box, fill and
    stale.
  - `sideFacesRoadway` and `carriagewayAlongAt` treat the other half of a divided street as the
    divide, and a cross street not.
  - Source checks for the hooks, the lay log and the cut record.
- `tests/test_corridor_geometry_rules.py::test_a_driveway_mouth_does_not_break_the_pavement`
  lays a pavement past a driveway and expects it to run across.

## Still open

- **Three short runs, about 205 m² in all:**
  - Avila (-1865, -590): a yard strip between kerb and walk.
  - Beach (-2135, -650) and Jefferson (-2144, -755): the lay log shows pavement laid on these
    sides, but `road_edge_underlay` covers the band along a park edge. Not traced further.
- **Corner ends:** walks trimmed for the corner don't reach the cross street's walk (Baker
  -2328, -185; Webster -1403, -910). These leave `road_edge_underlay` squares.
- **Laguna park side** (-1056, -721 and around it): park cover over the expected band. Probably
  correct, since the park comes to the kerb.
- **Bay & Laguna:** junction corners reaching into the road, as above. This is the island
  worker's class.
- **Not in scope, noted:** parked cars across the walk at Cervantes' corner; the corner slab arc
  at (-1515, -588) reaching into the road; the mid-street bus stop at Fillmore & Cervantes.
