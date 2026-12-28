# 110 · The sidewalk as one system: one concrete, closed corners, hard kerb paint

2026-12-05/06. The owner's ask, with a plan for the look ("Sidewalk, Curb & Crossing Realism
Plan"):

> I want to unify the sidewalk into one complete coherent system … inferred sidewalk should look
> the same as normal just be tagged different and corners should be filled in all the way with 2
> meeting straight lines no missing chunks. also make sure curb edge paint like for parking goes
> up to the sidewalk squares outer line and down to the road fully covering the outside of the
> curb edge with paint. NO FADE OUT, HARD CUT OFF AT THE PAINT EDGE.

and to look at the other agent's findings on missing corners and the grey areas round kerb
islands (Fillmore & Bay), and fix those in the same system rather than as patches.

## What the pictures showed first

Looked at in the running page (City, the Marina, noon; `tools/dev/street_probe/`):

- The walk's squares were pale and even: no dirt, no age, every square clean.
- A crossing's ramp was a sheet of flat blue-grey (the walk's colour times 0.64), metres across
  at a wide corner: a second material beside the squares.
- Kerb paint was the kerb's vertices coloured: it faded out over the last triangle at each end.
- At some corners the ground was bare: either the low underlay sheet showing, in star-shaped
  wedges against the asphalt, or the terrain itself, a blue-grey patch among the squares.
- Fillmore's median was drawn straight across Bay Street (the other agent's finding: the
  survey's outline, lines 9184 and 9185, runs through the junction).
- The pads' domes were a picture with a highlight painted on one side.

## One concrete

Every surface of the concrete family is drawn by the one shader block (module 02
`NEAR_SURFACE.scoredColor`): walk, narrow walk, curb, apron, island. What differs between them is
a mode (squares jointed both ways, one pour, slabs along an island) and nothing else. Into that
block goes one **weather** (`NEAR_SURFACE.concreteWeather`, `weatherColor`), its layers each a
measure of their own, laid in the world's metres from fixed seeds (the same from every camera, in
every tile, on every visit; no picture):

| Layer | What it does |
| --- | --- |
| Age | a pour of several squares is new, established or old: lighter and cleaner, or darker, greyer, more marked |
| Dirt | blotches a hand to a stride across, more on old concrete |
| Staining | spots (gum, grime) in two sizes, irregular in outline, more on old concrete; a few spills metres across, a little brown |
| Moisture | the gutter side of the walk and the curb's top darker and uneven; pale mineral marks |
| Wear | the squares' own (worn middles), and dirt gathered either side of each joint |
| Cracking | a hairline across an old square now and then, its own wandering line |
| Aggregate | the sand and stone showing, close to |
| Roughness | dirt rougher, gum smoother, old concrete rougher: it reaches the sun's glint |

The palette moved a little warmer inside the range the owner's earlier review set (grey 73% of
squares, 0.60 to 0.73; buff 0.72 to 0.82).

The same concrete now covers what used to look like something else:

- **A crossing's ramp**: the walk's material and squares (carried across it by the world's
  grid), 7% greyer, as a newer pour is. Not a blue-grey sheet.
- **Inferred paving** (`inferred:paving`): the walk's colour exactly. It is told apart by its
  surface name and `basis`, never by its look.
- **The coarse tile's pavement** (what shows where no detailed walk is laid): the walk's picture,
  squares and weather.
