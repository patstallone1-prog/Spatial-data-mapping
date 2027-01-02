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

Two shapes: one straight flight beside the hall (storeys up to 3.4 m), or two flights with a landing
half way, turning back (higher storeys, and wide houses). `stairs[].steps[]` are the solid treads
(`footprint`, `top_m` above the storey's floor), as before; `stairs[].kind` is `straight` or `return`.
