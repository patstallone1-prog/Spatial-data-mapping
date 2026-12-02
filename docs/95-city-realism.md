# 95. City realism: real opening hours, who lives here, each block's day, who knows whom, the trade's day, street litter (2026-12-02)

Built from the owner's realism audit ("Kerbside City Mode — realism improvements") and their
request for real opening hours and street litter. The rule throughout was the owner's: *the NPCs
are of acceptable intelligence; every change to them must be precise and positive*. So geometry,
physics, navigation, animation, the camera and rendering are untouched. Each change below either
replaces one global guess with measured data, keeping the old rule as the fallback, or adds
behaviour only in time a person would otherwise have spent at home.

## Real opening hours (`docs/city/opening-hours.mjs`, `docs/city/opening-hours.json`)

- **Where the hours come from.** `scripts/build_opening_hours.py` matches the Marina's tenants to
  OSM `opening_hours` (the local norcal extract) and All the Places (run 2026-11-21) within 120 m.
  A match needs the exact name, or a chain's brand prefix. All the Places wins over OSM, then the
  nearer source. Result: **72 of 427 tenants** have their real hours. The rest get their kind's
  typical week (`TYPICAL_HOURS`, several patterns per kind, picked by place).
- **The record stays canonical.** A business's hours start as the real ones (or the typical week)
  and are copied onto it. In City mode the owner of a business can change them per day, to the
  quarter hour (Hours tab, `set_hours`). The record never changes. "Put back the real hours"
  (`reset_hours`) restores the copy. `hours_from` says whether a business's hours are real,
  typical or the owner's.
- **What the hours change.**
  - A shop's door refuses you when it is closed ("Closed: … (opens 09:00)"), unless it is your
    workplace or your business.
  - Errands, meals and evenings are fitted only into open spells (`routines.mjs openSpells`).
  - Visitors stop only at places that are open.
  - The kitchen game is busy only while the restaurant is open.

## Who lives here (`docs/city/neighbourhoods.mjs`, `neighbourhoods.json`, `fleet.mjs occupancyOf`)

- **Census profiles.** `scripts/build_neighbourhood_profiles.py` builds 11 census-tract profiles
  from ACS 2024 5-year data: household sizes, flatmates, occupancy, owning, cars, commute and
  working from home, heritage, ages, unemployment, income. Each tract is shrunk toward the
  district average by its sample size.
- **Households.** Each home's households are drawn by its tract. Families share a heritage. About
  12% of couples are mixed, and their children are marked "mixed". Looks follow heritage.
- **The real ledger.** `HOME_CAP = 6` now limits only who is *followed* through their day. A
  building's ledger counts every lived-in flat. The Marina ledger is **15,797 residents in 8,764
  households**. Of those, **9,672 are followed**, and each stands for `residents / followed` of
  the real ones. Their walks are seen as often as the people they stand for (`density.represent`).
  The tracts come within about 20% of the ACS counts.
- The People panel says how many people really live in the district and in a person's building,
  and which census tract it is in.

## Each block's day (`docs/city/blocks.mjs`, `blocks.json`, `tools/build_city_blocks.mjs`)

- **Fingerprints.** There are 179 blocks of about 100 m. Each block's hourly curve comes from what
  is on it and on the blocks round it: tenants by kind, schools, parks, offices, hotels, bus lines
  and the ledger's residents. These replace the single global "busy area" hotspot. The old rule
  is still the fallback outside the fingerprinted area.
- **How people use them.**
  - Residents of blocks with more within reach go out more readily (`density.block_outgoing`,
    1.05–1.45). The mean, 1.245, matches the old 1.25.
  - Visitors pick shops as each draws people at that hour (`drawAt`): a café in the morning, a
    restaurant at dinner.

## Who knows whom (`docs/city/relations.mjs`)

