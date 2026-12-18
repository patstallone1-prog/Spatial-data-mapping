# 137c — Paint aligned to its road and its junctions

The owner asked for the paint to line up with the intersections and their roads, and for a line
that really does move sideways -- a bike lane changing sides, a lane added or dropped -- to make
that move between the two sides of a junction rather than as a step in the block: "perfectly
clean lines". Everything here is general: each rule reads the lines laid and the junctions drawn,
never a named street. Kill switch: `globalThis.__kerbsidePaint1218 = false`.

## Causes

- **Steps at segment joins.** Each OpenStreetMap way paints its own lines at the offsets its own
  cross-section gives (module 06 `crossSectionMarks`, module 09 `laneMarkingPaints`), and a street
  is split into ways wherever a tag changes -- often mid-block. Where two ways met, their lines met
  side by side: a lane line or a double yellow stepped sideways at the join, or overlapped the
  next way's line for a few metres.
- **Short pieces next to a junction.** A way split a few metres into the block leaves a short piece
  from the junction to the split at one offset and the rest of the block at another: the step lands
  in the middle of the block, not in the junction where the change belongs.
- **Kinks inside one line.** Inside a way, a lane or edge line whose offset moved between two
  cross-section stations (4 m apart) by up to 1.2 m went straight over in those 4 m: a 15° kink.
  Only the centre line was eased on a taper.
- **Ends not at the stop line.** Lines are cut where a cross street's carriageway, a junction's
  radius or a crosswalk's margin begins (`markingRunsClearOfJunctions`): 0.6 m from a crosswalk, so
  over the stop bar laid later 1.2–1.65 m behind it, or wherever the junction's radius ran out,
  metres short.

## What changed

- **Lines laid together** (module 15 `kbPaintLine`, `kbFlushPaintQueue`). The lines of the lanes
  (lane, centre, the two-way-turn yellows, edge, median edge; the transitions' tapers as fixed
  lines) are gathered while the streets are drawn and laid once all are in, each with the way's own
  ground lift.
