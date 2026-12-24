# 138. Room kit interiors: a few fine rooms of each kind, fitted and varied in every house

> **Status, 2026-12-23:** PARTLY BUILT. Built: seeded kit sizes for each room (`room_kits.py`), room trim (docs/154), and sixteen arrangements in place of the 44 templates, in every city home (docs/166). Open: the new stair kinds.

The owner asked for a new interior system built from a few prebuilt rooms. For every kind of room
a house has, build about four high-detail versions. Give each version slots for different
coloured and textured furniture, new paintings, and some room for its pieces to move: each piece
in a box it can move about in, as long as the room still works. Every house is then a combination
of these rooms, joined by the hallway and open-space logic. Each room should be planned to fit a
shape between a square and a long rectangle, and the rooms can move pieces or swap in bigger or
smaller ones to fit it. Stairs must fit in the same way, as a long narrow strip or as a square if
they wind. Some rooms, kitchens most of all, also act as the way through the house, so they need
more open floor. Ceilings and trim should be tans and not-quite-whites, and each room keeps its
own wall colour.

This is a plan only. Nothing in the engine or the renderer has changed yet.

## 1. Summary and goals

Today the engine furnishes every room from scratch. `RoomFurnisher.furnish()`
(`src/smc/interiors/inference/furnish.py`) walks along the walls and tries a short list of sizes
for each role. For each piece `Catalog.choose()` (`catalog.py`) scores every asset of that role on
style, how far its shape is from the slot (`distortion`) and price tier, then draws among the six
best (`SPREAD = 6`). The results are correct, every one passes `validate.py` and the reach audit,
but they look alike: one bed against the longest free wall, one sofa, one dresser wherever it
fits. Nothing is arranged the way a person would arrange it.

The new system turns that around:

- **A room kit.** About 44 hand-designed room templates: 4 for each of the 11 residential kinds
  (section 2). Each one is laid out once, carefully, the way the owner's Spawn world lays out its
  fitted rooms.
- **Fitting, not generating.** Each room in a house picks a template whose size and side-ratio
  range covers it. The fitter then moves each piece within its box, swaps pieces between size
  classes S, M and L, and mirrors or turns the template until the room passes the audit.
- **Uniqueness from combination.** A house is about 9 templated rooms × 4 templates × 2 mirrors,
  plus house and room material slots, paintings, rugs and small things. Two houses come out the
  same far less often than with today's per-piece draw, and each room is better made (section 7).
- **The same rooms behind the windows.** With only 44 templates there are few enough to bake into
  the far "rooms behind windows" view, so what you see from the street is what you find inside.

Goals, in order: (1) every room reads as deliberately arranged; (2) every house still passes the
existing checks (`validate.py`, `residential_validate.py`, `reach-audit.mjs`); (3) the same house
seed always gives the same house; (4) no more memory near the walker than today.

## 2. The room kinds and their templates

The kinds come from `partition.py` (living, kitchen, dining, toilet, full_bathroom, utility,
office, primary_bedroom, bedroom), `engine.py` (hallway, stair, closet from `closet_split`) and
`efficiency.py` (half baths, the hall laundry niche). The residential composer
(`residential.py`) also adds garage, communal_lobby, shared_lounge and shared_workshop. The
business kinds (professional_kitchen, sales_floor, stockroom and bar in `dressing.py`
`BUSINESS_ROOMS`) belong to the restaurant and shop engines and are out of scope here.
Garages keep `garages.py:furnish_garage`.

The "seen" column was measured from the 16 stored sample houses (`docs/inferred-interiors/osm-*.json`
and `stress-*.json`), using each room's minimum rotated rectangle:

| Kind | n | Area m² p10 / med / p90 | Ratio med / p90 | Template range: area, ratio, short side |
|---|---|---|---|---|
| living | 32 | 17.7 / 21.9 / 38.2 | 1.81 / 3.23 | 11–45 m², 1:1–1:2.6, ≥3.0 m |
| kitchen | 16 | 9.5 / 15.5 / 25.3 | 1.87 / 5.60 | 5–28 m², 1:1–1:4.0 (galley), ≥1.8 m |
| dining | 16 | 8.2 / 13.6 / 24.4 | 1.74 / 5.60 | 7–26 m², 1:1–1:2.4, ≥2.6 m |
| primary_bedroom | 16 | 12.6 / 24.7 / 72.0 | 1.42 / 3.82 | 11–30 m², 1:1–1:2.2, ≥3.0 m |
| bedroom | 42 | 12.3 / 17.9 / 69.9 | 1.49 / 2.54 | 7.5–22 m², 1:1–1:2.2, ≥2.4 m |
| full_bathroom | 23 | 6.5 / 6.5 / 7.0 | 1.13 / 1.22 | 3.5–8.5 m² (validator max), 1:1–1:2.0, ≥1.5 m |
| toilet | 12 | 3.8 / 3.8 / 4.0 | 1.17 / 1.17 | 1.4–5.5 m² (validator max), 1:1–1:2.2, ≥0.9 m |
| utility | 17 | 2.0 / 9.4 / 33.5 | 1.61 / 2.72 | 2–12 m², 1:1–1:3.0, ≥1.0 m |
| closet | 33 | 3.0 / 4.1 / 6.7 | 3.34 / 5.55 | 1.5–5 m² (as `closet_split`), 1:1.2–1:6, 0.6–0.95 m deep (reach-in) |
| office | 5 | 9.0 / 12.6 / 17.8 | 2.03 / 3.12 | 6–18 m², 1:1–1:2.4, ≥2.0 m |
| hallway | 33 | (circulation) | – | hall kit only, no template |
| stair | 27 | 6.7 / 8.0 / 8.6 | 1.58 / 1.71 | stair kits, section 6 |

