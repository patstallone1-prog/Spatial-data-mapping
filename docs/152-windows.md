# 152 — Every window with glass, a frame and its moulding, and none painted on

What the owner asked for (2026-12-22): *"make sure every window is getting glass panes window mold etc"*.
And on 2026-12-23: *"Run a check for remaining painted on windows remove them then in the same area put in
glass windows with panes and mouldings"*, and whether the painted ones came *"from the facade run or a
default texture so i know if they are even accurate"*.

**They were a default texture, not the facade run.** Twelve window drawings (`WINDOW_STYLES`, module 07), one
picked for a building by a number made from its coordinates, tiled a bay a repeat along the wall and a storey
a repeat up it. Shops with flats above wore a second drawing over their south wall (`southWindowTexture`), and
a shop with no designed front a drawing of a shop front, goods, door and all. None said anything about the
building it was on. All three are gone from the walls.

In the 12 exported tiles (1,346 buildings; `windows.json`, 2026-12-23), what says where the windows are:

| | Houses (1,207) | Buildings that had painted windows (100) |
|---|---|---|
| An accepted photo fit from the facade run | 155 | 9 |
| Else openings read off photographs | 111 | 16 |
| Neither: laid out by rule, a guess | 941 | 75 |

Having one counts a building once: its other walls are still laid out by rule. Of the windows on the 100, 33
are measured, 119 read and 6,912 laid out, so about 2 in 100 stand where a photograph says.

| Building | Where its windows are | Glass, frame and moulding outside | Inside |
|---|---|---|---|
| A house (module 25) | Its accepted photo fit, else openings read off photographs, else the house rule | Built: two panes, reveal, sashes, casing, head and sill | Casing, stool and apron |
| A designed shop front (`storefront-renderer.mjs`) | Its plan | Built by the composer | The shop's own room |
| Upper floors of shops, offices, hotels, schools (module 25b) | The same order: measured, read, else its bays and storeys | Built | Dark, a blind part way down, or curtains |
| A shop front with no plan (module 11) | Its bay, round its own doors | Built, panes and a transom, framed in the shop's colour | Dark |
| Glass and metal buildings | Their skin is panels and mullions | Mirrors the street; Unreal gives it office rooms | – |

## The windows that were painted (module `25b-painted-window-frames.js`)

As a building is made, its walls' triangles are noted with their bay and storey coordinates
(`noteWindowWalls`, module 05), and once the doors are known (`windowWallsBuilt`):

1. where the facade run's accepted fit measured windows (`feature._photoWindows`), they stand there, with the
   bars, arch and trim colour it read (`reviewed_inferred_visual_parameters`);
2. a wall with openings read off photographs (`sf-corridor-home-openings.json`) has those
   (`image_on_prior_geometry`);
3. any other wall has them where the old picture had them (`procedural_not_measured`): the style still says
   the places, it is only never drawn. **These are a guess.**

Left out: a window cut by a corner, a garage or the roof line, one against the next building, one mostly in
the hill, one over a door, and a shop's own street floor (its front is there).

Each is, from the wall out: what is behind the glass (12 mm), the pane, of the houses' own glass (24 mm), its
bars (34 mm) and its trim (36 mm). They are merged into two meshes a 400 m cell (trim, glass), put up once as
the district loads, with the houses' far windows, and stay to the fog. No light is added and no picture is
made. The room behind is not drawn: there is no room there to go into, and one made up in a shader would be a
different room from any built one.

Within 55 m each also has its trim in the round (`paintedWindowParts`: frame 55 mm out, casing 40, head 75,
sill 100). Those boxes hold the flat trim inside them, so nothing moves as they go up. One building at a time,
nearest first; let go past 75 m; 14 buildings at most; 2.5 ms a frame. What stands is counted on the groups
`built-windows` and `painted-window-frames` (`userData.stats`).

## In Unreal

`export_tiles.mjs` sends every building's windows with their trim in the round, near or far
(`kerbsideWallWindows.trim`). The glass is surface `window`, which the importer turns to clear glass; the rest
is `window_frame`. At its end the export fails if any material still wears a picture of windows
(`tools/unreal/window_audit.mjs`), and says how much glass and frame it wrote.

Every export writes `windows.json` beside its tiles: for every building, what says where its windows are.
`--windows-only` writes that and cuts nothing.

## Inside (`insideTrim`, `docs/house-detail.mjs`)

A house's window has a casing up its sides and over its head, a stool from the glass out into the room, and an
apron. An arched window's casing follows the arch. They are merged with the shell, in one more draw.

Tests: `tests/window_frames.test.mjs`.
