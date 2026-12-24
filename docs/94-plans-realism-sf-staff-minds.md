# 94. Plans: a city that feels real, all of urban San Francisco, staff who work, people who think (2026-12-01)

> **Status, 2026-12-23:** PARTLY BUILT, still the main plan. Built: real opening hours, litter and refuse (docs/95), the first four neighbourhoods and the moving window (docs/124), the NPC engine (docs/106). Open: sound, busyness, staff who work (C), needs and perception (D), the rest of San Francisco (B).

Plans only. Nothing here is built yet. They were written during the 12-01 audit (docs/93), from
what the code does today. Every section ends with an order of work and what would prove it done.

## Where things stand (what the plans build on)

- **People** follow seeded day schedules: shifts, errands, meals, evenings and the kinds of day
  (`docs/city/people.mjs` daySchedule, `routines.mjs`). They are walked by `fleet.mjs` (routes,
  lanes, crossings) and, inside a walked shop, by `npc-steer.mjs`:
  - NavGrid A*;
  - queues at tills and doors;
  - tasks of a few steps.
- On top of the schedules:
  - temperament (`temperament.mjs`) picks a reaction to a car or a fight;
  - `social.mjs` handles who talks to whom;
  - `npc-context.mjs` builds the facts that DeepSeek gets for a conversation (`/api/npc`).
- **Nobody changes plans** because of what happens to them. The schedule is the plan: a closed shop,
  rain, a crash ahead or a friend met on the way changes nothing except the step in front of them.
- **Shop staff** stand along the counter, and every 18 s pick a new spot along it, now and then (15%)
  at the back (`people.mjs` indoorSpot). In a dining room they stand in a row behind the counter.
  The work itself is only numbers: `enterprise.mjs` counts serve/restock/clean hours against what
  the shop needs, and the shelf-fill share comes from it. Nothing on the floor shows it.
- **The city mode is the Marina**: module 30 `cityLock` boxes the living city to that area. Six
  more San Francisco regions are built as viewable models (corridor, Mission, Haight-Castro,
  Sunset; SoMa and Richmond listed, not built). None of them has the Marina's street data:
  - measured kerbs;
  - census parking and paint;
  - survey trees;
  - Opus storefront readings;
  - dressed interiors.
- **Sound**: the only audio in the city is the siren (police) and the court. There is no street,
  traffic, crowd, weather or interior sound at all.

---

## A. Why it still feels generic, and the plan against it

The world is accurate in shape but too *orderly*. Real streets are full of small frictions with
causes, and those causes repeat on a schedule people learn. What is missing, by how much it would
change the feel:

1. **Sound** (largest single gap). Every street has a bed of sound that tells you where you are:
   - traffic hiss rising with speed and wet roads, buses kneeling, brakes;
   - a cable car's bell, the foghorns off the Golden Gate in fog;
   - gulls by the water, café clatter through an open door, a leaf blower, a garbage truck at 7 am.

   Plan:
   - one positional sound graph, Web Audio with a PannerNode per emitter, pooled to 24 voices;
   - fed by what already exists: cars from `wheels()`, people from `drawPeople`, shop doors from
     `refreshDoors`, weather from `wetNow()`;
   - the fog horns on the real schedule they keep, which is fog-driven;
   - recordings: CC0 field recordings (freesound CC0 only), tagged in `object-catalogue.json` beside
     the friction and material data, so a surface has a footstep sound like it has a grip.
2. **Scheduled frictions from the city's own records**, each a real dataset with a real rhythm:
   - **Street cleaning**: DataSF *Street Sweeping Schedule* by block side and hour. Cars move off
     the night before, tickets come for those that don't, and the sweeper drives the block.
   - **Garbage day**: Recology collection day by block. Three bins at the kerb the night before, the
     truck at dawn, bins left out on the pavement afterwards (walkers step round them:
     `npc-steer` obstacles).
   - **Construction and street-use permits**: DataSF *Street-Use Permits* and *DBI permits*. A
     scaffold over a pavement, a closed lane with cones and a flagger, a crane over a lot, a
     dumpster in a parking space with its permit sign.
   - **Utility work**: PG&E / SFPUC trenches, steel plates in the road that thump when driven over.
   - **311 cases** (DataSF *311 Cases*): potholes, graffiti, broken lamps, overflowing bins, each
     placed where it was reported and fixed on the city's median time to close.
