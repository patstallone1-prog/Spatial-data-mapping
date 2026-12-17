# 135c — Parking down the middle of the street: the strip, its islands, and how cars use it (2026-12-17)

The owner on Fillmore, Chestnut north to Marina Boulevard (City, Marina):

*"Those sharp cuts of sidewalk around the middle-of-the-street parking on Chestnut/Fillmore are
still there. It needs to be smoothed out, and cars need to know how to park in these types of
spots — the current NPCs are confused on how to treat it, causing jams."* And: *"Expect each
problem to appear throughout the map — a one-off solution will not work."*

## What centre parking is here, and what was wrong

Fillmore north of Chestnut has a row of 45° stalls down the middle of the street, on the east side
of its median, entered from the northbound lanes. OpenStreetMap draws it as one thin
`amenity=parking` way (6.9 m wide, Chestnut to Marina Boulevard, over the median and 3 m into the
northbound carriageway). The median under it is the city's surveyed island, in pieces block by
block.

**Geometry.** Before, the stalls came from the generic thin-lot rule (module 14
`angledStripStallsOnRing`). The island was the survey's outline as fitted (module 15
`kbBuildIslands`):

- a saw-toothed wedge out into the stalls between z -480 and -440;
- kite-shaped noses at Bay;
- ends cut square across the stalls.

The cuts at the strip's edge were the "sharp cuts of sidewalk". Under the old island's wider ring
there was concrete (the walk fill under it, the gutter along its kerb), and once the island was
narrowed that concrete showed on the road as a jagged pale slab and teeth.

**Traffic.** The stall cars and the through cars mixed badly:

- *The lane ran through the parked cars.* The left northbound lane keeps 1.3 m off the median
  kerb (`islandReach`). That put it through the band of stalls, so the cars parked in the stalls
  stood in a lane.
- *Parking in went sideways.* A car going into a stall came along a 4 m "service" leg, sideways
  from the street's line.
- *Pulling out used the parking-lot procedure.* That is: back out with a 90° turn, cross the lot,
  stop at its edge. It ended about 8 m back, inside the band of stalls, where the car then stood
  for 20 to 80 s ("making room", "a car in its way").
- *U-turns in the lane* (found while measuring). A car's way to a stall ended at the street's
  nearest node and then came back to the stall. When that node was a few metres past the stall's
  run-in, the car drove past and turned back in the lane. Out of a stall, the first node could be
  behind the point it backed out to.

## What changed

### Geometry (module 15, pure block between `//: ---- centre parking (pure) ----` and `//: ---- centre parking end ----`)

`kbCentreParking(islands)` runs on the islands as built (`KB_ISLANDS`), for every thin parking way
(≤ `PARKING_STRIP_MAX_M` wide, ≥ 30 m long). Nothing in it is about Fillmore. A lot is a **centre
strip** when roadway lies beyond both of its long sides, within 7 m and before any building, at
≥ 60% of its stations. Then:

1. **Its island, measured.** The islands with ≥ 30% of their area in the lot's corridor (the lot
   ± 3 m) are cut across every 0.5 m (`cpSection`). The stall side is the side where the lot
   reaches past the island by ≥ 2.5 m.
2. **Runs** (`cpMedianRuns`). Gaps under 2 m are bridged. Each run of island gets one width (the
   median width), and its kerb is a robust fit (`cpRobustFit`: a line, or a quadratic over 40 m;
   started from the medians of its first and last thirds, with outliers rejected). A wedge or a
   saw tooth on one side does not move it. A test confirms that a 3 m wedge leaves the kerb within
   2 cm.
3. **Stalls** (`cpStallRow`). Stalls are 45°, 2.7 m wide and 5.2 m deep, spaced 3.82 m along the
   kerb, with their heads at the kerb. They lean the way the lane beyond them is driven
   (`travelAlong`). A stall is left out when it is:
   - over a crossing or junction box (`stallOverCrossingOrJunction`);
   - on another island, a building or pavement;
   - not in front of roadway;
   - or has its head off the lot.
