# 137b. Clean sidewalks: the kerb's edge measured, and the street furniture put on the walk

The owner asked for smooth edges, corners that meet with no missing chunks, less missing sidewalk,
a clean division between sidewalk and street (perhaps by the height difference), and every piece
of outdoor furniture on a piece of sidewalk or a road island. Paint alignment is a later worker's.

The first round added the measures that were missing (the kerb audit, below), and one map-wide fix:
street furniture is now carried onto the walk or left out when it is on the roadway. The kerb audit
also showed that most of what looked like a "flat" kerb is the driveway drops (module 19) doing
their job, and it found where the remaining faults are.

The second round changes the laying itself (3 and 4 under "What the kerb audit found"): a mapped
sidewalk's edge out over the road is taken back to the kerb line, and where the walk stops short of
its kerb a strip of walk is carried out to it. The corners that do not join, the edge teeth that are
not over/gap stations, and Jefferson/Beach/Avila were not reached in the time box (see "Left").

## How it is measured

`tools/dev/sidewalk_audit/kerbs.js` (new; printed by `report.py`) runs in a loaded City page, after
or without `audit.js`. It reads the drawn flat triangles of the region (as `audit.js` does), filed
on 1 m buckets around the points it asks, and answers "what is shown here, and how high" at points:

- **Kerb profiles.** Along every street carriageway piece (as `audit.js`: no service way, junction
  piece or tunnel), every 0.5 m on both sides, from 1 m inside the kerb line to 1.5 m outside it,
  every 0.1 m. Stations where no frontage walk belongs are left out: a building, another
  carriageway, a junction's box, the road fill or an island within 1.5 m of the kerb; a median;
  a driveway beside the kerb. About 73,000 stations (36 km of kerb) in the City area.
  - `edge`: where the walk shown starts (the first 0.3 m run of walk), from the kerb line.
  - `step`: the walk's top 0.2 m past the edge less the top shown 0.2 m before it (the kerb face:
    the topography the owner suggested).
  - Each station is **ok** (edge within 0.3 m of the kerb line, walk 6 cm or more above what is
    before it), **flat** (the edge at the kerb, but the walk not raised), **gap** (asphalt, low
    concrete, a yard or bare ground between the kerb line and the walk), **over** (the walk 0.3 m
    or more inside the carriageway), **none** (no walk within 1.5 m). Meant exceptions are counted
    apart: **bulb** (a bulb-out), **ramp** (a crossing's curb ramp), **drop** (a driveway's drop,
    `KERB_RULES.drops`, now given to the audit by `kerbsideSidewalkHooks().kerbDrops`).
- **Edge smoothness.** Along each side's run of stations: `teeth` (the edge jumps more than 0.25 m
  between neighbours 0.5 m apart), `rough` (a station more than 0.15 m off the median of the 9
  around it), and the drawn edge's length over the kerb's.
- **Corner meetings.** Within 6 m of each of the 192 corners (`kerbsideSidewalkHooks().corners`), on
  a 0.25 m lattice: the pieces of walk shown (not on islands). A corner is **split** when two or
  more pieces of 1 m² or more lie there (the two streets' walks do not join). **Steps** are
  neighbouring walk cells whose tops differ by more than 3 cm (ramps and drops apart).
- **Furniture.** Every instance of the street's furniture (`furniture:*` instanced meshes: posts,
  lights' and poles' shafts, meters, racks, benches, shelters, signals, small cells) in the window,
  and the trees apart: the surface shown under its foot, and whether that point is roadway (a
  street carriageway, a junction's box, the road fill) or within 1.5 m of a carriageway (the
  kerbside band).
- **Probes.** `window.__kerbAuditOpts = { probes: [[x, z], ...] }` prints the whole profile at the
  nearest station, with `groundLiftAt` and the terrain at each sample (also new in the hooks).

The audit takes about 7.5 s. Before and after are on one build: `--init
"globalThis.__kerbsideWalks1218 = false"` puts back this round's change (`walks1218Off`, module 08;
`= "furniture"`, `"kerbs"`, `"strips"` or `"squares"` (or a comma list) names the part).

## What the kerb audit found

### 1. Most "flat" kerbs are driveway drops

