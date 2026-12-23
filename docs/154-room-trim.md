# 154. Open doorways and room trim

The owner asked for two things: no doors inside buildings, only the ones to the street; and proper
woodwork in the rooms, meaning baseboard, crown moulding, casings, and wood round corners and
doorway holes.

## What was there

- **Doors.** Bedrooms, bathrooms and closets in the stored houses, a bedroom in the fitted plans and
  a supermarket's stock room all had door leaves. The page had a hint, a key and a swing for them.
- **Nothing over a doorway.** In the stored houses a doorway was a slot from the floor to the
  ceiling, and each wall ran five centimetres into it.
- **Walls behind doors.** About 2,000 doorways in the stored houses had a wall running straight
  across them, left by an earlier step of the layout. A shut door hid it.
- **Paper-thin walls.** The fitted plans drew each wall as a sheet with nothing at its ends.
- **Trim wall by wall.** Skirting, crown and corner posts were separate boxes, only on inside walls,
  not joined at corners. Outside walls had none.
- **Wrong colour.** The walls had their own shader and were lit as if they stood outdoors. The trim
  beside them was lit as a room is, so it looked dark blue-grey. The setting that picked the older
  styles also looked for a word ("classic") the data never uses.

## What it does now

All of it comes from one file, `docs/room-trim.mjs`.

1. The walls of a storey are put together in plan, and what is left of the floor has an outline:
   every wall face, in order round each room, with each corner known as an inside or outside one.
2. A moulding is that outline swept with a real profile. It meets itself in a mitre at each corner
   and comes round every wall end.
3. The base follows the floor's outline. It stops under a doorway's casing, at floor-length glass,
   at garages and at the street door.
4. The crown follows the outline with the wall over each doorway put in, so it runs on over the
   doorways.
5. A doorway up to 2.4 m wide gets a wall over it, a board lining its thickness, and a casing on
   both sides. A wider way, or one beside a stair, stays open to the ceiling with its ends wrapped.
6. A wall's end is wrapped in wood. A corner that stands out gets a slim guard, a room's inside
   corner a small cove, a half wall a cap, and a stair's hole in the floor a wooden edge.

Each home has one look, picked by its style and its number: modern, painted, craftsman or victorian,
in linen, white, cream, oak or walnut. The windows' trim in the rooms is the same material. Shops get
a rubber base, square casings and a slim bead; restaurants a wood base; fine dining a small crown.

Where it is used:

| Rooms | File |
| --- | --- |
| Stored houses, flats, shops, restaurants | `docs/inferred-interiors/renderer.mjs` |
| Fitted plans | page module 26, `fittedWalls` (it also gives the walls their depth) |
| The city's own restaurants | `docs/city/restaurant-scene.mjs` |
| The city's own shops | `docs/city/store-room.mjs` |

There are no door leaves inside any of them, nor in the courthouse, whose frames and mouldings were
there already. Its holding cell keeps its bars. Walls are cut wherever a doorway is, for walking too.
You can walk into a supermarket's stock room; shoppers still stay on the shop floor.

Faults next to the trim that went with it:

- Every room's floor stopped five centimetres short of its walls (a wrong sign). It now runs in under
  the baseboard, and two rooms' floors no longer flicker where they meet in a doorway.
- Round a stairwell the floor's edge and the ceiling's edge lay in one plane and flickered.
- Rooms were lit by a sky above and almost nothing below, so ceilings were black and walls and trim
  near it. Most of a room's light now comes from every side (`PROXY_LIGHT.indoorRound`, module 02).
- Outside walls that meet at an angle other than a square one poked into the room at the corner.

## Cost

Measured in Node on 84 stored layouts, without furniture, before and after:

| Per house (median) | Before | After |
| --- | --- | --- |
| Meshes | 552 | 154 |
| Triangles | 11,105 | 7,965 |
| Build time | 5.5 ms | 6.1 ms |

The trim itself is about 3,300 triangles a house (1,760 a storey), in one mesh a storey, or two
where the base is rubber. A fitted plan's trim is about 2,800 triangles a storey. The materials are
shared by every house and nothing runs per frame.

## Checking it

- `tests/room_trim.test.mjs` covers casings on both sides, the base stopping, mitres, wall ends and
  a spread of the stored layouts. `tests/room_trim_fitted.test.mjs` runs real plans of the library.
- `node tools/dev/room-trim/cost.mjs` measures the table above.
- `tools/dev/room-trim/page_check.js` visits shops and homes in the real page, takes pictures of the
  doorways and walks through them.
- `docs/city/trim-sheet.html` shows any stored layout, or a city shop or restaurant, without the city.

## What is left

- About 1 doorway in 100 in the stored houses, and 7 in 100 in the fitted plans, is not cased: the
  plan's own walls there do not leave a clear pair of sides. They are open and their ends are wrapped.
- Furniture is not moved for the trim. A piece laid hard against a wall covers its base.
- The new room light was seen in the real page in one restaurant, at night. By day, and in homes, it
  has not been looked at yet. `PROXY_LIGHT.indoorRound` at 0 gives the old light.
- In a city shop whose building is not a rectangle, the building's own inside wall stands in front of
  the shop's box and hides its base and ceiling bead (seen in one pharmacy).
- Furniture models that load after a room is laid are still lit as if outdoors, so white chairs look
  brighter than the walls beside them.
