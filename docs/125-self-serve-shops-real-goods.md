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

**What is not on a shelf.** About 75 goods have no 3D model (duct tape, a padlock, a car battery,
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
