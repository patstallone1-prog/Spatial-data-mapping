# 136b. Sidewalk corners: the last missing chunks, and the jagged pieces

The owner asked for a final check for missing chunks of sidewalk, especially at corners. This
round adds a corner breakdown to the sidewalk audit, finds three general causes, and fixes them.
A fourth fix was tried, measured worse, and reverted (see "Tried and dropped").

## How it is measured

The audit is `tools/dev/sidewalk_audit` (audit.js, report.py, plot.py), as in 135b, with these
additions:

- **Corners.** `kerbsideSidewalkHooks().corners` (module 16, `sidewalkHookCorners`) lists every
  wedge between two neighbouring legs of a junction that turn 20 to 160 degrees. Each corner is
  placed where the two kerb lines meet. Each also records whether a square piece was decided for
  it and whether a piece or closing was laid. The City area has 192 corners.
- **Corner holes vs mid-block holes.** A hole counts as a corner hole when most of its cells are
  within 12 m of a corner. Everything else is mid-block.
- **Jagged corners.** These are counted within 10 m of a corner:
  - `walk_on_road`: walk shown at least 0.5 m inside a *street* carriageway, or in a junction's
    box or the road fill, and not on an island. Driveways and aisles run under the walk, so they
    don't count. Bulb-outs are counted separately because they are meant.
  - `stray`: a piece of walk under 3 m² that touches no other walk.
  - `sliver`: a thin isolated piece of walk.
- `missing_by_top`: what shows in the holes, by surface.
- `cornerPlots`: the worst corners from above. Magenta marks walk on the roadway.
- The switch `globalThis.__kerbsideCorners1217 = false` (set with kb_page `--init`) puts every
  part of this round back. Setting it to `"fill"`, `"pieces"` or `"setbacks"` puts back only that
  part. So "before" and "after" are measured on the same build.

## The causes

### 1. The kerbside fill split the gap half way, on a half-metre grid (module 16b)

`layKerbsideFill` fills each half-metre cell beyond a kerb line that nothing covers. Each cell
took whichever was nearer: a laid walk or the carriageway. Where a walk stopped short of its kerb
(a walk laid back to a mapped footway, a corner trimmed short of the cross street), the
walk/asphalt line ran half way across the gap and stepped on the axis grid. This made the teeth
of asphalt and concrete seen at Webster (-1403, -910), Baker (-2328, -185) and Bay & Laguna. The
Marina's street grid sits at -9.5 degrees, so every such edge stepped.

**Fix.** Every fill cell is already beyond a kerb line. Such a cell is now the pavement's
wherever a walk is laid within the band (3 m). It is the road's only on the roadway (a junction's
box, the road fill's asphalt, or a stale island) or where no walk is near. The rule is
`kerbsideFillKind` (pure).

### 2. Corner pieces were laid out in the lanes (module 09)

The corner pieces, closings and junction squares only checked *other* carriageways
(`onAnotherCarriageway`, `onThirdCarriageway`). A leg's kerb line is its way's width at the node.
Where the street is drawn wider there (a turn pocket, a skewed mouth, a divided street), the
piece stood on its own legs' roadway. Lombard & Richardson had a slab standing alone in the road.
The junction squares' 396 cells of walk on the road at corners came mostly from this.

**Fix.** `cornerPieceOnRoadway` checks each piece's samples, pulled in from its corners, against
any street carriageway (0.3 m in) or a junction's box. A piece that fails is not laid, and the
corner goes to the closing and then the fill.

### 3. Frontage setbacks ran out over the road fill (module 16)

`addFrontageSetbacks` stopped at carriageways and junction boxes, but not at the asphalt that
module 16 lays between kerbs where no carriageway reaches. At a corner's mouth a setback was
carried out over it. These were the `walk|inferred` slabs on the road, 409 cells at corners.

**Fix.** Setbacks now also stop at `roadFillAreaAt`.

## Results (City area, Marina guest; same build, switch off vs on; one load each, `--settle 5`)

|                                         | before (`__kerbsideCorners1217 = false`) | after |
|-----------------------------------------|------------------|----------------|
| missing, not specks                     | 502.6 m²         | **440.3 m²**   |
| runs / chunks / squares                 | 3·205.3 / 24·194.5 / 80·102.8 | 3·196.3 / 17·138.0 / 84·106.0 |
| specks                                  | 418 / 130.8 m²   | 441 / 138.3 m² |
| asphalt (`road_edge_underlay`) in holes | 249.8 m²         | 177.3 m²       |
| corner holes, not specks                | 49.1 m²          | **42.3 m²**    |
| mid-block holes, not specks             | 453.6 m²         | 398.1 m²       |
| walk on the roadway at corners, bulb-outs apart | ~351 m² (413.5 with bulbs) | **51.3 m²** (111.5 with bulbs) |
| corner-square cells on the road         | 396              | 16             |
| jagged corners (of 192)                 | 63               | 34             |
| City load to ready                      | 148 s            | 148–151 s      |

