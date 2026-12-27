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
| Within 240 m | driven by the rules, by where it is *drawn* or where its day has it, whichever is nearer (the website had this, Unreal had not) | `server/live/sim.mjs` |
| Driven, and past that | kept if its own way 3 to 12 s on, and yours, bring it back; else let go of 60 m past the line, not 192 | `watch.mjs` `wants`, `soon` |
| Far off | looked at again after half the time the two of you would need to meet head on (0.25 to 5 s), at once if it is on its way to you; never one that Unreal is told of | `rest`, `nextMs` |
| Seen, or fast (over 8.5 m/s), or behind another that rolls | thought about every step | `light`, `fleet.mjs` |
| Not seen, not fast, nobody ahead | thought about four times a second; between, it goes on as it was going, never into anyone, and thinks at once if somebody on foot is near its way | `fleet.mjs` `coast` |
| Coming into the rules | behind the queue it had gone into (more than 120 m from you), and no faster than it can stop from; so is whoever is near it | `setBack`, `cameIn` |
| Kept out because the street is full | till it is well away. It had been let out at the line, set back behind those it had gone through, and stood for one step in a queue 80 m nearer to you | `sim.mjs`, `gatedLegs` |
| Longer body | to one coming across its way a car is longer by a quarter of a second of its speed, and that one to it | `TRAFFIC.long_s` |

## Before and after

`scripts/vehicle_overlaps.mjs`, three minutes each, on foot and driving with the police after you, seeds 0 to 3, old and new on one Mac beside
Unreal; pairs more than 0.3 m into each other and no more than 400 m from you; the eight runs added up:

| | Before | After |
|---|---|---|
| Pairs | 1,335 | 173 |
| ... for over half a second | 82 | 46 |
| Hops of 3 m and more in a step | 4,719 | 218 |
| Crashes of their own | 16 | 2 |
| Waits of a minute | 117 | 61 |
| Longest wait, mean of the runs | 86 s | 67 s |
| Cars under way within 150 m, and their speed | 27 at 2.91 m/s | 35 at 2.60 m/s |
| ... so car-metres a second | 79 | 90 |
| Heap | 468 MB | 480 MB |

**Each car about you is a tenth slower, and more traffic gets through.** Those that went through the queues now stand in them. The runs differ
much from one to the next: two settings a little apart cannot be told from one another by eight of them.

## Tried

- **Longer bodies for whoever stands or goes ahead as well** (the owner's idea as first built): a tenth slower on one pair of runs, no crash
  fewer. Kept for those coming across only; what it does there alone was not measured.
- **Taken on 100 m further out where its way comes to you** (`early_m`): as few crashes, but slower (2.43 m/s) and twice the waits of a minute.
  With 40 m: three crashes in four runs. Left at nought, and can be turned up.
- **Every car that is not seen thought about less often**: each in a rolling queue a quarter of a second late, one after the other. Not in queues now.

## Not done

- Past 600 m, at night with few cars out, those that go by the timetable still go through each other (they are told to Unreal because there are
  fewer than 140 nearer). Nobody can make them out.
- The website runs the same rules; its own counts are not in the table.
