# 207 · Businesses in the right house

A place on a map is a point, and points are wrong. "Firenze By Night" of 1429 **Stockton** Street stood in the three-family house at 1429 **Francisco** Street: a restaurant's sign, room, door and jobs in somebody's home (the owner, 31 December 2026).

## The rule (`src/smc/buildings/tenants.py`)

1. The place's own address is asked first, street and number. The house's numbers: it stays. A number carried by a house more than 110 m away, or a spot on its street that far off: the wrong house, it goes. (Between two known numbers far apart the spot says little; then only more than 400 m counts.)
2. Zoning decides only in doubt: in a homes-only zone (RH, RM, RTO) a service run from a flat is no shopfront.
3. What no street shows is no shopfront anywhere: closed for good, mailbox addresses, parcel points, a house's own name.
4. What was looked at one by one comes before the rule: `tools/city/tenants-reviewed.json` (names as digests, for some are private persons').

`scripts/build_building_enrichment.py` now keeps each place's address and status, `scripts/build_sf_corridor_3d.py` asks the rule when it names a building, and `tools/build_city_area_ways.py` puts the reviewed list on the live city's houses, so an older payload comes out right too.

Measured against the list sorted by hand (251 names from Overture): of 113 that stay the rule keeps all; of 16 in the wrong house it finds 11 (the others are doubles of the house beside); of 110 no street shows it finds 53, the rest need a person or the zone.

## The list of 31 December (the built squares, 346 houses)

60 houses in homes zones are homes again, 15 in streets of shops have a front without a name, 47 are what they are (school, church, museum, clinic), 39 keep fewer names. Doubtful ones stayed. Corner shops in homes zones stay: their own address is that house.

## In Unreal without an export

- `tools/unreal/blank_fronts.mjs` makes a patch of the surface `storefront_sign` alone: the names, boards and drawn awnings off those fronts. It blocks no one, so collision is the same.
- The shop doors of the houses without a shop are set to `no_rooms` by `tools/unreal/judge_doors.py`.

## Left for the version after 1.2

- **Real house fronts for the 60 homes.** The glass bay, the glass door and the shop's room behind them are still the export's. They go when their squares are exported again with the corrected list; -4:-3 (1429 Francisco) first. Needed before: the page's payload (`docs/sf-corridor-3d.json`, `docs/storefront-exteriors.json`) built again with the rule. Until then the web page still shows the old names.
- 44 names on the doubt list, and the regions outside the built squares, which only the rule has seen.
