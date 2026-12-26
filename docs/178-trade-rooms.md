# 178. The rooms of the trades with no shelves

The owner's list of store types was redone in their own Spawn town (25 December 2026): a salon, a barber's, a nail bar, a spa, a
launderette, a cleaner's, a bank, a clinic, a dentist's, a vet's, a car showroom, a garage, a bicycle shop, a gym, a studio, a bar, an
hotel's lobby and an office. Our city's shops of those trades are furnished with that town's own furniture, and laid out its way.

## The pieces

`tools/spawn-kit/trades.mjs` runs that town's room builders on our own drawing kit (`builder.mjs`), and writes each thing it finds
in them -- a desk, a washing machine, a pool table -- as a model of its own in `docs/interior-assets/spawn/trades/`. Which
thing comes from which room is `trade_picks.mjs`. Woods and stones are our own pictures, the paintings are ours, and nothing over 3.12 m
is written (a shop's ceiling is at 3.2 m). Sizes, and where a piece has a board for the shop's name, go to `docs/city/trade-pieces.mjs`.

    node tools/spawn-kit/trades.mjs <the town's folder> write docs [name ...]

Only that town's own files are read: nothing of the engine it runs on, and nothing is ever sent back to it.

## The rooms

`docs/city/trade-kit.mjs` lays a trade out in any room a street has (tested from 3 m to 22 m wide, and in every such shop of the city):

1. the desk by the door, or across the back;
2. the wet or heavy things in the middle of the back wall;
3. those who wait, by the window, across from the desk;
4. the work down the side walls, and along the back in a wide room;
5. rows in the middle, 1.2 m or more from everything;
6. whatever cannot be walked up to is taken out again.

A deep building gets a back wall where its trade would have one (a dentist's room does not run 20 m). Each has its own floor and wall colour
(`TRADE_LOOK`), and the shop's real name is on the boards the pieces have for one (`tools/unreal/shop_rooms.mjs`).
`store-kit.mjs planShop` asks here first; groceries, clothes, books and the rest are as before (docs/175).

## Hotels and offices

They are shells for now: the room is there behind the glass, and the door stays shut. In Unreal the door's state is `shell` and it says
"Guests and staff only"; on the page a night is still booked at the door, and those who work there still go in to their work. One with a
kitchen of its own is a restaurant, and is gone into. (`isShell`, `tradeOf(...).shell`.)

## What was left in that town

Its 42 building fronts were drawn and looked at. They are good, but each is an invented building some 19 m wide, and our fronts are read
from photographs of the real ones: none was put in the place of a real building. They would serve where we have no photograph.
Its street lamp and benches are not San Francisco's.

## To see one

    node tools/dev/draw_store.mjs out.jpg <building id | part of a shop's name> ...

Tests: `tests/city_trade_kit.test.mjs`, `tests/unreal_shop_rooms.test.mjs`, `tests/unreal_doors.test.mjs`.
