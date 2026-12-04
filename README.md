# Kerbside

A map of the walkable world, built from ordinary photographs and the city's own records.

Navigation systems know the roads to the centimetre and almost nothing about the three feet
beside them. This builds that missing layer — kerb height, footway width, surface, whether a
ramp is really passable — and renders the Bay Area's streets as a walkable 3D model you can
open in a browser: <https://spatial-data-mapping.vercel.app/> (Vercel builds the app pages and
serves `docs/`; see `vercel.json`). The same page carries **Kerbside City**, a life simulation
played in the Marina on that map, with its own server (`server/city`, `docs/city/`).

**Start with `HANDOFF.md`** (a working document kept beside the main checkout, not in git) for the
current state, how it is built and deployed, and every known bug and long-standing issue.

This repository is the whole project. The former `Curb-measurements` repository only ever held
built copies of `docs/`; its research code already lives here (`src/smc/curbmeasure/`,
`scripts/curbmeasure/`), and it is no longer published to.

## What is here

| Layer | Where | State |
|---|---|---|
| 3D reconstruction | `scripts/build_sf_corridor_3d.py` | The corridor as a walkable model, published to `docs/` |
| Imagery catalogue | `src/smc/imagery/` | 386,624 observations from four providers, deduplicated |
| Official records | `src/smc/official/` | SFMTA and DataSF: curb lines, right of way, footway survey, signs, curb zones, crosswalk inventory |
| Enrichment | `src/smc/enrich/` | Every frame placed on a street; pair graph, pose correction |
| Photo facades | `src/smc/facades/` | Walls rectified out of street-level frames; building colours sampled per footprint |
| Aerial lidar | `src/smc/lidar/` | Kerb and building heights from Entwine tiles, cross-checked against Waymo |
| Measurement | `src/smc/measure/` | Kerb height, footway width, cross slope, with uncertainty |
| Anchoring | `src/smc/mapping/` | PnP with covariance, retrieval, metric scale, confidence |
| Capture and device | `src/smc/capture/`, `src/smc/ingest/`, `tools/app_template.html` | Distance-gated trigger, journal, nightly batch, browser capture loop |
| Simulated world | `src/smc/carla_gen/`, `src/smc/render/` | The right-of-way simulator the measurement was calibrated on |

## The corridor

Marina through the Financial District, about five square miles.

- Carriageways drawn between the city's kerb lines, read every few metres along each way
  (1,639 of 1,728 street ways with kerbs nearby); the recorded right of way, the lane count
  and the room to the next street are fallbacks for the rest, and a right of way twice what
  the kerbs allow is rejected as another street's record (51 ways).
- Footways from the kerb outward, held to the building line, with a four-inch kerb tile that
  carries the city's curb paint on its own vertices, and a corner piece at every junction.
- Every street as measured cross-sections (`smc.facts.cross_section`): a station every 4 m
  with the two kerbs from the city's curb-line profile, the parking band from SFMTA's parking
  block faces (1,131 of 2,169 named street ways) or assumed where the map's lane count cannot
  otherwise close the width, the bike lane and its arrangement from the map, and the travel
  lanes chosen from hypotheses against width priors -- never a width divided by a count. 53,771
  stations: 78% resolved, 20% partial (the map's count and the widths disagree, or parking was
  assumed), 1.7% unresolved and painted with nothing. Lane paint, the double yellow, arrows
  and bike lanes are drawn from those bands and stop at every junction; crossings are painted
  kerb to kerb in legs, one each side of a median or refuge island (99.8% of legs end on a
  drawn carriageway; 34 crossings parted for islands; no mapped crossing displaced by the
  stand-in a sidewalk drawn through the junction gets); curb ramps with ADA dome pads.
- Medians from the lidar (`scripts/measure_medians_lidar.py`): 196 pairs of divided halves read
  every 5 m across the whole road; a raised plateau becomes island kerb lines (1,248 stations,
  300 lines), a painted centre a median line the kerb envelope alone reads (999 stations). A
  one-way street with one mapped footway is a half of a divided road only when its other half
  runs beside it.
- 24,603 official signs facing the road; 12,499 curb policy zones and 4,275 Color Curb Program
  assets painted in the five colours the city paints; bus zones in transit red.