- **Joins closed** (`kbAlignPaintLines`, pure). Each line's end is paired with the end of the line of
  its own kind that carries on from it (facing it within 15°, up to 30 m on or 4.5 m overlapping,
  up to 1.25 m to one side for white lines and 3 m for yellow; never across an island, off the
  roadway, or onto a transition's end). At a join both lines ease over to the point halfway between
  on a taper of 10 m along for each metre across, shared between the two (MUTCD's shifting taper,
  L = WS²/60 at 25 mph); a step under 5 cm is simply joined; an overlap is cut back and a gap
  closed so the two ends meet. A double yellow's two lines keep their order.
- **The change moved into the junction.** A piece of 30 m or less from a junction to the join is
  moved over whole to the line it joins (if it stays on the roadway), so the line's position
  changes in the junction, not mid-block.
- **Mid-block gaps.** A gap with no junction in it, the line resuming to one side, gets the same
  taper on both sides of the gap.
- **Across a junction nothing is done:** that is where the change belongs.
- **Kinks** (module 06 `crossSectionMarks`). Any line whose offset moves more than 0.15 m between
  stations is eased on the centre line's taper, laid back along the line.
- **Ends at the stop line** (`kbEndAtStopLine`, pure). A line heading into a crosswalk ends 1.65 m
  short of it -- where the stop bar's back edge is (1.2 m behind the crosswalk, 0.45 m deep) --
  cut back or carried on (up to 6 m, over the line's own roadway only: no cross street, box or
  island).
- **Bike lanes' edges logged** (`KB_PAINTED_BIKE_EDGES`, hooks `bikeEdges`) for the audit, apart
  from `paintedLines` (the City's navigation reads those).

## Measured

One build, one City load with the switch off and one with it on (`tools/dev/lane_audit/align.js`,
new; counts in the City area's window; 574–583 lines, 40 km of paint). Method in the script's
header; report: `python3 tools/dev/lane_audit/align_report.py off.json on.json`.

| | off | on |
|---|---|---|
| line ends short of their stop bar (> 1 m) | 71 | **32** |
| line ends within 0.5 m of their stop bar | 79 | **216** |
| line ends short of a crosswalk with no bar (> 2.5 m) | 37 | **16** |
| line ends 0.5–1 m / 2.5–5 m from a crosswalk (not at the stop line) | 23 / 27 | **0 / 0** |
| steps at a segment join (> 0.15 m) | 8 | **3** |
| sideways jumps over a mid-block gap (> 0.15 m) | 10 | **7** |
| jumps across a junction (the change in the box: left by design) | 76 | 75 |
| bike-lane joins / jumps across a junction (> 0.15 m) | 0 / 10 | 0 / 10 |
| stop bars' ends loose (> 0.6 m from kerb, line or island) | 132 | 107 |
| stubs under 3 m | 28 | 27 |
| lines' ends on a bar, a crosswalk or in the box | 102 | 125 |
| metres of line on a stop bar | 16 | 18.5 |
| metres more than 4° off the road's direction | 303 | 331 |
| metres not parallel to either kerb (over 10 m, > 0.3 m) | 131 | 139 |
| stop bars off square (> 10°, not along their crosswalk) | 4 | 4 |
| crosswalks off square to their road (10–60°) | 17 | 17 |
| arrows off their lane's middle / on a line | 1 / 1 | 1 / 1 |

The page's own count (`kerbsidePaintAlign()`): 489 lines gathered, 43 pairs aligned (21 snapped, 17
tapered, 5 short pieces moved over whole into their junction), 256 pairs left across a junction,
404 ends set at the stop line, 12 stubs dropped; the pass takes 140 ms.

What got worse, and why: the 23 more ends "on a bar" and 2.5 m more line on a bar are ends now laid
at the bar's back edge, which the audit counts as touching it (0.1 m); the 28 m more "off the
road's direction" are the new tapers (a 10:1 taper is 5.7°, over the audit's 4°); wander +8 m is
the same tapers read against the kerbs. The worst places in each count are the same places with
the switch off and on.

Not worse, same two loads:
- lane audit (`tools/dev/lane_audit/audit.js`): line across a street 16.1 / 16.1 m, ends at an
  island 54 / 51, at the old outline 17 / 16, ends short of a nose 1 / 1, City lane on a line
  477 / 473 m, City lane by an island 39 / 39; City-vs-paint over 0.5 m 342 / 348 of ~4,900
  compared (within the run-to-run spread of the comparison's sample set, 4,912 / 4,884).
- island audit: identical.
- drawn navigation (`tools/dev/drawn_nav/static.js`, `lanes.js`): identical -- bikes in band 0.932,
  walks on walk 0.876, stop approaches the same; lanes 1→1 7,173, 1→2 894, 1→3 265, 1→4 4; lane
  spacing min 2.86 m, none under 2.6 m; jogs fold 0.
- City load: 155 s off, 269 s on. The on load came straight after the machine lost its internet
  connection (the first off load in that hour failed outright with `ERR_INTERNET_DISCONNECTED`)
  and its street build alone ran slow; the pass itself is timed in the page at 140 ms. The load
  was not measured again.

Pictures (from above, each taken once the frame drew over 150k triangles):
`/private/tmp/claude-501/s/955837241171/scratchpad/paint/p1/{off,on}/bay_fillmore.png` (-1480,
-549), `chestnut_fillmore.png` (-1468, -356), `cervantes.png` (-1500, -592) -- the double yellow on
Bay east of Fillmore now ends at the stop line before the crosswalk; Cervantes' median opening
stays clear.

## Left

- **Across a junction** 75 lines still resume more than 0.15 m to one side (8 over 2 m). Most are
  a real change (a lane added, a parking lane starting, a bike lane changing sides: 10) and now
  happen in the box; the short-piece rule moved 5 into it. The rest are ways whose offsets differ
  for a whole block; aligning those needs the two blocks' cross-sections to agree, which is the
  facts' job (`smc.facts.cross_section`), not the paint's.
- **Mid-block jumps** left (7): lane lines that step more than 1.25 m (a lane added or dropped:
  (-1078.8, -605.9) 1.8 m, (-1427.7, -557.4) 1.8 m) -- a merge taper is a different marking and is
  not guessed -- and a median edge meeting the fill's yellow ((-1644.9, -200.1)), two kinds the pass
  does not join.
- **Ends in the box** (75 more than 3 m short of a box with no crosswalk or bar ahead): left; with
  nothing painted ahead there is no stop line to end at.
- **Stop bars' loose ends** (107): bars that stop short of the kerb or the centre line, mostly a
  full 9 m (the audit's cap) -- bars across one half of a street whose centre line is not painted;
  not touched.
- **Bike lanes** have their own join logic (`bikeLaneJoinTarget`, `blendLaneEnd`): no join steps,
  and the 10 jumps across a junction are where it already takes the step in the box. Their edges
  are now logged for the audit (`bikeEdges`). The 2,667 m of paint "off the roadway" (the same
  off and on) is bike edges in every sample the audit keeps: the roadway test likely misses the band along a kerb
  read from the city's curb (module 06 `bikeLaneCentreLine`) -- worth a look; not changed here.
- The fill's lines (module 16) are not in the pass.

## Tests

`tests/paint_align.test.mjs` (the pure pass: joins, snaps, overlaps, a short piece moved over
whole or tapered where moving it would leave the road, mid-block gaps, junctions/islands/kinds left
alone, a double yellow's order, transitions kept, stubs; ends at the stop line);
`tests/lanes_islands.test.mjs` and `tests/test_corridor_geometry_rules.py` updated for
`kbPaintLine`.
