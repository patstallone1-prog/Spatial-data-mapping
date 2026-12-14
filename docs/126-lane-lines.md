# 126 · Lane lines: the count from the map, the width from what is left, the line from its neighbours

The owner, 12-13: streets showed "mostly just one solid yellow line in the middle" where there
should be dashed lane lines, a proper centre line and the right line for each boundary; and
asked that each lane's width be worked out from the street's lane count and the width left
after parking, so cars fit and the lane count is right.

## What was wrong (301 streets of the City's Marina, measured in the page)

- **171 streets have no usable cross-section** (`way.xs` missing or not closed for the drawn
  width) and are painted by the fallback (`laneMarkingProfile`). There, a tagged multi-lane
  street with parking came to lanes under 2.6 m, the least a lane line was drawn for: it got its
  centre line and nothing else.
- **Untagged streets were guessed lanes from their width**: four lanes, or three all one way, on
  residential streets about 11.6 m across (53 in the data on disk), and a double yellow on any
  named street 5.6 m or wider.

## The rule (modules 06 and 09)

**How many lanes.** The map's count where it gives one. Where it gives none: one each way (one,
on a one-way street), never more.

**How wide.** What is left of the kerb-to-kerb width after parking, bike lanes, buffers and
medians, shared between the lanes:

| | |
| --- | --- |
| Least | 2.75 m with a cross-section; `LANE_FIT_MIN_M` (2.9 m) without, the same figure the traffic's `lanes_fit` uses |
| Most | 4.3 m untagged, 4.9 m tagged |
| Too narrow | A parking lane the solver only inferred is given back first (never one from the meters or the parking census); then lanes go, a pair at a time on a two-way street |
| Too wide | A kerb with traffic against it and no known parking gets a parking lane (2.44 m) |

The painted count and the driven count now come from the same fit, so cars drive in the lanes
that are painted.

**Which line** (`crossSectionMarkKind`, drawn in module 15):

| Between | Line |
| --- | --- |
| Opposing traffic, a street the map counts lanes on | Double solid yellow |
| Opposing traffic, an untagged street | None |
| A two-way left-turn lane and a through lane | Solid yellow toward the through lane, broken yellow toward the turn lane |
| Lanes the same way | Broken white, 3.05 m on, 9.14 m off |
| The same, the last 20 m to a junction where the way has turn lanes | Solid white (`laneLineApproach`) |
| A lane and a bike, transit lane or median | Solid white |
| A lane and parking | None (the stall marks) |
| A divided road's median side | Solid yellow |

## Seen and measured

Overhead pictures in the page after the change: Lombard (three lanes each side of the median,
broken white between them), Marina Boulevard (double yellow, a broken white each side), Chestnut
(double yellow, one lane each way) and an untagged cross street (no centre line).

Lane widths of the 130 streets with a cross-section: 2.72 m least, 3.57 m median, 5.14 m most;
one under 2.75 m and two over 4.9 m remain (a single lane beside fixed bands, where nothing can
be given or taken).

`kerbside.activeGuest().api.cityLaneLayout(way)` reports a street's width, bands, marks and
fallback profile.

## Not done, not seen

- The solid approach line and the turn-lane yellow pair are tested as rules but were not found in
  a picture (the Marina has no two-way left-turn lane in its cross-sections).
- "No lane tag" stands for "unmarked residential street": the data carries no street class, so a
  marked street the map counts no lanes on loses its centre line.
- The 171 streets without a cross-section still have none; they are painted from the tag, the
  width and the parking record.
