# 132 — Bugs after the December updates (2026-12-14)

The owner's list after a run of releases (#300–#311), and what each was.

## City by default; nobody out in Explore

*"a reversion to loading in explore mode rather than city mode by default yet npc and cars still popped up in explore mode"*

- **Why it opened in Explore.** Module 30 wrote `kerbside:mode` on every load. A device that had
  once been in Explore, for any reason (a headless check, the free view's E key), opened in Explore
  from then on.
- **Fix.** The mode is now City unless Explore was *chosen* on the switch. The choice is kept
  under a new key, `kerbside:mode-chosen`, written only by the switch buttons and by asking for
  the free view in City (module 22 `setExplore`). The old key is no longer read, so every device
  starts again in City. Module 00 `cityLoadWanted()` reads the same key, so the loader shows
  City's stages.
- **People and cars in Explore.** The living city was "out in both" modes. Its `enabled()` now
  requires City mode (module 30), so Explore has no people or traffic. The view's `tick` hides
  the group when it is not enabled.

## No hidden car hits anyone

*"cars which were invisible but hit me and caused damage"*

The Drivers sim reports hits (`D.step(...).hits`) for every car it drives. Some of those cars
are never drawn:

- cars in view past the per-model caps;
- cars whose body file is still loading (`fleetOf` → null, not drawn rather than drawn as a box);
- cars taken off for a shop's room;
- cars held back by the close lock.

Two changes in docs/city/view.mjs:

- `carHit` ignores any car that was handed to be drawn but not drawn (`undrawnCars`), and any
  car not handed to be drawn at all (`listedCars`). Ignored hits are counted in
  `parkWalk().hiddenHits`.
- A car whose body has not loaded is not let into the traffic near you (`bodyLoaded` in the
  sim's admission), so it is never driven unseen.

## Getting off a bicycle

*"an npc instantly switch from biking to walking without getting off the bike, putting it somewhere then walking"*

Riders already rode to a rack or spot and their walk began there. The rider simply vanished from
the saddle as a walker appeared beside the bike. `dismountFrom` (view.mjs), the bicycle's
version of `alightFrom` for cars, now plays the sequence:

1. **riding**: drawn on the bicycle until it has stopped and is no longer ridden. Their walk is
   held meanwhile.
2. **off** (1.1 s): steps off to the bicycle's left. The bicycle stands riderless beside them.
3. **lock** (2.2 s): crouches at it, facing it (the crowd's `Crouch` move).
4. Then walks on, from the start of their walk.

`parkWalk().dismount` counts each phase.

## People stood still for no reason

*"npc's randomly glitching and being still"*

A headless City run with a freeze probe (every walker within 60 m, sampled every 100 ms for
2 minutes) found two walkers stood still on their walk for 39.5 s and 17.6 s. Both showed
"waiting for the way to clear", and their day ran 48 m and 20 m behind them.

That is walk-rails.mjs at a **wall** (ground kind 2) across their own line: a walk drawn through
a fence's corner or a building's edge.

- A car's side (kind 3) let them squeeze on after `stuck_road_s` or `stuck_s`.
- Someone stood in the way let them squeeze by after `stuck_s`.
- A wall only let go once they were over 0.5 m off their line. On it, they stood for ever.

**Fix.** After `wall_s` (3 s) at a wall they are let off the rails. Their walk goes on from
where they are, by the host, as it did before the rails. They are kept off that way for
`wall_off_s` (6 s), which walks them past the wall, so they do not rejoin and stand at it
again. Counted in `solid().rails.wall_let_go`.

**Checked headless after the fix:**

| Check | Result |
|---|---|
| Walkers stood at a wall | None in 3 minutes at 17:30. The walls let 119 go. |
| A/B, `__kerbsideWallLetGo` on / off / on | Jumps 29 / 28 / 45 |

The release does not add jumps.

A frame-by-frame trace over 150 s of every walker within 60 m found three who moved more than
1 m in one frame, twice each. The earlier "jumps" were mostly the probe's own artefact: 100 ms
samples against a headless page drawing about 11 frames a second. `peopleNow()` now also gives
`rail`, `dayX`/`dayZ` and `through`, for this kind of check.

## The first car drives up to its crosswalk

*"a car on chestnut and filbert which slowed down and began signaling a turn in the middle of the road"*

`Drivers.stopLine` measured a junction's box by its *widest* street. A car on Fillmore or Lombard
coming up to a side street waited short of a crosswalk as far off as the avenue's own width:
4–5 m short, the car ahead of it mid-block with its blinker on.

The box is now the street *across* the car's way (`acrossOf`): the widest street there that does
not run along the car's own way. A car on a side street meeting an avenue stops where it did
before. The approach braking (`sqrt(2·brake·toLine)`) was already a deceleration curve to the
line, not a crawl, so the lead car now drives at speed to a few feet short of the crosswalk.
The 40 m turn signal is unchanged and now lights at the right place.

## Smooth rush hours, a little more on the side streets (no more traffic)

*"smoothing the traffic change for rush hour day and night then routing a little more towards side streets"*

- **Departures by the minute.** Trips set off at an hour drawn by its figure in
  `traffic.by_hour`, then any minute in it. The rate stepped up or down on each hour; on the
  game clock an hour is three minutes. `minuteFromCurve` (fleet.mjs) joins the hourly figures
  with straight lines and draws the minute from that. The count across an hour's turn now
  changes by under 12% of the peak (it leapt from 0.28 to 0.65 of the peak at 6:00). Each part of the day carries
  the same share as before, within 3 points.
- **Routing.**
  - `class_preference`: arterial 0.80 → 0.85, residential 1.15 → 1.05.
  - Through traffic's `corridor_share`: 0.5 → 0.4 (commuters keep 0.55).
  - Corridors still carry most of the traffic, but a quiet street is no longer avoided at almost any cost.
- **Unchanged.** Volume: the owner said "leave the traffic alone".

## The loader's last stretch

*"the loader was stuck on 99% for a long time"*

- **What went wrong.** City mode's loader gave everything after the people came out one
  stretch, 0.80 → 1.00 over an expected 20 s, creeping to 99%. After that came:
  - the people and traffic moving;
  - the houses round you finished, up to 20 s;
  - the first view drawn and 2 s settled.

  Each of these took as long again, and a build that had stopped was let through only after
  90 s.
- **Five parts.** The bar is now five parts, each driven by what `worldLoadWaiting()` is waiting
  for (`cityLoadStage`, module 00):

  | Part | Bar |
  |---|---|
  | area | 0.40–0.72 |
  | settling | 0.72–0.78 |
  | people and traffic | 0.78–0.90 |
  | houses round you | 0.90–0.97 |
  | first view | 0.97–1.00 |

- **The area's guess.** 44 s was the Marina's. The four neighbourhoods took 68 s headless on
  this Mac, and the bar stood at 67% for 30 s. The guess is now 65 s, the clock runs to 80% of a
  part by its expected time, and the creep past it is twice as quick.
- **Measured pace.** Each part's duration is measured and kept, eased, in
  `kerbside:city-load-times`, so the bar runs at this machine's pace.
- **Stalls.** A stalled load is let through after 60 s (was 90 s).

## Checks

- `tests/city_bugs_1215.test.mjs`
- City node tests
- `test_page_loads` (City by default)
- Headless City runs, all ready in City mode with no exceptions:
  - **Loaded in.** 102 s both times.
  - **Loader.** The longest stand at one percent fell from 30 s to 15 s on this machine's first
    load. Later loads use the measured pace.
  - **Hidden car hits ignored.** 0.
