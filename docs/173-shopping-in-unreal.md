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

**No stand-ins.** The export of 23 December put coloured slabs on the rails and drums for mannequins (`shop_rooms.mjs`
did not ask `storeFixtures` for `wear: true`; it does now). No tile was exported again for it: `tools/unreal/shop_stand_ins.py`,
run in Unreal, knows each by its own shape in the imported rooms and takes those triangles out. Of the export's fifteen tiles
two have any, -7_-2 and -8_-2. The clothes hang side on along the rail, seven to a rail, up to four of a kind together.
There is no free clothes hanger in the project, the Spawn library or Poly Haven, so there is none on the rail.

**After rooms are imported anew** (from an export older than this) the slabs are back, and it is run again. It clears
`tile_<ix>_<iz>_rooms_<patch>` where a patch laid one, `tile_<ix>_<iz>_rooms` where none did:

```
D="/Volumes/HP P700 1/Kerbside/unreal-run-1223"
KERBSIDE_TREE="/Users/elialbukerk/Projects/Applications/kerbside-shop-1224" node "$D/lock.mjs" "stand-ins" -- \
  bash "/Volumes/HP P700 1/Kerbside/crime-shopping-1224/stand-ins.sh" "-7:-2;-8:-2"
```

`KERBSIDE_TREE` may be any tree this branch is merged into; the tiles may be any. It says for each folder how many stand-ins it found and what it
took out (none, the second time), and copies each mesh to `stand-ins-before` first. The same run marks the goods' and clothes'
materials for shelves. Those are in `Goods` and `Garments`, which no tile import touches, so they need it once only.
Nothing else in the imported city is changed by hand.

**The receipt.** What the button says is what is charged, the card's fee on the list as a line. After Confirm
the receipt stands where the list was for a minute, or until you leave or take something else: what was bought, tax, what was paid and how, what is left.

**Out without paying.** What is unpaid in the bag or on you is `hot` (plan, section 11) and is an offence of the
law's own, `theft` (`cmd_bag_leave`, docs/city/bags.mjs). The shop is its victim and phones it in as any victim
does (docs/city/police.mjs `crime`, `unseenVictim`): charged only if that call gets through, or an officer or somebody in the street saw. You are told so in a line that stays up for 40 seconds.

**Shut.** The owner had every shop left open round the clock on 6 December (`HOURS.roundTheClock`,
docs/city/opening-hours.mjs), so none is shut at night. With that off, a shut shop's door says "Shut: opens
10:00" and does not open to somebody outside; whoever is inside gets out.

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
| Garments | Humanoit's own, on the people in Unreal (docs/168): tee, sweater, jeans, trousers, shorts, skirt, two dresses, sneakers, boots | each a piece of its own, on any body |
| The card | nothing | picture, **Try on**, **Never mind** |

**Grey clothes.** A shelf is drawn as copies of one mesh, and the game draws a material not marked for that in Unreal's grey
default. `goods_setup.py fit_for_shelves` marks each one, on the instance: their master is the engine's own.

**How a garment gets from one back to another.** `garment_bake.py` takes a garment whole off the person in
`garments.json` who wears it, thins it to about 2,400 triangles and bakes its weave and folds into one picture; it
also makes the piece on its hanger and the picture on its card. Everybody's skin is one mesh in different
shapes, point for point, so `garment_fit.py` moves each point of the garment as the skin near it moves from
that person to another, lets it out wherever any part of a triangle would cut in, and puts it on the other
person's joints. Under it goes the same person with no clothes. What they came in is baked the same way, so half
of it can stay on. In Unreal `FKerbsideWorn` changes the body for the undressed one only while something else is on.
A top is also let out over every bottom it may be worn with (`CLEAR_OVER`): trousers used to come through a shirt at the waist.

**A garment made again** (new `garments-on/<person>/<person>__<piece>.glb`) does not replace the one in Unreal by itself: Unreal
does not let go of one it has loaded, and `goods_setup` lists it under `old`. Inside the lock, with Unreal shut:
`bash "/Volumes/HP P700 1/Kerbside/crime-shopping-1224/garments-again.sh" male_04__t_shirt` (any number of them) moves the old file away and brings the new one in.

These come from Epic's character data: they stay in the Unreal project, never in the repository or on the page.
No free polo, camisole, tank top, long skirt, coat, hat or glasses is in the project: those are sold on the page
and not hung up in Unreal.

`p.worn[slot]` holds an item id and about ten places in the page compare it. It stays as it is;
the shape agreed in docs/171 (`{id, paid}` for each place) is given beside it by `clothes.mjs`.

## 4. Bags

| Part | Already there | Missing |
|---|---|---|
| A bag in the rules | `p.bag`, only a yes or no | `{kind, items, unpaid}` |
| Who in the street has one | the day each person has (`fleet.mjs planOf`) | read off it: from the shop to their own door (`street-bags.mjs`) |
| Something in a hand | the phone on people (`AKerbsideLiveCity::HoldPhone`) | the same for a bag, on you and on others |
| Bag models | none that hangs from an arm (the project's "grocery tote" is a sack with no handles) | the leather bag: a museum's CC0 scan (`docs/city/models/BAGS-CREDITS.md`). The canvas tote and the paper carrier: no free model found, so none is made; the leather bag stands in |
| Swing | nothing | Unreal physics: held at the shoulder, heavier as it fills |
| Crease | nothing | not made: the one bag is a scan, stiff leather in one shape |

## 5. Looking at it

`Content/KerbsideRuntime/Maps/ShopStage` is a bare floor by day. On it, and in the city, a tour
(`-KerbsideTour=`) can dress you (`Kerbside.Pose <fill> place=piece ...`), look from any side
(`Kerbside.From <degrees> <cm> <cm up>`), bring the view to a thing on a shelf (`Kerbside.Face
<product|*|*worn> <seconds>`), take it (`Kerbside.Take`) and press what the screen offers
(`Kerbside.Shop <act> [id]`), stand by a thing (`Kerbside.Beside <product>`) or on a spot of the floor you are on
(`Kerbside.Inside <x> <y> <yaw>`).

A tour in the city needs the game's own hour to be a shop's: start the sidecar with
`KERBSIDE_LIVE_AHEAD_MIN`. `-KerbsideHour=` moves the sun alone.

Of the 31 shop doors on tile -7_-2 in the export of 23 December, one, 2159 Chestnut Street (Gap),
hangs 1.77 m under its own floor (`at` 5.668, `floor` 7.438), so nobody can open it. The other clothes
shop on that block, 2175 Chestnut Street, opens.
