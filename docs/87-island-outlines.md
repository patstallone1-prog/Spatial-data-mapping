# 87. Kerb island outlines: side limits, clean ends, one edge (2026-11-29)

> Superseded by [docs/98](98-one-island-builder.md) (2026-12-03): the trim, the tidier and the
> joiner described here are gone; every island is now drawn once, from all its evidence, as 1–3
> shapes of at most 9 sides.

Every kerb island is drawn from a ring: the city's survey, an outline traced from the aerial
photographs (docs/73), a ring trimmed off the roadway, or a divider cut into pieces with
rounded noses (module 16 `dividerPieces`). Drawn as given, these showed:

- **Slivers at a sharp end.** A gore island's tip was a bunch of short sides at odd angles.
- **A staircase down the sides.** A traced outline steps 0.25–0.5 m in and out with the
  photograph's pixels, and notches wherever a car or a tree's shadow hid the kerb.
- **A sawtooth down a divider.** `dividerPieces` reads the ring every 0.25 m, so a divider
  had about a thousand vertices and wobbled at each one.

Each island's ring is now tidied before it is raised (module 16 `tidyIslandRing`, settings in
`ISLAND_TIDY`).

## The limits

| Setting | Value | What it does |
|---|---|---|
| `side_min_m` | 0.6 m | Shortest side, except round an arc. A small island's is at most `side_of_size` (0.12) × √area, so a 2 m refuge keeps its shape. |
| `curve_side_min_m` | 0.08 m | Shortest side on an arc. |
| arc | — | A run of vertices with short sides (≤ `arc_side_max_m`, 1.5 m), each turning the same way by under 40°, through at least 30° in all, and bowing at least 4 cm off its chord. A divider's nose and an island's radius are arcs; a centimetre of wobble down a straight side is not. |
| `sides_base` | 10 | Most sides of an island with no arcs. |
| `curve_deg_per_side` | 12° | One more side allowed for each 12° its arcs turn through (a half-round nose: 15). |
| `sides_max` | 64 | Most sides of any island. |
| `tol_m` | 0.2 m | How far a side may move. A narrow island is held closer: 15% of its width at most. |

A short side elsewhere is closed up to where its two neighbours meet, if that is within
`meet_max_m` (0.6 m) of the short side's middle and beyond both ends (a sharp end becomes one
clean point). Otherwise it closes to its middle. Corners beyond the side limit go least first
(the smallest triangle each makes with its neighbours), and only while that triangle is under
0.6 m² and 1% of the island. An island that needs more sides than its limit to keep its shape
keeps them.

## Ragged outlines

An outline is ragged when its turns of 15° or more change hands 14 times or more (a drawn
island reverses at each notch: an L 2, the Marina's zigzag median 10; a traced staircase
reverses at every step, 18–100 in the Marina).

- **A ragged strip** (at least 12 m long and 3 times as long as it is wide down its own axis)
  is rebuilt as one. Its two edges are read across every 0.5 m, each the mean of the middle
  half of 6 m of edge (a notch is out of it), then a 3 m mean. Each side is one continuous
  edge, and the ends are square across (a narrow end then closes to a point). Not used if its
  area is more than 15% off.
- **Any other ragged outline** is smoothed: each point moves to the mean of 3 m of outline,
  stopping at its true corners (50° or more between sides 1.2 m long) and its arcs.
- **A dense trace** (median side under 0.5 m) is smoothed lightly (1.2 m), so its sides run down
  the middle of its noise.

The result is used only if it is a simple ring, and its area is within 15% of the original (or
within what moving the outline `tol_m` would make). Otherwise the island is drawn as given.

## One pour along a divider

An island's top is its own near-surface kind, `median` (module 02). It is one pour along the
island:

- jointed across it every six feet, and nowhere along it, so each side is one edge;
- each slab mostly its run's shade (85% of it from a slow noise along the island), and the
  whole run grey or buff;
- its UVs in metres along and across the island (`islandAxis`).

A sidewalk's squares on the world grid (docs/86) were cut across a divider at whatever angle the
nearest walk ran, which left part-squares along both edges.

## Measured (the Marina's 203 islands)

- Vertices: 17,102 → about 3,000. A divider: about 1,000 → 34.
- Sharp short-sided corners ("jags": a turn over 57° beside a side under 0.8 m): 681 → about 180,
  most of what is left the true notches of small drawn islands.
- Islands drawn as given (the tidied ring failed the checks): 3 of 203.
- `?islands=raw` on the page draws them as given, for comparing.

Tests: `tests/island_outlines.test.mjs`.
