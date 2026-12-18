# 137a — Every NPC on the drawn city's map

The owner, 2026-12-18: "fix the NPC models so that NPC pedestrians, cars, bikes, buses and taxis
are all given a map from the drawn city and lanes rather than trying to traverse OSM in the render
or another outside source", and "give me statistics on the change … especially how traffic
improves with following real lanes".

Until now the City's street graph was built from the district's OpenStreetMap ways
(`new Streets(ways)`), and every place a vehicle or a walker was put along it was an offset worked
out from the OSM centre line: `LANE(half, cls, park)` (half − 1.8 m, or half − 3.3 m beside
parking), the lanes spread between that and 1.7 m from the middle, the bike line from the OSM
`cycleway` tags, the pavement 1.6 m past the kerb. The page paints its lanes from a different
model (module 09 `laneMarkingProfile`: the travel span between the parking lanes, split into the
lanes that fit), so the lane audit found the cars a steady ~1.25 m off the middle of the painted
lane: two lane models.

Kill switch: `globalThis.__kerbsideDrawnNav1218 = false` restores every offset as before (the map
is still made, so the two can be measured against the same drawn lanes).

## The map (`docs/city/drawn-nav.mjs`)

Handed from the page to the sim once, as the district is built (module 30 `ctx.drawnNav()` →
`view.mjs buildDistrict` → `people.mjs setDrawnNav`), in the sim's x/z:

- **each street drawn, with the paint's own lane layout for it** — the guest region's
  `cityLaneLayout(way).profile`: the travel span (`left`/`right`, metres left of the way), the
  lanes painted in it, how many each way, whether a centre line divides them;
- **the painted lines** (module 05 `KB_PAINTED_LINES`: lane, centre, median-edge, edge,
  transition and fill lines, as laid — round the islands too);
- **the bike lanes' bands as laid** (module 06 `paintedBikeBands`, now in `kerbsideIslandHooks`);
- **the stop bars** (module 20's legends; laid after the district is built, so asked for again
  every 5 s until there are some) and **the crossings as drawn** (module 06 `mappedCrossingGrid`);
- **the ground's tests** — carriageway, pavement as laid, junction box — asked of the region drawn
  *now* (the region round you is built again as you go: another window with its own grids; the
  first one's answered "no" everywhere once it was let go, measured 2026-12-18).

Reading it costs ~15 ms at load (301 streets, 74,268 pieces of paint, 1,417 bike-lane bands, 362
crossings in the Marina window). The street network (which street meets which) is still the
map's; the map answers, for any stretch of a route, where things are **as metres right of that
stretch's line** — all the sim's lane functions need:

| answer | from (first that applies) |
|---|---|
| the lanes each way (kerb lane first) | the paint's layout for the street drawn under the stretch (within 2.5 m, parallel), each lane moved to the middle of the painted lines either side of it (or kept its width from the one line found — up to 1.5 m) unless that brings two lanes within 2.5 m, only if every lane lies on the carriageway drawn; beside parked cars no nearer the drawn kerb than 3.3 m (`drawnLane`); else the carriageway drawn, stepped across from the stretch's line (which must be on it) and split by the map's lane count; else nothing (the old offsets) |
| the bike lane | a band laid on the way's right, between its middle and its kerb; the cars' lanes are spread clear of it where they ran over it |
| the parking lane | the band between the travel span and the kerb, where it is a car wide |
| the walk | stepped out from the kerb drawn over the pavement as laid: its edges, and its middle 0.5 m–2.6 m out; walkers spread over its width (0.35 m in from each edge, 0.85 m from the kerb) |
| where a car stops | the stop bar across its way in (0.8 m short of it), else the near edge of the crossing drawn there — used only where that is within 3 m nearer / 8 m further back than the junction's own line (a bar 20–30 m back was another junction's) |
| a walk's crossing | moved onto the middle line of a crossing drawn within 4 m of it; the walk still goes by the corner to it and from it |

