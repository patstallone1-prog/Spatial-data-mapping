# 136a — Lanes drawn to fit the islands as built

PR #315 kept the road islands that had been thrown away as scraps and moved furniture and paint
onto them, but left the lanes as they were: carriageway edges come from the survey's rings
(module 08), so the lanes' paint and the City's driving lanes still fitted the old outlines. The
owner asked for the lanes to be drawn to fit the new intersections. Everything here is general --
each rule reads the islands built, never a named junction -- and has a kill switch
(`globalThis.__kerbsideLanes1217 = false`; the median openings alone: `__kerbsideOpenings1217`).

## What changed

**Paint (page modules 05, 06, 09, 15, 16, 20)**

- *Lines meet the noses.* A line of the lanes' paint whose end has an island's nose straight ahead
  of it, over the roadway as the islands built leave it, is carried on to the nose
  (`kbLineToNoses`, `kbPaintToNoses`, `kbFillLinesToNoses`). It had stopped where the island used
  to be drawn, or a few metres short, with bare asphalt between.
- *The strip an island left is road.* Lines may lie where an island was said to be and is not
  (`kbLanePaintGround`, and `markingRunsClearOfJunctions` reads `kbStaleIslandAt`); never on an
  island built.
- *Stop lines not across islands.* A stop bar laid kerb to kerb across a refuge or a median's nose
  keeps the longest stretch clear of every island (`kbStopBarClearOfIslands`), or is not laid.
- *Double yellow between opposing halves.* Two halves of a street drawn each the way its traffic
  runs (Fillmore either side of its islands) had a white line between them; the fill now reads
  each half's own direction and paints a double yellow.
- *No lines through a median opening.* Where a divided street's islands stop to let the streets
  across it through (Cervantes and Alhambra over Fillmore), the junction tests knew only the ways'
  own nodes, on the street's two halves -- not the gap -- and a median line and a yellow pair ran
  through the cross traffic. `kbMedianOpening` (pure): open road on the line's own heading with an
  island ahead and another behind, within 25 m each; the gap no more than 25 m, or up to 45 m where
  a street crosses the line in it (a skewed junction: Cervantes is 33 m between the noses). A point
  within 1 m of an island is the island's (a line along a kerb is never in an opening). It is asked
  where each line is painted -- a median-edge line is offset from its half's own line into the gap
  (`kbRunsOutOfOpenings`) -- and of the fill's pieces again after they are cut at the islands
  (`kbFillLinesOutOfOpenings`: a segment over an island had its middle on the island).

**City driving lanes (`docs/city/people.mjs`)**

- `islandSpans` / `laneClearOfIslands`: each lane is moved clear of any island along its segment
  (either side, or one built over the street's line), its middle `ISLAND_LANE_CLEAR_M` off the
  kerb, on the side with room. `laneOffset` and `DRIVE_LANE` use it; `taperKinds` tapers the step.
- `Streets.islandCost`: a piece of street with an island built in its kerb lane and no room round it
  costs a driver 90 s more, so routes go elsewhere where they can.

## Measured (tools/dev/lane_audit)

Same build, one City load each; "before" is the kill switch.

| | before | after |
|---|---|---|
| stop lines across an island | 4 | 0 |
| lines ending short of a nose ahead | 14 | 1 |
| lines ending at the old outline | 32 | 17 |
| painted line across a cross street (m) | 20.1 | 16.1 |
| City lane metres within 1 m of an island | 28 | 20 |
| lines ending at an island | 49 | 54 |

City load 143–151 s (unchanged). Pictures: Fillmore & Cervantes (the gap clean), Chestnut &
Fillmore (lines lead to the bus island's nose, the bar stops at its kerb), Fillmore & Bay, and the
centre-parking strip at (-1517, -700) with its stall lines kept.

## Left

- `city_vs_paint`: the City's lanes and the painted lanes differ by more than 0.5 m in most samples
  both before and after (3,281 / 3,541 → 3,266 / 3,519); `city_lane_on_line` 3,499 m unchanged. The
  cars' lane offsets (`LANE`) and the paint's profile are two models; making them one is its own job.
- Lines across a cross street remain at (-2165, -135) and (-2385, -275).

## Tests

`tests/lanes_islands.test.mjs` (noses, median openings incl. the crossed-gap rule, the City lanes'
clearance and cost); `tests/island_paint.test.mjs` updated for the fill lines' order.

## How big the City-vs-paint difference is (12-17)

The lane audit now bands it (`cityVsPaintHist`). Of 3,519 samples compared near islands: under
0.5 m 217, 0.5–1 m 168, **1–1.5 m 3,037**, 1.5–2 m 61, over 2 m 36. It is the same before this
round (the counts with the switch off match): a steady ~1.25 m between where the cars' `LANE`
offset puts a car and the middle of the painted lane, not something these changes made.