4. **The island laid again** (`cpIslandOutline`). It is one width along the fitted kerb, with an
   **end island** at each end of the row: as deep as the stalls (less 0.25 m), with its inner
   side along the end stall's line. Every corner is filleted: 1.0 m convex, 0.5 m concave. The
   strip's old island shapes are replaced by these, one island per run (`id …~centreN`,
   `centreParking: true`). Poles and pads stay where they are on the new shape.
5. **Noses.** At a run's end the survey's island may be wider than the run by more than 0.6 m,
   for up to 15 m: the refuge where a crossing lands, with its racks and its tactile pad. That
   part is cut off the run and kept as its own island (`~noseN`), as the convex hull of the
   survey's piece (`cpNose`). Its corners are rounded, except along the cut where the run goes
   on. The run's end there is left square and gets no end island. Before this, the one-width run
   narrowed the Bay refuge, and its nine bike racks stood in the road.
6. Islands the strip took only some shapes from are split into one island per remaining shape,
   each with its own outline. Before, the old outline was kept, so the joined-island test, the
   island kerb grid and the skirts still drew the wedge.

**The old island's leavings.** `KB_STALE_RINGS` now includes the strip's lot. `centreParkingFreedAt(x, z, reach)`
is true on the lot, off every laid island:

- module 16b `underRoadMesh` drops the walk fill (`walk_fill_underlay`) there, so there is no
  pale slab;
- module 18 `cutStaleIslandScraps` cuts walk, plaza, walk underlay and gutter there. The low
  layers are cut to 1 m past the lot or a laid island. The asphalt skirt and the kerb are not
  cut.

Module 14 `addParkingLot` lays the strip's stalls and stripes from `CENTRE_PARKING_STRIPS`. Every
angled strip stall, centre or kerb, now carries its lane direction and depth (`tx, tz, depth`),
and `cityParkingStalls` hands them on as `street`.

Kill switches: `?centreparking=off` or `globalThis.__kerbsideCentreParking1217 = false` (all
geometry); `__kerbsideCentreParkingStale1217 = false` (the leavings cut);
`__kerbsideStreetStalls1217 = false` (the traffic procedure).

### Traffic (docs/city/fleet.mjs, people.mjs, view.mjs; module 29/30)

- **The lanes keep off the band of stalls.** Each centre strip has `bands` (the stall rows'
  footprints). The guest api `parkingBands()` hands them out, and module 30 `islands()` gives them
  to `setLaneIslands` with the islands. So the left lane keeps 1.3 m right of the stall feet, as
  it does off a kerb.
- **A stall off a lane is a spot of its own** (`spot.street`; fleet `STREET_STALL`,
  `streetStallFrame`, `streetBackOutPath`).
  - **In:** the car drives along the street, then 12 m along the lane line to where the stall's
    line meets it (the "entry"), then turns into the stall nose first, on class `stall` (3 m/s,
    no lane offset). It slows on the way so it is at 3 m/s by the run-in, and it signals for the
    stall's side for the last 30 m. The way's last points along the lane short of the run-in, or
    past it, are dropped, so there is no U-turn. With a corner close before the stall, the run
    along the lane is shorter.
  - **Out:** the car signals away from the stall's side. It looks along the lane (35 m) until
    nobody is coming and the spot it backs into is clear, or until `wait_most_s` has passed.
    Then it backs straight 1 m and round on a 5 m radius into the lane, facing the way it runs
    and on its line. Then it drives away along the lane (a lead of up to 8 m, shortened when the
    street's next node is nearer, so it never goes past the node and back).
  - **Where it is for the others:** while it signals, it stands in its stall. While it backs, it
    is on its back-out path. The route's first point, in the lane, is not used for this (Drivers
    `pullPose`). The car in the stall is never "pushed" (`inStall`), and "back out" and "backing
    out" are hard holds.
  - `nearestDriveEdge(x, z, reach, want)` only returns the way driven along the lane (within 60°
    of `want`). A centre stall is reached from its own carriageway, never from the other half
    across the island.
- view.mjs draws the car in the stall while it signals (`looking`) and along its back-out path
  while it backs.

The tally gains `pull_street` and `left_street_stall`. `kerbsideCity().driverState(id)` (for
measuring) gives a driver's `blockedBy`, pull phase, d and v.

## Measured

