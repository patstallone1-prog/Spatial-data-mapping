# 125 · Self-serve shops: pick up, pay at the till, real goods only

The owner's list of 12-13 (noted in docs/124 "For later"), done on 12-13:

- the flow in a shop you serve yourself in: walk in, click a thing to pick it up, walk to the
  checkout, be asked whether to buy it, and have it in your hand;
- no coloured rectangles standing in for goods: real models only, nothing floating or
  overlapping, stacked where a shop stacks, and the shelves matching what the shop has;
- no small hallways in open stores, a checkout that is plain to see, built-in wall shelving in
  some trades, and clothes you can try on and then buy.

## The flow

| Step | What happens | Where |
| --- | --- | --- |
| Pick up | Click a product on a shelf. It is in your hands (two things, 8 kg) or, with a basket or cart, in your hand to drop in. From a stack the top one comes off, whichever you clicked. | `shop-floor.mjs` `take`, `topOf` |
| Walk to the checkout | Within 2.3 m of an open till with something unpaid, a question appears: "Buy the hammer for (its price) + tax?" with **Buy** and **Not yet**. | `shop-floor.mjs` `offer`, `buyQuestion`, `ASK_M`; `view.mjs` `promptsHere` |
| Buy | The world's own checkout takes the money and the tax. What you were holding (else the last thing rung up) goes into the chosen bar slot, so it is in your hand. What was in that slot moves to the slot the new thing would have taken. | `shop-floor.mjs` `pay` → `bought`; `view.mjs` `toHand` in `syncSlots` |
| Move it | The inventory (I) moves it to any other slot, as before. | `inventory.mjs` |

"Not yet" is remembered until you step away from the till, or pick up something else (the
question's id carries what you hold). Enter at the till still pays, as before.

## Real goods only

**No stand-ins are drawn any more.** Removed: the coloured boxes on every kind of shelving, on
display tables and across the back wall of a room (`store-room.mjs` `shelving`, `view.mjs`
`buildRoom`), and the box mannequins and coloured rail garments where a shop sells clothes you can
try on. A board with nothing real to put on it is bare.

**The whole range, not a sample.** A trade other than a grocer's used to show 8 products chosen for
lean models. It now shows everything it sells that has one model and stands somewhere in the room
(`shelf-stock.mjs` `rangeShelves`, `shortRange`):

- each product once, the hardest to place first, then more stretches in turn while
  shelves and a 120,000-triangle budget for the room's stock last (at 42,000 a large room's shelves
  stood mostly bare: seen in the first picture of a hardware store);
- a heavy model gets fewer copies (1,000 triangles a stretch);
- **stacks**: cans, and anything flat and wider than it is high (a first-aid kit, a notebook, a
  keyboard), up to three high under the board above;
- a thing deeper than the board is laid along it (a saw);
- **a floor bay** (`bulk`, hardware and general shops): a low plinth against the wall for what is
  too tall for shelving: the ladder, broom, shovel, axe, sledgehammer;
- **the counter**: the two smallest things the shop sells, beside the till;
- the top boards of aisle units carry the buckets and boxes too tall for between boards.

**Nothing floats or overlaps: checked.** `auditStock` reports any product over the edge of its
board, into the board above, through its own board, in the same place as another, or with nothing
under it. `tests/city_store_goods.test.mjs` plans every trade's room in three sizes with two door
positions (over 100 rooms, over 20,000 placements) and expects it empty. What it found and what
was changed:

| Cause | Fix |
| --- | --- |
| A room over its cap thinned its goods one by one, leaving the top of a stack with nothing under it. | `wholeStacks`: whole columns are kept or dropped. |
| `fits` let a thing be 3 cm taller than the gap and 12 cm deeper than the board. | Exact: 2 mm and 5 mm. |
| A product too tall for where it fell was laid over the middle of another shelf's goods. | It gets a stretch of its own on that shelf. |
| Three stacked layers could exceed the gap by 5 mm. | 2 mm. |
| Taking a product from under a stack left the ones above in the air; putting one back went to the top place. | The top comes off; one goes back to the lowest empty place. |

**The count on the shelf is the count there is.** A resident's shop used to have 24 of everything
in the world whatever was drawn. As you walk in, the page tells the world what the shelves face
(`shopping.mjs` `shelf_faced`, `facedCounts`), and `onShelf` counts from that: the last one you
see is the last one there, until the shelves are filled again (8 an hour). A player's business
shows its own stock, as before.

