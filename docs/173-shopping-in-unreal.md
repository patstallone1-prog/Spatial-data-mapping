# Shopping, clothes and bags in Unreal

What the web version already has for each part, and what is truly missing. Unreal is the product:
the page's rules are run by the sidecar (`server/live`), and only what is missing is written.

## 1. The shop's rules

| Part | Already there | Missing |
|---|---|---|
| What each shop sells | `commerce.mjs` `storesAt`, `rules.json` | nothing |
| Where goods stand | `shelf-stock.mjs` `stockShelves`, `aisles.mjs` | run in the sidecar for the room you are in |
| The room itself | `tools/unreal/shop_rooms.mjs` builds the exported rooms | the same plan made again in the sidecar |
| Take, put back, pay | `shopping.mjs` (`shelf_take`, `shelf_return`, `pay_lane`) | the bag as a carrier; basket and cart go |
| Pointing at goods | `shop-floor.mjs` `pickAt`, `near` | sent to Unreal; the effect in words ("+8 stamina") |
| Checkout | `checkoutLines`, the till question | one list, one button, one **Confirm** |
| Leaving without paying | `trolley_leave` puts it back | theft: `item.hot`, by the names in docs/171 section 11 |

The rooms can be made again exactly: the lamps computed from the plan fall within a few centimetres
of the lamps in the exported door files (Gap 0.04 m, Toss 0.03 m, G-Star 0.03 m, GNC 0.05 m). Unreal
says which lamp hangs in the room, and a room whose lamps do not agree is left as it is (Brandy
Melville, San Francisco Honda: laid out from another door). A place with a kitchen has a dining room
behind its door and no shelves, whatever else it sells (Two Skirts, City optix). That leaves 17 shops
with goods in the present map, five of them clothes shops.

The exported clothes shops have coloured boxes on their rails and in place of mannequins:
`shop_rooms.mjs` does not ask `storeFixtures` for `wear: true`. Until the tiles are exported again the
real clothes hang facing out before the rail.

## 2. Goods in Unreal

| Part | Already there | Missing |
|---|---|---|
| Models | about 290 product models, licences in `docs/city/objects.json` | brought into Unreal |
| Shelves | exported with the room, bare | the goods: instanced, only the shop you are in, freed on leaving |
| Name, price, effect | `rules.json` | the label drawn in Unreal |

## 3. Clothes

| Part | Already there | Missing |
|---|---|---|
| Try on, put back | `try-on.mjs` (`displayPlan`, `triedFate`, `wornChanges`) | run from the sidecar |
| Places on the body | outfit, feet, head | top, bottom, dress, coat, shoes, hat, glasses; what each displaces |
| Half-covered | nothing | a plain shirt and shorts to make up the rest |
| Unpaid clothes | `cmd_use` wears only what is owned | the quiet line; theft on leaving in them |
| Garments | CC0 MakeHuman clothes, on the page's people | fitted to the player's body in Unreal |
| The card | nothing | picture, **Try on**, **Never mind** |

`p.worn[slot]` holds an item id and about ten places in the page compare it. It stays as it is;
the shape agreed in docs/171 (`{id, paid}` for each place) is given beside it by `clothes.mjs`.

## 4. Bags

| Part | Already there | Missing |
|---|---|---|
| A bag in the rules | `p.bag`, only a yes or no | `{kind, items, unpaid}` |
| Something in a hand | the phone on people (`AKerbsideLiveCity::HoldPhone`) | the same for a bag, on you and on others |
| Bag models | none that hangs from an arm (the project's "grocery tote" is a sack with no handles) | the leather bag: a museum's CC0 scan (`docs/city/models/BAGS-CREDITS.md`). The canvas tote and the paper carrier: no free model found, so none is made; the leather bag stands in |
| Swing and crease | nothing | Unreal physics and cloth |
