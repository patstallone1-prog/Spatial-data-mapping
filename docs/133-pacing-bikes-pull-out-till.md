# 133 — Pacing walkers, mid-road bikes, pulling out, the till question (2026-12-15)

The owner's list of 2026-12-15, and how shops are staffed.

## The walker who stopped and paced back and forth

*"an npc walking by stop and pace back and forth for awhile before continuing on"*

A headless probe watched every walker within 70 m frame by frame for 150 s. It flagged anyone
whose travel over one second reversed direction twice or more, then traced the worst for 25 s.
Two kinds of walker came out of it.

1. **Let off the rails at a wall, then pinned.** The wall fix of docs/132 lets a walker go
   after 3 s at a wall across their own line. Their walk then went on through the host, but the
   host's position for them was on the far side of that same wall. The close lock keeps everyone
   out of buildings, so it held them where they were: 16 s and more stood still, 12 m from their
   day. When the rails took them back, they walked to the wall again. That is the back and forth.
2. **Far behind their day.** One walker was 33–49 s behind, 62 m short of where their day had
   them, waiting at a crossing. Once a walker is that far behind, their day moves on to its
   next leg. They join it from behind and turn round.

**Fix (walk-rails.mjs).** Most walls across a walker's own line are thin: the walk was drawn over
a fence's corner or a building's edge. After `thin_s` (0.6 s) at a wall, the rails look along
the line for clear ground within `thin_m` (1.25 m). If there is any, the walker goes through
to it (`thruTo`, drawn `through` so the close lock lets them by). Only a thicker wall still lets
them off the rails. Counted in `solid().rails.thin_walls`.

**Still open.** In a headless run, 6 walls were thin enough to walk through and 46 walkers were
still let go at thicker ones. After the fix, the only walker stood more than 8 s was waiting at a
crossing light. A walk drawn through a whole building, often at the end of a walk "to home", is
still let off the rails and can stand. That needs the walks themselves drawn round buildings.

## A bicycle in the middle of the road

*"a biker biking in the exact middle of the road rather than in the correct lane"*

`BIKE_LANE` (people.mjs) put a shared-street bicycle at `half − 3.7` beside parked cars, with no
floor. On a residential street 6.8 m wide (half 3.4, the default for two lanes) that is −0.3 m:
on the middle line. It is 0 at half 3.7.

A car's lane is held at least `LANE_MIN_PARKED_M` (1.15 m) right of the middle. The bicycle
had no such floor. Now it is held to the same 1.15 m, and never past the kerb. A street wide
enough keeps the line it had, outside the parked cars' doors.

## Pulling out of a parking spot: two procedures

*"cars pulling out of parking spots both on roads and in parking lots which need different but
both precise procedures"*

Before this, a car at a kerb was blended sideways from its spot into the lane over 7 m, square to
the street. It used no signal, started at cruising speed, and waited for a gap only when
something was already on it. Out of a lot stall it drove forward through the stall's end, turned
at once to face the street, and joined it without a stop.

Now, in fleet.mjs `PULL`:

**From a kerb spot**

1. The car stands in its spot with its body at the kerb (`dodge` set to the parking lane), so the
   car coming up the lane does not stop for it. Its left signal is on.
2. After at least `signal_s` (1.6 s), it waits until the lane beside it is clear and nothing is
   coming within `merge_look_m` (30 m), or `wait_most_s` (25 s) has passed.
3. It is steered out at no more than `speed` (2.6 m/s). The lateral offset is brought back to
   the lane a little per metre (`swing`), and its body faces the way it goes (`bodyTurn`).
4. The signal goes off once it is in its lane.

The page no longer lays its own blend on top of a car the rules drove out (`easeToSpots`
`steered`). A car the page draws without the rules gets the same arc with its heading
(`spotTurn`).

**From a lot stall** (stalls are nose-in)