- **Ties.** Every resident has household, friends (about 2.7 for a grown-up), neighbours in the
  same building, workmates, school-gate parents, and a regular café or grocer. Staff know their
  regulars' faces. Every tie is the pair's own seeded draw, so it reads the same from either side,
  in every browser, and on the server.
- **Meet-ups.** About one day in ten, a pair of friends meets for coffee, lunch (weekends), dinner,
  a drink, or a visit at one of their homes. Each meeting:
  - happens only in time both would have spent at home (`freeAtHome`), with the walk there allowed for;
  - is at a place of its kind open the whole time, nearest halfway between their homes;
  - is a homebody's only as host;
  - appears in both friends' days, at the same place and hour (`City.meetingToday` keeps only a
    pair's mutual first choice).
- **Measured.** On the Marina, 100–120 pairs meet a day, with no overlaps and no one-sided
  meetings. Building the ties for 9,672 people takes about 425 ms.
- **Where it shows.** The People panel has a "Knows —" line. The NPC character sheet sent to the
  voice model now has `knows` and `regular_at`.

## The trade's day (`routines.mjs fitShift`, `fleet.mjs supplyWeightsOf`)

- **Shifts fit the hours.** A shop or restaurant worker's shift template is kept to the hours the
  workplace keeps that day, real or typical:
  - staff are in before opening (a kitchen an hour, a café or bar half an hour, a shop twenty
    minutes) and out after closing;
  - there is no shift on a day the place is shut, so a restaurant closed on Mondays gives its crew
    the day off.

  Offices, schools, hotels, clinics without hours and stations keep their templates exactly, and
  bakers keep their early start. Across a week on the Marina, the share of staff working minutes
  while the workplace was shut fell from **27–41%** to **9–14%**. Most of what remains is the
  set-up before opening and the clean-down after closing.
- **Deliveries.** Delivery drivers call at restaurants, cafés and grocers three times as often as
  at other shops. They call only when someone is there to sign: the place is open, or opens
  within 1.5 hours.

## Litter and grime (`docs/city/street-litter.mjs`, module 19 `streetLitterStep`)

- **Where it lies.** Litter gathers where a street gathers it:
  - drain mouths (85%; the waterworks' drains);
  - sags in the gutter (55%: at least 12 mm under the gutter 3 m either way);
  - the foot of a post at the kerb (30%);
  - a tree's well (25%);
  - the foot of a wall (5%);
  - a plain stretch of gutter (4.5%, about one scrap per 60 m).
- **What it is.** Paper, wrappers, receipts, cups, cans, cardboard, cigarette ends and dead leaves,
  plus streaks of silt along the gutter.
- **How it is drawn.** Placement is deterministic. The litter is drawn round the walker a 24 m tile
  at a time (two tiles a frame at most) as four instanced meshes. It is hidden from high views and
  never drawn in the headset. Street sweeping is not modelled, so it stays where it lies.

## Not done (for later)

- **Bins and kerb life.** Garbage bins out on collection day, queues at doors, outdoor seating,
  and construction need new models on the street and a collection calendar. Permits and street
  sweeping were deferred by the owner.
- **One event layer.** The audit's single event-driven layer connecting everything (a crash
  delaying a friend, rain emptying the café tables) needs plans that can change mid-day. Today
  only a meeting is added to a plan, and only before the day starts.
- **Workers stay late.** The fleet keeps a person at their last place until they leave for the
  next. As a result, a worker whose next stop is home at bedtime stays at work until then. This
  pre-dates these changes and is noted, not changed.

## Proof

Tests:
- `tests/city_opening_hours.test.mjs`
- `city_neighbourhoods.test.mjs`
- `city_blocks.test.mjs`
- `city_relations.test.mjs`
- `city_street_litter.test.mjs`
- `city_business_ops.test.mjs`
- `city_routines.test.mjs`: shifts kept to hours.

Measuring scripts were run on the server's Marina record (`server/city/canon/marina.json`) in
Node.
