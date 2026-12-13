# 124 · The driving view, buses and cabs in the traffic, the first view, wall surfaces, real shelves

2026-12-13. The owner's list:

> when city first loads shows a grey geometric shot which should not be user visible and on that
> same house there are white lines seemingly as a door draw point but slightly misaligned to it ...
> also seen at store windows. Add a dedicated view mode for when in a car ... think like the gta
> car camera view ... make sure buses are included as part of traffic; currently they are literally
> driving through other cars as well as taxis ... [a cab you ride:] kind of transparent, display
> Ghost mode ... from the planning document 122 ... add surface and top level priority
> improvements without significantly increasing draw calls triangles or memory ... import a few
> new store shelf renders ... replace the colored rectangles on them with actual imported objects.

## 1. The first view

Two things, both found by a picture taken the moment the page said it was loaded:

- **The camera.** The city opened on the map's steep look-down, from over the roofs behind you,
  onto the grey insides of the building at your back; it came down to the street view only once
  you first moved (`plainViewStep` eased the look-down "while you move"). The first view is now
  the walking view itself (`MAGIC.plainKey`, module 32), and getting in or out of a car the
  look-down comes to the new view's own over 1.6 s without waiting for you to move.
- **Plain forms behind the cover.** City mode's cover was 82 % opaque, the area's plain forms
  showing through; it is opaque. And a near house is rebuilt as its detailed shell only out of
  sight (`unseenForSwap`), so the houses in the first view stayed plain forms until you turned
  away. While the loading screen is up nothing is looked at: the rule is lifted
  (`kerbsideSwapRule(false)`), the near shells are waited for (`kerbsideHomeShells().pending`, 20 s
  at most: `FIRST_VIEW_MAX_MS`, module 28), and the rule goes back on as the screen lifts.

## 2. White outlines at doors and shop windows

Found by listing every small mesh at a doorway that showed it, then by picture before and after:

- **The recess walls' edges (the outline in the pictures).** An entrance recess has two return
  walls and a soffit (`recessRevealWalls`, module 24), 4 cm slabs laid outside the recess, wider
  than the doorway cut in the facade. They began exactly in the facade's plane, so their front
  edges fought the wall for its pixels and showed through it: two pale uprights and a head, wider
  than the door and a little off it. They begin 1.5 cm behind the face now
  (`RECESS_WALL_INSET_M`). Pictured at the same house before and after: gone.
- **Behind a designed shop front** the same pale returns stood behind the glass at the door
  system's own point, off the front's own door. They are not drawn there (`_hasDesignedFront`).
- **A gate across a recess** was as wide as the recess, not the doorway: its frame lay on the wall
  round the door. It stands in the opening now, under the door's head; its bars are 12 mm (9 mm was
  under a pixel from the pavement, leaving only a frame).
- **Flat photograph panels over a composed front.** `photoOpeningParts` (module 10) leaves out a
  photographed opening inside the composed band when the composer has an opening of its own there
  (the one made from that record, or one within 15 cm of touching it along the wall). A stretch
  the composer left as wall keeps the photograph's window. Not seen in a picture either way.

## 3. The driving view

`PLAIN_VIEW.drive` (module 32), chosen by `plainViewMode()` when your own car is active: 9.4 m
behind the aim, looking down 0.17 rad (the walking view is 0.27, the riding view 0.5), the aim 2 m
over the car and 1.6 m ahead of it plus 0.12 m for each m/s. The car sits low in the frame and the
road runs up the middle. Buses, cabs and bicycles keep the riding view. Turned by hand it is yours
for `hold_ms` (1.4 s), then comes round behind the car the quicker the faster you go
(`plainViewRound`, `followYaw`): the rule every view has. The wheel zooms it (`PLAIN_ZOOM.drive`).

## 4. Buses and cabs in the traffic

A route bus is placed by its timetable and a hailed cab by a distance along its route; neither
looked at anything. `docs/city/service-traffic.mjs` (pure, `tests/city_service_traffic.test.mjs`):

- `wayAhead`: the nearest thing in its lane ahead (the cars as last drawn, your car, the other
  buses, the cab; parked cars left out), and the stop line of a red or amber light against it.
- `paceFor`: stood 2.6 m short, closing at a 1.4 s headway.
- A bus cannot be slowed, only run late: `lagFor` adds to its `busLag`, which it makes up at a
  quarter again its speed once the road is clear (the rule it already had for waiting at a stop).
