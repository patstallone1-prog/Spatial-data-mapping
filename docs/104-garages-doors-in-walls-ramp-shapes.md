# 104 · Garages and doors in their walls, three-sided ramp shapes, pads on the ramp

This note covers the owner's list of 2026-12-05, after #282:
- At Chestnut & Avila, the garage door floated off its house, with wall behind it.
- The shapes round the crossing pads were untidy.
- Doors and windows still drew in front of their walls, with a pad round them.

Measurements are for the Marina city build (`node tools/dev/kb_page.mjs --mode city`).

## 1. A garage stands in its wall, in an opening cut through it

Each garage door was a panel stood `GARAGE_STANDOFF_M` (12 cm) in front of a solid wall.
- It was turned to the city record's bearing, not to the wall's own line.
- It was laid on the ground vertex by vertex, so on a hill it bent and stood off further.
- Behind it was the wall, and an open door showed a dark plane painted over that wall.

There is now one frame for every garage: `docs/garage-openings.mjs` `garageFrame`. Its middle is on
the wall's line, it runs along the wall, and it faces out of the building square to the wall. Three
things share that frame, so they cannot drift apart:

- **The door** (module 09 `garagePanel`) stands in the wall's own plane (`GARAGE_STANDOFF_M = 0`),
  level, at its foot's ground.
- **The opening.** Module 12 `cutGarageOpenings` cuts the batched wall right through where the door
  is.
  - Only the triangles in the door's plane are cut: within 1.5 cm, over its span. A building drawn
    as its parts can be a centimetre off its outline. Its walls are group 1, as an extrusion's are,
    so it is cut too.
  - Every attribute is carried across the cut.
  - A shopfront's inside faces (`storefrontInnerFaces`, 3 cm in) are cut at its garages as at its
    glass.
  - The near house shell (module 25) cuts the same opening through the wall and its lining
    (`garageCutsOnEdge`), with a reveal returned into the wall.
- **The garage behind it** (`garageBay`): a concrete floor, block sides and back, and a ceiling,
  darker towards the back.
  - It is as deep as the building holds, up to 6 m, with a wall's thickness (0.25 m) kept to the
    far wall.
  - Two garages back to back, or at a corner, have their bays kept apart (`separateBays`). Before
    this, in a building no deeper than a garage, one garage's bay ran to the far wall and stood in
    the opening of the garage on that side.
  - A building with no room for one (under 1.2 m clear behind the door) keeps its wall, and the
    door is drawn on it.

When a door opens (module 31), its merged copy is folded away (`setBatchedHomeVisible("garage:…")`),
and what shows is the garage itself.

The check is `kerbsideGarageFit()` (module 31).

| Marina garages | Before | After |
|---|---|---|
| Doors off their wall (more than 1 cm) | most, at 12 cm | 0 (worst 2e-13 m) |
| With a garage built behind | 0 | 1,376 of 1,603 |
| With wall still behind the opening | all | 1 |
| On a building with no room for a garage (door on its wall) | | 20 |

## 2. Every door stands in its wall; no pad round it or over a window

A front door's leaf and casing stood `DOOR_STANDOFF_M` (9 cm) in front of the wall. That cleared a
photograph of the facade, which is no longer hung (`FACADE_PHOTOS = false`). A street-level door on
a hill (`atGrade`) had no opening cut for it at all. A window the door could not be moved off was
covered by a 2 cm "wall made good" box hung on the wall: the pad.

Now:
- **The shell cuts every shown door's opening** through the wall, the hill doors included, with a
  reveal. The door is **seated** in it (module 24 `seatDoor`):
  - the leaf's outer face is 3 cm back from the wall's face;
  - the casing stands only a trim's depth proud, 1.2 cm, less than a window's casing (1.9 cm).
- **Beyond the shells' reach** (60 m), the batched wall has no opening, so the door keeps its old
  place a few pixels proud. It is seated as its shell is built, which happens out of sight.
