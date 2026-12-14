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
fallback painted 171 of the City Marina's 301 streets.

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
| Marina | 231 | 143 | 210 |
| Cow Hollow | 123 | 75 | 117 |
| Pacific Heights | 168 | 129 | 158 |
| Russian Hill | 186 | 132 | 164 |

(Each street counted in the neighbourhood its middle point is in, `docs/city-neighbourhoods.json`.
Widths approximated offline, see "How it was measured".)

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
  Way, Avila Street: 8.5 m with parking both sides). Only up to 4.9 m wide, and never on a street
  tagged with more than two lanes.

The lane rule is kept: the count from the tag (none: one each way), the width from what is left,
2.75 to 4.3 / 4.9 m, parking from the meters and the census never removed.

### What is still unpainted from a cross-section, and why

62 streets of 708 (offline). By group:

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

After part 1, by group (offline, 67 streets):

| Group | Streets | Width | What the leftover is |
| --- | --- | --- | --- |
| Two-way, tagged 2, parking both sides, 13.6-14.9 m | 20 | 4.5-5.2 m lanes | Chestnut, Union, Fillmore, Divisadero (13.4-13.7 m): San Francisco's commercial streets have wide lanes and no third lane; the census and meters already park both kerbs. North Point (Marina, 14.9 m) and Lombard by Lyon: no bike lane on SFMTA's record, no census parking missed. Left as they are |
| Untagged two-way, parking both sides, 13.7-14.9 m | 13 | 4.5-5.2 m | Webster, Clay (14.93 m, a right of way less footways: the width is inferred), Jefferson, Hyde, Broadway |
| Untagged alleys, one lane both ways | 6 | 4.6-4.7 m | Delgado, Kent, Allen, Sharp, Perine, White: an alley is one lane; its width is the alley's |
| Tagged one lane, one-way, 4.75 m | 6 | 4.75 m | Slip roads drawn at the lane cap (`1 × 3.35 + 1.4`): the lane is the roadway |
| Narrow yield streets | -- | 3.5-5.0 m shared | Casa Way, Retiro Way, Avila, Rico, Capra, Pierce by the Marina Green: shared by rule, part 1 |
| Narrow, one-way with parking both sides | 1 | 2.56 m | Jansen Street, 7.16 m: the census parks both kerbs |

**SFMTA's bike lanes the map does not tag.** The leftover width was checked against SFMTA's
Bikeway Network (DataSF ygmz-vaxd), fetched for the corridor:
`tools/build_sfmta_bikeways.py` writes `docs/sf-corridor-bikeways.json` (class II and IV only).
Laid on the ways in the page (`applyBikeways`, module 06, beside the parking census), a side with
the lane over half the way's length and no cycleway tag of the map's gets a 1.7 m bike band
beside the parking -- where the traffic lanes still have 2.75 m beside it -- and its lane drawn
(`cyclewaySides`). In the four neighbourhoods it changed four Beach Street pieces in Russian Hill
(lanes 4.7 → 3.0 m). North Point's lanes in SFMTA's record run from Van Ness east, where the map
already tags them; North Point in the Marina has none.

**Lanes cut uneven** do not occur in the bands: the travel lanes of a street always share what
the fixed bands leave equally.

## 3. The bus stop by the hedge on Lombard

**Answer: the wrong lane.** The stop in the picture is SFMTA stop 5275, "Lombard St & Fillmore
St", westbound (28, 43, 91), type BZ: a bus zone at the kerb. SFMTA's stop types mark a stop on an
island as SI; no Lombard stop in the four neighbourhoods is one.

Why it was there: Muni's published stop points stand in the roadway. 5275 is 2.9 m off the line of
Lombard's westbound half -- toward the median -- and 5274, the eastbound stop opposite, 8.5 m
away across the whole street; the two halves are drawn 10 m apart. `addTransitStops` snaps a stop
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
- In the page: a headless City run of the Marina window (`kb_page.mjs`), the page's own widths and
  bands, and the stop zones (`api.cityStopZones`, a check hook on the guest's api).

## Not done, not seen

- The other three neighbourhoods were not measured in the page, only offline.
- Streets whose lane count is not on the map stay unpainted from their cross-section (part 1's
  list); settling them needs lane counts from imagery.