- `letOn`: stood 30 s for the same thing (never a light), it is let on for 7 s. Two facing each
  other in one lane would stand for ever.
- Buses and the cab on its way are `fixed` bodies in the last pass (`solid.mjs`): no car's body is
  left in one.

**Ghost mode.** The cab you are riding goes through the traffic as before. It is drawn in its
own see-through materials (`fleetOf(..., ghost)`: one cab's worth, made the first time you ride),
a note says so when you get in, and the status line shows "Ghost mode" for the ride.

## 5. Wall surfaces (docs/122 phase 2, in part)

In the relief program, as numbers on a uniform (`kbWrG`, `WALL_RELIEF.grainOn`): no program, no
picture, no geometry added.

- **Slow breakup** (2.2): value noise in the wall's own metres, cells of 3 m and 0.8 m, 3 % either
  way about the measured colour, on every wall the relief is on (to 140 m at High). Half that on
  brick and stone, whose pieces already differ.
- **Wood grain** (2.1): worked out in the shader (two stretched octaves, about 4 mm and 12 mm
  across the board), not the shared picture the plan had: it costs no texture memory. Full on
  shingle, 0.6 on board and batten, 0.35 on painted lap, half of each on a scanned wall; along the
  boards, or up the wall where they stand. Gone by 20 m and where a pixel is wider than the grain.

Not done from that phase: board edges and roughness that follows the surface (the walls are lit
as matt surfaces, `PLAIN_LIGHT`: a roughness term would not show). Phase 0's three-run baseline,
phase 1 (trim, house numbers), and everything in section 3 (objects) were not done. The contact
shade stays at 0 as the plan says, until its pictures are seen.

## 6. Shop shelves and stock

- Three CC0 shelf models (Poly Haven; `docs/city/models/store/`, `models.json`, docs/83): a metal
  aisle rack (752 triangles, 41.5 KB), a steel wall unit (620, 28.2 KB), a wooden bookcase (700,
  54.8 KB). One material and one 512 px picture each, meshopt. Drawn one instanced mesh a model a
  room by `docs/city/shelf-kit.mjs`; a room entered before they load keeps the box shelving.
- Every trade's shelving carries shelf slots, filled by `stockRoom` with the products that trade
  sells and that have a model (`shelf-stock.mjs`): at most 8 products, 160 pieces a room, 4 of one
  on a board (`STORE_STOCK`). The coloured boxes are gone where there is real stock.
- By `tools/dev/store_room_budget.mjs`, an 8 x 12 m room: a pharmacy 19 draws before and after,
  7,188 triangles before, 39,164 after; a hardware store 52 draws to 21, 93,245 triangles to
  26,516. Up to nine shop rooms are drawn at once, so pharmacies cost more triangles than before.
- Left: supermarket gondolas (`grocery-room.mjs`); shops with nothing modelled to sell (bank,
  shoes, optician, jewellery, bicycles) keep coloured boxes, on the new shelves; no bookcase in
  clothing or florist.

## For later (the owner: "do not do in this pass but note")

- No small hallways inside open stores.
- Checkout more obvious and natural.
- Shelving built in to the wall in some stores.
- Clothing stores showing different clothes you can change into on the spot, then buy.

## What was and was not checked

- First view: pictured at load before (over the roofs, steep) and after (the walking view).
- Doorway outline: pictured before and after at one house on Lombard.
- Buses, the clock held at 17:30, 170 s near Chestnut and Fillmore: 12 buses seen; held 472
  samples for a red light, 7 for amber, 232 for the car ahead; the most a bus ran late 48 s. Of
  3,095 bus samples 14 still had a car's body in the bus (6 cars; the worst 2.2 m, 360 m from the
  walker, where the cars are not the drawn ones). There is no count from before: they looked at
  nothing.
- The driving view's framing was pictured with the walker standing in for the car (a fresh
  headless device has no money to buy one). Not seen with a real car, nor at speed.
- Not seen at all: the ghost cab (no cab was ridden), the wall grain and breakup close to, the
  new shelves from inside a shop. The page drew without exceptions in every run.
- Heap after a collection in the last run 2,361 MB (2,140 to 2,966 MB across this pass's runs and
  the last pass's); programs 954 to 988 (859 to 963 before this pass's first change).
