# 175. Store check: signs and interiors, 24 December 2026

What was checked: the Marina and Fort Mason city exported on 23 December, which is what stands in Unreal now. Every sign was
measured against the wall behind it and what stands in front of it, and the doubtful ones were drawn and looked at. Every
store's room was laid out again from its plan, and twelve were drawn with the ceiling off. The clothing store was also seen in Unreal. Nothing here has
been fixed yet. Unreal itself was not open for the rest, so lighting and materials were not judged.

## In short

- **106 stores are in the exported city. 79 have a room; 27 have none** (among them both pharmacies in that area, Citibank, The Humidor, Crunch Fitness and eight restaurants).
- **Shelves are empty** in every type except where the shopping work now puts goods (17 stores).
- **Furniture is missing because of a limit.** Each room is cut to 12,000 triangles to save memory: 57,189 pieces were
  left out across the city, homes included. It is why the Indian restaurant has chairs and no tables.
- **Some stores are the wrong type altogether**, so they are furnished as something else (list below).
- **Signs:** six storefronts had real faults. Fixed in the code on 25 December; the city shows it once those tiles are exported again.

## Store types that need a complete redo

**Redone on 25 December with the owner's own Spawn furniture (docs/178): every type in this table.** Hotels and offices are furnished
behind their glass and not gone into. The table says what stood there before.

| Type | Stores (whole Marina) | What stands there now |
| --- | --- | --- |
| **Hotel and motel lobby** | 18 | A general store: rows of shelving and a till. No desk, seating or lift |
| **Bank, clinic, dentist, vet, law office, post office** | 18 | One shared room: bare steel shelves down both walls, a bench, a counter |
| **Car dealer, body shop, bike rental** | 6 | A hardware store: San Francisco Honda is rows of empty shelves with no car |
| **Gym, yoga, fitness studio** | 5 | A general store |
| **Salon, barber, nails, spa** | 21 | Chairs and basins made of plain boxes, and one kind of room for all four trades |
| **Laundry and dry cleaner** | 9 | Machines are white boxes with a disc. Dry cleaners get washing machines and no garment rail |
| **Bar** | 11 | Stools and booths are boxes; bottles are plain cylinders; one long row of identical tables |

## Store types that can be repaired as they are

| Type | Stores | What to repair |
| --- | --- | --- |
| Clothing | 15 | Hangers, shelves on the walls, real fitting rooms (now white boxes), flat slabs off the rails, fewer identical tables |
| Restaurants and cafes | 89 | Bring back tables lost to the limit; food on plates (tables are laid, but no food is served in the room) |
| General and gift, pharmacy, books, hardware | about 45 | Goods on the shelves; wall shelving closed up into runs (there are gaps between units) |
| Corner store | 7 | Goods in the coolers and on the shelves |
| Supermarket (Safeway) | 1 | Best plan of all; needs its goods. Not in the exported tiles yet |

## Stores furnished as the wrong type

| Store | Furnished as | Should be |
| --- | --- | --- |
| The Barbershop, The Bar Method | Bar (probably because the name holds "bar") | Barber; fitness studio |
| Sweetgreen, For The Record | Bar | Restaurant; to be looked up |
| Furniture Envy Sofas, Joybird | Hardware; general store | Furniture showroom |
| Frisco Vapor | Hardware | Smoke shop |
| MIT Computers, Verizon | Hardware; general store | Electronics; phone store |
| Cut 'N Curl | Restaurant | Salon |
| Young Performers Theatre | Restaurant | Theatre |
| The UPS Store, FedEx Office, US Post Office | Bank room | Shipping counter |
| Fire Station 16, City College, apartments with a named tenant | General store | No store at all |

Also, a building has one room however many tenants it has: 119 tenants in the Marina have no room of their own.
That room is named for the tenant whose door it is behind (`shop_rooms.mjs` `tenantAtDoor`, from `docs/storefront-exteriors.json`), if it is
laid out for their trade, else for the first who is: 2027 Chestnut Street said Pacific Catch inside United Dumplings' door.