Each stretch is read at stations every 4 m (none within 3 m of its ends, none in a junction box),
and made one: the lane count most seen, each lane's median. Where a lane bends along the stretch
(lines laid round an island, to a nose) the stations' steps are kept and a vehicle follows them
(`people.mjs drawnBend`, faded out over the last 6 m either end, where the corner takes over).
A link shorter than a junction link (a dogleg through an offset junction, a connector) is driven in the lanes of the street the car comes off (or goes on to, for a route's first piece): read off the 5 m link itself its lanes were the cross street's, a sideways step at each end, and the measured runs had cars turning on the spot there. Stretches are kept by their ends (nothing found is asked again after 15 s); every drive edge under
a drawn street is read ahead after load, 4 ms at a time between frames (`DrawnNav.warm`).

## Every NPC kind, and where its geometry comes from now

What each NPC kind read its geometry from at run time before this change (traced through
`people.mjs`, `fleet.mjs`, `transit.mjs`, `bus-path.mjs`, `view.mjs`, `walk-rails.mjs`) and what it
reads now. "OSM" is the district's OpenStreetMap ways as handed to `new Streets(ways)`; "drawn" is
what the page drew.

| NPC | path | before | now |
|---|---|---|---|
| cars, taxis, vans, trucks, patrol, police chase, crash traffic, hailed cab | `DRIVE_LANE` / `laneOffset` (`fleet.mjs` `KERB`, `laneSide`; `view.mjs` patrol, `police.mjs`, `crash-scene.mjs`) | the OSM centre line + `LANE(half, cls, park)` arithmetic (half drawn where known) | the lanes painted (the paint's layout, between the painted lines), else the drawn carriageway split by lane count; islands as before |
| the same | `laneCount` (lane choice, turn lanes, lane changes) | OSM `lanes` / `lanes_fit` | the lanes painted each way |
| the same | corners and lane changes (`alongRoute`, `laneTaper`, `planTurn`) | between OSM-derived offsets | between drawn lanes (from a drawn lane into a drawn lane); bends along a stretch followed (`drawnBend`) |
| the same | where a car waits at a junction (`Drivers.stopLine`, `endOf`) | a distance from the OSM node: the widest street across + pavement + 1.6 m | 0.8 m short of the stop bar drawn across its way in, else the crossing drawn there, where that is near the junction's own line; else as before |
| parked cars, arrivals, pull-outs | `PARK_LANE` (`fleet.mjs`, `view.mjs` parked fallbacks, pull-out `dodge`) | `half − 1.0` | the parking lane drawn (else 1.1 m in from the drawn kerb) |
| parked cars | `spotOf` / `kerbSpot` | the kerb drawn (`ctx.kerbAt`, `kerbParking`) | unchanged (already drawn) |
| buses | `busPath` lane and kerb arrays, `busSide` | `laneOffset` / `LANE` from the OSM line; in to `half − 1.45` at stops | the kerb lane painted; in to 1.45 m from the drawn kerb where a parking lane is drawn |
| buses | stop poles (`buildLines`, `standAt`) | `muni-routes.json` / GTFS, snapped to OSM nodes, settled on the drawn kerb | unchanged (outside source; see Left) |
| bicycles | `BIKE_LANE` / `bikeStretch` | OSM `cycleway` tags + the OSM half width | the bike lane's band as laid; else the kerb's side of the kerb lane painted |
| bicycles | route choice (`Streets.bikeCost`) | OSM `cycleway` tags | unchanged (see Left) |
| walkers | pavement line (`City.walkOffset` → `pavementRoute`, `walk-rails.mjs`) | the drawn kerb (stepped off `ctx.roadAt`) + half the gap to the fronts, at most 1.6 m | the middle of the walk as laid beside the drawn kerb (0.5–2.6 m out), never nearer the fronts than before |
| walkers | crossings (`pavementRoute`) | inferred corner-to-corner lines (the OSM crossing ways enter only as paths: `streets.crosswalks` is empty in the live view) | each crossing moved onto the middle line of the crossing drawn within 4 m of it (by the corners) |
| sweeper, refuse truck | `kerbProfile`, `kerbOf` | the drawn kerb along OSM street lines | unchanged |
| everyone | street graph (who meets whom), turn bans (`turn-rules.json`), signals (inferred from road class) | OSM / outside file | unchanged, by the brief (the topology may stay the map's) |

## Measured

Method: `node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --js tools/dev/traffic/track.js --js tools/dev/drawn_nav/stats.js --js tools/dev/traffic/motion.js --js tools/dev/lane_audit/audit.js --measure`,
one headless City load per run, real clock (track.js follows the traffic round you for its own
span; stats.js samples every vehicle and walker within 150 m four times a second for 120 s).
"Off" is the same build with `globalThis.__kerbsideDrawnNav1218 = false` before load. The off code
path did not change between the builds measured (every later change is behind the switch), so the
5 off runs pool rounds final/b/c/d; the 2 on runs are the committed build (round d). Each run's
figures are in the right-hand columns; summary in
`docs/traffic-audits/2026-12-18-drawn-nav-summary.json` (`python3 tools/dev/drawn_nav/compare.py`).

The camera stands where the City puts you, and which streets the tracker follows differs run to
run (car-minutes 268–630; d-off-1 followed only 402 car samples), so the traffic-flow rows below
vary a lot between runs of the same mode. The lane rows do not.

| figure | off (5 runs) | on (2 runs) | off, each run | on, each run |
|---|---:|---:|---|---|
| City load (s) | 145.6 | 145.5 | 145 / 148 / 145 / 144 / 146 | 145 / 146 |
| car-minutes followed (track) | 414.3 | 459.1 | 462.7 / 497.8 / 387.5 / 455.4 / 268.1 | 630.0 / 288.1 |
| stalls over 30 s / 100 car-min | 11.9 | 21.6 | 11.0 / 11.9 / 1.290 / 11.0 / 24.2 | 31.4 / 11.8 |
| stalls over 60 s / 100 car-min | 3.632 | 9.920 | 0.000 / 0.000 / 0.258 / 0.000 / 17.9 | 19.8 / 0.000 |
| stalls over 120 s / 100 car-min | 1.716 | 2.381 | 0.000 / 0.000 / 0.000 / 0.000 / 8.578 | 4.762 / 0.000 |
| spins / 100 car-min | 0.311 | 2.956 | 0.216 / 0.603 / 0.516 / 0.220 / 0.000 | 1.746 / 4.166 |
| snaps near you / 100 car-min | 6.415 | 2.847 | 1.729 / 3.817 / 15.2 / 5.710 / 5.595 | 2.222 / 3.472 |
| hops near you / 100 car-min | 6.269 | 9.215 | 4.106 / 5.022 / 12.4 / 0.878 / 8.951 | 5.238 / 13.2 |
| under way over the kerb (% car-time) | 1.321 | 0.387 | 0.869 / 1.305 / 0.306 / 1.204 / 2.920 | 0.383 / 0.392 |
| queue move-off lag, mean (s) | 4.785 | 3.594 | 7.181 / 6.480 / 5.912 / 2.026 / 2.325 | 3.579 / 3.608 |
| queue move-offs over 3 s (%) | 34.0 | 21.8 | 31.1 / 37.1 / 45.5 / 18.6 / 37.5 | 26.0 / 17.6 |
| cars: mean distance from drawn lane middle (m) | 1.132 | 0.108 | 1.150 / 1.140 / 1.055 / 1.153 / 1.162 | 0.129 / 0.088 |
| cars: within 0.5 m of drawn lane middle (%) | 10.3 | 93.8 | 11.9 / 8.000 / 15.7 / 8.200 / 7.700 | 92.4 / 95.3 |
| cars: centre off drawn carriageway (%) | 2.180 | 0.150 | 4.700 / 3.000 / 0.100 / 3.100 / 0 | 0.100 / 0.200 |
| cars: samples compared | 17909.4 | 23688.5 | 21542 / 16522 / 24584 / 26497 / 402 | 27368 / 20009 |
| taxis: mean distance from drawn lane middle (m) | 1.070 | 0.084 | 0.967 / 1.104 / 1.108 / 1.102 / - | 0.122 / 0.046 |
| taxis: within 0.5 m of drawn lane middle (%) | 12.9 | 94.8 | 13.8 / 8.600 / 18.4 / 10.7 / - | 92.9 / 96.8 |
| taxis: centre off drawn carriageway (%) | 1.175 | 0.000 | 4.700 / 0 / 0 / 0 / - | 0 / 0 |
| taxis: samples compared | 1415.8 | 1423.0 | 1462 / 752 / 2294 / 1155 / - | 950 / 1896 |
| bikes: off drawn carriageway (%) | 1.040 | 5.950 | 0.600 / 0.800 / 1.100 / 2.700 / 0 | 0.900 / 11.0 |
| walkers: on the drawn walk (%) | 84.3 | 80.0 | 85.3 / 84.1 / 85.7 / 84.5 / 82.1 | 81.6 / 78.4 |
| walkers: in road at a crossing/junction (%) | 5.400 | 4.900 | 5.300 / 6.800 / 3.500 / 4.700 / 6.700 | 4.200 / 5.600 |
| walkers: in road elsewhere, astray (%) | 4.620 | 4.000 | 3.700 / 4.100 / 5.300 / 4.400 / 5.600 | 4.100 / 3.900 |
| walkers: on other ground (%) | 5.620 | 11.2 | 5.600 / 5.000 / 5.500 / 6.400 / 5.600 | 10.1 / 12.2 |
| walker samples | 37014.0 | 47439.5 | 57104 / 46454 / 28166 / 47302 / 6044 | 33570 / 61309 |
| mean moving speed (m/s) | 4.547 | 3.987 | 3.083 / 3.989 / 4.608 / 4.402 / 6.652 | 3.705 / 4.269 |
| standing in the lane (% of under-way samples) | 52.2 | 66.4 | 72.8 / 70.6 / 34.8 / 51.2 / 31.5 | 70.7 / 62.1 |
| trips completed / car-minute | 0.202 | 0.103 | 0.067 / 0.051 / 0.166 / 0.086 / 0.638 | 0.058 / 0.148 |
| buses: turning samples with body off carriageway (%) | 7.740 | 4.600 | 10.2 / 10.2 / 3.900 / 10.6 / 3.800 | 2.500 / 6.700 |
| buses: straight samples with body off carriageway (%) | 1.640 | 0.750 | 2.900 / 2.700 / 0.600 / 1.300 / 0.700 | 0.500 / 1.000 |
| frame time p50 while counting (ms) | 59.0 | 65.3 | 65.4 / 61.6 / 52.4 / 63.6 / 52.1 | 69.5 / 61.2 |
| frame time p99 while counting (ms) | 158.3 | 141.5 | 215.6 / 136.2 / 115.9 / 239.2 / 84.4 | 148.6 / 134.4 |
| cars shaking (% car-time) | 0.897 | 0.801 | 0.530 / 1.057 / 0.914 / 1.315 / 0.669 | 1.453 / 0.149 |
| car jumps / car-min | 0.499 | 0.428 | 0.679 / 1.023 / 0.070 / 0.348 / 0.376 | 0.552 / 0.303 |
| walkers astray in road (% moving) | 4.669 | 3.622 | 2.258 / 3.834 / 4.399 / 3.892 / 8.962 | 4.551 / 2.693 |
| walkers backwards (% moving) | 0.219 | 0.324 | 0.248 / 0.214 / 0.216 / 0.229 / 0.188 | 0.351 / 0.297 |
| walkers in road off a mapped crossing (% moving) | 16.4 | 16.0 | 14.7 / 14.0 / 15.2 / 13.1 / 24.9 | 16.7 / 15.3 |
| passing parked cars with under 0.2 m (%) | 38.5 | 40.9 | 51.1 / 31.0 / 35.9 / 28.8 / 45.5 | 48.4 / 33.3 |
| lane audit: city lane vs painted lane middle over 0.5 m (%) | 93.8 | 4.216 | 93.8 / 93.8 / 93.8 / 93.8 / 93.8 | 6.351 / 2.081 |
| lane audit: within 0.25 m (%) | 5.358 | 93.0 | 6.183 / 6.183 / 4.120 / 6.183 / 4.120 | 89.0 / 97.1 |
| lane audit: samples compared | 2019.0 | 3241.5 | 1019 / 1019 / 3519 / 1019 / 3519 | 4897 / 1586 |
| lane audit: city lane on a painted line (m) | 2047.0 | 152.5 | 1079 / 1079 / 3499 / 1079 / 3499 | 289 / 16 |
| lane audit: city lane within 1 m of an island (m) | 11.6 | 19.5 | 6 / 6 / 20 / 6 / 20 | 33 / 6 |
| heap after GC (MB) | 2193.0 | 2202.0 | 2178 / 2037 / 2511 / 1842 / 2397 | 2570 / 1834 |
| frames at the end (6 s): fps | 16.0 | 13.8 | 15.7 / 15.8 / 15.2 / 14.1 / 19.2 | 13.9 / 13.6 |
| frames at the end (6 s): p95 (ms) | 93.3 | 108.3 | 99.9 / 100 / 83.4 / 100 / 83.4 | 100 / 116.6 |

**Following the painted lanes** (what the owner asked about):

- cars were a steady 1.13 m off the middle of the painted lane with the map off (10% within
  0.5 m) — the sim's lanes and the paint's lanes were two models; on, 0.11 m (94% within 0.5 m);
  taxis the same (1.07 m → 0.08 m);
- the lane audit (every sim lane against the painted lane middles along the drawn streets): sim
  lane more than 0.5 m off the paint 93.8% → 4.2%; lane laid on a painted line 2,047 m → 153 m;
- cars' centres off the drawn carriageway 2.2% → 0.15%; under way over the kerb 1.3% → 0.4% of
  car-time;
- buses: body off the carriageway while turning 7.7% → 4.6% (bar ≤ 10%), straight 1.6% → 0.8%;
- queues move off sooner: mean lag 4.8 s → 3.6 s, move-offs over 3 s 34% → 22%.

**Not better, or worse, with the map on:**

- **stalls over 30 s: 11.9 → 21.6 per 100 car-minutes** (every on run measured across the rounds:
  13.6, 31.7, 9.6, 42.1, 31.4, 11.8; off: 11.0, 11.9, 1.3, 11.0, 24.2). The top reasons on are
  "the car ahead" and "red light"; not found in the time given. Spins 0.3 → 3.0 /100 car-min
  (most at one arterial dogleg, bends 94°/−89° over 4.7 + 5.3 m; the link rule above did not
  clearly remove them: on runs 3.3, 2.0, 1.9, 0.8, 1.7, 4.2);
- trips per car-minute and standing share are dominated by which streets the tracker followed
  (d-off-1: 0.64) and are not comparable here;
- walkers: on the drawn walk 84% vs 80%, "other ground" 5.6% → 11.2% in the round-d runs
  (rounds final/b/c on: 1.8–6.4%); astray in the road 4.7% → 3.6%. Mixed; see Left;
- frame time p50 59 → 65 ms, p99 158 → 142 ms, heap 2193 → 2202 MB, City load 145.6 → 145.5 s:
  no change beyond run-to-run noise (the map costs ~15 ms to read at load, warm-up 4 ms slices).

**Static checks** (`tools/dev/drawn_nav/static.js`, one load each, same drawn window;
`docs/traffic-audits/2026-12-18-drawn-nav-static.json`) — no traffic involved, so one run each:

| check | off | on |
|---|---:|---:|
| bike line inside the painted bike band (443 bands matched) | 46.7% | 93.2% |
| bike line, mean distance from band middle | 1.20 m | 0.28 m |
| walk line on the pavement as laid (1,724 street sides) | 87.3% | 87.6% |
| walk line in the road | 3.0% | 2.9% |
| approaches with a bar drawn whose first car stops 0–2 m short of it (18) | 0 | 8 |
| … stops past the bar | 18 | 10 (bars 10–30 m back; old line kept) |


## Round 2: the stalls and spins with the map on (2026-12-18, later)

Round 1 left long stalls (11.9 → 21.6 per 100 car-minutes) and spins (0.3 → 3.0) worse with the
map on. What the track.js episodes, and four new no-traffic probes, showed:

| suspect | how it was checked | found |
|---|---|---|
| the dogleg | track.js spins by place: 40 of the 51 spins recorded in round 1's on runs were at one arterial jog (4.7 m link, turns 94° / −89°), none off; `tools/dev/drawn_nav/lanes.js` jogs | **cause.** Read as pieces, a lane further out than the link is long goes backwards along the link and round again (the kerb lane there is 5.6 m out on the 4.7 m link): the car on it and the one behind were each in the other's way, and backed and went forward through two corners, turning on the spot. Off folds there too (8.7 m out, single file) but nobody stood in it |
| lanes squeezed together | `tools/dev/drawn_nav/lanes.js`: spacing of the lanes the map gives | **cause.** 42 of 1,436 neighbouring lanes (3%) under 2.5 m apart, the closest 1.2 m: moved onto the lines either side, two lanes came out on top of each other — two cars "in their lanes" side by side touching ("a car in the lane", "blocked"). The map's own lanes are never fitted closer than 2.5 m (`LANE_SPACING_MIN_M`) |
| routes keeping the old offsets | stats.js: in one run a fifth of the cars 1–1.5 m off the paint (the old model's offset) | **cause** of lane-following noise between runs: a route asked while the region round it was still being built kept "not known" for good (`drawnSeg` memo) |
| stop-bar positions | `tools/dev/drawn_nav/paths.js` stop lines on vs off at all 89 approaches | not a cause: none nearer the junction with the map on; 25 further back (mean 0.8 m) |
| queues overlapping the box / give-way geometry | `tools/dev/drawn_nav/conflicts.js`: every waiting car at its stop line against every other movement's path through 169 junctions | not a cause: 1 conflict on, 1 off |
| lane matching flipping / paths through junctions | `paths.js`: 170 live cars' paths ahead (160 m), on vs off: doubling back 26 vs 29, full circles 21 vs 24; on/off paths part by > 4 m for 4 cars | no difference on vs off apart from the jog |
| walkers standing in car paths | stall chains: "someone in the road" is not among the on runs' top reasons | not a cause |
| walkers on "other ground" | stats.js `other_where`: positions and errands; `static.js` walkers' own lines | **cause found**: walkers spread over the pavement as a share of the kerb-to-line distance (`LANE_SPREAD` 0.55–1.45); with the line now the middle of the walk as laid (further out where a planting strip lies between kerb and walk), the near third of them walked on the strip |
| the 3-minute window swap | every reader of the guest's tests | `tools/dev/traffic/audit.js` still held the first window; fixed. The sim's own hooks (module 30 `roadAt`, `kerbAt`, `islands`, `drawnNav`) already ask the region drawn now |

What changed (all behind the switch; off is as before):

- **Jogs** (`people.mjs` `jogsOf`/`jogOn`): a link under 8 m between two turns of more than 35°
  the opposite ways is driven as one S over 6 m either side — from the car's lane on the street
  before to its lane on the street after, never backwards; the link itself single file.
- **Lane spacing** (`drawn-nav.mjs` `lane_gap_m` 2.5): lanes moved onto lines that would bring two
  within 2.5 m are put back where the layout had them; if those are as close, the inner one is
  dropped. The bike lane's resplit also needs 2.5 m a lane.
- **Unknown stretches asked again** (`drawnSeg`): a stretch not known is asked again after 15 s,
  as the map does itself.
- **Walkers across the walk as laid** (`DrawnNav.walkBand`, `City.walkerLine`): spread over the
  walk's own width, 0.35 m in from both edges, no further out than its line is in.
- Measuring: `tools/dev/drawn_nav/paths.js`, `conflicts.js`, `lanes.js` (no traffic, on vs off in
  one load); stats.js records where walkers on other ground are; static.js checks the walkers' own
  lines; traffic/audit.js follows the current region.

### Measured, round 2

Same method as round 1 (one City load per run, real clock, one load at a time on the machine). Off: 5 runs (e-off-1..3, f-off-1..2); on: 5 runs of the fixed code
(e-on-2, e-on-3: jogs + lane spacing; f-on-2..4: also the stretch retry and the walkers' spread).
Off and on interleaved; the off code path is the same in every run. The builds include the
sidewalk worker's page changes (docs/137b) from f-on-1 on, in both modes alike. f-on-4 followed
only 85 car-minutes (its kerb and hop figures come from a handful of cars). Summary:
`docs/traffic-audits/2026-12-18-drawn-nav-round2-summary.json`; probes:
`docs/traffic-audits/2026-12-18-drawn-nav-round2-probes.json`.

| figure | off (5 runs) | on (5 runs) | off, each run | on, each run |
|---|---:|---:|---|---|
| City load (s) | 151.2 | 147.4 | 161 / 148 / 152 / 150 / 145 | 145 / 149 / 147 / 150 / 146 |
| car-minutes followed (track) | 447.3 | 375.0 | 507.4 / 560.2 / 367.7 / 451.6 / 349.5 | 486.4 / 436.0 / 84.8 / 362.1 / 505.9 |
| stalls over 30 s / 100 car-min | 19.2 | 19.4 | 5.715 / 29.1 / 24.2 / 22.1 / 14.6 | 19.3 / 28.0 / 13.0 / 19.3 / 17.4 |
| stalls over 60 s / 100 car-min | 2.636 | 5.520 | 0.000 / 9.283 / 0.816 / 0.221 / 2.861 | 8.635 / 7.339 / 4.717 / 4.143 / 2.767 |
| stalls over 120 s / 100 car-min | 0.036 | 0.288 | 0.000 / 0.179 / 0.000 / 0.000 / 0.000 | 1.439 / 0.000 / 0.000 / 0.000 / 0.000 |
| spins / 100 car-min | 0.347 | 0.440 | 0.000 / 0.179 / 0.544 / 0.443 / 0.572 | 0.000 / 0.229 / 1.179 / 0.000 / 0.791 |
| snaps near you / 100 car-min | 4.107 | 2.921 | 1.182 / 6.605 / 6.526 / 2.214 / 4.006 | 1.028 / 3.211 / 4.717 / 2.486 / 3.162 |
| hops near you / 100 car-min | 3.526 | 5.652 | 2.562 / 2.321 / 8.430 / 0.886 / 3.434 | 2.878 / 2.523 / 11.8 / 1.381 / 9.685 |
| under way over the kerb (% car-time) | 0.869 | 1.756 | 0.754 / 0.154 / 1.261 / 1.564 / 0.612 | 0.043 / 0.383 / 7.555 / 0.417 / 0.381 |
| queue move-off lag, mean (s) | 6.354 | 9.966 | 6.965 / 3.130 / 9.269 / 8.497 / 3.910 | 11.0 / 7.213 / 7.828 / 20.2 / 3.597 |
| queue move-offs over 3 s (%) | 39.2 | 37.5 | 43.3 / 26.6 / 50.0 / 44.7 / 31.2 | 21.4 / 21.4 / 71.4 / 50.0 / 23.3 |
| cars: mean distance from drawn lane middle (m) | 1.218 | 0.150 | 1.301 / 1.156 / 1.154 / 1.080 / 1.400 | 0.106 / 0.246 / 0.229 / 0.072 / 0.099 |
| cars: within 0.5 m of drawn lane middle (%) | 10.2 | 87.9 | 15.2 / 10.4 / 10.1 / 9.200 / 5.900 | 92.2 / 80.6 / 78.7 / 95.0 / 93.2 |
| cars: centre off drawn carriageway (%) | 2.780 | 0.440 | 4.200 / 0.600 / 0.200 / 5.100 / 3.800 | 0 / 0.200 / 0 / 0.900 / 1.100 |
| taxis: mean distance from drawn lane middle (m) | 1.559 | 0.156 | 1.170 / 1.208 / 0.977 / 1.256 / 3.183 | 0.080 / 0.547 / 0 / 0.086 / 0.067 |
| taxis: within 0.5 m of drawn lane middle (%) | 7.060 | 94.6 | 15.9 / 12.8 / 2.900 / 3.100 / 0.600 | 94.0 / 88.5 / 100 / 95.4 / 95.1 |
| taxis: centre off drawn carriageway (%) | 2.500 | 0.160 | 0 / 0 / 2.300 / 0 / 10.2 | 0 / 0 / 0 / 0 / 0.800 |
| bikes: off drawn carriageway (%) | 1.460 | 0.480 | 4.700 / 1.800 / 0 / 0.200 / 0.600 | 0 / 0.700 / 1.100 / 0.400 / 0.200 |
| walkers: on the drawn walk (%) | 83.8 | 82.2 | 83.6 / 82.9 / 84.1 / 84.9 / 83.7 | 82.2 / 83.9 / 81.9 / 79.7 / 83.2 |
| walkers: in road at a crossing/junction (%) | 6.120 | 4.700 | 6.100 / 5.100 / 7.800 / 5.900 / 5.700 | 4.600 / 5.400 / 3.500 / 5.400 / 4.600 |
| walkers: in road elsewhere, astray (%) | 3.920 | 4.560 | 4.200 / 3.900 / 2.200 / 3.400 / 5.900 | 4.100 / 5.800 / 5.200 / 3.800 / 3.900 |
| walkers: on other ground (%) | 6.160 | 8.540 | 6.100 / 8.100 / 5.900 / 5.900 / 4.800 | 9.000 / 4.900 / 9.400 / 11.0 / 8.400 |
| mean moving speed (m/s) | 4.055 | 4.964 | 3.089 / 3.348 / 5.944 / 3.999 / 3.896 | 4.574 / 3.679 / 7.085 / 5.167 / 4.314 |
| standing in the lane (% of under-way samples) | 68.2 | 57.3 | 66.0 / 77.4 / 70.0 / 63.2 / 64.2 | 75.6 / 74.8 / 20.3 / 53.9 / 61.8 |
| trips completed / car-minute | 0.164 | 0.076 | 0.110 / 0.054 / 0.459 / 0.115 / 0.084 | 0.052 / 0.060 / 0.093 / 0.106 / 0.068 |
| buses: turning samples with body off carriageway (%) | 10.8 | 5.960 | 11.9 / 6.600 / 11.1 / 12.5 / 12.0 | 4.300 / 8.000 / 5.700 / 3.000 / 8.800 |
| buses: straight samples with body off carriageway (%) | 1.340 | 1.160 | 1.100 / 1.700 / 1.300 / 1.300 / 1.300 | 1.000 / 2.300 / 1.100 / 0.500 / 0.900 |
| frame time p50 while counting (ms) | 69.7 | 64.4 | 80.4 / 79.2 / 44.2 / 67.8 / 76.7 | 64.6 / 72.4 / 51.8 / 63.6 / 69.7 |
| frame time p99 while counting (ms) | 243.1 | 163.1 | 361.9 / 190.1 / 234.2 / 178.6 / 250.6 | 124.5 / 267.2 / 93.1 / 113.9 / 216.9 |
| cars shaking (% car-time) | 0.747 | 0.622 | 2.022 / 0.400 / 0.062 / 0.795 / 0.455 | 0.049 / 0.280 / 0.999 / 1.658 / 0.125 |
| car jumps / car-min | 0.956 | 0.237 | 2.110 / 0.847 / 0.000 / 0.703 / 1.119 | 0.095 / 0.746 / 0.137 / 0.108 / 0.099 |
| walkers astray in road (% moving) | 3.628 | 3.849 | 4.132 / 3.826 / 2.795 / 3.955 / 3.433 | 2.267 / 3.480 / 6.389 / 3.470 / 3.637 |
| walkers backwards (% moving) | 0.337 | 0.279 | 0.164 / 0.342 / 0.188 / 0.466 / 0.523 | 0.336 / 0.266 / 0.290 / 0.301 / 0.202 |
| walkers in road off a mapped crossing (% moving) | 17.4 | 15.9 | 17.0 / 19.5 / 19.8 / 15.6 / 15.2 | 15.3 / 16.0 / 18.0 / 17.2 / 13.0 |
| passing parked cars with under 0.2 m (%) | 47.7 | 37.0 | 39.2 / 34.0 / 75.0 / 42.4 / 47.8 | 39.2 / 61.8 / 22.1 / 22.2 / 39.7 |
| lane audit: city lane vs painted lane middle over 0.5 m (%) | 93.8 | 4.630 | 93.8 / 93.8 / 93.8 / 93.8 / 93.8 | 6.329 / 2.081 / 6.329 / 6.329 / 2.081 |
| lane audit: within 0.25 m (%) | 5.770 | 92.4 | 6.183 / 4.120 / 6.183 / 6.183 / 6.183 | 89.3 / 97.1 / 89.3 / 89.3 / 97.1 |
| lane audit: city lane on a painted line (m) | 1563.0 | 170.2 | 1079 / 3499 / 1079 / 1079 / 1079 | 273 / 16 / 273 / 273 / 16 |
| lane audit: city lane within 1 m of an island (m) | 8.800 | 22.2 | 6 / 20 / 6 / 6 / 6 | 33 / 6 / 33 / 33 / 6 |
| heap after GC (MB) | 2134.8 | 2408.2 | 2213 / 2589 / 1844 / 1953 / 2075 | 2673 / 2477 / 2398 / 2442 / 2051 |
| frames at the end (6 s): fps | 16.8 | 14.8 | 15.9 / 10.2 / 30.1 / 15 / 12.7 | 13.6 / 12.4 / 17.6 / 13.6 / 16.8 |
| frames at the end (6 s): p95 (ms) | 113.3 | 103.3 | 83.3 / 166.7 / 50 / 100 / 166.6 | 100 / 116.6 / 83.3 / 100 / 116.7 |

- **Stalls over 30 s: 19.2 → 19.4 per 100 car-minutes** — no worse (round 1: 11.9 → 21.6). The
  off figure itself is higher than round 1's (the builds changed under both; same-build pairs are
  what compare). **Spins: 0.35 → 0.44** (round 1: 0.3 → 3.0); none at the jog in any on run.
- **Stalls over 60 s: 2.6 → 5.5** — still more with the map on, from a few long queues per run
  (a delivery van and a car each "blocked" by the other at one corner, a car
  waiting two minutes on a walker in the crossing, queues behind a light). Not tracked down; see
  Left.
- Lanes kept: cars 1.22 m → 0.15 m from the painted lane middle (10% → 88% within 0.5 m),
  taxis 1.56 → 0.16 m, lane audit 93.8% → 4.6% over 0.5 m off the paint, off the carriageway
  2.8% → 0.4%, buses' bodies off the carriageway while turning 10.8% → 6.0% (bar ≤ 10%).
- Frame time p50 70 → 64 ms, p99 243 → 163 ms, heap 2135 → 2408 MB, City load 151 → 147 s:
  within run-to-run noise (heap: 1844–2589 off, 2051–2673 on).

**Static checks, round 2** (`static.js`, one load each, the round-2 build): bike line inside the
painted band 46.7% → 93.2%; walk line on the walk 87.3% → 87.6%; **the walkers' own lines** (nearest
the kerb, middle, furthest out) on the walk **81.4% → 85.1%**; stop bars as round 1.

## Round 3: stalls over 60 s, walkers on other ground, a street of parked cars

What the long episodes and two more probes showed:

- **Cars beside parked cars** (`tools/dev/drawn_nav/clearance.js`: every drawn stretch with
  parking on its side, the kerb lane against where a parked car stands — the drawn kerb less half
  its width less the kerb gap, as `kerbSpot` puts it). Overall the drawn lanes already leave more
  room than the old ones (stretches where a car's body and a hand's room do not fit beside a parked
  car: 88 of 872 off, 42 on; for a van 796 off, 56 on). But on narrow streets with no parking
  lane painted — the street of round 2's f-on-4 among them: kerb 3.2 m out, the paint's lane middle
  2.2 m — the lane ran into the parked cars' doors and every car swung out a metre round each one,
  standing "making room" for oncoming cars. **Fix** (`people.mjs drawnLane`): where cars park on a
  side (the band drawn, or the map's parking as `LANE` has it), the drawn lanes are moved in to
  `LANE_PARKED_M` (3.3 m) from the drawn kerb, together, none over the middle by less than
  `LANE_MIN_PARKED_M` — the old rule, measured from the kerb as drawn.
- **A car waiting two minutes on a walker**: the car's look for "someone crossing" reaches
  `PAVE_M + 1` past the junction box onto the pavement; round 2 spread walkers over the walk's
  width from 0.35 m off the kerb, so walkers going along the kerb's edge round a corner were inside
  it. **Fix** (`City.walkerLine`): no nearer the kerb than 0.85 m (as near as the old spread came).
- **Walkers on "other ground"** (the clustered places from `stats.js other_where`, probed with
  the walkers' own lines on and off): the clusters are alleys and service lanes 4.4 m wide with no
  walk drawn (their lines on the same ground on and off) and the far sides of two wide streets,
  where the old lines reached 13–26 m out (into the road and buildings) and the drawn ones stay on
  the walk. No place was found where the map puts walkers on worse ground; the live difference
  is in who walks where during a run.
- The sidewalk worker's builds (docs/137b) changed kerbs in the runs measured here, on and off alike.

### Measured, round 3 (time-boxed: few runs)

Off: 3 runs (g-off-1, f-off-1, f-off-2; the off code path is the same in all). On: 2 runs —
g-on-1 (parked-car clearance; walkers still from 0.35 m off the kerb) and g-on-2 (all of round 3).
A third off run hung loading the page ("Building the streets: 1%" for 30 min, the machine at load
10) and was stopped; g-on-3 loaded but was stopped by kb_page at its 2,400 s limit with no figures. With 2–3 runs a side the
traffic-flow rows are not conclusive; medians are given beside the means.
Summary: `docs/traffic-audits/2026-12-18-drawn-nav-round3-summary.json`.

| figure | off mean (3) | on mean (2) | off median | on median | off, each run | on, each run |
|---|---:|---:|---:|---:|---|---|
| City load (s) | 151.7 | 144.5 | 148 | 144.5 | 146 / 161 / 148 | 145 / 144 |
| car-minutes followed (track) | 527.1 | 494.9 | 513.7 | 494.9 | 513.7 / 507.4 / 560.2 | 431.6 / 558.1 |
| stalls over 30 s / 100 car-min | 16.0 | 23.8 | 13.0 | 23.8 | 13.0 / 5.715 / 29.1 | 27.6 / 20.1 |
| stalls over 60 s / 100 car-min | 4.911 | 2.428 | 5.451 | 2.428 | 5.451 / 0.000 / 9.283 | 3.244 / 1.613 |
| stalls over 120 s / 100 car-min | 0.124 | 0.000 | 0.179 | 0.000 | 0.195 / 0.000 / 0.179 | 0.000 / 0.000 |
| spins / 100 car-min | 0.449 | 0.090 | 0.179 | 0.090 | 1.168 / 0.000 / 0.179 | 0.000 / 0.179 |
| snaps near you / 100 car-min | 3.829 | 2.234 | 3.699 | 2.234 | 3.699 / 1.182 / 6.605 | 2.317 / 2.150 |
| hops near you / 100 car-min | 3.315 | 7.738 | 2.562 | 7.738 | 5.061 / 2.562 / 2.321 | 11.4 / 4.121 |
| under way over the kerb (% car-time) | 0.529 | 0.534 | 0.679 | 0.534 | 0.679 / 0.754 / 0.154 | 0.371 / 0.698 |
| queue move-off lag, mean (s) | 5.239 | 5.322 | 5.623 | 5.322 | 5.623 / 6.965 / 3.130 | 4.781 / 5.863 |
| queue move-offs over 3 s (%) | 36.5 | 30.8 | 39.5 | 30.8 | 39.5 / 43.3 / 26.6 | 33.3 / 28.2 |
| cars: mean distance from drawn lane middle (m) | 1.187 | 0.435 | 1.156 | 0.435 | 1.104 / 1.301 / 1.156 | 0.446 / 0.424 |
| cars: within 0.5 m of drawn lane middle (%) | 11.4 | 71.1 | 10.4 | 71.1 | 8.700 / 15.2 / 10.4 | 66.1 / 76.1 |
| cars: centre off drawn carriageway (%) | 1.633 | 0.850 | 0.600 | 0.850 | 0.100 / 4.200 / 0.600 | 0.200 / 1.500 |
| taxis: mean distance from drawn lane middle (m) | 1.161 | 0.258 | 1.170 | 0.258 | 1.105 / 1.170 / 1.208 | 0.349 / 0.167 |
| taxis: within 0.5 m of drawn lane middle (%) | 14.8 | 81.7 | 15.6 | 81.7 | 15.6 / 15.9 / 12.8 | 73.2 / 90.1 |
| taxis: centre off drawn carriageway (%) | 0.233 | 0.050 | 0 | 0.050 | 0.700 / 0 / 0 | 0 / 0.100 |
| bikes: off drawn carriageway (%) | 2.367 | 0.450 | 1.800 | 0.450 | 0.600 / 4.700 / 1.800 | 0.900 / 0 |
| walkers: on the drawn walk (%) | 83.9 | 83.8 | 83.6 | 83.8 | 85.2 / 83.6 / 82.9 | 82.6 / 85.0 |
| walkers: in road at a crossing/junction (%) | 5.267 | 5.600 | 5.100 | 5.600 | 4.600 / 6.100 / 5.100 | 6.100 / 5.100 |
| walkers: in road elsewhere, astray (%) | 3.900 | 3.500 | 3.900 | 3.500 | 3.600 / 4.200 / 3.900 | 4.100 / 2.900 |
| walkers: on other ground (%) | 6.900 | 7.100 | 6.500 | 7.100 | 6.500 / 6.100 / 8.100 | 7.200 / 7.000 |
| mean moving speed (m/s) | 3.217 | 3.940 | 3.214 | 3.940 | 3.214 / 3.089 / 3.348 | 3.467 / 4.413 |
| standing in the lane (% of under-way samples) | 68.1 | 72.6 | 66.0 | 72.6 | 60.9 / 66.0 / 77.4 | 75.0 / 70.2 |
| trips completed / car-minute | 0.078 | 0.071 | 0.069 | 0.071 | 0.069 / 0.110 / 0.054 | 0.058 / 0.083 |
| buses: turning samples with body off carriageway (%) | 8.633 | 9.400 | 7.400 | 9.400 | 7.400 / 11.9 / 6.600 | 10.5 / 8.300 |
| buses: straight samples with body off carriageway (%) | 1.667 | 1.800 | 1.700 | 1.800 | 2.200 / 1.100 / 1.700 | 1.400 / 2.200 |
| frame time p50 while counting (ms) | 76.1 | 75.6 | 79.2 | 75.6 | 68.6 / 80.4 / 79.2 | 76.9 / 74.2 |
| frame time p99 while counting (ms) | 232.8 | 276.1 | 190.1 | 276.1 | 146.3 / 361.9 / 190.1 | 320.8 / 231.3 |
| cars shaking (% car-time) | 1.301 | 0.562 | 1.480 | 0.562 | 1.480 / 2.022 / 0.400 | 0.463 / 0.660 |
| car jumps / car-min | 1.239 | 0.972 | 0.847 | 0.972 | 0.760 / 2.110 / 0.847 | 0.677 / 1.266 |
| walkers astray in road (% moving) | 4.069 | 6.845 | 4.132 | 6.845 | 4.251 / 4.132 / 3.826 | 3.586 / 10.1 |
| walkers backwards (% moving) | 0.308 | 1.682 | 0.342 | 1.682 | 0.419 / 0.164 / 0.342 | 1.108 / 2.257 |
| walkers in road off a mapped crossing (% moving) | 17.0 | 18.0 | 17.0 | 18.0 | 14.5 / 17.0 / 19.5 | 13.6 / 22.3 |
| passing parked cars with under 0.2 m (%) | 34.3 | 24.2 | 34.0 | 24.2 | 29.7 / 39.2 / 34.0 | 34.9 / 13.4 |
| lane audit: city lane vs painted lane middle over 0.5 m (%) | 93.8 | 8.926 | 93.8 | 8.926 | 93.8 / 93.8 / 93.8 | 9.000 / 8.851 |
| lane audit: within 0.25 m (%) | 4.808 | 88.5 | 4.120 | 88.5 | 4.120 / 6.183 / 4.120 | 88.6 / 88.5 |
| lane audit: city lane on a painted line (m) | 2692.3 | 165.5 | 3499 | 165.5 | 3499 / 1079 / 3499 | 167 / 164 |
| lane audit: city lane within 1 m of an island (m) | 15.3 | 14.0 | 20 | 14.0 | 20 / 6 / 20 | 14 / 14 |
| heap after GC (MB) | 2456.7 | 2193.0 | 2568 | 2193.0 | 2568 / 2213 / 2589 | 2060 / 2326 |
| frames at the end (6 s): fps | 12.8 | 16.1 | 12.3 | 16.1 | 12.3 / 15.9 / 10.2 | 13.8 / 18.4 |
| frames at the end (6 s): p95 (ms) | 116.7 | 108.3 | 100.1 | 108.3 | 100.1 / 83.3 / 166.7 | 116.7 / 100 |

- **Stalls over 60 s 4.9 → 2.4** (medians 5.5 → 2.4); over 120 s 0.12 → 0; spins 0.45 → 0.09.
- **Stalls over 30 s 16.0 → 23.8** (medians 13.0 → 23.8) — worse in these runs; with off runs
  ranging 5.7–29.1 that is within the spread, but not shown equal. Round 2 (5 + 5 runs) had them
  level (19.2 → 19.4).
- **Passing parked cars with under 0.2 m 34% → 24%** (g-on-2 alone: 13%): the parked-car
  clearance.
- **Cars within 0.5 m of the painted lane middle: 71%** (round 2: 88%; off 11%). Lower because
  of the clearance: on streets where the paint's lane runs into the parked cars, the sim's lane now
  keeps 3.3 m off the kerb, as the old model did, a metre inside the paint (the street the tracker
  watches is one). Lane audit 8.9% over 0.5 m off the paint (round 2: 4.6%).
- Walkers on the walk 83.9% → 83.8%, on other ground 6.9% → 7.1% — level. But motion.js counted
  walkers astray in the road 4.1% → 6.8% and walking backwards 0.3% → 1.7% in these two on runs
  (round 2: 3.6% → 3.8%, 0.34% → 0.28%): not explained, two runs only.
- The sidewalk worker's page changes (docs/137b) and the paint worker's were being built into
  these runs, on and off alike; no change in the cars' or walkers' ground was seen that the on/off
  comparison would not share.


## Round 4: the stalls over 30 s, mined from the runs already made (no new runs)

Asked of the 13 existing track.js runs (on: e-on-2, e-on-3, f-on-2, f-on-3, f-on-4, g-on-1,
g-on-2 — 2,865 car-minutes; off: e-off-1..3, f-off-1, f-off-2, g-off-1 — 2,750). track.js keeps
only the stalls over 60 s one by one; for the 30–60 s ones it keeps what the head of each queue
gave as its reason at the 30 s mark (`why_stalled`), and that is what this is read from.

Stalls over 30 s per 100 car-minutes, by what the head of the queue waited for (mean of the runs;
`compare.py`'s new rows):

| head waited for | off | on | off, each run | on, each run |
|---|---:|---:|---|---|
| all | 18.1 | 21.9 | 24.2 / 22.1 / 14.6 / 5.7 / 29.1 / 13.0 | 19.3 / 17.4 / 19.3 / 28.0 / 27.6 / 20.1 |
| a light (red, amber) | 1.9 | 4.5 | 2.4 / 2.2 / 3.4 / 0.0 / 1.8 / 1.8 | 5.5 / 3.8 / 2.9 / 6.0 / 6.0 / 3.0 |
| a junction's order (giving way, clearing it, way out blocked, stop sign) | 1.2 | 2.2 | 2.2 / 0.7 / 1.1 / 1.2 / 0.7 / 1.6 | 1.7 / 2.4 / 1.6 / 3.4 / 1.4 / 2.9 |
| someone crossing or in the road | 1.1 | 1.6 | 3.0 / 2.4 / 0.0 / 0.2 / 0.7 / 0.2 | 0.3 / 1.6 / 2.3 / 0.5 / 3.5 / 1.3 |
| a car in its way, blocked | 4.6 | 4.9 | 5.7 / 4.4 / 4.0 / 0.8 / 8.7 / 3.9 | 0.6 / 5.1 / 3.7 / 11.5 / 4.9 / 3.9 |

(f-on-4, 85 car-minutes, is left out of the table: too short a run.) The total's difference
(+3.8) is inside the spread of either side; the one part of it that stands out is **the
light**: means 1.9 → 4.5, four of the six on runs above every off run. The junction's order is the
next (1.2 → 2.2). Someone crossing went to 0 in g-on-2, after round 3's walkers off
the kerb edge; the rest are level.

Where (the stalls over 60 s, whose heads are listed): with the map on, heads at a light that had
stood **55–92 s at it** — through a whole green — in five of the six on runs, at the junctions of
Lombard with Fillmore, Webster and Steiner (and Fillmore southbound at Chestnut in two); off, in
one run of six (f-off-2, Fillmore southbound at Chestnut). Vehicle kinds are the mix's (sedan,
economy, SUV, taxi, pickup). Most of those heads stood 12–13 m from the node, at the junction's own
line, not a drawn one further back; one (Webster southbound) 24 m back.

What held them through the green — the reasons in turn (`fleet.mjs` `Drivers.step`): a light that
is green lets the car on to the junction's claims, where it waits for anyone whose way through
**crosses** its own and came first. `crosses()` took two ways to cross where their paths come
within `CLEAR_M` (3.0 m). The old lanes of a two-way street were at least 1.7 m off the middle
(3.4 m apart) except on the narrowest parked streets; the lanes drawn are the paint's — a lane's
middle half its width off the centre line — and **19% of the Marina's two-way stretches with
cross-sections (41 of 215, among them Webster, Chestnut, Buchanan, Steiner, Francisco, Bay) have
their two inner lanes 2.7–3.0 m apart**. There every pair coming from opposite sides straight on
(or one turning right) "crossed": the two heads took the junction in turns — one waited for the
other to clear the box, then its follower waited for the first one's — about half a green each way,
so a queue that one green used to clear took two, and the head reads "red light" at the 30 s mark.
Webster and Steiner have such stretches by Lombard (four lanes of 2.93–2.95 m). Lombard itself is
two one-way carriageways there, so its own heads are not explained by this directly — only through
cross traffic still taking turns in the box when Lombard's green comes; the pairs on the finished
build will say (`stalls30`, below).

Checked and ruled out, for the 30 s stalls:
- **Drawn stop bars further back**: in node (a queue fed every 1.6 s at a light, 900 s, the line
  moved back 0, 3 and 8 m) the cars through were 512, 512 and 511 — the line's place does not
  change what a green clears.
- **The 3.3 m parked-side rule (round 3) making two lanes one**: `drawnLane` keeps the lanes of a
  way 2.5 m apart and the inner one 1.15 m off the middle — the old `LANE`'s own least — so it
  cannot put two lanes on one line, nor bring opposite lanes nearer than the old ones on those
  streets.
- **Give-way to walkers at drawn crossings**: "someone crossing" heads were 0 in g-on-2, once
  walkers kept 0.85 m off the kerb (round 3).

The change (`docs/city/fleet.mjs` `crosses`): two ways from opposite sides of a junction, neither
turning left nor U, cross only where their paths come within `OPPOSED_CLEAR_M` (2.2 m: two bodies
side by side, as they pass anywhere on the street). A left or U turn across the other way, ways
across each other, and two ways into the same street are as before. Kill switch:
`globalThis.__kerbsideOpposedPass1218 = false`. In node, two streams from opposite sides straight
through an all-way stop on a 9.4 m parked street (lanes 1.4 m off the middle), one car every 2 s
each way for 300 s: 63 cars through and 212 s "giving way" before, 104 and 0 after. It applies with
the map off too (the narrowest parked streets had the same fault there), so on/off pairs on the
finished build compare like with like.

Measuring, for the pairs run on the finished build: `tools/dev/traffic/track.js` now keeps up to 60
stalls over 30 s (`stalls30`) as well, each with what its driver gave as the reason second by
second while it stood (`why`), the same for the head of its queue (`head_why`), and where that head
stands against the junction ahead (`head_at`: kind, metres to its line, how far a drawn line put it
back of the junction's own, the turn it makes there). `compare.py` adds the rows above and, from
`stalls30`, what the heads at a light also stood for, and how many heads stood at a drawn line
further back, within 3 m of their line, and turning.

## Left

- **Round 4's change is measured in node only** (no City runs were allowed for it): the
  coordinator's interleaved pairs on the finished build are what will say whether the stalls at
  lights went back to the off runs' level.
- **Stall figures need more runs.** Round 2 (5 + 5): over 30 s level, over 60 s worse on. Round 3
  (3 + 2, after the parked-car and kerb-edge fixes): over 60 s better on, over 30 s worse on. The
  spread between runs of one mode (5.7–29.1 over 30 s) is larger than either difference; ten or
  more pairs on one build would settle it.
- **Walkers in round 3's on runs** (motion.js): astray in the road 6.8% and backwards 1.7% against
  4.1% and 0.3% off — two runs, not explained (the kerb-edge change moves walkers 0.5 m out at
  most).
- **Walkers on "other ground"**: level in round 3 (6.9% → 7.1%); round 2's 6.2% → 8.5% was not
  found to come from the map (round 3 text).
- **Where the paint's lane runs into parked cars** the sim now keeps clear of them (round 3), a
  metre inside the paint: the painted layout there has no parking lane though cars park. The
  paint itself (module 09's profile) is the other worker's; a parking band painted there would put
  the two back together.
- **The street network is still the map's.** Who meets whom, turn bans (`turn-rules.json`),
  signals (inferred from road class) and bike route choice (`Streets.bikeCost`, OSM `cycleway`
  tags) are unchanged; only where things are along and across a street comes from the drawing.
- **Only the Marina window is drawn.** The drive network covers the whole area (119 km, 9,059
  edges); every stretch outside the window has no paint and answers "none" (about half of all
  answers), and keeps the old offsets there.
- **Bus stops** are still placed from `muni-routes.json` / GTFS and snapped to the network's nodes
  (then settled on the drawn kerb, as before); the drawing has no bus zones to read yet. Buses
  drive the painted kerb lane and pull in to 1.45 m from the drawn kerb.
- **Stop bars**: only 18 of the 89 approaches measured into a junction of three or more ways have a
  bar drawn across them, and 10 of those bars lie 10–30 m back (another junction's bar, or the
  line read across a legend); the car stops at a bar only when it is within 3 m nearer / 8 m
  further back than the junction's own line, so those 10 keep the old line. Service vehicles still
  use `stop_line_m` (5 m) from the node.
- **Walkers**: the pavement line moved to the middle of the walk as laid, but the share of walk
  points on the walk barely moved (87.3% → 87.6% static): the old line, 1.6 m past the kerb, was
  already on it almost everywhere; the rest is where no walk is drawn (driveways, plazas, the
  window's edge). Walkers astray in the road did not improve measurably either.
- **Bikes in traffic**: no rider was sampled on a bike-lane street in any run (bike traffic is
  thin in the measured window), so the bike-lane figure is from the static check only.
- **The measuring tools follow the current guest.** `tools/dev/traffic/track.js`, `motion.js` and (round 2) `audit.js`
  asked the first region's carriageway after it had been replaced; their "over the kerb" and
  "off road" figures from before 2026-12-18 are suspect after the first ~3 minutes.