Rooms bigger than a template's range (the 70 m² bedrooms in the stress houses) are split into
**zones**. The largest rectangle that fits a template is furnished as that template, and the rest
becomes a second zone with a smaller template (a reading nook, a desk corner or a seating pair).
Rooms longer than a template's ratio (living rooms at 1:3.2, kitchens at 1:5.6) are either
connectors (section 5), which get the long templates, or are penalised in the partition cost so
they become rarer (section 9).

Common clearances, kept by every template: a front reach of 0.6 m before storage, 0.75 m before
seats and 0.9 m before beds' feet and counters (1.0–1.2 m in kitchens); walkways of 0.9 m; door
swing zones (`opening()` clearance, 0.72 m buffer) always kept free; tall pieces never across a
window (`RoomFurnisher.window_zones`).

### The 44 templates

**Living** (pieces: sofa, armchair, coffee table, TV stand, rug, floor lamp, side table, bookshelf, plants, art)

- **LV-A Facing pair.** Sofa centred on a long solid wall, TV stand centred opposite at 2.2–3.2 m,
  coffee table and rug between, armchair at 30° by one end. For ratios 1:1–1:1.8.
- **LV-B Corner L.** A corner sofa (or a sofa and a chaise) into the corner furthest from the door,
  TV on the short wall, floor lamp in the inside corner. For squares to 1:1.5, ≥3.2 m short side.
- **LV-C Conversation.** Two sofas, or a sofa and two armchairs, facing each other across the coffee
  table, square to the window wall. Bookcase wall behind one end, no TV, or a TV on a side wall. For
  1:1.2–1:2.0, ≥3.4 m short side.
- **LV-D Long room, two zones.** Seating group (as LV-A) at one end, a reading chair or piano, or a
  desk, at the other, with the circulation lane down one long side. For 1:1.8–1:2.6. This is the
  default for connector living rooms.
- (A fifth, **LV-E Bay**, for front rooms with a bay window: a sofa or window seat in the bay,
  facing in. San Francisco has many of them; open question 5.)

**Kitchen** (pieces: base run with sink, cooker, fridge; wall cabinets; tall pantry; island; stools)

- **KT-A Single wall.** One run along the longest solid wall in the order fridge, counter, sink,
  counter, cooker, with 1.1 m clear in front. Fits 1.8 m wide strips up to 1:4.0. This is the
  connector galley.
- **KT-B Two-wall galley.** Parallel runs with 1.1–1.3 m between them; sink on one, cooker on the
  other. 2.4–3.0 m wide.
- **KT-C L-shape with table.** The run turns a corner, and a small table (S dining set) or a
  breakfast bar sits in the open corner. 1:1–1:1.6.
- **KT-D U or L plus island.** An island 0.9–1.2 × 0.6–1.0 m with 1.0 m on each working side. Needs a
  short side of 3.2 m or more and ≥ 12 m².
- Work triangle for every kitchen: sink to cooker to fridge 4.0–7.9 m in total, each leg 1.2–2.7 m.
  Counter beside the cooker 0.3 m on one side and 0.4 m on the other, 0.6 m beside the sink, 0.4 m on
  the fridge's handle side.

**Dining** (table, chairs, sideboard, rug, pendant, plant, art)

- **DN-A Centred rectangle.** A 4–6 seat table on the room's long axis, sideboard on a long wall.
- **DN-B Round.** A round 0.9–1.2 m table centred, 4 chairs, corner cabinet or plant. For 1:1–1:1.3.
- **DN-C Banquette.** A bench against a long wall, table, chairs on the open side. For narrow rooms
  (2.6–3.0 m).
- **DN-D Long table.** A 6–8 seat extending table, buffet on the short end. For 1:1.6–1:2.4.
- 0.9 m from the table's edge to a wall where chairs are, 1.1 m where the walkway passes behind
  seats. `layout-rules.mjs` `MIN_PASS_M = 0.75` stays as the floor of that.

**Primary bedroom** (bed, nightstands, dresser, wardrobe, bench, armchair, rug, mirror, lamps, art)

- **PB-A Centred.** Bed centred on a long wall, a nightstand each side, dresser opposite at ≥ 0.9 m
  from the bed's foot.
- **PB-B Facing the window.** Bed on the short wall opposite the window, wardrobe on a long wall,
  armchair in the window corner.
- **PB-C Bench and vanity.** Bench at the foot of the bed, vanity or desk under the window.
- **PB-D Suite.** Bed plus a sitting nook (armchair, side table, floor lamp). Needs ≥ 18 m².
- 0.6 m beside each side of a double bed and 0.9 m past its foot.

**Bedroom** (secondary)

- **BR-A Plain.** Bed centred on a long wall, one nightstand, dresser.
- **BR-B Corner bed.** Bed against two walls, with a desk and chair under the window: a child's or
  teen's room (the `family` household trait in `dressing.py`).
- **BR-C Twins.** Two single beds with one nightstand between them. Needs a wall of ≥ 2.9 m.
- **BR-D Guest and study.** A bed or sofa bed, desk, bookshelf.

**Full bathroom** (toilet, basin or vanity, bath or shower, towel rail, mirror, bath mat)