Island audit (near 20 m), before → after:

- pavement_on_road_seen: 515 / 179.1 m² → 294 / 177.7 m²
- pavement_on_road_low: 377 / 122.0 m² → 365 / 122.7 m²
- pavement_stale: 63 / 68 m² in both
- islands_not_drawn: 4 in both
- furniture_on_road: 3 in both

Lane audit: identical before and after (line_across_street 16.1, end_short 1, end_at_old_outline
17, city_lane_island 20).

Pictures (scratch, not committed, in `/private/tmp/claude-501/s/955837241171/scratchpad/corners/`):
`pb/b_*.png` is before and `pa/a_*.png` is after, from above at 26 m, for these places:

- Fillmore & Bay (-1470, -555)
- Fillmore & Cervantes (-1515, -588)
- Bay & Laguna (-1250, -812)
- Cervantes & Scott (-1962, -866)
- Baker (-2328, -185)
- Webster (-1403, -910)
- Laguna (-1045, -642)
- Lombard & Richardson (-2195, -126)
- Prado & Avila (-1853, -776)
- Capra & Mallorca (-1672, -576)
- Bay & Laguna (-1059, -625)

The corner audit plots are `b2_corners_sheet.png` (before) and `a2_corners_sheet.png` (after).

## Tried and dropped

**A junction's box less the corners it spans.** The box is the convex hull of its legs' mouths.
At an acute corner, the hull's side runs across the corner's own ground. Treating that ground as
not-box (`junctionBoxWedges`) let walks, closings and the fill reach it. Measured on one load,
corner holes went 42.3 → 51.8 m² and overall 440.3 → 450.1 m². The island audit's "seen" count
went 294 → 410 and the lane audit's line_across_street went 16.1 → 16.8. It was reverted. The
cause is real (Bay & Laguna's chunk at (-1060, -634) is a 16 m Laguna way the box covers, laid
0 m), but it needs the drawn box clipped as well, not only the test.

## Left

- **A corner piece regressed at Fillmore & Bay.** On the north side by the crosswalk, a corner
  piece is now refused because its samples fall in the junction box. Asphalt shows between the
  walk and the crossing (`pa/a_-1470_-555.png`). This is the same hull-over-corner cause as
  above. The box check in `cornerPieceOnRoadway` (part "pieces") can be dropped once the hull
  stops spanning corners.
- **Fillmore & Bay's bus-stop corner (-1478, -546).** The shards are what `settleStreetShapes`
  left of a scrap it cut in the junction box (`cuts: scrap 41`). Same cause again.
- **The three 135b runs.**
  - Beach (-2135, -650) and Jefferson (-2144, -755): no walk is laid within 3 m. On Jefferson
    all 82 stations fit, but only 87 m of about 160 m was laid, so `pavementRunsOutsideCarriageway`
    drops part of it. The fill cannot help.
  - Avila (-1865, -590): a yard over the band.
- **Cervantes & Scott (-1962, -866).** A sliver of walk with kerbs stands in the road. The
  stepped bite of asphalt out of the corner is junction box or road fill.
- **Walk ribbons on the road at corners.** 309 cells (77 m²) remain, plus 241 cells of bulb-outs.

## Tests

- `tests/sidewalk_corners.test.mjs`:
  - `kerbsideFillKind` under the new and old rules.
  - The switch.
  - `cornerPieceOnRoadway`, which leaves driveways out.
  - That each corner builder calls it.
  - The setbacks' stop.
  - `sidewalkHookCorners` on a crossroads.
- The pytest files that extract the changed functions all pass (187 passed). These are
  corridor_geometry_rules, marina_cleanup, street_infill, movement_and_bus_zones and six others.

## Integration (12-17)

- **The junction's box is no longer a reason to refuse a corner piece** (`cornerPieceOnRoadway`): at a
  skewed junction the box spans the corners themselves, and Fillmore & Bay's north corner piece by
  the crossing was refused, asphalt left in its place. The street carriageway test stays. The final
  run: missing (not specks) 436.1 m², squares 77, chunks 17, runs 3; Fillmore & Bay's north corner
  laid again.
- **Load time.** The final loads were 211–219 s, but the machine was slow that evening: origin/main
  itself loaded in 259 s, and this branch with every 136 switch off in 219 s.
