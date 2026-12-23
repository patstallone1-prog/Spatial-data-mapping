# 113 · Planting plan: divider beds, front gardens, street-front trees

> **Status, 2026-12-23:** MOSTLY OPEN. Built: Lombard's hedge and planter boxes at house fronts (page module 25c). Open: dividers planted by evidence, front gardens, garden trees.

2026-12-06. A plan, not built. The owner's ask:

> plan out adding bushes along road dividers like on lombard as well as in front of houses. we
> will need a variety of grass, flowers, different bushes and trees, a way to make nice garden
> plots and tree placements in front of houses without blocking them or impeding sidewalk, and
> although probably unmeasurable can look for ideal places by the correct amount of space
> between wall edge and property edge.

## What is there to build on

| Piece | Where | What it gives |
| --- | --- | --- |
| Divider beds | module 14 `DIVIDER_BEDS`, `PLANTED_DIVIDERS = /^Lombard Street$/` | each divider's middle line, half-width along it, noses, top |
| The Lombard hedge | module 21 `addDividerHedges`, `hedgeTextures`, `kerbsideHedges` | soil inside the kerb, a hedge in bushes with sprigs and twigs, poles kept clear |
| Frontage stations | module 16 `addFrontageFillSteps` (`outTo`, `frontageSetbacks`) | every 2 m along each street side: where the walk's back is and how far out the house front stands |
| Setback paving, lawns | module 18 `addFrontageSetbacks(lawnDrawnAt)`, yard and lawn rings | which setbacks are paved, which are lawn, where the photograph saw grass |
| Doors, garages, stoops | module 23/24 doors, module 31 garages, `kerbsideDoorFit`, `kerbsideGarageFit` | what a planting must not stand in front of |
| Fences and gates | `docs/property-fences.mjs`, module 18 | the property line where one is drawn, and its gate |
| Street trees | `docs/street-trees.mjs`, `docs/sf-tree-placement.mjs`, the DataSF survey tiles | real trees by species and size on the walk; tree pits |
| Plant geometry | `docs/vegetation-geometry.mjs`, `docs/grass-strands.mjs`, the understorey (module 18), `docs/nature-ecology.mjs` | crowns, grass tufts, ground cover, what grows where |
| Walk and kerb | `pavementTopAt`, `pavementSurfaceAt`, crossing ramps, tree pits | the ground a planting must keep off |

## 1. Dividers

**Which dividers.** Today one street by name. Instead, a bed is planted where the evidence says
so, in this order: (a) the aerial photograph's green share over the bed (`smc.truth` already
reads a ring's mean colour; a bed over about 35% green is planted); (b) OSM `landuse=grass`,
`barrier=hedge` or `natural=scrub` on or inside the divider; (c) a street-tree record standing
on it (it has soil). A bed under 0.9 m between its kerbs' backs stays concrete whatever the
evidence: nothing is planted in less.

**What goes in it**, by the bed's clear width inside its kerbs:

| Clear width | Planting |
| --- | --- |
| 0.9 to 1.5 m | low ground cover or a clipped hedge 0.5 to 0.8 m tall (the Lombard hedge as built) |
| 1.5 to 3 m | hedge or mixed shrubs to 1.2 m, a flowering clump every 6 to 10 m |
| over 3 m | shrubs in drifts, lawn between, a tree every 9 to 12 m where a tree record or the canopy map shows one |

