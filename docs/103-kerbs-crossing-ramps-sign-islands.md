# 103 · Kerbs on every edge, crossing ramps, sign posts on islands, no wall streaks

This note covers the owner's list of 2026-12-04, after #281. Measurements are for the Marina
city build (`node tools/dev/kb_page.mjs --mode city`).

## 1. Kerbs: some drawn on the ground, others not at all

There was one cause behind both symptoms.

The city's digitised kerb linework (SFMTA, 8,534 swept `curb` records in
`sf-corridor-world-objects.json`) is not drawn. Module 18's `WORLD_KERB_DRAWN = false` withholds it,
because one kerb is drawn: the walk's own. However, each of those records still **claimed** its
stretch of kerb line (module 02 `worldClaims` → `unclaimedKerbRuns`). The page's own kerb tile was
then left out wherever the undrawn linework ran.

Where the kerb was left out, the walk's top ended 15 cm short of the road. The pale
property-line underlay below showed through the gap, as a strip of squares at road level beside
a half-height edge. That strip is the kerb that looked **drawn on the ground**. Elsewhere the walk
simply stopped in the air, which is the kerb that was **not drawn at all**.

The fix is in the claims themselves. A kerb that is not drawn claims nothing, so
`WORLD_KERB_DRAWN` now lives in module 02 beside the claims.

| Marina, walk street-edge points | Before | After |
|---|---|---|
| With no kerb face beside them | 7,792 of 13,761 (57%) | 62 of 13,757 (0.5%) |
| Kerb cells drawn | 12,114 | 48,187 |

The check is `kerbsideKerbAudit()` (module 19). The 62 left are walk ends at junction boxes. The
"flat" kerb cells it still counts are kerbs let down at driveways and ramps, which is correct.

### Height you can see

`shadeKerbFaces()` (module 21, `KERB_FACE_SHADE.face = 0.55`) darkens each kerb face's vertex colour
by how upright it is. Run once per mesh, it keeps the face a shade under its top, so the step
reads even in flat light. The kerb is still a fine-shadow caster (`docs/fine-shadows.mjs` leaves
it out of `GROUND`), so with a low sun it throws its shadow on the side away from the sun.

## 2. Sign posts on the road: the island grows round them

Before this change, 58 sign posts in the Marina stood in the carriageway (module 20
`auditSignPlates`, `onRoad`).

The island builder (module 15 `kbIslandEvidence`) now takes the city's **street signs** as
evidence. It already took lights and signals. It skips the all-way plates and the street-name
blades, which stand on corners. A sign inside an island's ring, or within reach of it and on the
road, is a pole the island must hold. The island then grows **on that side only**, by the
builder's own pole rule, to take it in.

On a sharp nose (a point under 60°), where growing would make a spike, the post moves instead.
`kbOffNose` moves it along the nose's bisector to just inside. `kbPoleMoved` hands the move to
`furnitureAnchor` (module 19), so the post is drawn where the island holds it.

Furniture now stands at least 0.3 m inside the kerb (`FURNITURE_KERB_CLEAR_M`), not merely off
the carriageway's line.

Results: 16 posts became island evidence, none needed moving off a nose, and 1 post is left on
the road.

## 3. Crossing pads at street level, in a ramp drawn in the walk

The concrete "landing" decal that used to be laid over the squares round each pad is gone. Each
pad now lies in a **ramp**: the walk itself, let down to the street. The pure rules are in
`docs/crossing-ramps.mjs`; module 19 builds the ramps.

- **Level.** The pad is level with the road. The level ground runs from the kerb to 12 cm behind
  the pad and 15 cm either side of it.
- **Slope.** Behind that, the walk slopes back up over 1.8 m (one in twelve for six inches). Where
  the walk is shallow, the slope is shortened and 0.6 m of level footway is kept behind it. The
  sides flare out along the kerb.
- **Shape.** The ramp's outline is cut exactly into the walk's triangles. The cut carries every
  attribute across, so the squares carry straight on through it. Inside, the walk is a grey a
  shade off the walk's own (`crossingRampMaterial`), so the shape reads without a seam over the
  squares. Its inner line, where the footway first starts down, is put on a joint of the
  squares (counted from the kerb's lip) wherever one is near enough.
- **Two pads close together** (a corner) share one shape. The shape is let down between them and
  slopes up both ways. A shape never holds more than two pads, never takes in a third crossing's
  pad, and never overlaps another shape.
- **One pad per crossing.** A pad that would lie on another crossing's pad slides along its kerb
  within its own crossing's band. If it must, it narrows to the least width or steps further in
  along its crossing. Only where no place is clear is it left out.

### Pads stand on the walk as laid

Before, a pad only had to be clear of the carriageway. At corners whose slab is cut back on the
diagonal, the ground between the two carriageways is neither road nor walk. Pads laid to the
crossing's mapped end hung over the asphalt there (Avila & Chestnut).

A pad now has to lie on the walk as drawn: every corner on a ribbon or corner slab, tested
exactly by `pavementSurfaceAt`. It steps in along its crossing, up to 4 m, until it is on the walk.

Corner slabs no longer file their diagonal "band" in the exact pavement grid. That band reached
past the slab's corners over the road, and both pads and the walker took it for paving. The ramp
finds the pad's real kerb by walking back from the pad to where the walk ends. A pad that
stepped in therefore gets level ground all the way out to the road, not a raised strip in front
of it.

Where no walk has been laid within reach yet (a plaza, a park path, frontage paved by the
ground pass), the pad is laid as before, on paved cells and clear of the road, and counted.

| Marina | Count |
|---|---|
| Pads | 577 |
| Pads stepped in onto the walk | 68 |
| Pads laid the old way (no walk drawn yet) | 31 |
| Crossing ends with no paving within 4 m, so no pad | 114 |
| Ramp shapes | 381 (159 shared by two pads) |
| Pads with no room for a ramp | 25 |

The setback paving laid later by the ground pass is let down at a ramp too
(`crossingRampsOnto`, module 18). Before, that walk stayed at full height and left a pit round
the pad.

## 4. Grey streaks under the windows

These were the "weathering" streaks drawn under every sill (`D.weathering`, `HOUSE_WEATHER` in
module 25). They were uniform and took a glossier finish than the wall, so they read as stripes,
not grime. They are removed. A wall now has the house material's own finish everywhere.

## 5. The night run of new interiors (Marina only)

Before the run, 1,816 of the Marina's 1,892 eligible homes had no v3 interior. The run started
from `build/v3-marina/run.sh`:

1. **Homes.** It runs `run_interior_engine.py --homes --ids-file build/v3-marina/home-ids.json
   --store … --prefix interiors/v3 --keep-older --workers 4` in 91 batches of 20.
2. **Shops.** It then runs `run_shop_interiors.py --prefix interiors/v3 --keep-older`.

Each batch publishes what passed into the store, under `interiors/v3`, next to what was there.
About 80% of each batch passes. The rest keep the interior they had. The run log is
`build/v3-marina/run.log`.

## Tests

- `tests/crossing_ramps.test.mjs` covers:
  - level ground, slope and inner line on a joint;
  - a shallow walk;
  - two pads sharing a shape, with no third pad taken in;
  - an exact cut;
  - a stepped-in pad's kerb.
- `tests/island_builder.test.mjs` checks that the island grows on one side for a post, and that a
  post is moved off a sharp nose.
- `tests/test_road_paint_regressions.py` checks that a pad stands clear of the road, keeps its
  frame and steps onto the walk.
- `tests/test_world_object_renderer.py` checks that an undrawn kerb claims nothing.
- `tests/house_detail.test.mjs` checks that there is no weathering on the walls.
