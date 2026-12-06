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

The **underlay** (the low sheet under the walk) is no longer left under a roadway: its triangles
wholly on a carriageway or in a junction's box are taken out (`underlayOffRoad`). Stood on the
ground, those rose through the asphalt between their corners: the star-shaped wedges.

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

CHECKS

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