**Rules.** Nothing over 0.75 m within 9 m of a crosswalk or a junction's box (drivers must see
across it: the city's sight-triangle rule); a clear 0.45 m round every pole, sign and light
(already the hedge's rule); nothing on a nose's last metre; a pedestrian refuge (a crossing pad
on the island) stays paved for 2 m either side.

## 2. Front gardens

**Where there is room: the setback.** The frontage stations already measure, every 2 m along a
street side, the distance from the walk's back to the house front (`outTo`). That is the "space
between wall edge and property edge" the owner asks for, as near as it can be had without a
parcel survey: the walk's back is the property line on almost every San Francisco block. From
the stations of one house's frontage (grouped by building), its setback is the median depth and
its frontage the run of stations.

| Setback depth | What it holds |
| --- | --- |
| under 0.6 m | nothing (paved, as now) |
| 0.6 to 1.2 m | a planter strip against the wall: low shrubs, grasses, a climber on a blank wall |
| 1.2 to 2.5 m | a bed against the wall and a 0.9 m path's width kept clear behind the walk; shrubs to 1.0 m under windows, taller between them |
| 2.5 to 5 m | a garden plot: lawn or ground cover, a bed along the wall, one small tree (to 5 m) if there is 2.5 m clear of the wall and of the next tree |
| over 5 m | lawn with beds; a tree; a hedge along the walk where a fence verdict says "open" |

**What it must not block.** A plot is the setback's ground less: a strip 1.2 m wide from each
door to the walk (wider at a stoop: the stoop's own width), the whole width of every garage
door and its driveway apron to the kerb, 0.3 m in front of every ground-floor window for
anything taller than its sill, the swing of a gate, any meter or hydrant with 0.9 m round it,
and nothing at all on the walk, the kerb, a ramp or a tree pit. What is left, if it is over
about 1.5 m2 and at least 0.6 m in its narrow way, is a plot. A house whose frontage is all
garage and door gets none: that is true to the Marina.

**Is it garden at all?** Where the photograph or the yard rings say lawn or planted, the plot is
planted. Where they say paved, it stays paved with at most a planter at the wall. Where nothing
is known, by the block: a block whose known setbacks are mostly planted plants the unknown ones
at a lower density; a block of paved setbacks leaves them paved. Marked `basis: "inferred"`.

**Laying a plot out.** One small grammar, seeded by the building's id so a house keeps its
garden: (1) a bed 0.5 to 0.9 m deep along the wall, broken at doors, garages and under-sill
heights; (2) an edge: none, a low clipped hedge, or a kerb of stone, along the walk side where
the setback is over 2 m; (3) the middle: lawn, ground cover or gravel; (4) accents: a flowering
clump at a bed's ends, a specimen shrub by the stair's foot, pots on a stoop over 1.2 m wide;
(5) a tree where the table allows, off-centre from the door, never in front of a window's
middle third. A style a house (clipped, cottage, drought-tolerant, bare), chosen by seed and
weighted by the block.

## 3. Trees in front of houses

Street trees are already real (the survey). What is added is only: (a) garden trees inside
setbacks per the table; (b) in a walk at least 3 m wide with no surveyed tree for 12 m and no
driveway, light, hydrant or stop within reach, an inferred tree pit, at half the survey's
density for the block and marked inferred. A tree keeps 1.5 m from a driveway's edge, 3 m from
a light, 7.5 m from a corner, and its pit leaves 1.2 m of walk clear.

## 4. The plants

A palette of what San Francisco fronts actually hold, each one model in three sizes with
seeded variation (scale, lean, tint), drawn instanced and merged by kind as the hedge and the
understorey are:

- **Hedges and clipped shrubs**: boxwood, privet, pittosporum, escallonia, myrtle.
- **Flowering shrubs**: hydrangea, camellia, rose, fuchsia, rhododendron, lavender, rosemary,
  ceanothus, bougainvillea (on a wall).
- **Grasses and strappy plants**: fescue, lomandra, agapanthus, New Zealand flax, mondo grass.
- **Succulents and drought planting**: jade, aeonium, agave, aloe.
- **Ground cover and flowers**: ivy, star jasmine, ice plant, nasturtium, geranium, impatiens.
- **Small garden trees**: Japanese maple, olive, citrus, crape myrtle, magnolia, tree fern,
  Italian cypress.

Sources: the understorey's and the hedge's own procedural bushes for the clipped and massed
kinds; CC0 models (Poly Haven, Quaternius) fitted with `tools/materials/fit_polyhaven_models.py`
for specimens; flowers as colour on a bush's sprigs, by season from the game's calendar. A
budget per house (about 400 triangles at the near tier, a card or nothing further off) and one
draw call a kind a tile.

## 5. Order of work and how it is checked

1. `kerbsideSetbackPlots()`: the plots only, as outlines with their reasons (depth, what was
   subtracted), over the Marina; looked at from above against the aerial photograph, and
   counted: how many houses get a plot, how many none, and why.
2. Dividers by evidence (replacing the name test), with the sight rule; Lombard must come out
   as it is now.
3. The bed-and-lawn grammar with three plants, to check the keep-clear rules in pictures.
4. The palette, styles and garden trees.
5. Inferred walk trees last, and only if the pictures want them.

Checks that can be tests: no plot overlaps a door strip, a garage's width, the walk, a ramp or a
pit; nothing over sill height in front of a window; nothing over 0.75 m in a sight triangle; a
house's garden is the same on every load. Checks that need eyes: whether a block reads as its
photograph does.

## What cannot be known

The true property line (taken as the walk's back), what is actually planted in a given garden,
and its upkeep. The plan plants by room and by the block's evidence and says so on every piece.