Every run was headless City through `tools/dev/kb_page.mjs`, one at a time. The clock was held at
17:30 (`time.hold(17.5)`). The car was put down at each of two places, (-1488, -455) and
(-1530, -720), each covering about 40 m of Fillmore's stalls. After 25 s, every car within 40 m
of a strip stall was sampled every 250 ms for 150 s (scratch `jam2.js`). A car counts as *stood*
when its speed is below 0.2 m/s. The "near, in lane" episodes are those within 8 m of a stall
that are neither in a stall (< 1.2 m) nor at the end of their trip. The earlier count included
cars standing in the stall they had parked in, waiting for their trip's clock.

**Before** is this branch's base (`git stash`, same build tool, same day). **After** is the
committed state.

| at (-1488, -455)                   | before          | after          |
|------------------------------------|-----------------|----------------|
| stood near stalls, in the lane     | 19 / 131 s      | 22 / 39 s      |
| … over 30 s / over 60 s            | 2 / 1           | 0 / 0          |
| all stood (40 m round)             | 465 / 3085 s    | 450 / 2690 s   |
| bodies over an island near stalls  | 29 / 157 s      | 49 / 120 s     |

| at (-1530, -720)                   | before          | after          |
|------------------------------------|-----------------|----------------|
| stood near stalls, in the lane     | 245 / 1466 s    | 223 / 913 s    |
| … over 15 s / 30 s / 60 s          | 22 / 9 / 6      | 9 / 6 / 2      |
| all stood (40 m round)             | 928 / 6898 s    | 881 / 7425 s   |
| bodies over an island near stalls  | 39 / 619 s      | 31 / 241 s     |
| cars parked in the strip's stalls  | 20              | 56             |

What holds the cars near the stalls now was checked with `diag.js`, using
`kerbsideCity().driverState(id).blockedBy` and its phase. It is queues behind cars at the
junctions: "the car ahead", "stop sign", "red light", and "the way out is blocked" at North Point
and Bay. No car in a stall manoeuvre held anyone up in either run. Before the fix, the measured
holds were cars that had backed out into the band of stalls, and cars going round parked stall
cars in the left lane. The traces found the "turn back in the lane" and fixed it; the node test
covers it.

**These are single runs of a busy, partly random traffic model.** One other after-run with the
same metric was taken before the noses (`g_after.json`). Its numbers were:

- (-1488, -455): in the lane, 30 / 55 s, none over 30 s;
- (-1530, -720): 185 / 780 s, two over 60 s;
- all stood at (-1530, -720): 5841 s.

So the totals move by up to about 30% from run to run. In both runs with this metric, the
in-lane near-stall standing and its long waits are lower than before. Earlier runs used a metric
that also counted cars standing in the stall they had parked in, and are not compared here. The
all-stood totals for 40 m round are dominated by the junction queues and are not better.

City load to ready: 141–142 s before, and 141–153 s after across six loads. The two over 148 s
ran with the test suite or the audit beside them.

### Audits (tools/dev/island_audit, near 20 m; tools/dev/sidewalk_audit)

| island audit           | centre parking off (= 135b after) | after          |
|------------------------|-----------------------------------|----------------|
| pavement_on_road_seen  | 527 / 179.1 m²                    | 515 / 179.1 m² |
| pavement_on_road_low   | 174 / 42.4 m²                     | 377 / 122 m²   |
| pavement_stale         | 62 / 67.5 m²                      | 63 / 68 m²     |
| furniture_on_road      | 4                                 | 9              |
| islands_not_drawn      | 4                                 | 4              |

- **The low rise (+203 cells)** is `walk_underlay` at Chestnut & Fillmore, (-1470, -350..-365),
  on the southbound side where the old island's outline ran wider. It is hidden under the road:
  the pictures from above and the triangle dump show road on top there.
- **Furniture on the road** (+5): street lights at (-1495.3, -640.6), (-1495.4, -575.0),
  (-1489.8, -605.8), (-1528.7, -849.8) and (-1540.1, -920.4). They stood on the old outline's far
  edge and are now just off the narrowed island. The 135a transfer does not move them; see
  below. The light at (-1472.4, -349.9) was on the road before as well.
