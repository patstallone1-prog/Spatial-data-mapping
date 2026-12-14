# 127 · Cross-sections for most streets, odd lane widths, and the Lombard bus stop

The owner, 12-13: "try to expand street number with cross section including the newly added to
city mode districts"; "look into the extra wide or narrow lanes"; and, of an overhead picture of
Lombard, a BUS STOP box "in the middle lane on lombard which either means there is a bus stop on
the road island there ... or the bus lane is being drawn in the wrong lane".

All three turned out to be deterministic: no photograph had to be read.

## 1. Why so few streets had a cross-section

A street's paint comes from its cross-section (`way.xs`, built by `smc.facts.build_cross_sections`)
where the page can close one to the width it draws (`crossSectionBandsNearMiddle`, module 06), and
from the fallback (`laneMarkingProfile`, module 09) where it cannot. Before this change the
fallback painted 229 of the four neighbourhoods' 708 streets (offline harness, below).

**Every named street in the four neighbourhoods already has `xs`.** The streets without one are
driveways, parking aisles, underground ramps and the Van Ness busway's own ways, which get no lane
paint at all. Nothing had to be rebuilt; the rows had to be read differently.

The causes, counted over the four neighbourhoods (the furthest test each street's best row
passed, before the change; the offline harness below):

| Cause | Streets | What it was |
| --- | --- | --- |
| Every row "partial" | 132 | `crossSectionRowAt` took only rows the solver marked resolved. The solver marks a row partial whenever it had a reason: its widths gave another lane count than the map (2,600 of the area's 5,300 partial rows) or it assumed parking the policies did not record (1,500). Such a row's bands are as good as any |
| Lanes under 2.55 m | 39 | The row's parking and its lane count did not fit the width drawn, and nothing gave way |
| Lanes out of range after the lane rule | 23 | A row passed, then the meters' and census's parking (`fitLaneBands`) or the docs/126 rule left lanes under 2.55 m or over 5.2 m |
| Row solved against another width | 20 | Lombard's one-way halves: the rows have kerbs at ±7.48 m and three 4.99 m lanes (the whole right of way), the page draws each half 9.9 m |
| Open band only | 10 | The solver found no lane hypothesis ("u"); 6 of these are nameless connectors, left so on purpose |
| Lanes over 5.2 m | 4 | |
| Lane count unlike the tag | 1 | |

| Neighbourhood | Streets (no driveways, aisles, busway) | With bands before | After |
| --- | --- | --- | --- |
| Marina | 231 | 143 | 203 |
| Cow Hollow | 123 | 75 | 113 |
| Pacific Heights | 168 | 129 | 155 |
| Russian Hill | 186 | 132 | 159 |
| All four | 708 | 479 | 630 |

(Each street counted in the neighbourhood its middle point is in, `docs/city-neighbourhoods.json`.
Widths approximated offline, see "How it was measured". A first version of the fix reached 649;
19 of those were tagged two-lane streets drawn 8.1 m by the lane cap, turned into one shared lane,
and that was taken back -- see "Narrower than a lane" below.)

The causes before, per neighbourhood (Marina / Cow Hollow / Pacific Heights / Russian Hill):
every row partial 42 / 38 / 29 / 23; lanes under 2.55 m 24 / 4 / 1 / 10; out of range after the
lane rule 5 / 2 / 5 / 11; solved against another width 9 / 4 / 3 / 4; open band only 7 / 0 / 1 / 2;
lanes over 5.2 m 0 / 0 / 0 / 4; count unlike the tag 1 / 0 / 0 / 0.

### The fix (module 06)

- **`crossSectionRowAt`**: where no row closes as it stands (the old test, unchanged), the row
  nearest the drawn width is taken -- resolved before partial before open, nearest the middle --
  and marked `relaxed`. It is read for its fixed bands only: parking, bike lanes, buffers, their
  order.
- **`crossSectionBands`**, for a relaxed row: the travel lanes are laid again by the lane rule of
  docs/126 -- the map's count (`laneCountForWay`), split as the map splits it (`lanes_fwd`,
  `lanes_back`, else the smaller half backward), backward left of forward; an open band is the
  lanes' room. Then, as before, the meters' and census's parking (`fitLaneBands`) and the rule's
  untagged, too-short and too-wide steps.