3. **Double parking and kerb conflicts**: the real cause of most Marina traffic snarls.
   - Delivery vans (UPS, Amazon) and ride-hail pick-ups stop in the travel lane or the bike lane
     with hazards on.
   - Cars behind wait, then go round over the centre line: `fleet.mjs` already overtakes a stopped
     bus, and the same move with a rate.
   - The rate per block from the census and shop count (deliveries ∝ shop count; pick-ups ∝
     restaurants × evening hour).
4. **Businesses with real hours and real busyness**:
   - OSM `opening_hours` where tagged, else hours by kind;
   - "for lease" in the windows of the empty frontages (the storefront readings already mark vacant
     fronts);
   - lines that form where and when they really do: brunch on Chestnut at 11 on a Saturday, a
     coffee shop at 8:15. Popular-times shapes by kind of business and day of week;
   - sold out, cash only, closed for a private event, a hand-written "back in 10 min" sign.
5. **People being imperfect**:
   - crossing mid-block when no car is near (by temperament);
   - rolling a stop sign; looking at a phone and drifting; stopping dead to read a menu;
   - a couple disagreeing on the way; a parent holding a child's hand; a dog that stops to sniff.
   - Each a small rate in `temperament.mjs`, never a script.
6. **Weather and light as San Francisco has them**:
   - the afternoon fog that comes in over the Marina and the Sunset in summer while the Mission is
     clear;
   - wind off the Bay in the afternoon;
   - fog drip under trees: wet pavement in a ring under each tree, though it has not rained;
   - the low winter sun along the east-west streets.
   - Data: NOAA hourly observations at SFO / the Presidio, and the marine-layer climatology by month
     and hour.
7. **Wear and history on things**:
   - paint faded at the busiest crossings (by traffic volume);
   - gum and stains thickest by bus stops and shop doors;
   - car bodies with dirt, a dent, a parking permit sticker for that area (RPP letters by area);
   - each building's paint age from permits.
8. **The city remembering**. Done in the world record: dented cars stay dented, a ticket comes in
   the post, a shop owner remembers you stole, a neighbour waves because you helped.

**Order of work.**
1. Sound graph with 10 emitter kinds.
2. Street cleaning and garbage day: two datasets, the same "scheduled kerb event" machinery.
3. Double parking.
4. Hours and busyness.
5. Imperfect people.
6. Fog and wind.
7. 311 and permits.
8. Wear.

**Proof:**
- a 2-minute recording at Chestnut & Fillmore on a Saturday at 11 and on a Tuesday at 7 am, which
  should look and sound different;
