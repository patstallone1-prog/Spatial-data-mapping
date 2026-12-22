# 150 — Doors into work: customer or employee

What the owner asked for: a shop with a game behind it asks at its door whether you come in as a
customer or an employee; an employee is put straight into that game. The old pay stays, with a bonus
at milestones of hours worked. The old job board and the interviews go; a new board shows who needs
people now. Better-paid jobs ask for hours.

## At the door

Enter at a door where a kitchen or a repair bay is played asks *"Enter as a customer or an
employee?"* (`docs/city/portal-door.mjs`). Any other door opens as before.

| Answer | What happens |
|---|---|
| Customer | The interior or counter as it was |
| Employee | Taken on if you do not work there, clocked in, and into the game |
| Employee, holding a job there that is not the game's (a server) | Your shift out on the floor, with its tasks; a third choice offers the game's own job |
| Owner of the business | Your kitchen or bay, with no wage |
| Someone else's business | Asked only if you work there or it has an opening for the game's role; its owner's terms, no hours asked for |

* Click, or 1 / 2 (3), or the arrows and Enter. Esc, ×, or walking off puts it away. The keys are
  taken only while it is up; nothing new is bound for the rest of the game.
* It says what you would be, the pay, the job you would leave, the next rung and how far off it is.
  Shut, or with a record the job checks for, the way is shown closed with the reason.
* The door's action reads *"Go in: …, as a customer or to work"*. That is the only mark on it.
* Leaving the game (Esc, or going too far) clocks you out and pays.
* Only two trades have a game: food shops (`kitchen.mjs`) and repair shops (`workshop.mjs`).

The world decides, not the page: `start_work` and `workOffer` in `docs/city/careers.mjs`.

## Hours

`player.career = { ms: {family: ms}, total, paid: [hours], last }`, counted in `payWork` from the
stretches it pays for. A stretch with nothing done counts for neither.

In a kitchen or bay the work is judged by the hands, in real seconds: paid while something was done
in the last 120 s, sent home after 300 s with nothing done. The old rule (a finished task every ten
game minutes, about 30 real seconds) would have sent a cook home from the stove. Other jobs keep it.

Two things were needed for there to be work:

* A repair shop of the city's own has a car driven in when its bay has none (`workshop_walk_in`).
  Only the world can make that driver.
* While all shops are open round the clock, a kitchen is never quieter than `tickets.quiet_busy`.

Late starts are docked as before, but going back in during the same rostered shift is not late again,
and nor is the shift you were taken on in.

## What each job asks for

`rules.json careers.ladders`. Hours are in the job's own line of work unless it says "any".
A rung with the role's own pay uses the BLS figure already in `jobs.roles`; the rest are
approximations (the role's pay times the factor `staffing.mjs` has for the position, or a plausible
wage between its neighbours).

| Line | Rungs: pay an hour, hours asked |
|---|---|
| Cook | Dishwasher and prep 19.66, 0 · Line cook 23.98, 5 · Sous chef 28.90, 25 · Head chef 34.77, 50 |
| Baker | Helper 19.66, 0 · Baker 23.04, 5 · Head baker 32.26, 50 |
| Barista | Barista 21.44, 0 · Supervisor 25.30, 25 · Manager 30.02, 50 |
| Mechanic | Lube technician and helper 22.50, 0 · Mechanic 33.03, 25 · Master mechanic 42.94, 100 |
| Server | Host 19.48, 0 · Server 20.51, 0 · Restaurant manager 32.82, 50 |
| Bartender | Barback 19.18, 0 · Bartender 21.98, 5 · Bar manager 32.97, 50 |
| Shop | Stock 19.38, 0 · Assistant 19.98, 0 · Assistant manager 24.98, 25 · Manager 30.97, 50 |
| Grocery | Stocker 20.62, 0 · Clerk 21.04, 0 · Counter 22.72, 5 · Assistant manager 26.30, 25 · Manager 33.66, 50 |
| Salon | Reception 20.38, 0 · Stylist 23.98, 5 · Manager 31.17, 50 |
| Hotel | Housekeeper 25.04, any 5 · Front desk 26.29, 25 · Manager 47.58, 150 |
| Others | Laundromat, gas station, parking: 0 · Janitor, guard, taxi: any 5 · Delivery: any 25 |

Cook, baker and barista hours are all cooking. A step up is given the next time you go in. The raises
for twenty good shifts are unchanged, but stay within a rung. Recruiters offer the best rung your
hours reach.

## Milestones

| Hours | 1 | 10 | 50 | 100 | 250 | 500 | 1,000 |
|---|---|---|---|---|---|---|---|
| Bonus | 10 | 40 | 200 | 400 | 1,500 | 3,500 | 8,000 |

Once each, on total hours, taxed as wages, booked as `bonus`. A careers fund pays, not the employer,
so a player's business is never charged. A notice says so, the boss writes, and the phone shows the
next one. A game hour is about three real minutes on average, so a thousand is about fifty real hours.

## The board

Phone → Assets → Jobs (`jobBoard` in `careers.mjs`). It lists the seats nobody holds in the city's own
ledger of jobs (`staffing.mjs`) and the openings players' businesses post. First the three best fits, each a different job
(nearest what you earn or could earn, then the work you know, then distance), then the rest open to
you, then those that ask for more hours. Each has the pay, the place, how far, the hours asked and
yours, and a button to show it on the map. A job with no game is started at the place, from its row.

The Shop's Jobs tab is gone. NPC hiring, pay and job switching are untouched.

## Saved games

Converted on loading (`CityWorld.fromJSON`), kept at the next save. No database change.

* Tasks done become hours, ten game minutes each; never fewer than the year's wages paid for, nor
  than the job now held asks for. Job, pay, title and `experience` stay as they were.
* Milestones already passed are paid at the next pay.
* An interviewer's thread stays readable, its questions closed, and becomes the boss's if you start
  there.

Tests: `tests/city_careers.test.mjs`, `tests/city_portal_door.test.mjs`.
