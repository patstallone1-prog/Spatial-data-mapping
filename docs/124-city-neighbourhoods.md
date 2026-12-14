# 124 — City mode in four neighbourhoods: the Marina, Cow Hollow, Pacific Heights, Russian Hill

City mode played in the Marina's box alone (1.6 km², Greenwich to the water, Lyon to Laguna). It now plays in four neighbourhoods:
- the Marina to Van Ness and Fort Mason;
- Cow Hollow;
- Pacific Heights to Bush;
- Russian Hill to Taylor.

This is step 1 of docs/94 B ("Cow Hollow and Pacific Heights first … it proves the moving window"), with Russian Hill added. This document covers:
- what was built and measured;
- the neighbourhood comparison tests;
- the plan for people moving between the neighbourhoods (no new NPCs were written).

## 1. Where the neighbourhoods are

`docs/city-neighbourhoods.json` (`tools/build_city_neighbourhoods.py`) is the map:
- Every street centreline in DataSF's street list (3psu-pn9h, PDDL) carries its SF Find neighbourhood (`nhood`).
- Cow Hollow has no outline among the city's 41 analysis neighbourhoods (it is part of "Marina" there), but every street in it is tagged.
- The map is a grid of 20 m cells. Each cell takes the neighbourhood most of its five nearest blocks are in; the nearest counts double.

