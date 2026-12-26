# 182 · Which cars are followed, and how closely: by distance, by where they are going, and by speed

2026-12-26. The owner:

> implement distance direction and speed based car tracking if not in place so cars out of high LOD zone but with a route
> going through and getting close are tracked more frequently then far ones ... cars the player can actually see or that are
> going very fast have a higher crash risk can be more simulated and tracked so they can react quicker ... it could also try
> seeing if by extending the car hitboxxes to be longer that reduces crashes. the goal is less overlap or non player cuased
> crashes without reducing speed or severly hurting memory usage.

## What there was

The drawing side of the website had it (`detail.mjs`: finer along your way and where you look). The driving had not: within 240 m
of you a car was driven by the rules (`fleet.mjs` `Drivers`), past that by its day's timetable, which meets nobody; once driven,
till 432 m, whichever way it went; and every driven car was thought about in full on every step.

## What was wrong with it (`scripts/vehicle_overlaps.mjs`)

- **The crashes nobody caused were at that line.** Both of a three minute run were a car that had come into the rules 0.0 and 0.6 s
  before, doing 9 and 13 m/s, a few metres behind a queue. A car *put down anew* was slowed to what it could stop from; one that
  came in *where it was drawn* was not.
- **In Unreal, cars held back in sight were driven by nobody.** Held behind others, drawn 200 m from you, its timetable already
  100 to 260 m further on: only the timetable's place was asked how far off it was, so it stayed on the timetable and slid through
  whoever it met. Of 145 such car-moments looked at, 137 were this.
- **Cars that went by the timetable had driven into the queues** they met, and coming into the rules there they stood in them.

## What there is now

| | How | Where |
|---|---|---|
| On its way to you | its own way 3, 6, 9 and 12 s on, and yours: within 240 m by then, it is driven by the rules from as far as 340 m | `watch.mjs` `wants`, `soon` |
| Going away | let go of 60 m past the line, not 192 | `wants` |
| Far off | looked at again after half the time the two of you would need to meet head on (0.25 to 5 s) | `rest`, `nextMs` |
| Seen, or fast (over 8.5 m/s) | thought about every step | `light` |
| Driven, not seen, not fast | thought about four times a second; between, it goes on as it was going, never into anyone, and thinks at once if somebody on foot is near its way | `fleet.mjs` `coast` |
| Coming into the rules | behind the queue it had gone into (more than 120 m from you), and no faster than it can stop from; so is whoever is near it | `setBack`, `cameIn` |
| Where it is | the nearer of where its day has it and where it was last drawn | `server/live/sim.mjs` (the website had this) |
| Longer body | as it looks along its way it wants room for its own length and a quarter of a second of its speed more, and so for one coming across | `TRAFFIC.long_s` |

Nothing is kept for it but one small record a far car.
