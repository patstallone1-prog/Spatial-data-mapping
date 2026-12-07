# 116 · More people out of doors, and a ledger of who works where

2026-12-07. The owner's ask (the last two of four; the sidewalk and shop fronts are docs/115):

> add more NPCs, I have barely seen a walker or vehicle while exploring. I believe this is because
> many of them are spending all their time inside either stores, at home or at work. Move up
> walking as an activity priority; make sure they are not lingering in stores while shopping ...
> while on leisure time and going to different stores try routing to a few more / farther away
> ones ... this is on top of writing in another roughly 20% new population with houses,
> transport, jobs etc.
>
> create an estimator for each store by type and size to realistically estimate how many
> employees each store needs and the breakdowns ... respread where the NPCs work to cover each
> business ... keep a log of where every NPC and player works, the job, the pay ... every NPC
> should get a 50/50 chance to switch jobs every 6 months staying in a similar area and pay ...
> set each NPC on its own schedule ... update the job listings daily to reflect what is truly
> available.

## Why the streets were thin

Measured in the page (Chestnut and Fillmore, the clock held at 17:30, the same procedure on
main and on this branch): 110 people within sight on main, 86 of them residents out of doors.
The residents are all there (15,893 followed in the Marina); what was thin is what is drawn. On
20 November the share of residents' walks that are drawn was cut to 28% (`density.walks_seen`)
after the owner counted too many. That, a 40% chance of a walk on a free day, and a fifth of
people staying in all day, is the street the owner then walked.

## What changed (docs/city/rules.json, routines.mjs)

| Rule | Was | Now |
| --- | --- | --- |
| Share of walks drawn (`density.walks_seen`; `represent.hi` 2.5 to 1.3 so no walk is drawn more than once) | 0.28 | 0.6 |
| A walk on a day with room for one (`routine.stroll_chance`) | 0.4 | 0.7 |
| People who stay in all day (`routine.homebody_share`) | 0.2 | 0.12 |
| Errands, meals out, evenings out (chances) | 0.45, 0.35, 0.18 | 0.55, 0.42, 0.24 |
| Followed residents a home (`households.cap`), redundant flatmates left out (`density.trim.share`) | 6, 0.5 | 14, 0.15 |
| Visitors' cars and walkers (`visitors_per_place`, `visitors_max`) | 1.8, 12,000 | 2.2, 15,000 |
| In a shop: groceries, pharmacy, hardware, bank, post, coffee (minutes) | 15-35, 8-20, 15-30, 10-20, 10-20, 10-25 | 12-28, 6-14, 10-22, 8-16, 6-14, 8-18 |

A meal, a drink, a game, the gym: of the three places looked at, the middle one for distance is
taken (to 1,800 m), not the nearest, so the way there is a real walk, ride or drive. An errand
still takes the nearest of its three.

Fixed on the way (found by the larger population): someone who works out of doors by their own
home went from "looking round the shops" to their site in one step; that stroll is no longer put
in before outdoor work.

Result, same spot and hour: **245 within sight (225 out of doors)** against 110; 134 of them out
for a walk. **19,332 residents followed**, about 22% more, each with a home, a household, a way
of getting about and a role as before.

## The jobs (docs/city/staffing.mjs)

- **The estimate** (`staffNeed`): a business's positions from what it is and its floor area, times
  the shifts its opening hours need. A 70 m2 restaurant: 5 line cooks, 7 waiters, a manager, a
  head chef. A 320 m2 one: 15 cooks, 23 waiters, 3 hosts, 5 dishwashers, a manager, a head chef.
  A corner store: 3 cashiers and a manager. An 1,800 m2 supermarket: 34 cashiers, 34 grocery
  clerks, 12 on the counters, a manager and 4 assistants. Offices, hotels, schools, banks,
  pharmacies, salons, bars, cafés, bakeries, laundries, garages likewise. Each position is one of
  the rules' roles (its shifts and base pay) with its own title and a pay factor: a restaurant
  manager is paid 1.6 times a waiter.
- **The spread**: workers of a role are dealt over the businesses that have it so that each is as
  fully staffed as the others, within 1,500 m of home (it was the nearest of three to home).
- **The ledger** (`rows()`, `kerbsideCity().jobsLedger()`): every job held: who, where, position,
  title, pay, since when; the player's own first.
- **Changing jobs**: every 182 days, on a day of their own (by their id), a worker has an even
  chance of looking: a seat in their own trade, within 1,200 m of the one they have, paying
  within 15%, at a business no better staffed than the one they would leave (unless it pays
  more). With none such, they stay. A change of trade remains their career's (npc-economy.mjs).
- **Openings**: about one seat in seventeen is vacant at any time (a month each, on its own
  calendar), plus the seats nobody could be found for. The online Jobs list is now those seats
  for the roles a player may take, with the position's title and how many are open; it changes
  from day to day, and a job the player holds takes its seat.

In the Marina on the day measured: 525 businesses, 13,658 seats, 13,069 workers placed, dealt in
0.2 s (once a game day and when the district grows).

## Checked, and not

- The page loads with no exception on the final code; 37 frames a second in the run measured.
- `tests/city_staffing.test.mjs` (the estimates, the even spread, the same answer in any order,
  the ledger, openings that differ from day to day, staggered moves within reach and trade);
  all 1,474 Node tests pass.

Not done, and limits:

- **Businesses are not evenly covered across trades.** A business gets its share of the workers
  its trades have, and the population has many more office workers than the Marina has desks
  and far fewer cooks and waiters than its restaurants need (the middle business has 54% of its
  seats filled, a tenth of them 20% or less, and offices up to twice over). Changing people's
  trades to fit is their careers' matter and was left alone.
- The player's wage is still the role's, not the position's; applying for "Restaurant manager"
  takes the server role's job at that place.
- A seventh or eighth member of a large household who is driven to a weekend market can be set
  down a quarter of an hour early and is out of sight until it opens (2 of the test's sample).
- Vehicles were not counted separately; the visitors' fleet is a fifth larger by rule.
- Dealing the jobs takes about 0.2 s at the start of a game day: a possible hitch then.
- Whether 245 in sight is now too many is the owner's to say: it is one number
  (`density.walks_seen`).
