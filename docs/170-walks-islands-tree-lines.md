# 170: sidewalks without pits, islands whole, a block's trees on one line

The owner walked from Chestnut to Alhambra in Unreal on 24 December 2026 and named four things in the
ground: a dark strip between the sidewalk and a building with sidewalk poking through it, a kerb island
broken into shapes, and trees planted every which way along a block.

## The dark strip

Under its pavement the page lays low concrete (module 16b's fill, 17 cm down; module 9's underlay, 23 cm
down), so that a place no walk reached is concrete and not the hill. Where a walk is missing that low
concrete is the top of the ground. The browser has the same pits, but there the low concrete is the walk's
own pale grey and they are not noticed; in Unreal they are dark, with a stair-stepped lip where the two
low layers meet. On Alhambra Street two whole squares of walk were missing, with the good walk standing up
between them. There were about 700 m2 of it in the four tiles round the start.

`tools/unreal/pavement_pits.mjs` finds every place where the low concrete is on top, out of doors and
against a walk, and paves it at the walk's height as one more part of the walk (`tests/unreal_pavement_pits.test.mjs`).
The exporter runs it on each tile before the seams (`pavement_seams.mjs`), which still close the
finger-wide ones.

The page itself still has the pits. They are 17 to 23 cm deep and the walker there steps over them.

## The island

At Fillmore and Cervantes the city has one three-cornered island. The aerial photographs (NOAA, 2022 and
2025) show it with turned corners and three crosswalks running up to it. Ours had:

- **a loose slab and a corner in six scraps beside it.** Three carriageways leave a gap wider than the
  island, and a strip of a street's walk, a landing's pads and low concrete were laid in the rest. Ground
  near an island that roadway shuts in on every side is roadway now (`kbShutIn`, `kbLooseGroundAt`,
  `cutLooseGround`), its bits of gutter among them.
- **crosswalks that stopped beside it.** They are drawn square to their carriageway; mapped aslant to the
  island's corner, they passed it. One whose end the map has on an island goes to where the map's line
  meets that island's kerb (`mappedIslandLanding`).
- **facets.** Every island's corners are turned at 75 cm, and its top edge is eased (`ISLAND_KERB`).

`tests/island_corners_and_scraps.test.mjs`.

## The trees

Every tree by a kerb is in the row of its side of its block (`blockSides`: one street, one side, no
junction between). The row has one distance from the kerb and one size of opening (`lineUp`): where most of
it already stood, brought toward the kerb, with a smaller opening, if the narrowest walk in the row needs
it to keep 48 inches clear. A tree further in than 3.4 m, to 5.2 m, joins the row
when nothing but walk lies between it and the kerb and no tree by the kerb is within 3.2 m of it along the
street (that would be a second row): on Fillmore, north of Chestnut, several stood so on one wide walk. Each tree keeps its place along the block. It moves a square or two along only
where a pole now stands in its spot.

Where the walk is built out into the road (a bulb-out, a bus bulb: module 09 `addBulbOuts`) the kerb is the
bulge's own edge, and the row steps out with it, its distance unchanged (`kerbBulge`, 2026-12-28). It was
measured from the street's straight line until then, and left the trees of every widened walk metres back
from the kerb. A tree steps out only where its whole opening is on the bulge and no crossing begins there.
`out_m` in the list below is how far. The owner's words: a constant distance from the street-side edge, not
a straight line.

`window.kerbsideTreeLines(true)` lists the block sides where a tree still breaks a rule:

| Rule | Least | From |
|---|---|---|
| Clear width, ADA | 36 in (0.91 m) | 2010 ADA Standards, 403.5.1 |
| Clear width, San Francisco | 48 in (1.22 m) | Public Works, beside a street tree's opening |
| Head room | 80 in (2.03 m) | 2010 ADA Standards, 307.4 |

The clear width is measured from the opening's back edge to where the walk stops, on the walk as it is
drawn here. It is not a survey: a flag means "look at this block", not "this block breaks the law".
The list, block by block, is docs/170a.

Head room is another matter. The tree models carry leaves down to a fifth of their height, so most street
trees hung over the walk below 80 inches. That was the models', not the city's: the city prunes them up.
The Unreal export lifts each such crown over the walk, the trunk drawn longer and the crown drawn in, the
tree as tall as it was measured (`tools/unreal/tree_crowns.mjs`). Saplings under 3.4 m are left. The page
still draws them as they were.


## Bringing it into the Unreal map

The twelve Marina tiles were exported again and their ground, crossings, road words and stop lines, trees and
grass laid over the old (`patch_tiles.py`). Two things learned:

- **An export's memory grows with every tile it writes**, to 22 GB by the third, and its swap filled the
  Mac's disk. `KERBSIDE_TILES_A_RUN=3` with `--resume` ends the run after three and carries on in a new one.
- **A crossing cannot move without its stop line.** Those are `furniture:road_legend`; left out of the first
  patch, the old ones lay across the new crossings.

By a junction the corner's one outline (docs/184) can take a built-out strip away again. A tree steps out only where
the strip is still there after that (`walkCutAway`): three trees on Cervantes Boulevard had stood 13 cm from the kerb.

Not solved (2026-12-29): seven trees in all still step out to walk that is not there in the finished street, or only partly:
131165, 131166, 131167 (Larkin), 132549, 132550, 132551 (Cervantes), 127901 (Greenwich). Asking whether the strip is drawn at
that moment, and whether the clean-up beside the islands will cut it, changed none of them in a new export. In Unreal they
were set back in the exported files, by an opening's share of walk under it. On the page they still stand at the kerb.
