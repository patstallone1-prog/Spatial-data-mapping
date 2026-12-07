# 115 · Sidewalk fill that follows its edges, squares that do not curl, a room behind shop glass

2026-12-07. The owner's ask (the first two of four; the people and jobs are docs/116):

> there are weird patterned missing gaps in the sidewalk in some areas while others it is perfect
> ... they mostly seem to also all be in the same shape ... some strips of sidewalk are running
> over into the street or where they shouldn't and finally at odd edges where sidewalk squares
> wrap up they all curl into one point: just use smaller squares, triangles and rectangles ...
> paved the same way as normal squares so not every square has to curl in.
>
> storefronts are way too slow to come in, I was literally outrunning them just walking down
> Chestnut, and when they do load you just see wall ... it looks like half the window is blocked.

## What was found (overhead pictures of fifteen Marina street areas, then close-ups and plots)

1. **Teeth along house fronts and beside corners.** The strip between the pavement and the house
   fronts (`addFrontageFillSteps`, `addFrontageSetbacks`) was one square-ended slab a metre of
   street, each as deep as its own station found. Along a front at a slant to the street the
   slabs' ends stood out as a row of identical teeth; and each slab was laid half as long again
   as its metre "so no join shows", which put its overhang on top of pavement that was already
   there (a corner piece, a wider walk), a plate a few centimetres proud with a stepped outline.
2. **A stepped trench set in from the kerb.** A driveway's dip was begun at the roadway's own
   edge. Where the walk is drawn a little past that edge (a corner piece, a wide walk by a
   junction) the dip left the walk standing between it and the street.
3. **Squares curling to a point.** A walk whose line is not on one of the city's street grids for
   its whole length (round a bend, a kerb's return at a corner) took a frame a segment, so its
   squares turned with every segment and fanned in to the inside of the bend.
4. **Shop rooms arriving late.** A shop's room is built when you come within 26 m, four at a
   time, one every 400 ms: walking down a street of shops outruns it. Until it arrives the glass
   shows the flat inside face of the building's far wall.

## What changed

- `frontageStrips` (module 16): a strip's near and far edges are found at both ends of each metre
  and at its middle. Where they run straight the strip is one four-sided piece with slanted
  edges; where they jump (one house set back from the next) it is cut at the jump into
  square-ended pieces. Edges are found to a centimetre or two (`frontageEdge`), not to the
  probe's ten. A strip is marked as paved only once its whole street side is laid.
- A driveway's dip begins at the edge the walk is drawn to, up to 1.5 m out from the roadway's
  edge (module 19).
- A walk off the grid takes one frame for its whole length (module 02 `walkGrid.frames`): the
  street grid most of its length runs nearest, or with none within 20 degrees its longest
  segment's own. Its squares are laid straight and cut by the walk's edge.
- Shop rooms: within 46 m, nine at a time, one every 160 ms, the shops ahead of the way you are
  walking first (`docs/city/view.mjs` `SHOP_PREVIEW`).
- A stand-in room behind every front's glass (`drawBackdrop` in the storefront renderer): a floor,
  a back wall with a dado, side walls, a ceiling, a counter and shelves, tables and chairs in a
  place that serves food; up to 6 m deep and kept inside the footprint; laid out by the front's
  id; drawn unlit in indoor tones. It is hidden when the front's real room is shown and comes
  back when that goes (`kbShopBackdrop`).

## Checked

- Kerbside City at the Marina, headless, after the changes: loads with no exception (133 to 164 s
  over four runs). Pictures looked at before and after at the same spots: the corner by the stop
  line west of Fillmore on Chestnut (trench gone, a clean dip from the kerb; squares straight),
  the slanted front east of it (clean edges), the wide walks on Lombard (clean rectangles).
  Shop fronts on Chestnut and Lombard show their rooms.
- Tests: `tests/sidewalk_system.test.mjs` (the strip rule on a slant, a jump, and nothing to
  lay), `tests/storefront_body.test.mjs` (the stand-in room is behind the wall and inside the
  building; the loader's numbers and hooks).

Not done, and not checked:

- The thin white wedge lying along Lombard is the planted median's taper to a point (a median,
  not a sidewalk). It is as the data has it; left.
- A rule that stopped the fill at mapped car parks was tried and taken out: the outlines cut the
  wide walks in front of the Lombard motels into ragged pieces.
- Only the Marina was looked at. Frame rate with nine shop rooms was not compared with four (one
  run measured 33 frames a second with them).
- Walking the street by hand to judge whether rooms now keep ahead of a walker.