## Signs

| No. | Storefront | Fault | Cause, and what was changed |
| --- | --- | --- | --- |
| 1 | Bar Darling | Trim across the middle of the name | A sign past the roof is brought down, but the trim was cut where the sign used to be. It is now cut where the sign ends up |
| 2 | Books Inc | A rail cut the tops of the letters | Letters and the rail under them came down by different amounts. They now come down together |
| 3 | Blackwood | First letters behind the City Optix sign | City Optix's awning ran 0.4 m onto the next front. An awning now stops at its own front where the next has a sign |
| 4 | Lombard Plaza Motel | Lettering over an upstairs window | The name was placed on the next storey. It now goes on the shop floor's sign band |
| 5 | Service Center | Second line cut by the doors | The sign came down over the doors. It is now made as small as the clear wall above them |
| 6 | Peet's (hanging sign) | Name cut at the board's edge | Lettering read off the middle ran off the board. It is now moved along until it fits |

**Four numbers in the picture are not faults** (corrected on 25 December):

- 7, The Horseshoe: the two hanging signs are 2 m apart along the wall. They only covered each other because the picture
  was taken from the side.
- 8 and 10, Mashiko Folkcraft and the front at -1750, -278: these buildings stand on the line between two of the city's
  tiles, and the picture had only one tile loaded. With both, they are whole.
- 9, State Farm: on a tile line in the same way. The next tile was not in this export, so it is still to be seen whole.

Numbers 11 and 12 are awnings with no name on them, which may be right.
**No sign was seen floating.** Lettering that stood off the wall was on the front edge of an awning, and hanging signs
hang from their brackets. About 30 of the 88 fronts drawn came out edge-on, so those are still to be looked at in Unreal.

## Order of repair

1. Take the room limit off stores (a room is only drawn from nearby, so it costs little elsewhere) and correct the wrong types.
2. Signs: done in the code, see above.
3. Goods on every shelf, hangers and wall shelving, food on plates.
4. New rooms for the seven types above, one type at a time, once the owner has looked at the list.

Steps 1 to 3 need the store tiles exported again, on Kaggle's free machines, and brought into Unreal after tonight's imports.

## Repaired in code, waiting for the tiles to be exported again

- **Trades.** A name no longer decides a trade by a word inside it. `docs/city/rules.json` `stores.named` gives 216 names their kind, or none (written by `tools/city/name_kinds.mjs` from the places' own categories).
- **Rooms missing.** Their door had been guessed on a side wall. A shop's way in is now its front's own drawn door, and a room may begin behind a bay.
- **Room limit.** Stores keep everything (`tools/unreal/room_budget.mjs`). A home is still thinned out, but never of its beds, tables or seats.
- **Stores** are furnished with models (`docs/city/store-kit.mjs`): shelving closed down the walls, stocked racks, tables and rails with 1.2 m between them, folded clothes, fitting rooms with a mirror. The goods are laid from the same plan by `server/live/shop-room.mjs`, so a city server with this code needs tiles exported with it.
- **Restaurants and cafes** have their tables back as models, with one kind of chair a place, dishes from the menu at some of the tables and on the counter, and cake stands where one fits (`docs/city/dining-kit.mjs`).
- **Checks.** `tests/city_store_kit.test.mjs` and `tests/city_dining_kit.test.mjs` go through every Marina store: nothing floats, overlaps or blocks a way. `node tools/dev/draw_store.mjs out.jpg "name" --goods` draws a store without Unreal.

No free model was found for coat hangers, mannequins, pegboard with hooks, a glass-door drinks fridge or cutlery. Clothes hang from the rail by themselves, and goods that would hang stand on a shelf.
The kitchen line, the counters of most restaurants and the seven types above are still drawn from plain shapes.
