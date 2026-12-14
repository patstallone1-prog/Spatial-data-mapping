# 129. An interchange from data alone: the Alemany Maze

The question (owner, 12-13): take a complicated highway interchange, let the current render engine
build it from data only (no hand drawing, no special case for this place), and see how well it
makes overlapping highways and their supports.

## Which interchange, and why

The City area (Marina, Cow Hollow, Pacific Heights, Russian Hill) has no freeway interchange: the
nearest freeways there are surface streets (Lombard, Van Ness, Doyle Drive's tunnels). So an
Explore-mode region was used: **the Alemany Maze**, US-101 (Bayshore / James Lick Freeway) with
I-280 (Southern Embarcadero Freeway) and Alemany Boulevard, in region `sf-south-gap-p0-2-1`.

It was chosen because it is the most tangled interchange inside the built regions: in the box
-122.414..-122.399, 37.7295..37.742 the map has 35 decks (bridge ways) on four OpenStreetMap layers
(1 to 4), 104 places where one road passes over another in plan (22 deck over deck, 82 deck over
street), ramps that meet decks end to end at 25 shared nodes, and a two-level stack of
connectors. The Hairball (US-101 x Central Freeway, docs/34) is smaller and already tuned.

## How it is built: data only

Nothing here is drawn by hand. The page reads the region's `sf-corridor-3d.json` (OpenStreetMap
ways with `bridge`, `layer`, `highway`, lanes and widths) and the general rules of module 15
(`solveDeckLevels`, docs/34) do the rest:

- every deck is a line of stations every 10 m; decks that share an end node share its height; an
  end on an ordinary street is pinned to that street;
- a freeway deck aims for ground + 6.6 m per layer; where decks cross in plan the higher layer
  clears the lower; every deck clears every street it passes over;
- grades are held to 6% (named freeway) or 8% (ramp); what was reached is reported in
  `DECK_LEVEL_REPORT` (`kerbsideDeckCheck()` in the page);
- piers are stood under each deck by the same rules as every other bridge, kept out of the roads
  below.

The basis the page reports for itself: "inferred: OpenStreetMap layers and shared nodes, Caltrans
clearance and grade limits". No measured deck heights, no pier positions, no drawings.

## Opening just that segment headless