- **Narrower than a lane** (new, after those steps, uniform kerb only): a parking lane at a kerb
  nothing records parking at (the map's sides, the meters and the census are the record; the
  solver's guess is not) is given back, the left kerb's first. A street of one lane each way on
  the map's word or the rule's, whose two lanes would still be under 2.55 m, is one lane both ways
  use, as San Francisco's narrow residential streets are -- no line down it (Casa Way, Retiro
  Way, Avila Street: 8.5 m with parking both sides). Not where the street's record (`road_m`) is
  more than half a metre wider than the page draws it: Baker, Laguna, Union, Lyon and 20 more
  tagged two-lane streets are 11.8-35 m on record and drawn 8.1 m by the lane cap
  (`nominalRoadWidth`, `lanes x 3.35 + 1.4`), so their narrowness is the drawing's; they stay on
  the fallback's two lanes. Only up to 4.9 m wide, and never on a street
  tagged with more than two lanes.

The lane rule is kept: the count from the tag (none: one each way), the width from what is left,
2.75 to 4.3 / 4.9 m, parking from the meters and the census never removed.

### What is still unpainted from a cross-section, and why

78 streets of 708 (offline). Per neighbourhood: Marina 28, Cow Hollow 10, Pacific Heights 13,
Russian Hill 27. By group (counts Marina / Cow Hollow / Pacific Heights / Russian Hill):

- **Drawn narrower than the record** (34: 12 / 6 / 3 / 13): an inferred width (a right of way
  less its footways) cut to the lane cap or the 16.5 m cap, and the parking the census records
  does not fit beside the tagged lanes in what is drawn. The width is the fault, in module 08's
  `nominalRoadWidth` (the cap counts no parking); not changed here.
- **Too wide for the lanes the map gives** (15 untagged at 13 m and over: 2 / 1 / 4 / 8; 8 one-way
  streets tagged one lane: 3 / 3 / 0 / 2; 15 others, e.g. California Street tagged 2 lanes one way
  at 18.6 m, untagged one-way Prado, Filbert and Jackson pieces at 11-12 m, Bay Street tagged 2 at
  17 m with no parking recorded): detailed below.
- **Open band only, no lane hypothesis** (6: 5 / 0 / 1 / 0): nameless connectors.

- **Wide untagged streets** (Scott, Broadway, Greenwich, Larkin, Columbus, Bay, Laguna, Leavenworth
  in Russian Hill and Pacific Heights, 15-18 m): one lane each way, the rule's count for a street
  the map counts none on, leaves lanes of 5.5-6.8 m even with parking at both kerbs. They are not
  residential streets and have more lanes, but the map does not say how many, and docs/126 does not
  guess counts. **What would settle it**: the lane count (an OpenStreetMap `lanes` tag, or the
  lane lines read from the NOAA 2025 0.25 m orthophotos, the one place that needs image analysis).
- **One-way streets tagged one lane, 11.6 m** (Baker Street by the Palace of Fine Arts, two
  nameless pieces in Cow Hollow): one lane and parking both sides leaves 6.7 m. Either the tag is
  short or the street has angled parking; the census does not say which. Imagery would.
- **Nameless connectors** (6): left unresolved on purpose (`smc.facts.cross_section`).
- **Width drawn at the inferred cap** (16.5 m, `MAX_INFERRED_ROAD_M`, from a right of way less its
  footways): Redfield Alley, Bret Harte Terrace, Montclair Terrace, Fillmore and Beach Street
  pieces. The width is wrong, not the bands; the city's kerb lines do not reach these pieces.

## 2. Lanes under 2.75 m and over 4.5 m

After part 1, by group (offline, 70 streets: 63 over 4.5 m, 7 under 2.75 m; before part 1 it
was 49 of the 479 painted then, 42 wide and 7 narrow -- most of the rise is streets newly painted
at 4.51-4.6 m):

