# 127 — People of the four neighbourhoods: families, personalities, heritage, jobs that fill the shops, traffic per block, meters

2026-12-13. The owner's request:

> now start adding npc's with assets according to house in families with more different
> personalities and a different racial breakdown based on each neighborhood. not every npc needs
> to be made from scratch. i think the marina may have gotten over crowded. the goal was about
> 1-2 cars driving at a time on the average 2 way 1 lane per way street block, some more on busier
> streets, but never more than approx 8 cars in a lane per block at once. this does not include
> parking spots, which can be mostly taken a lot of the time. anywhere with a meter should
> actually charge you and npc's based on time: enter, then auto charge and notify you when you
> leave. make sure neighborhoods also interact with each other by altering some npc's jobs to
> better fill what's available in actual stores. if there is any shortage, draw from the
> over-employed industry, and if nowhere has enough, take from office buildings, which no one sees
> anyway. some npc's should also commute between neighborhoods to work etc.

## 1. One living city for the whole area

Before this, the living city was built from the first window's ways alone (the Marina's box). A
walk into Russian Hill found nobody who lived there.

**The area's ways.** `tools/build_city_area_ways.py` writes `docs/city/area-ways.json`
(`kerbside.city_area_ways/1`, 6.2 MB, 1.2 MB gzipped). It holds:
- the four neighbourhoods' buildings (9,744), streets (1,124) and walks;
- only the fields `buildDistrict` reads;
- nothing past two grid cells beyond the neighbourhoods (the same cells module 30 holds), so Nob
  Hill's, North Beach's and the Tenderloin's corners of the box are left out.

Module 30 `withCityAreaWays` merges them under the first window's ways, which keep their own drawn
widths and doors. The district is then built once, pinned (`cityDistrictKey`), and never rebuilt
under the people in it. `?cityarea=0` or `__kerbsideCityArea = false` turns this off.

**Housed round you** (`Roster.setRing` / `houseNear` / `unhouse`):
- Following all 78,000 residents of the area was more than a gigabyte of days planned.
- Homes within 650 m of you are housed; those past 950 m are let go. Neither happens to anyone
  drawn, scanned or driving, or whose car is.
- A home is housed the same every time: ids, names, trades and households come from the home and
  its flats, so a home let go and housed again holds the same people. The server's ledger
  accounts (`npc:<home>:<k>`) stay the same.
- The scan also looks only at residents whose home or work is within 600 m past its reach
  (`scan_ring_m`), and the day plans kept are capped at 45,000 (`plans_max`).
- Homes are housed nearest first, at most 12 ms of them every half second while any are due.
- Staff is dealt for the businesses within 1,250 m (`staff_ring_m`). Within 850 m nearly every
  job was a walk, and the streets emptied of commuters' cars.

| | Marina only (`cityarea=0`) | Four neighbourhoods |
|---|---|---|
| Places known | 3,598 | 9,813 |
| People followed at the start | 18,870 | 16,552 |
| People followed after the five-stop tour | 12,762 | 25,000–34,000 (the homes round each stop) |
| V8 heap after collection (`--measure` `v8HeapMB`) | 1,144 MB | 1,185–1,313 MB |
| Page heap after collection (`heapMB`) | 3,074 MB | 3,357–3,582 MB |
| Longest frame while touring | 500 ms | 433–533 ms (1.5 s before housing was spread over frames) |