1. **Backs out.** It reverses straight back `back_straight_m` (2.6 m), then round a quarter turn
   of radius `back_r_m` (4.6 m), to face whichever way along the aisle is nearer the way out
   (`backOutPath`). It moves at `back_speed` (1.1 m/s) and is drawn reversing.
2. **Stands a moment** (`back_pause_s`).
3. **Crosses the lot** at `lot_speed` (3 m/s) to the lot's edge, and stops short of the street's
   carriageway.
4. **Waits at the edge.** It stands at least `exit_stop_s` (1.2 s) with the signal for the way it
   turns, until nothing is coming within 30 m.
5. **Turns onto the street** slowly, and the signal goes off.

Counted in `driverTally()`: `pull_kerb`, `pull_lot`, `pulled_out`, `left_lot`.

**Why pull-outs never finished at first.** A visitor's leg is made again by each scan, so it
kept no route. When the frame's planning allowance deferred its route, the car was left out of
the rules for that frame, and its state went with it: every pull-out started and none finished.
The page now keeps the route each car was given for its leg (`legRoutes`) and reuses it while the
new plan waits.

Headless, at 17:30 after that fix: 14 of 15 kerb pull-outs finished, and 5 of 10 lot pull-outs.
The rest were still under way when their cars left the scan round you. There were no crashes.

**Not done yet**

- The drive across a lot is a straight line to the street. The lot's aisles and entrance are
  built in the page (module 14 `way._parking`) but are not handed to the traffic.
- A kerb car with another parked close ahead does not back up first.

## The till question, always

*"when you walk up to the counter in a store the prompt always pops up allowing you to pay, leave
and gain the items"*

Five things could stop the question appearing:

- **Empty basket.** With nothing in it, there was no question at all.
- **Closed lane.** A lane closed at this hour gave no question.
- **Bars.** A bar was never registered as a till.
- **Long counters.** A fitted interior's counter was measured from its middle, so its customer
  end could be more than 2.3 m away.
- **Staff out of reach.** The stand-in clerk at the counter stayed away whenever one of the
  shop's own was within 8 m stocking shelves, which is too far to greet you.

Now, at any till (shop-floor.mjs `offer`):

| You carry | The question | Buttons |
|---|---|---|
| Something | "Buy … for $… + tax?" | Buy, Buy and leave, Not yet |
| Nothing | "Nothing to pay for yet" | Leave the shop, Keep shopping |

A closed lane's shopper is served by the open lane's cashier. A bar is a till. A fitted counter
is measured from its edge. The counter's stand-in greets you whoever else is about.

## How shops are staffed (not changed here)

- **Headcount** (`staffing.mjs staffNeed`). The people on the floor at once for the kind and
  size of shop, times its open hours over a 38-hour week, rounded up, plus a manager. A typical
  small retail shop has about 3 staff; a grocery more.
- **Who fills them** (`Staffing`). Each worker takes the least-staffed matching job within 1.5 km
  of home. About 6% of jobs stay vacant, and shortages are filled from over-supplied trades.
  Only businesses within `staff_ring_m` (1,250 m) of you have staff at all.
- **Shift templates** (rules.json `jobs.roles.*.shifts`). Each worker has one template:
  - clerk: 9–17 or 12–20
  - grocer: 6–14, 14–22 or 22–6
  - barista: 5–13 or 11–19
  - bartender: 18–2
  - pharmacist and teller: weekdays only
- **Shifts still follow the posted hours.** `routines.mjs fitShift` trims each shift to between
  just before opening and just after closing, and gives no shift on a day the place is shut.
- **So a shop's own staff are there only some of the day.** A retail shop open 10–18 has clerks
  roughly 9:40–18:15, and less where all its clerks drew the same template.
- **When none of its own staff is there, you can still buy.** The till does not need them, and
  the counter's stand-in clerk greets you.
- **Entry still follows the posted hours.** `view.mjs enterBuilding` and the door actions
  (`shopHoursNow`, `letIn`) still refuse entry to a shut shop unless you work there or own it.
  The choice to let players into NPC shops at any hour is not in the code yet.
