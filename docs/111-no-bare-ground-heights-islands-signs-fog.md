# 111 · No bare ground in the street, a height for every building, islands confirmed, signs on the walk, fog and wind

2026-12-06. The owner's ask:

> make sure that the newest interiors are in production and that every building has its own height
> even if just LOD1 fallback height · see if you can confirm some of the leftover islands like
> crossreferencing different data sources … · keep optimizing especially far distance … · make sure
> fog is implemented as well as wind · make sure the sign implementation has gone through and the
> false ones are gone, real signs still there, 0 on the road, all on a drawn island or sidewalk ·
> little bits of gray keep popping up between road island shapes and near road dividers … I need to
> know why … i do not want any showing after the next deploy and you may not stop until that test passes

Another agent was rebuilding the sidewalk system on the same day (docs/110, PR #287). This round
keeps out of its code: the gap fill lives in a module file of its own.

## The grey bits in the street

**Why.** The grey is the hill itself: the bare terrain under everything (`nature_terrain`). Inside
the detail window the far tiles are clipped out (`tileDetailBox`). So wherever the surfaces laid
over the ground do not meet, nothing is drawn there but the hill. The roadway is laid from the
streets' centre lines (a ribbon per way, junction boxes). The pavements, kerbs and islands are laid
from the kerbs. They disagree in a few kinds of place:

- **Beside an island and along a divider.** The island's outline is rebuilt in a plain shape (docs/98),
  and the ribbons on either side are their streets' own widths.
- **At the foot of a kerb.** The kerb is where the city's curb lines say; the ribbon is where the
  centre line and the street's width say.
- **At a ribbon's end.** The page's own carriageway test (`insideCarriageway`) counts a round cap
  past each way's end as road; no ribbon draws it.

Module 18 already filled roadway gaps on a half-metre grid. It only took a gap shut in on every
side, and only cells whose centre was bare. A sliver narrower than a cell, or a gap open to a lot or
a yard, was left.

**The fix: something under everything, split between two materials.** Module 16b
(`16b-the-ground-under-the-road.js`) lays under-layers. Each shows only where nothing else is laid:

| Layer | Where | Height | Material |
|---|---|---|---|
| asphalt sheet | the page's carriageway: each street's centre line at its rendered width, + 5 cm | road top − 3 cm | the road's, in the road's own merge bucket (no new draw) |
| edge band and end caps | 0.4 m inside to 0.25 m outside each kerb line; a half disc at each way end, drawn round the circle (not inside it) | 5 mm, under every ground cover (lawn, yard, plaza win) | the road's |
| island band | 0.25 m either side of each island's outline (surveyed and divider islands) | road top − 1.5 cm | the island's concrete |
| walk fill | every pavement shape laid (`pavedSegmentGrid`): each segment widened 0.2 m all round, each corner ring triangulated and each of its edges laid again as a strip 0.2 m either side | 7 mm | the walk's concrete |
| kerbside band | the bare strip between the kerb line and whatever is laid beyond it, swept on a half-metre grid out to 3 m from each kerb and round each street's end | 7 mm (walk) or 5 mm (road) | walk where paving is nearer than the road, road otherwise |

So a gap between two materials is split between them: within a quarter metre of an island it is
the island's concrete, nearer a walk it is walk, the rest is road. Every layer is cut on the same
terrain grid as the road (`TERRAIN_REFINE_BY_SURFACE`), so it lies parallel to the road and cannot
come up through it. Bridges, decks and tunnels are left out (they have their own undersides).

On the City build (`kerbsideUnderRoad()`): 301 ways, 602 end caps and 262 island outlines in about
70–130 ms. In the walk fill: 104,891 pavement shapes, 38,780 of them laid late (see below), with
185,415 ring edges. In the kerbside band: 10,558 m² of walk and 31,098 m² of road. All of it is
sliced work, 8–17 s while the world loads.

The last specks the test found were all pavement edges the fill had not drawn:
- **Two 5 cm hairlines at street corners.** They lay between two corner rings of pavement traced
  edge to edge. A ring had no overlap with its neighbour, as the straight pieces had. Each ring
  edge is now laid again as a strip 0.2 m either side.
- **One 10 cm pixel at the edge of a raised tree island.** Tree islands and frontage setbacks are
  laid in module 18's ground pass, after module 16b and after the merge is flushed, so the fill
  had never seen them. The fill now remembers each shape it has drawn (`underFilled`). It looks
  for newer ones twice: just before the merge is flushed, and in the ground pass before the
  ground is tiled and lifted (`layLateWalkFill`). That is 38,780 more shapes: 104,891 in all.

**The test.** `kerbsideGapAudit(x, z, size, px)` takes a picture straight down. It draws only what
is laid on the ground: the hill and the far tiles are hidden, and everything that stands (buildings,
cars, people, poles, trees) is hidden too. The indoor cut (module 02, which takes the ground away
inside the house the walker is in) is turned off while it draws. The background is magenta. Every
magenta pixel is then asked what the page calls that spot, and any of these fails the test:
- road (`insideCarriageway`);
- pavement (`pavementSurfaceAt`, the exact shapes laid, not the coarse 1.5 m stamp);
- island (`surveyedIslandAt`);
- kerbside: bare ground within 1.5 m of a kerb line.

Ground under a building and pixels outside the region's detail window are left out.
`tools/dev/gap_audit/sweep.js` runs it in the City: it reaches the Marina's own page (an attached
region, `kerbside.activeGuest().window`), stands the walker on the road nearest each square, and
logs each square as it lands. `?underroad=off` builds the page without the fill, for the "before".