- **FB-A In line.** Bath across the short end, toilet and basin on one long wall. 1:1.3–1:2.0, ≥ 1.7 m wide.
- **FB-B Bath at the back.** Bath across the back wall, toilet on one side, basin on the other. Squarish.
- **FB-C Shower.** A 0.9 × 0.9 or 1.2 × 0.9 m shower, toilet, vanity. 3.5–5 m².
- **FB-D Double.** Double vanity, separate shower and bath. ≥ 7 m².
- Toilet centre ≥ 0.38 m from a side wall, ≥ 0.6 m clear in front; basin front 0.7 m.

**Toilet / powder room**

- **WC-A In line.** Toilet on the back wall, basin beside it.
- **WC-B Opposite.** Toilet on one long wall, basin on the other. ≥ 1.5 m wide.
- **WC-C Corner basin.** For about 1.2 × 1.4 m.
- **WC-D Under the stair.** Only where the stair leaves ≥ 2.0 m of headroom over the toilet's 0.6 m
  front zone and ≥ 1.5 m over the toilet itself (section 6).

**Utility / laundry**

- **UT-A Side by side.** Washer and dryer with a counter over them.
- **UT-B Stacked.** Washer and dryer stacked, with a tall cupboard. For 1.0–1.4 m wide (the
  `laundry_stack` niche).
- **UT-C Laundry room.** Washer, dryer, utility sink, drying rack.
- **UT-D Mudroom.** Bench, coat hooks, shoe rack, washer. A connector by the back or garage door.

**Closet**

- **CL-A Reach-in rail.** A single rail at 0.6 m depth (the engine's 0.95 m bays).
- **CL-B Rail and shelves.** A rail plus a shelf tower.
- **CL-C Walk-in, one side.** ≥ 1.5 m wide.
- **CL-D Walk-in, both sides.** ≥ 2.1 m wide (0.6 + 0.9 aisle + 0.6).

**Office**

- **OF-A To the wall.** Desk facing a wall, bookshelf behind.
- **OF-B Into the room.** Desk facing into the room, back to a wall, window to one side.
- **OF-C L-desk.** An L-desk in a corner, filing cabinet.
- **OF-D Library.** Desk, reading chair and a bookshelf wall.

**Hallway kit** (no template). A runner rug; a console 0.3 m deep only where the hall is ≥ 1.4 m
wide; coat hooks within 1.5 m of the entrance; art on long blank walls. All of it stays out of the
0.9 m lane.

## 3. The template format

Templates are JSON files in `src/smc/interiors/inference/data/templates/<kind>/<id>.json`. All
coordinates are room-relative. `u` runs along an anchor wall from its left end, as seen from inside
the room, and `v` runs off it into the room, both in metres. A piece can also be anchored to the
room's centre (`"anchor": "centre"`) or to another piece (`"anchor": "piece:bed"`).

```json
{
  "id": "PB-A", "version": 1, "kind": "primary_bedroom", "style": ["contemporary", "traditional"],
  "nominal": { "size_m": [4.2, 3.6], "ratio": 1.17 },
  "fits":    { "area_m2": [11, 26], "ratio": [1.0, 1.9], "short_side_m": 3.0 },
  "walls": {
    "bed_wall":    { "pick": "long", "solid_m": 3.0, "not": ["door", "window"] },
    "facing_wall": { "pick": "opposite:bed_wall" }
  },
  "pieces": [
    { "key": "bed", "role": "bed", "required": true,
      "sizes": ["L", "M"], "anchor": "bed_wall",
      "box": { "u": ["centre", -0.30, 0.30], "v": [0.00, 0.05], "turn": [0] },
      "front_m": 0.9, "sides_m": 0.6 },
    { "key": "ns_left", "role": "nightstand", "sizes": ["M", "S"],
      "anchor": "piece:bed", "box": { "side": "left", "gap": [0.02, 0.15] }, "front_m": 0.45,
      "pair": "ns_right", "drop_order": 3 },
    { "key": "ns_right", "role": "nightstand", "sizes": ["M", "S"],
      "anchor": "piece:bed", "box": { "side": "right", "gap": [0.02, 0.15] }, "front_m": 0.45,
      "drop_order": 2 },
    { "key": "dresser", "role": "dresser", "sizes": ["L", "M", "S"], "anchor": "facing_wall",
      "box": { "u": ["centre", -0.8, 0.8], "v": [0.0, 0.05] }, "front_m": 0.9, "drop_order": 4,
      "fallback_anchor": "any_solid" },
    { "key": "rug", "role": "rug", "anchor": "piece:bed", "under": true, "size_from": "bed" }
  ],
  "slots": {
    "fabric": "house.fabric | room.fabric",
    "wood": "house.wood", "metal": "house.metal",
    "art": [ { "wall": "bed_wall", "over": "bed", "base_m": 1.35, "w_m": [0.7, 1.2] } ],
    "small": { "nightstand": ["table_lamp", "book", "plant_small"], "dresser": ["mirror", "box", "vase"] }
  },
  "lane": null,
  "fallbacks": ["swap_smaller", "mirror", "turn90", "drop_optional", "next_template"]
}
```

What each part means:

- **`fits`** is the template's validity range. The owner's Spawn world does the same thing:
  `flatplan.js` and `gardenplan.js` refuse a plan whose dimensions are outside fixed bounds (a
  garden-house hall must be 0.94–1.17 m wide, a bedroom 4.75–5.14 m deep). The fitter never tries a
  template outside its `fits`.
- **`walls`** name the anchor walls by rules (`long`, `short`, `door`, `window`, `opposite:`,
  `any_solid`, `bay`) that are resolved on the real room. `solid_m` is the uninterrupted length the
  anchor wall must have once doors and windows are taken out.
- **`box`** is the movement envelope: how far the piece may slide along its wall (`u`), stand off it
  (`v`, mostly 0–0.05 m, since furniture belongs against walls), and turn (`turn`, in quarter turns).
  Pieces anchored to another piece move with it.
- **`sizes`** lists the size classes in order of preference. The fitter steps down the list before it
  moves on to any fallback.
- **`front_m` / `sides_m`** are the clearances the piece needs, and they are reserved as polygons,
  as `RoomFurnisher.wall()` already does with `reserved_clearance` and `side_clearance`.
- **`drop_order`** is the order in which optional pieces go when the room is tight. The lowest goes
  first.
- **`lane`** is set on connector templates (section 5).
- **`fallbacks`** is the order of retreats if a piece's box cannot be met: a smaller size class, then
  the mirrored template, then a quarter turn (square rooms only), then dropping optional pieces, then
  the next template. If every template fails, the room gets today's `RoomFurnisher` as it is now, and
  the miss is logged.

## 4. The fitting algorithm

This runs per room, after partition, openings, `reclaim_hallway`, `trim_blind_ends` and
`connect()` have finished, so doors and windows are final. It is deterministic: every random
choice is drawn from `seed_for(house_id + room_id + kind)` (`model.py`).

1. **Frame the room.** Take its minimum rotated rectangle, giving long side L, short side W,
   ratio L/W, area and rectangularity (area over rectangle area). If rectangularity is below 0.85
   (an L-shaped room, or a notch for a stair), the largest inscribed rectangle is the **field** and
   the rest is **spill**, which only takes optional pieces.
2. **Read the walls.** Split the boundary into wall runs and mark the door runs (from the
   openings), the window runs (from `envelope.windows`) and the solid runs. Mark the door swing
   zones and, for connectors, the lane (section 5).
3. **Candidates.** Keep the templates of this kind whose `fits` contains the field (area, ratio and
   short side) and whose named walls can all be found. Sort them by closeness to the nominal size,
   then shuffle them within a 0.15 score band using the room's seed. This gives variety without poor
   fits, the same rule as `SPREAD_SCORE`.
4. **Orientations.** For each candidate try the plain template and its mirror, and for rooms under
   1:1.15 the two quarter-turned versions too: 2 or 4 ways. The first way is drawn by the seed.
5. **Place the required pieces**, in template order. For each one:
   - try its size classes in order;
   - within its box, sample positions every 0.05 m outward from the preferred point (the box's
     centre or named end);
   - accept the first position that passes the current `RoomFurnisher.fits()` test: inside the room
     inset by 0.065 m, out of door zones, 0.055 m padding against other pieces and reservations, not
     across a window if tall, and reachable;
   - if nothing passes, take the next fallback.
6. **Place the optional pieces** the same way. A piece that fails is dropped, never squeezed in.
7. **Fill the gaps.** A solid wall run left with ≥ 0.6 m free may take one filler (plant, side
   table, small bookshelf), chosen by the seed and only if the open-floor share stays above the
   limit. Pieces are never stretched more than ±8% to fill a gap, which keeps
   `Catalog.choose()` distortion small.
8. **Dress.** `Dresser` adds the small things, but only into the template's `slots.small` and
   `slots.art`.
9. **Audit.** Run the reach rules on the room with its doors: every door reached from every other
   door, every faced piece's front reached (0.32 m body radius plus 0.23 m forearm, as
   `reach-audit.mjs` `REACH`), at least 54% of the floor open (`crowdedBelow`), and the lane clear.
   If it fails, try the next orientation and then the next candidate.