Before drops were set apart, 11,376 of 72,939 stations (5.7 km) were flat: the walk 0 to 6 cm over
the road where it should be about 12. Probes at eight of them (`p2.json`) all read the same: the
road at `groundLift + 0.060` exactly; the walk's top, less the lift, rising from 7–10 cm at the kerb
to 13 cm a metre in. That is the drop module 19 lets into the walk at every garage the city recorded
(`dropKerbsAtDrivewaysSteps`: the gutter at the kerb, rising to the footway's height at the
property line), and the Marina has a garage at nearly every house. It is meant, so the audit now
counts it as `drop`: 56 flat stations are left (28 m), against 44,194 with a full kerb. The road and the walk follow the hill identically (both are cut to the same
terrain grid and lifted by `groundLiftAt`), so the kerb's height is not lost on slopes.

### 2. Street furniture standing off the walk (fixed)

`furnitureAnchor` (module 19) moved a point that was *in* a carriageway to the nearest kerb, but
left anything else where it was: on the kerbside fill's concrete or asphalt in front of a walk laid
back from its kerb, in a junction's box, on the road fill, at the foot of a kerb. And the meters
(`meterSpot`, module 21) took a spot behind the nearest kerb without asking what was there.

**Fix.** `furnitureWalkSpot` (module 19): a post whose foot is on a walk (the pavement's own
outline, `pavementSurfaceAt`, raised over the road, 0.3 m or more behind the kerb, not in a box,
building or stale island) or an island stays. One on the roadway, or within 1.5 m of a carriageway
and not on raised walk, is carried to the nearest such walk within 4 m (rings 0.25 m apart). With
none in reach it is left out if it was on the roadway, and stays otherwise. Further from the street
(a yard, a park, a plaza) nothing is asked. `furnitureAnchor` asks it last (so every post, light,
pole, sign, bench, shelter and flag anchored there gets it) and `meterSpot` asks it for its kerb spot.
`kerbsideFurnitureWalk()` reports kept / moved / dropped / left (counted per call, not per item:
the anchor is asked more than once for some items) with the first 200 places moved or dropped.

### 3. The walk over the carriageway line (fixed for mapped sidewalks)

The 905 "over" stations were walk slabs (`walk:walk:0.15`, edges 0.4–0.8 m inside the kerb line)
lying over the drawn road. The road ribbon and the carriageway grid are one line: both are built from
`renderedRoadWidth(way)/2` (or `halfWidthAt` where a way has measured spans), and
`insideCarriageway` / `insideStreetCarriageway` / the living city's `roadAt` read that grid. What
did not keep to it was the mapped OSM sidewalk (`footway=sidewalk`, module 15 `lay()`):
`walkWidthAgainstMeasuredKerbs` narrows one only against a *measured* carriageway, and in the
Marina most streets' widths are inferred, so a footway mapped 3 m wide a metre from an inferred
kerb was laid half a metre onto the asphalt, its kerb lip a step on the road. The carriageway guard
(`pavementRunsOutsideCarriageway`) only drops a piece whose middle or both edges are in the road.

**Fix (the drawn kerb moved to the test's line; the test itself is unchanged).** `fitWalkOffRoadway`
(module 08): along the piece every 2 m, how far each edge lies inside a street carriageway
(`insideStreetCarriageway(x, z, -0.02)`, halved seven times: about 1 cm). Where one edge intrudes
(not both, not the middle), the footway is narrowed by the run's 75th-percentile intrusion (never
below 0.6 m wide) and each point moved away from the road by its own intrusion less half that, so
its road-side edge lies on the kerb line and its outer edge never moves outward. Module 15 `lay()`
asks it for every mapped sidewalk after `walkWidthAgainstMeasuredKerbs`. 28 pieces moved, the most
by 0.66 m; 11 ms. **`insideCarriageway`, `insideStreetCarriageway` and `roadAt` are unchanged**:
the grid, the road ribbon and now the mapped sidewalks' kerbs are one line, so what navigation reads
as road is what is drawn as road along those kerbs.

### 4. The walk short of its kerb (carried out to it)

Half the 315 "gap" stations were the kerbside fill's concrete (5 cm under the road's top) in front
of a walk laid back from its kerb, the other half the road ribbon showing between kerb line and walk.

