# Scanned grass, and walls and roofs by their material (docs/183)

The owner, 2026-12-27: near grass from real scans, so tight no dirt or flat grass shows between, its
strands from dark green to brown, trimmed on lawns, taller in parks, wild in woods. And walls: decide
for each material how it takes light, how it wears, what its boards look like; roofs too; and no
more memory than before.

## Grass (replaces docs/159's blades)

`tools/materials/grass_tufts.py` cuts single strands out of a scanned sheet, sets them as tufts and bakes
each strand's own colour (deep green, mid, light, yellow, brown) into one 1024 picture,
`docs/textures/grass/tufts.png`. `docs/grass-strands.mjs` plants them.

| Where | Height | Of the strands |
|---|---|---|
| lawn, yard | about 6 cm, even | almost all green; up to one in seven yellow or brown where parched |
| park | about 10 cm, uneven | one in seventeen yellow or brown, to one in five |
| meadow, open woods' edge | about 21 cm | one in six yellow or brown, to a half |
| forest | about 30 cm, clumped | the same, in the drier shades |

The kinds of ground are the ones the page already had (`SWARD`). A half-metre square ("sod") has 160
tufts underfoot, 8 at 28 m, where the flat picture takes over; to 18.5 m a floor of thatch lies under
the tufts. **Checked with the ground painted magenta:** standing over a lawn, a park, a meadow and a
wood, no magenta pixel; the old blades showed 23.5% of the ground on the same lawn.

**The scans are Poly Haven's (CC0), not yet Quixel's.** Epic gives the Megascans grass sheets on Fab
only to someone signed in who has accepted its licence. The tool takes a Megascans folder as it
takes these. Their licence allows them inside a game and forbids handing out the files, and this
repository is public: raw Quixel files, and the sheet made from them, stay out of git (the bucket,
`/store`).

## Walls

One shader for every wall still (`WALL_RELIEF`, module 02), with a row of numbers a material
(`FINISH`): how rough, how unevenly, the share of its paint gone, how dirty, what is under the paint.

| Material | Built as | Light | Wear |
|---|---|---|---|
| wood siding | cove rustic, sloped-edge planks, close square planks, clapboard | satin enamel | flakes to bare wood, darker cracked rim |
| board and batten | boards upright | satin | flakes |
| wood shingle | sawn shingles | dry, matt | silvers and stains, no paint to lose |
| vinyl | wide lap | low sheen | dirt only |
| stucco | sand float, fine, dash (scanned) | matt, lime | small chips and hairlines, rain streaks |
| brick | red, orange (scanned) | matt | soot in the joints |
| painted brick | brick under one colour | eggshell | brick shows where paint went |
| stone, concrete | scanned | matt, uneven | streaks |
| glazed tile | square tile | glossy, mirrors the sky | clean |
| metal panel | trays with a dark joint | semi-gloss | streaks |

**Planks.** `plank-bevel`: 142 mm boards, edges cut at 45 degrees into a 7 mm gap. `plank-square`: 128
mm boards, straight-sided 4 mm gaps. `plank-cove`: San Francisco's own rustic siding, the commonest
(SF Planning's Bulletin 18), so it has two places of the five. In all three the gap is the wall's own
paint in shade, never a grey joint.

**Weather** is one picture for every wall (`tools/materials/wall_weather.py`, 486 KB, four Poly Haven
scans): the order paint is lost on wood, the same on render, and where dirt lies. Most of a wall loses
nothing; its worst patches, and its south and west sides, lose most.

**Roofs.** Laminated asphalt, split shakes, clay tile and standing seam stand up off a pitched roof
(`roofFor`). The painted courses of the old roof picture remain for far away, and near are taken to
their mean, so the two never cross. Flat roofs are as they were.

## Memory

If every pattern were on the card at once: walls and roofs 116 MB (110.5 and the weather's 5.6),
against 133 MB before; the grass sheet adds 5.6. The two scanned sidings went (22 MB), and the grey
scans' colour pictures are a quarter the size. The copies the page kept of worked-out patterns, up to
15 MB, are let go once the card has them; a lost graphics context works them out again.

## Unreal

The same numbers, patterns, weather and roofs are in `skins.py`, `surfaces_setup.py` and
`grass_setup.py`. `python tools/unreal/check_shaders.py` compiles the materials' text with the
engine's own compiler in seconds, without the editor; it found one mistake the editor would have.
**Not done:** a world exported and imported with it, or a look at it there. Walls need a new export
to get their finish; an old one draws as before.

## Seeing it

- `docs/grass-sheet.html` (`?bare=1`: magenta ground).
- `docs/building-sandbox.html`: twelve buildings, one a cladding, under different roofs. `?before=1`.
- `docs/wall-relief-sheet.html?set=worked`: each pattern on a panel.