- 15,985 buildings, 14,490 wearing a colour sampled from a photograph of that building, 220
  walls wearing the photograph itself; heights from lidar medians over 12,262 footprints.
- Two road tunnels (Broadway, Stockton) with mouths, cover and portal width read from the
  lidar and the city's kerbs; 142 stone and brick walls, 146 surface car parks with angled
  bays, courts, parks, street furniture, trees.
- Five miles of country round every region, from the map (`smc.terrain.perimeter`,
  `scripts/build_perimeter.py`): a 40 m grid classified land or water by flooding from the
  region's own water and the map's bay outline through walls made of its coastline, the map's
  lakes and lagoons as water outright, and a flooded body with the region's buildings in it
  refused as the leak it is. The page draws it as grass and sea beyond the survey, the
  region's edge eased down to it, and the map's bridge ways -- whole, so the Bay Bridge and the
  Golden Gate reach the far shore -- as decks at clearance height on piers. The other built
  regions stand in it as markers you can click. Not measured: the map, and the file says so.
- Corner pieces: 403 of the corridor's 1,738 were refused as "on the road" by their own two
  streets -- the stamped carriageway is a segment's average width where the corner is built
  at the node's, and every road ending at a node reached into every corner by its end cap.
  Only a third road's body across the wedge refuses a corner now; 1,604 laid, and the page
  smoke test holds the ratio.
- The terrain backdrop's triangles were wound facing down since the day the terrain came in:
  invisible from above, so the sea disc showed through every gap between surfaces as water.
  Wound up, double-sided, and a ray from above finds it (tested).
- The waterline is the lidar's, where the map's coastline is. The ground grid's low cells are
  returns off the water -- a sheet at one height, the tide the day it flew, -0.14 m here --
  and its shore was filled outward from the quays; both drew as dry land under a fixed water
  plane. `smc.terrain.waterline` reads the water surface from those returns, floods the grid
  from the seaward side of each coastline way (the wet side read from the returns, not assumed
  from the map's convention -- six of this corridor's seven ways run against it) and inside the
  closed water polygons, and writes the surface and the count into the grid's metadata; the
  page draws the sea at and under that surface and the backdrop as land above it, with an
  apron easing the grid's edge to the land plate instead of a cliff. Tested against the built
  grid: no building stands on water.