10. **Record** the template id, mirror, turn, size classes and slot picks in the room (section 9).

The search is small: at most about 4 templates × 4 ways × 3 sizes for each required piece, with
the 0.05 m sampling inside the boxes. Today the engine calls the furnisher many times per house
inside `wet_fits` and `rightsize_wet_rooms`, and those calls switch to the template fitter
unchanged.

## 5. Connector rooms

In today's engine the public rooms (`PUBLIC = living, kitchen, dining, hallway`) of one home share
`full_access` openings and no walls (`residential._walls` skips them). `reclaim_hallway` and
`trim_blind_ends` give corridor ends back to the rooms. So the kitchen or the living room is often
the way from the entrance to the stair or the hall. Furnishing does not know this. A walk to the
stair may cross a kitchen where only the 0.32 m audit corridor happens to be left.

**Which rooms are connectors.** Build the room graph from the openings. A room is a connector for a
pair of its portals (its doors and its openings to other rooms) when the shortest route between
two destinations passes through it, and the hallway offers no other way within 1.5 times that
route's length. The destinations are the entrance, the stair's foot and top, the hall, the garage
door and every private room's door. Each such pair gives the room one **lane**.

**The lane.** A path from one portal's middle to the other's, drawn as one straight leg or as two
legs with one turn, kept 0.9 m wide (1.1 m in kitchens, and 1.0 m in living and dining rooms with
seats beside it). No piece's box, clearance or swing may enter it. A rug may lie under it. Lanes
are stored on the room, so the renderer and the NPC walkers can use them.

