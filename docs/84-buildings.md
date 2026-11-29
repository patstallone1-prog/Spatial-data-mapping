# 84 — Every Marina building one consistent object

The overhaul's buildings part (party 5, branch `claude/ov-buildings`, 2026-11-28). The owner's
direction, half way through: "you dont have to look at every building just adjust the rules to
make sure they all come out right". So each fix below is a rule in the generator or the loader,
proved by a unit test on the rule's own code and a handful of buildings in the page, not a census.

## Rooms people can use

`docs/city/seating-check.mjs` is the one check every room passes:

| rule | constant | how it is checked |
| --- | --- | --- |
| a chair's front faces its own table | `FACING_MAX_DEG = 60` | `chairsFacing`, `facingError` |
| no table or chair has any part in a kitchen | — | `inKitchen` (box against polygon) |
| a clear way from the door to every table and to the counter | `CLEAR_PATH_M = 0.9` | `clearWays`: a grid kept 0.45 m from walls and furniture, searched from the door |
| no more tables than the floor holds | `table_m2` by tier: counter 3.0, casual 3.8, dining 5.2 m² | `restaurant-room.mjs settleDining` |

Where each rule is applied:

- **The city's restaurant rooms** (`restaurant-room.mjs planRestaurant`): `settleDining` drops
  seating in the kitchen, chairs clashing with other tables, tables over the density cap
  (corner and ledge tables first, then the farthest from the door), and tables the way from the
  door does not reach. Every seat carries `table`, the index of its own table. The scene
  (`restaurant-scene.mjs`) draws each chair from the same `tableParts`, so the drawn chair is the
  planned one.
- **The courthouse** (`courthouse.mjs courtChairs`): every chair is listed with its desk; the
  judge's, clerk's, reporter's, witness's and bailiff's chairs and the eight conference-room
  chairs faced away, and the clerk's chair stood inside its desk.
- **Stored interiors** (`docs/inferred-interiors/layout-rules.mjs`, run on every house as it
  loads): rule 3 removes a seated piece and its seating group from a kitchen (food businesses);
  rule 4 turns a chair to face its own table. Restaurants' engine seating is no longer moved one
  table at a time (that was what put chairs backwards).

Measured before → after:

- city restaurant plans, 8 kinds × 6 shapes: 158 of 1,204 seats faced away, 1 room over density
  → 0 and 0 (`tests/seating_rules.test.mjs`);
- stored Marina interiors (1,915 houses, 59 shops): 38 backwards chairs in 26 interiors, 4
  restaurants with kitchen seating → 0 of 6,787 chairs, 0 restaurants
  (`node scripts/audit_buildings.mjs stored <folder>`);
- courthouse: 13 chairs facing away → 0 of ≥ 40 checked.

## Rooms inside their buildings, walls with both faces

- **A stored layout is placed from its own origin.** `requestGeneratedInterior` (module 23) took
  `entry.editorOrigin` first: the fit's centre, set when an empty shell had been offered before the
  store's layout arrived. The whole interior moved by the difference, out through its walls.
  Now a stored layout always uses its ref's origin, and `interiorFitsShell` refuses it unless its
  ground floor is today's footprint (every corner within 0.35 m), in which case the fitted plan is
  drawn instead.
- **A city room gives way to the fitted interior.** A shop seen before the store's overlay arrived
  got a city-drawn room, and when its fitted interior was built later both stood in the shop.
  `previewShops` now drops the drawn room once `showFittedShop` has one.
- **Shopfront buildings have both faces of their walls.** The designed front's windows are holes
  in the facade and the facade is drawn from the street only: through the glass of a shop with no
  room built, the street beyond showed through the far side. Module 12 `storefrontInnerFaces`
  draws the walls' inside faces 3 cm in (outside any room's own lining), cut at the glass, merged
  with the city's walls.
- **City-drawn shop rooms** (`view.mjs shopFrame`) were a box up to 22 m wide centred on the
  front's middle, standing out of a narrow or corner building over the pavement.
  `store-room.mjs fitRoomRect` lays the widest rectangle that stands wholly inside the footprint
  and keeps the door; the frame moves to its middle. The box's walls are drawn from both sides.
- **Blank white restaurant walls.** Every shell-less interior (all engine restaurants and shops)
  stands in a lining of its outside walls (module 26 `outsideWallLining`, because the city's
  facade is one-sided). The lining was solid plaster behind the storefront glass, so the room
  was hidden from the street and the windows were white from inside. It is now cut at each
  designed-front window (`liningGlass`), with reveals back to the facade, and painted the
  layout's own first wall colour.

## Garages and doors fit their openings

`garagePanel` (module 09) draws a garage door no wider than 0.9 of its wall and slides it to stay
whole on the wall; the windows (`homeWindowLayout`, the shells' reservations) and the doors moved
off garages used the kerb cut's raw width and place. `fitGaragesToWalls` (module 13) now fits every
garage to its wall once, after the kerb cuts and photographs are merged, so all of them use the
same numbers (`tests/test_garage_fit.py`). The envelope exporter applies the same rule.

A kerb-cut garage's door was the cut's own width less 15 cm each side (a 3.5 m cut, a 3.2 m door;
a 5 m apron, a 4.7 m door): wider than garage doors are made. `garageDoorWidth` sizes it as doors
are made within the room the cut gives: a single door 2.44-2.74 m (8-9 ft), a double 4.88 m
(16 ft). A photographed garage keeps its measured width and height. With a narrower door the front
door's room goes to one side of it, not in two slivers either side. (On main, the panel's own
narrowing and sliding moved none of 1,540 Marina garages: the orchestrator's facts, so the misfit
seen was the door's size, not its place.)

## Exteriors read by Opus

- Readings under `MIN_READING_CONFIDENCE = 0.40` (span-weighted) are dropped back to the inferred
  exterior: 76, CVS Pharmacy, Lilikoi, Phil's Electric, Sabrosa.
- The background material counts windows at 15% of their area (`WINDOW_WEIGHT`); a building read
  as nearly all glass is glass.
- Neighbours are told apart (module 12 `distinctTint`): a palette colour is the first of its
  palette at least ΔE 10 from every touching building's; a read colour keeps its hue and moves its
  lightness at most 0.08 when it would match the house next door.
- Paint and property lines (`scripts/audit_exterior_paint.py`, 252 Marina designed fronts): 0
  tenants' paint past a footprint edge, 0 tenant splits through an opening; 39 touching tenants
  in one building painted the same.

## Interiors rerun against today's exteriors

`scripts/run_interior_engine.py` and `scripts/run_shop_interiors.py` take `--prefix interiors/v2`:
the rerun is written under `interiors/v2/{houses,shops}/…` and `interiors/v2/overlay/`, never over
the live keys. Its tiles list `retired`: buildings the rerun tried and did not accept. The page
(module 23 `requestStoreInteriors`) reads v2 first; a building v2 has or retired is not taken
from v1. Restaurants take today's storefront door (38 of 52 Marina restaurants' entrances were
more than 1 m from it) and windows; houses are laid round their garage openings
(`--include-garages`).

## Pictures

`build/checks/`: courthouse before/after (`docs/city/courthouse-sheet.html`, `?court=` draws
another copy of the module).