- A cycle track mapped as its own way (`highway=cycleway`, a road's `cycleway=separate`) is
  fetched and drawn as a track, and the road's lanes ease onto it: 2nd Street's green ran out
  at every such block. 44 tracks in the corridor.
- Paint and pads stand on the surfaces as drawn, not on the grid: after the streets are
  lifted, every vertex of a crossing's paint is set from the rendered road under it and every
  tactile pad from the rendered pavement (`settleOnto`), so a road that bulges between its
  vertices no longer rises through the zebra. A street with no kerb reading is no wider than
  the room between the buildings either side (`smc.facts.clearance`): 86 alleys in the
  corridor, Grenard Terrace among them, were drawn at a two-lane prior under their neighbours.
- Drawn to be walked, not just loaded. The page builds a frame at a time with its progress on
  screen (it used to hold the browser for half a minute and be reported "unresponsive"); the
  merged surfaces are cut into tiles the GPU can skip when they are off screen, the fine ones
  -- kerbs, lane paint, shopfronts, roof planters -- are dropped past the distance at which
  they no longer cover a pixel, and the resolution follows the measured frame time. On the
  machine it was measured on (Apple M4, 2048x1536): 3,900 draw calls and 27.6 M triangles a
  frame at 22 ms became 813 calls and 11 M at 6 ms; the scene is 15.5 M triangles, was 26 M.
  The console prints what was built and how fast it draws.

## Measured, not claimed

Every figure came from running the code. Where something is a bound or unproven, it says so.
The corridor-wide figures below are the `widthVsKerb` audit
(`scripts/audit_corridor_render.py`), held to a baseline in `data/sf_corridor/audits/` by
`tests/test_width_vs_kerb.py`, so a change that makes them worse fails.

- Rendered carriageway width against the city's kerb lines: median error 4 cm; 111 of 1,755
  ways are drawn more than 3 m narrower than kerb to kerb (was 190) and 24 more than 3 m wider
  (was 13). Divided halves, against the outer kerb and the lidar's median: median error 7 cm
  (was 1.13 m), 26 of 186 over 3 m (was 119 of 286). What remains wide is the Van Ness BRT
  lanes, whose OpenStreetMap line runs on the platform edge and reads no island of its own.
- Crossings ending on the kerb the model drew: 90.5% (was 59%: the end now walks back onto the
  drawn carriageway rather than stopping on the map's node); crossing ends standing at a corner
  where SFMTA's curb-ramp inventory has a ramp: 86.9% of 5,118 ends (237 at a corner with no
  ramp recorded, 431 where the inventory has no record); crossing legs ending on a drawn
  carriageway: 99.8%, with 10 of 2,596 falling back to the whole desire line; mapped crossings
  displaced by a sidewalk's stand-in crossing: 0 (was 39). Footway laid of footway asked: 91%. Kerb sides with
  no pavement at all: 2.5%. Streets drawn through a building facade: 96; buildings with two or
  more footprint corners on a carriageway: 780.
- Tunnel mouths where the lidar's cover over the road first reaches 3.5 m for two samples
  running (Broadway's east mouth is 40 m inside OpenStreetMap's way end: the first 26 m of
  "cover" there is the top of the approach cut's walls, not a roof); covered lengths 508 m
  and 256 m; headwall cover 2.7-13.6 m, all from the lidar. The floor of each bore runs
  between the road levels the lidar fitted at its two mouths, and Bush Street is drawn on
  the deck over the Stockton Tunnel's south portal with the mouth beneath it. Each bore is
  swept the whole way, with a walkway along each wall and lights at the crown, and the walker
  goes in one end and out the other; the open approach outside a mouth is a street between
  the walls of the cut the city's kerbs draw, held to the cut's road line where the terrain
  grid has no ground returns under the deck.
- Sidewalk width, three ways against each other on 6,141 footways: the city's two records
  (survey and segment) agree to 5 cm MAE; our aerial lidar, read as a run of ground from the kerb
  riser and bounded by the right of way (`smc.lidar.curb.walk_run`), sits 1.24 m MAE from the
  survey with a median error of -3 cm. The MAE is a tail, not a bias: the survey records the
  legal sidewalk to the property line and the lidar reads the paved one, and where trees,
  stairs and parked cars stand on the pavement the run stops short. The 0.35 m target was not
  met and is not reachable against a legal-width record; the lidar figure is reported as what
  it is. Kerb lines are delivered at 7 decimals (1 cm) and simplified at 2 cm, not the 10 cm
  and 6 decimals before.
- Terrain: the ground is a 2 m grid of the city's lidar ground returns
  (`scripts/build_terrain.py`, `docs/sf-corridor-terrain.bin`, 1,938,904 cells with
  returns, 1,486,601 filled from neighbours, the rest open water). Its accuracy is
  measured against 5,529,190 ground returns held out of the gridding: overall RMSE
  0.125 m, MAE 0.031 m, median 1 mm, bias
  0 mm; on the roadway (within 4 m of a centreline) RMSE 0.037 m,
  MAE 0.014 m, 90th percentile 2.6 cm; off the roadway RMSE
  0.146 m, MAE 0.038 m; by slope, under 5% RMSE 0.040 m,
  5-15% 0.052 m, over 15% 0.331 m (a 2 m cell
  straddling a retaining wall or a stair is where the tail is). Those are the grid's own error
  on top of the lidar's, which USGS states as about 0.10 m RMSEz for this collection; the two
  are independent, so the roadway ground stands within roughly 0.11 m RMSE of the true surface.
  Every street, pavement, kerb, crossing, building, tree and post stands on it; a building on
  the lowest ground under its footprint, a crossing on the line between its two kerbs.
- Aerial and Waymo ground lidar agree on kerb height to 1 mm of median (126 vs 131 mm).
- Kerb height from photographs: **not yet measured against the lidar**. The 13 mm figure quoted
  here until September 2026 came from a simulated run scored with an oracle matcher; the
  real-photograph benchmark (`data/curb_measurement/photo_vs_lidar_run.json`) ran on the twelve
  best-covered footways and paired no near-field kerb with a lidar slice. Position after
  anchoring: 11 mm from a GNSS prior of several metres, in the same simulated run.
- Match threshold calibrated on 344 real pairs: at 15 inliers no accepted pair is the wrong place.
- Meta-glasses resolution (1440x1080) matches as well as full resolution; the 720p stream halves it.

**Still guessed:** building materials and window patterns are procedural except the 220
photographed walls and the buildings whose facade fingerprint (`scripts/build_facade_fingerprints.py`,
read off their own photographs: glazing, texture, hue, storey rhythm) has been matched to the
closest of the renders the page has (`smc.facades.match`). 12,780 buildings fingerprinted
from frames that passed a view test (a frame has to have seen the wall, not the street beside
it: 11,902 views rejected), 12,711 colours re-sampled from those frames. The catalogue is
fitted to 39 walls labelled by inspection (`data/sf_public_works/facade_labels.json`):
leave-one-out 26 of 39 right, 14 of 18 at the 0.6 confidence the page draws from, so 5,413
buildings wear the render their photographs point to (stucco 1,791, concrete 1,781, glass
1,291, brick 268, metal 282) and the rest keep the die; unmeasured building heights are drawn desaturated; curb heights come only
from our lidar because no city record publishes one; the parking bands are the city's
policies plus a 2.3 m prior -- the estimator that measures them from parked cars in imagery
(`smc.measure.parking_band`) is written and tested and has no crawl feeding it yet, so
`crossSectionParkingMeasured` is 0 in the baseline; lane counts are the map's where it has
one and a width-prior hypothesis where it does not, with no painted-line detection behind
either; Broadway's twin bores come
from the width of its cut, not from a record; the tunnel's floor follows the ground less the
lidar's cover, so the bore is as deep as the hill is high, but its grade between the stations
where the cover was read is interpolated, not measured.

**Still open:** the anchoring front end is a correct engine with an empty tank — a reference
index only anchors captures taken from its own vantage. See `docs/07-status.md`.

## Any region, the same way

Every region the ingestion has built is published beside the corridor at `regions/<name>/`,
with a switcher in the page and a list on the landing page; `regions.json` at the site root
says which are built and what each stands on. Downtown Oakland stands on the lidar for its
kerbs (19,479 of 33,531 stations), kerb heights (1,109 streets) and roof heights (2,675 of
3,066 buildings): the first-riser reading is filtered along each way -- a reading over 0.6 m
from its neighbours' median is dropped (6,551 of 24,000, most of them a median island or the
far kerb) and the kept ones take a running median over five stations -- and both rules are
written into the profile file. What Oakland does not have yet: ground cover and trees (the
San Francisco pipeline stands on the city's parcels), building colours, parking, curb ramps.

`scripts/ingest_region.py <name>` builds a region from `data/regions/regions.json` through
the same stages the corridor went through -- discover, osm, terrain, imagery, official,
build, audit -- with a journal that resumes, and a capability vector found by probing the
sources (`docs/23-ingestion-at-scale.md`). Downtown Oakland was the first region outside
San Francisco: no municipal records, kerbs from the lidar, 3,066 buildings and 1,412
streets with cross-sections on class priors, and the page says which rungs it stands on.

## The same world in Unreal

`tools/unreal/export_tiles.mjs` runs the page's own build headless and writes the corridor as
343 glTF tiles of 250 m (25 M triangles, 502 MB; published as the `unreal-tiles-v1` release,
160 MB compressed and checksummed). `unreal/Kerbside` is the UE 5.4 project that imports them
(`Content/Kerbside/import_tiles.py`: Interchange import, Nanite, materials by surface name,
World Partition) with Epic Online Services configured from `.env.local`, never from git. See
`unreal/README.md`.

## Licensing discipline

- **Google data is flagged, not used.** Maps Platform terms forbid training or derived content.
  Providers carry a `commercial_safe` flag and an unsafe one warns at the call site.
- **Reference geometry stays reference.** OpenStreetMap and Overture are ODbL; they inform
  anchoring and the rendering and are never merged into the served facts.
- Waymo Open Dataset is non-commercial; anything derived from it inherits that
  (`data/waymo_sf/PROVENANCE.md`). The project is non-commercial.
- Anchor imagery defaults to [Panoramax](https://panoramax.fr).

## Layout, and the order things are built in

```
src/smc/          the library: everything that computes, importable and tested on its own
  imagery/        the observation catalogue and the region registry (data/regions/regions.json)
  official/       SFMTA and DataSF records, and the OSM stand-ins for cities without them
  terrain/        the lidar ground grid's water (waterline) and the country round the map (perimeter)
  tiles/          the visual tile tree: the quadtree, each depth's error, and what it carries
  facts/          what a street is: cross-sections, widths, clearance from the buildings
  ground/         ground cover from parcels, and what is road and what is not
  facades/        walls rectified out of photographs, colours and materials sampled from them
  lidar/ measure/ mapping/ enrich/ ...   the measurement and anchoring stack (see the table above)
scripts/          the builders, one per artefact, each a command with its own --help
tools/            publishing: the app, the landing page, the pages bundle, the contact sheets
tests/            pytest; behaviour, not the text of the code
data/             the sources and the derived tables that are kept (see .gitignore for what is not)
docs/             the published site (Vercel), Kerbside City (docs/city/), and the written record under docs/NN-*.md
unreal/ clients/  the Unreal world and the capture clients
```

A region is built in this order; `scripts/ingest_region.py <name>` runs it end to end for any
region in the registry and keeps a journal so it can resume.

| Step | Command | Makes |
|---|---|---|
| Fetch the map | `scripts/fetch_region_osm.py`, or the corridor builder's own fetch | `osm_ways.json` |
| Harvest the photographs | `scripts/harvest_region_observations.py` | the catalogue |
| Ground from the lidar | `scripts/build_terrain.py` | `sf-corridor-terrain.{bin,json}` |
| Kerbs, heights, portals from the lidar | `scripts/measure_region_lidar.py`, `measure_curbs_lidar.py`, `measure_tunnel_portals.py` | `official/*.json` |
| Ground cover, furniture, colours | `scripts/build_ground_cover.py`, `build_street_furniture.py`, `build_building_colours.py` | sidecars |
| The page | `scripts/build_sf_corridor_3d.py [--region <name>] [--reuse-osm]` | `sf-corridor-3d.{html,json}` and the shards; sets the grid's water (`smc.terrain.waterline`). The viewer's page itself lives in `src/smc/renderer/page/` (`shell.html` and the module parts `module/NN-*.js`, joined in name order) |
| The country round every region | `scripts/build_perimeter.py` | `sf-corridor-perimeter.json`, one atlas copied beside every built page |
| The Bay Area, coarse to fine | `scripts/build_tiles.py` | `tiles/` — one quadtree over the whole area, from the skyline down to the street, built from the regions themselves |
| Publish | `tools/build_app.py`, `tools/build_landing.py`, `tools/build_pages.py [--map-only --out <dir>]` | `docs/` |

Every builder reads what is beside its inputs and writes beside its page; nothing is fetched
twice, and a rebuild with the cached map (`--reuse-osm`) reclassifies rather than refetches.

## Running it

```bash
make install-dev
make check                                   # lint (ruff, configured once in pyproject.toml) + tests
make lint                                    # the pinned ruff over the scope pyproject.toml lists
.venv/bin/python scripts/build_sf_corridor_3d.py --reuse-osm   # rebuild docs/sf-corridor-3d.*
.venv/bin/python scripts/build_perimeter.py                    # the five-mile country round every region
.venv/bin/python scripts/build_tiles.py                        # the Bay Area as a tile tree
tools/build_all.sh                                           # build every page into docs/
python tools/build_deploy_pages.py           # the app pages, runtime-release.json and sw.js (not committed)
python -m smc.city --hours 6                 # Kerbside V2's city core on a synthetic district
# Deploy: merge a pull request into main after ruff, pytest and the render audit pass; Vercel's gate
# (tools/vercel/gate.mjs) then runs tools/build_deploy_pages.py and serves docs/. Direct pushes never deploy.
tools/shots/shoot.sh docs/sf-corridor-3d.html spots.json sheet.png       # photograph it before deploying
```

`python -m smc.adapters check` reports which credentials are set. Keys live in `.env.local`
(gitignored); only Supabase's publishable key ships in client code.

## Documentation

`HANDOFF.md` (beside the main checkout, not in git) is the current state of the whole project, with
the known bugs. `docs/README.md` indexes
the numbered write-ups (`docs/NN-*.md`, 01–97) by subject: the research, the dependency and
licensing audit, the build order, and a record of each piece of work. `docs/07-status.md` is the
August status record and is no longer kept current.

## Licence

MIT for the code. Data sources carry their own terms; see `docs/01-dependency-stack.md`.