- **No patch.** A window the door could not be moved off is left out of the wall by the shell
  (`buildHomeShell` drops any window `windowTooNear` a door's opening), whatever layout it came
  from.
- An open, seated door shows the house's own rooms through it, not a dark plane.

The check is `kerbsideDoorFit()` (module 24). It counts:
- doors in a built shell but not yet in an opening of it (`proud`);
- seated doors whose leaf or casing still stands out (`inFront`);
- windows under a door (`windowBehind`);
- patches.

## 3. Ramp shapes: the kerb and exactly three sides

Every ramp shape (`docs/crossing-ramps.mjs`) is now the kerb, its natural side, plus exactly three
sides of its own: a flare at each end and one inner line. Only those three are risen to.

- **One pad:** two flares out along the kerb, and its inner line where the footway first starts down.
- **Two pads along one kerb:** one inner line behind both.
- **Two pads round a corner:**
  - one straight inner line across behind both, square to the corner's bisector, the slope's
    length behind the level ground;
  - the corner between the pads is let down to the street and slopes up both ways.

  This replaced a curve round the corner's point, which took a quarter-disc of the corner: the
  straight line is about two-thirds of that area, and fits on far more corners.
- **Never a pad without its ramp.** Two shapes that meet and cannot be one are each made smaller:
  the shortest slope (0.6 m) and flares as narrow as the level ground's margin. They are joined
  small, or kept apart. Only a shape that still overlaps another is left out, and it is counted.

| Marina ramps | Before (curve round the corner) | After |
|---|---|---|
| Shapes | 403 | 400 |
| Two pads round a corner, one shape | 71 | 136 |
| Pads left with no ramp (their shape overlapped another) | 66 | 4 |
| Shapes with exactly three sides of their own | | all |

Avila & Chestnut, which #282 left with one pad, now has both, in one corner shape.

The shape is one plain pour, a shade off the walk's grey:
- the walk's concrete and broom finish (`NEAR_SURFACE` "apron");
- no grid of squares drawn over it;
- its edge is the cut through the walk's squares.

### A ramp is its own surface

The ramp used to be the walk's own triangles inside its outline, let down. Two things went wrong
with that:
- Where two walk ribbons left a gap, the ramp had the same gap, about 1 m² in one ramp measured.
- Under the walk lies the property-line underlay (the same squares). It showed through the gap at
  its own height, as pale strips of squares across the ramp: the "irregular breaks and missing
  chunks" round the crossings.

Each ramp is now laid as its own surface over its whole outline (module 19 `rampSurfaceMesh`):
- 0.25 m cells, each clipped exactly to the shape, each corner at the ramp's height;
- the footway's own top beyond its three sides, which it rises to;
- a face from its edge down into the gutter along the kerb, its natural side, so a flare's
  let-down kerb is closed;
- inside the outline, the walk's, the kerb's, the underlay's and any setback paving's triangles are
  taken out (`trianglesOutOfRamps`).

All 400 Marina ramps are laid this way.

### Pads on the ramp

The warning pad is a grid of 0.3 m cells (`TACTILE_PAD_GRID_M`). It is lowered with the ramp, vertex
by vertex, and is then set on the ramp's surface as on the walk (module 03's pad settling). On a sloping street it tilts with the
gutter it lies on, rather than staying one flat plane that sank in at one end and stood proud at the
other.

## 4. The interior run (Marina)

The night run (docs/103 §5) finished:

| | Passed |
|---|---|
| Homes | 1,462 of 1,816 |
| Shops | 71 of 82 (restaurants 49/52, stores 6/8, specialty 16/22) |

The results are in the store under `interiors/v3`, and the live overlay index lists 1,609 houses.
The page reads `interiors/v3` first (`STORE_INTERIOR_RUNS`, module 23), so they are live without a
page change. Those that failed keep the interior they had.

## What came through the doors (2026-12-23)

The owner saw random patches over the garage doors, and could half see through them from inside. Of
the 43 doors in the owner's own tile:

- **The house's rooms** came out through 15 or more of them. A door stands 25 cm back in its wall and
  the rooms run to 3-8 cm from the wall's face, so a floor's edge, a skirting or a sideboard stood in
  front of the door. The rooms are now cut to 3 cm behind the door (`clearOfGarages`, called by
  `clearRoomsOfGarages`, module 26, and by the Unreal export once the furniture's models are in).
- **What hangs beside the front door** (letter boxes, meters, downspouts) was laid out as if there
  were no garage. It now goes to the side with wall, or nowhere.
- **Shop fronts** stood across 4. A garage that a drawn shop front crosses is not drawn; its dropped
  kerb stays.
- **The little signs** were at the same depth as the door's raised panels. They are 1 cm in front.
- **From inside** the door was a sheet drawn from the street only, with its raised panels hanging in
  the air. It is one door now, the same picture on both sides, with panels proud of both.
- **A door with no opening** is not drawn. Where two garages meet at one corner (1901 Chestnut) only
  one can have its room, and the other's door hung 25 cm behind the solid wall: nothing from the
  street, a second skin over the wall from inside.
- **Two metres before every door** are kept clear of trees, bushes and fences (`onGarageApron`). The
  rule only knew the way from a dropped kerb: a conifer grew through a door on Jefferson Street.

## Tests

- `tests/garage_openings.test.mjs`:
  - a garage that gets no opening has no door either;
  - the door is in its wall's plane, square to it;
  - the opening is cut right through, and only the opening;
  - the garage behind is inside the building, facing in;
  - a bay never reaches the far wall or another garage's opening;
  - the page draws every garage from this frame;
  - a house's rooms stay behind the door, and nothing else of them is cut;
  - a garage goes where a shop front crosses it.
- `tests/house_detail.test.mjs`: nothing is hung across a garage's door, in sixty styles of house.
- `tests/wooden_doors.test.mjs`:
  - a door is seated in its shell's opening, its leaf behind the wall's face and its casing no
    further out than a window's;
  - every shown door has its opening cut;
  - no window is left behind a door;
  - no patch is hung.
- `tests/crossing_ramps.test.mjs` (also: the ramp is laid from its own outline, and the walk,
  kerb and underlay give way inside it):
  - every shape has three sides of its own, round a corner too;
  - the corner shape is tighter than a quarter-disc;
  - where the walk is tight, both pads keep a ramp, apart or joined small.
