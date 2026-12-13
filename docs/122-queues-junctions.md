# 122 · Queues that move off together, and what heads a jam

2026-12-13. The owner, after docs/121:

> continue on your not fixed category and make sure all cars in a queue are starting movement at
> the same time and just keeping space between rather than each waiting for the one ahead to pass
> the intersection fully.

## Moving off together

In the rules alone a queue stood at its full room (2.5 m) already moved off in one tick. Three
things in the way of that, each found by timing a six-car queue at a light (a node run of
`Drivers`, now `tests/city_queue_room.test.mjs`) and the live tracker's new `queue_starts`:

- **Stood nearer than its standing room** (set there by the last pass, or crept up), a car was
  held until the one ahead had drawn the whole room clear: the sixth of six stood 1.3 m apart
  moved off 2.3 s after the first, and 6 to 9 s behind a crawling line. With half a queue's room
  to its bumper it now goes as the one ahead goes, from the moment that one moves, and a little
  slower once they are rolling so the room comes back (`TRAFFIC.reopen_ms`). Six cars 1.3 m
  apart: all in the same tick.
- **The last check before a move** tried each step against where the car ahead *was*, so a close
  follower was "blocked" car by car. Behind one that is itself moving off as fast, it goes.
- **Held as drawn** (docs/120-121): a car the last pass held behind another stayed held until
  that one was a car's room clear, and 0.3 s more. It is let go the moment the one ahead moves
  off the same way (`solid.mjs limits`), and the hold lasts 0.12 s.

A stop sign is still a stop for each car in turn (the law: each comes to the line, stands 1.4 s,
and goes): there the queue moves up together behind the one leaving, 5 s a car.

## What heads a jam (the tracker, the clock held at 17:30, the heaviest hour)

Each stall's chain is now followed through what a junction wait is waiting on (`waitsOn`) and
names what an anonymous blocker is (`blockerKind`). What headed the minute-long stalls, and what
was done:

| head of the queue | was | done |
|---|---|---|
| a parked car told to the rules, no room to go round | 33 of 196 half-minute stalls | passed as it is (`passTold`, 12 s) when the way round has no room or it is not in the driver's own lane; never a dead stop at the last check |
| a car pulling out, and the car passing it | each stood for the other a minute | the one pulling out or in gives way: a passing car is not held for it |
| two cars each held for the other | 65 to 75 s | `holdDrawn` is refused for one that is itself waiting on this car |
| a car backing out of a queue for 55 s across a junction's way out | | three failed tries: it gives up going round for 12 s |
| a kink through a junction's nodes (52 and 143 degrees, 1.5 m apart) | driven as laid | jogs of 126 degrees and more beside a piece under 4 m lose their node (`ROUTE_JOG_RAD` 2.2) |

## People behind glass

A picture through a shop's window (and the list of who is in it) showed two of the staff at the
same point to the centimetre: everyone behind a store's till was put at the till's middle
(`placeInShop`), two and three figures in one another, shimmering. Each has their own place along
it now.

## In the page

Four rush-hour runs of the tracker (clock held at 17:30, four minutes each) on this work. Runs
differ a great deal with where the load falls, so one run is not a measure:

| run | cars stood 60 s+ | 120 s+ |
|---|---|---|
| before the changes in the table above (two runs) | 83, 79 | 4, 8 |
| with them, part way (two runs) | 126, 157 | 55, 48 |
| the finished code (`docs/traffic-audits/2026-12-13-track-rush.json`) | 15 | 0 |

`queue_starts` in the last run: 17 cars stood behind another that moved off; 8 followed inside
0.6 s. Of the 9 slower, a probe of what the rules had at that moment (`sim` in each example)
showed 4 were behind a car *backing up* (drawn moving, not moving off: the tracker no longer
counts those), 3 were not following that car at all (giving way at a junction, a parked car, a
cab), and 1 was a real 5 s lag after backing up itself.

## Not fixed

- **Rush-hour jams are not shown to be fixed.** One good run (15) after two bad ones (126, 157)
  on nearly the same code is not proof; the heads left are a light with the next junction's
  queue reaching back, a bus or cab stood in the lane, and someone stood in the road.
- **Who stands in the road for a minute** (a patrol car waited 66 s for one; a driver "giving
  way" 27 s to someone crossing) was not found.
- Passing a bus at its stop, or a queue, by the other lane is refused by design.
- A change tried and taken out: letting a car squeezed under half a queue's room go with the one
  ahead. No gain in the page, and three times the close snaps in its one run.
- Nobody has watched any of it. The glass fix rests on one picture and one list, and was not
  pictured again after the change.