On the City (Marina) build, at 10 cm a pixel. Each figure is bare ground, in m², of the kind the
page calls that spot.

**Before and after, on the same 12 squares of 100 m** (x −1400 and −1300, z −1000 to −300).
"Before" is the page with `?underroad=off`: module 18's enclosed-gap raster is still in it.

| | road | walk | island | kerbside | pixels |
|---|---|---|---|---|---|
| before | 0.85 | 10.93 | 0 | 252.24 | 26,402 |
| after | 0 | 0 | 0 | 0 | 0 |

Most of the "before" is the strip at the foot of the kerb and the corner wedges. Some squares had
none of it at all (−1400, −400) and some 89 m² (−1400, −700).

**The whole region, after:** 72 squares of 100 m, x −1700 to −900 and z −1000 to −300, read 0 for
road, walk, island and kerbside, and 0 pixels. After main was merged in (#288, #291), 14 squares
read 0 again: x −1100 and −1000, and the two former specks.

`node tools/dev/kb_page.mjs --mode city --console --js tools/dev/gap_audit/sweep.js --eval
"await window.__sweep([[-1100,-800]], 100, 1000, 3000)"` runs one square. A failure lists its
pixels (`pixels`, the exact page points) and `kerbsideGroundAt(x, z).shapes` names the pavement
shape over a point and whether the fill drew it.

## A height for every building

`scripts/fill_building_heights.py --no-city3d --neighbours` fills every building still on a guessed
height:
1. from 3dfier's LoD1.2 (the city's lidar, per footprint): 351;
2. what is still left takes the median height of measured buildings of about its size nearby
   (`neighbour_lod1`): 294.

For step 2, "nearby" widens in four tiers until at least three measured buildings are found: 60 m
of similar size, 150 m of similar size, 150 m of any size, then 400 m of any size. The result is
held to what the footprint can stand (`MAX_SLENDERNESS`). Every one of the corridor's 16,217
buildings now has a measured or LoD1 height; none is left at the default:

| Height source | Buildings |
|---|---|
| DataSF lidar median | 12,478 |
| OpenStreetMap height | 2,821 |
| 3dfier LoD1.2 | 351 |
| neighbours' LoD1 | 296 |
| Overture | 147 |
| OpenStreetMap levels | 124 |

## The leftover islands

The islands file kept 142 rings that the city's curb survey closed but the aerial photograph could
not see as raised (`survey_unconfirmed`). The page drew one only where a light, a signal, a sign or
a crossing stood on it. `scripts/confirm_survey_islands.py` (with the pure judge
`smc.islands.confirm`) now asks three other sources about each ring:

- **The lidar (USGS 3DEP ground returns).** It fits a plane to the road in a band 0.6–3 m outside
  the ring. If the inside stands at least 7 cm over that plane, with half its points over 5 cm, the
  ring is a raised island. An inside within 3 cm of the plane is flat.
- **The city's street trees (DataSF).** A tree the survey records as standing in a median, inside
  the ring or within 1 m of it.
- **The streets' centre lines (OSM).** A carriageway's centre line running through the ring's
  middle means it is road. (A ring the lidar finds raised still stands: a median the line was drawn
  over.)

Result: 118 confirmed by the lidar, 2 by median trees, 12 rejected as flat (recorded in
`evidence_against`, not deleted), 10 unclear. Module 15 now keeps a ring with `confirmed_by` as it
keeps a photographed one (`surveyedIslandKept`).