**Fix.** `layKerbToWalkStrips` (module 16b, after the kerbside fill): along every street's kerb
line, every 0.5 m on both sides, it looks out to 1.6 m for a laid walk (`pavedSegmentGrid`, not an
island). Where one starts 0.25 m or more out, and nothing between is a building, a carriageway (a
driveway's mouth too, so drops stay), a junction's box, the road fill or an island, a strip of walk
is laid from the kerb line to it at its height (3 mm under, lapped 6 cm under it) with the kerb's
face down to the road (`squarePavementMesh`), and stamped into the pavement grid. Only runs of two
or more stations are laid. The fill is not raised (it lies under lawns too). 53 strips, 62 m²;
168 ms.

## Round 3 (corners, over, Jefferson/Beach): what was found, and the one part kept

The machine was heavily loaded this round (load average 11 to 20, swap in use): five City loads
stalled, among them the coordinator's own checks with this round's switch off, and a load run with
the CPU profiler on (`kb_page_hang.mjs`, scratch) shows the page's main thread mostly idle during
those stalls (p9 off: 16 samples of JavaScript in 400 s; p9 on: 12 s in 470 s, led by module 15's
`kbRingSimple` / `kbBuildIslands`, with no round-3 function among the top 25). Three
loads in a row on a quieter machine (h1 off, p7 off, p7 on) reached ready in 145, 145 and 146 s.

### Corner squares off the lanes (kept)

`cornerSquareKerbFit` (module 09, asked by `addJunctionSquares` for every corner square): each kerb
edge of the square is sampled at four points from a quarter metre off the kerb corner; where a sample
lies on the carriageway of the street that edge runs beside (`insideStreetCarriagewayAlong`: a
street's carriageway within 30° of the edge's bearing, so the cross street at the node is not
counted), the edge is moved out to where that carriageway ends (at most 1 m; deeper is left to the
roadway refusal). Behind `__kerbsideWalks1218` (`"squares"`). 492 squares asked, 47 ms.

Pair p7 (one build, switch off then on; the on build also had two parts that are **not** committed,
below): the 47 "over" stations on corner squares went to 1, corner steps 100 → 76. Load 145 s off,
146 s on. The committed tree (this part only, on top of round 2) was not measured as its own pair:
the next two pairs (p8, p9) did not reach ready on the loaded machine.

### Tried and taken out

- **The kerbside walk fitted like the mapped sidewalks** (module 09, with the kerb lip's 0.15 m kept
  clear): 79 runs moved, but gaps rose (315 → 281 against round 2's 238; a new run at Webster
  (-1289, -221), the walk set back 0.5 m) and the missing sidewalk grew 432.4 → 440.1 m², 409 ms.
  Reverted.
- **The fit asking only the street a walk runs along** (cross streets at its ends not counted), and
  **a footway whose middle is just inside the kerb line** measured from where the road ends (Avila
  by the Marina Green: the two mapped sidewalks there, 1409575393 and 1409578822, are 0.8 m over
  with their middles a few centimetres in, so `walkKerbIntrusions` skipped them as "middle on the
  road"). Not measured (p8 / p9 did not reach ready); reverted. Both are the next step for the 117
  Avila stations.

### Why the 10 corners split (diagnosis; not changed)

`kerbs.js` now reports, for each split corner, the keys of its two largest pieces, the gap between
them and what is shown in it, and the corner square's decision there (`junctionSquareLog`, new in
`kerbsideSidewalkHooks().squareLog`):

- **Yacht Road (5 of the 10)**: the two "pieces" are the walks on either side of Yacht Road, 3.5 m
  of `ribbon:road` between them: Yacht Road meeting itself, an audit artefact, not a corner.
- **Bay & Fillmore**: the square was laid; 0.5 m of `junction:box` asphalt between it and the
  crossing ramp's walk.
- **Casa Way & Avila**: all three squares refused `onRoad` (Marina Boulevard is a third carriageway
  through the wedge); fill underlay between the walks.
- **Richardson & Francisco**: square refused `noPavement`; junction box between.
- **Webster & Lombard**: square laid; 0.5 m of fill underlay between it and the next walk.
- **Fillmore & Moulton**: squares laid; 1 m of `crossing-backstop` road between.

### Jefferson / Beach (diagnosis; not changed)

The ways within 4 m of both holes are buildings (Jefferson 273105159; Beach 273063659 and
273072743), and the lay log has every station fitted (Jefferson 82 of 82) but 87 of about 160 m
laid: the walk is stopped by the building footprint (the facade / `walkFitsAt` limits), not by the
road-overlap check (inside the hole the guard's tests all read clear). Not changed.

## Results (City area, Marina guest; one build, switch off vs on, one load each, `--settle 3`)

Pair `p5` (round 2; the build includes the other worker's uncommitted City edits, which is why
the lane audit's `city_lane_*` counts differ from p3 — they are the same within the pair):

|                                        | before (`__kerbsideWalks1218 = false`) | after |
|----------------------------------------|---------------|---------------|
| kerb stations **over** the carriageway | 905           | **249**       |
| kerb stations with a **gap**           | 315           | **238**       |
| kerb stations ok (full kerb at the line) | 44,194      | **44,608**    |
| edge teeth / rough                     | 284 / 557     | **265 / 522** |
| corners split / steps                  | 10 / 99       | 10 / 101      |
| missing sidewalk (not specks)          | 436.1 m²      | **432.4 m²**  |
| corner holes (not specks) / jagged     | 39.6 m² / 44  | **38.0 m² / 40** |
| pavement on road (sidewalk audit)      | 155.8 m²      | **151.0 m²**  |
| street furniture off the walk / on the roadway | 174 / 11 | **142 / 7** |
| island audit                           | unchanged but `furniture_on_road` 3 → 0, `plates_on_island` 39 → 40 | |
| lane audit                             | identical (line_across_street 16.1, end_short 1, city_lane_island 39) | |
| new passes' time                       | –             | 11 ms + 168 ms |
| City load to ready                     | 165 s         | 148 s         |

(The load times swing by tens of seconds between runs with the other worker's runs on the machine:
pair p4, the same code, had 147 s off and 198 s on, the difference all in "Fetching the streets"
before any of this code runs. The passes' own timers are the measure: 0.18 s together.)

Remaining over (249): 117 at Avila / Cervantes by the Marina Green (-1844, -806), a walk 0.8 m over
Avila's inferred kerb that is not a mapped sidewalk (the fit is only asked for `footway=sidewalk`);
47 are corner squares (`walk:corner-square`), 14 kerb lips. Remaining gaps (238): road 107, low fill
98, the largest at Jefferson (-2120, -760) and Mallorca (-1600, -520); a strip is not laid where a
driveway, box or building lies between, or the walk is more than 1.6 m back.

### Round 1 results



Pair `p3` (the committed code; `p1`, before the meters' kerb spot asked too, had 174 → 158):

|                                        | before (`__kerbsideWalks1218 = false`) | after |
|----------------------------------------|---------------|---------------|
| street furniture instances             | 3,917         | 3,918         |
| … off the walk and islands             | 174           | **143**       |
| … in the kerbside band, off the walk   | 63            | **38**        |
| … on the roadway                       | 11            | **7**         |
| island audit `furniture_on_road`       | 3             | **0**         |
| anchors moved / dropped (calls)        | –             | 75 / 0        |
| missing sidewalk (not specks)          | 436.1 m²      | 436.1 m²      |
| corner holes (not specks) / jagged     | 39.6 m² / 44  | 39.6 m² / 44  |
| City load to ready                     | 145 s         | 145 s         |

The kerb audit's other measures are the same before and after (nothing laid changed):

| kerb stations (0.5 m apart, 72,939) | ok 44,194 · **flat 56** · gap 315 · over 905 · none 619 |
|-------------------------------------|---------------------------------------------------------|
| meant                               | drop 22,841 · ramp 3,538 · bulb 471                     |
| edge                                | teeth 284 (8.6 per km) · rough 557 (0.8 %) · edge/kerb length 1.0036 |
| corners (192, within 6 m)           | split 10 · steps 116                                    |

(A station is `drop` whenever its edge lies in a drop's outline, raised or not; without the drops
set apart the same build had 11,376 flat stations and 561 corner steps.)

Island audit (near 20 m): identical but `furniture_on_road` 3 → 0 (a parking meter at
(-1235.7, -796.2), carried off the roadway by `meterSpot`) and `plates_on_island` 39 → 40
(pavement_on_road 794 / 300.7 m², seen 420 / 177.8 m², low 374 / 122.9 m², stale 63 / 68 m²,
islands_not_drawn 4). Lane audit: identical before and after (line_across_street 16.1, end_short 1,
end_at_old_outline 17, city_lane_island 33).

What is still off the walk (after): small cells, lights and utility poles in yards and lots (`other`
or `low` further than 1.5 m from a carriageway: not asked); 20 in the kerbside band on asphalt and
14 on low concrete with no raised walk within 4 m (left: not on the roadway); 7 on the roadway, which
are placed after the anchor (a plate's post nudged off a crossing, a signal's pole).

## Pictures

Scratch only. Round 2, in `/private/tmp/claude-501/s/955837241171/scratchpad/walks/shots3/`
(`off_*` before, `on_*` after, `ba_*` side by side, from above; each taken after the frame drew more
than 150,000 triangles, 9 s after the camera moved — every one drew):

- `ba_over_steiner.png` (-1560, -420): the mapped sidewalk on the east side, its edge stepping in and
  out over the road before, on the kerb line after (the red kerb paint shows again).
- `ba_over_lombard.png` (-2221, -147): the stepping edge mostly remains (the piece there was not
  fitted; not traced which walk it is).
- `ba_gap_-2440_-320.png`, `ba_jefferson.png`, `ba_corner_bay_fillmore.png`, `ba_furn_laguna.png`.

Round 3, the worst corners and the Avila walk before / after (p7; each drew more than 150,000
triangles), in `/private/tmp/claude-501/s/955837241171/scratchpad/walks/shots5/`: `off_*` / `on_*`
`corner_bay_fillmore`, `corner_yacht`, `corner_casa_avila`, `corner_webster_lombard`, `over_avila`,
`over_square_bay_laguna` (the corner square on Bay & Laguna, off the lanes after).

Round 1 pictures are in `…/walks/shots/` (`ba_furn_-1067_-674.png`, `ba_corner_-1286_-270.png`).

## Left

- **Corners that do not join (10 of 192).** Not changed. Bay & Fillmore (-1481, -548), pieces 7.1
  and 6.9 m²: the bus-island corner shards module 18's scrap cut leaves (136b). Yacht Road's corners
  (-2116 to -2129, -1090 to -1095), Casa Way & Avila (-1769, -921), Webster & Lombard (-1286, -270)
  (its corner point lies in the junction, where the kerb lines did not meet). `kerbs.js` now leaves
  out corners whose point is within 1 m inside a street carriageway (`unplaced`, 38 of 192 in p5);
  these 10 are the split ones that remain after that,
  Richardson & Francisco (-2419, -287), Fillmore & Moulton (-1420, -184).
- **Over, not mapped sidewalks (249 stations).** Avila / Cervantes (117), corner squares (47). The
  same fit could be asked of the kerbside walk on curved streets and of the corner squares.
- **Gaps (238).** Where something refuses the strip (a driveway mouth, a box) or the walk is more
  than 1.6 m back; Jefferson (-2120, -760) is the walk-dropped run below.
- **Edge teeth (265).** Half were at over/gap stations; the rest are not smoothed yet.
- **Jefferson (-2144, -755) / Beach (-2135, -650).** Probed across the hole: inside it the guard
  (`insideStreetCarriageway` at 0.3 m slack, the box, `pavementSurroundedByStreet`) says nothing, so
  the walk is not dropped *there* by the road-overlap check; the piece is dropped where its other
  points fail. Not traced further. Avila (-1865, -590) not looked at.
- **Flat kerbs away from any drop or ramp (57 stations, 28 m)**, **no walk within 1.5 m (609)**,
  **trees** (placed by their own survey code): as round 1.

## Tests

- `tests/clean_sidewalks.test.mjs`: `furnitureWalkSpot` on a street with a walk, a box and a
  building (kept, moved behind the kerb, dropped on the roadway, left in a yard); the anchor and the
  meters ask it, behind the switch; the switch; the hooks give the audit the drops and the lift.
  Round 2: a footway's intrusion is measured on its own side (left, right, none, both sides left to
  the guard); `fitWalkOffRoadway` puts the road-side edge of a footway 0.5 m over the road on the
  kerb line and does not move its outer edge; module 15 asks it behind the switch; the strip runs
  (lone stations and walks at the kerb left) and the strip pass's refusals and switch.
- Round 3: `cornerSquareKerbFit` moves a kerb edge 0.5 m over its street to that street's kerb,
  leaves one already on it, and leaves one deep in the road to the roadway check; behind the switch.
- `tests/test_road_paint_regressions.py`: the exact-text check of the mapped walk's width fit now
  also asks for the kerb fit.
- Node: all tests pass. Pytest: `test_road_paint_regressions.py`, `test_corridor_geometry_rules.py`,
  `test_home_shell.py`, `test_kerb_assets.py`.
