# 105. Wall relief: depth on a flat wall

(What each material is, how it wears and shines, and the roofs: docs/183.)

2026-12-05. The owner's ask:

> Triplanar mapping with parallax occlusion mapping, for all building walls visible to people (so any
> wall not touching another wall). The goal is for each pixel in the 2D texture to track how the light
> would hit it, to accurately reflect light; then each pixel also gets a position of where it would be
> if the wall were built from triangles, so it is 3D and parts of the brick are blocked by other
> bricks, things stick out and catch the light. Through this we can make houses feel way more
> realistic without bloating triangles. Each wall material will just need a few possible patterns.

## What was built

A wall in the city is still the flat sheet of triangles it was. Three things are now worked out at
every pixel of it:

1. **Where the surface really is** (parallax occlusion). The eye's ray is walked into a small
   picture of the material's heights, a slice of the depth at a time, until it is under the
   surface; the crossing is then found between the last two slices. Seen at a slant, a brick hides
   the joint behind it, and the faces slide over the joints as you move. 6 slices looking square
   on, 16 at a glancing angle.
2. **Which way the surface faces there** (a normal a pixel). The same picture holds the slope of
   the heights. The sun, the sky and the street's bounced light all light the pixel by that
   facing, so the edge of a brick or a board catches the light and the face beside it does not.
