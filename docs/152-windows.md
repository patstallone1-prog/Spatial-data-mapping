# 152 — Every window with glass, a frame and its moulding

What the owner asked for (2026-12-22): *"make sure every window is getting glass panes window mold etc"*.

| Building | Glass, frame and moulding outside | Inside |
|---|---|---|
| A house near you (its shell, module 25) | Built: two panes, reveal, sashes, casing, head and sill | Casing, stool and apron, new |
| A designed or photographed front | Built by the composer (`storefront-renderer.mjs`) and module 11 | The shop's own room |
| Upper floors of shops, offices, hotels, schools | The picture's glass, and frame, bars, casing and sill built round it, new | not entered at that height |
| Farther off than 55 m | The picture | – |

## Inside (`insideTrim`, `docs/house-detail.mjs`)

A window had moulding on the street and a bare hole in the room. It now has a casing up its sides
and over its head, a stool from the glass out into the room, and an apron. An arched window's casing
follows the arch. They are merged with the shell, in one more draw.

## The painted ones (module `25b-painted-window-frames.js`)

These buildings wear their windows as a picture tiled over the wall. The page reads back where each
pane is from the same rule that painted it (`WINDOW_STYLES`) and the wall's own picture coordinates,
so what is built sits exactly on what is drawn. Left out: a window cut by a corner or the roof line,
one against the next building, one below the ground, a shop's own street floor, and glass or metal
fronts, whose skin is the window.

One building at a time, nearest first, within 55 m; let go past 75 m; 14 buildings at most,
a few windows a frame (2.5 ms), each building put up whole. Nearer than 38 m they go up only while out of sight, so nothing appears in front of
you, except in the first seconds after you arrive somewhere. What stands is counted on the group
`painted-window-frames` (`userData.stats`).

Tests: `tests/window_frames.test.mjs`.
