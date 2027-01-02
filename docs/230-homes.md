# The insides of homes, made again (January 2027)

One rule set lays out and furnishes every enterable home. Nothing here is tuned for a single house.

## The form of a plan

`kerbside.inferred_house/1`, as before, so the page, the export and the editor read it unchanged.
What is new in it:

- `engine: "kerbside-homes/2"`.
- `vault`: one spot a home, for the vault door (docs by "things"). A stretch of inner wall in a
  corner nothing else wants, free in front. It is there in every home; the door is not part of the plan.

      "vault": {"storey": 0, "room": "<room id>", "a": [x, z], "b": [x, z],   // the wall's face, 1.0 m, room on its left going a to b
                "normal": [nx, nz],                                          // into the room
                "elevation_m": 0.0, "height_m": 2.2,
                "free": <polygon, 1.0 x 1.1 m before it that stays empty>}

- Every opening with `entrance: true` is a real door (the street door, the garage door). Every other
  one is a cased way through without a leaf: `type: "doorway"` up to 1.5 m wide, `"full_access"` wider.

## Stairs: the measures

| | |
|---|---|
| riser | storey height / ceil(storey height / 0.18), so 16.5 to 18.0 cm; all the same, the first and the last too |
| tread | 28 cm, flat; the collision is the steps themselves, no nosing in it |
| clear width of a flight | at least 90 cm between wall and railing |
| landing | at least 95 cm deep |
| headroom | the well is open over the whole flight: a full storey, never under 2.0 m |

| thickness | 30 cm at most, closed below by a sloped soffit; nothing under it down to the floor, so a flight over another leaves the lower one its headroom (until now every step was a solid column down to its floor, `renderer.mjs`) |
| cupboard under a flight | allowed where no other flight stands below |

A test walks every new plan: a body 48 cm wide and 175 cm high, steps up of at most 20 cm, from the
street door to every floor and back, with the walls, the railings and the furniture in place.

Two shapes: one straight flight beside the hall (storeys up to 3.4 m), or two flights with a landing
half way, turning back (higher storeys, and wide houses). `stairs[].steps[]` are the solid treads
(`footprint`, `top_m` above the storey's floor), as before; `stairs[].kind` is `straight` or `return`.

## How all homes come into the map

Measured on 2 January 2027 unless it says *reckoned*.

**What stands there now.** 27,214 room models in 38 squares (27,066 single, 148 joined), 1,562 MB on disk. A model holds one color of one
square, or several homes and shops joined: so no model can simply be taken away, and a shop in the same square must keep its rooms.

**What comes.** For each of the 1,790 homes with windows a wall model, a plain one to walk on and a list of what stands where. Three homes:
0.63, 0.61 and 1.39 MB. All homes about 1.4 GB (*reckoned* from those three by their number of pieces). The furniture, 657 models at most, is
there once for all: 42 MB for the first 334 models, without their textures. What goes and what comes is about the same.

**No new export.** The map stays as it is: poles, tree openings and leaves that were put in after the export are not touched.

1. *Once:* looks and furniture (one import, about 2.5 minutes for 340 models without distance fields).
2. *Square by square, 38 of them:* the square's wall models and lists come in (an import that only adds). Nobody sees them yet: a home is
   shown only where its list is in the folder of finished homes.
3. *The same square:* the triangles of old rooms that lie whole within the outline of a home that now has its own are counted, then taken
   out of their models. Every file is copied first, in the way of `cut_openings.py`. A model with nothing left loses its actor; file and
   actor are kept too. Shops, and houses that got no new home, are outside every outline and stay whole.
4. *The same square:* looked at from both sides of the street, one home walked through; only then the next.

A square goes back by copying its kept files. Time: *reckoned* 5 to 8 minutes a square in the editor, so 3 to 5 hours, in turns of four or
five squares. The first square tells the real figure.

**What must be built for it.** `cut_openings.py` takes triangles out of boxes; an outline is no box. One function more, in
KerbsideHomes.cpp: triangles whose three corners lie in an outline between two heights. Until a square is cut, the plugin hides old models
over a new home whole, which also hides shops in them: right for the test, not for the game.

**Sitting, beds, things, lamps, editor.**

| What | Reads today | Then |
|---|---|---|
| Seats and beds | the house file (`server/live/seats.mjs`), by role | the new house file, same form; `seat-shapes.json` needs the new models' seats |
| Doors, floors underfoot, bullets | actors with the tag `kerbside.rooms` | the homes' actor has the tag |
| Vault | `server/live/vault-spot.mjs` | the `vault` place in every plan |
| Home editor | the house file, and hides what was changed in the old room models | pieces are single already: the one that is moved leaves its list. To be written |
| Lamps at night | the square's list of lights | the list each home brings; not yet lit |
| People at home | the house file | the same; walk test with a body of 48 cm over every plan |

Homes that were furnished by a player in 1.3 or 1.4 keep their old plan and their arrangement until each piece has a place in the new one.
