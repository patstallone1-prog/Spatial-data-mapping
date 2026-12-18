# 137b. Clean sidewalks: the kerb's edge measured, and the street furniture put on the walk

The owner asked for smooth edges, corners that meet with no missing chunks, less missing sidewalk,
a clean division between sidewalk and street (perhaps by the height difference), and every piece
of outdoor furniture on a piece of sidewalk or a road island. Paint alignment is a later worker's.

This round adds the measures that were missing (the kerb audit, below), and one map-wide fix: street
furniture is now carried onto the walk or left out when it is on the roadway. The kerb audit also
showed that most of what looked like a "flat" kerb is the driveway drops (module 19) doing their
job, and it found where the remaining faults are; those are listed under "Left" with their
evidence. Nothing in the sidewalk laying itself changed this round, so the sidewalk, corner, island
and lane audits are unchanged.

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
`= "furniture"` names the part).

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

## Results (City area, Marina guest; one build, switch off vs on, one load each, `--settle 5`)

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

Scratch only, in `/private/tmp/claude-501/s/955837241171/scratchpad/walks/shots/` (`off_*` before,
`on_*` after, from above; `ba_*` side by side):

- `ba_furn_-1067_-674.png`: a street light on Laguna, carried onto the walk behind the kerb.
- `ba_corner_-1286_-270.png`: Webster & Lombard, one of the corners that do not join (unchanged).
- `off_corner_-1481_-548.png` / `on_…`: Bay & Fillmore's bus-island corner (unchanged).
- `off_furn_-1781_-917.png`, `off_jefferson_-2137_-758.png`: before only; the after pictures (and
  both of (-1236, -819)) came out black (the region was not drawn when the picture was taken).

## Left

- **Corners that do not join (10 of 192).** Bay & Fillmore (-1481, -548), pieces 7.1 and 6.9 m²:
  the bus-island corner shards module 18's scrap cut leaves (136b). Yacht Road's corners
  (-2116 to -2129, -1090 to -1095), Casa Way & Avila (-1769, -921), Webster & Lombard (-1286, -270),
  Richardson & Francisco (-2419, -287), Fillmore & Moulton (-1420, -184).
- **Walk over the carriageway line (905 stations, about 450 m).** The drawn road and the walk agree
  (the road ribbon stops where the walk starts, with a full kerb), but `insideCarriageway` reaches
  0.4–0.8 m further: Lombard by Richardson (-2221, -147) is one. Navigation and the furniture rules
  read that line, so it matters beyond the picture. The road ribbon and the carriageway grid are
  built from the same `renderedRoadWidth` / `halfWidthAt`, so the cause is elsewhere (an
  overlapping way, or a centre line moved after the grid was filed); not found this round.
- **Gaps between kerb and walk (315 stations).** Half are the road ribbon beyond the kerb line
  (Bay & Laguna (-1158, -330), Laguna (-1073, -815)); half are the kerbside fill's concrete, which
  lies 5 cm *under* the road's top (`walk_y` 0.007 against 0.060), in front of a walk laid back
  from its kerb: a pit, e.g. Lombard (-2198, -105). Raising the fill would pave the lawns it lies
  under; it needs the walk carried to the kerb instead.
- **Edge teeth (284, 8.6 per km).** Spread out (no place has more than 10); 54 are at the worst
  corners. Half are 0.25–0.5 m steps.
- **The three 135b runs.** Avila (-1865, -590) yard over the band; Beach (-2135, -650) and
  Jefferson (-2144, -755): every station fits but `pavementRunsOutsideCarriageway` keeps 87 of
  about 160 m of Jefferson's walk; not traced this round.
- **Flat kerbs away from any drop or ramp (56 stations, 28 m).** Listed in the audit's
  `worst.flat`; not looked at one by one.
- **No walk within 1.5 m (619 stations)**: the same places as the sidewalk audit's holes.
- **Trees.** 6,260 counted; 3,150 on walk, 2,936 in yards and parks; 16 in the kerbside band off the
  walk, 108 on asphalt further out (lots). Trees are placed by their own survey code, not the anchor.

## Tests

- `tests/clean_sidewalks.test.mjs`: `furnitureWalkSpot` on a street with a walk, a box and a
  building (kept, moved behind the kerb, dropped on the roadway, left in a yard); the anchor and the
  meters ask it, behind the switch; the switch; the hooks give the audit the drops and the lift.
- Node: all 1,767 tests pass (with the other worker's edits in the tree). Pytest: `test_home_shell.py`, `test_kerb_assets.py`,
  `test_corridor_geometry_rules.py` (145 passed).