**Kitchens as hallways.** The work aisle and the lane must not be the same strip unless that strip
is ≥ 1.2 m wide (one person can then pass a cook). So a connector kitchen needs
0.62 m (counter) + 1.1 m (work aisle) + 0.9 m (lane) ≈ 2.6 m of width for a single-wall galley
(KT-A), or 0.62 + 1.2 = 1.82 m when the aisle doubles as the lane. The work triangle must not be
cut by the lane: the lane may pass the fridge end of a run, never between the sink and the cooker.
KT-D islands are allowed in a connector only with 1.0 m on the working side and the lane on the far
side.

**Open-plan templates.** When living, kitchen and dining share open boundaries ≥ 2.4 m long, they
are fitted as one **public suite**. Its templates are **OP-A** (kitchen run along the back, dining
in the middle, seating at the front, lane down one side), **OP-B** (kitchen with an island facing
the dining table, living beyond) and **OP-C** (through room, the lane straight down the middle
between a seating side and a dining side). Each zone is still fitted from its own kind's templates,
but the suite template sets which zone gets which wall and where the lane runs.

**Hallway logic.** `reclaim_hallway` may give corridor area to a connector only if the connector's
lane still fits afterwards. Otherwise the corridor stays. This replaces the plain blind-end test
for connectors. The `validate.py` warning at 32% circulation stays as it is.

## 6. Stairs

Today the partition reserves one kind of stair: a U with a half landing. Its box is 2.24 m wide
(two 1.04 m flights) and `ceil(risers/2) × 0.27 + 1.12` m long, beside the hall strip, at one of
the fractions 0.5, 0.3, 0.7, 0.2 and 0.8 along it (`partition.py`). `engine.stairs()` draws it.
`validate.py` holds risers ≤ 0.18 m, treads ≥ 0.25 m and width ≥ 0.9 m. In the samples, every
stair is 1.04 m wide with 0.27 m treads and 0.171–0.178 m risers, and its footprint is 6.7–8.6 m²
at a ratio of 1.34–1.71. The plan adds three more kinds, so stairs can take the shapes rooms take.

For storeys of 2.7, 2.85 and 3.0 m, the riser count is n = ceil(H / 0.18) = 15, 16 and 17
(0.180, 0.178 and 0.176 m). Treads are 0.27 m (0.25 m minimum) and the flight width is 1.0 m
(0.9 m minimum):

| Stair | Treads | Slot at H = 2.7 / 2.85 / 3.0 (m) | Ratio | Where it fits |
|---|---|---|---|---|
| **Straight run** | n−1 | 1.0 × 3.78 / 4.05 / 4.32 | 1:3.8–1:4.3 | long narrow strip beside a hall or along a party wall |
| **L, quarter landing** (10 + 4 at 2.85) | n−2 | 2.08 × 3.70 | 1:1.8 | a rectangle like a small room |
| **L, equal legs** (7 + 7) | n−2 | 2.89 × 2.89, with a 1.9 × 1.9 inside corner left over | 1:1 | square, with a closet or WC tucked inside |
| **U, half landing** (today's) | n−2 | 2.24 × 3.28 / 3.28 / 3.55 (engine's formula) | 1:1.5–1:1.6 | as now |
| **Winder L** (3 winders for the landing) | n−1 | 2.0 × 3.2, or 2.4 × 2.4 | 1:1–1:1.6 | compact houses |
| **Spiral** | 12–14 per turn | D 1.6 (tight), 1.8 (standard), 2.2 (easy); square slot D + 0.1 | 1:1 | square corner; second stair or compact house only |

Rules for every kind:

- **Head height.** ≥ 2.0 m clear, measured straight up from the line of the nosings. The slab
  opening must run at least `going × (2.0 + t) / H` along the flight, where t is the floor depth.
  With t = 0.25 m and H = 2.85 m that is 79% of the going. The engine already opens the whole well,
  which stays the default. A spiral's rise per full turn must be ≥ 2.05 m, so it needs ≥ 12 treads
  per turn at 0.178 m.
- **Landings.** Top and bottom landings ≥ the flight width and ≥ 0.9 m deep
  (`layout-rules.mjs STAIR_LANDING_M`), with no door swing into them and no piece's box in them.
  Half and quarter landings are at least as deep as the flight is wide (the engine uses 1.12 m).
  Winders give ≥ 0.25 m of tread on the walking line, 0.30 m in from the narrow end, and never less
  than 0.15 m anywhere.
- **Spiral.** Clear width ≥ 0.66 m (D 1.6) and treads ≥ 0.19 m at the walking line. It needs a
  validator exception for risers up to 0.19 m (open question 3). It never carries the only way to
  the bedrooms in a house of 3 or more bedrooms.