- **Corner closings** (below): the walk's material, `basis: "inferred"`, `from:
  "corner_closing"`.

## Corners

A corner piece was laid only where a square one fits (two kerb lines meeting in front of the
junction on both legs, both cuts sound). Elsewhere both pavements were pulled back flat and the
ground between their ends left bare. `addPavementCornerClosings` (module 09) now asks every
wedge between two legs of a junction that has no piece and whose ground is bare: it joins the
two pavements' ends (as laid, or where one was not laid up to a cut, the end it would have had)
with the two kerb lines carried on to where they meet -- two straight lines and one corner --
or, where they do not meet in front of both ends, one straight kerb from end to end. Not on
another carriageway, not in a building, not on a surveyed island, not where pavement already
lies. `kerbsidePavementCorners()` reports the pieces, the closings and what is still open, with
the shape that was refused and why.

The **underlay** (the low sheet under the walk) no longer rides up through a roadway
(`underlayOffRoad`): its triangles wholly on a carriageway or in a junction's box are taken out,
and its corners that stand on a roadway are sunk 0.6 m, so a long triangle that runs out under
the road falls away beneath the asphalt. Stood on the ground at the road's height those rose
through it between their corners: the star-shaped wedges.

**A junction's floor** (`addJunctionFloors`): round every junction, ground that nothing else is
laid on and that is off the roadway is the walk's concrete, low (the underlay's height, under
every yard, plaza and park laid later), in metre cells. The last of this system's layers: what
the pieces, the closings and the frontage fill all leave is concrete, not bare terrain.

## Islands

`kbRingOutOfJunctions` (module 15, in the one island builder): a long survey outline whose
middle lies in a junction's box for three metres or more is cut square across at the box's
edges and the part in the box dropped; each piece keeps the lights and pads on it or by it.

## Kerb paint

`kerbPaintHard` (module 21): each kerb triangle a painted line's end falls across is cut square
to the line there, and every piece is then painted whole or left whole, with vertices of its
own. The paint covers the kerb's whole top (to the joint where the squares begin) and its whole
face down to the road, and ends in a line. A wide piece that only touches the line (a corner
slab's face) is not painted.

## Pads

`tactileDomes` (module 09): the domes are relief worked out a pixel at a time from the pad's own
UVs. The flank's facing bends the light, the dome throws a short shadow away from the sun
(longer with a low sun), dirt gathers round its foot and between the domes, its top is worn
paler, and the yellow differs a little from pad to pad. No dome is a mesh. Close to only.

## What was checked, and what was not

Checked, in the running page (Kerbside City, the Marina; headless Chrome with the real GPU,
`tools/dev/kb_page.mjs --mode city` with `tools/dev/street_probe/probe.js`; pictures looked at):

- **The concrete**: squares of differing age, blotches, spots, a crack and darker gutter sides
  are there at a walker's eye and from above, at noon and at 17:18; they do not swim as the
  camera moves between pictures of the same place.
- **Ramps** are the walk's squares, a shade greyer. No blue-grey sheet.
- **Kerb paint**: a red kerb (near page x -1097, z -821) and a yellow one (-1582, -270) end in a
  hard line across the top and down the face. One white triangle was seen inside a red stretch
  at a bend; the rule was widened for it (beside any stretch of the same line) and it is gone in
  the last run's pictures.
- **Pads**: the domes read as raised from above and at a low angle, lit and shaded by the sun.
- **Corners**: 153 square pieces and 9 closings in the Marina; the star-shaped wedges at the
  corner near (-1095, -821) are gone (the underlay's corners on a roadway: 1,033 sunk, 5
  triangles removed). 117 wedges were refused as on a roadway, 16 as in a building, 13 as on an
  island, 43 as already paved. The junction floors: 20,790 m2 round 69 junctions.
- **Islands**: 9 survey outlines cut out of junction boxes; Fillmore's median now stops at Bay
  Street's crosswalks on both sides.
- The page: no exception; shader programs 750 to 910 with **none refused**, the plain light on;
  the compile gate 481 to 492 gated, all compiled ahead, **none late**.
- Tests: `tests/sidewalk_system.test.mjs` (9 tests) and the suites the change selects.

**Not fixed, and whose it is.** The grey patch at Fillmore & Bay's south-east corner (about
-1475, -543; 8 by 6 m) is the coarse tile's *road* showing through a hole in the detailed road:
the page still counts it as carriageway, so neither the closings nor the junction floor lay
anything there. It is a road gap, not a pavement gap. The fences session is building a pass that
reads what is drawn and fills what is bare, and has taken that class (told 2026-12-06).

Not checked: a closing spiking into the roadway was seen once (before the straight-kerb
fallback) and not seen after, at the corners looked at -- the other closings were not each
looked at. Frame rate with the weather on against off (the load was heavy from another session's
runs; no clean measure). Overcast light and dense tree shade (plan section 9). Explore mode,
other regions, the desktop app and the headset build. Whether a walker stands right on a closing
(it is stamped as pavement; not walked).

## Not done (from the plan)

- Sun and shade calibration (plan section 3): the light itself was not changed. The concrete's
  roughness now varies, which the existing glint reads.
- Geometry at slab edges (bevels, chips, height steps between slabs: section 4), beyond what the
  shader already draws at joints.
- A gutter channel of its own with a sloped transition (section 5). The curb's face is streaked
  and its top darkened; the existing gutter pan (the waterworks layer) was not touched, and at
  one corner looked at it sits askew to the kerb.
- Weathering that knows where trees, buildings and foot traffic are (section 2E): only the
  gutter side is placed; the rest is by age and by chance.
- A dedicated test scene (section 9): the checks were made at real Marina corners.

## Files

- `src/smc/renderer/page/module/02-*.js` (weather, palette), `09-*.js` (closings, underlay,
  domes, tile pavement), `15-*.js` (islands out of junctions), `18-*.js` (inferred paving),
  `19-*.js` (ramps), `21-*.js` (kerb paint)
- `tests/sidewalk_system.test.mjs`
- `tools/dev/street_probe/` (`probe.js`, `plot.py`, `sheet.py`): pictures and mesh dumps of a
  spot in the running page

## The owner's look (2026-12-28)

`tools/dev/sidewalk_tuner` is a local page of sliders over the sidewalk's own recipe, looks only: the
squares' size, lines, turns and heights are locked, and a test holds that. The look the owner settled on
is in the page (`NEAR_SURFACE.walkLook`, module 02) and in Unreal (`SQUARES_HLSL`, `SQUARES_NEAR`,
`ground_setup.py`), one set of numbers that `tests/sidewalk_look.test.mjs` holds together: older, greyer
and a little darker; few tan squares, no lighter than the rest; more contrast in tone, less in colour;
bent cracks with more dirt beside them. Kerbs, islands, aprons and the gutter strip keep theirs.

A city already built takes it with `tools/unreal/refresh_sidewalk.py` (materials only, no import). The
distant copies hold a picture of the walks and have to be built again after it.