**What is not on a shelf.** (46 of these were given models later the same day: see "Models imported for the counter-only goods" at the end.) About 75 goods have no 3D model (duct tape, a padlock, a car battery,
glasses, jewellery, bicycles, rice and flour among them). They were not taken out of the shops,
because other parts of the game need them bought (repairs, the kitchen, resale). They are asked for
at the counter, as before, and no box is drawn for them. Timber does not fit the floor bay and is
sold the same way. An optician, a jeweller and a gallery have nothing modelled at all: their room
is now an open room with a desk, somewhere to wait and a counter (`STORE_PROGRAMS.counter`), not
shelving standing empty.

## The room

- **No back room.** Any shop 8.5 m deep had a stock room partitioned off its back: a room 2.4 m
  deep seen through its door as a short hallway. The shop floor now runs the whole depth
  (`planStore`). A supermarket keeps its own layout (`grocery-room.mjs`).
- **The checkout:** a "Pay here" board hangs over the counter and a dark red mat marks where you
  stand to pay; the question appears as you step onto it.
- **Built-in shelving** (`BUILT_IN`: bookshops and gift shops, chemists, general shops): each wall
  and back unit is closed in with a bulkhead to the ceiling, end cheeks and a wooden fascia.

## Clothes you try on

`docs/city/try-on.mjs`, `tests/city_try_on.test.mjs`.

- **What is sold.** Seventeen rules items, one for each outfit, pair of shoes and hat in the
  avatar catalogue (`wear_casual_1` … `wear_fedora`; `figure` names the catalogue part for each
  body). A clothing shop sells all of them and the backpack; a shoe shop the six shoes. The old
  un-modelled garments are no longer on those shops' lists.
- **Displays.** In the room you walk into: up to two grey mannequins by the window dressed from
  the catalogue, and an outfit hung from a rail with "See another outfit here" to go through the
  rest. Built for that room only and let go when you leave.
- **Try on.** Within 1.6 m of a display, the button "Try on: (name) (price)". The garment goes
  into your trolley like anything off a shelf and your figure changes at once. "Put it back" undoes
  it. At the till the same question asks whether to buy it.
- **Bought or not.** Twice a second the figure is checked against the world: paid for, it is
  yours and kept with your look; walked out with unpaid, it comes off and your own clothes come
  back. A bought garment in your hand has "Wear" and "Take off".

Seen in the page: mannequins, a rail hanger and the walker in a tried-on outfit, in a Chestnut
Street clothing shop. Not seen: a shoe shop, a female figure, buying (tests only). Known gaps:
shops entered as fitted interiors get no displays; a garment bagged at the door for lack of carry
room comes off with the wrong message; hands hold two things, so outfit, shoes and hat together
need a basket.

## The shop window

The lit display case of coloured boxes set into shop windows is no longer drawn: the room behind
the glass shows the real stock. (`globalThis.__kerbsideWindowCase = true` brings it back.) Rooms
seen through a window from the street still draw a clothing shop's box mannequins and coloured
rail garments; only the room you enter has the real ones.

## Cost

`node tools/dev/store_room_budget.mjs`, an 8 x 12 m room, fixtures and stock:

| Room | Before | Now |
| --- | --- | --- |
| Pharmacy | 19 draws, 39,164 triangles, 8 products | 59 draws, 132,020 triangles, 24 products |
| Hardware | 21 draws, 26,516 triangles, 8 products | 50 draws, 130,661 triangles, 24 products |

The draw calls are the price of showing every product: each is one instanced mesh, and most
models are two meshes. Other trades sell far fewer modelled goods (13 at most) and cost less.

## Models imported for the counter-only goods

2026-12-13. 46 of the 64 goods that were asked for at the counter now have their own model, imported
the way docs/53 describes (the lab's `tools/acquire_imports.py` and `tools/optimize_imports.mjs`,
then `scripts/build_city_objects.mjs` and `scripts/build_store_catalogue.mjs`). Candidates were
found with Sketchfab's public search (CC0 and CC-BY only, not animated), kept only where Objaverse
mirrors the file, picked from thumbnail sheets, then looked at again after optimising (near and
lowest tier, two views). 45 are CC-BY 4.0 and one CC0; each CC-BY model is in `objects.json`
`attributions`. 1.90 MB added (the set is 12.4 MB; the test budget is now 13 MB).

"Low tier" is what a shelf draws: the `low` node, or the lightest the file has.

