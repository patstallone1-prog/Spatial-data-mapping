# Floors laid in boards, each its own

The owner, 31 December 2026: "randomise wood plank appearances so no pattern forms".

**Why it was so.** On the page a wood floor is one picture of wood that the shader cuts into boards (`docs/floor-finish.mjs`):
each board reads its own length of the grain in its own shade. A tile carries pictures, not shaders, so in Unreal every wood
floor was one metre of wood laid again and again, with no boards at all and the same knots a metre apart.

**What it is now.** `surfaces_setup.py` has a master of its own for the four woods, `M_KerbsideBoards`, which is the city's
skin with the picture read through `BOARDS_HLSL`. It is the page's idea with more left to chance: rows are shifted, every
joint is moved by its own amount (boards from about half to one and a half times the middling length), and a board's piece
of the picture, its direction, side, size, shade and warmth are its own. The boards follow the streets' grid (9.1 degrees off
the map's axes), so they run square to the walls. Joints fade where they are thinner than a pixel.

It is worked out from where a point is in the world, so nothing in the map changes: 24 looks were given the new parent
(`KERBSIDE_REFRESH=boards`), and later imports choose it by the picture's name (`WOODS`).

Not done: the boards painted on the outside of houses, which are laid by pattern (docs/183).