| | Area (km²) | Box |
|---|---|---|
| Marina | 1.98 (water's edge included) | 37.7987–37.8095, −122.4493 to −122.4243 |
| Cow Hollow | 0.75 | 37.7953–37.8013, −122.4493 to −122.4241 |
| Pacific Heights | 2.00 | 37.7869–37.7986, −122.4482 to −122.4223 |
| Russian Hill | 1.06 | 37.7959–37.8086, −122.4252 to −122.4104 |

**City mode's area** is their box, held to the corridor region's own west and north edges: `KB_CITY_AREA_BBOX` = 37.7869–37.8095, −122.4475 to −122.4104 (module 00).
- The walker and the car stop at the edge of the four neighbourhoods themselves, not the box (module 30 `cityAreaHolds`, with a 40 m margin for a border street's far kerb). So Nob Hill and North Beach, which the box takes a corner of, are outside.
- `window.kerbsideNeighbourhoodAt()` names where you are, and the loading screen names it too.

## 2. The window that moves with you

**Why not all at once.**
- The Marina's box built in full holds 2.7 GB after a collection (heap 3.33 GB before it), 11.4 M triangles in view, and 133 s to build headless (measured 2026-12-13).
- The tab's hard line is about 4.1 GB.
- The four neighbourhoods are 5.8 km², 3.6 times the Marina, so they cannot all be built at once.
- Two Marina-sized windows cannot be held at once either. Explore's hand-over holds the old window until the new one is ready, which is why the first City build drops the old window before it starts.

**What City mode does now** (module 30, module 29):
1. **The first window** is built behind the loading screen:
   - the Marina's own box when you start there, exactly as before;
   - elsewhere, a 760 m square round you.
   - A Marina-sized first box in Russian Hill took 405 s to build headless and held 4.48 GiB, against the Marina's 167 s and about 3.3 GiB: Russian Hill's blocks are denser in buildings (1,935 a km² against 1,126) and trees. It dealt 20,940 residents and 28,075 vehicles, against the Marina box's 18,870 and 26,382.
2. **The next window.** You walk on with the first window drawn. Within `keepM` (170 m) of its edge, plus as far as you go while one is built, the next window is asked for (`cityWindowStep`, called where Explore's `checkDetailExpansion` would stream):
   - a 760 m square, led along the way you are going and slid to lie inside the area;
   - built beside the one you are in, which stays drawn;
   - swapped in when its shaders are compiled and its buffers uploaded (`compileAsync`, `preuploadWindow`), as Explore's hand-over is;
   - only an edge with more of the area past it asks for a window.
3. **Past the window** the simple city's tiles are drawn. `tileHeldByCity` hides them under the current window only (it hid them under the whole area before), so past the window there is the simple city and never bare ground.
4. **Starting point.** The page's first entry to City starts you at your spawn, else Chestnut and Fillmore. Before, the page's free view (over the corridor's middle, now inside the area) would have started you in Russian Hill.

5. **Sized by the heap** (`cityWindowSide`).
   - Two windows are held while one is swapped for the next, so the next one's side is what fits under the memory watch's aim (3.1 GiB). It uses what the last window cost a km², between 450 m and 760 m.
   - The first window's cost is taken as the whole heap over its area, which overstates it, so the first move out of the Marina's box is sized on the safe side.
   - Measured before this was in: a full 760 m window built beside the Marina box rose to about 4.4 GB with garbage, near the tab's limit. After the swap the heap fell back to 2.1–2.5 GB.
6. **A bug the first move found** (Explore's windows had it too).
   - Every world in the page (this one and each region drawn in it) wrapped three's shared `Object3D.prototype.add` around the one before.
   - A released window empties its names (`releaseModuleScope`), so the next `add` anywhere called `null.apply`. The landscape, the animals and the living city then failed every frame: 422 errors in the first walk.
   - Now one wrapper calls a list of each world's gates, and a released window takes its own off (module 27 `compileGateHooks`, module 29 `release`).

**Measured** (headless, `tools/dev/kb_page.mjs`; section 6 has the walk).

## 3. Data brought to the other three

Most layers were already corridor-wide: buildings, heights, roofs, kerbs and curb ramps, street paint, the parking census, lot lines, islands, fences, racks, furniture, storefront plans and names, home openings, room plans. These were the Marina's alone and are now the area's:

| Layer | Before | Now | How |
|---|---|---|---|
| Census ledger (households by tract) | 12 tracts: the Marina, part of Pacific Heights, none of Russian Hill | 30 tracts (29 profiled) covering every home of the four | `scripts/build_neighbourhood_profiles.py --fetch`; tracts in `data/neighbourhoods/city-tracts.geojson`, labelled by SF Find |
| Muni routes in the game | 12 lines, 217 stops | 28 lines (the 1, 2, 12, 19, 24, 27, 38, 45, 49, 8…), 919 stops | `scripts/build_muni_routes.py` reads the area's box |
| Real opening hours | 72 tenants matched (Marina places only) | 503 matched across the area | `scripts/build_opening_hours.py --overpass --atp 2026-12-05-13-32-33`; Overpass in place of a local OSM extract, 22 more chains' store finders |
| Junction and island confidence (docs/74) | the Marina's box | the four, with a summary per neighbourhood | `src/smc/facts/marina_confidence.py build(root, bbox)` |
| Tree crowns from every lidar depth | the Marina's box | the area | `build_sf_tree_survey.py reprofile --box=…` (section 4, tree crowns) |
| The server's map edge | the Marina's places (+900 m) | the four neighbourhoods' box | `tools/build_city_canon.mjs` adds the area's corners to `bounds`; `server/city/canon/marina.json` bounds [−2601, −1309, 819, 1211] |

**The server's bounds mattered.**
- Every command carries where you are, and `guard.mjs position` refused anything outside the canon's bounds ("that is outside the city").
- A player standing in southern Pacific Heights or anywhere in Russian Hill could not act at all.
- The canon's places are still the Marina's: a shop elsewhere is not yet a place of the game's (section 5).

## 4. The neighbourhood comparison

`tools/neighbourhood_parity.py` measures each neighbourhood from the same committed data the page draws from and writes `docs/neighbourhood-parity.json`. `tests/test_neighbourhood_parity.py` measures again and holds each neighbourhood to the Marina's coverage.

**Coverage** (a share of things that have their detail), 2026-12-13:

| Measure | Marina | Cow Hollow | Pacific Heights | Russian Hill | Held at |
|---|---|---|---|---|---|
| Buildings with a measured height | 0.988 | 0.941 | 0.968 | 0.961 | 95% of the Marina's |
| Buildings with a wall colour | 0.828 | 0.839 | 0.762 | 0.861 | 85% |
| Buildings with a facade reading | 0.788 | 0.809 | 0.782 | 0.847 | 85% |
| Buildings with an address | 0.978 | 0.969 | 0.978 | 0.964 | 90% |
| Buildings with a room plan | 0.984 | 0.980 | 0.984 | 0.991 | 90% |
| Homes with photo-read windows | 0.259 | 0.160 | 0.154 | 0.283 | 55% |
| Shops with a storefront plan | 0.948 | 0.912 | 0.940 | 0.982 | 85% |
| Shops with named tenants (OSM and Overture in all four) | 0.357 | 0.307 | 0.296 | 0.353 | 80% |
| Streets with the city's kerb lines | 0.998 | 0.998 | 0.994 | 0.990 | 85% |
| Streets counted by the parking census | 0.962 | 0.981 | 0.970 | 0.983 | 80% |
| Streets with a lot line | 0.916 | 0.998 | 0.999 | 0.992 | 85% |
| Junctions with curb-ramp records | 0.868 | 1.000 | 0.993 | 0.971 | 85% |
| Junctions at high confidence | 0.653 | 0.864 | 0.906 | 0.817 | 85% |
| Homes in a profiled census tract | 1.000 | 1.000 | 1.000 | 0.999 | 95% |
| Bus stops a game line runs to | 1.000 | 1.000 | 1.000 | 0.970 | 85% |
| **Pending:** `shops_opening_hours` | 0.257 | 0.078 | 0.155 | 0.365 | — |
| **Pending:** `shops_observed_front` | 0.309 | 0.131 | 0.086 | 0.012 | — |
| Street trees with a lidar-read crown | 0.208 | 0.174 | 0.122 | 0.124 | 55% |

**Heights.**
- The strict city match (DataSF's lidar median, ynuv-fyni) is 96% in the Marina but 64–73% in the other three.
- The rest of their buildings carry OpenStreetMap's height from the city's building import.
- Checked 2026-12-13 on 40 such buildings, picked at random: 39 sit on a DataSF lidar footprint, and the heights agree with its median to 0.27 m (median; p90 0.44 m). It is the same survey's height; the enrichment's footprint match missed them.
- So "measured" counts them. Re-attaching the DataSF heights in `scripts/build_building_enrichment.py` would make the record say so but not change what is drawn.

**Pending**, with what closes each (paid runs of 2026-12-13, section 7):
- `shops_opening_hours`:
  - Russian Hill is past the Marina; Pacific Heights is at 60% of it, Cow Hollow 30%.
  - Cow Hollow's Union Street boutiques carry few hours tags in OpenStreetMap, and All the Places covers chains only.
  - Google Places closes it: about 840 tenants are left to ask, at the project's quota of 100 a day.
- `shops_observed_front`:
  - 41 fronts of the three were read from photographs before the run was deferred.
  - Every shop front there already has an inferred plan carrying its tenant's name (the storefront-plan row), drawn the same way as the Marina's unread fronts.
  - Reading the rest is a later paid run, about $0.25 a front.

**Tree crowns.**
- Re-measured 2026-12-13 for the whole area (`tools/build_sf_tree_survey.py reprofile docs/sf-tree-survey <ept> --box=-122.4475,37.7869,-122.4104,37.8095 --fetch`): 2,144 crowns from the lidar for 14,543 surveyed trees.
- A crown is read where a tree has room to show one: half the way to the next tree has to be at least 1.5 m.
- Pacific Heights and Russian Hill plant 1.5–1.9 times as many trees per street km as the Marina, so fewer of their crowns are read. That is why this measure is held at 55%, not 60%.
- Trees without a crown read are drawn at their survey size class, the same way in all four.

**Density** (reported, not held: the streets really differ):

| | Marina | Cow Hollow | Pacific Heights | Russian Hill |
|---|---|---|---|---|
| Buildings per km² | 1,126 | 2,285 | 1,585 | 1,935 |
| Street km | 25.8 | 14.5 | 33.6 | 19.7 |
| Trees per street km | 75 | 97 | 143 | 111 |
| Street lights per street km | 19.4 | 9.9 | 24.4 | 12.8 |
| Bus stops per street km | 1.7 | 1.9 | 1.9 | 1.7 |
| Islands per junction | 0.74 | 0.46 | 0.09 | 0.16 |

**Not yet alike, and not a shared-data question:**
- **Shop and home interiors.** The Marina's homes and shops were fitted dressed rooms (docs/111, `run_interior_engine.py --homes`, `run_shop_interiors.py`). The others keep the rooms drawn at load (the inferred room plans above, 98% everywhere). Their fitting runs are long: about 30 h of homes at the Marina's rate. The Marina-only empty-shell reset (module 23 `emptyMarinaLegacy`) stays the Marina's until they have run.
- **The Marina's hand fixes** (islands, medians, Fillmore and Chestnut, docs/98–118) were rules, not data, and run everywhere. Their confidence (docs/74) is as high or higher in the other three.

## 5. People between the neighbourhoods (plan; nothing written yet)

**Today.**
- In City mode the living city is the first window's district, kept (module 30 `cityDistrictKey`).
  - Started in the Marina: the Marina box's 18,870 followed residents, 26,382 vehicles and 3,598 places, as before (docs/116 counted 19,332 on 12-07).
  - Started elsewhere: that 760 m square's people.
- Walking into Cow Hollow, Pacific Heights or Russian Hill draws their streets in full, but with no people of their own.
- The district is not rebuilt as the window moves. `buildDistrict` would add the new streets and places, but it also clears every driver's car (`district.drivers.cars.clear()`). That would empty the street in view and fill it again, against the close lock (docs/reality-lock).

**The shape of it.** Four district simulations, as docs/94 B planned:
- one per neighbourhood, each with its own roster, streets and books;
- only the one you are in and the ones that border it stepped person by person;
- the rest kept as counts by hour.

### 5.1 Each neighbourhood its own district

1. **Rosters by neighbourhood.**
   - `Roster` is seeded and saved by region name (`kerbside:city:roster:sf-corridor`).
   - It becomes seeded and saved by neighbourhood (`…:sf-corridor:Cow Hollow`), using `docs/city-neighbourhoods.json` to say which home is whose.
   - Residents come from the homes as now: `households.mjs` by census tract, and the census ledger now covers all four (section 2).
2. **Places and the canon.**
   - The server refuses a place it has no record of (`canon.mjs` "the city has no record of that place").
   - Each neighbourhood's places are dumped from a page that has built it (the harness in `tools/build_city_canon.mjs`) and joined into the canon.
   - The canon's bounds already cover the four (section 3).
   - Then `build_city_interior_envelopes.mjs` and `build_city_blocks.mjs` are run again, which gives Cow Hollow, Pacific Heights and Russian Hill their block fingerprints (outing rates).
3. **Density.**
   - `rules.json density.hotspots` names the Marina only.
   - Union Street, Fillmore between Jackson and Pine, and Polk get hotspots of their own from the same evidence the Marina's came from: the walkers counted on a busy block, and Caltrans and SFMTA counts on the corridors.
   - `busy` is taken per neighbourhood, not from where you spawned.
4. **Visitors.**
   - `visitors_max` (15,000) is a cap for one district. It becomes per district.
   - The 2,000 commuters are split by each corridor's real count (Lombard, Van Ness, Franklin, Gough, Divisadero, Broadway, California).

### 5.2 Stepping only what is near

1. **Three states per district.**
   - **Live:** each person stepped (today's `City`).
   - **Near:** bordering the live one. Stepped at the moderate and low tiers already in `detail.mjs`, with the same scan (`scanBegin`).
   - **Far:** counts by hour (at home, at work, out, driving), from the same day plans with no positions kept.
2. **Far to near.** When a district becomes near, its people are placed where their plan puts them at this minute: home, work, or on a leg of a trip at the fraction of the trip's time gone by. This is the same as `placeOnFoot` and the legs' time at load, so nobody is made up where you look.
3. **Cost.** At most three districts are stepped at once. That is about the Marina's people times 2.5 at the low tiers. Budget it with `tools/dev/npc_stress.mjs` before turning it on.

### 5.3 Commuting across a border

1. **A trip is planned on the whole map, not inside one district.**
   - The streets graph for all four is small: 8,130 nodes for the Russian Hill window alone, so about 25k for the area.
   - Build the four neighbourhoods' streets once from `docs/cells/sf-corridor-3d` at load (no geometry; the ways only, as `smc.facts.marina_confidence.load_evidence` reads them), not from the window.
   - `Streets` and `Drivers` then hold the whole area. The windows only decide what is drawn.
2. **Hand-over at the border.**
   - A person or car crossing from district A into B is moved from A's roster to B's live set, keeping their trip, leg and progress.
   - Done between frames, never while the person is within the close lock's 82 m of you and seen. A person seen at a border stays in A's books until out of sight.
3. **Jobs across districts.**
   - `employ` picks among 3 workplaces within 1,500 m of home.
   - Let it pick in any district: the Marina's residents work on Fillmore and in Pacific Heights' clinics, and Russian Hill's on Polk and Van Ness.
   - `staffing.mjs` `reach_home_m` (1,500) already allows it. The only change is that the candidates are all four districts' places.
4. **Gates.**
   - `pickGate` gates are the drivable ends at the edge of one network.
   - With one network for the four, the gates are at the area's outer edge: Lombard at the Presidio and at Van Ness, Bay and North Point at Columbus, California and Sacramento at Presidio Avenue and Van Ness.
   - Through traffic between them crosses the districts as one trip.
5. **Buses.**
   - `muni-routes.json` now holds the 28 lines through the four (section 2).
   - A bus is one trip across the area (transit.mjs already runs one bus per trip). Its riders board and leave by district, at the stop in that district.

### 5.4 Order of work

1. Ways for the whole area at load, and one `Streets` for it (5.3.1), with `Drivers` cleared never.
2. Rosters by neighbourhood, and the canon dump of all four (5.1.1, 5.1.2).
3. Live, near and far districts (5.2).
4. Hand-over at the border (5.3.2).
5. Jobs across districts, gates at the area's edge, and buses by district (5.3.3–5.3.5).
6. Hotspots and per-district density (5.1.3, 5.1.4).

### 5.5 Proof

1. A walk from Chestnut and Fillmore to Polk and Union with the people log (`tools/dev/npc_stress.mjs`):
   - nobody appears or vanishes within 82 m in view (the close lock's check);
   - the people on Union Street are Cow Hollow's;
   - a car followed from the Marina into Pacific Heights keeps its plate, driver and trip.
2. The neighbourhood comparison (`tools/neighbourhood_parity.py`) gains living-city measures per district: residents per home against the census, walkers on the busiest block at its busiest hour against the user's count (about forty), and through traffic on Lombard and Van Ness against Caltrans.
3. The frame recording at the same fps as the Marina alone, on the M4 Air.

## 6. Measured on the page

Headless Chrome, `tools/dev/neighbourhood_probe.js`, 2026-12-13, second run.

**How it was measured.**
- The walker was put down in each neighbourhood in turn: Marina, then Cow Hollow, Pacific Heights and Russian Hill, then the Marina again.
- For each, the probe waited for the window round it to be built and swapped in, and for any build beside it to finish.
- It then measured six seconds of frames, what was drawn, and the heap.
- It also ran the street gap test (docs/111) at three squares of 80 m within 150 m.
- Headless frame times are slower than a desktop's and vary from one run to the next. Read them against each other, not as the desktop's.

| | Marina | Cow Hollow | Pacific Heights | Russian Hill | Marina again |
|---|---|---|---|---|---|
| Window side (m) | 450 | 760 | 450 | 450 | 450 |
| Window built in (s) | 91 | 125 | 67 | 81 | 145 |
| Windows so far | 3 | 6 | 7 | 10 | 13 |
| Frames a second | 25.1 | 25.8 | 34.7 | 25.6 | 15.6 |
| p95 frame (ms) | 50 | 67 | 34 | 50 | 100 |
| Worst frame (ms) | 67 | 67 | 50 | 67 | 217 |
| Triangles drawn (M) | 6.37 | 8.21 | 4.41 | 4.09 | 6.71 |
| Draw calls | 656 | 875 | 351 | 390 | 682 |
| Heap (MB) | 2,226 | 2,883 | 2,387 | 3,682 | 2,971 |
| Bare street, walk, island or kerb (m², 3 squares) | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 |
| Bare ground of any kind, centre square (%) | 0.12 | 4.88 | 5.45 | 21.16 | 0.12 |
| Page errors | 0 | 0 | 0 | 0 | 0 |

**What the table says.**
- **The street surface is whole everywhere.** No square in any of the four had bare ground where the page lays road, pavement, island or kerb.
- **Bare ground of any kind** is ground with nothing laid on it: back yards, hillside gardens, open lots. Russian Hill's centre square (Hyde near Union) has the most because of its sloped gardens. This follows the place, not the build, and the Marina reads the same on both visits.
- **Frames and triangles follow the window, not the neighbourhood.**
  - Cow Hollow's window was sized at 760 m, the most the heap allowed at that moment. It drew the most and had the slowest frames.
  - The 450 m windows draw 4–6.7 M triangles.
- **The second Marina visit was slower.** It came after 12 swaps, and frames were measured while the heap was being trimmed.
- **The first run (before the door fix)** stopped the page after the tenth swap: a door's leaf had been taken off its hinge by a released window ("could not finish loading", `updateDoors`). Module 24 now drops such a door from the shown set. The second run swapped 13 times with no page errors.

**Open.**
- The heap reaches 3.9–4.1 GiB for a moment during a swap. The memory watch trims caches there ("emergency" in the log), and the tab did not run out in either run.
- Holding less while a window is built (dropping the old window's interiors and far tiles first) is the next step if it does run out.
- Build times of 60–145 s mean a walker at running pace reaches the edge before the next window is ready. The window is then drawn with the simple city past it, never bare ground.

## 7. Paid runs (2026-12-13)

**Google Places hours** (`scripts/fetch_google_hours.py`):
- Asks Text Search (Enterprise fields: hours and business status) for every named tenant without hours in the three, biased to 100 m round it.
- Every candidate is kept in `data/opening-hours/city-google.json`, so the pick (name agreement within 60 m, shared words within 30 m) can be re-run offline.
- `scripts/build_opening_hours.py` fills only tenants the open sources left without hours (`src: google:<place id>`).
- 120 asked, 31 with usable hours.
- **Quota.** The project's `SearchTextRequest per day` limit is 100. The script stops on 429 and starts where it left off. Run it again each day:

      SSL_CERT_FILE=<certifi> KERBSIDE_ENV=<main checkout>/.env.local PYTHONPATH=src .venv/bin/python scripts/fetch_google_hours.py --max-requests 100
      .venv/bin/python scripts/build_opening_hours.py

**Opus storefront readings** (the kerbfront lab, docs/69):
- The lab has a `city` area (`KERBFRONT_AREA=city`): the sweep, photos and pixel stages ran over City mode's box.
  - 2,451 storefronts; 603 in the three neighbourhoods with photographs.
- The reader's queue is the three neighbourhoods by docs/city-neighbourhoods.json, less the 53 fronts the Marina's runs already read (the old Marina box reached into Cow Hollow).
- 41 read (about $13), then deferred by the owner in favour of the inferred plans.
  - The published plans now have 143 read fronts, up from 119.
  - Two of the earlier 121 fell out because the root world was rebuilt since the last publish (the shells they were bound to changed).
- **Mapillary trap.** `/images?bbox=` answers 500 ("Checked 15000 images without finding 2000 inside the bbox") on busy tiles, even a few metres wide, when the limit is above what the tile holds.
  - Asking again with `limit=200` answers, and quartering a full page finds the rest.
  - Refusals are remembered for a day (`.failed` beside the cache), and the area's listing is held per process.
  - 57 tiles of 7 m were still left out.
- **Chain branches.** A reading is named by its business's slug, so Peet's in Cow Hollow wrote over the Marina's Peet's. Those were restored; a branch whose name is taken now gets the business id's tail.