The gap regions keep their street data only in the store, so a mirror of `docs/` is made first
(links to this checkout, plus the region's files fetched from the live site):

```
node tools/dev/region_mirror.mjs sf-south-gap-p0-2-1 /tmp/kb-alemany
node tools/dev/kb_page.mjs --mode explore --docs /tmp/kb-alemany \
  --page app-regions/sf-south-gap-p0-2-1/app-model.html \
  --query "at=-122.4070,37.7352&light=1" --timeout 1100 --settle 15 --size 1280x720 \
  --js <check.js> --js <shots.js> > out.json 2> err.txt
```

`light=1` builds only the 1.3 km square round the interchange (3,317 of the region's 10,090 ways).
`--mode explore` matters: in `--mode city` the tool waits for the City area, and when the City
area did load (run 3) it replaced the interchange in the scene: every picture was bare hillside and
fog and the road, paint and parapet meshes counted zero. Run 2 had been in City mode too, but the
City area never arrived, so its pictures were good by luck.

The two scripts (a crossing-by-crossing check and a set of fixed named viewpoints) are not in the
repo; they read `kerbsideDeckCheck()` and `kerbside.shoot()`.

## What the pictures show

Pictures (run 2 before the fixes, run 5 after): 01 to 05 are the whole interchange from above and from four corners; 06 and 07 stand
under the place where most decks stack; 08 and 09 are a driver's eye on a ramp; 10 and 11 are the
two lowest deck-over-deck crossings from the side; 12 is the stack from the street; 13 and 14 are
the longest stretch where two decks run one over the other.

Right from data alone:

- **The shape.** The plan of every ramp and mainline is the map's, at its mapped width; the
  overhead and oblique views read as the Maze.
- **Vertical order.** No crossing has the lower layer on top (0 of 104 wrong order).
- **Levels.** Decks stand on two and three levels with box piers under them; the side views (10,
  11, 12) show decks passing over decks with daylight between them.
- **Joins.** Where a ramp meets a deck by a shared node, the heights meet: 25 joins, none with a
  step over 10 cm.
- **Grades.** Steepest grade 12.2% (on a short ramp held at both ends; reported, see below); on
  the solver's own crossings the steepest grade needed to clear was 5.3%.
- **Surfaces.** In run 2, 34 of 34 elevated decks have a surface and a parapet; 20 of 34 carry
  lane lines over most of their length.

Wrong, and why:

- **Same-layer pairs.** Three pairs of decks are tagged with the same layer and cross in plan.
  All three share an end node in the map: they are diverges or merges (gores), side by side at
  one height where they part, not one road over another. The solver treats them so; the check
  script counted them as crossings at -1.2 m because it compared the recentred centre lines,
  which no longer share the node (fixed in the check: it reads the mapped node, `way._node`).
- **Low clearances over streets (4 crossings under 4.6 m).** James Lick Freeway over Cortland
  Avenue (3.7 m and 4.2 m), Silver Avenue's bridge over the freeway (4.2 m) and over a service
  road (1.2 m). The map does not say how high anything is; the street under is on a hill and the
  deck's height comes from its layer and its grade limits, so a deck held by its ends cannot rise
  enough before the street. Real clearance data would settle this.
- **A short deck held at both ends.** Layer 4 over layer 3 came out at 3.8 m: its grade, measured
  from the ends it shares, kept it from rising. The latest fix lets what it must clear outrank its
  grade up to 15% (reported as `maxGradeOver`).
- **Piers through decks and in lanes.** Run 2 counted 33 piers passing up through another deck
  and 10 standing in a lane of the road below; after the pier rule kept them clear of the roads
  under their own deck, run 3 counted 10 and 0. The 10 left are tall piers of a lower deck whose
  box reaches a deck that crosses above (the pier is sized to its own deck, not cut at the one
  over it).
- **Unsupported spans.** 507 m of 8,321 m of elevated deck (6%) lies more than 25 m from any
  support (pier or ground): long connectors on layer 4 have gaps of 45 to 50 m between piers
  where the pier rule found no clear ground (other roads below).
- **Ramp ends that do not meet.** 32 deck ends are open (not on a shared node); 15 of them sit
  next to another road with a step over 50 cm, up to 26 m. Cause: 14 of the 35 decks are
  recentred on their kerbs (moved up to 4 m), and the joins were keyed by the moved ends, so a
  ramp lost the deck it joins. The latest fix keys the joins by the node the map ended the way on.
- **Not "full detail".** The decks are plain boxes with box piers; no bents with cap beams, no
  girders, no expansion joints, no sign gantries over the freeway, no ramp metering; columns are
  placed by rule, not where Caltrans put them. Under the stack (06, 07, 14 in run 2) the views
  are dark: the camera stood in the hillside, which the viewpoints were changed to avoid.

## Counts

Crossing by crossing, inside the box (the check script; "crossing" excludes gores and floors of a
covered car park):

| | run 2 | run 3 | after (run 5) |
|---|---|---|---|
| code | before the pier rule | `old15` (before the gore, clearance and joins fixes) | 8af0fa51e (latest) |
| crossings | 109 (5 were car-park floors) | 104 | 101 (+3 gores) |
| wrong order | 0 | 0 | 0 |
| same layer, crossing | 3 | 3 | 0 (the 3 are gores, see above) |
| intersecting (clear < 0) | 3 | 2 | 0 |
| under 4.6 m | 9 | 6 | 2 (both Silver Avenue) |
| ≥ 4.6 m | 97 | 96 | 99 |
| lowest clearance, deck over deck (under the upper deck) | -1.2 m | -1.2 m (3.8 m without the gores) | 5.4 m |
| joins, step > 10 cm | 0 of 25 | 0 of 25 | 0 of 25 |
| open ends next to a road, step > 50 cm | n/a | 15 of 32 (up to 26 m) | 6 of 32 (up to 15.5 m) |
| piers through a deck | 33 | 10 | 12 |
| piers in a lane below | 10 | 0 | 0 |
| elevated deck / > 25 m from support | 8,321 m / 390 m | 8,321 m / 507 m | 8,501 m / 408 m |
| decks with lane lines / parapet | 20 / 34 of 34 | (not counted: world missing) | 21 / 35 of 35 |

Solver's own report (`DECK_LEVEL_REPORT`, its own crossings only): run 3 lowest clearance 5.0 m,
steepest grade 12.2%; run 5 lowest clearance 6.6 m, but **steepest grade 35.9%** (27.9% where it
had to clear something). Keying the joins by the mapped node tied a 41 m layer-3 deck (way
514417090) between a ramp the map draws on the ground (a ramp on fill, so a street pin) and the
node two long layer-3 connectors share at 19.8 m. Fixed after run 5 (commit 453add93e, test
`test_a_short_deck_off_the_street_brings_the_decks_it_joins_down_to_its_grade`): a deck with one
end on the street holds its other, shared end within its own grade of the street, and the decks
that share that end come down to meet it. Offline, with the page's own `solveDeckLevels` on the
region's data (flat ground, the streets under the decks as clearance controls): steepest grade
47.8% before, 15.0% after (the 15% is the existing cap where a deck must clear a street under it,
on two 40 m decks held by streets at both ends: unchanged by this fix); lowest deck-over-deck
clearance 6.6 m before and after (16 crossings, none under the level); worst street margin
unchanged. Without the street controls the steepest grade is 12.9% (a 77 m layer-4 deck between
two decks 10 m apart). Not yet seen in the page: no headless run after this fix.

What the latest fixes did, read from the table: the layer-4 deck over layer 3 (513702092 over
513702091) went from 3.8 m to clear; crossings under 4.6 m went from 6 to 2 (the two James Lick
over Cortland Avenue crossings now clear); ramp ends left hanging next to a road went from 15 to
6 and the worst step from 26 m to 15.5 m. The three same-layer pairs at -1.2 m are gores
(each pair shares an end node in the map); the check had missed it, see above.

What run 5's pictures show that the counts do not:

- tall green and white sheets standing up through the decks (10, 13): something drawn on the
  street below stretched up to the deck height or beyond; cause not found;
- a deck in 10 drawn in pavement tiles rather than asphalt;
- deck undersides black in the under-stack views (06, 07, 14): no light reaches them;
- columns are plain boxes and straddle bents (portal frames) by rule; under the stack they lean
  in the pictures only because of the 70 to 80 degree lens.

## What data would fix it

- **Measured deck heights** (Caltrans structure inventory or lidar of the decks: the USGS 3DEP
  point cloud the project already stores; not yet checked for this box) would replace layer x 6.6 m and end
  the low and through-deck crossings at once.
- **Caltrans bridge numbers and vertical clearance** (the National Bridge Inventory has minimum
  vertical clearance over and under for every state bridge) would check every crossing.
- **Pier positions** from the same lidar (the ground returns stop where columns stand) or the
  Caltrans as-built plans would replace the spacing rule.
- **Correct OpenStreetMap layers** on the three same-layer pairs.