## Signs: none on the road, all on the walk or an island

Module 20 stands every sign post on drawn paving or a drawn island:
1. A post the inventory put in a gap (a planting strip, a yard's edge, the road) is moved to the
   nearest paving or island within 6 m that is clear of the carriageway, any crossing and any
   building.
2. A street with no sidewalk drawn at all (much of the Marina's residential grid has none mapped)
   has nothing within 6 m. There the post keeps its own place if that is off the carriageway, or
   the nearest such place within 3 m, and stands on a small concrete footing: 0.5 m square, 3 cm
   proud of the road top (`sign_footing`). These are mostly STOP signs at corners; dropping them,
   as the first pass did, took 83 real stop signs away.
3. One with neither is not drawn: it is not a street sign where the inventory says it is.

A post sharing a pole with others (an overflow plate) is snapped back onto the walk if its sibling
spot is not on it.

On the City build (the Marina region's own `kerbsideSigns()`):
- 68 posts moved onto the walk or an island;
- 82 on footings;
- 1 dropped;
- 11 records not standing (obsolete, provisional, tow-away; docs/108);
- **0 on the road, 0 off the walk, an island or a footing, 0 on a crossing**.

## Fog and wind

`docs/sf-fog.mjs` (pure, tested) gives San Francisco's own fog on the game's date. Each day is foggy
or not as a whole, drawn from the date, so every player has the same fog on the same day.

- **The marine layer (advection fog), June to September.** On 42–62 % of days. In through the Gate in
  the evening, thickest at dawn, burnt off by about one in the afternoon.
- **Radiation fog, November to February.** A few days a month, thickest at dawn, gone by mid-morning.

Visibility runs from 1.6 km in the lightest fog worth drawing to 140 m at full density. Rain clears
it. When fog is in, the sky takes more haze (turbidity and Mie up, Rayleigh down) and the sun and
moon dim. Module 21 pulls the scene fog's far distance in to the visibility near the ground, and lets
it go again between 250 and 450 m up.

The sea breeze: an afternoon west-north-westerly, peaking about 16:00, from about 1 m/s extra in
January to 5 m/s in summer. It is added to the weather's own wind and turns it toward 290°. Trees and
rain read it (`globalThis.kerbsideWind`, foliage-motion.mjs).

## Interiors in production

Nothing to deploy: the page reads its interiors from the store, newest run first
(`STORE_INTERIOR_RUNS`: interiors/v3, then v2, then the first run). The v3 run on 12-05/06 put 71 of
82 Marina shops and restaurants into interiors/v3. Of the 367 homes still without a fitted interior,
16 fitted. The engine's layouts still fail most of these narrow houses: an oversized wet room, or no
reachable sofa, dining set or bed. A house that did not fit keeps its earlier run's interior
(`--keep-older`).

## Far draws

Measured in the City at a walking view (`draws` probe: every mesh's `onBeforeRender`, by distance
band), the draws past 200 m are mostly the buildings' merged tiles, the walk's tiles and the
storefronts. Two cuts this round, neither of which changes a pixel the walker can see:

- **Empty instanced meshes are not drawn.** three.js r160 still issues an instanced mesh with no
  instances: it binds the program and uniforms and makes an empty instanced draw, in the view and in
  every shadow pass. The taxi signs with no taxi out, an event's props between events and the
  living city's parts with none in use were 69 such meshes at the test spot. While the renderer
  draws, an instanced mesh with `count` 0 now reads as hidden (module 00). At every other time `visible` is
  what the page set, so code that reads it to decide its own updates is not changed. After: 0
  empty draws.
- **Storefront lettering is culled by distance.** Each sign's lettering and board is a draw of its
  own material, and past 400 m a shop sign is under a pixel tall. They now have the street signs'
  range (`DETAIL_RANGE_M.storefront_sign`, 400 m, scaled by zoom as every detail range is). At
  the test spot that was 184 sign meshes past 400 m. The fronts' walls, doors and glass are not
  culled: they fill the openings cut in the facade, and a far building would show holes.

Merging the far storefront fronts and walk tiles across buildings into one mesh per material
would save more. It is left: the fronts are mounted per building (the street sign toggle and the
window shells reach into each one), and the walk tiles are the sidewalk system's own.

## What is left

- 351 of 367 homes still have no fitted v3 interior: the layout engine's narrow-house failures.
- 10 surveyed islands are unclear on all three sources.
- The "kerbside" bare ground in the audit is lots and yards meeting the street without a walk. It is
  counted but not filled: it is not street.
