# 135a — Islands: the transfer onto the islands built, and the audit (2026-12-16)

The owner on Fillmore Street, Chestnut north to Bay, through the Cervantes Boulevard and Alhambra
Street junctions (City, Marina):

*"There is a road divider triangle but I still see remnants left over from earlier: signs in the
street and chunks of pavement. There was also a bus stop that it cut through and didn't align
with."* And: *"write a program for transferring signage onto road islands where they are drawn,
including cleansing pavement remnants and aligning signs to face the correct traffic lane, as well
as road paint and bus stops … test the accuracy … first … Expect each problem to appear throughout
the map."*

## The audit first (tools/dev/island_audit)

`audit.js` runs in the page (kb_page `--js`). `report.py` prints the counts and the worst places.
`plot.py` draws one place from above:

- the lattice: road, island, off the road;
- the rings: green as laid, red as said;
- the pieces: magenta for pavement on the road, blue for paint on an island;
- dots for what stands, ticks for the plates.

It reads the page through `window.kerbsideIslandHooks()` (module 15): the islands built, the
rings they were drawn from, the roadway's tests, and every plate put up (`SIGN_PLATES_LAID`,
module 20).

**What is true at a point** (page metres):

- **Island.** On a shape laid (`KB_ISLAND_RINGS_LAID`: the islands built and the dividers), or
  under a raised top drawn there (surface `median`).
- **Road.** Not on one, and one of these:
  - on a carriageway, 0.25 m in from its edge;
  - in a junction's box;
  - on the asphalt the fill laid between the kerbs (module 16 `roadFillAreaAt`, new);
  - where an island was said to be and none was laid, beside the roadway.
- **Off.** Anything else.

In City only what is inside the area's boxes counts (`windowBoxes`).

**What is counted** (near an island = within 20 m of one, laid or said):

| category | what |
|---|---|
| `islands_not_drawn` | an island laid with under 60% of its area under a raised top drawn |
| `furniture_on_road` | an upright thing standing well on the road (0.3 m in) within 8 m of an island's ring. For a light, signal or pole, its shaft only (its arm reaches over the road on purpose). Overhead wires are not counted |
| `furniture_stale` | an upright thing where an island was said to be and is not |
| `pavement_on_road` | walk, kerb, underlay, gutter or median triangles well on the road (0.8 m in) within 6 m of a ring, or where an island was said to be. Split into `_seen` (walk, kerb, inferred paving) and `_low` (the underlays, which show only where nothing covers them) |
| `pavement_stale` | the same, where an island was said to be and is not |
| `paint_on_island` | road paint more than 0.3 m inside an island laid |
| `plates_on_road` | a plate whose post stands well on the road |
| `plates_misfacing` | a plate on an island (not a street name, a stop's flag or a ONE WAY) that faces none of the traffic beside it. Facing means its face's normal is within 60 degrees of a lane's oncoming traffic, for the first carriageway off the island in each of 16 directions within 9 m |
| `stop_pads_misfit` | a stop's island pad partly on an island and partly off, or turned more than 10 degrees from its kerb |

How it is run, before and after: one City load each, `--settle 5`, the same plots. "Before" is
this branch's base with only the measuring hooks added (the hooks, the plates' list and the fill's
area grid, which change nothing drawn).

## What was wrong, and where it came from

1. **Islands built and then not drawn: 7 in the City area.** The bus island at Chestnut & Fillmore,
   the stub on Bay at Fillmore and five more. Module 18 `settleStreetShapes` joins every walk and
   median piece into connected pieces. It takes out a piece standing apart in the roadway as a
   scrap. An island built among scraps of pavement where its evidence ring was (the low
   pavement, a crossing's landing, the fill's walk) made one piece with them. The scraps were
   most of that piece, so the island went out with them. Its bench, shelter, signs and lights
   then stood on the asphalt. This was the "signs in the street" and the bus stop at Chestnut.