- **Where the foot and top land.** A U, an L with equal legs and a spiral arrive on the same side
  they leave from, so one hall line serves every floor (today's `access ≥ 2.20 m` rule). A straight
  run arrives at its far end, and an L at its side, so the upper hall must touch that end. The slot
  test therefore checks the foot against the lower hall and the top against the upper hall
  separately.

**Reserving the slot before the rooms.** In `_partition_candidates`, before the wings are
subdivided, the stair kinds are tried in this order: U (today's), L quarter, straight, winder, and
spiral last. Each one is placed at the same hall fractions, in both orientations, and must lie in
the area common to every floor (`common.covers(candidate.buffer(0.03))`) with its foot and top on
the hall. The partition cost then adds the stair's area over the floor's area, so a narrow house
that has room for a 4 m² straight run prefers it to a 7.4 m² U. The stair's kind, slot and
handedness are recorded so the renderer draws the right flight.

**Under the stair.** The space under a straight or L flight is offered to the next room as spill:
a cupboard where the clear height is ≥ 1.0 m, or a WC-D toilet where the stair leaves ≥ 2.0 m over
the 0.6 m front zone. With H = 2.85 m that is past 77% of the going.

## 7. The variation system

**House palette.** `style.py` has 4 palettes with 4 wall colours each. This grows to 8 palettes
with 6 wall colours each (the 4 of today plus, for example, "Fog and eucalyptus", "Brick and
cream", "Mission adobe" and "Painted lady"). Each room keeps its own wall colour, as now: `room_materials` indexes
by kind, and `_walls` already paints each side of a shared wall in its own room's colour. No two
rooms that share an opening may have the same wall colour.

**Ceilings and trim: tans and not-quite-whites.** No surface is pure white. Each house draws a
ceiling shade and a trim shade (two different ones) from twelve, and each room's ceiling may step
one shade warmer or cooler than the house's, so neighbouring rooms differ:

| Name | Hex | Name | Hex |
|---|---|---|---|
| Linen | `#EFE8DA` | Chalk | `#F3F0E8` |
| Oat | `#E6DBC6` | Alabaster | `#F0ECE2` |
| Parchment | `#F2EBDD` | Ecru | `#E9DFCB` |
| Bone | `#ECE4D4` | Wheat | `#E3D1AE` |
| Sandstone | `#D9C7A8` | Putty | `#D4C8B4` |
| Biscuit | `#DCC9AA` | Mushroom | `#CDBFAE` |

Two rules keep them readable: the ceiling is at least 4 points lighter (CIELAB L*) than the room's
walls, and trim differs from the wall by ΔE ≥ 6, so the skirting and cornice
(`renderer.mjs ROOM_TRIMS`) show. The renderer's current trim tones (`#f1ece1`, `#ece6d8`,
`#f4f1ea`, `#e9e3d3`) and `style.py`'s `trim #eadbc3` / `ceiling #e6decf` are folded into this set.

**Material slots, per template piece.** Wood (the 4 `floor-finish.mjs` species, oak, walnut,
mahogany and beamwood, as stain targets), fabric (6 per palette), metal (brushed nickel, black,
aged brass), and stone (the 3 stone sets plus a quartz). Furniture keeps one design per role
through a house, as `Catalog` DECOR does now, but its fabric may change from room to room.

**Pictures, rugs and small things.** `textiles.mjs` has 4 rugs and 4 paintings. The target is 12
rugs and 24 paintings (section 8). Small-object sets per receptacle (books, plants, lamps, bowls)
stay `Dresser`'s, limited to the template's slots.

**How many houses.** For a typical two-storey house with 9 templated rooms:

- per house: 8 palettes × 4 trim styles × 132 ceiling and trim pairs × 4 woods × 6 fabrics ×
  3 metals = **304,128** finishes;
- per room: 4 templates × 2 mirrors = 8, so 8⁹ ≈ **1.3 × 10⁸** layouts;
- with stair kinds (×2–3 where more than one fits) and size classes, the product passes **10¹³**.

What a walker notices matters more than that number. Two houses' living rooms share a template and
mirror 1 time in 8. They also share the fabric and wall colour about 1 time in 288. Counting the
painting as well (24), a living room has about 6,900 looks, so a walker who visits 20 houses meets
an exact repeat about 3% of the time (the birthday estimate 1 − e^(−20·19/(2·6,912))).

## 8. Furniture: size classes, what we have, what to add

Counts are from `docs/interior-assets/manifest.json` (265 assets: 252 CC0, 11 CC-BY and 2 of the
project's own, 73 with a `far_model`) and from the store library `docs/interior-assets/library.json`
(534 annotated Objaverse objects, at most 8 per role). The Spawn pieces in
`docs/interior-assets/spawn/library.json` (39 models: tills, stalls, aisles, bakery cases,
tearooms and shelves) are all for shops. The one domestic Spawn piece in use is `spawn_couch`.

| Role | S / M / L (w × d × h, m) | Manifest | Library | Need |
|---|---|---|---|---|
| bed | 1.0×2.05 / 1.55×2.1 / 1.9×2.15, h 0.9–1.2 | 3 (all traditional) | 8 | **High**: 0 contemporary near models |
| sofa | 1.5×0.85 / 2.0×0.9 / 2.4×0.95; corner 2.6×1.7 | 7 (6 traditional) | 8 | **High**: contemporary and corner |
| armchair | 0.75 / 0.85 / 1.0 wide | 10 | 8 | low |
| coffee_table | 0.6×0.4 / 0.9×0.5 / 1.2×0.6 | 11 | 8 | low |
| dining_table | 0.9 round / 1.4×0.85 / 1.9×0.95 | 17 | 8 | medium: round and extending |
| dining_chair | 0.43–0.5 | 12 | 8 | low |
| nightstand | 0.4 / 0.5 / 0.6 wide | 4 (2 are side tables) | 2 | **High** |
| dresser | 0.8 / 1.2 / 1.6 wide, d 0.45–0.55 | 7 (one 4.49 m is mis-roled) | 8 | medium |
| wardrobe | 0.8 / 1.0 / 1.5 wide, d 0.6, h 2.0 | 0 | 8 | medium |
| desk / office_chair | 0.95 / 1.2 / 1.6 (L-desk) | 6 / 1 | 8 / 5 | medium (chairs) |
| bookshelf, tv_stand | 0.7 / 0.9 / 1.4 wide | 9 / 2 | 8 / 8 | low |
| side_table, floor_lamp, sideboard | – | 0 / 0 / 0 | 8 each | medium |
| toilet, bath_sink | – | 0 / 0 | 8 / 8 | medium (vanities) |
| bath_shower | 1.45 / 1.6 / 1.7 bath; shower 0.9² / 1.2×0.9 | 0 | 0 | **High**: procedural only |
| closet_rail | 0.55 / 0.8 / 1.2 wide | 0 | 1 | **High** |
| sink_counter, counter, cooker, refrigerator | modules 0.3–0.9 wide, d 0.62, h 0.91 | 2 / 10 / 0 / 0 | 0 / 0 / 8 / 8 | **High**: no kitchen kit |
| washing_machine / clothes_dryer | 0.6 × 0.6 | 0 / 0 | 4 / 1 | **High** (dryer) |
| rug / wall_art | – | 0 / 0 (+4 / 4 in `textiles.mjs`, 2 `picture`) | 2 / 8 | **High**, and cheap to make |
| cushion, mirror, plant | – | 1 / 0 / 1 | 3 / 6 / 8 | medium |

The kit also needs roles that do not exist yet: base, wall, corner and tall kitchen cabinets, an
island, a range hood, a vanity (single and double), a shower stall and enclosure, a towel rail, a
bench (bed foot and mudroom), coat hooks, a shoe rack, a console table, a utility sink, a drying
rack, a corner sofa, a runner rug, a stair runner and a window seat for the bay.

**Priorities, by how often a piece is seen and how short we are:**

1. **Kitchen kit** (one modular family: base 0.3, 0.45, 0.6 and 0.9 m wide; wall units; tall
   pantry; corner; sink and hob inserts; 3 door fronts, shaker, slab and beadboard, by slot
   colour). Every house has a kitchen, and connectors are the rooms seen most. These are made
   parametrically, the way the owner's Spawn world builds cabinets (`cabinet.js`), and exported
   with `tools/spawn-kit`.
2. **Bath kit**: bath, shower, vanity and towel rail, 3 styles. Parametric as well.
3. **Contemporary beds (4) and nightstands (6)**, and **contemporary and corner sofas (4)**. Poly
   Haven CC0 first. The Spawn world's `bedding.js` (percale bedding) and `parlor.js` (settee,
   bentwood chair, bureau) are a good base for the traditional set.
4. **Paintings (20 more) and rugs (8 more)**: new sheets in the `textiles.mjs` atlas, made with the
   Spawn world's `loom.js` approach (tufted and framed textiles) or from CC0 artworks. A few
   kilobytes each.
5. Closet rails and walk-in shelving, laundry (dryer, sink, rack), the hall kit, wardrobes and
   office chairs.

**What each new piece must be like.**
- A **near model** of ≤ 20,000 triangles for large pieces (bed, sofa, kitchen run), ≤ 8,000 for
  chairs and tables and ≤ 3,000 for small things (the doc 90 limits). A **far model**
  (`*-far.glb`, `far_model` in the manifest) of ≤ 1,500 triangles for every piece taller than
  0.5 m. Small things have no far model and are dropped far away.
- One texture set, ≤ 1024² WebP (colour, normal and roughness), with **named material slots**
  (`fabric`, `wood`, `metal`, `stone`, `accent`) and a light, low-saturation colour map, so a slot
  can be tinted to the house palette.
- Its front at local +z, its back at −z, its origin on the floor at the centre of the footprint
  (as `26-rooms-laid-out-as-rooms.js` expects), real-world metres, a `dimensions_m` entry, and its
  size class written in the manifest (`size_class: "M"`).
- Licence CC0, CC-BY or the project's own. Spawn-made pieces carry the same `source_note` as
  `spawn/library.json`.

## 9. Fitting it into the engine and the renderer

**Python inference.** Partition, openings, wet-room right-sizing and hallway reclaim stay as they
are. What changes:
- A new `src/smc/interiors/inference/templates.py` holds `TemplateFitter(room, style, catalog,
  portals, windows, lanes)`, with the same signature as `RoomFurnisher` so `engine._build`,
  `residential._refurnish` and `wet_fits` can call either one. A flag (`templates=True`) chooses
  between them until phase 4.
- A new `connectors.py` builds lanes from the room graph.
- `partition.py` gets the stair kinds (section 6) and a ratio cost: `+0.1` for each step of 0.2
  past a room kind's `fits.ratio` maximum. This leaves correct houses alone and makes the 1:5.6
  strips rarer.
- `style.py` gets the 8 palettes and the neutral set. `Catalog.choose` takes a `size_class` and
  keeps its scoring within that class.
- `stamp_inference` bumps the inference version, so stored houses can be told apart.

**House JSON additions.** These are backward compatible, and old houses render unchanged:

```json
"rooms": [{ "id": "…:R3", "kind": "kitchen", "connector": true,
  "template": { "id": "KT-A", "version": 1, "mirror": true, "turn": 0, "zones": null,
                "sizes": { "base_run": "L", "fridge": "M" },
                "slots": { "fabric": "#a8aa98", "front": "shaker", "ceiling": "Linen", "trim": "Bone" } },
  "lanes": [{ "from": "…:opening:2", "to": "…:opening:5", "width_m": 1.1, "path": { "type": "LineString", "coordinates": [] } }] }],
"objects": [{ "…": "…", "template_piece": "fridge", "box_offset_m": [0.15, 0.0] }],
"stairs":  [{ "…": "…", "type": "l_quarter", "hand": "left", "winders": 0 }]
```

**Renderer** (`docs/inferred-interiors/renderer.mjs`):
- It reads ceiling and trim from the room's template slots instead of the per-house `trimColour`.
- It draws the kitchen and bath kits as composed modules.
- It tints models through the named material slots.
- It draws the new stair kinds: straight, L, winders, and a spiral built from a central column
  with turned treads (the Spawn world's `flights.js` shows the trim and stringer detail to match).
- `layout-rules.mjs` moves a templated table only within its box and never into a lane.
- `reach-audit.mjs` adds a check that each lane is clear.
- `kerbside-adapter.mjs` passes the lanes to the walkers, so NPCs cross kitchens on the lane.

**Rooms behind the windows.** The owner's Spawn world (`suites.js`) keeps one copy of each fitted
floor plan, 32 in all, chooses and mirrors one per window by seed, and traces only the rays through
that window into it. Kerbside can do the same with the templates. Each of the 44 templates (and the
3 open-plan suites) is baked once, in a neutral palette, to an interior-mapping card: 5 faces of
256² colour with a mask channel for walls, ceiling and fabric, so the page tints it to the house
palette. That is 1.3 MB a template uncompressed, about 61 MB for all 47, or about 8 MB with GPU
texture compression. Use 128² faces past 60 m. A window shows the card of the template its room
actually uses, mirrored to match. Between the far cards and `MODEL_NEAR_M` (30 m), the
`*-far.glb` models stand in, as now.

**Memory and frame budget.** Full models load only within `MODEL_NEAR_M` (30 m), as now, and the
memory governor (module 28) still sheds. The kit helps here, because far fewer distinct models
are in use: a district draws from about 150 kit models instead of up to 6 picks per role from
about 800 assets. The limits: ≤ 120,000 triangles and ≤ 12 distinct models per room, ≤ 400,000
triangles for the house you are in, ≤ 64 MB of furniture textures and ≤ 40 MB of furniture
geometry in the near cache (dropped least-recently-near first), and ≤ 8 MB for the far cards.

## 10. Rollout, tests and open questions

| Phase | Work | Done when |
|---|---|---|
| 0. Format (1 week) | Template schema and loader; BR-A, PB-A, FB-A, KT-A; Python port of the reach audit's rules; a plan-view PNG per template | 4 templates fit the 16 sample houses where in range; same seed gives a byte-identical house JSON |
| 1. All kinds (2–3 weeks) | 44 templates; zones; fallbacks; connectors and lanes; open-plan suites | Over the 16 samples plus a 200-house region batch (`docs/inferred-interiors/houses/sf-corridor`): ≤ 5% of rooms fall back to `RoomFurnisher`; 100% of doors reachable; reached share ≥ 0.985; 0 crowded rooms; 0 lanes blocked; every validator error count unchanged |
| 2. Stairs (1–2 weeks) | L, straight, winder and spiral slots in partition; renderer flights | Each of the 8 `stress-*` houses still partitions; the narrow and compact houses take a straight run or a winder; stair area per floor falls by ≥ 15% where a smaller kind fits |
| 3. Kit pieces (ongoing) | Kitchen kit, bath kit, beds, sofas, nightstands, paintings and rugs, in priority order | Every role used by a template has ≥ 3 near models per style in each size class it lists, with far models |
| 4. Default on | Flag on for all regions; palettes and neutrals; layout-rules and audit changes | Headless page bench (the viewer-perf harness) shows no worse frame time or heap near houses than before; a visual sweep of 50 random rooms per region signed off by the owner |
| 5. Window cards | Bake 47 cards; page interior mapping | From the street, each window's room matches its template; ≤ 8 MB extra memory |

**Tests.**
- Golden houses: the 8 `osm-*` and 8 `stress-*` samples, each with a saved list of templates per
  room that must not change unless a template's version does.
- A coverage grid: rectangles from 1:1 to 1:4 in steps of 0.1, and from 2 to 45 m² in steps of
  1 m², for every kind, showing which templates fit. Gaps in the grid are where a fifth template
  is needed.
- Property tests: no piece outside its box, no box in a lane, no lane under 0.9 m, and the stair
  riser, tread, head-height and landing rules on every stair kind.
- Visual checks: a top-down plan render and a headless first-person screenshot of each template at
  its smallest and largest fit, in both mirrors.

**Open questions for the owner.**
1. Walls and neutrals: is the reading here right? Each room keeps its own wall colour, while the
   ceilings and trim are tans and off-whites. Or should some rooms' walls also be in the tan and
   off-white family, with colour only on an accent wall?
2. Should houses next to each other avoid using the same template in the same room kind (seeding
   by the block, not only the house)?
3. May a spiral be a house's main stair in small houses, and may its risers go up to 0.19 m?
4. May the partition be changed to avoid rooms longer than 1:2.6? This would change some existing
   houses' plans.
5. San Francisco front rooms often have bay windows. Should there be a fifth living-room
   template (LV-E) and a bay window seat?
6. Is the style split, contemporary or traditional, enough? Or should there be a third,
   "Victorian San Francisco" (dark wood, picture rails, the walnut trim)?
7. Which kit pieces would the owner rather make in the Spawn world, and which should come from CC0
   sources?