| Item | Source | Licence | Low tier (triangles) | File |
| --- | --- | --- | ---: | ---: |
| Tape measure (`tape_measure`) | [tape-measure](https://polyhaven.com/a/measuring_tape_01), Poly Haven | CC0-1.0 | 220 | 55 KB |
| Work gloves (`work_gloves`) | [Work Gloves (leather)](https://sketchfab.com/3d-models/7f77c9de776b450480d3226903f10b48) by abdillaamy | CC-BY-4.0 | 220 | 53 KB |
| Bouquet (`bouquet`) | [Bouquet / Rose red](https://sketchfab.com/3d-models/f1a984ec17b94cdd860b5e7c4fe40170) by pocketpastel456 | CC-BY-4.0 | 67 | 131 KB |
| Umbrella (`umbrella`) | [Closed umbrella from Poly by Google](https://sketchfab.com/3d-models/3e304ccfc9c54fbaa737819f9fbc992f) by ie-niels | CC-BY-4.0 | 220 (far) | 17 KB |
| Lipstick (`lipstick`) | [Lipstick](https://sketchfab.com/3d-models/3a22a4359df74375a297d962926f0359) by riach | CC-BY-4.0 | 233 | 50 KB |
| Perfume (`perfume`) | [perfume](https://sketchfab.com/3d-models/a1f355ffea18473a99f04c3009ae48cb) by Mgabrov | CC-BY-4.0 | 223 | 40 KB |
| Face moisturiser (`skincare`) | [Face Cream](https://sketchfab.com/3d-models/c8da3cd427d548c3a3f3eb56b61aa915) by dosteran | CC-BY-4.0 | 220 (far) | 33 KB |
| Nail polish (`nail_polish`) | [Pink nail polish](https://sketchfab.com/3d-models/b416f0e0fdfd4e9e9ea8f371e5661d6c) by turtlemode | CC-BY-4.0 | 220 | 24 KB |
| Reading glasses (`reading_glasses`) | [Glasses](https://sketchfab.com/3d-models/6167fb73abe94fbda810020123d0dbdc) by Yanez-Designs | CC-BY-4.0 | 220 | 36 KB |
| Prescription glasses (`glasses`) | [Black Glasses](https://sketchfab.com/3d-models/c3603763da7c41359f58f7943bf06ab6) by cianurito | CC-BY-4.0 | 220 | 24 KB |
| Duct tape (`duct_tape`) | [Duct Tape](https://sketchfab.com/3d-models/859dab7e35a549c7a5417d76096252c1) by andough | CC-BY-4.0 | 231 | 77 KB |
| Padlock (`padlock`) | [Laminated Padlock](https://sketchfab.com/3d-models/2db0a9e1d2ec4a15bf33ef9a11b12168) by nokillnando | CC-BY-4.0 | 220 | 36 KB |
| Extension cord (`extension_cord`) | [Small Extension Cord](https://sketchfab.com/3d-models/26645afdafb0469e98bbac88b1cd349d) by abdillaamy | CC-BY-4.0 | 217 | 45 KB |
| Wood glue (`wood_glue`) | [Glue Bottle](https://sketchfab.com/3d-models/8f0bafffc2c5482c88367cc5df3351c9) by kilansky | CC-BY-4.0 | 240 (near) | 5 KB |
| Garden hose (`garden_hose`) | [Domestic Hose Unit](https://sketchfab.com/3d-models/6f054321e329476d859df23b608dc7f6) by glowbox3d | CC-BY-4.0 | 164 | 53 KB |
| Paint brushes (`paint_brush`) | [Paint Brush](https://sketchfab.com/3d-models/5e68e46fe7c146e298e81a31f6454ac8) by KOH4RU | CC-BY-4.0 | 218 (far) | 17 KB |
| Wiper blades (`wiper_blades`) | [wipers](https://sketchfab.com/3d-models/30db963e6fb04bad91774f5248e1caa2) by 3DDomino | CC-BY-4.0 | 216 | 70 KB |
| Car battery (`car_battery`) | [Car Battery Clean/Rusted FBX Low Poly FREE](https://sketchfab.com/3d-models/dc1a732272684b92ba92c46ed303731c) by LadyLionStudios | CC-BY-4.0 | 182 | 81 KB |
| Greeting card (`greeting_card`) | [C WORKS-04 Greeting Card](https://sketchfab.com/3d-models/99d51751c64749d68d8da3903cb45194) by eeelabvisual | CC-BY-4.0 | 256 (near) | 11 KB |
| Single rose (`single_rose`) | [Single Rose](https://sketchfab.com/3d-models/a0dad09f5a9149b683c7b7725fdc1ce5) by chin4grci4 | CC-BY-4.0 | 220 | 62 KB |
| Headphones (`headphones`) | [Headphones](https://sketchfab.com/3d-models/ef7799bcdba043238c4deef9d2832730) by IrenaSantoso | CC-BY-4.0 | 220 (far) | 28 KB |
| Phone case (`phone_case`) | [Free Iphone Case](https://sketchfab.com/3d-models/a338ffb4785b4f2b814785c372ba016d) by gokorvlad | CC-BY-4.0 | 219 | 35 KB |
| Power bank (`power_bank`) | [PowerBank](https://sketchfab.com/3d-models/fdda396efebb4e20be5f21bf062688c6) by Zorgot | CC-BY-4.0 | 158 | 76 KB |
| Scented candle (`candle`) | [Scented candle from Poly by Google](https://sketchfab.com/3d-models/d1f543111e3b4448813355ae562c98af) by ie-niels | CC-BY-4.0 | 216 | 39 KB |
| Postcard (`postcard`) | [Postcard for a friend](https://sketchfab.com/3d-models/36495a654e3b481db2dfb7e8a3b123a4) by tinyruin | CC-BY-4.0 | 12 (near) | 12 KB |
| Keychain (`keychain`) | [Heart Keychain](https://sketchfab.com/3d-models/fed5338507b74a258b26e37924bc1048) by mspurlock1 | CC-BY-4.0 | 208 | 31 KB |
| Art print (`art_print`) | [Dove Poster](https://sketchfab.com/3d-models/e27db6f380cd44d29c3a6872d53378a8) by Jeremy_W | CC-BY-4.0 | 200 (near) | 13 KB |
| Framed print (`framed_print`) | [Framed Painting](https://sketchfab.com/3d-models/3cc4db5f26a24613b546ce33da126df4) by AwakenedDragonsEdu | CC-BY-4.0 | 126 (near) | 7 KB |
| Silver necklace (`necklace`) | [Locket Necklace](https://sketchfab.com/3d-models/f506b4a0cc9346f9acd9d7fff508382e) by Chrismueck | CC-BY-4.0 | 219 | 65 KB |
| Earrings (`earrings`) | [Golden earrings](https://sketchfab.com/3d-models/ea7a893a9bb04f9ea50cf51f584f1470) by CatAlex | CC-BY-4.0 | 220 | 26 KB |
| Bike lock (`bike_lock`) | [Bicycle D-Lock](https://sketchfab.com/3d-models/b4c513108ad64f169082fc1393dc25bd) by drydoctoregg | CC-BY-4.0 | 220 | 49 KB |
| Bike helmet (`helmet`) | [Bicycle Hat](https://sketchfab.com/3d-models/660183838e9f4a16b53043e639ad8609) by Sirapop.Satemrn | CC-BY-4.0 | 220 | 43 KB |
| Bath towels (`towels`) | [White Towel](https://sketchfab.com/3d-models/35b76b90614d49a3aa92eeeb6afec60f) by anezka | CC-BY-4.0 | 220 (far) | 22 KB |
| Book of stamps (`stamps`) | [Roll of Stamps](https://sketchfab.com/3d-models/cfdbc2a701d1456faad2fa2f42617ffa) by josephcan232 | CC-BY-4.0 | 216 (near) | 10 KB |
| Printed copies (`prints`) | [Papers from Poly by Google](https://sketchfab.com/3d-models/524356076d514eca8c77ceda8946336d) by ie-niels | CC-BY-4.0 | 10 (near) | 3 KB |
| Brick (`brick`) | [Red Brick](https://sketchfab.com/3d-models/60e8f501a6dc421e9eae3adf7d08789e) by jimmy_jee | CC-BY-4.0 | 191 | 139 KB |
| Cinder block (`cinder_block`) | [Cinderblock/concrete brick](https://sketchfab.com/3d-models/2358b37cb7d142dca00aff66c678f5cd) by william.sayin | CC-BY-4.0 | 219 (far) | 42 KB |
| Padded envelope (`padded_envelope`) | [Envelope](https://sketchfab.com/3d-models/73faa986225f4241809b922f92a48884) by Multipainkiller_Studio | CC-BY-4.0 | 23 (near) | 6 KB |
| Insulated courier bag (`insulated_delivery_bag`) | [Foodpanda Bag](https://sketchfab.com/3d-models/f24d6c23d647482aab030513e83939a8) by AliasHasim | CC-BY-4.0 | 221 (far) | 30 KB |
| Baking soda (`baking_soda`) | [baking soda пищевая сода](https://sketchfab.com/3d-models/b90b91f08bc4416f9898bfc14ec4127d) by TumkaPook | CC-BY-4.0 | 12 (near) | 10 KB |
| Pocket knife (`pocket_knife`) | [Victorinox Spartan](https://sketchfab.com/3d-models/12e8393d89774a6496315612c7fd0631) by SeveN-Models | CC-BY-4.0 | 212 | 53 KB |
| Bicycle (`bicycle`) | [City bike low poly](https://sketchfab.com/3d-models/75647cd8b30548a9af8de5bd07446b16) by guillaumemariette156 | CC-BY-4.0 | 212 | 32 KB |
| Flour (5 lb) (`flour`) | [Prop Project [Texture Map]: Flour Bag](https://sketchfab.com/3d-models/0aa4687566bd45c1821788ed267452cb) by aishwarya811 | CC-BY-4.0 | 220 | 44 KB |
| Rice (2 lb) (`rice`) | [Rice a Roni Long Grain Rice Box](https://sketchfab.com/3d-models/9cb9dd17ae414017aa3401d8baf144ca) by Logansryche | CC-BY-4.0 | 12 (near) | 50 KB |
| Maple syrup (`maple_syrup`) | [Flying Mouse Farms Maple Syrup](https://sketchfab.com/3d-models/a5f722781931426db3b5e68a9376ab13) by MysteriousMose | CC-BY-4.0 | 220 | 28 KB |

What changed with them:

- **Lengths** (`rules.json` `length_m`) set to the model's real size: pocket knife 0.18 → 0.09
  (closed), face moisturiser 0.12 → 0.08 (a jar), wiper blades 0.6 → 0.52, necklace 0.4 → 0.22
  (as it hangs), stamps 0.1 → 0.06 (a coil), rice 0.25 → 0.19 (a box).
- **One mesh for plain-coloured models** (`one` in the lab's `import-sizes.json`, new in
  `optimize_imports.mjs`): the bicycle, candle, knife, reading glasses, umbrella, nail polish, glue,
  syrup and wipers carry their colours on the vertices and draw once, not once a material.
- **Towels are stacked** (`aisles.mjs` `DISPLAY`, which now also applies to goods with no grocery
  aisle).
- **Draw calls:** a hardware store shows 35 products (was 24) for 66 draws (was 54); a pharmacy
  26 for 61.
- Rough at the lowest tier: the bouquet (67 triangles), the garden hose, the work gloves. Over the
  60 KB aim: brick (139), bouquet (131), car battery, duct tape, power bank, wiper blades, necklace,
  single rose (62 to 81). Several draws each: rice box (6 textures), power bank (5), duct tape
  (4), bouquet (4), lipstick and perfume (3).
- Several show real brands (Rice-A-Roni, Foodpanda, Stanley-style tape, a Victorinox knife): as in
  docs/53, the licence covers the model, not the brand.
- The art print is a single flat face (no thickness), so no shelf takes it; a gallery has none.
- Not seen in the page: none of this was looked at in the City itself, only in renders of the
  optimised files.

Still without a model (asked for at the counter as before):

| Item | Why |
| --- | --- |
| Tortillas, ice cream pint, frozen vegetables, vinegar, plastic wrap, zip bags, bag of ice | Nothing that is the product: single tortillas, empty paper cups, cones, ice cubes, an unlabelled pouch. The same result as the 11-20 search. |
| Contact lenses, sandpaper, caulk, zip ties, flat-pack shelf, street map, bike inner tube | No candidate at all under CC0 or CC-BY (searches returned cameras, sand, caulking irons, antenna parts, open furniture, scroll maps, wheels). |
| Rope | Three tried: a flat untextured coil and two hanks. None is a coil, and none survives the low tier. |
| Dog leash | The one fit model (a retractable lead, 715,000 triangles) fell to pieces when simplified. |
| Bike lights | Only an untextured cylinder and a 3D-print bracket: not recognisable. |
| Sheet of plywood | A fit sheet is in the lab (`models/imp-plywood`) but left unbound: at 2.4 m it stands on no shelf or floor bay, and `tests/city_objects.test.mjs` holds store imports under 2 m. |

**Watch:** a model was imported and then left unbound: in its render it drew as a flat black sheet, not a watch. It stays sold from the counter.
