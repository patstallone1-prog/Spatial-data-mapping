# Traffic against the rush, and nights with people at work (docs/160)

The owner, 2026-12-23: at least a quarter of the traffic should always go against the main
direction, by moving people's homes, with nobody new made; the homes to let kept in step; and the
staff of bars, hospitals and the like out on the roads at night.

**What was wrong**, measured on City mode's whole area (`docs/city/tide.mjs`, every drive of a day):

- Of the commuters, none went against the rush: at eight in the morning all came in, at six all left.
- Four in five went south in the early morning. The homes with followed residents are those round the
  player, and the Marina's are at the bay's edge, so whoever drives out of one drives south.
- Before two in the morning nothing drove: the day's planner began two game hours late.
- Every commuter who works here kept office hours, a bartender too, and set off when the shift began
  (a four-minute drive is an hour of the game's morning).

**What changed** (`docs/city/fleet.mjs`; figures in `rules.json` `density.commuters`):

- A quarter of the 2,000 commuters there already were (`lives_share`) have moved into flats of the
  district's that nobody lived in, and work outside it: out in the morning, home in the evening. Half
  of them work nights across town.
- Of those who work here, 70% (`near_share`) live here too, uphill of their work, and drive north to it
  in the morning.
- Each has a flat of their own (`Roster.flatOf`), never one a player has. It is off the week's homes
  to let and for sale.
- Hours are the trade's own (`rules.json` `jobs`): bars to two, wards overnight, cleaners 22 to 6. Someone
  on nights is at work at midnight with the car at the kerb, and in the same job the next day.
- They leave in time to be there when the shift begins.

**Now**: over any three hours, at least a quarter goes against the rest: in and out, east and west,
north and south (`tests/city_tide.test.mjs`). Single streets differ: Franklin is one way, and
Fillmore at eight in the morning is about a fifth northbound.

Unreal runs the same code (`server/live`), so it has the same people and homes.