2. **The space where an island was said to be and is not, beside the island built.** The
   carriageways and kerb grids are made before the island is built (modules 05 and 08), from the
   rings, and are never redone. So between the old ring's kerb and the island built is a strip
   that is no carriageway. Everything placed there by kerb rules stood in the road:
   - furniture snapped to "the nearest kerb" (the old ring's);
   - the kerb-side fill laid there as walk, because an island counts as paved;
   - posts kept there because the coarse pavement grid said "paved".
3. **Signs on islands faced across the street.** A plate with no measured bearing faces the nearest
   kerb (`furnitureBearing`): on an island that is across the lane, not toward the traffic in it.
4. **Bus stops.** A shelter was placed by the kerb rules only. On or by an island it was turned to
   the old ring's kerb and could overhang the island. A boarding island the city lists (`SI`) laid
   its own 18 m pad at the schedule's point, across whatever island was built there.
5. **Paint.** Words and stop boxes were claimed on the paint plan without the islands, and some
   lay under an island built.

## What is done (one rule for every kind, at each thing's last placement)

**Module 15, the transfer** (pure block `island transfer (pure)`, tested in
`tests/island_transfer.test.mjs`):

- `kbBuiltIslandAt`: the island built at a point (`SURVEYED_ISLANDS`, and the dividers laid).
- `kbRoadwayAt`: the roadway as the islands built leave it. That is a carriageway, a junction's
  box, the fill's asphalt (new), or where an island was said to be and is not — never an island
  built.
- `kbTransfer(x, z)`:
  - On an island: it stays, kept 0.45 m in from the kerb (`kbtInset`).
  - On the roadway: it goes onto the nearest island built, within 14 m where an island was said
    to be, or within 3 m anywhere else.
  - Otherwise it is the roadway's: the kerb rules take it.
- `kbIslandPlateYaw` / `kbtFaceYaw`: a plate on an island faces the traffic coming at it.
  - Near a nose (beyond 55% of the island's half-length from its middle): the lane whose traffic
    meets that nose first.
  - Elsewhere: the nearest lane.
  - A measured bearing already facing a lane's oncoming traffic (within 60 degrees) is kept.
  - Street-name blades, stop flags and ONE WAY plates read across the street and are not turned.
- `kbStopOnIsland` / `kbtFitRect`: a shelter or bench on or by an island stands wholly on it.
  - It goes along the island's nearest kerb, its back 0.2 m in, slid up to 12 m along to fit.
  - If it does not fit there, it is not put up there (the shelter falls back to a bench, as at a
    narrow pavement).
  - Where an island was said to be and is not, it is not put up at all.
- `kbtIslandStrips`: an island as rectangles for the paint plan.

**Where it is applied**:

- `furnitureAnchor` (module 19): signs, posts, benches.
  - Its kerb fallback refuses a kerb point on the roadway no carriageway covers (`kbStaleGround`:
    where an island was said to be, or the fill's asphalt).
  - So does `nearestGroundOffRoad`.
- `poleOffRoad` (module 21): lights.
- `addOfficialSignPlates` (module 20):
  - every post's final spot goes through `kbTransfer`; a post on the roadway with no island near
    goes to the nearest walk within 6 m that is not roadway, or is not put up;
  - every plate's yaw goes through `kbIslandPlateYaw`;
  - `signGroundHolds` is false where an island was said to be and is not.
- `onStopFlagGround`: false where an island was said to be and is not.
- `addTransitStops`:
  - shelters and benches go through `kbStopOnIsland`;
  - an `SI` stop with an island built within 6 m uses that island: no pad of its own, the shelter
    fitted on it, the pole on it;
  - a stop's painted box is not laid over an island built.
- The paint plan (module 21): every island built is claimed as fixed paint of the new kind
  `island` (docs/street-paint.mjs). A word or a box claimed under one slides along its lane or is
  not laid.

**At the source of the pavement**:

- **Islands are never scraps.** In `settleStreetShapes` a triangle wholly on an island built
  (within 0.15 m) is kept when the piece it is in is taken out as a scrap, and so is the island's
  kerb.
- **The pavement where an island was said to be and is not.** Walk, underlay and kerb triangles
  there, on the roadway, are cut in `settleStreetShapes`, on the pieces as laid before they are
  drawn. "On the roadway" means a carriageway, a junction's box, the fill's asphalt, or between
  two carriageways within 8 m. The cut needs the middle and two corners to be there. This is not a
  pass over the drawn scene: the one tried in docs/134 doubled City's load.
- **The kerb-side fill** (module 16b `layKerbsideFill`):
  - A cell beside an island in the roadway is road. Only a walk's own pavement makes it walk now;
    the island's paved record is marked `island` and skipped.
  - Beside an island (within 6 m), no fill is laid under the fill's asphalt at all.
- **The fill's asphalt is recorded** (`roadFillAreaAt`, module 16): each strip it lays, by 8 m
  cell. Before, only lines every 2 m were recorded (`filledAt`). The roadway between the kerbs
  that no carriageway covers (Fillmore's right-turn lane at Chestnut, the lanes round an island
  laid off its ring) was "off the road" to every placement rule.

**Not done: carriageway edges are not remade from the islands built.**
`recentreStreetsOnOfficialKerbs` (module 08) moves the streets' lines and widths before the
islands exist. Redoing it after the build would move every lane, kerb profile and junction box
already derived from it. Instead the roadway the edges leave out is now known
(`kbRoadwayAt`: the fill's asphalt and the said-but-not-built strip), and every placement rule asks
it.

## Numbers (City, Marina, 53 islands in the area's boxes; 361 rings said, 263 shapes laid)

One City load each, the same build steps. Before: this branch's base (9e1f34e86) with only the
measuring hooks (`kerbsideIslandHooks`, `SIGN_PLATES_LAID`, `roadFillAreaAt`), which draw nothing.

| category | before | after |
|---|---|---|
| `islands_not_drawn` | 7 (195.5 m2) | 4 (152.8 m2), see below |
| `paint_on_island` | 94 triangles, 4.3 m2 (crossing 39, bus box 33, STOP/bars 22) | 0 |
| `plates_on_island` that face no traffic (`plates_misfacing`) | 18 of 33 | 1 of 32 |
| `plates_on_road` | 5 | 0 |
| `furniture_on_road` (shafts) | 8 (posts 2, lights 2, trolley pole 1, meters 3) | 4 (meters 3, light 1) |
| `pavement_stale` | 502 triangles, 224.5 m2 | 76, 73.4 m2 |
| `pavement_on_road`, low layers | 1085, 380.6 m2 | 305, 84.0 m2 |
| `pavement_on_road`, seen layers | 402, 176.2 m2 | 402, 176.2 m2 (not changed: see below) |
| City load | 140 s | 140 s |

The transfer itself, counted on the page (`kerbsideIslandTransfer().stats`):

- things moved onto an island off the roadway: 6;
- moved in from an island's kerb: 40;
- left to the kerb rules as the roadway's: 1343;
- plates on an island checked: 39 (21 turned to face their traffic, 18 already did);
- shelters fitted on an island: 2;
- posts moved: 5.

**What is left, and why**

- **The four islands still "not drawn"** are Lombard Street's planted medians. They are the same
  four before and after. They are drawn as hedges in planters between the double yellow lines
  (seen from above at -1505,-218), with no raised top for the audit's raster to find.
- **The seen pavement on the road (402 triangles) did not change.** It is:
  - corner walks and crossing ramps reaching into junction boxes (118 at -1235,-795; 46 at
    -1255,-810);
  - the crossing ramp up the long island's north nose at Bay (-1480,-547);
  - gutters (76) and the inferred lots' asphalt (66), which only read as pavement to the audit's
    names.

  None of these is an island's remnant. The corner ramps are a corner-kerb question (the
  carriageway's capsule runs past the drawn corner) and are left for that work.
- **The one plate still facing no lane** is the school speed plate on the long median at
  -1496,-570. It is a measured bearing along the island; no lane is within 60 degrees of facing it.
- **The meters at -1235,-796** stand on the corner walk that reaches into the junction box (above).

## Pictures (scratch, not in the repo)

From above (`__top`) and at street level (`__obl`), before / after:

- Fillmore & Chestnut, the bus island:
  - before: no island; the bench and the stop's sign stand in the right-turn lane;
  - after: the island is drawn and the bench and sign are on it.
- Fillmore & Bay: the stub island east of the long median is drawn after; its light stood in
  the road before.
- Fillmore & Cervantes/Alhambra:
  - the bus box under the long median's south nose is slid clear along its lane;
  - the span pole that stood on the centre line where the old median ran is gone.
- The island at -1517,-700 (survey 4579, north of North Point) and the one at -1055,-622: no
  change and nothing wrong found.

## Running it

```
node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 5 \
  --eval "window.__islandAuditOpts = { near: 20, plots: [[-1470,-355,35]] }" \
  --js tools/dev/island_audit/audit.js > audit.json
python3 tools/dev/island_audit/report.py audit.json
.venv/bin/python tools/dev/island_audit/plot.py audit.json 0 plot.png   # (PIL)
```

The transfer has a kill switch for comparing: `globalThis.__kerbsideTransfer1216 = false` before the
page's module runs.

Tests: `tests/island_transfer.test.mjs` covers the pure block (insetting, a narrow strip, a
triangle's corner, travel, facing at a nose, in the middle and kept, fitting a shelter with a
slide and with no room, the axis, the strips).

## For later (seen, not done here)

- Cars parked across the walk at -1515,-590 (the Cervantes corner).
- A corner slab's arc at -1520,-588 reaches into the roadway.
- Corner walks and crossing ramps reach into junction boxes (-1235,-795; -1255,-810).
- Buses stop in a travel lane north of Bay (the 22's stop by the long median) and ask to be
  boarded from the pavement side.
- Plates off the islands still face the nearest kerb (`furnitureBearing`), which on a wide street
  is across the road from their traffic. The same facing rule (`kbtFaceYaw`) would serve them.
