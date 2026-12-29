# 176: Measured roofs joined to their houses

Only the top of a house is swapped; its walls stay (the owner, 2026-12-25).

- `tools/build_measured_roofs.py` reads the laser's faces (`roofs.json.gz`) and writes `docs/sf-corridor-measured-roofs.json`:
  2,738 buildings with a roof of their own, 0.05 m off the laser at the median, where a flat top was 0.66 m off.
- A roof is a few planes: a lean-to, gable or hip, with a level top or without. A house no one shape fits is cut along its own two
  ways into up to six `pieces` (a pitched front and a flat rear, a tile strip at the street, a stair's room).
- `eave_m` is where the walls end. A front fitted to a photograph and a shop keep the height they were drawn for, and no front is
  cut more than 1 m under its own roof's edge.
- `flat` marks a flat roof with steps: it keeps its parapet.
- `measuredRoofGeometry` (module 12) closes every roof over the walls: slopes are cut where they meet the wall's top, and the steps
  between pieces have walls. `tests/measured_roofs.test.mjs` sums each roof's faces to find a hole.
- Not drawn yet: about 1,900 more than 1 m off, most with a rear wing a storey lower. Their walls would have to be cut too.

## Rooms under the roof

A house whose door is up a flight of stairs has its rooms on the door's floor. They were laid out from the ground, so they stood out
through the roof by as much, up to 2.7 m. `docs/inferred-interiors/under-the-roof.mjs` lowers the storeys until they end where the
walls do, and leaves out a storey that has no height left. 453 homes and shops are lowered; 42 lose a storey.

## White wedges on the roofs in Unreal (2026-12-28)

From the air, pale wedges lay on many roofs. They were the top storey's ceiling: one flat sheet 6 cm under the
roof, exactly level with it in every house measured (124 of 124 in two areas). Nanite draws a shape to within about
a pixel, and from above a pixel is more than 6 cm, so which of the two was in front changed from triangle to
triangle. The page now hangs that ceiling 21 cm under the roof (`ROOF_OVER_CEILING_M`, modules 25 and 26), and
`tools/unreal/roof_lids.py` lets the ones already in a city down by the same 15 cm in place, known by the page's
own ceiling paints and by having nothing over them. The dark weathering on the roofs is meant and stays.