(Without the housing ring the area's 77,910 people took the heap to 4.7 GB.)

Frames: in the same runs the area was at 18.7 fps (p95 67 ms) at its last stop, Russian Hill. The
Marina-only page had nothing living there and drew 27.5. The last runs were made with another
session's simulations loading the machine (load average 5–15), and every figure fell with it.

## 2. Households: sex, names, heritage by tract

**Sex** (`households.mjs`). Each member has a sex from a draw of its own (`rng(hid, "sex")`), so
the sizes, ages and cars of households are as they were. A couple is of the same sex 7% of the
time (`SAME_SEX_COUPLE`, ACS San Francisco). `view.mjs bodyFor` uses the person's own sex for
body, height and build; the draw it used to make is still made, so the rest of each body is as
before. The crowd's existing MakeHuman bodies, skins and clothes are reused; no new assets were
made.

**Names** (`docs/city/names.mjs`). First names are drawn by heritage and sex, and surnames by
heritage. Each is drawn where a name always was. Partners of another heritage take their own
surname a fifth of the time, as before.

**Heritage by tract.** `scripts/build_neighbourhood_profiles.py --fetch-asian` adds ACS table
B02015 (Asian groups, 2020-24) for the tracts. Each tract's East, Southeast and South Asian
shares are now its own, not the city's split. Followed residents by neighbourhood, from the
tour:

| | White | East Asian | Southeast Asian | South Asian | Hispanic | Black | Mixed |
|---|---|---|---|---|---|---|---|
| Marina | 69.3% | 8.9% | 2.2% | 3.5% | 7.7% | 1.0% | 7.3% |
| Cow Hollow | 66.5% | 9.8% | 1.7% | 3.0% | 12.7% | 1.2% | 5.0% |
| Pacific Heights | 66.8% | 9.5% | 2.2% | 4.8% | 8.3% | 1.3% | 7.2% |
| Russian Hill | 60.6% | 12.2% | 2.9% | 3.2% | 10.4% | 2.1% | 8.6% |

Sexes come out even in each neighbourhood (5,876 women and 5,881 men followed in the Marina).

## 3. Personalities

`temperament.mjs personalityOf` gives each person a word, read off their five traits (nerve,
temper, patience, care, civic) and two new ones:
- `social`: how much they like company;
- `thrift`: how carefully they spend.

The types are hothead, go-getter, worrier, good neighbour, easygoing, social butterfly, homebody,
free spirit, penny-pincher and steady. All ten appear in every neighbourhood; the commonest
(go-getter) is 16–17%, the rarest (penny-pincher) 5%.

They change days:
- `outgoing` is multiplied by 0.65–1.35 for `social`;
- eating out (`meal_out_chance` in `routines.mjs`) is multiplied by 1.3 − 0.6 × `thrift`.

The person's card shows the type and its line ("Homebody: happiest at home.").

## 4. Jobs that fill the shops, and commuting

`staffing.mjs Staffing.fillShortages` runs after the deal and the half-yearly moves:
- Each seat in a shop, café, bar or the like that nobody of its trade holds (vacancies left
  vacant) is taken by a worker of a trade with more workers than seats. That worker's own seat is
  one too many, and the nearest within 2.5 km is taken first.
- Failing that, an office worker or engineer takes it. Offices are kept to 40% of their seats
  (`retrain.office_keep`).
- A worker moved is in the new trade from that day (`retrained`: the trade left). Their role,
  shifts and uniform follow (`Roster.restaff`).
- Commuters who come in to work (`pattern: "works"`) take the seats still open, from outside the
  area, and drive to that shop.

Because the businesses and homes are the area's, residents of one neighbourhood work in another:
- On one tour, of the working residents followed, these worked outside their own neighbourhood:
  73% of the Marina's, 79% of Cow Hollow's, 23% of Pacific Heights' and 43% of Russian Hill's.
- Jobs are dealt to the least-staffed business within 1.5 km of home.

## 5. Traffic per block

**Cap.** No car comes into sight onto a block, or one it drives into within 450 m, that already
holds 8 cars in a lane that way, or 8 cars per lane on average (`view.mjs laneGate`;
`density.lane_block_cap`).
- A car turned away keeps that leg out of sight: it went another way.
- None is turned away within 110 m of you, where it would be seen not to come.
- `blocksOf` now records each edge's direction along its block, and `trafficCount` counts lanes
  by it. The old string comparison mixed directions.

**Busways.** Busways are no longer driven (`people.mjs Streets.addWay`). The city's cars had
taken Van Ness's bus rapid transit lanes as an arterial and queued 18 deep in its one lane.

**Volume.** Over the area, the visitors are spread over 2.7 times the places, and two-way side
streets averaged 0.3–0.6 cars moving at 17:30. The share of visitors' trips driven in sight
(`density.through_driven`) is 0.3, up from 0.1.

Measured at a held 17:30, five places, 35 s each (`trafficCount`: the cars the rules drive, not
the parked):

| | Marina only, before | Four neighbourhoods, final |
|---|---|---|
| Chestnut & Fillmore: cars per two-way block (moving) / most in a lane | 2.9 (1.0) / 13 | 0.5 (0.47) / 3 |
| Lombard & Steiner | 2.27 (1.0) / 19 | 0.67 (0.53) / 6 |
| Marina side streets | 2.47 (1.35) / 11 | 0.77 (0.72) / 3 |
| Union & Fillmore, Cow Hollow | 1.13 (0.93) / 16 | 0.6 (0.47) / 5 |
| Polk & Green, Russian Hill | (no city there) | 0.02 / 9 (Van Ness) |

The Marina-only figures already had the gate on. Their queues of 13–19 in a lane were jams at
the lights; the reroute round a block at 8 a lane was added after them. An earlier run of the four
neighbourhoods with a lighter machine (0.22 driven share) had 0.6–1.2 cars per two-way block
and lanes up to 11 (Chestnut, Bay).

**Left over.** Side streets run at the low end of the owner's 1–2 cars, and a lane now and then
passes 8 by a car or three where a light holds a queue.

## 6. Meters

**For you** (`world.mjs`):
- Parking within 9 m of one of SFMTA's meters (its inventory, DataSF 8vzz-qzz9, module 06
  `parkingMeterNear`) is metered. Before, the meter was "a shop within 30 m".
- The notice says the rate and that the time is charged when you drive off.
- `cmd_drive` charges the minutes stood there (less any paid ahead) to `authority:sfmta`, up to
  the meter's limit (4 h, `meter_limit_hours`). It returns `meter: {minutes, amount}` and the page
  says so.
- With too little in the account, the charge is billed instead.
- A meter charged on leaving is never ticketed for running out, only an hour past its limit.

**For the people** (`fleet.mjs City.metersOf`):
- Each stop driven to whose kerb has a meter (not home, not a garage) is charged by the minutes
  the car stood there.
- The card lists them ("Meters today: 45 min at Blue Cup, $2.63").
- `kerbsideCity().meterTake()` totals the day for the people near you: 304 cars, 4,284
  minutes and $250.34 on the last tour.

## 7. Checks

- `tests/city_people_1214.test.mjs`: sexes and same-sex couples; names by heritage and
  neighbourhoods differing (Russian Hill's East Asian share at least 1.3 times the Marina's);
  personalities; shortages filled from the trade with too many before offices, offices keeping
  their share; homes housed round you and housed again the same; meters per stop.
- `tests/city.test.mjs`: the player's meter charged on leaving, with no ticket; a car left past
  the limit is ticketed and towed.
- `tests/test_city_area_ways.py`: the file's fields, and buildings only in the held cells.
- `kerbsideCity().peopleMix()`, `.meterTake()` and `.trafficCount()` for the headless page.