| Group | Streets | Lanes | What the leftover is |
| --- | --- | --- | --- |
| Two-way, tagged 2 or more, 11.5-18.3 m | 27 | 4.51-5.16 m | Chestnut, Union, Fillmore, Divisadero (13.6-13.7 m, kerbs measured): parking both kerbs on the census and meters, no bike lane on SFMTA's record; San Francisco's commercial streets have wide lanes and no third lane. North Point (Marina, 14.9 m), Lombard by Lyon, Presidio, Taylor, Filbert likewise: nothing in the records explains the extra metre. Left as they are |
| Untagged two-way, 13.6-15.2 m | 12 | 4.51-5.17 m | Webster, Clay, Greenwich (inferred widths), Jefferson, Hyde, Broadway, Leavenworth: parking both kerbs. Likely more lanes than the rule's one each way; the map gives no count. Left |
| Shared one lane (alleys, narrow untagged) | 8 | 4.55-4.74 m | Delgado, Kent, Allen, Sharp, Perine, White, Bonita, Grenard: one lane, the alley's own width |
| One-way tagged 1, drawn at the lane cap | 6 | 4.73-4.75 m | Slip roads drawn `1 x 3.35 + 1.4`: the lane is the roadway |
| Untagged one-way, lane = roadway | 3 | 4.64-4.94 m | Fort Mason 13 and 15, a Franklin piece: class-prior widths |
| Other one-way | 4 | 4.71-5.08 m | Sacramento (tagged 2, 11.7 m, parking one kerb), Fillmore one-way pieces at 9.8 m, one nameless |
| Fewer lanes than the tag | 3 | 4.54-4.96 m | Bay Street (tagged 4, drawn 14.8 m = the lane cap, census parking both kerbs: only 2 fit), Van Ness piece (tagged 2, 7.2 m), Capra Way (yield street, part 1) |
| Narrow | 7 | 2.55-2.73 m | Marina Boulevard piece (tagged 4, 9.85 m inferred, parking both kerbs: 2 lanes of 2.55), Jansen (7.16 m, census parks both kerbs), Macondray Lane (7.75 m), Russell (5.4 m, untagged, unmarked), Francisco x2 and Polk (bike lane plus parking: 2.72-2.73 m) |

Fixed by rule (beyond part 1's): Beach Street in Russian Hill (SFMTA bike lanes, below: 4.72 m to
3.02 m) and Harris Place in Cow Hollow (2.73 m two lanes to one shared lane of 3.01 m beside the
recorded parking). Bay Street and the Marina Boulevard piece are the lane cap's fault (module 08,
not changed); the rest stay as named.

**SFMTA's bike lanes the map does not tag.** The leftover width was checked against SFMTA's
Bikeway Network (DataSF ygmz-vaxd), fetched for the corridor:
`tools/build_sfmta_bikeways.py` writes `docs/sf-corridor-bikeways.json` (class II and IV only).
Laid on the ways in the page (`applyBikeways`, module 06, beside the parking census), a side with
the lane over half the way's length and no cycleway tag of the map's gets a 1.7 m bike band
beside the parking -- where the traffic lanes still have 2.75 m beside it -- and its lane drawn
(`cyclewaySides`). In the four neighbourhoods it laid lanes on four Beach Street pieces in Russian Hill (6 ways in
the padded area): 4.72 to 3.02 m, 4.3 to 3.45 m, 3.44 to 2.88 m, and one unpainted piece now a
shared lane. North Point's lanes in SFMTA's record run from Van Ness east, where the map
already tags them; North Point in the Marina has none.

**Lanes cut uneven** do not occur in the bands: the travel lanes of a street always share what
the fixed bands leave equally.

## 3. The bus stop by the hedge on Lombard

**Answer: the wrong lane.** The stop in the picture is SFMTA stop 5275, "Lombard St & Fillmore
St", westbound (28, 43, 91), type BZ: a bus zone at the kerb. SFMTA's stop types mark a stop on an
island as SI; no Lombard stop in the four neighbourhoods is one.

Why it was there: Muni's published stop points stand in the roadway. 5275 is 2.9 m off the line of
Lombard's westbound half (way 85562608) -- toward the median, 7.6 m from the eastbound half's line
(85562583), so between the two halves. 5274, the eastbound stop 34 m east, stands 0.7 m off its
half's line (85562503) and was placed right. (Distances from `docs/transit-stops.json` and the
corridor's way lines, flat projection; earlier drafts said 7.7 and 0.8 m.) `addTransitStops` snaps a stop
to the nearest kerb of its street (`nearestKerbAt(..., street)`), which for 5275 was the
westbound half's median kerb: the pole, the shelter and the BUS STOP box went against the hedge,
and the box faced east.