- The sidewalk audit is unchanged: 502.6 m² missing, 3 runs, 24 chunks, 80 squares.


## Pictures

Scratch only, not committed (`/private/tmp/claude-501/s/955837241171/scratchpad/parking/`):

- **Before:**
  - `b_top_400/470/550/640/760/870.png`: from above, 45 m up;
  - `b_top_550_zoom.png`: the Bay kite nose and the cut ends;
  - `b_obl_420.png`, `b_obl_500.png`: street level;
  - `dump_470.png`: the wedge in the triangle dump;
  - `plan_460/550/850.png`: the strip, island and stalls as planned.
- **After:**
  - `j_top_550.png` and `j_top_550_crop.png`: Bay, the clean refuge nose;
  - `j_top_370.png`: Chestnut end island;
  - `j_top_470.png`: the row where the wedge was;
  - `j_top_640.png`, `j_top_700.png`, `j_top_900.png`;
  - `j_street_540.png`, `j_street_470.png`: street level;
  - `f_top_550_zoom.png`: the west teeth gone;
  - `j_sheet.png`.


## Tests

- `tests/centre_parking.test.mjs` (8). It takes the module 15 block between the markers and
  checks:
  - the frame;
  - the robust fit against a wedge;
  - one-width runs with the saw tooth gone, and a crossing gap making two runs;
  - the stall row: 45°, leaning with the traffic, heads at the kerb, 3.82 m apart, and split by
    a refused stall;
  - the outline: simple, bulbs as deep as the stalls, no corner turning more than 60° at a
    point;
  - the fillet;
  - noses: the slab clip and the square end;
  - the nose hull: convex, square on the cut, rounded at its tip.
- `tests/city_street_stalls.test.mjs` (7):
  - the stall frame and side;
  - the back-out ends on the lane's line facing its way, behind the stall, always backwards;
  - `nearestDriveEdge`'s `want` picks the northbound half;
  - `LANE("stall") = 0`;
  - into a centre stall: up the northbound lane, never west of the island, slowed, signalling,
    in;
  - out: signal, wait for a car coming, `look` → `back` → `merge`, away;
  - the lanes keep off a band;
  - no turn back in the lane, with a node just before or after the stall, both ways. Without the
    fix this test fails.
- `node --test --test-concurrency=6 tests/*.test.mjs`: 1724 pass.
- `pytest -n 6 tests/test_page_loads.py tests/test_home_lobby.py tests/test_parking_band.py
  tests/test_corridor_geometry_rules.py tests/test_islands_confirm.py
  tests/test_corridor_build_guard.py tests/test_sf_corridor_3d_renderer.py`: 174 passed.
- `ruff check .`: clean.


## Still open

- **Street lights beside the narrowed island** (five, listed above). They are placed by module
  21's pole rules, and the island transfer (135a `kbTransfer`) does not reach them. Letting the
  transfer treat the freed lot as roadway did not move them (tried and reverted), so they come
  from another path.
- **Hidden `walk_underlay` at Chestnut & Fillmore** (the audit's low rise). It is not seen, but it
  is a leftover of the old outline under the road.
- **Small gutter teeth** remain along a few metres of the Bay nose's west side
  (`j_top_550_crop.png`). The 1 m freed rule took the rest (`f_top_550_zoom.png`).
- **A car can stand for a long time in its stall in `look`** when it is far from the walker:
  veh 11316 at (-1503, -628), next to North Point, for over 120 s. It is not in anyone's way (it
  is drawn in its stall), and whether far cars step their pull phases was not traced.
- **The junction queues** at Bay and North Point ("the car ahead", "the way out is blocked")
  account for most standing on this stretch, before and after. They are not centre-parking.
- **Parallel centre stalls** are not made. Every thin centre lot in the City area is angled, so
  none was found to test on. `cpStallRow` and `streetStallFrame` are angle-general, but the
  parallel park-in would need its own path.
- **Buses (for the next worker):** the bus box at Fillmore & Bay (green) sits beside the Bay
  nose. Buses were not looked at here.
- `?centreparking=off` still gives kerb angled strips the street-stall procedure (they now carry
  `tx/tz`). `__kerbsideStreetStalls1217 = false` turns that off.

