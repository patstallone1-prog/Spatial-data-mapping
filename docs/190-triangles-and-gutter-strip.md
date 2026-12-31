# 190 · Triangles where the sidewalk turns, one gutter strip round each block

27 Dec 2026. The owner's ask:

> whenever the angle of sidewalk squares changes significantly for example at a corner and the squares
> start to go diagonal at that turn spot I want a triangular band of the same material shaders as the
> rest of the sidewalk also with lines every 3 feet along it but it will be a triangle going from edge to
> edge across the narrow side of a sidewalk then the squares on the other side can draw using its lines
> and stay straight to the road.
>
> the strip of ground along the sidewalk edge in the street needs to just wrap every block with smooth
> curved turns around the edge of a corner and continue the strip even where there is just crossing pad
> [...] make their texture darker and grainier with the same base as the sidewalk tiles and lie them at
> the same elevation as the street (where that strip is meant as a funnel for a storm drain keep it
> pitched down just clean up the edges so it curves in instead of hard cutting off at the edge forming a
> quarter circle against the sidewalk after the drain.

## The squares (`docs/walk-turns.mjs`, module 02 `walkGrid`)

A walk had one frame for its whole length, so past a bend its squares ran askew to the road. Now:

- A walk is cut into straight runs (`runsOf`): at a corner in its line of 12 degrees or more, and round a
  curve every few metres. Each run's squares are square to its own road. A run within 4 degrees of one of
  the city's street grids is laid on that grid from the world's origin, as before, so straight streets
  have not changed.
- Where two runs meet at 4 degrees or more there is a triangle (`turnOf`): its point on one edge of the
  walk, its long sides straight across the walk, one square to each run. One run ends in whole squares at
  it and the next is counted from it. Its own cuts, every three feet, meet the long joints on both sides.
- Two streets' walks at a block's corner get one the same way (`layWalks`). Streets square to one another
  need none. The point is on the house side or the kerb side, whichever makes the triangle open away from
  the walk it starts.
- One street's walk mapped as two, end to end (`butt_m`), is one walk: the next goes on in the last one's
  frame, or from a triangle where it bends. Each used to keep its own lines, and by a drain on Marina's
  west side they cut into one another in steps (seen in game, 2026-12-28). On the real walks (76 km) the
  places where a walk's squares change frame with no joint fell from 313 to 238; those left are mostly
  small cut-off corners and walks mapped twice over.
- Between two triangles the squares are drawn out or in by up to 18% so that whole ones fit.

It is done in the walk's shader (`turnPars`), so there is no new geometry and every surface laid there (a
corner's slab, a ramp's sides) takes it. The turns are rows below the cells of the map the shader already
reads: no new texture. A cell names the one or two turns nearest it, and four look-ups that eased one
cell's frame into the next are gone.

## The strip in the street (`src/smc/waterworks/renderer.mjs`)

It was laid street by street with corners apart, as a channel 3.8 cm deep, and broke wherever a sample
missed the kerb. Now:

- **One piece round each block** (`joinStrips`): the runs along the streets and round the corners are
  turned the same way round and joined end to end by a curve that lies where the road really stops, past a
  crossing's ramp or a bay in the kerb. Hard corners are rounded. It never crosses a street: where the
  road does not stop between two ends, nothing is laid.
- **Level with the street**, but for the dish at a drain (`dishDepth`): 5.5 cm down in front of the grate,
  over a 9 cm lip that comes round in a quarter circle to the kerb on either side. The grate is 14 inches
  across instead of 18, to lie inside that lip. The damp line to a drain stays inside the strip.
- **The walk's own concrete**, darker (`GUTTER_TINT`; judge it in the game's noon sun, which evens tints out) and in a coarser mix (`NEAR_SURFACE.kinds.gutter`,
  `concreteWeather.coarse`).
- Its width is as it was: 18 inches where the photographs show a pan, 8 elsewhere, eased from one to the
  other instead of stepping.

`kerbsideWaterworks()` says how many chains, closed loops and joins there are, and where a chain is open.

## Where two walks meet end to end

Walks, corner pieces and the closings between them are laid by different rules, each to where it takes the next to begin, and
many stopped up to half a metre short: a dark bar right across the pavement. Once all are laid, `layWalkJoins` (module 16b) looks
straight on from every walk's end; where pavement at its height starts again within 4.5 m and nothing but bare ground is between,
that ground is laid too, kerb and all. Never across a carriageway, a junction, a building or an island.
`kerbsideWalkJoins()` says how many and where.

## A square corner cut across

A walk's middle goes round a square corner aslant, and those few metres were a run of their own: the squares turned 45 degrees and
straight back, though both streets lie on one lattice. A piece of at most `cut_m` between two runs on one lattice, or at an end
that comes to another walk on it, now takes theirs: the squares run straight through. By the Marina's walks 74 of 405 turns were such.

## In Unreal

- **Squares** (`tools/unreal/pavement_squares.mjs`): Unreal is given a square's place at a triangle's corners, so the pavement is
  cut where the frame changes and each piece keeps one frame. Whose the ground is, is told exactly (`ownersOf`: the run a
  triangle was laid as, and only that run's own turns), where the page's shader knows it a 6 m cell at a time. By the Marina's
  real walks (76 km) that leaves 39 places where the squares change without a joint, against 238 in the browser.
- **The strip**: `ground_setup.py` gives it the kerb's pour in a coarser mix, darker (`COARSE_SHARE`), as the page does. When the walk's own look changes, set it again: in the noon sun the strip gives
  back about 0.4 to 0.55 of the walk's light. `COARSE_TINT` is the colour the strip has in an export, not `GUTTER_TINT`:
  worked out from the wrong one it came out paler than the walk.
- The damp line to a drain stays out of the export: three tenths dark over the strip in the browser, it was a hard black band in Unreal.
- **Holes** (`tools/unreal/pavement_holes.py`): where two walks go round a corner by different rules a piece between them may be laid by
  neither, and the bare base shows a foot down. Looked for from above in the finished tiles; closed level with the pavement round it.
  Soil with nothing over it is a bed and stays. The browser's city still has them.
- **Without a new export** (`tools/unreal/recut_squares.mjs`): a finished export's squares cut again when only the rule has changed, from
  the page's walks saved as JSON, with those holes closed. Give the patch a new `--name`: the importer keeps the models it has under an old one.

### The ground in the houses

A ground-only export builds no rooms, and the step that takes the ground out from over a house's floor
(`house_ground.mjs`, docs/147) read the floors off the rooms. So every ground laid that way ran on through
the shops and homes, and its squares fought the floor in the restaurants (the owner, 2026-12-28). It now
reads the floors a whole export wrote down: `tools/unreal/house-floors.json`, made by `house_floors.py` from
an export's `doors/`. Make it again after rooms are exported anew. An export that finds none of them stops.

## Where the city's squares stop

A square took every ground triangle whose middle lay in it. At the outer line of the city that left teeth, metres
long, with dark slits under them. `tools/unreal/city_edge.mjs` cuts the ground at that line, and only there: between
two of the city's 38 squares (`tools/unreal/city-tiles.json`) triangles stay whole. A new square goes in
`city-tiles-later.json`: the squares beside it were cut straight at that line and have the houses on it, so it meets them there.