The fix (module 19): `nearestKerbAt`, asked for a named street, says whether the kerb it found is
a divided half's median side -- the left of its traffic (`median`). A stop that is not on an
island (SI) moves across its half to the outer kerb, the right of its traffic, if that is clear of
the road. Every stop, painted or not: its pole, shelter, bench and box follow the kerb.

Across the four neighbourhoods (offline, the stop file the page uses, `docs/transit-stops.json`,
209 stops): 4 stops met their street's median side first -- 5275 (Lombard & Fillmore), 4606
(Fillmore & Beach), 4610 (Fillmore & Cervantes) and 7028 (Lombard & Richardson). (One more, 4603
Fillmore & Bay, is on the left of a one-way street that is not a divided half, and is left.)

## How it was measured

- Offline: `scratchpad/xs/harness.mjs` runs the page's own functions (modules 06, 08, 09, 20,
  extracted by name) over `docs/sf-corridor-3d.json`, the meters and the parking census, for the
  four neighbourhoods. The drawn width there is `nominalRoadWidth` and the neighbour clamp; the
  kerb envelope (which needs the city's kerb lines) is not run.
- Reproduced 12-13 by the third worker: `node harness.mjs <worktree> --out after3.json` and, with
  the modules of e816dd0a7 (`--modules v/m0`), `before3.json`; the tables above came out the same
  to the street. `--stops 1` gives the bus-stop list of part 3.
- In the page: see "Seen in the page" below. The two earlier page runs of this work never ran
  (the first failed on `K.activeGuest`, the second was cut off waiting for the lock), so no number
  above came from the page.

## Seen in the page (12-13, one headless City run)

Run: `kb_page.mjs --mode city` on the rebuilt page (loaded in 235 s), the dump hook (`cityWays`,
`cityLaneLayout`, `cityStopZones`) before and after five overhead pictures. Scratch files:
`scratchpad/xs/v/run.json`, tally `scratchpad/xs/v/tally.py`.

- **The City window holds 301 ways**, the Marina and the north edge of Cow Hollow; moving the
  walker to Pacific Heights and Russian Hill did not change it (the second dump was the same 301).
  Of them, 154 are streets the harness also counts (113 Marina, 40 Cow Hollow, 1 Pacific Heights).
  Painted from a cross-section in the page: Marina 96 of 113, Cow Hollow 35 of 40, Pacific
  Heights 1 of 1. The offline harness for the same streets: after 96 / 36 / 0, before 62 / 22 /
  0. So in the window the page shows, the gain is real (84 to 132) and matches the harness to
  within two streets; the page's drawn widths differ from the harness's on 52 streets (the kerb
  envelope and the city's kerb lines, which the harness does not run), which moved two streets
  each way.
- **Not seen in the page**: Pacific Heights and Russian Hill as a whole, and so their per-district
  figures, which remain offline only. Beach Street in Russian Hill (the SFMTA bike lanes), Harris
  Place and Jackson Street are not among the City window's ways; their pictures
  (`wide_fixed_beach.png`, `narrow_fixed_harris.png`, `gained_jackson.png`) show the surrounding
  model still loading and do not show the City paint, so those fixes are not verified in the page.
- **Casa Way, Retiro Way, Avila Street** (gained, shared one lane): in the page `P=P`, one lane of
  3.86-4.49 m beside parking both sides, drawn 8.5-9.1 m. Picture `gained_casa_way.png`: the
  junction by Casa Way, no centre line on the narrow street.
- **Lombard at stop 5275**: the page's stop zone for 5275 has its kerb normal pointing north (away
  from the median), 11.6 m of road inward from the kerb (the whole westbound half) and no road
  beyond the kerb within 14 m: the outer kerb. The stop counter says 5 stops were moved off a
  median side in the window (`medianMoved`; offline found 4 in the four districts with 5275,
  4606, 4610 in this window -- the fifth was not identified). The page draws that westbound half
  `>>>P`, three lanes of 3.03 m and the parking. Picture `lombard_5275.png`: the red shelter and
  the pole stand on the north pavement by the crosswalk; nothing stands by the hedge. The stop's
  BUS STOP box is not painted there (`fits: false`), so the box was not seen at the new kerb.

## Not done, not seen

- Pacific Heights, Russian Hill and most of Cow Hollow were not measured in the page (the City
  window does not hold them), only offline.
- Streets whose lane count is not on the map stay unpainted from their cross-section (part 1's
  list); settling them needs lane counts from imagery.