- a check that every friction on screen names its record (a `basis` field, like the catalogue's).

---

## B. All of urban San Francisco (plan; nothing built)

**Unit of work: the neighbourhood.** SF Planning's 41 *Analysis Neighborhoods* (DataSF), each about
the Marina's size. Each goes through the same pipeline the Marina went through, in this order:

| Step | What | Source | Marina cost (measured) | City-wide estimate |
|---|---|---|---|---|
| 1 | Streets, kerbs, islands, paint | SFMTA linework, curb ramps, DataSF paint; lidar for kerb heights | days of hand fixes | automated + review by confidence score (docs/74) |
| 2 | Parking and lanes | SFMTA parking census (city-wide), meters | — | data is city-wide |
| 3 | Trees | DataSF street-tree survey (city-wide) + EPT crowns | — | crowns per tile on cloud |
| 4 | Buildings, heights, roofs | DataSF footprints + City3D/3dfier/GBA (docs/68) | done | ~160k buildings |
| 5 | Storefronts | Opus wall reading (docs/69) | 245 walls, $49 | ~15k commercial fronts, ~$3k |
| 6 | Interiors | interior engine + dressing (docs/90) | ~11 h at 3 workers | ~160k buildings: cloud only, by need (see below) |
| 7 | Living city | people, households, jobs, shops | Marina | population by census block |

**Runtime changes that are needed first.** These are the real work; the data mostly exists.

1. **`cityLock` becomes a moving window.**
   - The living city runs in the neighbourhood you are in plus the ring around it.
   - The next neighbourhood is prepared while you walk toward it (the region streaming that
     `kerbsideOpenFullRegionAt` already does for the model).
   - A crossing hands the people and cars on the boundary from one district to the next.
2. **The simulation split by area.**
   - Today one `City` holds the district.
   - City-wide it is a set of district simulations. Only the one you are in (and its neighbours) is
     stepped person by person; the rest are kept as counts by hour (who is at work, at home, on the
     road) and turned into people as you arrive. This is what `scanBegin`/tracked tiers already do
     at small scale.
   - Commuters cross districts as trips, not as walkers.
3. **The world server stops being one record.**
   - Today every action rewrites the whole world under one CAS: about 150 players, 8–10 actions a
     second city-wide (memory-trim-pass).
   - City-wide that needs a row per player, a row per business, and an append-only event log,
     sharded by district.
4. **Frame budget.**
   - Today about 4 M triangles and 600 draws hold 60 fps on the M4 Air.
   - The Marina alone draws 17 M triangles at spawn.
   - A bigger area needs every far block as a merged HLOD (one mesh and one material per block,
     baked from the near model) and impostors beyond 600 m, so that being in a denser district
     costs the same as being in the Marina.
5. **Interiors by need, not by count.**
   - Rooms are made on the cloud when a building first comes within ~200 m of any player, and kept
     in the store after that.
   - Homes nobody visits never cost anything.
6. **Disk.** The internal disk has 228 GB with ~20 GB free on a good day. City-wide region data goes
   to the bucket and the HP drive only; local checkouts stay sparse.

**Order of districts.**
1. Cow Hollow and Pacific Heights: next door, the same street types; it proves the moving window.
2. North Beach, Chinatown, the Financial District: dense and tall, which proves HLOD and the server
   split.
3. SoMa and the Mission: wide streets, freeway ramps, the most traffic.
4. Richmond and Sunset: the repetitive grid, the cheapest per block once 1–3 work.
5. The hills: Twin Peaks, Noe, Bernal, which need stairs and steep streets (stairs work, docs/91).
6. Parks and the waterfront: Golden Gate Park, the Presidio, the piers.

**Proof for each district:**
- the confidence report (docs/74) above the Marina's floor;
- the frame recording (docs/93 method) at the same fps as the Marina;
- a walk across its border with no load pause over 100 ms.

---

## C. Staff who work: waiters, counter staff, stockers, help

**Today:** staff drift along the counter (above). **Goal:** every person on shift does the tasks the
business really needs right now, visible from the floor and through the window.

**Design.**

1. **A task board per business.** It comes from the business's own state, the same numbers
   `enterprise.mjs` already keeps:

   | Task | Raised when | Where | Done by | Steps |
   |---|---|---|---|---|
   | serve | a customer at the till or counter | till | cashier, barista | greet, take order, make (go to the machine or case), hand over, take payment |
   | take order | a seated party with menus for ~2 min | table | waiter | walk to table, notepad, back to the pass, ticket |
   | run food | the kitchen marks a ticket ready (`kitchen-chef.mjs`) | pass → table | waiter, runner | carry plates (tableware exists), set down |
   | check back | 3 min after food | table | waiter | short stop |
   | bill | a party finished | table | waiter | bill, payment, thanks |
   | bus table | a party left | table | busser, waiter | tray, wipe, reset cutlery |
   | restock | a shelf's facings under 50% (`shelf-stock.mjs` counts per SKU) | stock room → shelf | stocker, clerk | fetch a box, face the products one by one, take the empty box back |
   | receive delivery | the delivery van arrives (van exists, `delivery` rules) | kerb → stock room | stocker | dolly, several trips |
   | clean | every N open hours, a spill, a table | floor | anyone free | mop or sweep along a path |
   | open / close | the hours | door, lights, sign, chairs, till | manager | the routine in order |
   | assist | a customer asks (the player too) | anywhere | nearest free staff | walk them to the aisle (`aisles.mjs` knows sections), price check |
   | break | the shift's break | back / outside | the person | phone, smoke, eat |

2. **Who does what.**
   - Roles per kind of business, with staffing by hour: lunch peak, quiet mid-afternoon, a short
     rush at close.
   - Each person takes the highest-priority task they are allowed, nearest first.
   - Idle staff do lull things: wipe the counter, chat with each other, check a phone, lean.
3. **Walked with the machinery shoppers already use** (`npc-steer.mjs`):
   - the room's NavGrid;
   - Task steps `{x, z, dwell, kind}` with `kind` choosing the clip (carry, wipe, write, pour,
     sweep, push dolly);
   - Queue at the till.
4. **Detail by distance.**
   - Inside the shop you are in: everything walked.
   - Through a window within ~30 m: the same tasks, steps without avoidance.
   - Further: only the numbers (today's `enterprise.mjs` model). That keeps the cost where it is
     seen.
5. **Real nuance.**
   - Understaffing makes lines.
   - A waiter can forget a table at a small rate (a busy temperament forgets more).
   - A new hire is slower.
   - Rushes come at real times for the kind of business.
   - The manager steps in at the till when the line is long.

**Clips needed** (docs/82 animation plan):
- carry box, dolly push (push exists), wipe, sweep, mop, notepad write, pour, plate carry two-handed,
  tray, card terminal hand-over;
- most are in Mixamo or the Kimodo set; the rest from in-page posing (`body-moves.mjs reachPose`).

**Order of work.**
1. Task board and roles.
2. Counter service loop (the most seen).
3. Waiter loop with `kitchen-chef`.
4. Restock from real shelf counts.
5. Deliveries.
6. Clean/open/close.
7. Assist.

**Proof:**
- a 5-minute recording inside a Chestnut café at 8:15 and at 15:00, with the task log beside it;
- no staff member idle while a task they can do is waiting;
- shelves refilled after the player empties one.

---

## D. Smarter people

**What "intelligence" should mean here:** people who notice, remember, change plans for good
reasons, and act differently from one another. Not people who talk more.

1. **Goals over the schedule (utility).**
   - The day schedule stays as the default plan.
   - Each person also carries needs: hunger, money, tiredness, mood, errands outstanding, social.
   - A small scorer picks the next activity when something changes: the shop is closed, it rains,
     a friend is met, their bus is late, they were robbed, the store is out of milk.
   - A plan step that cannot be done is replaced (another store of the same kind, the bus instead
     of walking), not dropped.
2. **Multi-step plans that can fail.** Errands as small HTN plans, so each step can fail and be
   repaired, as `npc-steer` tasks do already inside a room.
   - Example: get groceries = go → basket → aisles → queue → pay → home → put away.
3. **Perception.**
   - Sight cones (the witness code has them) and hearing radius: a horn, a shout, a crash, a siren.
   - Only what a person perceived can change their plan.
4. **Memory.** A bounded episodic memory per person (last 20 events with place and who):
   - about the player: helped, hit, robbed, bought from, talked to;
   - about the city: the crash on Lombard, the shop that was closed.
   - Persisted only for people the player has dealt with (server row), so the cost scales with
     play, not population.
   - Gossip: through households and co-workers (`households.mjs`, the job graph), a memory spreads
     to the people they meet, weakening each hop. A shop owner knows you stole before you come back.
5. **Differences between people.**
   - Temperament already varies reactions. Extend it to risk (jaywalking, speeding, rolling stops),
     patience (how long they queue), courtesy (letting someone merge), routine-ness (how often they
     try a new place).
   - Drivers circling for parking near their destination is real: about 30% of downtown traffic.
6. **Groups.** Couples and friends walking together (formation steering), meeting points, a crowd
   that gathers at a street performer, at a crash, outside a bar at closing.
7. **Language models where they pay.**
   - DeepSeek (or Claude) only for conversation with the player and for the rare high-level choice
     of a person the player is dealing with ("will they lend you money?").
   - Always grounded in the simulation's facts (`npc-context.mjs`) plus that person's memories.
     Cached per person per day.
   - Budget: cents per player-hour.
   - Everything else stays deterministic and seeded, so the city is the same for everyone online.
8. **Detail by distance.**
   - Full minds within ~50 m.
   - Goals but no perception to ~200 m.
   - Schedules beyond.
   - The scorer runs on a time-sliced queue (a few people per frame, same scheduler as docs/93), so
     a smarter city does not bring the freezes back.

**Measuring it:**
- realism checks in the harness:
  - nobody stands still more than 3 game-minutes without a reason;
  - no one walks into a closed shop twice;
  - queue lengths by hour against the busyness curves;
  - pedestrian counts on Chestnut against SFMTA counts;
  - activity shares by hour against the American Time Use Survey;
- the docs/71 table style ("how real is it") for minds: each behaviour with its source and what is
  still invented.

**Order of work.**
1. Perception and replanning on closed/blocked/weather.
2. Needs scorer.
3. Memory of the player and gossip.
4. Groups.
5. Driver variety and parking search.
6. LLM decisions for focus people.