3. **Whether the sun reaches it** (self-shadow). From the point found, a second walk of five looks
   goes toward the sun through the same heights. What stands in the way takes the sun off that
   pixel only (the direct light; the sky's stays), so the joint under a brick and the strip under
   every clapboard's edge are in shadow, and the shadow moves with the game's sun.

No triangles are added, nothing is moved in the vertex stage and depth is never written, so the
silhouette of a wall is unchanged and the early depth test still works.

### How the picture is laid on a wall ("triplanar")

The picture is laid from the world, never from a wall's own UVs: along the wall's run and up it,
in metres, on the plane the face lies in. The three planes of a triplanar lay are all covered, but
the two level directions are taken together as the wall's own run (from the face's normal), so the
pattern is not stretched on a wall that stands at an angle to the grid, and courses are always
level. (Plain three-axis blending would lay two copies of a brick course over each other on the
Marina's walls, which stand about nine degrees off the grid.) Any wall of any building takes it with
no work per building. The near photographs (docs/86) move with the surface found, so a stucco's
grain sits on the relief rather than sliding over it.

A wall against the next house is never drawn at a pixel (the neighbour's wall is in front of it,
or it is not drawn at all), so it costs nothing: there is no list of "exposed walls" to keep.

### The patterns

`docs/wall-relief.mjs` holds fourteen, worked out from a seed when first needed (30 to 70 ms each,
between frames; a wall is drawn plain until its pattern is ready). Each is one 256 or 512 pixel
RGBA picture: red and green the facing, blue the height, alpha the piece's own shade. Nothing is
downloaded. Every pattern repeats without a seam, and coursed ones start each course at a place
of its own so no joint runs up the wall at the repeat.

| Cladding (from the building's material) | Patterns | Depth |
| --- | --- | --- |
| Brick | running bond, common bond (a header course every sixth) | 9 mm |
| Painted brick | the same, the joints the paint's colour | 9 mm |
| Stone | coursed rock-faced ashlar (two in three), rubble | 24 / 30 mm |
| Ceramic tile | six-inch glazed tile | 3 mm |
| Stucco | sand float (three in five), knock-down, steel-trowelled | 3.5 / 6 / 2.5 mm |
| Wood siding, painted walls | four-inch clapboard (two in three), six-inch | 12 / 14 mm |
| Vinyl siding | six-inch lap | 14 mm |
| Wood shingle | sawn shingles, each its own width and thickness | 12 mm |
| Board and batten | wide boards, a batten on every joint | 19 mm |
| Concrete | plywood-formed panels with tie holes (two in three), board-formed | 7 / 5 mm |

Which of a material's patterns a building has follows the wall picture's own variant (the same
seed that already chose it), so a building keeps its pattern every time it is built, and the far
batch and the near shell of a house agree. Glass and metal claddings have none.

Brick, stone and tile walls of buildings were drawn from a photograph laid in the wall's own UVs.
A relief's courses could not line up with a photograph's, so for those the wall's picture is now
the photograph's one average colour, and the courses, each piece's own shade (one brick in eleven
burnt dark) and the grey of the joints are the pattern's.

### Scanned walls (second round, docs/107)

The worked-out patterns are right in their courses and plain in their surface. Eleven scanned
walls from Poly Haven (CC0) now stand beside them: each is the scan's own height map, normal map
and colour, packed as two 1024 pixel pictures (`docs/textures/relief/<id>-nh.jpg`: red and green
the facing, blue the height; `<id>-color.jpg`: the colour, laid as its light and dark about its
own mean on the building's colour, so a house keeps its paint). `tools/materials/polyhaven_relief.py`
fetches and packs them; `docs/textures/relief/sources.json` says what each is and whose.

| Cladding | Scanned walls |
| --- | --- |
| Brick, painted brick | red_brick_03, brick_wall_006 |
| Stone | sandstone_blocks_05, stone_brick_wall_001 |
| Stucco | plastered_wall, white_stucco, plastered_wall_05 |
| Wood siding | weathered_plank_siding, blue_painted_planks |
| Concrete | concrete_wall_004, concrete_wall_007 |

A building takes one of its cladding's patterns by its own id, scanned or worked out; shingle,
board and batten, vinyl lap and tile have no scan yet and keep the worked-out ones. The pictures
are downloaded when a wall first needs them (8.6 MB for all eleven) and the wall is drawn plain
until then. A scanned wall does not also take the near photograph of its material.

### Where it is on, and what it costs

Three ranges, by distance and by how much of the depth a pixel can show:

| Quality | The walk (parallax, self-shadow) | Facing and shade |
| --- | --- | --- |
| Low | off | off |
| Medium | off | to 90 m |
| High (the default) | full to 12 m, gone by 22 m | to 140 m |
| Max | full to 18 m, gone by 34 m | to 220 m |

The walk is also dropped wherever a pixel covers several times the depth (it would move the
picture by less than the pixel). On the headset build it is off altogether (`WALL_RELIEF.enabled` is false there):
that build makes every material plain as it is added.

One program family (`|relief` in the program key) serves every pattern: the pattern is a picture
and four numbers handed to it, so fourteen patterns do not make fourteen shaders. Walls with
relief are compiled as walls already were (at build, or behind the compile gate); changing the
quality only changes a uniform.

Measured on the relief sheet (`docs/wall-relief-sheet.html`, headless Chrome on this M4 Air, a
brick wall filling most of a 1440 x 872 view from two metres, `gl.finish` after each of 200
frames): plain 0.31 ms a frame, facing and shade 0.45 ms, the full walk with self-shadow 0.86 ms.
So at worst about half a millisecond a frame for a screen full of near wall.

## Files

- `docs/wall-relief.mjs`: the patterns, `bake(id)`, and the shader's ray walk in plain numbers
  (`trace`, `sunlit`) for the tests.
- `src/smc/renderer/page/module/02-reconstructed-world-objects.js`: `WALL_RELIEF_SHADER` (the
  GLSL, which pattern a cladding takes) and `WALL_RELIEF` (pictures, uniforms, ranges, the sun).
- `src/smc/renderer/page/module/07-materials.js`: wall pictures marked with their pattern
  (`wallReliefFor`); coursed claddings flattened to their photograph's mean.
- `src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js`: a house shell's own
  orange-peel normal map is left off where relief is on.
- `docs/wall-relief-sheet.html`: every pattern on a two-triangle panel through the page's own
  shader. `?only=brick-running&turn=20`, `?relief=0`, `?walk=0`, `?sun=215,48`.
- `tests/wall_relief.test.mjs`: ten tests (patterns in range, seamless, the same every time; the
  facing is the slope of the heights; a brick hides the joint behind it at 70 degrees and nothing
  moves square on; the sun reaches faces and not the joint under a brick; a clapboard's edge shades
  the board below; every cladding has its patterns; the shader goes in once, with and without the
  near photograph; no depth write, no vertex move; off on the headset).
- `window.kerbsideWallRelief()` on the page: whether it is on, the ranges, which patterns have been
  asked for and made.

## What was checked, and what was not

**Checked.**

- The shader on its own (the relief sheet, headless Chrome with the real GPU): compiles with no
  error, all fourteen patterns draw, and looked at in pictures: brick at a slant hides its upright
  joints and shadows the joints under each course; clapboard shows the shadow under every board's
  edge; turned twenty degrees off the grid the courses stay level and unstretched. The frame
  costs above.
- The real page, Kerbside City at the Marina (`tools/dev/kb_page.mjs --mode city`, three runs,
  about 190 s to load each): no exception; `kerbsideWallRelief()` reports it on at High
  (`[1, 12, 22, 140]`), eleven patterns asked for by the Marina's walls and all eleven made, none
  waiting; `kerbsideShaderCheck()` reports 745 to 777 programs and **none refused**, the plain
  light still on; the compile gate reports 491 to 494 gated and compiled, **none late**; no frame
  over 250 ms in the measured stretches; heap 1.74 to 1.87 GB.
- Frame rate with relief switched off and on again in one run, same view: 56.5 fps on, 58.8 off,
  59.3 on (p95 33.3, 16.7, 16.7 ms). No difference that can be told from the run-to-run variation.
  That view is wherever the headless page starts, not one chosen to fill the screen with near wall.

**Not checked.**

- How it looks on the Marina's own houses in the page. The page's pictures come out black
  headless, so the only pictures looked at are the sheet's. Nobody has walked a street with it on.
- Frame cost in the page from a walker's eye close to a wall, on a real display, at Max quality or
  at a pixel ratio of 2. The sheet's figure (about half a millisecond for a screen of near wall at
  1440 x 872) is the only measure of that.
- Shader compile time on a cold GPU cache after the deploy (the relief changes every wall's
  program text once).
- Other regions than the Marina, the Explore mode at height, the desktop app, and the headset
  build (where it is off by a flag that was read, not run).
- That the eleven patterns chosen are the right ones for the buildings they landed on: which
  pattern a cladding takes is a table, not a reading of each building.

## Not done

- Garden and retaining walls (brick, stone: modules 13 and 14) keep their Poly Haven photographs and
  normal maps without the walk. Their photographs' own height maps were not fetched.
- Roofs, fences and paving have no relief of this kind.
- The self-shadow is of the pattern on itself only; a window's reveal or a cornice still casts by
  the street's shadow maps as before.
- Large buildings whose windows are painted in the wall's picture get relief on the wall between
  the windows (the glass is masked out by the picture's alpha); the painted frames and sills are
  not raised.
